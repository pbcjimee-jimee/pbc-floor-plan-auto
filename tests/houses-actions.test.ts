import { beforeEach, describe, expect, it, vi } from 'vitest'

// Supabase·생성기·세션은 가짜다. DB 호출은 테이블과 메서드 사슬을 기록한다.

type Call = { table: string; method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  result: { data: null, error: null } as DbResult,
  /** 차례로 돌려줄 결과(비면 result). 한 action이 DB를 여러 번 부를 때 쓴다. */
  results: [] as DbResult[],
  calls: [] as Call[],
  tables: [] as string[],
  generateModel: vi.fn(),
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  createSignedUrls: vi.fn(),
  buckets: [] as string[],
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))
vi.mock('@/lib/generator/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/generator/client')>()),
  generateModel: fake.generateModel,
}))

import { createHouse, getHouse, getSheetPreviewUrls, listHouses, previewModel, saveHouse } from '@/lib/actions/houses'
import { emptyEstimate } from '@/lib/houses/estimate'
import { emptyReview } from '@/lib/houses/review'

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
const SUMMARY_SELECT = 'id, title, locality, status, updated_at'
const summaryRow = { id: ID, title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW', status: 'draft', updated_at: UPDATED }

function queryBuilder(table: string) {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'order', 'limit', 'single', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      fake.calls.push({ table, method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.results.shift() ?? fake.result).then(resolve, reject)
  return builder
}

/** 그 표에 대한 호출의 메서드 이름(차례대로) */
function methodsOn(table: string): string[] {
  return fake.calls.filter((c) => c.table === table).map((c) => c.method)
}

/** 그 표에 넣은 값들(차례대로) */
function insertsInto(table: string): unknown[] {
  return fake.calls.filter((c) => c.table === table && c.method === 'insert').map((c) => c.args[0])
}

// saveHouse의 DB 결과 차례: 저장된 값 읽기 → 기록이 있는지 → (기록이 없으면 저장 전 상태 읽기) → update → 기록 넣기.
const HAS_HISTORY: DbResult = { data: [{ id: 'v-old' }], error: null }
const INSERTED: DbResult = { data: null, error: null }

/** 기록이 이미 있는 집의 저장 결과 차례 */
function saveResults(stored: unknown): DbResult[] {
  return [{ data: stored, error: null }, HAS_HISTORY, { data: [summaryRow], error: null }, INSERTED]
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
  fake.results = []
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  })
  fake.buckets = []
  fake.createClient.mockImplementation(async () => ({
    from: (table: string) => {
      fake.tables.push(table)
      return queryBuilder(table)
    },
    storage: {
      from: (bucket: string) => {
        fake.buckets.push(bucket)
        return { createSignedUrls: fake.createSignedUrls }
      },
    },
  }))
  fake.createSignedUrls.mockImplementation(async (paths: string[], seconds: number) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://storage.test/${path}?e=${seconds}`, signedURL: null, error: null })),
    error: null,
  }))
  fake.generateModel.mockResolvedValue({ ok: true, data: generated })
})

describe('saveHouse', () => {
  it('입력에 섞여 온 model을 무시하고 generateModel(source)의 결과를 한 번의 update로 저장한다', async () => {
    fake.result = { data: [summaryRow], error: null }
    const forged = makeModel(99999)
    const estimate = { ...emptyEstimate(), exclude: ['0|bed1|walls'] }
    const input = { source, estimate, status: 'confirmed' as const, model: forged }

    const result = await saveHouse(ID, input)

    expect(result).toEqual({
      ok: true,
      data: { id: ID, title: '4 Bellara Avenue', locality: 'North Narrabeen, NSW', status: 'draft', updatedAt: UPDATED, historySaved: true },
    })
    expect(fake.generateModel).toHaveBeenCalledTimes(1)
    expect(fake.generateModel).toHaveBeenCalledWith(source)
    // 저장된 estimate 읽기 → 기록이 있는지 → update → 기록 넣기
    expect(fake.tables).toEqual(['houses', 'house_versions', 'houses', 'house_versions'])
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
    expect(insertsInto('house_versions')).toEqual([])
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
    ['잘못된 도장 설정', ID, { source, estimate: { exclude: ['bed1|walls'] }, status: 'draft' }, 'estimate'],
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

describe('saveHouse의 확인 표시(resolved)', () => {
  const storedReview = {
    items: [
      { id: 'R1', severity: 'check', where: { level: 0 }, message: { ko: '저장된 문구 1', en: 'Stored 1' } },
      { id: 'R2', severity: 'site', where: {}, message: { ko: '저장된 문구 2' } },
    ],
    resolved: { R2: true },
  }

  it('저장된 항목은 그대로 두고 resolved만 바꾼다(없는 id는 버린다)', async () => {
    fake.results = saveResults({ review: storedReview })
    const result = await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft', resolved: ['R1', 'R9'] })
    expect(result.ok).toBe(true)
    expect(methodsOn('houses')).toEqual(['select', 'eq', 'maybeSingle', 'update', 'eq', 'select'])
    expect(callArgs('select')).toEqual(['estimate, review'])
    const [payload] = callArgs('update') as [{ review: unknown }]
    expect(payload.review).toEqual({ items: storedReview.items, resolved: { R1: true } })
  })

  it('클라이언트가 항목 문구나 review를 섞어 보내도 저장된 문구를 쓴다', async () => {
    fake.results = saveResults({ review: storedReview })
    const forged = {
      source,
      estimate: emptyEstimate(),
      status: 'draft' as const,
      resolved: ['R2'],
      review: { items: [{ id: 'R1', severity: 'check', where: {}, message: { ko: '<img src=x onerror=alert(1)>' } }], resolved: {} },
      items: [{ id: 'R3', severity: 'check', where: {}, message: { ko: '끼워 넣은 항목' } }],
    }
    const result = await saveHouse(ID, forged)
    expect(result.ok).toBe(true)
    const [payload] = callArgs('update') as [{ review: unknown }]
    expect(payload.review).toEqual({ items: storedReview.items, resolved: { R2: true } })
    expect(JSON.stringify(payload)).not.toMatch(/onerror|끼워 넣은/)
  })

  it('resolved를 주지 않으면 review를 update에 넣지 않는다', async () => {
    fake.results = saveResults({ estimate: {}, review: storedReview })
    await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft' })
    expect(methodsOn('houses')).toEqual(['select', 'eq', 'maybeSingle', 'update', 'eq', 'select'])
    const [payload] = callArgs('update') as [Record<string, unknown>]
    expect(payload).not.toHaveProperty('review')
  })

  // 저장된 estimate에는 이 앱이 읽지 않는 칸(Calculate 브랜치의 단가·횟수·도포율·문짝 방식)이 있을 수 있다.
  // 저장할 때 그 칸을 지우면 되돌릴 수 없으므로 그대로 두고 exclude·items만 바꾼다.
  it('저장된 estimate의 다른 칸(단가 등)은 그대로 두고 exclude·items만 바꾼다', async () => {
    const stored = { rates: { walls: 25, ceil: null }, doorMode: 'count', coats: { walls: 3 }, spread: 12, exclude: ['*|*|eaves'], items: [] }
    fake.results = saveResults({ estimate: stored, review: null })
    const result = await saveHouse(ID, { source, estimate: { exclude: ['0|bed1|walls'], items: [] }, status: 'draft' })
    expect(result.ok).toBe(true)
    const [payload] = callArgs('update') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ ...stored, exclude: ['0|bed1|walls'], items: [] })
  })

  it('저장된 estimate가 객체가 아니면(손으로 고친 행) 보낸 값만 쓴다', async () => {
    fake.results = saveResults({ estimate: 'broken', review: null })
    await saveHouse(ID, { source, estimate: { exclude: [], items: [] }, status: 'draft' })
    const [payload] = callArgs('update') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ exclude: [], items: [] })
  })

  it('집이 없으면(review를 읽어 0행) update하지 않고 not_found', async () => {
    fake.results = [{ data: null, error: null }]
    const result = await saveHouse(ID, { source, estimate: emptyEstimate(), status: 'draft', resolved: ['R1'] })
    expect(result.ok === false && result.error.code).toBe('not_found')
    expect(fake.calls.some((c) => c.method === 'update')).toBe(false)
  })

  it.each([
    ['글자가 아닌 id', [1]],
    ['빈 id', ['']],
    ['상한을 넘는 수', Array.from({ length: 301 }, (_, i) => `R${i}`)],
  ])('%s는 validation이고 DB를 부르지 않는다', async (_name, resolved) => {
    const input = { source, estimate: emptyEstimate(), status: 'draft', resolved }
    const result = await saveHouse(ID, input as unknown as Parameters<typeof saveHouse>[1])
    expect(result.ok === false && result.error.fields).toContain('resolved')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('saveHouse의 저장 기록(house_versions)', () => {
  const storedReview = {
    items: [
      { id: 'R1', severity: 'check', where: {}, message: { ko: '1' } },
      { id: 'R2', severity: 'site', where: {}, message: { ko: '2' } },
    ],
    resolved: { R2: true },
  }
  const storedEstimate = { scope: ['walls'], rates: { walls: 25 }, exclude: ['*|*|eaves'], items: [] }
  const before = { source: { format: 1, meta: { id: 'old', title: 'Old title' } }, status: 'confirmed', title: 'Old title', locality: null }
  const input = { source, estimate: { exclude: ['0|bed1|walls'], items: [] }, status: 'draft' as const, resolved: ['R1'] }

  /** update가 불린 차례(전체 호출 중) */
  function updateIndex() {
    return fake.calls.findIndex((c) => c.method === 'update')
  }

  it('기록이 있으면 update가 성공한 뒤 save 한 줄만 넣고 historySaved: true', async () => {
    fake.results = saveResults({ estimate: storedEstimate, review: storedReview })
    const result = await saveHouse(ID, input)
    expect(result.ok && result.data.historySaved).toBe(true)
    expect(methodsOn('house_versions')).toEqual(['select', 'eq', 'limit', 'insert'])
    expect(fake.calls.find((c) => c.table === 'house_versions')?.args).toEqual(['id'])
    expect(fake.calls.filter((c) => c.table === 'house_versions' && c.method === 'eq').map((c) => c.args)).toEqual([['house_id', ID]])
    expect(insertsInto('house_versions')).toEqual([
      {
        house_id: ID,
        kind: 'save',
        status: 'draft',
        title: '4 Bellara Avenue',
        locality: 'North Narrabeen, NSW',
        source,
        // update에 쓴 값(저장된 다른 칸과 합친 값) 그대로
        estimate: { ...storedEstimate, exclude: ['0|bed1|walls'], items: [] },
        resolved: ['R1'],
      },
    ])
    const insertAt = fake.calls.findIndex((c) => c.method === 'insert')
    expect(insertAt).toBeGreaterThan(updateIndex())
    // 저장 전 상태(source)는 읽지 않는다.
    expect(fake.calls.filter((c) => c.table === 'houses' && c.method === 'select').map((c) => c.args[0])).toEqual([
      'estimate, review',
      SUMMARY_SELECT,
    ])
  })

  it('resolved를 주지 않으면 저장된 확인 표시를 기록한다', async () => {
    fake.results = saveResults({ estimate: {}, review: storedReview })
    await saveHouse(ID, { source, estimate: { exclude: [], items: [] }, status: 'draft' })
    const [row] = insertsInto('house_versions') as [{ resolved: unknown }]
    expect(row.resolved).toEqual(['R2'])
  })

  it('기록이 하나도 없으면 저장 전 상태를 initial로 먼저 넣고, 그다음 save를 넣는다(둘 다 update 뒤)', async () => {
    fake.results = [
      { data: { estimate: storedEstimate, review: storedReview }, error: null },
      { data: [], error: null },
      { data: before, error: null },
      { data: [summaryRow], error: null },
      INSERTED,
      INSERTED,
    ]
    const result = await saveHouse(ID, input)
    expect(result.ok && result.data.historySaved).toBe(true)
    expect(fake.tables).toEqual(['houses', 'house_versions', 'houses', 'houses', 'house_versions', 'house_versions'])
    const selects = fake.calls.filter((c) => c.table === 'houses' && c.method === 'select').map((c) => c.args[0])
    expect(selects[1]).toBe('source, status, title, locality')
    const rows = insertsInto('house_versions')
    expect(rows).toEqual([
      {
        house_id: ID,
        kind: 'initial',
        status: 'confirmed',
        title: 'Old title',
        locality: null,
        source: before.source,
        estimate: storedEstimate,
        resolved: ['R2'],
      },
      expect.objectContaining({ kind: 'save', status: 'draft', source, resolved: ['R1'] }),
    ])
    const firstInsert = fake.calls.findIndex((c) => c.method === 'insert')
    expect(firstInsert).toBeGreaterThan(updateIndex())
  })

  it('저장된 estimate가 객체가 아니면 initial의 도장 설정은 {}', async () => {
    fake.results = [
      { data: { estimate: 'broken', review: null }, error: null },
      { data: [], error: null },
      { data: before, error: null },
      { data: [summaryRow], error: null },
      INSERTED,
      INSERTED,
    ]
    await saveHouse(ID, { source, estimate: { exclude: [], items: [] }, status: 'draft' })
    const [initial] = insertsInto('house_versions') as [{ kind: string; estimate: unknown; resolved: unknown }]
    expect(initial).toMatchObject({ kind: 'initial', estimate: {}, resolved: [] })
  })

  it.each([
    ['표가 없다(PGRST205)', { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.house_versions'" } }],
    ['읽기 오류', { data: null, error: { code: '42501', message: 'permission denied' } }],
  ])('기록 읽기에 실패하면(%s) 저장은 성공하고 기록은 넣지 않으며 historySaved: false', async (_name, failed) => {
    fake.results = [{ data: { estimate: {}, review: null }, error: null }, failed, { data: [summaryRow], error: null }]
    const result = await saveHouse(ID, input)
    expect(result.ok).toBe(true)
    expect(result.ok && result.data).toMatchObject({ id: ID, historySaved: false })
    expect(fake.calls.filter((c) => c.method === 'update')).toHaveLength(1)
    expect(insertsInto('house_versions')).toEqual([])
    expect(fake.revalidatePath).toHaveBeenCalledWith('/houses')
  })

  it('저장 전 상태를 읽지 못하면 initial을 넣지 않고(save도 넣지 않는다) historySaved: false', async () => {
    fake.results = [
      { data: { estimate: {}, review: null }, error: null },
      { data: [], error: null },
      { data: null, error: { message: 'down' } },
      { data: [summaryRow], error: null },
    ]
    const result = await saveHouse(ID, input)
    expect(result.ok && result.data.historySaved).toBe(false)
    expect(insertsInto('house_versions')).toEqual([])
  })

  it('save 넣기가 실패해도 저장은 성공하고 historySaved: false', async () => {
    fake.results = [...saveResults({ estimate: {}, review: null }).slice(0, 3), { data: null, error: { message: 'insert failed' } }]
    const result = await saveHouse(ID, input)
    expect(result.ok).toBe(true)
    expect(result.ok && result.data.historySaved).toBe(false)
  })

  it('initial 넣기가 실패하면 save는 넣지 않고 historySaved: false', async () => {
    fake.results = [
      { data: { estimate: {}, review: null }, error: null },
      { data: [], error: null },
      { data: before, error: null },
      { data: [summaryRow], error: null },
      { data: null, error: { message: 'insert failed' } },
    ]
    const result = await saveHouse(ID, input)
    expect(result.ok && result.data.historySaved).toBe(false)
    expect(insertsInto('house_versions')).toHaveLength(1)
  })

  it('기록 표에 닿다가 던져도 저장은 성공한다', async () => {
    fake.createClient.mockImplementation(async () => ({
      from: (table: string) => {
        fake.tables.push(table)
        if (table === 'house_versions') throw new Error('network')
        return queryBuilder(table)
      },
    }))
    fake.results = [{ data: { estimate: {}, review: null }, error: null }, { data: [summaryRow], error: null }]
    const result = await saveHouse(ID, input)
    expect(result.ok && result.data.historySaved).toBe(false)
    expect(fake.calls.filter((c) => c.method === 'update')).toHaveLength(1)
  })

  it('update가 실패하면 기록을 넣지 않는다', async () => {
    fake.results = [{ data: { estimate: {}, review: null }, error: null }, HAS_HISTORY, { data: null, error: { message: 'x' } }]
    const result = await saveHouse(ID, input)
    expect(result.ok === false && result.error.code).toBe('internal')
    expect(insertsInto('house_versions')).toEqual([])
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
    ['getSheetPreviewUrls', () => getSheetPreviewUrls(ID)],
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
        review: emptyReview(),
        sheets: [],
      },
    })
    expect(callArgs('eq')).toEqual(['id', ID])
    const [columns] = callArgs('select') as [string]
    expect(columns.split(', ')).toContain('review')
    expect(columns.split(', ')).toContain('sheets')
  })

  it('review는 parseReview, sheets는 parseSheets를 거쳐 돌려준다', async () => {
    const review = {
      items: [
        { id: 'R1', severity: 'check', where: { level: 0, room: 'bed1' }, message: { ko: '확인' }, sheet: 'A-01' },
        { id: 'R2', severity: 'nope', where: {}, message: { ko: '버림' } },
      ],
      resolved: { R1: true, R9: true },
    }
    const sheets = [
      { page: 2, kind: 'plan', title_text: 'A-01 | PLAN', width: 1191, height: 842, level: 0 },
      { page: 0, kind: 'plan', title: '틀린 쪽', width: 1, height: 1 },
    ]
    fake.result = { data: { ...summaryRow, source, model: generated, estimate: {}, review, sheets }, error: null }
    const result = await getHouse(ID)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.review).toEqual({
      items: [{ id: 'R1', severity: 'check', where: { level: 0, room: 'bed1' }, message: { ko: '확인' }, sheet: 'A-01' }],
      resolved: { R1: true },
    })
    expect(result.data.sheets).toEqual([{ page: 2, kind: 'plan', title: 'A-01 | PLAN', width: 1191, height: 842, level: 0 }])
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

describe('getHouse: 예전 저장 모델(meta.gen < 2) 다시 만들기(Review Focus 5)', () => {
  const regenerated = { ...makeModel(7), meta: { ...makeModel(7).meta, gen: 2 } }

  it('meta.gen이 없거나 2보다 낮으면 집 원본으로 다시 만들어 돌려주고 DB에는 쓰지 않는다', async () => {
    for (const stored of [generated, { ...generated, meta: { ...generated.meta, gen: 1 } }]) {
      vi.clearAllMocks()
      fake.calls = []
      fake.generateModel.mockResolvedValue({ ok: true, data: regenerated })
      fake.result = { data: { ...summaryRow, source, model: stored, estimate: {} }, error: null }
      const result = await getHouse(ID)
      expect(result.ok && result.data.model).toEqual(regenerated)
      expect(fake.generateModel).toHaveBeenCalledTimes(1)
      expect(fake.generateModel).toHaveBeenCalledWith(source)
      expect(fake.calls.some((c) => ['update', 'insert', 'delete'].includes(c.method))).toBe(false)
    }
  })

  it('meta.gen이 2 이상이면 생성기를 부르지 않는다', async () => {
    fake.result = { data: { ...summaryRow, source, model: regenerated, estimate: {} }, error: null }
    const result = await getHouse(ID)
    expect(result.ok && result.data.model).toEqual(regenerated)
    expect(fake.generateModel).not.toHaveBeenCalled()
  })

  it('생성기가 실패하거나 던지면 저장된 모델을 그대로 준다', async () => {
    fake.result = { data: { ...summaryRow, source, model: generated, estimate: {} }, error: null }
    fake.generateModel.mockResolvedValueOnce({ ok: false, error: { code: 'generator', message: 'down' } })
    const failed = await getHouse(ID)
    expect(failed.ok && failed.data.model).toEqual(generated)

    fake.generateModel.mockRejectedValueOnce(new Error('network'))
    const thrown = await getHouse(ID)
    expect(thrown.ok && thrown.data.model).toEqual(generated)
  })

  it('집 원본이 형식에 맞지 않으면 생성기를 부르지 않고 저장된 모델을 준다', async () => {
    fake.result = { data: { ...summaryRow, source: { rooms: [] }, model: generated, estimate: {} }, error: null }
    const result = await getHouse(ID)
    expect(result.ok && result.data.model).toEqual(generated)
    expect(fake.generateModel).not.toHaveBeenCalled()
  })
})

describe('saveHouse: 도장 범위(scope)', () => {
  it('scope가 든 도장 설정을 정리해 저장한다', async () => {
    fake.results = saveResults({ estimate: {}, review: null })
    const result = await saveHouse(ID, {
      source,
      estimate: { scope: ['eaves', 'walls', 'walls', 'fascia'], exclude: [], items: [] },
      status: 'draft',
    })
    expect(result.ok).toBe(true)
    const [payload] = callArgs('update') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ scope: ['walls', 'eaves', 'fascia'], exclude: [], items: [] })
  })

  it('모르는 분류는 validation으로 거절하고 DB를 부르지 않는다', async () => {
    const result = await saveHouse(ID, { source, estimate: { scope: ['walls', 'paint'], exclude: [], items: [] }, status: 'draft' })
    expect(result.ok === false && result.error.code).toBe('validation')
    expect(result.ok === false && result.error.fields).toEqual(['estimate'])
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.generateModel).not.toHaveBeenCalled()
  })

  it('저장된 scope는 scope 칸이 없는 입력으로 저장해도 지워지지 않는다', async () => {
    const stored = { scope: ['ceil', 'skirt'], exclude: [], items: [] }
    fake.results = saveResults({ estimate: stored, review: null })
    await saveHouse(ID, { source, estimate: { exclude: ['0|bed1|walls'], items: [] }, status: 'draft' })
    const [payload] = callArgs('update') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ scope: ['ceil', 'skirt'], exclude: ['0|bed1|walls'], items: [] })
  })

  it('빈 범위([])도 저장한다(저장된 범위를 덮는다)', async () => {
    fake.results = saveResults({ estimate: { scope: ['walls'] }, review: null })
    await saveHouse(ID, { source, estimate: { scope: [], exclude: [], items: [] }, status: 'draft' })
    const [payload] = callArgs('update') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ scope: [], exclude: [], items: [] })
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

  it('새 집의 도장 설정은 빈 값(제외 없음, 옵션 항목 없음)으로 시작하고 회사 단가를 읽지 않는다', async () => {
    fake.result = { data: summaryRow, error: null }
    const result = await createHouse(source)
    expect(result.ok).toBe(true)
    expect(fake.tables).toEqual(['houses'])
    const [payload] = callArgs('insert') as [{ estimate: unknown }]
    expect(payload.estimate).toEqual({ exclude: [], items: [] })
  })
})

describe('previewModel', () => {
  it('생성만 하고 DB를 부르지 않는다', async () => {
    const result = await previewModel(source)
    expect(result).toEqual({ ok: true, data: generated })
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('getSheetPreviewUrls', () => {
  const sheet = (page: number, preview?: string) => ({ page, kind: 'plan', title: `P${page}`, width: 1191, height: 842, ...(preview ? { preview } : {}) })

  it('그 집 경로의 미리보기만 previews 버킷에서 1시간짜리로 서명하고, preview 없는 장은 뺀다', async () => {
    const sheets = [
      sheet(1, `${ID}/page-01.png`),
      sheet(2),
      sheet(3, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/page-03.png'),
      sheet(4, `${ID}/../other/page-04.png`),
      sheet(5, `${ID}/sub/page-05.png`),
      sheet(6, `x${ID}/page-06.png`),
      sheet(7, `${ID}/page-07.png`),
    ]
    fake.result = { data: { id: ID, sheets }, error: null }

    const result = await getSheetPreviewUrls(ID)

    expect(result).toEqual({
      ok: true,
      data: [
        { page: 1, url: `https://storage.test/${ID}/page-01.png?e=3600` },
        { page: 7, url: `https://storage.test/${ID}/page-07.png?e=3600` },
      ],
    })
    expect(fake.buckets).toEqual(['previews'])
    expect(fake.createSignedUrls).toHaveBeenCalledWith([`${ID}/page-01.png`, `${ID}/page-07.png`], 3600)
    expect(callArgs('eq')).toEqual(['id', ID])
  })

  it('미리보기가 없으면 Storage를 부르지 않고 빈 목록', async () => {
    fake.result = { data: { id: ID, sheets: [sheet(1), sheet(2)] }, error: null }
    expect(await getSheetPreviewUrls(ID)).toEqual({ ok: true, data: [] })
    expect(fake.createSignedUrls).not.toHaveBeenCalled()
  })

  it('서명하지 못한 장은 빠지고, Storage 오류면 실패다', async () => {
    fake.result = { data: { id: ID, sheets: [sheet(1, `${ID}/page-01.png`), sheet(2, `${ID}/page-02.png`)] }, error: null }
    fake.createSignedUrls.mockResolvedValueOnce({
      data: [
        { path: `${ID}/page-01.png`, signedUrl: 'https://storage.test/1', signedURL: null, error: null },
        { path: `${ID}/page-02.png`, signedUrl: null, signedURL: null, error: 'Object not found' },
      ],
      error: null,
    })
    expect(await getSheetPreviewUrls(ID)).toEqual({ ok: true, data: [{ page: 1, url: 'https://storage.test/1' }] })

    fake.result = { data: { id: ID, sheets: [sheet(1, `${ID}/page-01.png`)] }, error: null }
    fake.createSignedUrls.mockResolvedValueOnce({ data: null, error: new Error('down') })
    const failed = await getSheetPreviewUrls(ID)
    expect(failed.ok === false && failed.error.code).toBe('internal')
  })

  it('없는 집은 not_found, uuid가 아니면 DB를 부르지 않는다', async () => {
    fake.result = { data: null, error: null }
    const missing = await getSheetPreviewUrls(ID)
    expect(missing.ok === false && missing.error.code).toBe('not_found')

    vi.clearAllMocks()
    const invalid = await getSheetPreviewUrls('../x')
    expect(invalid.ok === false && invalid.error.code).toBe('validation')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})
