import { beforeEach, describe, expect, it, vi } from 'vitest'

// 분석 설정(5단계 작업 7): 새 도면 분석의 기본 금액 상한. Supabase와 세션은 가짜다(메서드 사슬과 차례로 돌려줄 결과).
// 순서는 언제나 requireUser() → 역할 → Zod → DB. 읽기는 활성 사용자, 고치기는 관리자만(DB 트리거도 같은 것을 막는다).

type Call = { method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  user: { id: 'admin-1', email: 'admin@example.test', role: 'admin' as 'staff' | 'admin' },
  results: [] as DbResult[],
  queries: [] as { table: string; calls: Call[] }[],
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))

import { getAnalysisSettings, updateDefaultBudget } from '@/lib/actions/analysis-settings'
import { DEFAULT_BUDGET_USD } from '@/lib/analysis/limits'

function queryBuilder(table: string) {
  const query = { table, calls: [] as Call[] }
  fake.queries.push(query)
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'update', 'eq', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      query.calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.results.shift() ?? { data: null, error: null }).then(resolve, reject)
  return builder
}

const args = (i: number, method: string) => fake.queries[i].calls.find((c) => c.method === method)?.args

beforeEach(() => {
  vi.clearAllMocks()
  fake.signedIn = true
  fake.user = { id: 'admin-1', email: 'admin@example.test', role: 'admin' }
  fake.results = []
  fake.queries = []
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return fake.user
  })
  fake.createClient.mockImplementation(async () => ({ from: (table: string) => queryBuilder(table) }))
})

describe('기본값', () => {
  it('기본 금액 상한은 $12다', () => {
    expect(DEFAULT_BUDGET_USD).toBe(12)
  })
})

describe('getAnalysisSettings', () => {
  it('저장된 값을 달러로 돌려준다. 관리자는 고칠 수 있다', async () => {
    fake.results = [{ data: { default_budget_cents: 1550 }, error: null }]
    expect(await getAnalysisSettings()).toEqual({ ok: true, data: { defaultBudgetUsd: 15.5, editable: true } })
    expect(fake.queries[0].table).toBe('analysis_config')
    expect(args(0, 'select')).toEqual(['default_budget_cents'])
    expect(args(0, 'eq')).toEqual(['id', true])
  })

  it('직원은 읽기만 한다', async () => {
    fake.user = { id: 'user-1', email: 'staff@example.test', role: 'staff' }
    fake.results = [{ data: { default_budget_cents: 1200 }, error: null }]
    expect(await getAnalysisSettings()).toEqual({ ok: true, data: { defaultBudgetUsd: 12, editable: false } })
  })

  it.each([
    ['칸이 아직 없다(마이그레이션 전)', { data: null, error: { code: '42703', message: 'column does not exist' } }],
    ['줄이 없다', { data: null, error: null }],
    ['값이 범위 밖이다', { data: { default_budget_cents: 5 }, error: null }],
    ['값이 숫자가 아니다', { data: { default_budget_cents: 'x' }, error: null }],
  ])('%s → 기본값 $12로 돌려준다(오류 내용은 내보내지 않는다)', async (_name, result) => {
    fake.results = [result]
    const got = await getAnalysisSettings()
    expect(got).toEqual({ ok: true, data: { defaultBudgetUsd: 12, editable: true } })
    expect(JSON.stringify(got)).not.toContain('column')
  })

  it('로그인하지 않으면 DB를 부르지 않는다', async () => {
    fake.signedIn = false
    await expect(getAnalysisSettings()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('updateDefaultBudget', () => {
  it('관리자가 고치면 센트로 저장하고 새 값을 돌려준다', async () => {
    fake.results = [{ data: [{ default_budget_cents: 2050 }], error: null }]
    expect(await updateDefaultBudget(20.5)).toEqual({ ok: true, data: { defaultBudgetUsd: 20.5, editable: true } })
    expect(fake.queries[0].table).toBe('analysis_config')
    expect(args(0, 'update')).toEqual([{ default_budget_cents: 2050 }])
    expect(args(0, 'eq')).toEqual(['id', true])
    // 새 도면 분석 화면의 기본값이 바로 바뀌어야 한다
    expect(fake.revalidatePath).toHaveBeenCalledWith('/analyses/new')
    expect(fake.revalidatePath).toHaveBeenCalledWith('/settings')
  })

  it('직원은 거절되고 DB를 부르지 않는다', async () => {
    fake.user = { id: 'user-1', email: 'staff@example.test', role: 'staff' }
    expect(await updateDefaultBudget(20)).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fake.queries).toHaveLength(0)
  })

  it.each([
    ['$1보다 작다', 0.5],
    ['$100보다 크다', 100.01],
    ['센트보다 잘다', 12.345],
    ['숫자가 아니다', Number.NaN],
    ['글자다', '20'],
    ['무한대다', Number.POSITIVE_INFINITY],
  ])('%s → 거절하고 DB를 부르지 않는다', async (_name, value) => {
    expect(await updateDefaultBudget(value as number)).toMatchObject({ ok: false, error: { code: 'validation', fields: ['budgetUsd'] } })
    expect(fake.queries).toHaveLength(0)
  })

  it('경계값 $1와 $100은 받는다', async () => {
    fake.results = [{ data: [{ default_budget_cents: 100 }], error: null }]
    expect(await updateDefaultBudget(1)).toMatchObject({ ok: true, data: { defaultBudgetUsd: 1 } })
    fake.results = [{ data: [{ default_budget_cents: 10000 }], error: null }]
    expect(await updateDefaultBudget(100)).toMatchObject({ ok: true, data: { defaultBudgetUsd: 100 } })
  })

  it('DB 오류(칸이 없음, 권한 없음)나 0행이면 실패이고 오류 내용을 내보내지 않는다', async () => {
    fake.results = [{ data: null, error: { code: '42703', message: 'column "default_budget_cents" does not exist' } }]
    const missing = await updateDefaultBudget(20)
    expect(missing).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(JSON.stringify(missing)).not.toContain('column')
    fake.results = [{ data: [], error: null }]
    expect(await updateDefaultBudget(20)).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(fake.revalidatePath).not.toHaveBeenCalled()
  })

  it('로그인하지 않으면 DB를 부르지 않는다', async () => {
    fake.signedIn = false
    await expect(updateDefaultBudget(20)).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})
