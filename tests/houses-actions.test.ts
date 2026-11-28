import { beforeEach, describe, expect, it, vi } from 'vitest'

// Supabase·생성기·세션은 가짜다. DB 호출은 테이블과 메서드 사슬을 기록한다.

type Call = { method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  result: { data: null, error: null } as DbResult,
  calls: [] as Call[],
  tables: [] as string[],
  generateModel: vi.fn(),
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))
vi.mock('@/lib/generator/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/generator/client')>()),
  generateModel: fake.generateModel,
}))

import { createHouse, getHouse, listHouses, previewModel, saveHouse } from '@/lib/actions/houses'
import { emptyEstimate } from '@/lib/houses/estimate'

const ID = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
const UPDATED = '2026-11-28T03:00:00.000Z'

const source = {
  format: 1,
  meta: { id: 'bellara', title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW' },
  rooms: [{ id: 'bed1' }],
}

function makeModel(n: number) {
  return {
    meta: { id: 'bellara', title: '4 Bellara Avenue', levels: [{ ko: '1층', en: 'Ground' }] },
    rows: [{ l: 0, c: 'walls', o: 'bed1', n }],
    faces: {},
    lines: {},
    names: { bed1: ['Bedroom 1', '침실 1'] },
    opens: {},
    levels: [{ bed1: 6 }],
  }
}

const generated = makeModel(42)
const summaryRow = { id: ID, title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW', status: 'draft', updated_at: UPDATED }

function queryBuilder() {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'order', 'limit', 'single', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      fake.calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.result).then(resolve, reject)
  return builder
}

function callArgs(method: string): unknown[] {
  const call = fake.calls.find((c) => c.method === method)
  if (!call) throw new Error(`${method}가 불리지 않았다`)
  return call.args
}

beforeEach(() => {
  vi.clearAllMocks()
  fake.signedIn = true
  fake.calls = []
  fake.tables = []
  fake.result = { data: null, error: null }
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  })
  fake.createClient.mockImplementation(async () => ({
    from: (table: string) => {
      fake.tables.push(table)
      return queryBuilder()
    },
  }))
  fake.generateModel.mockResolvedValue({ ok: true, data: generated })
})

describe('saveHouse', () => {
  it('입력에 섞여 온 model을 무시하고 generateModel(source)의 결과를 한 번의 update로 저장한다', async () => {
    fake.result = { data: [summaryRow], error: null }
    const forged = makeModel(99999)
    const estimate = { ...emptyEstimate(), rates: { walls: 25 } }
    const input = { source, estimate, status: 'confirmed' as const, model: forged }

    const result = await saveHouse(ID, input)

    expect(result).toEqual({
      ok: true,
      data: { id: ID, title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW', status: 'draft', updatedAt: UPDATED },
    })
    expect(fake.generateModel).toHaveBeenCalledTimes(1)
    expect(fake.generateModel).toHaveBeenCalledWith(source)
    expect(fake.tables).toEqual(['houses'])
    expect(fake.calls.filter((c) => c.method === 'update')).toHaveLength(1)
    const [payload] = callArgs('update') as [Record<string, unknown>]
    expect(payload).toEqual({
      title: '4 Bellara Avenue',
      locality: 'North Narrabeen, NSW',
      status: 'confirmed',
      source,
      model: generated,
      estimate,
    })
    expect(JSON.stringify(payload)).not.toContain('99999')
    expect(callArgs('eq')).toEqual(['id', ID])
  })

  it('0행이면(없는 집·권한 없음) 실패다', async () => {
    fake.result = { data: [], error: null }
    const result = await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('not_found')
    expect(fake.revalidatePath).not.toHaveBeenCalled()
  })

  it('DB 오류면 실패이고 오류 내용을 내보내지 않는다', async () => {
    fake.result = { data: null, error: { message: 'permission denied for table houses' } }
    const result = await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('internal')
      expect(result.error.message).not.toContain('permission')
    }
  })

  it.each([
    ['uuid가 아닌 id', 'abc', { source, estimate: emptyEstimate(), status: 'draft' }, 'id'],
    ['잘못된 견적 설정', ID, { source, estimate: { rates: { walls: -5 } }, status: 'draft' }, 'estimate'],
    ['모르는 상태', ID, { source, estimate: emptyEstimate(), status: 'sent' }, 'status'],
    ['제목 없는 원본', ID, { source: { meta: { id: 'x' } }, estimate: emptyEstimate(), status: 'draft' }, 'source'],
  ])('%s은 생성기와 DB를 부르지 않는다', async (_name, id, input, field) => {
    const result = await saveHouse(id, input as Parameters<typeof saveHouse>[1])
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('validation')
      expect(result.error.fields).toContain(field)
    }
    expect(fake.generateModel).not.toHaveBeenCalled()
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('생성기가 거부하면(Review Focus 3)', () => {
  const message = '방 bed1: 천장 높이(ceiling.rl 5.9)가 바닥(rl 6)보다 높아야 합니다'

  beforeEach(() => {
    fake.generateModel.mockResolvedValue({ ok: false, error: { code: 'house', message } })
  })

  it.each([
    ['saveHouse', () => saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })],
    ['createHouse', () => createHouse(source)],
    ['previewModel', () => previewModel(source)],
  ])('%s는 house 오류와 그 메시지를 돌려주고 DB를 부르지 않는다', async (_name, run) => {
    const result = await run()
    expect(result).toEqual({ ok: false, error: { code: 'house', message } })
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.calls).toEqual([])
  })

  it('생성기 서비스 실패는 화면 문구(generator)로 바꾸고 DB를 부르지 않는다', async () => {
    fake.generateModel.mockResolvedValue({ ok: false, error: { code: 'generator', message: '내부 문구' } })
    const result = await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('generator')
      expect(result.error.message).not.toBe('내부 문구')
    }
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('로그인하지 않으면', () => {
  it.each([
    ['listHouses', () => listHouses()],
    ['getHouse', () => getHouse(ID)],
    ['createHouse', () => createHouse(source)],
    ['previewModel', () => previewModel(source)],
    ['saveHouse', () => saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })],
  ])('%s는 DB와 생성기를 부르지 않는다', async (_name, run) => {
    fake.signedIn = false
    await expect(run()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.requireUser).toHaveBeenCalledTimes(1)
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.generateModel).not.toHaveBeenCalled()
  })
})

describe('listHouses', () => {
  it('source·model을 읽지도 돌려주지도 않는다', async () => {
    // DB가 큰 칸을 돌려줘도(가짜) 결과에는 목록 칸만 남는다.
    fake.result = { data: [{ ...summaryRow, source, model: generated, estimate: {} }], error: null }

    const result = await listHouses()

    const [columns] = callArgs('select') as [string]
    expect(columns).not.toMatch(/source|model|estimate|\*/)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([
      { id: ID, title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW', status: 'draft', updatedAt: UPDATED },
    ])
    expect(Object.keys(result.data[0])).not.toEqual(expect.arrayContaining(['source']))
    expect(JSON.stringify(result.data)).not.toMatch(/"(source|model)"/)
    expect(callArgs('order')).toEqual(['updated_at', { ascending: false }])
  })
})

describe('getHouse', () => {
  it('집을 읽고 DB의 {} 견적 설정은 기본값으로 채운다', async () => {
    fake.result = { data: { ...summaryRow, source, model: generated, estimate: {} }, error: null }
    const result = await getHouse(ID)
    expect(result).toEqual({
      ok: true,
      data: {
        id: ID,
        title: '4 Bellara Avenue',
        locality: 'North Narrabeen, NSW',
        status: 'draft',
        updatedAt: UPDATED,
        source,
        model: generated,
        estimate: emptyEstimate(),
      },
    })
    expect(callArgs('eq')).toEqual(['id', ID])
  })

  it('없으면 not_found, uuid가 아니면 DB를 부르지 않는다', async () => {
    fake.result = { data: null, error: null }
    const missing = await getHouse(ID)
    expect(missing.ok === false && missing.error.code).toBe('not_found')

    vi.clearAllMocks()
    const invalid = await getHouse('../etc/passwd')
    expect(invalid.ok === false && invalid.error.code).toBe('validation')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('createHouse', () => {
  it('생성한 모델로 초안을 넣는다(트리거가 적는 칸은 보내지 않는다)', async () => {
    fake.result = { data: summaryRow, error: null }
    const result = await createHouse(source)
    expect(result.ok).toBe(true)
    const [payload] = callArgs('insert') as [Record<string, unknown>]
    expect(payload).toEqual({
      title: '4 Bellara Avenue',
      locality: 'North Narrabeen, NSW',
      status: 'draft',
      source,
      model: generated,
      estimate: emptyEstimate(),
    })
  })

  it('새 집의 견적 설정은 회사 기본 단가·횟수·도포율로 시작한다', async () => {
    fake.result = { data: { ...summaryRow, default_rates: { walls: 16, ceil: 14, doorEach: 110 }, paint: { coats: 3, spread: 12 } }, error: null }
    const result = await createHouse(source)
    expect(result.ok).toBe(true)
    expect(fake.tables).toEqual(['company_settings', 'houses'])
    const [payload] = callArgs('insert') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({
      ...emptyEstimate(),
      rates: { walls: 16, ceil: 14 },
      coats: { walls: 3, ceil: 3, doors: 3, clad: 3, eaves: 3 },
      spread: 12,
    })
  })
})

describe('previewModel', () => {
  it('생성만 하고 DB를 부르지 않는다', async () => {
    const result = await previewModel(source)
    expect(result).toEqual({ ok: true, data: generated })
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})
