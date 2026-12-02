import 'server-only'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { AnalysisApi, AnalysisEvent, SessionFile } from './types'

// 가짜 분석(FPA_ANALYSIS_FAKE=1). Anthropic을 부르지 않고 고정 자료(FPA_ANALYSIS_FAKE_DIR, 기본 tests/fixtures/analysis)로
// 진행을 흉내 낸다. 화면 작업과 화면 확인용이다.
//
// 진행은 프로세스 메모리에 두지 않는다. 세션 ID에 시나리오와 금액 상한을 적고, 이벤트 목록은 시나리오마다 정해져 있다.
// 서비스가 이벤트 커서(마지막으로 본 이벤트의 시각)를 넘기면 그 다음 "한 걸음"의 이벤트를 준다.
// 같은 커서로 다시 물으면 같은 답을 주므로 개발 서버가 다시 시작돼도 이어진다.
//
// 시나리오(FPA_ANALYSIS_FAKE_SCENARIO가 있으면 그것, 없으면 올린 PDF 이름에 든 낱말로 고른다):
//   normal      도구 호출 → 1차 채점 needs_revision → 도구 호출 → 2차 채점 satisfied → 끝(end_turn) → 집 생성
//   unsatisfied 채점이 끝내 통과하지 못함(needs_revision → max_iterations_reached) → 끝 → 집은 만든다(초안)
//   budget      금액 상한에 걸려 멈춤(budget_reached) → stopped, 집 없음.
//               상한을 올려 이어 가면(서비스가 멈춤 이벤트 뒤로 커서를 옮긴다) 채점을 통과하고 끝난다 → 집 생성.
//               "지금까지의 결과로 마무리"를 고르면 고정 자료의 house.json으로 집을 만든다.
//   invalid     끝까지 가지만 house.json이 생성기가 거부하는 집(house-invalid.json) → failed
//   fail        세션 오류(retries_exhausted) → failed

export const FAKE_SCENARIOS = ['normal', 'unsatisfied', 'budget', 'invalid', 'fail'] as const
export type FakeScenario = (typeof FAKE_SCENARIOS)[number]

const BASE_TIME = Date.UTC(2026, 0, 1)
const FILE_PREFIX = 'fake_file_'
const OUT_PREFIX = 'fake_out_'
const SAFE_NAME = /^[A-Za-z0-9._-]{1,100}$/

type Step = Omit<AnalysisEvent, 'id' | 'processedAt'>[]

function tool(name: string, needsConfirmation = false): Step[number] {
  return { type: 'agent.tool_use', toolName: name, needsConfirmation }
}
function usage(cents: number): Step[number] {
  return { type: 'session.usage', listCostCents: cents }
}
function evaluation(iteration: number, result: string, explanation: string): Step {
  return [
    { type: 'span.outcome_evaluation_start', iteration },
    { type: 'span.outcome_evaluation_end', iteration, result, explanation },
  ]
}
function idle(stopReason: string): Step[number] {
  return { type: 'session.status_idle', stopReason }
}

function stepsFor(scenario: FakeScenario, budgetCents: number): Step[] {
  const start: Step = [
    { type: 'session.status_running' },
    tool('bash'),
    tool('bash', true), // 확인이 필요한 호출(서비스가 거부로 답한다)
    tool('write'),
    usage(Math.min(150, budgetCents)),
  ]
  switch (scenario) {
    case 'budget':
      return [
        start,
        [tool('bash'), tool('bash')],
        [usage(budgetCents), idle('budget_reached')],
        // 여기부터는 상한을 올려 이어 간 뒤에만 읽힌다.
        [{ type: 'session.status_running' }, tool('write'), usage(budgetCents + 150)],
        [...evaluation(0, 'satisfied', 'Fake: all criteria met.'), usage(budgetCents + 220)],
        [idle('end_turn')],
      ]
    case 'fail':
      return [start, [{ type: 'session.error', errorMessage: 'unknown_error: fake session error' }, idle('retries_exhausted')]]
    case 'unsatisfied':
      return [
        start,
        [...evaluation(0, 'needs_revision', 'Fake: two rooms are missing ceilings.'), usage(320)],
        [tool('bash'), tool('write'), usage(450)],
        [...evaluation(1, 'max_iterations_reached', 'Fake: one room is still missing a ceiling.'), usage(520)],
        [idle('end_turn')],
      ]
    default:
      return [
        start,
        [...evaluation(0, 'needs_revision', 'Fake: two rooms are missing ceilings.'), usage(320)],
        [tool('bash'), tool('write'), usage(450)],
        [...evaluation(1, 'satisfied', 'Fake: all criteria met.'), usage(520)],
        [idle('end_turn')],
      ]
  }
}

type Timeline = { events: AnalysisEvent[]; stepEnd: number[] }

function timeline(scenario: FakeScenario, budgetCents: number): Timeline {
  const events: AnalysisEvent[] = []
  const stepEnd: number[] = []
  stepsFor(scenario, budgetCents).forEach((step) => {
    for (const e of step) {
      const n = events.length
      events.push({ ...e, id: `fevt_${String(n).padStart(4, '0')}`, processedAt: new Date(BASE_TIME + n * 1000).toISOString() })
    }
    stepEnd.push(events.length - 1)
  })
  return { events, stepEnd }
}

/** since(포함) 다음의 한 걸음. since가 이미 본 마지막 이벤트를 가리키면 그 이벤트와 다음 걸음을 준다(서비스가 겹친 것을 버린다). */
export function fakeStep(t: Timeline, since: string | null): AnalysisEvent[] {
  if (!t.events.length) return []
  if (since === null) return t.events.slice(0, t.stepEnd[0] + 1)
  const at = t.events.findIndex((e) => e.processedAt !== null && e.processedAt >= since)
  if (at < 0) return []
  const exact = t.events[at].processedAt === since
  const stepOf = (i: number) => t.stepEnd.findIndex((end) => i <= end)
  const step = exact && t.stepEnd.includes(at) ? stepOf(at + 1) : stepOf(at)
  if (step < 0) return t.events.slice(at, at + 1)
  return t.events.slice(at, t.stepEnd[step] + 1)
}

function encodeName(name: string): string {
  return Buffer.from(name, 'utf8').toString('base64url')
}
function decodeName(fileId: string): string | null {
  if (!fileId.startsWith(FILE_PREFIX)) return null
  try {
    return Buffer.from(fileId.slice(FILE_PREFIX.length), 'base64url').toString('utf8')
  } catch {
    return null
  }
}

export function scenarioFromName(name: string): FakeScenario {
  const env = process.env.FPA_ANALYSIS_FAKE_SCENARIO
  if (env && (FAKE_SCENARIOS as readonly string[]).includes(env)) return env as FakeScenario
  const lower = name.toLowerCase()
  return FAKE_SCENARIOS.find((s) => s !== 'normal' && lower.includes(s)) ?? 'normal'
}

function parseSessionId(sessionId: string): { scenario: FakeScenario; budgetCents: number } | null {
  const m = /^fake_([a-z]+)_(\d+)_[A-Za-z0-9-]+$/.exec(sessionId)
  if (!m || !(FAKE_SCENARIOS as readonly string[]).includes(m[1])) return null
  return { scenario: m[1] as FakeScenario, budgetCents: Number(m[2]) }
}

function fakeDir(dir?: string): string {
  const d = dir ?? process.env.FPA_ANALYSIS_FAKE_DIR ?? join('tests', 'fixtures', 'analysis')
  // 가짜 분석은 개발에서만 쓴다(운영에서는 client.ts가 막는다). 고정 자료를 배포 묶음에 넣지 않게 추적에서 뺀다.
  return isAbsolute(d) ? d : join(/*turbopackIgnore: true*/ process.cwd(), d)
}

export function createFakeApi(options: { dir?: string } = {}): AnalysisApi {
  const dir = fakeDir(options.dir)
  const session = (sessionId: string) => {
    const parsed = parseSessionId(sessionId)
    if (!parsed) throw new Error(`가짜 세션이 아닙니다: ${sessionId}`)
    return parsed
  }

  return {
    fake: true,
    async createAgent() {
      return { id: 'fake_agent', version: 1 }
    },
    async createEnvironment() {
      return { id: 'fake_env' }
    },
    async uploadFile(file) {
      return { id: `${FILE_PREFIX}${encodeName(file.name)}` }
    },
    async createSession(spec) {
      const pdf = spec.resources
        .map((r) => decodeName(r.fileId))
        .find((name): name is string => !!name && name.toLowerCase().endsWith('.pdf'))
      return { id: `fake_${scenarioFromName(pdf ?? '')}_${spec.budgetCents}_${randomUUID()}` }
    },
    async sendEvents(sessionId) {
      session(sessionId) // 거부 답·interrupt는 받기만 한다
    },
    async listEvents(sessionId, query) {
      const { scenario, budgetCents } = session(sessionId)
      return fakeStep(timeline(scenario, budgetCents), query.since).slice(0, query.limit)
    },
    async getSession(sessionId) {
      session(sessionId)
      return { status: 'running', listCostCents: null } // 금액은 session.usage 이벤트로 준다
    },
    async listSessionFiles(sessionId) {
      const { scenario } = session(sessionId)
      const files: SessionFile[] = [
        // 실제 세션처럼 올린 입력의 사본이 섞여 나온다(내려받을 수 없다)
        { id: 'fake_input_plans', filename: 'plans.pdf', sizeBytes: 1000, downloadable: false },
        { id: 'fake_input_guide', filename: 'GUIDE.md', sizeBytes: 1000, downloadable: false },
      ]
      if (!existsSync(dir)) return files
      const names = readdirSync(dir).sort()
      const out = (filename: string, source: string) => {
        if (names.includes(source)) {
          files.push({ id: `${OUT_PREFIX}${source}`, filename, sizeBytes: readFileSync(join(dir, source)).length, downloadable: true })
        }
      }
      out('house.json', scenario === 'invalid' ? 'house-invalid.json' : 'house.json')
      out('review.json', 'review.json')
      out('sheets.json', 'sheets.json')
      for (const name of names) if (/^page-\d{2}\.png$/.test(name)) out(name, name)
      out('log.md', 'log.md')
      return files
    },
    async deleteSession() {
      // 가짜 세션은 Anthropic에 없다. 지울 것이 없다.
    },
    async deleteFile() {},
    async updateBudget(sessionId) {
      session(sessionId) // 가짜 세션은 상한을 따로 적어 두지 않는다. 이어지는 이벤트는 시나리오에 정해져 있다.
    },
    async downloadFile(fileId) {
      const name = fileId.startsWith(OUT_PREFIX) ? fileId.slice(OUT_PREFIX.length) : ''
      if (!SAFE_NAME.test(name)) throw new Error('내려받을 수 없는 파일입니다')
      return new Uint8Array(readFileSync(join(dir, name)))
    },
  }
}
