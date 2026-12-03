'use server'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { AnalysisConfigError, getAnalysisApi } from '@/lib/analysis/client'
import { MAX_BUDGET_USD, MAX_PDF_BYTES, MIN_BUDGET_USD, sanitizePdfName } from '@/lib/analysis/limits'
import {
  analysisScope,
  cancel,
  collect,
  finishStopped,
  parseEvaluations,
  pausedAtBudget,
  poll,
  resume,
  start,
} from '@/lib/analysis/service'
import type { AnalysisApi, AnalysisRow } from '@/lib/analysis/types'
import { requireUser } from '@/lib/auth/session'
import { scopeSchema, type PaintCat } from '@/lib/houses/paint-scope'
import { getLang, getMessages, type Lang } from '@/lib/i18n'
import type { AnalysisStatus } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 도면 분석(작업 A). 약속은 계획 문서 "작업 사이의 약속"의 Server Action과 같다.
// 순서는 언제나 requireUser() → Zod 검증 → DB·Anthropic. 모든 DB·Storage 접근은 로그인한 사용자의 클라이언트(RLS)다.
//
// 브라우저는 createAnalysis가 준 uploadPath로 supabase.storage.from('drawings').upload(uploadPath, file, {contentType: 'application/pdf'})를
// 직접 부른 뒤 startAnalysis(id)를 부른다. 그다음 pollAnalysis(id)를 몇 초마다 부른다(끝나면 결과 수령까지 한다).

export type AnalysisView = {
  id: string
  status: AnalysisStatus
  stopReason: string | null
  error: string | null
  pdfName: string
  pdfSize: number
  budgetUsd: number
  costUsd: number
  toolCalls: number
  evaluations: { iteration: number; result: string }[]
  houseId: string | null
  /** 업로드 때 고른 도장 범위. 범위 기능 전의 분석은 null */
  scope: PaintCat[] | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

const MESSAGES: Record<
  Lang,
  { pdfMissing: string; pdfSize: string; notStartable: string; notFound: string; notPaused: string; budgetTooLow: string; resumeFailed: string }
> = {
  ko: {
    pdfMissing: '올린 PDF를 찾을 수 없습니다. 다시 올려 주세요.',
    pdfSize: '올린 PDF의 크기가 처음 알린 크기와 다릅니다. 다시 올려 주세요.',
    notStartable: '이 분석은 이미 시작했거나 끝났습니다.',
    notFound: '분석을 찾을 수 없습니다.',
    notPaused: '이 분석은 금액 상한에서 멈춘 상태가 아닙니다. 화면을 새로 고쳐 주세요.',
    budgetTooLow: '새 상한은 지금까지 쓴 금액과 지금 상한보다 커야 하고 $100 이하여야 합니다.',
    resumeFailed: '상한을 올리지 못했습니다. 분석은 멈춘 그대로입니다. 잠시 뒤 다시 시도해 주세요.',
  },
  en: {
    pdfMissing: 'The uploaded PDF was not found. Please upload it again.',
    pdfSize: 'The uploaded PDF does not match the size given at the start. Please upload it again.',
    notStartable: 'This analysis has already started or finished.',
    notFound: 'The analysis was not found.',
    notPaused: 'This analysis is not paused at its cost cap. Please refresh the page.',
    budgetTooLow: 'The new cap must be above both the amount used so far and the current cap, and at most $100.',
    resumeFailed: 'Could not raise the cap. The analysis is still paused. Please try again shortly.',
  },
}

const CONFIG_TEXT: Record<Lang, Record<AnalysisConfigError['reason'], string>> = {
  ko: {
    no_key: '분석 서비스가 설정되지 않았습니다(API 키 없음). 관리자에게 알려 주세요.',
    preview: 'Preview 환경에서는 분석을 시작하지 않습니다.',
    fake_in_production: '운영 환경에서는 가짜 분석을 쓸 수 없습니다.',
  },
  en: {
    no_key: 'The analysis service is not configured (no API key). Please tell an administrator.',
    preview: 'Analyses do not run in Preview deployments.',
    fake_in_production: 'The fake analysis is not allowed in production.',
  },
}

const createSchema = z.object({
  name: z.string().min(1).max(1000), // 정리한 뒤 200자 이하인지 본다
  size: z.number().int().min(1).max(MAX_PDF_BYTES),
  budgetUsd: z.number().finite().min(MIN_BUDGET_USD).max(MAX_BUDGET_USD),
  // 칠할 곳은 하나 이상 골라야 한다(집 화면에서는 빈 범위도 저장할 수 있다)
  scope: scopeSchema.refine((scope) => scope.length > 0),
})

const idSchema = z.uuid()
const budgetSchema = z.number().finite().min(MIN_BUDGET_USD).max(MAX_BUDGET_USD)

function toView(row: AnalysisRow): AnalysisView {
  return {
    id: row.id,
    status: row.status,
    stopReason: row.stop_reason,
    error: row.error,
    pdfName: row.pdf_name,
    pdfSize: row.pdf_size,
    budgetUsd: row.budget_cents / 100,
    costUsd: row.list_cost_cents / 100,
    toolCalls: row.tool_calls,
    evaluations: parseEvaluations(row.evaluations).map((e) => ({ iteration: e.iteration, result: e.result })),
    houseId: row.house_id,
    scope: analysisScope(row),
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
  }
}

async function texts() {
  const lang = await getLang()
  return { lang, t: getMessages(lang).errors, m: MESSAGES[lang] }
}

type Db = Awaited<ReturnType<typeof createClient>>

async function readAnalysis(supabase: Db, id: string): Promise<AnalysisRow | null> {
  const { data, error } = await supabase.from('analyses').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error('analyses read failed')
  return data
}

/** AnalysisApi를 만든다. 설정 문제면 화면 문구가 든 실패를 돌려준다. */
function apiOrError(lang: Lang): { ok: true; api: AnalysisApi } | { ok: false; error: ReturnType<typeof fail> } {
  try {
    return { ok: true, api: getAnalysisApi() }
  } catch (error) {
    if (error instanceof AnalysisConfigError) return { ok: false, error: fail('config', CONFIG_TEXT[lang][error.reason]) }
    throw error
  }
}

/** 분석 행을 만들고 PDF를 올릴 경로를 준다. 경로는 `<id>/<정리된 이름>`이다(Review Focus 2). */
export async function createAnalysis(input: {
  name: string
  size: number
  budgetUsd: number
  /** 칠할 분류. 1개 이상. 중복을 없애고 정해진 순서로 저장한다 */
  scope: PaintCat[]
}): Promise<Result<{ id: string; uploadPath: string }>> {
  await requireUser()
  const { t } = await texts()
  const parsed = createSchema.safeParse(input)
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'input')))]
    return fail('validation', t.invalidInput, fields)
  }
  const name = sanitizePdfName(parsed.data.name)
  if (!name) return fail('validation', t.invalidInput, ['name'])

  const id = randomUUID()
  const uploadPath = `${id}/${name.storageName}`
  try {
    const supabase = await createClient()
    const { error } = await supabase.from('analyses').insert({
      id,
      pdf_path: uploadPath,
      pdf_name: name.name,
      pdf_size: parsed.data.size,
      budget_cents: Math.round(parsed.data.budgetUsd * 100),
      paint_scope: parsed.data.scope,
    })
    if (error) return fail('internal', t.internal)
    return ok({ id, uploadPath })
  } catch {
    return fail('internal', t.internal)
  }
}

/** Storage에 PDF가 실제로 있고 크기가 맞는지 확인한 뒤 세션을 시작한다. 키가 없으면 행은 created로 남는다. */
export async function startAnalysis(id: string): Promise<Result<AnalysisView>> {
  await requireUser()
  const { lang, t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    if (row.status !== 'created') return ok(toView(row)) // 이미 시작했다(두 번 눌러도 세션은 하나)

    const info = await supabase.storage.from('drawings').info(row.pdf_path)
    if (info.error || !info.data) return fail('validation', m.pdfMissing, ['file'])
    if (typeof info.data.size === 'number' && info.data.size !== row.pdf_size) return fail('validation', m.pdfSize, ['file'])

    const api = apiOrError(lang)
    if (!api.ok) return api.error
    const next = await start({ supabase, api: api.api }, row)
    revalidatePath('/analyses')
    return ok(toView(next))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 세션을 읽어 행을 갱신한다. 끝났으면 결과 수령까지 한다. running이 아니면 Anthropic을 부르지 않는다. */
export async function pollAnalysis(id: string): Promise<Result<AnalysisView>> {
  await requireUser()
  const { lang, t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    if (row.status !== 'running') return ok(toView(row))

    const api = apiOrError(lang)
    if (!api.ok) return api.error
    const ctx = { supabase, api: api.api }
    const polled = await poll(ctx, row)
    if (!polled.ready) return ok(toView(polled.row))
    const done = await collect(ctx, polled.row)
    if (done.house_id) revalidatePath('/houses')
    return ok(toView(done))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 멈춘다. running이면 user.interrupt를 보내고 stopped(canceled), created면 그대로 stopped. 그 밖에는 그대로 둔다. */
export async function cancelAnalysis(id: string): Promise<Result<AnalysisView>> {
  await requireUser()
  const { lang, t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    let api: AnalysisApi | null = null
    if (row.status === 'running') {
      const made = apiOrError(lang)
      if (!made.ok) return made.error
      api = made.api
    }
    return ok(toView(await cancel({ supabase, api }, row)))
  } catch {
    return fail('internal', t.internal)
  }
}

/**
 * 금액 상한에 닿아 멈춘 분석의 상한을 올려 이어 간다(5단계 작업 7). 상한이 바뀌면 Anthropic이 멈춘 일을 자동으로 이어 가고,
 * 화면은 다시 pollAnalysis를 부른다. 이어 가는 만큼 비용이 더 든다(시작과 같은 권한: 활성 사용자).
 */
export async function resumeAnalysis(id: string, budgetUsd: number): Promise<Result<AnalysisView>> {
  await requireUser()
  const { lang, t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  const budget = budgetSchema.safeParse(budgetUsd)
  if (!budget.success) return fail('validation', m.budgetTooLow, ['budgetUsd'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    if (!pausedAtBudget(row)) return fail('validation', m.notPaused)
    const api = apiOrError(lang)
    if (!api.ok) return api.error
    const result = await resume({ supabase, api: api.api }, row, Math.round(budget.data * 100))
    if (!result.ok) {
      if (result.reason === 'budget') return fail('validation', m.budgetTooLow, ['budgetUsd'])
      if (result.reason === 'remote') return fail('internal', m.resumeFailed)
      // 다른 요청이 먼저 바꿨다. 지금 상태를 돌려준다.
      const now = await readAnalysis(supabase, parsedId.data)
      return now ? ok(toView(now)) : fail('not_found', m.notFound)
    }
    revalidatePath('/analyses')
    return ok(toView(result.row))
  } catch {
    return fail('internal', t.internal)
  }
}

/**
 * 금액 상한에 닿아 멈춘 분석을 지금까지의 결과로 마무리한다(5단계 작업 7). 쓸 수 있는 집 원본이 있으면 초안 집이 만들어지고,
 * 없으면 멈춘 상태로 돌아가 view.error에 이유가 담긴다(상한을 올려 계속하기를 다시 고를 수 있다). 비용은 더 들지 않는다.
 */
export async function finishAnalysis(id: string): Promise<Result<AnalysisView>> {
  await requireUser()
  const { lang, t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    if (!pausedAtBudget(row)) return fail('validation', m.notPaused)
    const api = apiOrError(lang)
    if (!api.ok) return api.error
    const next = await finishStopped({ supabase, api: api.api }, row)
    if (next.house_id) revalidatePath('/houses')
    return ok(toView(next))
  } catch {
    return fail('internal', t.internal)
  }
}

export async function getAnalysis(id: string): Promise<Result<AnalysisView>> {
  await requireUser()
  const { t, m } = await texts()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const row = await readAnalysis(supabase, parsedId.data)
    if (!row) return fail('not_found', m.notFound)
    return ok(toView(row))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 최근 20건 */
export async function listAnalyses(): Promise<Result<AnalysisView[]>> {
  await requireUser()
  const { t } = await texts()
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.from('analyses').select('*').order('created_at', { ascending: false }).limit(20)
    if (error || !data) return fail('internal', t.internal)
    return ok(data.map(toView))
  } catch {
    return fail('internal', t.internal)
  }
}
