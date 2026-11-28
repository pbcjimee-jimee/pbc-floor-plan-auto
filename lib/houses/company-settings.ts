import { z } from 'zod'
import { CATS, DEFAULT_COATS, DEFAULT_SPREAD, emptyEstimate, type Cat, type Estimate } from './estimate'

// 회사 기본 단가·페인트 설정(company_settings 한 줄). 새 집의 estimate 시작값과 "회사 기본 단가 채우기"가 쓴다.
// DB 칸: default_rates = { walls, ceil, doors, clad, eaves (AUD/m²), doorEach (문짝 개당 AUD) }, paint = { coats, spread }.
// 서버(lib/actions/settings.ts)와 클라이언트(채우기 버튼)가 함께 쓰므로 server-only를 붙이지 않는다.

const rate = z.number().nonnegative().max(1_000_000).nullable()

export const companySettingsSchema = z.object({
  rates: z.partialRecord(z.enum(CATS), rate),
  /** 문짝 산정이 개수일 때의 개당 단가(AUD/개) */
  doorEach: rate,
  /** 분류마다 같은 기본 도장 횟수 */
  coats: z.number().int().positive().max(10),
  /** 도포율(m²/L, 1회 기준) */
  spread: z.number().positive().max(100),
})

export type CompanySettings = z.infer<typeof companySettingsSchema>

export function defaultCompanySettings(): CompanySettings {
  return { rates: {}, doorEach: null, coats: DEFAULT_COATS, spread: DEFAULT_SPREAD }
}

// DB의 두 jsonb 칸. 빠진 값은 기본값, 잘못된 값은 칸마다 기본값으로 돌린다(설정 화면이 열리지 않는 일이 없게).
const stored = z.record(z.string(), z.unknown())

/** DB 행(default_rates, paint)을 읽는다. */
export function settingsFromRow(row: { default_rates: unknown; paint: unknown } | null | undefined): CompanySettings {
  const base = defaultCompanySettings()
  if (!row) return base
  const rawRates = stored.safeParse(row.default_rates)
  const rawPaint = stored.safeParse(row.paint)
  const ratesIn = rawRates.success ? rawRates.data : {}
  const paintIn = rawPaint.success ? rawPaint.data : {}
  const readRate = (value: unknown): number | null => {
    const parsed = rate.safeParse(value)
    return parsed.success ? parsed.data : null
  }
  const rates: CompanySettings['rates'] = {}
  for (const c of CATS) {
    const value = readRate(ratesIn[c])
    if (value !== null) rates[c] = value
  }
  const coats = companySettingsSchema.shape.coats.safeParse(paintIn.coats)
  const spread = companySettingsSchema.shape.spread.safeParse(paintIn.spread)
  return {
    rates,
    doorEach: readRate(ratesIn.doorEach),
    coats: coats.success ? coats.data : base.coats,
    spread: spread.success ? spread.data : base.spread,
  }
}

/** 저장할 DB 칸. 비운 단가는 넣지 않는다. */
export function settingsToRow(settings: CompanySettings): { default_rates: Record<string, number>; paint: { coats: number; spread: number } } {
  const defaultRates: Record<string, number> = {}
  for (const c of CATS) {
    const value = settings.rates[c]
    if (typeof value === 'number') defaultRates[c] = value
  }
  if (settings.doorEach !== null) defaultRates.doorEach = settings.doorEach
  return { default_rates: defaultRates, paint: { coats: settings.coats, spread: settings.spread } }
}

/** 문짝 산정 방식에 맞는 회사 단가(개수면 개당 단가, 아니면 m² 단가). */
export function companyRate(settings: CompanySettings, c: Cat, doorMode: Estimate['doorMode']): number | null {
  if (c === 'doors' && doorMode === 'count') return settings.doorEach
  return settings.rates[c] ?? null
}

/** 새 집의 견적 설정. 단가·횟수·도포율을 회사 기본값으로 시작한다(기본값과 같은 것은 적지 않는다). */
export function estimateFromCompany(settings: CompanySettings): Estimate {
  const estimate = emptyEstimate()
  for (const c of CATS) {
    const value = companyRate(settings, c, estimate.doorMode)
    if (value !== null) estimate.rates[c] = value
    if (settings.coats !== DEFAULT_COATS) estimate.coats[c] = settings.coats
  }
  estimate.spread = settings.spread
  return estimate
}

/** 단가가 비어 있는 분류만 회사 기본값으로 채운다. 채운 분류 목록도 돌려준다. */
export function fillRates(estimate: Estimate, settings: CompanySettings): { estimate: Estimate; filled: Cat[] } {
  const rates = { ...estimate.rates }
  const filled: Cat[] = []
  for (const c of CATS) {
    if (rates[c] !== null && rates[c] !== undefined) continue
    const value = companyRate(settings, c, estimate.doorMode)
    if (value === null) continue
    rates[c] = value
    filled.push(c)
  }
  return { estimate: filled.length ? { ...estimate, rates } : estimate, filled }
}
