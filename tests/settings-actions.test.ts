import { beforeEach, describe, expect, it, vi } from 'vitest'

// 회사 기본 단가(lib/actions/settings.ts)와 그 계산(lib/houses/company-settings.ts). Supabase·세션은 가짜다.

type Call = { method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  role: 'admin' as 'admin' | 'staff',
  signedIn: true,
  result: { data: null, error: null } as DbResult,
  calls: [] as Call[],
  tables: [] as string[],
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))

import { getCompanySettings, saveCompanySettings } from '@/lib/actions/settings'
import {
  defaultCompanySettings,
  estimateFromCompany,
  fillRates,
  settingsFromRow,
  type CompanySettings,
} from '@/lib/houses/company-settings'
import { emptyEstimate } from '@/lib/houses/estimate'

function queryBuilder() {
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'update', 'eq', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      fake.calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.result).then(resolve, reject)
  return builder
}

const valid: CompanySettings = {
  rates: { walls: 16, ceil: 14, clad: 30, eaves: 26 },
  doorEach: 110,
  coats: 2,
  spread: 14,
}

beforeEach(() => {
  vi.clearAllMocks()
  fake.role = 'admin'
  fake.signedIn = true
  fake.calls = []
  fake.tables = []
  fake.result = { data: null, error: null }
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'x@example.test', role: fake.role }
  })
  fake.createClient.mockImplementation(async () => ({
    from: (table: string) => {
      fake.tables.push(table)
      return queryBuilder()
    },
  }))
})

describe('saveCompanySettings', () => {
  it('staff는 거부하고 DB를 부르지 않는다', async () => {
    fake.role = 'staff'
    const result = await saveCompanySettings(valid)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('forbidden')
    expect(fake.createClient).not.toHaveBeenCalled()
  })

  it.each([
    ['음수 단가', { ...valid, rates: { walls: -1 } }],
    ['음수 개당 단가', { ...valid, doorEach: -5 }],
    ['모르는 분류', { ...valid, rates: { tile: 10 } }],
    ['0회', { ...valid, coats: 0 }],
    ['소수 횟수', { ...valid, coats: 1.5 }],
    ['도포율 0', { ...valid, spread: 0 }],
    ['음수 도포율', { ...valid, spread: -14 }],
    ['글자 단가', { ...valid, rates: { walls: '16' } }],
  ])('%s은 validation으로 거부하고 DB를 부르지 않는다', async (_name, input) => {
    const result = await saveCompanySettings(input)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('validation')
    expect(fake.createClient).not.toHaveBeenCalled()
  })

  it('admin은 한 줄(id=true)을 고친다. 비운 단가는 적지 않는다', async () => {
    fake.result = { data: [{ default_rates: { walls: 16, doorEach: 110 }, paint: { coats: 3, spread: 12 } }], error: null }
    const result = await saveCompanySettings({ ...valid, rates: { walls: 16, ceil: null }, coats: 3, spread: 12 })
    expect(fake.tables).toEqual(['company_settings'])
    const update = fake.calls.find((c) => c.method === 'update')
    expect(update?.args[0]).toEqual({ default_rates: { walls: 16, doorEach: 110 }, paint: { coats: 3, spread: 12 } })
    expect(fake.calls.find((c) => c.method === 'eq')?.args).toEqual(['id', true])
    expect(result).toEqual({ ok: true, data: { rates: { walls: 16 }, doorEach: 110, coats: 3, spread: 12 } })
  })

  it('고친 줄이 없으면(0행) 실패다', async () => {
    fake.result = { data: [], error: null }
    const result = await saveCompanySettings(valid)
    expect(result.ok).toBe(false)
  })

  it('로그인하지 않으면 DB를 부르지 않는다', async () => {
    fake.signedIn = false
    await expect(saveCompanySettings(valid)).rejects.toThrow('NEXT_REDIRECT')
    await expect(getCompanySettings()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('getCompanySettings', () => {
  it('staff도 읽는다. 빈 줄이나 없는 줄은 기본값', async () => {
    fake.role = 'staff'
    fake.result = { data: { default_rates: {}, paint: {} }, error: null }
    expect(await getCompanySettings()).toEqual({ ok: true, data: defaultCompanySettings() })
    fake.result = { data: null, error: null }
    expect(await getCompanySettings()).toEqual({ ok: true, data: defaultCompanySettings() })
  })
})

describe('회사 기본값 계산', () => {
  it('잘못 저장된 칸은 칸마다 기본값으로 읽는다', () => {
    expect(settingsFromRow({ default_rates: { walls: -3, ceil: 14, doorEach: 'x' }, paint: { coats: 0, spread: 12 } })).toEqual({
      rates: { ceil: 14 },
      doorEach: null,
      coats: 2,
      spread: 12,
    })
  })

  it('새 집의 견적 설정은 회사 단가·횟수·도포율로 시작한다(기본값과 같으면 빈 설정과 같다)', () => {
    expect(estimateFromCompany(defaultCompanySettings())).toEqual(emptyEstimate())
    const e = estimateFromCompany({ ...valid, coats: 3, spread: 12 })
    expect(e.rates).toEqual({ walls: 16, ceil: 14, clad: 30, eaves: 26 })
    expect(e.coats).toEqual({ walls: 3, ceil: 3, doors: 3, clad: 3, eaves: 3 })
    expect(e.spread).toBe(12)
    expect(e.doorMode).toBe('area')
  })

  it('채우기는 비어 있는 분류만 채우고, 문짝은 산정 방식에 맞는 단가를 쓴다', () => {
    const base = { ...emptyEstimate(), rates: { walls: 20, ceil: null } }
    const area = fillRates(base, valid)
    expect(area.estimate.rates).toEqual({ walls: 20, ceil: 14, clad: 30, eaves: 26 })
    expect(area.filled).toEqual(['ceil', 'clad', 'eaves'])
    const count = fillRates({ ...base, doorMode: 'count' }, valid)
    expect(count.estimate.rates.doors).toBe(110)
    const none = fillRates(area.estimate, valid)
    expect(none.filled).toEqual([])
    expect(none.estimate).toBe(area.estimate)
  })
})
