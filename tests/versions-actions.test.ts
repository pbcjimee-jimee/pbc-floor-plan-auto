import { beforeEach, describe, expect, it, vi } from 'vitest'

// 저장 기록 액션(listVersions·restoreVersion). Supabase·생성기·세션은 가짜이고, DB 호출은 표와 메서드 사슬을 기록한다.

type Call = { table: string; method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  result: { data: null, error: null } as DbResult,
  /** 차례로 돌려줄 결과(비면 result) */
  results: [] as DbResult[],
  calls: [] as Call[],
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

import { listVersions, restoreVersion } from '@/lib/actions/versions'

const ID = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
const VID = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const UPDATED = '2026-12-08T03:00:00.000Z'
/** 되돌리기 전 집의 updated_at과, 그보다 뒤에 넣은 가장 새 저장본의 created_at(지금 상태가 기록에 있다) */
const HOUSE_AT = '2026-12-08T02:00:00.123456+00:00'
const LATEST_AT = '2026-12-08T02:00:00.234567+00:00'
const SUMMARY_SELECT = 'id, title, locality, status, updated_at'

const oldSource = { format: 1, meta: { id: 'bellara', title: 'Old title', locality: 'Old place' }, rooms: [] }
const generated = {
  meta: { id: 'bellara', title: 'Old title', levels: [{ ko: '1층', en: 'Ground' }], gen: 2 },
  rows: [],
  faces: {},
  lines: {},
  names: {},
  opens: {},
  levels: [{}],
}
const summaryRow = { id: ID, title: 'Old title', locality: 'Old place', status: 'confirmed', updated_at: UPDATED }
const storedReview = {
  items: [
    { id: 'R1', severity: 'check', where: {}, message: { ko: '1' } },
    { id: 'R2', severity: 'site', where: {}, message: { ko: '2' } },
  ],
  resolved: { R2: true },
}
// 범위(scope) 칸이 없던 때의 저장본. 단가 같은 모르는 칸도 그대로 되돌린다.
const versionEstimate = { exclude: ['0|bed1|walls'], items: [], rates: { walls: 25 } }
const versionRow = { status: 'confirmed', source: oldSource, estimate: versionEstimate, resolved: ['R1', 'R9'] }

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

function callsOn(table: string, method: string): unknown[][] {
  return fake.calls.filter((c) => c.table === table && c.method === method).map((c) => c.args)
}

beforeEach(() => {
  vi.clearAllMocks()
  fake.signedIn = true
  fake.calls = []
  fake.result = { data: null, error: null }
  fake.results = []
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  })
  fake.createClient.mockImplementation(async () => ({ from: (table: string) => queryBuilder(table) }))
  fake.generateModel.mockResolvedValue({ ok: true, data: generated })
})

describe('listVersions', () => {
  const row = (id: string, created: string, extra: Record<string, unknown> = {}) => ({
    id,
    kind: 'save',
    restored_from: null,
    status: 'draft',
    title: '집',
    author: 'staff@example.test',
    created_at: created,
    scope: ['walls'],
    ...extra,
  })

  it('그 집의 기록을 최신순으로 30개까지 읽고, 큰 칸(source)은 읽지 않으며, 집의 updated_at을 함께 준다', async () => {
    fake.results = [
      { data: { updated_at: HOUSE_AT }, error: null },
      {
        data: [row('v2', '2026-12-08T02:00:00Z', { kind: 'restore', restored_from: 'v1' }), row('v1', '2026-12-08T01:00:00Z', { scope: null })],
        error: null,
      },
    ]
    const result = await listVersions(ID)
    expect(result).toEqual({
      ok: true,
      data: {
        available: true,
        houseUpdatedAt: HOUSE_AT,
        versions: [
          {
            id: 'v2',
            kind: 'restore',
            restoredFrom: 'v1',
            status: 'draft',
            title: '집',
            author: 'staff@example.test',
            createdAt: '2026-12-08T02:00:00Z',
            scopeCount: 1,
          },
          {
            id: 'v1',
            kind: 'save',
            restoredFrom: null,
            status: 'draft',
            title: '집',
            author: 'staff@example.test',
            createdAt: '2026-12-08T01:00:00Z',
            scopeCount: null,
          },
        ],
      },
    })
    const [[columns]] = callsOn('house_versions', 'select') as [[string]]
    expect(columns).not.toMatch(/source|\*/)
    expect(callsOn('house_versions', 'eq')).toEqual([['house_id', ID]])
    expect(callsOn('house_versions', 'order')).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(callsOn('house_versions', 'limit')).toEqual([[30]])
    expect(callsOn('houses', 'select')).toEqual([['updated_at']])
    expect(callsOn('houses', 'eq')).toEqual([['id', ID]])
  })

  it('표가 없으면(마이그레이션 전) available: false와 빈 목록, houseUpdatedAt은 준다', async () => {
    fake.results = [
      { data: { updated_at: HOUSE_AT }, error: null },
      { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.house_versions' in the schema cache" } },
    ]
    expect(await listVersions(ID)).toEqual({ ok: true, data: { available: false, versions: [], houseUpdatedAt: HOUSE_AT } })
  })

  it('집이 없으면 houseUpdatedAt은 null(목록은 그대로 읽는다)', async () => {
    fake.results = [
      { data: null, error: null },
      { data: [], error: null },
    ]
    expect(await listVersions(ID)).toEqual({ ok: true, data: { available: true, versions: [], houseUpdatedAt: null } })
  })

  it('집 읽기 오류는 internal', async () => {
    fake.results = [{ data: null, error: { code: '42501', message: 'permission denied' } }]
    const result = await listVersions(ID)
    expect(result.ok === false && result.error.code).toBe('internal')
  })

  it('다른 DB 오류는 internal이고 내용을 내보내지 않는다', async () => {
    fake.results = [{ data: { updated_at: HOUSE_AT }, error: null }]
    fake.result = { data: null, error: { code: '42501', message: 'permission denied' } }
    const result = await listVersions(ID)
    expect(result.ok === false && result.error.code).toBe('internal')
    expect(JSON.stringify(result)).not.toContain('permission')
  })

  it('uuid가 아니면 validation이고 DB를 부르지 않는다', async () => {
    const result = await listVersions('../x')
    expect(result.ok === false && result.error).toMatchObject({ code: 'validation', fields: ['houseId'] })
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('restoreVersion', () => {
  /** 저장본 읽기 → 집의 review·updated_at 읽기 → (생성기) → 가장 새 저장본 읽기 → update → restore 넣기. 지금 상태는 이미 기록에 있다. */
  function restoreResults(insert: DbResult = { data: null, error: null }): DbResult[] {
    return [
      { data: versionRow, error: null },
      { data: { review: storedReview, updated_at: HOUSE_AT }, error: null },
      { data: [{ created_at: LATEST_AT }], error: null },
      { data: [summaryRow], error: null },
      insert,
    ]
  }

  it('저장본의 원본으로 모델을 다시 만들어 한 번의 update로 쓰고, 그 뒤 restore 한 줄을 넣는다', async () => {
    fake.results = restoreResults()
    const result = await restoreVersion(ID, VID)

    expect(result).toEqual({
      ok: true,
      data: { id: ID, title: 'Old title', locality: 'Old place', status: 'confirmed', updatedAt: UPDATED, historySaved: true },
    })
    // 집 id와 저장본 id를 함께 건다(Review Focus 5).
    expect(callsOn('house_versions', 'eq').slice(0, 2)).toEqual([
      ['id', VID],
      ['house_id', ID],
    ])
    expect(fake.generateModel).toHaveBeenCalledWith(oldSource)
    const updates = callsOn('houses', 'update')
    expect(updates).toHaveLength(1)
    expect(updates[0][0]).toEqual({
      title: 'Old title',
      locality: 'Old place',
      status: 'confirmed',
      source: oldSource,
      model: generated,
      estimate: versionEstimate,
      // 저장된 항목은 그대로, 확인 표시는 저장본의 것 중 항목에 있는 id만
      review: { items: storedReview.items, resolved: { R1: true } },
    })
    expect(callsOn('houses', 'eq')).toEqual([
      ['id', ID],
      ['id', ID],
    ])
    // 지금 상태가 이미 기록에 있으므로 집의 원본을 읽지도 넣지도 않는다.
    expect(callsOn('houses', 'select').map((args) => args[0])).toEqual(['review, updated_at', SUMMARY_SELECT])
    expect(callsOn('house_versions', 'order')).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ])
    expect(callsOn('house_versions', 'insert')).toEqual([
      [
        {
          house_id: ID,
          kind: 'restore',
          restored_from: VID,
          status: 'confirmed',
          title: 'Old title',
          locality: 'Old place',
          source: oldSource,
          estimate: versionEstimate,
          resolved: ['R1'],
        },
      ],
    ])
    const updateAt = fake.calls.findIndex((c) => c.method === 'update')
    const insertAt = fake.calls.findIndex((c) => c.method === 'insert')
    expect(insertAt).toBeGreaterThan(updateAt)
    expect(fake.revalidatePath).toHaveBeenCalledWith('/houses')
  })

  it('도장 설정은 통째로 바꾼다: 집의 저장된 설정(scope 등)을 읽지도 합치지도 않는다(Review Focus 4)', async () => {
    fake.results = restoreResults()
    await restoreVersion(ID, VID)
    const [[payload]] = callsOn('houses', 'update') as [[{ estimate: Record<string, unknown> }]]
    expect(payload.estimate).toEqual(versionEstimate)
    expect(payload.estimate).not.toHaveProperty('scope')
    const houseSelects = callsOn('houses', 'select').map((args) => String(args[0]))
    expect(houseSelects.some((columns) => columns.includes('estimate'))).toBe(false)
  })

  it('집에 확인할 항목이 없으면 review를 update에 넣지 않는다', async () => {
    fake.results = restoreResults()
    fake.results[1] = { data: { review: { items: [], resolved: {} }, updated_at: HOUSE_AT }, error: null }
    await restoreVersion(ID, VID)
    const [[payload]] = callsOn('houses', 'update') as [[Record<string, unknown>]]
    expect(payload).not.toHaveProperty('review')
    const [[row]] = callsOn('house_versions', 'insert') as [[{ resolved: unknown }]]
    expect(row.resolved).toEqual([])
  })

  it('생성기가 거절하면 집을 고치지 않고 그 이유를 돌려준다(Review Focus 2)', async () => {
    const message = '방 bed1: 천장 높이가 바닥보다 높아야 합니다'
    fake.generateModel.mockResolvedValue({ ok: false, error: { code: 'house', message } })
    fake.results = restoreResults()
    const result = await restoreVersion(ID, VID)
    expect(result).toEqual({ ok: false, error: { code: 'house', message } })
    expect(fake.calls.some((c) => c.method === 'update' || c.method === 'insert')).toBe(false)
    expect(fake.revalidatePath).not.toHaveBeenCalled()
  })

  it('생성기 서비스 실패는 화면 문구(generator)로 바꾼다', async () => {
    fake.generateModel.mockResolvedValue({ ok: false, error: { code: 'generator', message: '내부 문구' } })
    fake.results = restoreResults()
    const result = await restoreVersion(ID, VID)
    expect(result.ok === false && result.error.code).toBe('generator')
    expect(result.ok === false && result.error.message).not.toBe('내부 문구')
    expect(fake.calls.some((c) => c.method === 'update')).toBe(false)
  })

  it('다른 집의 저장본 id면(집 id와 함께 걸어 0행) not_found이고 생성기·update를 부르지 않는다(Review Focus 5)', async () => {
    fake.results = [{ data: null, error: null }]
    const result = await restoreVersion(ID, VID)
    expect(result.ok === false && result.error.code).toBe('not_found')
    expect(fake.generateModel).not.toHaveBeenCalled()
    expect(fake.calls.some((c) => c.method === 'update' || c.method === 'insert')).toBe(false)
  })

  it('집이 없으면(review를 읽어 0행) not_found', async () => {
    fake.results = [{ data: versionRow, error: null }, { data: null, error: null }]
    const result = await restoreVersion(ID, VID)
    expect(result.ok === false && result.error.code).toBe('not_found')
    expect(fake.calls.some((c) => c.method === 'update')).toBe(false)
  })

  it('update가 0행이면 not_found이고 기록을 넣지 않는다', async () => {
    fake.results = restoreResults()
    fake.results[3] = { data: [], error: null }
    const result = await restoreVersion(ID, VID)
    expect(result.ok === false && result.error.code).toBe('not_found')
    expect(callsOn('house_versions', 'insert')).toEqual([])
    expect(fake.revalidatePath).not.toHaveBeenCalled()
  })

  it('restore 넣기가 실패해도 되돌리기는 성공하고 historySaved: false', async () => {
    fake.results = restoreResults({ data: null, error: { message: 'insert failed' } })
    const result = await restoreVersion(ID, VID)
    expect(result.ok && result.data.historySaved).toBe(false)
    expect(callsOn('houses', 'update')).toHaveLength(1)
  })

  it('저장본 읽기 오류(표 없음 포함)는 internal', async () => {
    fake.results = [{ data: null, error: { code: 'PGRST205', message: 'Could not find the table' } }]
    const result = await restoreVersion(ID, VID)
    expect(result.ok === false && result.error.code).toBe('internal')
    expect(fake.generateModel).not.toHaveBeenCalled()
  })

  it('저장본의 원본이 형식에 맞지 않으면 생성기를 부르지 않고 집을 고치지 않는다', async () => {
    fake.results = [{ data: { ...versionRow, source: { rooms: [] } }, error: null }, { data: { review: storedReview, updated_at: HOUSE_AT }, error: null }]
    const result = await restoreVersion(ID, VID)
    expect(result.ok).toBe(false)
    expect(fake.generateModel).not.toHaveBeenCalled()
    expect(fake.calls.some((c) => c.method === 'update')).toBe(false)
  })

  describe('지금 상태가 기록에 없으면(집이 가장 새 저장본보다 새롭다) 되돌리기 전에 save로 남긴다', () => {
    const current = {
      source: { format: 1, meta: { id: 'bellara', title: 'Now title', locality: null }, rooms: [{ id: 'bed1' }] },
      status: 'draft',
      title: 'Now title',
      locality: null,
      estimate: { scope: ['walls', 'ceil'], exclude: [], items: [] },
    }
    /** 저장본 → 집 → 가장 새 저장본(집보다 오래됨) → 지금 상태 읽기 → 지금 상태 넣기 → update → restore 넣기 */
    function staleResults(latest: DbResult, recordCurrent: DbResult = { data: null, error: null }): DbResult[] {
      return [
        { data: versionRow, error: null },
        { data: { review: storedReview, updated_at: HOUSE_AT }, error: null },
        latest,
        { data: current, error: null },
        recordCurrent,
        { data: [summaryRow], error: null },
        { data: null, error: null },
      ]
    }

    it.each([
      ['집이 더 새로움(같은 밀리초 안)', { data: [{ created_at: '2026-12-08T02:00:00.123000+00:00' }], error: null }],
      ['저장본이 하나도 없음', { data: [], error: null }],
    ])('%s: 지금 저장된 값 그대로 save를 넣은 뒤 되돌린다', async (_name, latest) => {
      fake.results = staleResults(latest)
      const result = await restoreVersion(ID, VID)
      expect(result.ok && result.data.historySaved).toBe(true)
      const inserts = callsOn('house_versions', 'insert').map((args) => args[0])
      expect(inserts).toEqual([
        {
          house_id: ID,
          kind: 'save',
          status: 'draft',
          title: 'Now title',
          locality: null,
          source: current.source,
          estimate: current.estimate,
          // 집에 저장된 확인 표시(항목에 있는 id만)
          resolved: ['R2'],
        },
        expect.objectContaining({ kind: 'restore', restored_from: VID }),
      ])
      expect(callsOn('houses', 'select').map((args) => args[0])).toEqual([
        'review, updated_at',
        'source, status, title, locality, estimate',
        SUMMARY_SELECT,
      ])
      const firstInsert = fake.calls.findIndex((c) => c.method === 'insert')
      const updateAt = fake.calls.findIndex((c) => c.method === 'update')
      expect(firstInsert).toBeLessThan(updateAt)
    })

    it('지금 상태를 넣지 못하면 집을 고치지 않고 internal(되돌리지 않았다는 문구)', async () => {
      fake.results = staleResults({ data: [], error: null }, { data: null, error: { message: 'insert failed' } })
      const result = await restoreVersion(ID, VID)
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('internal')
        expect(result.error.message).toContain('되돌리지 않았습니다')
      }
      expect(fake.calls.some((c) => c.method === 'update')).toBe(false)
      expect(callsOn('house_versions', 'insert')).toHaveLength(1)
      expect(fake.revalidatePath).not.toHaveBeenCalled()
    })

    it('지금 상태를 읽지 못하면 집을 고치지 않는다', async () => {
      fake.results = staleResults({ data: [], error: null })
      fake.results[3] = { data: null, error: { message: 'down' } }
      const result = await restoreVersion(ID, VID)
      expect(result.ok === false && result.error.code).toBe('internal')
      expect(fake.calls.some((c) => c.method === 'update' || c.method === 'insert')).toBe(false)
    })

    it('가장 새 저장본을 읽지 못하면 집을 고치지 않는다', async () => {
      fake.results = staleResults({ data: null, error: { message: 'down' } })
      const result = await restoreVersion(ID, VID)
      expect(result.ok === false && result.error.code).toBe('internal')
      expect(fake.calls.some((c) => c.method === 'update' || c.method === 'insert')).toBe(false)
    })

    it('가장 새 저장본이 집과 같은 시각이면 더 넣지 않는다', async () => {
      fake.results = restoreResults()
      fake.results[2] = { data: [{ created_at: HOUSE_AT }], error: null }
      await restoreVersion(ID, VID)
      expect(callsOn('house_versions', 'insert').map((args) => (args[0] as { kind: string }).kind)).toEqual(['restore'])
    })
  })

  it.each([
    ['집 id', 'abc', VID, 'houseId'],
    ['저장본 id', ID, 'v1', 'versionId'],
  ])('잘못된 %s는 validation이고 DB를 부르지 않는다', async (_name, houseId, versionId, field) => {
    const result = await restoreVersion(houseId, versionId)
    expect(result.ok === false && result.error).toMatchObject({ code: 'validation', fields: [field] })
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.generateModel).not.toHaveBeenCalled()
  })
})

describe('로그인하지 않으면', () => {
  it.each([
    ['listVersions', () => listVersions(ID)],
    ['restoreVersion', () => restoreVersion(ID, VID)],
  ])('%s는 DB와 생성기를 부르지 않는다', async (_name, run) => {
    fake.signedIn = false
    await expect(run()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.generateModel).not.toHaveBeenCalled()
  })
})
