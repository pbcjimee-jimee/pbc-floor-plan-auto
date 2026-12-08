import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  amountState,
  describeScope,
  groupCats,
  groupEntries,
  groupState,
  materialChange,
  normalizeScope,
  paintNoteFor,
  scopeAmounts,
  scopeEstimate,
  toggleCat,
  toggleGroup,
  type ScopeNames,
} from '@/components/paint-scope-fields-state'
import { emptyEstimate } from '@/lib/houses/estimate'
import { getMessages } from '@/lib/i18n'
import { LEGACY_SCOPE, PAINT_CATS, SCOPE_TREE, type ScopeGroup } from '@/lib/houses/paint-scope'

// 도장 범위 체크박스 묶음(components/paint-scope-fields.tsx)의 켜고 끄는 논리와 표시용 수량.

const [interior, exterior] = SCOPE_TREE as [ScopeGroup, ScopeGroup]
const intTimber = interior.groups?.[0] as ScopeGroup
const extWall = exterior.groups?.[0] as ScopeGroup

describe('groupEntries: 화면에 그리는 순서', () => {
  it('실내는 천장 · 벽 · [실내 목부], 외부는 [외벽] · 이브스 · 페이샤 · 거터 · 다운파이프 · [외부 목부]', () => {
    const names = (group: ScopeGroup) => groupEntries(group).map((e) => (e.kind === 'cat' ? e.cat : `[${e.group.id}]`))
    expect(names(interior)).toEqual(['ceil', 'walls', '[intTimber]'])
    expect(names(exterior)).toEqual(['[extWall]', 'eaves', 'fascia', 'gutter', 'downpipe', '[extTimber]'])
    expect(names(intTimber)).toEqual(['entry', 'doors', 'win', 'arch', 'skirt'])
  })
})

describe('groupCats · groupState', () => {
  it('묶음 안의 분류를 아래 묶음까지 PAINT_CATS 순서로', () => {
    expect(groupCats(interior)).toEqual(['ceil', 'walls', 'entry', 'doors', 'win', 'arch', 'skirt'])
    expect(groupCats(exterior)).toEqual(PAINT_CATS.slice(7))
  })

  it('전부 · 일부 · 없음', () => {
    expect(groupState(interior, [...PAINT_CATS])).toBe('all')
    expect(groupState(interior, ['walls'])).toBe('some')
    expect(groupState(interior, ['eaves'])).toBe('none')
    expect(groupState(interior, [])).toBe('none')
    // 아래 묶음 하나만 전부 켜져도 위 묶음은 일부
    expect(groupState(interior, ['entry', 'doors', 'win', 'arch', 'skirt'])).toBe('some')
    expect(groupState(intTimber, ['entry', 'doors', 'win', 'arch', 'skirt'])).toBe('all')
  })
})

describe('toggleCat · toggleGroup · normalizeScope', () => {
  it('항목 하나를 켜고 끄면 PAINT_CATS 순서로 정리된다', () => {
    expect(toggleCat(['eaves'], 'walls', true)).toEqual(['walls', 'eaves'])
    expect(toggleCat(['walls', 'eaves'], 'walls', false)).toEqual(['eaves'])
    expect(toggleCat(['walls'], 'walls', true)).toEqual(['walls'])
  })

  it('묶음: 전부 켜져 있으면 전부 끄고, 일부나 없음이면 전부 켠다', () => {
    expect(toggleGroup([...PAINT_CATS], interior)).toEqual(PAINT_CATS.slice(7))
    expect(toggleGroup(['walls', 'eaves'], interior)).toEqual(['ceil', 'walls', 'entry', 'doors', 'win', 'arch', 'skirt', 'eaves'])
    expect(toggleGroup(['eaves'], extWall)).toEqual(['clad', 'render', 'brick', 'eaves'])
    expect(toggleGroup(['clad', 'render', 'brick', 'eaves'], extWall)).toEqual(['eaves'])
  })

  it('정리: 모르는 값과 중복은 버리고 PAINT_CATS 순서로', () => {
    expect(normalizeScope(['eaves', 'paint', 'walls', 'walls', 'ceil'])).toEqual(['ceil', 'walls', 'eaves'])
  })
})

describe('describeScope: 진행 화면의 글', () => {
  const names: ScopeNames = {
    groups: { interior: '실내', intTimber: '실내 목부', exterior: '외부', extWall: '외벽', extTimber: '외부 목부' },
    cats: Object.fromEntries(PAINT_CATS.map((c) => [c, c.toUpperCase()])) as ScopeNames['cats'],
  }

  it('고른 것만 묶음 이름과 항목 이름으로. 고른 것이 없는 묶음은 빠진다', () => {
    expect(describeScope(['ceil', 'walls', 'doors', 'arch'], names)).toEqual([
      { group: '실내', items: 'CEIL, WALLS, 실내 목부(DOORS, ARCH)' },
    ])
    expect(describeScope(['clad', 'brick', 'downpipe', 'winExt'], names)).toEqual([
      { group: '외부', items: '외벽(CLAD, BRICK), DOWNPIPE, 외부 목부(WINEXT)' },
    ])
    expect(describeScope([], names)).toEqual([])
    expect(describeScope([...PAINT_CATS], names)).toHaveLength(2)
  })
})

describe('scopeAmounts: 항목 옆 수량과 개수', () => {
  const model = {
    rows: [
      { l: 0, c: 'walls', o: 'bed1', n: 30 },
      { l: 0, c: 'walls', o: 'bed2', n: 12.5 },
      { l: 0, c: 'doors', o: 'D1', n: 3 },
      { l: 0, c: 'doors', o: 'D2', n: 1.6 },
      { l: 0, c: 'doorsExt', o: 'D2', n: 1.6 },
      { l: 0, c: 'win', o: 'W1', n: 1 },
      { l: 0, c: 'winExt', o: 'W1', n: 1 },
      { l: 1, c: 'win', o: 'W1', n: 2 },
      { l: 0, c: 'downpipe', o: 'drain', n: 3.2, u: 'm' as const },
      { l: 0, c: 'downpipe', o: 'drain', n: 3.1, u: 'm' as const },
      { l: 0, c: 'tile', o: 'bath', n: 9 },
    ],
  }

  it('범위와 상관없이 모든 분류의 수량을 내고, 문 · 창 · 다운파이프는 개수도 낸다', () => {
    const amounts = scopeAmounts(model, { ...emptyEstimate(), scope: ['ceil'] })
    expect(amounts.walls).toEqual({ qty: 42.5, found: true })
    expect(amounts.ceil).toEqual({ qty: 0, found: false })
    expect(amounts.doors).toEqual({ qty: 4.6, count: 2, found: true })
    expect(amounts.doorsExt).toEqual({ qty: 1.6, count: 1, found: true })
    expect(amounts.win).toEqual({ qty: 3, count: 2, found: true })
    expect(amounts.winExt).toEqual({ qty: 1, count: 1, found: true })
    expect(amounts.downpipe.count).toBe(2)
    expect(amounts.downpipe.qty).toBeCloseTo(6.3)
    expect(Object.keys(amounts)).toEqual([...PAINT_CATS])
  })

  it('제외한 줄은 빠진다', () => {
    const amounts = scopeAmounts(model, { ...emptyEstimate(), exclude: ['0|bed1|walls', '*|*|downpipe'] })
    expect(amounts.walls).toEqual({ qty: 12.5, found: true })
    expect(amounts.downpipe).toEqual({ qty: 0, count: 0, found: true })
  })

  it('분류 전체를 제외하면 "제외", 줄이 아예 없으면 "찾지 못함"(찾았는지는 제외 전에 정한다)', () => {
    const amounts = scopeAmounts(model, { ...emptyEstimate(), exclude: ['*|*|walls', '0|drain|downpipe'] })
    expect(amountState(amounts.walls)).toBe('excluded')
    expect(amountState(amounts.downpipe)).toBe('excluded')
    expect(amountState(amounts.ceil)).toBe('notFound')
    expect(amountState(amounts.doors)).toBe('value')
  })

  it('외부 도면이 없는 모델(meta.has.exterior === false)은 외벽 세 항목의 생성기 줄을 없는 것으로 본다', () => {
    const noExterior = {
      meta: { has: { exterior: false } },
      rows: [
        ...model.rows,
        { l: 0, c: 'clad', o: 'w1', n: 20 },
        { l: 0, c: 'render', o: 'w2', n: 10 },
        { l: 0, c: 'brick', o: 'w3', n: 5 },
        { l: 0, c: 'eaves', o: 'roof', n: 7 },
      ],
    }
    const amounts = scopeAmounts(noExterior, emptyEstimate())
    for (const cat of ['clad', 'render', 'brick'] as const) {
      expect(amounts[cat]).toEqual({ qty: 0, found: false })
      expect(amountState(amounts[cat])).toBe('notFound')
    }
    expect(amounts.eaves).toEqual({ qty: 7, found: true })

    // 같은 분류의 켜진 옵션 항목은 센다(꺼진 항목은 세지 않는다)
    const item = (id: string, cat: 'clad' | 'render', on: boolean) => ({ id, name: { ko: id, en: id }, cat, level: 0, area: 12, on })
    const withItems = scopeAmounts(noExterior, { ...emptyEstimate(), items: [item('opt1', 'clad', true), item('opt2', 'render', false)] })
    expect(withItems.clad).toEqual({ qty: 12, found: true })
    expect(amountState(withItems.clad)).toBe('value')
    expect(withItems.render).toEqual({ qty: 0, found: false })

    // 외부 도면이 있으면(또는 표시가 없으면) 그대로 센다
    expect(scopeAmounts({ ...noExterior, meta: { has: { exterior: true } } }, emptyEstimate()).clad).toEqual({ qty: 20, found: true })
    expect(scopeAmounts({ rows: noExterior.rows }, emptyEstimate()).brick).toEqual({ qty: 5, found: true })
  })
})

describe('항목 · 묶음 이름은 뷰어(viewer/scope.js)와 같다', () => {
  const viewer = readFileSync(resolve(__dirname, '../viewer/scope.js'), 'utf8')
  const ko = getMessages('ko').paintScope
  const en = getMessages('en').paintScope

  it.each([...PAINT_CATS])('%s', (cat) => {
    expect(viewer).toContain(`${cat}:['${ko.cats[cat]}','${en.cats[cat]}']`)
  })

  it.each(['interior', 'intTimber', 'exterior', 'extWall', 'extTimber'] as const)('묶음 %s', (id) => {
    const line = viewer.split(/\r?\n/).find((l) => l.includes(`{id:'${id}',`))
    expect(line).toContain(`ko:'${ko.groups[id]}',en:'${en.groups[id]}'`)
  })
})

describe('scopeEstimate: 범위가 없던 예전 집이 원래대로 돌아오면 scope 칸을 뺀다', () => {
  const base = { ...emptyEstimate(), exclude: ['0|bed1|walls'] }
  const legacySorted = ['ceil', 'walls', 'doors', 'clad', 'eaves'] as const

  it('저장된 설정에 scope가 없고 고른 범위가 예전 5개와 같으면 scope 칸 없이', () => {
    const next = scopeEstimate({ ...base, scope: ['walls'] }, [...legacySorted], false)
    expect(next).toEqual(base)
    expect(next).not.toHaveProperty('scope')
    // 순서가 달라도 같은 범위다
    expect(scopeEstimate(base, [...LEGACY_SCOPE], false)).not.toHaveProperty('scope')
  })

  it('저장된 설정에 scope가 없어도 예전 5개와 다르면 scope를 적는다', () => {
    expect(scopeEstimate(base, ['walls', 'eaves'], false)).toEqual({ ...base, scope: ['walls', 'eaves'] })
    expect(scopeEstimate(base, [...legacySorted, 'skirt'], false)).toEqual({ ...base, scope: [...legacySorted, 'skirt'] })
    expect(scopeEstimate(base, [], false)).toEqual({ ...base, scope: [] })
  })

  it('저장된 설정에 scope가 있으면 예전 5개와 같아도 늘 scope를 적는다', () => {
    expect(scopeEstimate(base, [...legacySorted], true)).toEqual({ ...base, scope: [...legacySorted] })
  })
})

describe('paintNoteFor: 층별 외벽 재료 옆 안내', () => {
  const withClad = ['walls', 'clad'] as const
  const withoutClad = ['walls', 'render'] as const

  it('재료가 범위에 있고 도면이 칠하지 않는 마감으로 적었으면 unpainted', () => {
    expect(paintNoteFor('clad', false, withClad)).toBe('unpainted')
  })

  it('재료가 범위에 있고 도면 표기가 없으면 unmarked', () => {
    expect(paintNoteFor('clad', null, withClad)).toBe('unmarked')
  })

  it('재료가 범위에 없고 도면이 도장으로 적었으면 paintedOut', () => {
    expect(paintNoteFor('clad', true, withoutClad)).toBe('paintedOut')
    expect(paintNoteFor('brick', true, [])).toBe('paintedOut')
  })

  it('표기와 범위가 맞으면 안내 없음', () => {
    expect(paintNoteFor('clad', true, withClad)).toBeNull()
    expect(paintNoteFor('clad', false, withoutClad)).toBeNull()
    expect(paintNoteFor('clad', null, withoutClad)).toBeNull()
  })

  it('재료가 other이거나 값이 없으면 안내 없음', () => {
    for (const paint of [true, false, null]) {
      expect(paintNoteFor('other', paint, [...PAINT_CATS])).toBeNull()
      expect(paintNoteFor(null, paint, [...PAINT_CATS])).toBeNull()
      expect(paintNoteFor('other', paint, [])).toBeNull()
    }
  })
})

describe('materialChange: 계산 중 외벽 재료 바꾸기', () => {
  it('계산 중이 아니면 바로 계산한다', () => {
    expect(materialChange(false, null, { level: 0, finish: 'brick' })).toBe('start')
  })
  it('계산 중인 그 층이면 마지막 값을 기억한다(방향키로 여러 칸 옮길 때 값이 튀지 않게)', () => {
    expect(materialChange(true, { level: 0, finish: 'brick' }, { level: 0, finish: 'render' })).toBe('queue')
  })
  it('계산 중에 다른 층을 바꾸면 무시한다', () => {
    expect(materialChange(true, { level: 0, finish: 'brick' }, { level: 1, finish: 'render' })).toBe('ignore')
    expect(materialChange(true, null, { level: 1, finish: 'render' })).toBe('ignore')
  })
})
