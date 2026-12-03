import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fail, ok } from '@/lib/actions/types'
import { loadAgentKit } from '@/lib/analysis/config'
import { createFakeApi } from '@/lib/analysis/fake'
import { cancel, collect, finishStopped, poll, resume, start, type ServiceContext } from '@/lib/analysis/service'
import { scopeBrief } from '@/lib/analysis/scope-brief'
import type { AnalysisApi, AnalysisRow, OutgoingEvent } from '@/lib/analysis/types'
import { MemoryDb } from './fixtures/analysis/memory-db'

// 분석 서비스 시험. Supabase는 메모리 DB, Anthropic은 가짜 API(고정 자료), 생성기는 vi.fn이다.

const FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'analysis')
const KIT = loadAgentKit()
const MODEL = { meta: { id: 'm', title: 't', levels: [] }, rows: [], faces: {}, lines: {}, names: {}, opens: {}, levels: [] }

type SpyApi = { [K in keyof Omit<AnalysisApi, 'fake'>]: ReturnType<typeof vi.fn<AnalysisApi[K]>> } & { fake: boolean }

// 서비스 시험의 기본 API는 실제 API 자리에 선다(fake: false). 그래야 analysis_config를 읽고 쓴다.
function spyApi(base: AnalysisApi = createFakeApi({ dir: FIXTURES }), fake = false): SpyApi {
  return {
    fake,
    createAgent: vi.fn(base.createAgent),
    createEnvironment: vi.fn(base.createEnvironment),
    uploadFile: vi.fn(base.uploadFile),
    createSession: vi.fn(base.createSession),
    sendEvents: vi.fn(base.sendEvents),
    listEvents: vi.fn(base.listEvents),
    getSession: vi.fn(base.getSession),
    listSessionFiles: vi.fn(base.listSessionFiles),
    downloadFile: vi.fn(base.downloadFile),
    deleteSession: vi.fn(base.deleteSession),
    deleteFile: vi.fn(base.deleteFile),
    updateBudget: vi.fn(base.updateBudget),
  }
}

let db: MemoryDb
let api: SpyApi
let generate: ReturnType<typeof vi.fn<NonNullable<ServiceContext['generate']>>>
let now: Date

function ctx(): ServiceContext {
  return { supabase: db.client(), api, kit: KIT, generate, now: () => now, sleep: async () => undefined }
}

function addCreated(name = 'plan.pdf', patch: Record<string, unknown> = {}): AnalysisRow {
  const row = db.addAnalysis({ pdf_name: name, pdf_path: `p/${name}`, ...patch })
  db.storage.drawings.set(`p/${name}`, { data: new Uint8Array([37, 80, 68, 70]) })
  return row as AnalysisRow
}

function current(id: string): AnalysisRow {
  return structuredClone(db.row('analyses', id)) as AnalysisRow
}

/** 시작 이벤트의 루브릭 글(서비스는 언제나 text 루브릭을 보낸다) */
function rubricText(outcome: Extract<OutgoingEvent, { type: 'user.define_outcome' }>): string {
  if (outcome.rubric.type !== 'text') throw new Error('text 루브릭이 아니다')
  return outcome.rubric.content
}

/** created → running(가짜 세션) */
async function started(name = 'plan.pdf', patch: Record<string, unknown> = {}): Promise<AnalysisRow> {
  return start(ctx(), addCreated(name, patch))
}

/** ready가 될 때까지(또는 running이 끝날 때까지) poll */
async function pollToEnd(row: AnalysisRow) {
  let r = row
  for (let i = 0; i < 20; i++) {
    const res = await poll(ctx(), r)
    r = res.row
    if (res.ready || r.status !== 'running') return res
  }
  throw new Error('끝나지 않았다')
}

beforeEach(() => {
  db = new MemoryDb()
  api = spyApi()
  generate = vi.fn<NonNullable<ServiceContext['generate']>>(async () => ok(MODEL))
  now = new Date('2026-11-30T01:00:00.000Z')
  delete process.env.FPA_ANALYSIS_FAKE_SCENARIO
})

describe('start', () => {
  it('세션에 PDF·키트를 마운트하고 금액 상한을 걸며, 시작 이벤트는 루브릭과 반복 상한이 든 user.define_outcome이다', async () => {
    const row = await started()

    expect(row.status).toBe('running')
    expect(row.session_id).toMatch(/^fake_normal_2000_/)
    expect(row.started_at).toBe(now.toISOString())
    expect(api.createSession).toHaveBeenCalledTimes(1)
    const spec = api.createSession.mock.calls[0][0]
    expect(spec.budgetCents).toBe(2000)
    expect(spec.agent).toEqual({ id: 'fake_agent', version: 1 })
    expect(spec.environmentId).toBe('fake_env')
    const mounts = spec.resources.map((r) => r.mountPath)
    expect(mounts).toContain(KIT.uploads.pdfMount)
    // 세션에 붙는 것은 사본이다. 처음 올린 PDF의 ID를 세션에 적어 두어야 나중에 세션을 지울 때 원본도 지울 수 있다.
    const pdfResource = spec.resources.find((r) => r.mountPath === KIT.uploads.pdfMount)
    expect(spec.metadata).toEqual({ analysis_id: row.id, pdf_file_id: pdfResource?.fileId })
    expect(api.deleteFile).not.toHaveBeenCalled()
    expect(mounts).toEqual(
      expect.arrayContaining(['/GUIDE.md', '/house-format.md', '/tools/fp_sheets.py', '/tools/fp_validate.py', '/generator/fpgen/core.py']),
    )
    const [sid, events] = api.sendEvents.mock.calls[0]
    expect(sid).toBe(row.session_id)
    expect(events).toHaveLength(1)
    const outcome = events[0] as Extract<OutgoingEvent, { type: 'user.define_outcome' }>
    expect(outcome.type).toBe('user.define_outcome')
    expect(outcome.description).toBe(KIT.session.outcomeDescription)
    expect(outcome.max_iterations).toBe(KIT.session.maxIterations)
    expect(outcome.rubric).toEqual({ type: 'text', content: expect.stringContaining('#') })
  })

  it('도장 범위가 있으면 user.define_outcome의 설명과 루브릭 끝에 빈 줄을 두고 범위 안내를 붙인다', async () => {
    await started('plan.pdf', { paint_scope: ['walls', 'downpipe'] })
    const outcome = api.sendEvents.mock.calls[0][1][0] as Extract<OutgoingEvent, { type: 'user.define_outcome' }>
    const brief = scopeBrief(['walls', 'downpipe'])
    expect(outcome.description).toBe(`${KIT.session.outcomeDescription}\n\n${brief}`)
    expect(rubricText(outcome).endsWith(`\n\n${brief}`)).toBe(true)
    expect(rubricText(outcome).startsWith('#')).toBe(true) // 원래 루브릭이 앞에 그대로 있다
  })

  it.each([
    ['범위 기능 전의 분석(null)', null],
    ['읽을 수 없는 값', ['paint']],
    ['빈 배열(DB를 직접 고친 경우)', []],
  ])('%s이면 설명과 루브릭에 아무것도 붙이지 않는다', async (_label, paint_scope) => {
    await started('plan.pdf', { paint_scope })
    const outcome = api.sendEvents.mock.calls[0][1][0] as Extract<OutgoingEvent, { type: 'user.define_outcome' }>
    expect(outcome.description).toBe(KIT.session.outcomeDescription)
    // 루브릭 자체(기준 7)에도 "도장 범위"라는 말이 있다. 붙는 안내의 제목으로 본다.
    expect(rubricText(outcome)).not.toContain('## 도장 범위 (')
    expect(rubricText(outcome)).not.toContain('고른 항목:')
  })

  it('에이전트·환경·키트는 해시가 같으면 다시 만들거나 올리지 않는다(PDF만 올린다)', async () => {
    await started('a.pdf')
    const kitUploads = api.uploadFile.mock.calls.length - 1
    expect(kitUploads).toBeGreaterThan(5)
    const config = db.row('analysis_config', true) as { kit: { hash: string; files: unknown[] }; agent_hash: string }
    expect(config.kit.files).toHaveLength(kitUploads)

    await started('b.pdf')
    expect(api.createAgent).toHaveBeenCalledTimes(1)
    expect(api.createEnvironment).toHaveBeenCalledTimes(1)
    expect(api.uploadFile).toHaveBeenCalledTimes(kitUploads + 2) // 두 번째는 PDF 하나만
    expect(api.uploadFile.mock.calls.at(-1)?.[0]).toMatchObject({ name: 'b.pdf', mimeType: 'application/pdf' })
  })

  it('가짜 분석은 analysis_config를 읽지도 쓰지도 않는다(가짜 ID를 실제 분석이 다시 쓰지 않게)', async () => {
    const config = db.row('analysis_config', true)!
    Object.assign(config, { agent_id: 'agent_real', agent_version: '3', agent_hash: 'h', environment_id: 'env_real', environment_hash: 'h' })
    const before = structuredClone(config)
    api = spyApi(undefined, true)

    const row = await started()

    expect(row.status).toBe('running')
    expect(api.createSession.mock.calls[0][0].agent).toEqual({ id: 'fake_agent', version: 1 })
    expect(db.row('analysis_config', true)).toEqual(before)
  })

  it('에이전트 설정이 바뀌면(해시가 다르면) 에이전트를 다시 만든다', async () => {
    await started('a.pdf')
    db.row('analysis_config', true)!.agent_hash = 'old'
    await started('b.pdf')
    expect(api.createAgent).toHaveBeenCalledTimes(2)
    expect(api.createEnvironment).toHaveBeenCalledTimes(1)
  })

  it('두 번 동시에 불러도 세션은 하나다(조건부 갱신에서 진 쪽은 아무것도 하지 않는다)', async () => {
    const row = addCreated()
    const [a, b] = await Promise.all([start(ctx(), row), start(ctx(), row)])
    expect(api.createSession).toHaveBeenCalledTimes(1)
    expect(api.createAgent).toHaveBeenCalledTimes(1)
    expect([a.status, b.status]).toContain('running')
    expect(current(row.id).status).toBe('running')
  })

  it('세션 만들기가 실패하면 방금 올린 도면 PDF를 Anthropic에서 지운다(주인 없는 사본이 남지 않게)', async () => {
    api.createSession.mockRejectedValueOnce(new Error('400 bad environment'))
    const row = addCreated('orphan.pdf')
    const next = await start(ctx(), row)
    expect(next.status).toBe('created')
    const uploadedPdf = await api.uploadFile.mock.results.at(-1)?.value
    expect(api.deleteFile).toHaveBeenCalledTimes(1)
    expect(api.deleteFile).toHaveBeenCalledWith(uploadedPdf.id)
  })

  it('세션을 만들기 전에 실패하면 created로 돌아가고 error를 적는다(다시 시작할 수 있다)', async () => {
    const row = db.addAnalysis({ pdf_path: 'p/missing.pdf' }) as AnalysisRow // Storage에 PDF가 없다
    const next = await start(ctx(), row)
    expect(next.status).toBe('created')
    expect(next.error).toMatch(/분석을 시작하지 못했습니다/)
    expect(next.session_id).toBeNull()
    expect(api.createSession).not.toHaveBeenCalled()

    db.storage.drawings.set('p/missing.pdf', { data: new Uint8Array([1]) })
    expect((await start(ctx(), next)).status).toBe('running')
  })

  it('세션을 만든 뒤 실패하면 failed다', async () => {
    api.sendEvents.mockRejectedValueOnce(new Error('boom'))
    const next = await started()
    expect(next.status).toBe('failed')
    expect(next.session_id).toMatch(/^fake_/)
    expect(next.error).toMatch(/세션을 시작한 뒤 실패/)
  })

  it('created가 아니면 아무것도 하지 않는다', async () => {
    const row = db.addAnalysis({ status: 'running' }) as AnalysisRow
    expect(await start(ctx(), row)).toEqual(row)
    expect(api.createSession).not.toHaveBeenCalled()
  })
})

describe('poll', () => {
  it('도구 호출 수·채점 결과·금액을 행에 쌓고, 확인이 필요한 호출에 거부로 답하며, end_turn이면 수령할 차례다', async () => {
    let row = await started()
    api.sendEvents.mockClear()

    let res = await poll(ctx(), row)
    expect(res.ready).toBe(false)
    row = res.row
    expect(row.tool_calls).toBe(3)
    expect(row.denied_tool_calls).toBe(1)
    expect(row.list_cost_cents).toBe(150)
    expect(api.sendEvents).toHaveBeenCalledTimes(1)
    const deny = api.sendEvents.mock.calls[0][1][0]
    expect(deny).toMatchObject({ type: 'user.tool_confirmation', result: 'deny' })

    res = await poll(ctx(), row)
    row = res.row
    expect(row.evaluations).toEqual([expect.objectContaining({ iteration: 0, result: 'needs_revision' })])
    expect(row.list_cost_cents).toBe(320)

    res = await pollToEnd(row)
    expect(res.ready).toBe(true)
    expect(res.row.status).toBe('running')
    expect(res.row.tool_calls).toBe(5)
    expect(res.row.denied_tool_calls).toBe(1)
    expect(res.row.list_cost_cents).toBe(520)
    expect(res.row.evaluations).toEqual([
      expect.objectContaining({ iteration: 0, result: 'needs_revision' }),
      expect.objectContaining({ iteration: 1, result: 'satisfied' }),
    ])

    // 끝 이벤트는 커서를 넘기지 않는다: 다시 물어도 ready이고 수는 늘지 않는다
    const again = await poll(ctx(), res.row)
    expect(again.ready).toBe(true)
    expect(again.row.tool_calls).toBe(5)
    expect(again.row.evaluations).toHaveLength(2)
  })

  it('두 화면이 같은 커서로 동시에 물어도 같은 이벤트를 두 번 세지 않는다', async () => {
    const row = await started()
    await Promise.all([poll(ctx(), row), poll(ctx(), row)])
    expect(current(row.id).tool_calls).toBe(3)
  })

  it('budget_reached면 stopped(budget_reached)이고 그 뒤에는 결과를 받지 않는다(Review Focus 3)', async () => {
    const row = await started('over-budget.pdf')
    const res = await pollToEnd(row)
    expect(res.ready).toBe(false)
    expect(res.row.status).toBe('stopped')
    expect(res.row.stop_reason).toBe('budget_reached')
    expect(res.row.list_cost_cents).toBe(2000)
    expect(res.row.finished_at).not.toBeNull()

    const after = await collect(ctx(), res.row)
    expect(after.status).toBe('stopped')
    expect(db.tables.houses).toHaveLength(0)
    expect(api.listSessionFiles).not.toHaveBeenCalled()
  })

  it('retries_exhausted면 failed와 오류 문구', async () => {
    const res = await pollToEnd(await started('fail.pdf'))
    expect(res.row.status).toBe('failed')
    expect(res.row.error).toMatch(/retries_exhausted/)
    expect(res.row.error).toMatch(/fake session error/)
  })

  it('시간 상한을 넘으면 user.interrupt를 보내고 stopped(timeout)', async () => {
    const row = await started()
    api.listEvents.mockResolvedValue([]) // 새 이벤트 없음
    api.sendEvents.mockClear()
    now = new Date(now.getTime() + (KIT.session.maxMinutes + 1) * 60_000)
    const res = await poll(ctx(), row)
    expect(api.sendEvents).toHaveBeenCalledWith(row.session_id, [{ type: 'user.interrupt' }])
    expect(res.row.status).toBe('stopped')
    expect(res.row.stop_reason).toBe('timeout')
  })

  it('running이 아니면 Anthropic을 부르지 않는다', async () => {
    for (const status of ['created', 'starting', 'collecting', 'done', 'failed', 'stopped'] as const) {
      const row = db.addAnalysis({ status, session_id: 'fake_normal_2000_x' }) as AnalysisRow
      const res = await poll(ctx(), row)
      expect(res).toEqual({ row, ready: false })
    }
    expect(api.listEvents).not.toHaveBeenCalled()
    expect(api.getSession).not.toHaveBeenCalled()
    expect(api.sendEvents).not.toHaveBeenCalled()
  })

  it('한 번의 poll은 이벤트 수 상한까지만 읽고 다음 poll에서 이어 읽는다', async () => {
    const row = await started()
    let n = 0
    // 끝없이 도구 호출이 이어지는 세션
    api.listEvents.mockImplementation(async (_sid, q) => {
      const startAt = q.since ? Date.parse(q.since) : 0
      return Array.from({ length: q.limit }, () => {
        n += 1
        return { id: `e${n}`, type: 'agent.tool_use', processedAt: new Date(startAt + n * 1000).toISOString() }
      })
    })
    const res = await poll(ctx(), row)
    expect(res.row.tool_calls).toBe(400)
    expect(api.listEvents.mock.calls.length).toBeLessThanOrEqual(5)
    expect(res.row.event_cursor).toMatch(/\|e\d+$/)
  })
})

describe('collect', () => {
  async function ready(name = 'plan.pdf', patch: Record<string, unknown> = {}) {
    const res = await pollToEnd(await started(name, patch))
    expect(res.ready).toBe(true)
    return res.row
  }

  it('분석의 도장 범위를 만든 집의 estimate.scope로 옮긴다(정해진 순서로 정리해서)', async () => {
    const done = await collect(ctx(), await ready('plan.pdf', { paint_scope: ['walls', 'ceil', 'downpipe'] }))
    expect(done.status).toBe('done')
    expect(db.tables.houses[0].estimate).toEqual({ exclude: [], items: [], scope: ['ceil', 'walls', 'downpipe'] })
  })

  it.each([
    ['범위 기능 전의 분석(null)', null],
    ['읽을 수 없는 값', ['paint']],
    ['빈 배열(DB를 직접 고친 경우)', []],
  ])('%s이면 집의 estimate에 scope 칸을 두지 않는다(예전 기본 범위로 읽힌다)', async (_label, paint_scope) => {
    const done = await collect(ctx(), await ready('plan.pdf', { paint_scope }))
    expect(done.status).toBe('done')
    const estimate = db.tables.houses[0].estimate
    expect(estimate).toEqual({ exclude: [], items: [] })
    expect(estimate).not.toHaveProperty('scope')
  })

  it('집을 만든다: review.items, sheets[].preview, analysis_id, 미리보기 경로', async () => {
    const row = await ready()
    const done = await collect(ctx(), row)

    expect(done.status).toBe('done')
    expect(done.finished_at).toBe(now.toISOString())
    expect(db.tables.houses).toHaveLength(1)
    const house = db.tables.houses[0] as Record<string, unknown> & {
      review: { items: { id: string }[]; resolved: object }
      sheets: { page: number; preview?: string; level?: number; toHouse?: object; title: string }[]
    }
    expect(done.house_id).toBe(house.id)
    expect(house.analysis_id).toBe(row.id)
    expect(house.status).toBe('draft')
    expect(house.title).toBe('Sample Plan-only House')
    expect(house.locality).toBe('Test fixture')
    expect(house.estimate).toEqual({ exclude: [], items: [] })
    expect(house.review.items.map((i) => i.id)).toEqual(['R1', 'R2', 'R3', 'R4', 'R5', 'R6'])
    expect(house.review.resolved).toEqual({})
    expect(house.sheets).toEqual([
      expect.objectContaining({
        page: 1,
        kind: 'plan',
        title: 'A-101 | GROUND FLOOR PLAN',
        level: 0,
        toHouse: { scale: 1.25, dx: -125, dz: -100 },
        preview: `${house.id}/page-01.png`,
      }),
    ])
    const preview = db.storage.previews.get(`${house.id}/page-01.png`)
    expect(preview?.contentType).toBe('image/png')
    expect(preview?.data.byteLength).toBeGreaterThan(1000)
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it('동시에 두 번 불러도 집은 한 채다(Review Focus 1)', async () => {
    const row = await ready()
    const [a, b] = await Promise.all([collect(ctx(), row), collect(ctx(), row)])
    expect(db.tables.houses).toHaveLength(1)
    expect(generate).toHaveBeenCalledTimes(1)
    expect(current(row.id).status).toBe('done')
    expect([a.status, b.status]).toContain('done')
  })

  it('내려받을 수 없는 파일(올린 입력의 사본)은 건너뛴다', async () => {
    await collect(ctx(), await ready())
    const downloaded = api.downloadFile.mock.calls.map(([id]) => id)
    expect(downloaded.length).toBeGreaterThan(0)
    expect(downloaded.some((id) => id.startsWith('fake_input'))).toBe(false)
  })

  it('house.json이 없으면 failed', async () => {
    const row = await ready()
    api.listSessionFiles.mockResolvedValue([
      { id: 'fake_input_plans', filename: 'plans.pdf', sizeBytes: 1, downloadable: false },
      { id: 'fake_out_review.json', filename: 'review.json', sizeBytes: 1, downloadable: true },
    ])
    const done = await collect(ctx(), row)
    expect(done.status).toBe('failed')
    // 어디서 실패했는지 남긴다(진행 표시가 '결과 받는 중'에서 멈춘 것으로 보인다)
    expect(done.stop_reason).toBe('collect')
    expect(done.error).toMatch(/house\.json/)
    expect(db.tables.houses).toHaveLength(0)
  })

  it('생성기가 거부하면 failed와 그 메시지, 집 없음(Review Focus 4)', async () => {
    const row = await ready('invalid.pdf')
    generate.mockResolvedValueOnce(fail('house', '방 living: level 7이 0~0 범위 밖입니다'))
    const done = await collect(ctx(), row)
    expect(done.status).toBe('failed')
    expect(done.stop_reason).toBe('collect')
    expect(done.error).toContain('방 living: level 7이 0~0 범위 밖입니다')
    expect(db.tables.houses).toHaveLength(0)
    // 가짜 invalid 시나리오는 house-invalid.json을 house.json으로 낸다
    const sent = generate.mock.calls[0][0] as { rooms: { level: number }[] }
    expect(sent.rooms[0].level).toBe(7)
  })

  it('생성기 서비스가 안 되면 running으로 되돌리고 다음 poll에서 다시 받는다', async () => {
    const row = await ready()
    generate.mockResolvedValueOnce(fail('generator', 'down'))
    const back = await collect(ctx(), row)
    expect(back.status).toBe('running')
    expect(back.error).toMatch(/다시 시도/)
    const res = await poll(ctx(), back)
    expect(res.ready).toBe(true)
    expect((await collect(ctx(), res.row)).status).toBe('done')
    expect(db.tables.houses).toHaveLength(1)
  })

  it('미리보기 올리기가 실패해도 집은 남기고 그 장의 preview만 비운다', async () => {
    const row = await ready()
    // 집 ID를 미리 알 수 없으므로 모든 previews 업로드를 실패시킨다
    const client = db.client()
    const failing = {
      ...client,
      storage: {
        from: (bucket: string) =>
          bucket === 'previews'
            ? { upload: async () => ({ data: null, error: { message: 'x' } }) }
            : client.storage.from(bucket),
      },
    } as unknown as ServiceContext['supabase']
    const done = await collect({ ...ctx(), supabase: failing }, row)
    expect(done.status).toBe('done')
    const house = db.tables.houses[0] as { sheets: { preview?: string }[] }
    expect(house.sheets).toHaveLength(1)
    expect(house.sheets[0].preview).toBeUndefined()
  })

  it('에이전트가 sheets.json에 적은 preview는 버리고 서버가 올린 경로만 쓴다', async () => {
    const row = await ready()
    const base = createFakeApi({ dir: FIXTURES })
    api.downloadFile.mockImplementation(async (id) => {
      if (id !== 'fake_out_sheets.json') return base.downloadFile(id)
      const sheets = [
        { page: 1, width: 842, height: 595, kind: 'plan', title_text: 'A', preview: 'other-house/page-01.png' },
        { page: 2, width: 842, height: 595, kind: 'other', title_text: 'B', preview: 'other-house/page-02.png' },
      ]
      return new TextEncoder().encode(JSON.stringify(sheets))
    })
    await collect(ctx(), row)
    const house = db.tables.houses[0] as { id: string; sheets: { page: number; preview?: string }[] }
    expect(house.sheets).toEqual([
      expect.objectContaining({ page: 1, preview: `${house.id}/page-01.png` }),
      expect.not.objectContaining({ preview: expect.anything() }),
    ])
  })

  it('채점을 끝내 통과하지 못해도 유효한 house.json이 있으면 집을 만든다', async () => {
    const res = await pollToEnd(await started('unsatisfied.pdf'))
    expect(res.ready).toBe(true)
    expect(res.row.evaluations).toEqual([
      expect.objectContaining({ result: 'needs_revision' }),
      expect.objectContaining({ result: 'max_iterations_reached' }),
    ])
    expect((await collect(ctx(), res.row)).status).toBe('done')
  })
})

describe('cancel', () => {
  it('running이면 user.interrupt를 보내고 stopped(canceled), created면 그대로 stopped', async () => {
    const row = await started()
    api.sendEvents.mockClear()
    const stopped = await cancel(ctx(), row)
    expect(api.sendEvents).toHaveBeenCalledWith(row.session_id, [{ type: 'user.interrupt' }])
    expect(stopped).toMatchObject({ status: 'stopped', stop_reason: 'canceled' })

    const created = addCreated('c.pdf')
    expect(await cancel({ supabase: db.client(), api: null }, created)).toMatchObject({ status: 'stopped', stop_reason: 'canceled' })
  })
})

// 금액 상한에 닿은 뒤의 두 길(5단계 작업 7): 상한을 올려 계속하기, 지금까지의 결과로 마무리하기.
// 상한에 닿은 세션은 끝난 것이 아니라 멈춘 상태다. 상한을 바꾸면 Anthropic이 멈춘 일을 자동으로 이어 간다.
describe('금액 상한에 닿은 뒤', () => {
  async function stoppedAtBudget(): Promise<AnalysisRow> {
    const res = await pollToEnd(await started('over-budget.pdf'))
    expect(res.row).toMatchObject({ status: 'stopped', stop_reason: 'budget_reached', list_cost_cents: 2000 })
    return res.row
  }

  describe('resume(상한을 올려 계속)', () => {
    it('세션의 상한을 올리고 running으로 되돌린다. 멈춤을 알린 이벤트는 다시 읽지 않는다', async () => {
      const row = await stoppedAtBudget()
      now = new Date(now.getTime() + 3 * 3600_000) // 세 시간 뒤에 이어 간다
      const result = await resume(ctx(), row, 3000)

      expect(result.ok).toBe(true)
      expect(api.updateBudget).toHaveBeenCalledWith(row.session_id, 3000)
      const next = current(row.id)
      expect(next).toMatchObject({ status: 'running', stop_reason: null, budget_cents: 3000, finished_at: null, error: null })
      expect(next.event_cursor).not.toBe(row.event_cursor)

      // 이어진 세션은 끝까지 가서 집을 만든다(멈춤 이벤트에서 다시 서지 않는다).
      const res = await pollToEnd(next)
      expect(res.ready).toBe(true)
      const done = await collect(ctx(), res.row)
      expect(done.status).toBe('done')
      expect(done.house_id).not.toBeNull()
      expect(done.list_cost_cents).toBeGreaterThan(2000)
    })

    it('멈춰 있던 시간은 시간 상한에 넣지 않는다(이어 가자마자 timeout으로 서지 않는다)', async () => {
      const row = await stoppedAtBudget()
      const ranMs = Date.parse(row.finished_at as string) - Date.parse(row.started_at as string)
      now = new Date(now.getTime() + 10 * 3600_000)
      await resume(ctx(), row, 3000)
      const next = current(row.id)
      expect(now.getTime() - Date.parse(next.started_at as string)).toBe(ranMs)
      const res = await poll(ctx(), next)
      expect(res.row.status).toBe('running')
    })

    it.each([
      ['지금 쓴 금액 이하', 2000],
      ['지금 상한 이하', 1500],
      ['한도($100) 초과', 10001],
      ['정수가 아님', 2500.5],
    ])('새 상한이 %s이면 거절하고 Anthropic을 부르지 않는다', async (_name, cents) => {
      const row = await stoppedAtBudget()
      expect(await resume(ctx(), row, cents)).toEqual({ ok: false, reason: 'budget' })
      expect(api.updateBudget).not.toHaveBeenCalled()
      expect(current(row.id).status).toBe('stopped')
    })

    it('상한에 닿아 멈춘 분석이 아니면 아무것도 하지 않는다', async () => {
      const running = await started()
      expect(await resume(ctx(), running, 3000)).toEqual({ ok: false, reason: 'state' })
      const canceled = await cancel(ctx(), await started('b.pdf'))
      expect(await resume(ctx(), canceled, 3000)).toEqual({ ok: false, reason: 'state' })
      expect(api.updateBudget).not.toHaveBeenCalled()
    })

    it('Anthropic이 상한 변경을 거절하면 멈춘 채로 둔다', async () => {
      const row = await stoppedAtBudget()
      api.updateBudget.mockRejectedValueOnce(new Error('400 budget.max_list_cost must be greater'))
      expect(await resume(ctx(), row, 3000)).toEqual({ ok: false, reason: 'remote' })
      expect(current(row.id)).toMatchObject({ status: 'stopped', stop_reason: 'budget_reached', budget_cents: 2000 })
    })

    it('두 번 동시에 눌러도 상한은 한 번만 올린다', async () => {
      const row = await stoppedAtBudget()
      const results = await Promise.all([resume(ctx(), row, 3000), resume(ctx(), row, 3000)])
      expect(results.filter((r) => r.ok)).toHaveLength(1)
      expect(api.updateBudget).toHaveBeenCalledTimes(1)
      expect(current(row.id).status).toBe('running')
    })
  })

  describe('finishStopped(지금까지의 결과로 마무리)', () => {
    it('세션에 집 원본이 있으면 초안 집을 만들고 done이 된다. 상한에서 마무리했다는 표시는 남는다', async () => {
      const row = await stoppedAtBudget()
      const done = await finishStopped(ctx(), row)
      expect(done).toMatchObject({ status: 'done', stop_reason: 'budget_reached', error: null })
      expect(done.house_id).not.toBeNull()
      expect(db.tables.houses).toHaveLength(1)
      expect(api.updateBudget).not.toHaveBeenCalled()
    })

    it('집 원본이 아직 없으면 집을 만들지 않고 멈춘 상태로 돌아간다(계속하기를 고를 수 있게)', async () => {
      const row = await stoppedAtBudget()
      api.listSessionFiles.mockResolvedValue([{ id: 'fake_input_plans', filename: 'plans.pdf', sizeBytes: 1, downloadable: false }])
      const back = await finishStopped(ctx(), row)
      expect(back).toMatchObject({ status: 'stopped', stop_reason: 'budget_reached', house_id: null })
      expect(back.error).toMatch(/house\.json/)
      expect(db.tables.houses).toHaveLength(0)
      // 다시 고를 수 있다: 상한을 올려 계속.
      expect((await resume(ctx(), back, 3000)).ok).toBe(true)
    })

    it('생성기가 집 원본을 거부해도 멈춘 상태로 돌아간다', async () => {
      const row = await stoppedAtBudget()
      generate.mockResolvedValueOnce({ ok: false, error: { code: 'house', message: '방 bed1: 천장 높이가 잘못됐습니다' } })
      const back = await finishStopped(ctx(), row)
      expect(back).toMatchObject({ status: 'stopped', stop_reason: 'budget_reached' })
      expect(back.error).toMatch(/천장 높이/)
    })

    it('상한에 닿아 멈춘 분석이 아니면 그대로 둔다. 두 번 눌러도 집은 한 채다', async () => {
      const canceled = await cancel(ctx(), await started('b.pdf'))
      expect((await finishStopped(ctx(), canceled)).status).toBe('stopped')
      expect(db.tables.houses).toHaveLength(0)

      const row = await stoppedAtBudget()
      await Promise.all([finishStopped(ctx(), row), finishStopped(ctx(), row)])
      expect(db.tables.houses).toHaveLength(1)
    })
  })
})
