import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PAINT_CATS, type PaintCat } from '@/lib/houses/paint-scope'
import { MemoryDb } from './fixtures/analysis/memory-db'

// 분석 Server Action 시험. Supabase는 메모리 DB, 세션은 가짜, 생성기는 vi.fn이다.
// Anthropic 클라이언트는 getAnalysisApi를 감싸 불렸는지 센다(실제 API는 만들지 않는다).

const fake = vi.hoisted(() => ({
  signedIn: true,
  db: null as unknown,
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  generateModel: vi.fn(),
  getAnalysisApi: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))
vi.mock('@/lib/generator/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/generator/client')>()),
  generateModel: fake.generateModel,
}))
vi.mock('@/lib/analysis/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/analysis/client')>()
  fake.getAnalysisApi.mockImplementation(original.getAnalysisApi)
  return { ...original, getAnalysisApi: fake.getAnalysisApi }
})

import {
  cancelAnalysis,
  createAnalysis,
  finishAnalysis,
  getAnalysis,
  listAnalyses,
  pollAnalysis,
  resumeAnalysis,
  startAnalysis,
} from '@/lib/actions/analyses'

const MODEL = { meta: { id: 'm', title: 't', levels: [] }, rows: [], faces: {}, lines: {}, names: {}, opens: {}, levels: [] }
const ID = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
/** 업로드 화면의 기본값(전부 켬) */
const SCOPE: PaintCat[] = [...PAINT_CATS]

let db: MemoryDb

beforeEach(() => {
  vi.clearAllMocks()
  db = new MemoryDb()
  fake.signedIn = true
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  })
  fake.createClient.mockImplementation(async () => db.client())
  fake.generateModel.mockResolvedValue({ ok: true, data: MODEL })
  process.env.FPA_ANALYSIS_FAKE = '1'
  process.env.FPA_ANALYSIS_FAKE_DIR = join('tests', 'fixtures', 'analysis')
  delete process.env.ANTHROPIC_API_KEY
  delete process.env.VERCEL_ENV
})

async function uploaded(name = 'plan.pdf', size = 4) {
  const res = await createAnalysis({ name, size, budgetUsd: 20, scope: SCOPE })
  if (!res.ok) throw new Error(res.error.message)
  db.storage.drawings.set(res.data.uploadPath, { data: new Uint8Array(size) })
  return res.data
}

describe('로그인하지 않으면', () => {
  it('여섯 action 모두 DB와 Anthropic을 부르지 않는다', async () => {
    fake.signedIn = false
    const calls = [
      () => createAnalysis({ name: 'a.pdf', size: 10, budgetUsd: 20, scope: SCOPE }),
      () => startAnalysis(ID),
      () => pollAnalysis(ID),
      () => cancelAnalysis(ID),
      () => getAnalysis(ID),
      () => listAnalyses(),
    ]
    for (const call of calls) await expect(call()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.getAnalysisApi).not.toHaveBeenCalled()
    expect(db.calls).toEqual([])
  })
})

describe('createAnalysis', () => {
  it.each([
    ['../x.pdf', 10, 20],
    ['a.exe', 10, 20],
    ['', 10, 20],
    ['   ', 10, 20],
    ['.pdf', 10, 20],
    [`${'a'.repeat(201)}.pdf`, 10, 20],
    ['a.pdf', 0, 20],
    ['a.pdf', 60 * 1024 * 1024, 20],
    ['a.pdf', 10, 0],
    ['a.pdf', 10, 500],
    ['a.pdf', 1.5, 20],
  ])('%s, %d B, $%d를 거부한다(Review Focus 2)', async (name, size, budgetUsd) => {
    const res = await createAnalysis({ name, size, budgetUsd, scope: SCOPE })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.code).toBe('validation')
    expect(db.tables.analyses).toHaveLength(0)
  })

  it('정상 입력에 <id>/<정리된 이름> 경로를 주고 행을 만든다', async () => {
    const res = await createAnalysis({ name: ' 12 Smith St\u0007 — 평면.PDF ', size: 1234, budgetUsd: 12.5, scope: SCOPE })
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.data.uploadPath).toBe(`${res.data.id}/12_Smith_St.pdf`)
    const row = db.row('analyses', res.data.id)!
    expect(row).toMatchObject({
      status: 'created',
      pdf_path: res.data.uploadPath,
      pdf_name: '12 Smith St — 평면.PDF',
      pdf_size: 1234,
      budget_cents: 1250,
    })
  })

  it('경로 구분자는 없애고, 한글만인 이름은 ASCII 경로로 바꾼다', async () => {
    const a = await createAnalysis({ name: 'dir/sub\\plan.pdf', size: 1, budgetUsd: 1, scope: SCOPE })
    expect(a.ok && a.data.uploadPath.endsWith('/dirsubplan.pdf')).toBe(true)
    const b = await createAnalysis({ name: '우리집.pdf', size: 1, budgetUsd: 100, scope: SCOPE })
    expect(b.ok && b.data.uploadPath.endsWith('/drawing.pdf')).toBe(true)
    if (b.ok) expect(db.row('analyses', b.data.id)?.pdf_name).toBe('우리집.pdf')
  })

  it.each([
    ['빈 범위', []],
    ['모르는 분류', ['walls', 'paint']],
    ['배열이 아님', 'walls'],
  ])('도장 범위가 %s이면 scope 칸 오류로 거부하고 행을 만들지 않는다', async (_label, scope) => {
    const res = await createAnalysis({ name: 'a.pdf', size: 10, budgetUsd: 20, scope: scope as PaintCat[] })
    expect(res).toMatchObject({ ok: false, error: { code: 'validation', fields: ['scope'] } })
    expect(db.tables.analyses).toHaveLength(0)
  })

  it('도장 범위는 중복을 없애고 정해진 순서로 paint_scope에 저장하고, 화면 값(scope)으로 돌려준다', async () => {
    const res = await createAnalysis({ name: 'a.pdf', size: 10, budgetUsd: 20, scope: ['downpipe', 'walls', 'ceil', 'walls'] })
    if (!res.ok) throw new Error(res.error.message)
    expect(db.row('analyses', res.data.id)?.paint_scope).toEqual(['ceil', 'walls', 'downpipe'])
    const view = await getAnalysis(res.data.id)
    expect(view.ok && view.data.scope).toEqual(['ceil', 'walls', 'downpipe'])
  })
})

describe('화면 값의 도장 범위(scope)', () => {
  it('범위 기능 전의 분석(null), 읽을 수 없는 값, 빈 배열은 null이다', async () => {
    for (const paint_scope of [null, ['paint'], { walls: true }, []]) {
      const row = db.addAnalysis({ paint_scope })
      const view = await getAnalysis(row.id as string)
      expect(view.ok && view.data.scope).toBeNull()
    }
    const list = await listAnalyses()
    expect(list.ok && list.data.map((v) => v.scope)).toEqual([null, null, null, null])
  })
})

describe('startAnalysis', () => {
  it('Storage에 파일이 없으면 거부하고 행은 created로 남는다', async () => {
    const res = await createAnalysis({ name: 'a.pdf', size: 10, budgetUsd: 20, scope: SCOPE })
    if (!res.ok) throw new Error()
    const started = await startAnalysis(res.data.id)
    expect(started.ok).toBe(false)
    if (!started.ok) expect(started.error.fields).toEqual(['file'])
    expect(db.row('analyses', res.data.id)?.status).toBe('created')
    expect(fake.getAnalysisApi).not.toHaveBeenCalled()
  })

  it('올린 파일 크기가 다르면 거부한다', async () => {
    const res = await createAnalysis({ name: 'a.pdf', size: 10, budgetUsd: 20, scope: SCOPE })
    if (!res.ok) throw new Error()
    db.storage.drawings.set(res.data.uploadPath, { data: new Uint8Array(11) })
    expect((await startAnalysis(res.data.id)).ok).toBe(false)
  })

  it('API 키가 없으면 config 오류를 주고 행은 created로 남는다', async () => {
    delete process.env.FPA_ANALYSIS_FAKE
    const { id } = await uploaded()
    const res = await startAnalysis(id)
    expect(res).toMatchObject({ ok: false, error: { code: 'config' } })
    expect(db.row('analyses', id)?.status).toBe('created')
  })

  it('Preview 환경에서는 키가 있어도 시작하지 않는다', async () => {
    delete process.env.FPA_ANALYSIS_FAKE
    process.env.ANTHROPIC_API_KEY = 'not-a-real-key'
    process.env.VERCEL_ENV = 'preview'
    const { id } = await uploaded()
    expect(await startAnalysis(id)).toMatchObject({ ok: false, error: { code: 'config' } })
    expect(db.row('analyses', id)?.status).toBe('created')
  })
})

describe('가짜 분석으로 처음부터 끝까지', () => {
  it('start → poll 몇 번 → 결과 수령 → done과 집', async () => {
    const { id } = await uploaded()
    const started = await startAnalysis(id)
    expect(started).toMatchObject({ ok: true, data: { status: 'running', budgetUsd: 20 } })

    let view = started.ok ? started.data : null
    for (let i = 0; i < 10 && view?.status === 'running'; i++) {
      const res = await pollAnalysis(id)
      if (!res.ok) throw new Error(res.error.message)
      view = res.data
    }
    expect(view).toMatchObject({
      status: 'done',
      toolCalls: 5,
      costUsd: 5.2,
      evaluations: [
        { iteration: 0, result: 'needs_revision' },
        { iteration: 1, result: 'satisfied' },
      ],
    })
    expect(view?.houseId).toBe(db.tables.houses[0].id)
    expect(view?.scope).toEqual(SCOPE)
    // 업로드 때 고른 범위가 집의 도장 설정으로 옮겨진다
    expect(db.tables.houses[0].estimate).toEqual({ exclude: [], items: [], scope: SCOPE })
    expect(fake.revalidatePath).toHaveBeenCalledWith('/houses')

    // 끝난 뒤에는 Anthropic을 부르지 않는다
    fake.getAnalysisApi.mockClear()
    expect((await pollAnalysis(id)).ok).toBe(true)
    expect(fake.getAnalysisApi).not.toHaveBeenCalled()
    expect((await getAnalysis(id)).ok).toBe(true)
    const list = await listAnalyses()
    expect(list.ok && list.data.map((v) => v.id)).toEqual([id])
  })

  it('cancelAnalysis: running이면 멈추고, created면 그대로 멈춘다', async () => {
    const a = await uploaded('a.pdf')
    await startAnalysis(a.id)
    expect(await cancelAnalysis(a.id)).toMatchObject({ ok: true, data: { status: 'stopped', stopReason: 'canceled' } })
    const b = await uploaded('b.pdf')
    expect(await cancelAnalysis(b.id)).toMatchObject({ ok: true, data: { status: 'stopped', stopReason: 'canceled' } })
    expect((await pollAnalysis(a.id)).ok).toBe(true)
  })

  it('없는 분석과 잘못된 ID', async () => {
    expect(await getAnalysis(ID)).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await pollAnalysis('nope')).toMatchObject({ ok: false, error: { code: 'validation' } })
  })
})

// 금액 상한에 닿은 뒤 사용자가 고르는 두 길(5단계 작업 7).
describe('금액 상한에 닿은 뒤', () => {
  async function pausedAtBudget() {
    const { id } = await uploaded('budget-plan.pdf')
    await startAnalysis(id)
    for (let i = 0; i < 10; i++) {
      const res = await pollAnalysis(id)
      if (res.ok && res.data.status !== 'running') break
    }
    const view = await getAnalysis(id)
    expect(view.ok && view.data).toMatchObject({ status: 'stopped', stopReason: 'budget_reached', budgetUsd: 20, costUsd: 20 })
    return id
  }

  async function pollUntilEnd(id: string) {
    for (let i = 0; i < 20; i++) {
      const res = await pollAnalysis(id)
      if (res.ok && res.data.status !== 'running' && res.data.status !== 'collecting') return res
    }
    throw new Error('끝나지 않았다')
  }

  it('resumeAnalysis: 상한을 올리면 이어서 끝까지 가고 집이 만들어진다', async () => {
    const id = await pausedAtBudget()
    const resumed = await resumeAnalysis(id, 30)
    expect(resumed.ok && resumed.data).toMatchObject({ status: 'running', stopReason: null, budgetUsd: 30 })
    const end = await pollUntilEnd(id)
    expect(end.ok && end.data.status).toBe('done')
    expect(end.ok && end.data.houseId).toBeTruthy()
    expect(db.tables.houses).toHaveLength(1)
  })

  it.each([
    ['지금 쓴 금액 이하', 20],
    ['한도 초과', 101],
    ['숫자가 아님', Number.NaN],
  ])('resumeAnalysis: 새 상한이 %s이면 거절하고 멈춘 채로 둔다', async (_name, budget) => {
    const id = await pausedAtBudget()
    expect(await resumeAnalysis(id, budget)).toMatchObject({ ok: false, error: { code: 'validation', fields: ['budgetUsd'] } })
    const view = await getAnalysis(id)
    expect(view.ok && view.data.status).toBe('stopped')
  })

  it('finishAnalysis: 지금까지의 결과로 초안 집을 만든다', async () => {
    const id = await pausedAtBudget()
    const done = await finishAnalysis(id)
    expect(done.ok && done.data).toMatchObject({ status: 'done', stopReason: 'budget_reached' })
    expect(done.ok && done.data.houseId).toBeTruthy()
    expect(fake.revalidatePath).toHaveBeenCalledWith('/houses')
  })

  it('finishAnalysis: 집을 만들 수 없으면 멈춘 상태로 돌아가고 이유를 알린다', async () => {
    const id = await pausedAtBudget()
    fake.generateModel.mockResolvedValueOnce({ ok: false, error: { code: 'house', message: '방 bed1: 천장 높이가 잘못됐습니다' } })
    const back = await finishAnalysis(id)
    expect(back.ok && back.data).toMatchObject({ status: 'stopped', stopReason: 'budget_reached', houseId: null })
    expect(back.ok && back.data.error).toMatch(/천장 높이/)
    expect(db.tables.houses).toHaveLength(0)
  })

  it('상한에서 멈춘 분석이 아니면 둘 다 거절한다. 로그인하지 않으면 부르지 못한다', async () => {
    const { id } = await uploaded()
    await startAnalysis(id)
    expect(await resumeAnalysis(id, 30)).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await finishAnalysis(id)).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await resumeAnalysis('nope', 30)).toMatchObject({ ok: false, error: { code: 'validation', fields: ['id'] } })
    expect(await finishAnalysis(ID)).toMatchObject({ ok: false, error: { code: 'not_found' } })
    fake.signedIn = false
    await expect(resumeAnalysis(id, 30)).rejects.toThrow('NEXT_REDIRECT')
    await expect(finishAnalysis(id)).rejects.toThrow('NEXT_REDIRECT')
  })
})
