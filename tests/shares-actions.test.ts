import { beforeEach, describe, expect, it, vi } from 'vitest'

// 공유 링크 action(작업 7). Supabase·세션은 가짜다. DB 호출은 메서드 사슬을 기록하고,
// 사슬이 끝날 때(await) 미리 넣어 둔 결과를 차례로 하나씩 돌려준다.

type Call = { method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  results: [] as DbResult[],
  /** 사슬(쿼리) 하나마다의 호출 기록. */
  queries: [] as Call[][],
  requireUser: vi.fn(),
  createClient: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))

import { createShare, getShare, reissueShare, revokeShare, setSharePrices } from '@/lib/actions/shares'

const HOUSE = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
const SHARE = '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d'
const CREATED = '2026-11-28T03:00:00.000Z'
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

function row(token = 'a'.repeat(43), showPrices = false) {
  return { id: SHARE, token, show_prices: showPrices, created_at: CREATED }
}

function queryBuilder(table: string) {
  const calls: Call[] = [{ method: 'from', args: [table] }]
  fake.queries.push(calls)
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'is', 'order', 'limit', 'single', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.results.shift() ?? { data: null, error: null }).then(resolve, reject)
  return builder
}

function methods(query: Call[]): string[] {
  return query.map((c) => c.method)
}

function args(query: Call[], method: string): unknown[] {
  const call = query.find((c) => c.method === method)
  if (!call) throw new Error(`${method}가 불리지 않았다`)
  return call.args
}

beforeEach(() => {
  vi.clearAllMocks()
  fake.signedIn = true
  fake.results = []
  fake.queries = []
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  })
  fake.createClient.mockImplementation(async () => ({ from: (table: string) => queryBuilder(table) }))
})

describe('로그인하지 않으면', () => {
  it('다섯 action 모두 DB를 부르지 않고 거부된다', async () => {
    fake.signedIn = false
    const calls = [
      () => getShare(HOUSE),
      () => createShare(HOUSE),
      () => revokeShare(SHARE),
      () => reissueShare(HOUSE),
      () => setSharePrices(SHARE, true),
    ]
    for (const call of calls) await expect(call()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(fake.queries).toHaveLength(0)
  })
})

describe('입력 검증', () => {
  it('uuid가 아니면 DB를 부르지 않는다', async () => {
    expect(await getShare('nope')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await createShare('nope')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await revokeShare('nope')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await reissueShare('nope')).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await setSharePrices('nope', true)).toMatchObject({ ok: false, error: { code: 'validation' } })
    expect(await setSharePrices(SHARE, 'yes' as unknown as boolean)).toMatchObject({
      ok: false,
      error: { code: 'validation', fields: ['show'] },
    })
    expect(fake.queries).toHaveLength(0)
  })
})

describe('getShare', () => {
  it('살아 있는 링크(revoked_at이 비어 있는 것)를 읽는다', async () => {
    fake.results = [{ data: row(), error: null }]
    expect(await getShare(HOUSE)).toEqual({
      ok: true,
      data: { id: SHARE, token: 'a'.repeat(43), showPrices: false, createdAt: CREATED },
    })
    const [query] = fake.queries
    expect(args(query, 'from')).toEqual(['house_shares'])
    expect(args(query, 'eq')).toEqual(['house_id', HOUSE])
    expect(args(query, 'is')).toEqual(['revoked_at', null])
  })

  it('없으면 null이다', async () => {
    fake.results = [{ data: null, error: null }]
    expect(await getShare(HOUSE)).toEqual({ ok: true, data: null })
  })
})

describe('createShare', () => {
  it('새 토큰은 43자 base64url이고 금액 숨김으로 만든다. 부를 때마다 토큰이 다르다', async () => {
    const tokens: string[] = []
    for (let i = 0; i < 3; i++) {
      fake.queries = []
      fake.results = [
        { data: null, error: null },
        { data: row(), error: null },
      ]
      const result = await createShare(HOUSE)
      expect(result.ok).toBe(true)
      const insert = fake.queries[1]
      const [payload] = args(insert, 'insert') as [{ house_id: string; token: string; show_prices: boolean }]
      expect(payload.house_id).toBe(HOUSE)
      expect(payload.show_prices).toBe(false)
      expect(payload.token).toMatch(TOKEN_RE)
      tokens.push(payload.token)
    }
    expect(new Set(tokens).size).toBe(3)
  })

  it('이미 살아 있는 링크가 있으면 새로 만들지 않고 그 링크를 돌려준다', async () => {
    fake.results = [{ data: row('b'.repeat(43), true), error: null }]
    expect(await createShare(HOUSE)).toEqual({
      ok: true,
      data: { id: SHARE, token: 'b'.repeat(43), showPrices: true, createdAt: CREATED },
    })
    expect(fake.queries).toHaveLength(1)
    expect(methods(fake.queries[0])).not.toContain('insert')
  })

  it('그 사이 다른 사람이 만들어 유일 제약에 걸리면 그 링크를 돌려준다', async () => {
    fake.results = [
      { data: null, error: null },
      { data: null, error: { code: '23505' } },
      { data: row('c'.repeat(43)), error: null },
    ]
    expect(await createShare(HOUSE)).toMatchObject({ ok: true, data: { token: 'c'.repeat(43) } })
  })

  it('없는 집이면 not_found', async () => {
    fake.results = [
      { data: null, error: null },
      { data: null, error: { code: '23503' } },
    ]
    expect(await createShare(HOUSE)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('revokeShare', () => {
  it('revoked_at을 적어 끈다(지우지 않는다)', async () => {
    fake.results = [{ data: [{ id: SHARE }], error: null }]
    expect(await revokeShare(SHARE)).toEqual({ ok: true, data: { id: SHARE } })
    const [query] = fake.queries
    expect(methods(query)).not.toContain('delete')
    const [payload] = args(query, 'update') as [{ revoked_at: string }]
    expect(Number.isNaN(Date.parse(payload.revoked_at))).toBe(false)
    expect(args(query, 'eq')).toEqual(['id', SHARE])
    expect(args(query, 'is')).toEqual(['revoked_at', null])
  })

  it('바뀐 행이 0개면 실패다', async () => {
    fake.results = [{ data: [], error: null }]
    expect(await revokeShare(SHARE)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('reissueShare', () => {
  it('살아 있는 링크를 끈 다음 새 링크를 만든다(금액 표시는 이어 간다)', async () => {
    fake.results = [
      { data: [{ show_prices: true }], error: null },
      { data: row('d'.repeat(43), true), error: null },
    ]
    const result = await reissueShare(HOUSE)
    expect(result).toMatchObject({ ok: true, data: { token: 'd'.repeat(43), showPrices: true } })

    expect(fake.queries).toHaveLength(2)
    const [revoke, insert] = fake.queries
    expect(methods(revoke)).toContain('update')
    expect(args(revoke, 'eq')).toEqual(['house_id', HOUSE])
    expect(args(revoke, 'is')).toEqual(['revoked_at', null])
    const [payload] = args(insert, 'insert') as [{ token: string; show_prices: boolean }]
    expect(payload.token).toMatch(TOKEN_RE)
    expect(payload.show_prices).toBe(true)
  })

  it('끄기가 실패하면 새로 만들지 않는다', async () => {
    fake.results = [{ data: null, error: { code: '42501' } }]
    expect(await reissueShare(HOUSE)).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(fake.queries).toHaveLength(1)
  })

  it('만들기가 실패하면 실패를 돌려준다', async () => {
    fake.results = [
      { data: [{ show_prices: false }], error: null },
      { data: null, error: { code: '42501' } },
    ]
    expect(await reissueShare(HOUSE)).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(methods(fake.queries[1])).toContain('insert')
  })
})

describe('setSharePrices', () => {
  it('살아 있는 링크의 show_prices만 바꾼다', async () => {
    fake.results = [{ data: [row('e'.repeat(43), true)], error: null }]
    expect(await setSharePrices(SHARE, true)).toMatchObject({ ok: true, data: { showPrices: true } })
    const [query] = fake.queries
    expect(args(query, 'update')).toEqual([{ show_prices: true }])
    expect(args(query, 'eq')).toEqual(['id', SHARE])
    expect(args(query, 'is')).toEqual(['revoked_at', null])
  })

  it('바뀐 행이 0개면 실패다', async () => {
    fake.results = [{ data: [], error: null }]
    expect(await setSharePrices(SHARE, false)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})
