import type { RenderModel } from '@/lib/generator/client'
import type { Estimate } from './estimate'
import { CAT_UNIT, PAINT_CATS, scopeOf, type PaintCat } from './paint-scope'

// 장부 합계. 뷰어(viewer/app.js의 ledger()·rows()·areas())와 같은 규칙이다.
// 수량은 생성기가 만든 장부(model.rows)의 n과 사람이 넣은 옵션 항목의 area를 더하기만 한다(계산식을 다시 쓰지 않는다).
//   0) 외부 도면이 없는 집(model.meta.has.exterior === false)은 생성기의 외벽 줄(clad·render·brick)을 없는 것으로 본다(modelRows).
//      생성기는 평면만 있어도 외벽 줄을 내지만 그 높이는 도면에서 읽은 값이 아니다. 사람이 넣은 옵션 항목은 그대로 센다.
//      meta·has가 없거나 exterior가 true면 그대로다. 범위가 있든 없든 같은 규칙이고 합계·개수·"도면에서 찾았는가" 모두 이 줄을 쓴다.
//   1) 생성기 줄(0을 거친 것) + 켜진 옵션 항목(줄 하나로 본다: 층 level, 대상 id, 분류 cat, 수량 area)
//   2) 층 필터(level을 주면 그 층만)
//   3) 도장 범위(estimate.scope, 없으면 예전 5개)에 든 분류의 줄만 남긴다(옵션 항목에도 같은 규칙)
//   4) 제외 키 "층|대상ID|분류" 또는 "*|*|분류"에 걸리는 줄을 뺀다(옵션 항목에도 같은 규칙)
//   5) 분류별로 그 분류의 단위(CAT_UNIT) 그대로 더한다. tile 등 18개에 없는 분류는 세지 않는다.
//      총합은 m²끼리(areaM2), m끼리(lengthM) 따로 낸다(섞어 더하지 않는다).
// 개수: 문(doors·doorsExt)과 창(win·winExt)은 남은 줄의 서로 다른 "층|대상" 수(한 문의 실내 면·외부 면 줄은 하나로 센다).
//       다운파이프는 남은 downpipe 줄의 수다. 생성기가 다운파이프마다 줄을 하나씩 내고, 대상 ID는 여러 개가 같을 수 있다
//       (Bellara는 모두 drain). 그래서 제외 키 "층|drain|downpipe"는 그 층의 다운파이프를 모두 뺀다.
// 금액과 페인트 양(L)은 Calculate 브랜치에 있다.

/** 장부 줄. 길이 분류의 줄만 생성기가 u: 'm'을 붙인다(합계는 u가 아니라 CAT_UNIT으로 나눈다). */
export type LedgerRow = { l: number; c: string; o: string; n: number; u?: 'm' }

export type LedgerTotals = {
  areas: Record<PaintCat, number>
  areaM2: number
  lengthM: number
  counts: { doors: number; windows: number; downpipes: number }
}

/** 장부를 읽는 모델. meta는 선택이다(줄만 넘겨도 된다). meta.has.exterior만 본다. */
export type LedgerModel = Pick<RenderModel, 'rows'> & { meta?: unknown }

/** 외부 도면이 없으면 생성기가 내도 세지 않는 외벽 분류. */
const EXTERIOR_WALL_CATS: readonly string[] = ['clad', 'render', 'brick']

/** 표시 모델이 외부 도면이 없다고 적었는가(meta.has.exterior === false일 때만 true). */
function lacksExterior(meta: unknown): boolean {
  if (!meta || typeof meta !== 'object' || !('has' in meta)) return false
  const has = meta.has
  return !!has && typeof has === 'object' && 'exterior' in has && has.exterior === false
}

/** 세는 생성기 줄. 외부 도면이 없으면 외벽(clad·render·brick) 줄을 뺀다. 옵션 항목은 들어 있지 않다. */
export function modelRows(model: LedgerModel): LedgerRow[] {
  return lacksExterior(model.meta) ? model.rows.filter((row) => !EXTERIOR_WALL_CATS.includes(row.c)) : model.rows
}

/** 서로 다른 "층|대상"으로 세는 분류. 다운파이프는 줄 수로 세므로 여기 없다. */
const COUNTED: Record<'doors' | 'windows', readonly PaintCat[]> = {
  doors: ['doors', 'doorsExt'],
  windows: ['win', 'winExt'],
}

/** 제외 키. 장부 줄의 l|o|c와 같은 모양이다. */
export function excludeKey(row: Pick<LedgerRow, 'l' | 'o' | 'c'>): string {
  return `${row.l}|${row.o}|${row.c}`
}

/** 합계에 들어가는 줄(범위 밖과 제외를 빼고 켜진 옵션 항목을 더한 것). level을 주면 그 층만. */
export function includedRows(model: LedgerModel, estimate: Estimate, level?: number): LedgerRow[] {
  const scope = new Set<string>(scopeOf(estimate))
  const excluded = new Set(estimate.exclude)
  const items: LedgerRow[] = estimate.items.filter((item) => item.on).map((item) => ({ l: item.level, c: item.cat, o: item.id, n: item.area }))
  return [...modelRows(model), ...items].filter(
    (row) =>
      (level === undefined || row.l === level) &&
      scope.has(row.c) &&
      !excluded.has(excludeKey(row)) &&
      !excluded.has(`*|*|${row.c}`),
  )
}

function isPaintCat(c: string): c is PaintCat {
  return (PAINT_CATS as readonly string[]).includes(c)
}

export function ledgerTotals(model: LedgerModel, estimate: Estimate, level?: number): LedgerTotals {
  const areas = Object.fromEntries(PAINT_CATS.map((c) => [c, 0])) as Record<PaintCat, number>
  const seen = { doors: new Set<string>(), windows: new Set<string>() }
  let downpipes = 0
  for (const row of includedRows(model, estimate, level)) {
    if (!isPaintCat(row.c)) continue
    areas[row.c] += row.n
    if (row.c === 'downpipe') downpipes += 1
    for (const key of Object.keys(COUNTED) as (keyof typeof COUNTED)[]) {
      if (COUNTED[key].includes(row.c)) seen[key].add(`${row.l}|${row.o}`)
    }
  }
  let areaM2 = 0
  let lengthM = 0
  for (const c of PAINT_CATS) {
    if (CAT_UNIT[c] === 'm') lengthM += areas[c]
    else areaM2 += areas[c]
  }
  return {
    areas,
    areaM2,
    lengthM,
    counts: { doors: seen.doors.size, windows: seen.windows.size, downpipes },
  }
}
