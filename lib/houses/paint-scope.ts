import { z } from 'zod'

// 도장 범위: 집마다 "칠하는 분류"의 목록(houses.estimate.scope). 생성기는 범위와 상관없이 모든 분류를 재고,
// 뷰어와 장부 합계(lib/houses/ledger.ts)가 이 목록으로 거른다. 계획 docs/superpowers/plans/2026-12-04-paint-scope-selection.md.
// 서버와 클라이언트 모두에서 쓸 수 있게 server-only를 붙이지 않는다.

/** 분류 18개. 이 순서가 화면·저장의 정해진 순서다. */
export const PAINT_CATS = [
  'ceil',
  'walls',
  'entry',
  'doors',
  'win',
  'arch',
  'skirt',
  'clad',
  'render',
  'brick',
  'eaves',
  'fascia',
  'gutter',
  'downpipe',
  'entryExt',
  'doorsExt',
  'winExt',
  'archExt',
] as const
export type PaintCat = (typeof PAINT_CATS)[number]

/** 범위가 없는 예전 집(Bellara 원본, "102")이 칠하는 분류. 범위 기능 전과 합계가 같다. */
export const LEGACY_SCOPE: readonly PaintCat[] = ['walls', 'ceil', 'doors', 'clad', 'eaves']

/** 분류의 단위. 면은 m², 아키트레이브·걸레받이·페이샤·거터·다운파이프는 길이(m). m와 m²는 섞어 더하지 않는다. */
export const CAT_UNIT: Record<PaintCat, 'm2' | 'm'> = {
  ceil: 'm2',
  walls: 'm2',
  entry: 'm2',
  doors: 'm2',
  win: 'm2',
  arch: 'm',
  skirt: 'm',
  clad: 'm2',
  render: 'm2',
  brick: 'm2',
  eaves: 'm2',
  fascia: 'm',
  gutter: 'm',
  downpipe: 'm',
  entryExt: 'm2',
  doorsExt: 'm2',
  winExt: 'm2',
  archExt: 'm',
}

/** 체크박스 묶음. 묶음 하나로 안의 분류(와 아래 묶음)를 한 번에 켜고 끈다. */
export type ScopeGroup = {
  id: 'interior' | 'intTimber' | 'exterior' | 'extWall' | 'extTimber'
  cats: readonly PaintCat[]
  groups?: readonly ScopeGroup[]
}

export const SCOPE_TREE: readonly ScopeGroup[] = [
  {
    id: 'interior',
    cats: ['ceil', 'walls'],
    groups: [{ id: 'intTimber', cats: ['entry', 'doors', 'win', 'arch', 'skirt'] }],
  },
  {
    id: 'exterior',
    cats: ['eaves', 'fascia', 'gutter', 'downpipe'],
    groups: [
      { id: 'extWall', cats: ['clad', 'render', 'brick'] },
      { id: 'extTimber', cats: ['entryExt', 'doorsExt', 'winExt', 'archExt'] },
    ],
  },
]

/** 범위 목록. 모르는 값은 거절하고, 중복을 없애 PAINT_CATS 순서로 정리한다. 빈 목록도 받는다. */
export const scopeSchema = z
  .array(z.enum(PAINT_CATS))
  .max(PAINT_CATS.length * 4)
  .transform((scope): PaintCat[] => PAINT_CATS.filter((c) => scope.includes(c)))

/** 집의 범위. 저장값에 없으면 예전 5개(LEGACY_SCOPE). */
export function scopeOf(estimate: { scope?: readonly PaintCat[] }): readonly PaintCat[] {
  return estimate.scope ?? LEGACY_SCOPE
}
