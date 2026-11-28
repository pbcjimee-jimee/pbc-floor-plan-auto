import type { RenderModel } from '@/lib/generator/client'
import { CATS, coatsOf, type Cat, type Estimate } from './estimate'

// 장부 합계(작업 6). 뷰어(viewer/app.js의 ledger()·rows()·areas()와 quote.js의 qty()·priceSummary())와 같은 규칙이다.
// 면적은 생성기가 만든 장부(model.rows)의 n과 사람이 넣은 옵션 항목의 area를 더하기만 한다(계산식을 다시 쓰지 않는다).
//   1) 장부 줄 + 켜진 옵션 항목(줄 하나로 본다: 층 level, 대상 id, 분류 cat, 순면적 area)
//   2) 층 필터(level을 주면 그 층만)
//   3) 제외 키 "층|대상ID|분류" 또는 "*|*|분류"에 걸리는 줄을 뺀다(옵션 항목에도 같은 규칙)
//   4) 분류(walls·ceil·doors·clad·eaves)별로 더한다. tile·render 등 도장하지 않는 분류는 세지 않는다.
// 페인트 양(L) = 면적 × 횟수 ÷ 도포율. 문짝 수 = 남은 doors 줄의 서로 다른 "층|대상" 수.
// 금액: doorMode가 'count'면 문은 문짝 수 × 개당 단가, 나머지는 면적 × m² 단가. 단가가 있고 수량이 있는 분류만 더하며,
// 그런 분류가 하나도 없으면 null(뷰어의 "—")이다.

export type LedgerRow = { l: number; c: string; o: string; n: number }

export type LedgerTotals = {
  areas: Record<Cat, number>
  litres: Record<Cat, number>
  amount: number | null
  doorCount: number
}

/** 뷰어와 같은 "수량이 있다"의 기준(반올림 잡음은 없는 것으로 본다). */
const EPSILON = 0.00001

type EstimateRules = Pick<Estimate, 'exclude' | 'items'>

/** 제외 키. 장부 줄의 l|o|c와 같은 모양이다. */
export function excludeKey(row: Pick<LedgerRow, 'l' | 'o' | 'c'>): string {
  return `${row.l}|${row.o}|${row.c}`
}

/** 합계에 들어가는 줄(제외를 빼고 켜진 옵션 항목을 더한 것). level을 주면 그 층만. */
export function includedRows(model: Pick<RenderModel, 'rows'>, estimate: EstimateRules, level?: number): LedgerRow[] {
  const excluded = new Set(estimate.exclude)
  const items: LedgerRow[] = estimate.items.filter((item) => item.on).map((item) => ({ l: item.level, c: item.cat, o: item.id, n: item.area }))
  return [...model.rows, ...items].filter(
    (row) =>
      (level === undefined || row.l === level) && !excluded.has(excludeKey(row)) && !excluded.has(`*|*|${row.c}`),
  )
}

function isCat(c: string): c is Cat {
  return (CATS as readonly string[]).includes(c)
}

function zeros(): Record<Cat, number> {
  return { walls: 0, ceil: 0, doors: 0, clad: 0, eaves: 0 }
}

export function ledgerTotals(model: Pick<RenderModel, 'rows'>, estimate: Estimate, level?: number): LedgerTotals {
  const rows = includedRows(model, estimate, level)
  const areas = zeros()
  const doors = new Set<string>()
  for (const row of rows) {
    if (!isCat(row.c)) continue
    areas[row.c] += row.n
    if (row.c === 'doors') doors.add(`${row.l}|${row.o}`)
  }
  const litres = zeros()
  for (const c of CATS) litres[c] = (areas[c] * coatsOf(estimate, c)) / estimate.spread

  const doorCount = doors.size
  let amount = 0
  let priced = false
  for (const c of CATS) {
    const rate = estimate.rates[c]
    if (rate === null || rate === undefined) continue
    const qty = c === 'doors' && estimate.doorMode === 'count' ? doorCount : areas[c]
    if (qty <= EPSILON) continue
    priced = true
    amount += qty * rate
  }
  return { areas, litres, amount: priced ? amount : null, doorCount }
}
