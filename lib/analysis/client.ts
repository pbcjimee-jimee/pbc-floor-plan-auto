import 'server-only'
import Anthropic, { toFile } from '@anthropic-ai/sdk'
import { createFakeApi } from './fake'
import type { AnalysisApi, AnalysisEvent, SessionFile } from './types'

// 실제 Anthropic 클라이언트를 만드는 한 곳. API 키는 서버에서만 읽고 어디에도 찍지 않는다.
//
// 호출 형태의 근거(claude-api 스킬, TypeScript):
//   typescript/managed-agents/README.md   agents.create, environments.create, sessions.create(resources·title),
//                                         events.send(user.define_outcome, user.tool_confirmation), events.list,
//                                         sessions.retrieve(usage), files.upload, files.list(scope_id, betas), files.download
//   shared/managed-agents-core.md         § Session budgets: budget {type:'limit', max_list_cost:{amount(센트 문자열), currency:'USD'}}, usage.list_cost
//   shared/managed-agents-events.md       이벤트 종류, events.list는 바로 돌아오는 쪽 나눔 GET, user.interrupt, § Reaching a session budget(session.usage)
//   shared/managed-agents-outcomes.md     user.define_outcome(description, rubric{type:'text'}, max_iterations), span.outcome_evaluation_end.result
//   shared/managed-agents-environments.md § Session outputs: files.list({scope_id, betas:['managed-agents-2026-04-01']})
//   설치된 SDK의 타입(node_modules/@anthropic-ai/sdk/resources/beta/...): EventListParams('created_at[gte]', order, page, limit),
//                                         BetaManagedAgentsAgent.version(number), BetaFileMetadata.downloadable

const MA_BETA = 'managed-agents-2026-04-01'

/** 분석을 시작할 수 없는 설정(키 없음, Preview 환경). message는 화면에 그대로 보여 줄 수 있다. */
export class AnalysisConfigError extends Error {
  readonly reason: 'no_key' | 'preview' | 'fake_in_production'
  // 매개변수 속성(constructor(readonly x))은 쓰지 않는다: scripts/analysis-collect.mjs가 형식만 지워 이 파일을 읽는다.
  constructor(reason: AnalysisConfigError['reason'], message: string) {
    super(message)
    this.name = 'AnalysisConfigError'
    this.reason = reason
  }
}

export const CONFIG_MESSAGES = {
  no_key: '분석 서비스가 설정되지 않았습니다(ANTHROPIC_API_KEY 없음). / The analysis service is not configured.',
  preview: 'Preview 환경에서는 분석을 시작하지 않습니다. / Analyses do not run in Preview deployments.',
  fake_in_production: '운영 환경에서는 가짜 분석을 쓸 수 없습니다. / The fake analysis is not allowed in production.',
} as const

export function isFakeMode(): boolean {
  return process.env.FPA_ANALYSIS_FAKE === '1'
}

/**
 * 서비스가 쓸 AnalysisApi. FPA_ANALYSIS_FAKE=1이면 가짜(Anthropic을 부르지 않는다).
 * 아니면 실제 클라이언트를 만든다. Preview 환경이거나 키가 없으면 만들지 않고 AnalysisConfigError를 던진다.
 */
export function getAnalysisApi(): AnalysisApi {
  if (isFakeMode()) {
    if (process.env.VERCEL_ENV === 'production') {
      throw new AnalysisConfigError('fake_in_production', CONFIG_MESSAGES.fake_in_production)
    }
    return createFakeApi()
  }
  if (process.env.VERCEL_ENV === 'preview') throw new AnalysisConfigError('preview', CONFIG_MESSAGES.preview)
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new AnalysisConfigError('no_key', CONFIG_MESSAGES.no_key)
  return createAnthropicApi(new Anthropic({ apiKey }))
}

function centsOf(amount: { amount: string } | null | undefined): number | null {
  if (!amount) return null
  const n = Number.parseInt(amount.amount, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** SDK 이벤트를 서비스가 읽는 모양으로 옮긴다. */
export function toAnalysisEvent(ev: Anthropic.Beta.Sessions.Events.BetaManagedAgentsSessionEvent): AnalysisEvent {
  const base: AnalysisEvent = {
    id: ev.id,
    type: ev.type,
    processedAt: 'processed_at' in ev && typeof ev.processed_at === 'string' ? ev.processed_at : null,
  }
  switch (ev.type) {
    case 'agent.tool_use':
    case 'agent.mcp_tool_use':
      return { ...base, toolName: ev.name, needsConfirmation: ev.evaluated_permission === 'ask' }
    case 'agent.custom_tool_use':
      return { ...base, toolName: ev.name }
    case 'session.status_idle':
      return { ...base, stopReason: ev.stop_reason.type }
    case 'span.outcome_evaluation_end':
      return { ...base, iteration: ev.iteration, result: ev.result, explanation: ev.explanation }
    case 'session.usage': {
      const cents = centsOf(ev.usage.list_cost)
      return cents === null ? base : { ...base, listCostCents: cents }
    }
    case 'session.error':
      return { ...base, errorMessage: `${ev.error.type}: ${ev.error.message}` }
    default:
      return base
  }
}

export function createAnthropicApi(client: Anthropic): AnalysisApi {
  return {
    fake: false,
    async createAgent(spec) {
      const agent = await client.beta.agents.create({
        name: spec.name,
        model: spec.model,
        system: spec.system,
        // agent.json의 도구 설정은 API 형식 그대로다(lib/analysis/config.ts가 모양을 확인한다).
        tools: spec.tools as Anthropic.Beta.AgentCreateParams['tools'],
      })
      return { id: agent.id, version: agent.version }
    },
    async createEnvironment(spec) {
      const env = await client.beta.environments.create({
        name: spec.name,
        config: spec.config as Anthropic.Beta.EnvironmentCreateParams['config'],
      })
      return { id: env.id }
    },
    async uploadFile(file) {
      const uploaded = await client.beta.files.upload({
        file: await toFile(file.data, file.name, { type: file.mimeType }),
      })
      return { id: uploaded.id }
    },
    async createSession(spec) {
      const session = await client.beta.sessions.create({
        agent: { type: 'agent', id: spec.agent.id, version: spec.agent.version },
        environment_id: spec.environmentId,
        title: spec.title,
        metadata: spec.metadata,
        resources: spec.resources.map((r) => ({ type: 'file' as const, file_id: r.fileId, mount_path: r.mountPath })),
        budget: { type: 'limit', max_list_cost: { amount: String(spec.budgetCents), currency: 'USD' } },
      })
      return { id: session.id }
    },
    async sendEvents(sessionId, events) {
      await client.beta.sessions.events.send(sessionId, { events })
    },
    async listEvents(sessionId, query) {
      // 자동 쪽 넘김을 쓰지 않고 한 쪽만 읽는다. 다음 쪽은 서비스가 마지막 이벤트의 시각으로 다시 묻는다.
      const page = await client.beta.sessions.events.list(sessionId, {
        order: 'asc',
        limit: query.limit,
        ...(query.since ? { 'created_at[gte]': query.since } : {}),
      })
      return page.data.map(toAnalysisEvent)
    },
    async getSession(sessionId) {
      const session = await client.beta.sessions.retrieve(sessionId)
      return { status: session.status, listCostCents: centsOf(session.usage?.list_cost) }
    },
    async listSessionFiles(sessionId) {
      const files: SessionFile[] = []
      for await (const f of client.beta.files.list({ scope_id: sessionId, betas: [MA_BETA] })) {
        files.push({ id: f.id, filename: f.filename, sizeBytes: f.size_bytes, downloadable: f.downloadable !== false })
        if (files.length >= 1000) break
      }
      return files
    },
    async downloadFile(fileId) {
      const response = await client.beta.files.download(fileId)
      return new Uint8Array(await response.arrayBuffer())
    },
  }
}
