import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFakeApi, scenarioFromName } from '@/lib/analysis/fake'
import type { AnalysisApi, AnalysisEvent } from '@/lib/analysis/types'

// 가짜 API: 상태를 물을 때마다 한 걸음씩 나아가 끝에 이르고, 같은 커서로 다시 물으면 같은 답을 준다.

const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'analysis')

async function sessionFor(api: AnalysisApi, pdfName: string, budgetCents = 2000) {
  const pdf = await api.uploadFile({ name: pdfName, data: new Uint8Array([1]), mimeType: 'application/pdf' })
  const kit = await api.uploadFile({ name: 'GUIDE.md', data: new Uint8Array([1]), mimeType: 'text/plain' })
  const { id } = await api.createSession({
    agent: { id: 'a', version: 1 },
    environmentId: 'e',
    title: 't',
    resources: [
      { fileId: kit.id, mountPath: '/GUIDE.md' },
      { fileId: pdf.id, mountPath: '/drawings/plans.pdf' },
    ],
    budgetCents,
    metadata: {},
  })
  return id
}

/** 서비스처럼 커서를 넘기며 끝(대기)까지 걸음을 모은다 */
async function walk(api: AnalysisApi, sid: string) {
  const steps: AnalysisEvent[][] = []
  let since: string | null = null
  let lastId: string | null = null
  for (let i = 0; i < 20; i++) {
    const batch: AnalysisEvent[] = await api.listEvents(sid, { since, limit: 100 })
    const at: number = lastId ? batch.findIndex((e) => e.id === lastId) : -1
    const fresh: AnalysisEvent[] = at >= 0 ? batch.slice(at + 1) : batch
    if (!fresh.length) break
    steps.push(fresh)
    const terminal = fresh.find((e) => e.type === 'session.status_idle')
    if (terminal) break
    const last: AnalysisEvent = fresh[fresh.length - 1]
    since = last.processedAt
    lastId = last.id
  }
  return steps
}

afterEach(() => {
  delete process.env.FPA_ANALYSIS_FAKE_SCENARIO
})

describe('가짜 분석 API', () => {
  it('물을 때마다 한 걸음: 도구 호출 → needs_revision → 도구 호출 → satisfied → 끝', async () => {
    const api = createFakeApi({ dir: FIXTURES })
    const sid = await sessionFor(api, '우리집 도면.pdf')
    expect(sid).toMatch(/^fake_normal_2000_/)
    const steps = await walk(api, sid)
    expect(steps).toHaveLength(5)
    expect(steps[0].filter((e) => e.type === 'agent.tool_use')).toHaveLength(3)
    expect(steps[1].find((e) => e.type === 'span.outcome_evaluation_end')?.result).toBe('needs_revision')
    expect(steps[2].some((e) => e.type === 'agent.tool_use')).toBe(true)
    expect(steps[3].find((e) => e.type === 'span.outcome_evaluation_end')?.result).toBe('satisfied')
    expect(steps[4]).toEqual([expect.objectContaining({ type: 'session.status_idle', stopReason: 'end_turn' })])
  })

  it('같은 커서로 다시 물으면 같은 답을 준다(프로세스가 바뀌어도: 새 인스턴스로 물어도 같다)', async () => {
    const api = createFakeApi({ dir: FIXTURES })
    const sid = await sessionFor(api, 'a.pdf')
    const first = await api.listEvents(sid, { since: null, limit: 100 })
    const since = first[first.length - 1].processedAt
    const a = await api.listEvents(sid, { since, limit: 100 })
    const b = await createFakeApi({ dir: FIXTURES }).listEvents(sid, { since, limit: 100 })
    expect(a).toEqual(b)
    expect(a[0].id).toBe(first[first.length - 1].id) // since는 그 시각을 포함한다
    expect(a.length).toBeGreaterThan(1)
  })

  it('시나리오는 PDF 이름이나 FPA_ANALYSIS_FAKE_SCENARIO로 고른다', async () => {
    expect(scenarioFromName('test-budget.pdf')).toBe('budget')
    expect(scenarioFromName('INVALID house.pdf')).toBe('invalid')
    expect(scenarioFromName('plan.pdf')).toBe('normal')
    process.env.FPA_ANALYSIS_FAKE_SCENARIO = 'fail'
    expect(scenarioFromName('plan.pdf')).toBe('fail')

    delete process.env.FPA_ANALYSIS_FAKE_SCENARIO
    const api = createFakeApi({ dir: FIXTURES })
    const steps = await walk(api, await sessionFor(api, 'budget-check.pdf', 500))
    const last = steps[steps.length - 1]
    expect(last.find((e) => e.type === 'session.usage')?.listCostCents).toBe(500)
    expect(last.at(-1)).toMatchObject({ type: 'session.status_idle', stopReason: 'budget_reached' })
  })

  it('세션 파일 목록에 입력 사본(내려받을 수 없음)과 산출물이 섞여 나오고, invalid는 생성기가 거부하는 집을 낸다', async () => {
    const api = createFakeApi({ dir: FIXTURES })
    const files = await api.listSessionFiles(await sessionFor(api, 'invalid.pdf'))
    expect(files.filter((f) => !f.downloadable).map((f) => f.filename)).toEqual(['plans.pdf', 'GUIDE.md'])
    expect(files.filter((f) => f.downloadable).map((f) => f.filename)).toEqual(['house.json', 'review.json', 'sheets.json', 'page-01.png'])
    const house = files.find((f) => f.filename === 'house.json')!
    const parsed = JSON.parse(new TextDecoder().decode(await api.downloadFile(house.id)))
    expect(parsed.rooms[0].level).toBe(7)
    await expect(api.downloadFile('fake_out_../.env.local')).rejects.toThrow()
    await expect(api.downloadFile('fake_input_plans')).rejects.toThrow()
  })
})
