import 'server-only'
import { z } from 'zod'
import { generateModel, type RenderModel } from '@/lib/generator/client'
import type { Result } from '@/lib/actions/types'
import { emptyEstimate } from '@/lib/houses/estimate'
import { scopeSchema, type PaintCat } from '@/lib/houses/paint-scope'
import { parseReview } from '@/lib/houses/review'
import { parseSheets } from '@/lib/houses/sheets'
import type { Database, Json } from '@/lib/supabase/database.types'
import {
  agentHash,
  agentParams,
  environmentHash,
  environmentParams,
  loadAgentKit,
  projectRoot,
  type AgentKit,
} from './config'
import { loadKit, reusableKit, type Kit, type StoredKit } from './kit'
import { MAX_BUDGET_USD } from './limits'
import { scopeBrief } from './scope-brief'
import type { AnalysisApi, AnalysisEvent, AnalysisRow, DbClient, OutgoingEvent } from './types'

// 분석 한 건의 서버 흐름: 시작(start) → 진행 읽기(poll) → 결과 수령(collect), 그리고 멈춤(cancel).
// Supabase는 로그인한 사용자의 클라이언트(RLS)이고, Anthropic은 AnalysisApi(실제 또는 가짜)다.
//
// 동시성: 상태를 바꾸는 갱신은 모두 "지금 상태가 X인 행만" 조건을 단다(.eq('status', X)).
// 조건부 갱신에서 진 쪽(0행)은 아무것도 하지 않고 지금 행을 돌려준다(Review Focus 1).
// poll은 이벤트 커서도 조건에 넣어, 두 화면이 동시에 물어도 같은 이벤트를 두 번 세지 않는다.
//
// 행의 error에 적는 문구는 화면에 그대로 보인다. 그래서 "한국어 / English" 두 말로 적는다.

/** DB만 쓰는 함수의 인자 */
export type DbContext = { supabase: DbClient; now?: () => Date }

export type ServiceContext = DbContext & {
  api: AnalysisApi
  /** 기본: agent-kit/agent.json */
  kit?: AgentKit
  /** 키트 파일을 읽을 프로젝트 폴더. 기본: process.cwd() */
  root?: string
  /** 기본: 생성기 서비스(lib/generator/client.ts) */
  generate?: (source: unknown) => Promise<Result<RenderModel>>
  sleep?: (ms: number) => Promise<void>
}

/** 한 번의 poll에서 읽는 이벤트 수 상한(나머지는 다음 poll에서 이어 읽는다) */
export const MAX_EVENTS_PER_POLL = 400
const EVENT_PAGE = 100
const MAX_PREVIEWS = 60
const MAX_PREVIEW_BYTES = 5 * 1024 * 1024
const MAX_JSON_BYTES = 2 * 1024 * 1024
const PREVIEW_NAME = /^page-(\d{2})\.png$/
const DENY_MESSAGE = 'Unattended run: calls that need approval are denied. Use another way.'

const ERR = {
  start: (detail: string) => `분석을 시작하지 못했습니다 / Could not start the analysis: ${detail}`,
  afterSession: (detail: string) => `세션을 시작한 뒤 실패했습니다 / Failed after the session was created: ${detail}`,
  sessionEnded: (reason: string, detail: string | null) =>
    `세션이 오류로 끝났습니다(${reason}) / The session ended with an error (${reason})${detail ? `: ${detail}` : ''}`,
  noHouse: 'house.json을 받지 못했습니다 / The session produced no house.json',
  badHouse: 'house.json이 JSON이 아니거나 너무 큽니다 / house.json is not valid JSON or is too large',
  houseRejected: (message: string) => `생성기가 집 원본을 거부했습니다 / The generator rejected the house: ${message}`,
  generatorDown: (message: string) =>
    `생성기 서비스에 연결하지 못했습니다. 다음 확인 때 다시 시도합니다 / Generator unavailable, will retry: ${message}`,
  collect: (detail: string) => `결과를 받지 못했습니다 / Could not collect the results: ${detail}`,
  partial: (detail: string) => `지금까지의 결과로는 집을 만들 수 없습니다 / The results so far are not enough to build a house: ${detail}`,
  pdfMissing: '올린 PDF를 저장소에서 읽지 못했습니다 / Could not read the uploaded PDF from storage',
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    const status = 'status' in error && typeof error.status === 'number' ? ` ${error.status}` : ''
    return `${error.name}${status}: ${error.message}`.slice(0, 500)
  }
  return String(error).slice(0, 500)
}

function kitOf(ctx: ServiceContext): AgentKit {
  return ctx.kit ?? loadAgentKit(ctx.root ?? projectRoot())
}

function nowIso(ctx: DbContext): string {
  return (ctx.now?.() ?? new Date()).toISOString()
}

async function readRow(ctx: DbContext, id: string): Promise<AnalysisRow> {
  const { data, error } = await ctx.supabase.from('analyses').select('*').eq('id', id).single()
  if (error || !data) throw new Error('분석 행을 읽지 못했습니다')
  return data
}

type RowUpdate = Partial<Omit<AnalysisRow, 'id' | 'created_at' | 'updated_at' | 'created_by' | 'updated_by'>>

/** 상태가 from인 행만 고친다. 고친 행 또는 null(다른 요청이 먼저 바꿨다). */
async function transition(
  ctx: DbContext,
  id: string,
  from: AnalysisRow['status'],
  patch: RowUpdate,
  cursor?: { value: string | null },
): Promise<AnalysisRow | null> {
  let query = ctx.supabase.from('analyses').update(patch).eq('id', id).eq('status', from)
  if (cursor) query = cursor.value === null ? query.is('event_cursor', null) : query.eq('event_cursor', cursor.value)
  const { data, error } = await query.select('*')
  if (error) throw new Error('분석 행을 고치지 못했습니다')
  return data && data.length ? data[0] : null
}

// ───────────────────────────────────────────────────────────────────────────
// start
// ───────────────────────────────────────────────────────────────────────────

// 가짜 분석은 analysis_config를 읽지도 쓰지도 않는다. 가짜 ID(fake_agent 등)가 저장되면 실제 분석이 그 ID를 다시 써서 400이 난다.
async function readConfig(ctx: ServiceContext) {
  if (ctx.api.fake) return null
  const { data, error } = await ctx.supabase.from('analysis_config').select('*').eq('id', true).maybeSingle()
  if (error) throw new Error('analysis_config를 읽지 못했습니다')
  return data
}

type ConfigUpdate = Database['public']['Tables']['analysis_config']['Update']

async function writeConfig(ctx: ServiceContext, patch: ConfigUpdate) {
  if (ctx.api.fake) return
  const { error } = await ctx.supabase.from('analysis_config').update(patch).eq('id', true)
  if (error) throw new Error('analysis_config를 고치지 못했습니다')
}

/** 에이전트·환경은 한 번 만들어 다시 쓴다. 설정 해시가 다르거나 없을 때만 새로 만든다. */
async function ensureAgentAndEnvironment(ctx: ServiceContext, kit: AgentKit) {
  const config = await readConfig(ctx)
  const aHash = agentHash(kit)
  let agent: { id: string; version: number }
  const storedVersion = Number(config?.agent_version)
  if (config?.agent_id && config.agent_hash === aHash && Number.isInteger(storedVersion)) {
    agent = { id: config.agent_id, version: storedVersion }
  } else {
    agent = await ctx.api.createAgent(agentParams(kit))
    await writeConfig(ctx, { agent_id: agent.id, agent_version: String(agent.version), agent_hash: aHash })
  }
  const eHash = environmentHash(kit)
  let environmentId: string
  if (config?.environment_id && config.environment_hash === eHash) {
    environmentId = config.environment_id
  } else {
    environmentId = (await ctx.api.createEnvironment(environmentParams(kit))).id
    await writeConfig(ctx, { environment_id: environmentId, environment_hash: eHash })
  }
  return { agent, environmentId, storedKit: config?.kit ?? null }
}

/** 키트 파일: 내용 해시가 저장된 것과 같으면 파일 ID를 다시 쓰고, 다르면 다시 올려 적는다. */
async function ensureKitFiles(ctx: ServiceContext, kit: Kit, stored: unknown): Promise<{ files: StoredKit['files']; reused: boolean }> {
  const reuse = reusableKit(stored, kit)
  if (reuse) return { files: reuse.files, reused: true }
  const files: StoredKit['files'] = []
  for (const f of kit.files) {
    const uploaded = await ctx.api.uploadFile({ name: f.name, data: f.data, mimeType: f.mimeType })
    files.push({ mount: f.mount, file_id: uploaded.id })
  }
  await writeConfig(ctx, { kit: { hash: kit.hash, files } })
  return { files, reused: false }
}

async function downloadDrawing(ctx: ServiceContext, path: string): Promise<Uint8Array> {
  const { data, error } = await ctx.supabase.storage.from('drawings').download(path)
  if (error || !data) throw new Error(ERR.pdfMissing)
  return new Uint8Array(await data.arrayBuffer())
}

/**
 * 업로드 때 고른 도장 범위(analyses.paint_scope). 범위 기능 전의 분석(null), 읽을 수 없는 값, 빈 배열이면 null이다.
 * 빈 배열은 createAnalysis가 막지만 DB를 직접 고치면 생길 수 있다. "고른 항목 없음"으로 분석하지 않고 범위 없음으로 다룬다.
 * null이면 AI 안내도 붙이지 않고, 만든 집은 scope 칸 없이(예전 기본 범위로) 읽힌다.
 */
export function analysisScope(row: Pick<AnalysisRow, 'paint_scope'>): PaintCat[] | null {
  const parsed = scopeSchema.safeParse(row.paint_scope)
  return parsed.success && parsed.data.length > 0 ? parsed.data : null
}

/**
 * 세션을 시작한다. created → starting으로 바꾼 요청만 진행한다.
 * 세션을 만들기 전에 실패하면 created로 되돌리고 error를 적는다(다시 시작할 수 있다). 만든 뒤면 failed.
 */
export async function start(ctx: ServiceContext, row: AnalysisRow): Promise<AnalysisRow> {
  if (row.status !== 'created') return row
  const claimed = await transition(ctx, row.id, 'created', { status: 'starting', error: null })
  if (!claimed) return readRow(ctx, row.id)

  const kit = kitOf(ctx)
  let sessionId: string
  let rubric: string
  try {
    const files = loadKit(kit, ctx.root ?? projectRoot())
    rubric = files.rubric
    const { agent, environmentId, storedKit } = await ensureAgentAndEnvironment(ctx, kit)
    const kitFiles = await ensureKitFiles(ctx, files, storedKit)
    const pdf = await downloadDrawing(ctx, row.pdf_path)
    const uploadedPdf = await ctx.api.uploadFile({ name: row.pdf_name, data: pdf, mimeType: 'application/pdf' })
    try {
      const session = await ctx.api.createSession({
        agent,
        environmentId,
        title: kit.session.title,
        resources: [
          { fileId: uploadedPdf.id, mountPath: kit.uploads.pdfMount },
          ...kitFiles.files.map((f) => ({ fileId: f.file_id, mountPath: f.mount })),
        ],
        budgetCents: row.budget_cents,
        // 세션에 붙는 것은 사본이다. 처음 올린 PDF의 ID를 적어 두어 세션을 지울 때 함께 지운다(deleteSession).
        metadata: { analysis_id: row.id, pdf_file_id: uploadedPdf.id },
      })
      sessionId = session.id
    } catch (error) {
      // 세션이 없으면 방금 올린 도면 PDF는 주인이 없다. 고객 도면이 남지 않게 지운다(실패해도 시작 오류를 가리지 않는다).
      await ctx.api.deleteFile(uploadedPdf.id).catch(() => undefined)
      // 다시 쓴 키트 파일 ID가 지워졌을 수 있다. 다음 시작에서 다시 올리게 저장된 키트를 비운다.
      if (kitFiles.reused) await writeConfig(ctx, { kit: {} }).catch(() => undefined)
      throw error
    }
  } catch (error) {
    return (await transition(ctx, row.id, 'starting', { status: 'created', error: ERR.start(describe(error)) })) ?? readRow(ctx, row.id)
  }

  try {
    await transition(ctx, row.id, 'starting', { session_id: sessionId })
    // 도장 범위가 있으면 설명과 루브릭 끝에 빈 줄을 두고 범위 안내를 붙인다(에이전트와 채점자가 같은 범위를 본다).
    const scope = analysisScope(row)
    const withScope = (text: string) => (scope ? `${text}

${scopeBrief(scope)}` : text)
    const outcome: OutgoingEvent = {
      type: 'user.define_outcome',
      description: withScope(kit.session.outcomeDescription),
      rubric: { type: 'text', content: withScope(rubric) },
      max_iterations: kit.session.maxIterations,
    }
    await ctx.api.sendEvents(sessionId, [outcome])
    const running = await transition(ctx, row.id, 'starting', {
      status: 'running',
      session_id: sessionId,
      started_at: nowIso(ctx),
      event_cursor: null,
    })
    return running ?? readRow(ctx, row.id)
  } catch (error) {
    return (
      (await transition(ctx, row.id, 'starting', {
        status: 'failed',
        session_id: sessionId,
        error: ERR.afterSession(describe(error)),
        finished_at: nowIso(ctx),
      }).catch(() => null)) ?? readRow(ctx, row.id)
    )
  }
}

// ───────────────────────────────────────────────────────────────────────────
// poll
// ───────────────────────────────────────────────────────────────────────────

type Cursor = { time: string; id: string }

export function parseCursor(value: string | null): Cursor | null {
  if (!value) return null
  const at = value.indexOf('|')
  if (at <= 0) return null
  return { time: value.slice(0, at), id: value.slice(at + 1) }
}

export function formatCursor(cursor: Cursor | null): string | null {
  return cursor ? `${cursor.time}|${cursor.id}` : null
}

export const evaluationSchema = z.object({
  iteration: z.number().int().nonnegative(),
  result: z.string().min(1).max(60),
  explanation: z.string().max(1000).optional(),
})
export type Evaluation = z.infer<typeof evaluationSchema>

export function parseEvaluations(value: unknown): Evaluation[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((v) => {
    const parsed = evaluationSchema.safeParse(v)
    return parsed.success ? [parsed.data] : []
  })
}

function isTerminal(ev: AnalysisEvent): boolean {
  return (ev.type === 'session.status_idle' && ev.stopReason !== 'requires_action') || ev.type === 'session.status_terminated'
}

export type PollResult = { row: AnalysisRow; ready: boolean }

/**
 * running인 분석의 세션을 읽어 행에 진행을 더한다. ready면 결과를 받을 차례다(collect).
 * 끝을 알리는 이벤트(대기·종료)는 커서를 넘기지 않는다. 그래서 수령이 실패하거나 끊겨도 다음 poll이 다시 본다.
 */
export async function poll(ctx: ServiceContext, row: AnalysisRow): Promise<PollResult> {
  if (row.status !== 'running' || !row.session_id) return { row, ready: false }
  const sessionId = row.session_id
  const kit = kitOf(ctx)

  let cursor = parseCursor(row.event_cursor)
  let toolCalls = 0
  let denied = 0
  let listCost = row.list_cost_cents
  let lastError: string | null = null
  let terminal: AnalysisEvent | null = null
  const evaluations = parseEvaluations(row.evaluations)
  const confirmations: OutgoingEvent[] = []
  let read = 0

  reading: while (read < MAX_EVENTS_PER_POLL) {
    const batch = await ctx.api.listEvents(sessionId, { since: cursor?.time ?? null, limit: EVENT_PAGE })
    // since는 그 시각을 포함한다: 이미 본 마지막 이벤트까지는 버린다.
    const seenAt = cursor ? batch.findIndex((e) => e.id === cursor?.id) : -1
    const fresh = seenAt >= 0 ? batch.slice(seenAt + 1) : batch
    if (!fresh.length) break
    for (const ev of fresh) {
      if (!ev.processedAt) break reading // 아직 대기 중인 이벤트부터는 다음 poll에서
      if (isTerminal(ev)) {
        terminal = ev
        break reading
      }
      read += 1
      if (ev.type === 'agent.tool_use' || ev.type === 'agent.mcp_tool_use' || ev.type === 'agent.custom_tool_use') {
        toolCalls += 1
        if (ev.needsConfirmation) {
          denied += 1
          // 무인 실행: 판단이 필요한 호출은 거부한다(문서 권고, 실행기와 같다)
          confirmations.push({ type: 'user.tool_confirmation', tool_use_id: ev.id, result: 'deny', deny_message: DENY_MESSAGE })
        }
      } else if (ev.type === 'span.outcome_evaluation_end' && typeof ev.iteration === 'number' && ev.result) {
        evaluations.push({
          iteration: ev.iteration,
          result: ev.result.slice(0, 60),
          ...(ev.explanation ? { explanation: ev.explanation.slice(0, 1000) } : {}),
        })
      } else if (ev.type === 'session.usage' && typeof ev.listCostCents === 'number') {
        listCost = Math.max(listCost, ev.listCostCents)
      } else if (ev.type === 'session.error' && ev.errorMessage) {
        lastError = ev.errorMessage.slice(0, 500)
      }
      cursor = { time: ev.processedAt, id: ev.id }
      if (read >= MAX_EVENTS_PER_POLL) break reading
    }
    if (batch.length < EVENT_PAGE) break
  }

  if (confirmations.length) {
    // 거부 답을 못 보내도 진행 기록은 남긴다(세션이 계속 기다리면 시간 상한이 멈춘다).
    await ctx.api.sendEvents(sessionId, confirmations).catch(() => undefined)
  }
  try {
    const session = await ctx.api.getSession(sessionId)
    if (session.listCostCents !== null) listCost = Math.max(listCost, session.listCostCents)
  } catch {
    // 금액은 다음 poll에서 다시 읽는다
  }

  const progress: RowUpdate = {
    event_cursor: formatCursor(cursor),
    tool_calls: row.tool_calls + toolCalls,
    denied_tool_calls: row.denied_tool_calls + denied,
    evaluations: evaluations as Json,
    list_cost_cents: listCost,
  }
  const expected = { value: row.event_cursor }
  const finish = (patch: RowUpdate) => ({ ...progress, ...patch, finished_at: nowIso(ctx) })

  let next: AnalysisRow | null
  let ready = false
  if (terminal?.type === 'session.status_idle' && terminal.stopReason === 'end_turn') {
    next = await transition(ctx, row.id, 'running', progress, expected)
    ready = next !== null
  } else if (terminal?.type === 'session.status_idle' && terminal.stopReason === 'budget_reached') {
    next = await transition(ctx, row.id, 'running', finish({ status: 'stopped', stop_reason: 'budget_reached' }), expected)
  } else if (terminal) {
    const reason = terminal.type === 'session.status_terminated' ? 'terminated' : (terminal.stopReason ?? 'unknown')
    next = await transition(ctx, row.id, 'running', finish({ status: 'failed', error: ERR.sessionEnded(reason, lastError) }), expected)
  } else if (timedOut(ctx, row, kit)) {
    await ctx.api.sendEvents(sessionId, [{ type: 'user.interrupt' }]).catch(() => undefined)
    next = await transition(ctx, row.id, 'running', finish({ status: 'stopped', stop_reason: 'timeout' }), expected)
  } else {
    next = await transition(ctx, row.id, 'running', progress, expected)
  }
  return next ? { row: next, ready } : { row: await readRow(ctx, row.id), ready: false }
}

function timedOut(ctx: ServiceContext, row: AnalysisRow, kit: AgentKit): boolean {
  if (!row.started_at) return false
  const started = Date.parse(row.started_at)
  const now = (ctx.now?.() ?? new Date()).getTime()
  return Number.isFinite(started) && now - started > kit.session.maxMinutes * 60_000
}

// ───────────────────────────────────────────────────────────────────────────
// resume: 금액 상한에 닿아 멈춘 분석을 상한을 올려 이어 간다(5단계 작업 7)
// ───────────────────────────────────────────────────────────────────────────

export type ResumeResult = { ok: true; row: AnalysisRow } | { ok: false; reason: 'state' | 'budget' | 'remote' }

/**
 * 멈춤을 알린 이벤트(session.status_idle, budget_reached)의 위치. poll은 끝을 알리는 이벤트에서 커서를 넘기지 않으므로,
 * 이어 간 뒤 그 이벤트를 다시 읽고 서지 않게 커서를 거기로 옮긴다. 그 앞의 이벤트는 poll이 이미 셌다.
 */
async function cursorAtPause(ctx: ServiceContext, sessionId: string, from: string | null): Promise<string | null> {
  let cursor = parseCursor(from)
  for (let page = 0; page < 20; page++) {
    const batch = await ctx.api.listEvents(sessionId, { since: cursor?.time ?? null, limit: EVENT_PAGE })
    const seenAt = cursor ? batch.findIndex((e) => e.id === cursor?.id) : -1
    const fresh = seenAt >= 0 ? batch.slice(seenAt + 1) : batch
    if (!fresh.length) break
    for (const ev of fresh) {
      if (!ev.processedAt) return formatCursor(cursor)
      cursor = { time: ev.processedAt, id: ev.id }
      if (ev.type === 'session.status_idle' && ev.stopReason === 'budget_reached') return formatCursor(cursor)
    }
    if (batch.length < EVENT_PAGE) break
  }
  return formatCursor(cursor)
}

/**
 * 세션의 상한을 budgetCents로 올리고 running으로 되돌린다. Anthropic은 상한이 바뀌면 멈춘 일을 자동으로 이어 간다
 * (이벤트를 보낼 필요가 없다). 새 상한은 지금 쓴 금액과 지금 상한보다 크고 한도($100) 이하여야 한다.
 * 멈춰 있던 시간은 시간 상한에 넣지 않는다(started_at을 그만큼 뒤로 옮긴다).
 * stopped → running으로 바꾼 요청만 Anthropic을 부른다(두 번 눌러도 한 번). 거절되면 멈춘 상태로 되돌린다.
 */
export async function resume(ctx: ServiceContext, row: AnalysisRow, budgetCents: number): Promise<ResumeResult> {
  if (!pausedAtBudget(row) || !row.session_id) return { ok: false, reason: 'state' }
  if (!Number.isInteger(budgetCents) || budgetCents <= Math.max(row.list_cost_cents, row.budget_cents) || budgetCents > MAX_BUDGET_USD * 100) {
    return { ok: false, reason: 'budget' }
  }
  const sessionId = row.session_id
  let cursor: string | null
  try {
    cursor = await cursorAtPause(ctx, sessionId, row.event_cursor)
  } catch {
    return { ok: false, reason: 'remote' }
  }
  const now = ctx.now?.() ?? new Date()
  const ran = row.started_at && row.finished_at ? Date.parse(row.finished_at) - Date.parse(row.started_at) : 0
  const claimed = await transition(ctx, row.id, 'stopped', {
    status: 'running',
    stop_reason: null,
    error: null,
    budget_cents: budgetCents,
    finished_at: null,
    started_at: new Date(now.getTime() - (Number.isFinite(ran) && ran > 0 ? ran : 0)).toISOString(),
    event_cursor: cursor,
  })
  if (!claimed) return { ok: false, reason: 'state' }
  try {
    await ctx.api.updateBudget(sessionId, budgetCents)
  } catch {
    await transition(ctx, row.id, 'running', {
      status: 'stopped',
      stop_reason: 'budget_reached',
      budget_cents: row.budget_cents,
      finished_at: row.finished_at,
      started_at: row.started_at,
      event_cursor: row.event_cursor,
    }).catch(() => null)
    return { ok: false, reason: 'remote' }
  }
  return { ok: true, row: claimed }
}

// ───────────────────────────────────────────────────────────────────────────
// collect
// ───────────────────────────────────────────────────────────────────────────

/** 파일 이름에서 폴더를 뗀다(세션 파일 이름은 폴더 없이 오지만 혹시 붙어 와도 같게 다룬다). */
export function baseName(filename: string): string {
  const parts = filename.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] ?? ''
}

function parseJson(data: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  if (data.byteLength > MAX_JSON_BYTES) return { ok: false }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) }
  } catch {
    return { ok: false }
  }
}

const houseMetaSchema = z.looseObject({
  meta: z.looseObject({
    title: z.string().optional(),
    locality: z.string().nullish(),
  }),
})

async function listOutputs(ctx: ServiceContext, sessionId: string) {
  const sleep = ctx.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  // 대기로 바뀐 직후에는 파일 목록 반영이 1~3초 늦을 수 있다(문서). 비어 있으면 몇 번 다시 본다.
  for (let attempt = 0; attempt < 3; attempt++) {
    // 세션 범위 목록에는 올린 입력의 사본도 섞여 나온다(내려받을 수 없다). 에이전트가 쓴 파일만 본다.
    const files = (await ctx.api.listSessionFiles(sessionId)).filter((f) => f.downloadable)
    if (files.length || attempt === 2) return files
    await sleep(2000)
  }
  return []
}

/**
 * 끝난 세션의 결과를 받아 집(초안)을 만든다. running → collecting으로 바꾼 요청만 진행한다(Review Focus 1).
 * 금액·시간 상한으로 멈춘 행(stopped)은 running이 아니므로 여기서 아무것도 하지 않는다(Review Focus 3).
 * 상한에 닿아 멈춘 분석을 지금까지의 결과로 마무리하는 것은 사용자가 고를 때만 한다(finishStopped).
 */
export async function collect(ctx: ServiceContext, row: AnalysisRow): Promise<AnalysisRow> {
  if (row.status !== 'running' || !row.session_id) return row
  return collectFrom(ctx, row, row.session_id, 'running')
}

/** 금액 상한에 닿아 멈춘 분석인지(세션은 끝난 것이 아니라 멈춰 있다). */
export function pausedAtBudget(row: Pick<AnalysisRow, 'status' | 'stop_reason' | 'session_id'>): boolean {
  return row.status === 'stopped' && row.stop_reason === 'budget_reached' && !!row.session_id
}

/**
 * 상한에 닿아 멈춘 분석을 지금까지의 결과로 마무리한다(5단계 작업 7). 세션에 쓸 수 있는 집 원본이 있으면 초안 집을 만들고
 * done이 된다(stop_reason은 budget_reached로 남아 상한에서 마무리했음을 알린다). 없거나 생성기가 거부하면 집을 만들지 않고
 * 멈춘 상태로 돌아가 error에 이유를 적는다. 그래야 상한을 올려 계속하기(resume)를 다시 고를 수 있다.
 */
export async function finishStopped(ctx: ServiceContext, row: AnalysisRow): Promise<AnalysisRow> {
  if (!pausedAtBudget(row) || !row.session_id) return row
  return collectFrom(ctx, row, row.session_id, 'stopped')
}

async function collectFrom(ctx: ServiceContext, row: AnalysisRow, sessionId: string, from: 'running' | 'stopped'): Promise<AnalysisRow> {
  const claimed = await transition(ctx, row.id, from, { status: 'collecting' })
  if (!claimed) return readRow(ctx, row.id)
  // 끝난 세션(running에서 옴)의 결과가 쓸 수 없으면 실패다(stop_reason에 collect를 적어 어디서 실패했는지 남긴다).
  // 멈춘 세션(stopped에서 옴)은 실패가 아니라 멈춘 상태로 돌아간다.
  const fail = async (message: string) =>
    (await transition(
      ctx,
      row.id,
      'collecting',
      from === 'running'
        ? { status: 'failed', stop_reason: 'collect', error: message, finished_at: nowIso(ctx) }
        : { status: 'stopped', error: ERR.partial(message) },
    ).catch(() => null)) ?? readRow(ctx, row.id)

  try {
    const outputs = await listOutputs(ctx, sessionId)
    const byName = new Map<string, (typeof outputs)[number]>()
    for (const f of outputs) {
      const name = baseName(f.filename)
      if (name && !byName.has(name)) byName.set(name, f)
    }
    const download = async (name: string) => {
      const file = byName.get(name)
      return file ? ctx.api.downloadFile(file.id) : null
    }

    const houseData = await download('house.json')
    if (!houseData) return fail(ERR.noHouse)
    const house = parseJson(houseData)
    if (!house.ok || !house.value || typeof house.value !== 'object' || Array.isArray(house.value)) return fail(ERR.badHouse)

    const model = await (ctx.generate ?? generateModel)(house.value)
    if (!model.ok) {
      if (model.error.code === 'house') return fail(ERR.houseRejected(model.error.message))
      // 생성기 서비스가 잠시 안 될 때는 온 곳으로 되돌린다(running이면 다음 poll이 다시 받는다).
      return (
        (await transition(ctx, row.id, 'collecting', { status: from, error: ERR.generatorDown(model.error.message) })) ??
        readRow(ctx, row.id)
      )
    }

    const reviewData = await download('review.json').catch(() => null)
    const reviewJson = reviewData ? parseJson(reviewData) : null
    const review = parseReview(reviewJson?.ok ? reviewJson.value : null)
    const sheetsData = await download('sheets.json').catch(() => null)
    const sheetsJson = sheetsData ? parseJson(sheetsData) : null
    // preview(Storage 경로)는 서버가 올린 것만 쓴다. 에이전트가 적은 값은 버린다(다른 집의 경로를 가리킬 수 있다).
    const sheets = parseSheets(sheetsJson?.ok ? sheetsJson.value : null).map((sheet) => {
      const copy = { ...sheet }
      delete copy.preview
      return copy
    })

    const meta = houseMetaSchema.safeParse(house.value)
    const scope = analysisScope(row)
    const title = (meta.success ? meta.data.meta.title?.trim() : '') || row.pdf_name.replace(/\.pdf$/i, '')
    const locality = meta.success ? meta.data.meta.locality?.trim() || null : null

    const { data: created, error: insertError } = await ctx.supabase
      .from('houses')
      .insert({
        title: title.slice(0, 200),
        locality: locality ? locality.slice(0, 200) : null,
        status: 'draft',
        source: house.value as Json,
        model: model.data as Json,
        // 업로드 때 고른 범위를 집으로 옮긴다. 없으면 scope 칸 없이(예전 기본 범위로 읽힌다).
        estimate: (scope ? { ...emptyEstimate(), scope } : emptyEstimate()) as Json,
        review: { items: review.items, resolved: {} } as Json,
        sheets: sheets as Json,
        analysis_id: row.id,
      })
      .select('id')
      .single()
    if (insertError || !created) return fail(ERR.collect('집을 저장하지 못했습니다 / could not save the house'))
    const houseId = created.id

    // 도면 장 미리보기. 일부 실패해도 집은 남기고 그 장의 preview만 비운다.
    const previews = new Map<number, string>()
    const pngs = [...byName.entries()]
      .filter(([name]) => PREVIEW_NAME.test(name))
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .slice(0, MAX_PREVIEWS)
    for (const [name, file] of pngs) {
      if (file.sizeBytes > MAX_PREVIEW_BYTES) continue
      try {
        const data = await ctx.api.downloadFile(file.id)
        if (data.byteLength > MAX_PREVIEW_BYTES) continue
        const path = `${houseId}/${name}`
        const { error } = await ctx.supabase.storage.from('previews').upload(path, data, { contentType: 'image/png', upsert: true })
        if (!error) previews.set(Number(PREVIEW_NAME.exec(name)?.[1]), path)
      } catch {
        // 이 장만 미리보기 없이 둔다
      }
    }
    if (previews.size) {
      const withPreviews = sheets.map((s) => (previews.has(s.page) ? { ...s, preview: previews.get(s.page) } : s))
      await ctx.supabase.from('houses').update({ sheets: withPreviews as Json }).eq('id', houseId)
    }

    return (
      (await transition(ctx, row.id, 'collecting', { status: 'done', house_id: houseId, error: null, finished_at: nowIso(ctx) })) ??
      readRow(ctx, row.id)
    )
  } catch (error) {
    return fail(ERR.collect(describe(error)))
  }
}

// ───────────────────────────────────────────────────────────────────────────
// cancel
// ───────────────────────────────────────────────────────────────────────────

/** 사용자가 멈춘다. running이면 user.interrupt를 보내고 stopped(canceled), created면 그대로 stopped. */
export async function cancel(ctx: DbContext & { api: AnalysisApi | null }, row: AnalysisRow): Promise<AnalysisRow> {
  const stopped: RowUpdate = { status: 'stopped', stop_reason: 'canceled', finished_at: nowIso(ctx) }
  if (row.status === 'created') return (await transition(ctx, row.id, 'created', stopped)) ?? readRow(ctx, row.id)
  if (row.status === 'running' && row.session_id && ctx.api) {
    await ctx.api.sendEvents(row.session_id, [{ type: 'user.interrupt' }])
    return (await transition(ctx, row.id, 'running', stopped)) ?? readRow(ctx, row.id)
  }
  return row
}
