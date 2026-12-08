import type { Estimate } from '@/lib/houses/estimate'
import { ledgerTotals, modelRows, type LedgerModel } from '@/lib/houses/ledger'
import type { ExtMaterial } from '@/lib/houses/source-edit'
import { LEGACY_SCOPE, PAINT_CATS, SCOPE_TREE, type PaintCat, type ScopeGroup } from '@/lib/houses/paint-scope'

// 도장 범위 체크박스 묶음(paint-scope-fields.tsx)의 켜고 끄는 논리와 표시용 글·수량. 화면 없이 시험한다.
// 범위 배열은 언제나 PAINT_CATS 순서로 정리해 돌려준다(저장 형식과 같다).

export type GroupId = ScopeGroup['id']
export type ScopeEntry = { kind: 'cat'; cat: PaintCat } | { kind: 'group'; group: ScopeGroup }
export type GroupState = 'all' | 'some' | 'none'

const order = (cat: PaintCat) => PAINT_CATS.indexOf(cat)

/** 모르는 값과 중복을 버리고 PAINT_CATS 순서로. */
export function normalizeScope(cats: Iterable<string>): PaintCat[] {
  const set = new Set<string>(cats)
  return PAINT_CATS.filter((c) => set.has(c))
}

/** 묶음 안의 분류(아래 묶음 포함), PAINT_CATS 순서. */
export function groupCats(group: ScopeGroup): PaintCat[] {
  return normalizeScope([...group.cats, ...(group.groups ?? []).flatMap(groupCats)])
}

/**
 * 화면에 그리는 순서: 항목과 아래 묶음을 첫 분류의 PAINT_CATS 위치로 섞어 놓는다.
 * 실내 = 천장 · 벽 · [실내 목부], 외부 = [외벽] · 이브스 · 페이샤 · 거터 · 다운파이프 · [외부 목부].
 */
export function groupEntries(group: ScopeGroup): ScopeEntry[] {
  const entries: { at: number; entry: ScopeEntry }[] = [
    ...group.cats.map((cat) => ({ at: order(cat), entry: { kind: 'cat', cat } as ScopeEntry })),
    ...(group.groups ?? []).map((sub) => ({ at: order(groupCats(sub)[0]), entry: { kind: 'group', group: sub } as ScopeEntry })),
  ]
  return entries.sort((a, b) => a.at - b.at).map((e) => e.entry)
}

export function groupState(group: ScopeGroup, value: readonly PaintCat[]): GroupState {
  const cats = groupCats(group)
  const on = cats.filter((c) => value.includes(c)).length
  return on === 0 ? 'none' : on === cats.length ? 'all' : 'some'
}

export function toggleCat(value: readonly PaintCat[], cat: PaintCat, on: boolean): PaintCat[] {
  return normalizeScope(on ? [...value, cat] : value.filter((c) => c !== cat))
}

/** 전부 켜져 있으면 전부 끄고, 일부나 없음이면 전부 켠다. */
export function toggleGroup(value: readonly PaintCat[], group: ScopeGroup): PaintCat[] {
  const cats = groupCats(group)
  if (groupState(group, value) === 'all') return normalizeScope(value.filter((c) => !cats.includes(c)))
  return normalizeScope([...value, ...cats])
}

export type ScopeNames = { groups: Record<GroupId, string>; cats: Record<PaintCat, string> }

/** 진행 화면의 범위 글. 맨 위 묶음마다 한 줄, 고른 것이 없는 묶음은 뺀다. 예: 실내 — 천장, 벽, 실내 목부(문, 아키트레이브) */
export function describeScope(scope: readonly PaintCat[], names: ScopeNames): { group: string; items: string }[] {
  const items = (group: ScopeGroup): string[] =>
    groupEntries(group).flatMap((entry) => {
      if (entry.kind === 'cat') return scope.includes(entry.cat) ? [names.cats[entry.cat]] : []
      const inner = items(entry.group)
      return inner.length ? [`${names.groups[entry.group.id]}(${inner.join(', ')})`] : []
    })
  return SCOPE_TREE.flatMap((group) => {
    const list = items(group)
    return list.length ? [{ group: names.groups[group.id], items: list.join(', ') }] : []
  })
}

/**
 * 항목 옆에 보이는 수량(분류의 단위 그대로, 제외 반영)과 개수(문 · 창 · 다운파이프만).
 * found: 제외를 적용하기 전에 그 분류가 있는가(생성기 줄 modelRows 또는 켜진 옵션 항목).
 */
export type ScopeAmount = { qty: number; count?: number; found: boolean }

/** 표시 상태: 수량, 모두 제외해 0(excluded), 도면에서 찾지 못해 0(notFound). */
export function amountState(amount: ScopeAmount): 'value' | 'excluded' | 'notFound' {
  if (amount.qty > 0) return 'value'
  return amount.found ? 'excluded' : 'notFound'
}

/** 개수를 함께 보이는 분류와 장부 합계의 개수 칸. */
const COUNT_KEY: Partial<Record<PaintCat, 'doors' | 'windows' | 'downpipes'>> = {
  doors: 'doors',
  doorsExt: 'doors',
  win: 'windows',
  winExt: 'windows',
  downpipe: 'downpipes',
}

/**
 * 모든 분류의 수량. 고르지 않은 항목도 보여야 고를 수 있으므로 범위를 전부로 놓고 장부 합계(ledgerTotals)를 쓴다.
 * 제외한 줄과 켜진 옵션 항목은 그대로 반영된다. 개수는 그 분류 하나만 범위로 놓고 센다(장부 합계의 개수 규칙 그대로).
 * model은 meta가 든 표시 모델 그대로 넘긴다(meta.has.exterior === false면 외벽 줄을 없는 것으로 본다).
 */
export function scopeAmounts(model: LedgerModel, estimate: Estimate): Record<PaintCat, ScopeAmount> {
  const all = ledgerTotals(model, { ...estimate, scope: [...PAINT_CATS] })
  // 찾았는가는 제외 전에 정한다. 외부 도면이 없는 집의 외벽 줄은 modelRows가 이미 뺀다(meta가 든 모델을 받아야 한다).
  const found = new Set<string>([
    ...modelRows(model).map((row) => row.c),
    ...estimate.items.filter((item) => item.on).map((item) => item.cat),
  ])
  return Object.fromEntries(
    PAINT_CATS.map((cat) => {
      const key = COUNT_KEY[cat]
      const amount: ScopeAmount = { qty: all.areas[cat], found: found.has(cat) }
      if (key) amount.count = ledgerTotals(model, { ...estimate, scope: [cat] }).counts[key]
      return [cat, amount]
    }),
  ) as Record<PaintCat, ScopeAmount>
}

/**
 * 범위를 바꾼 도장 설정. 저장된 설정에 scope가 없던 집(savedHasScope = false)에서 고른 범위가 예전 5개(LEGACY_SCOPE)와
 * 같아지면 scope 칸을 뺀다(껐다 다시 켜 원래대로 돌아오면 저장할 것이 없게). 그 밖에는 언제나 scope를 적는다.
 */
export function scopeEstimate(estimate: Estimate, scope: readonly PaintCat[], savedHasScope: boolean): Estimate {
  const sameAsLegacy = scope.length === LEGACY_SCOPE.length && LEGACY_SCOPE.every((c) => scope.includes(c))
  if (!savedHasScope && sameAsLegacy) {
    const rest: Estimate = { ...estimate }
    delete rest.scope
    return rest
  }
  return { ...estimate, scope: [...scope] }
}

/** 층별 외벽 재료 옆 안내. unpainted: 범위에 있는데 도면은 칠하지 않는 마감, unmarked: 범위에 있는데 도면 표기 없음, paintedOut: 범위에 없는데 도면은 도장. */
export type PaintNote = 'unpainted' | 'unmarked' | 'paintedOut'

/**
 * 층의 외벽 재료(extFinish)와 도면의 도장 표기(extPaint)를 고른 범위와 맞춰 보이는 안내. 맞으면 null.
 * 재료가 other(칠하지 않는 마감, 범위 항목이 없다)이거나 값이 없으면 안내하지 않는다.
 */
export function paintNoteFor(material: ExtMaterial | null, paint: boolean | null, scope: readonly PaintCat[]): PaintNote | null {
  if (material === null || material === 'other') return null
  const inScope = scope.includes(material)
  if (inScope && paint === false) return 'unpainted'
  if (inScope && paint === null) return 'unmarked'
  if (!inScope && paint === true) return 'paintedOut'
  return null
}

export type MaterialChoice = { level: number; finish: ExtMaterial }

/**
 * 층별 외벽 재료 선택칸을 바꿨을 때 할 일(paint-scope-panel.tsx).
 * - 계산 중이 아니면 바로 다시 계산한다(start).
 * - 계산 중인 그 층이면 마지막 값을 기억했다가 계산이 끝난 뒤 그 값으로 다시 계산한다(queue).
 *   닫힌 선택칸에서 방향키를 누를 때마다 change가 일어나므로, 버리면 고르는 도중에 값이 튄다.
 * - 계산 중에 다른 층을 바꾸면 무시한다(ignore). 한 번에 한 층만 계산한다.
 */
export function materialChange(pending: boolean, choosing: MaterialChoice | null, next: MaterialChoice): 'start' | 'queue' | 'ignore' {
  if (!pending) return 'start'
  return choosing?.level === next.level ? 'queue' : 'ignore'
}
