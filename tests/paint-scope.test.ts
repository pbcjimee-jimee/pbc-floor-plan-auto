import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CAT_UNIT, LEGACY_SCOPE, PAINT_CATS, SCOPE_TREE, scopeOf, scopeSchema, type PaintCat, type ScopeGroup } from '@/lib/houses/paint-scope'

// 도장 범위(칠하는 분류 목록)의 정의. 계획 2026-12-04-paint-scope-selection.md 작업 1.

/** 묶음 트리를 펼쳐 [분류, 그 분류가 든 묶음 id] 목록을 만든다. */
function flatten(groups: readonly ScopeGroup[]): [PaintCat, ScopeGroup['id']][] {
  return groups.flatMap((g) => [...g.cats.map((c): [PaintCat, ScopeGroup['id']] => [c, g.id]), ...flatten(g.groups ?? [])])
}

describe('paint-scope', () => {
  it('분류 18개가 묶음 트리에 꼭 한 번씩 나온다(걸레받이는 실내 목부)', () => {
    expect(PAINT_CATS).toHaveLength(18)
    const flat = flatten(SCOPE_TREE)
    expect(flat.map(([c]) => c).sort()).toEqual([...PAINT_CATS].sort())
    expect(new Map(flat).get('skirt')).toBe('intTimber')
    expect(SCOPE_TREE.map((g) => g.id)).toEqual(['interior', 'exterior'])
  })

  it('범위가 없는 예전 집은 예전 5개 분류로 읽는다', () => {
    expect(scopeOf({})).toEqual(LEGACY_SCOPE)
    expect([...LEGACY_SCOPE].sort()).toEqual(['ceil', 'clad', 'doors', 'eaves', 'walls'])
    expect(scopeOf({ scope: ['render'] })).toEqual(['render'])
    expect(scopeOf({ scope: [] })).toEqual([])
  })

  it('스키마는 중복을 없애고 PAINT_CATS 순서로 정리한다', () => {
    expect(scopeSchema.parse(['eaves', 'walls', 'walls'])).toEqual(['walls', 'eaves'])
    expect(scopeSchema.parse([])).toEqual([])
  })

  it.each([[['paint']], ['walls'], [[1]], [null]])('모르는 값(%j)은 거부한다', (value) => {
    expect(scopeSchema.safeParse(value).success).toBe(false)
  })

  it('뷰어(viewer/scope.js)의 분류·예전 기본 범위·단위·묶음이 이 정의와 같다', () => {
    // 뷰어는 별도 빌드(esbuild)라 이 파일을 가져올 수 없다. 그래서 글자로 읽어 목록을 비교한다.
    const src = readFileSync(resolve(__dirname, '../viewer/scope.js'), 'utf8')
    const list = (name: string): string[] => {
      const m = src.match(new RegExp(`export const ${name}=\\[([^\\]]*)\\]`))
      expect(m, `${name} 목록이 없음`).not.toBeNull()
      return [...(m?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1])
    }
    expect(list('PAINT_CATS')).toEqual([...PAINT_CATS])
    expect(list('LEGACY_SCOPE')).toEqual([...LEGACY_SCOPE])
    expect([...list('METRE_CATS')].sort()).toEqual(PAINT_CATS.filter((c) => CAT_UNIT[c] === 'm').sort())
    const groups = [...src.matchAll(/\{id:'(\w+)',cats:\[([^\]]*)\]/g)].flatMap((m) =>
      [...m[2].matchAll(/'(\w+)'/g)].map((x) => [x[1], m[1]] as const),
    )
    expect(new Map(groups)).toEqual(new Map(flatten(SCOPE_TREE)))
    expect(groups).toHaveLength(PAINT_CATS.length)
  })

  it('길이(m)로 재는 분류는 아키트레이브·걸레받이·페이샤·거터·다운파이프뿐이다', () => {
    const metres = PAINT_CATS.filter((c) => CAT_UNIT[c] === 'm')
    expect([...metres].sort()).toEqual(['arch', 'archExt', 'downpipe', 'fascia', 'gutter', 'skirt'])
    expect(PAINT_CATS.filter((c) => CAT_UNIT[c] !== 'm' && CAT_UNIT[c] !== 'm2')).toEqual([])
  })
})
