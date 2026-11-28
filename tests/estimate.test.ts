import { describe, expect, it } from 'vitest'
import { coatsOf, DEFAULT_COATS, DEFAULT_SPREAD, emptyEstimate, parseEstimate } from '@/lib/houses/estimate'

describe('Estimate', () => {
  it('DB의 {}와 null은 기본값으로 채운다', () => {
    const expected = { rates: {}, doorMode: 'area', exclude: [], coats: {}, spread: DEFAULT_SPREAD, items: [] }
    expect(parseEstimate({})).toEqual({ ok: true, data: expected })
    expect(parseEstimate(null)).toEqual({ ok: true, data: expected })
    expect(emptyEstimate()).toEqual(expected)
    expect(DEFAULT_SPREAD).toBe(14)
  })

  it('빠진 칸만 기본값으로 채우고 준 값은 그대로 둔다', () => {
    const parsed = parseEstimate({ rates: { walls: 22.5, ceil: null }, coats: { walls: 3 } })
    expect(parsed).toEqual({
      ok: true,
      data: {
        rates: { walls: 22.5, ceil: null },
        doorMode: 'area',
        exclude: [],
        coats: { walls: 3 },
        spread: DEFAULT_SPREAD,
        items: [],
      },
    })
  })

  it('기본값은 매번 새 객체다(서로 공유하지 않는다)', () => {
    const a = parseEstimate({})
    const b = parseEstimate({})
    if (!a.ok || !b.ok) throw new Error('parse 실패')
    a.data.exclude.push('*|*|walls')
    expect(b.data.exclude).toEqual([])
  })

  it('제외 키와 옵션 항목을 받는다', () => {
    const parsed = parseEstimate({
      doorMode: 'count',
      exclude: ['1|bed1|walls', '*|*|eaves'],
      items: [{ id: 'balc', name: { ko: '발코니 하부', en: 'Balcony soffit' }, cat: 'eaves', level: 1, area: 12.5, on: true }],
    })
    expect(parsed.ok).toBe(true)
  })

  it.each([
    ['음수 단가', { rates: { walls: -1 } }],
    ['모르는 분류의 단가', { rates: { roof: 10 } }],
    ['숫자가 아닌 단가', { rates: { walls: '20' } }],
    ['모르는 분류의 횟수', { coats: { tile: 2 } }],
    ['0회', { coats: { walls: 0 } }],
    ['음수 횟수', { coats: { ceil: -2 } }],
    ['소수 횟수', { coats: { ceil: 1.5 } }],
    ['도포율 0', { spread: 0 }],
    ['음수 도포율', { spread: -14 }],
    ['모르는 문짝 산정 방식', { doorMode: 'weight' }],
    ['제외 키 모양', { exclude: ['bed1|walls'] }],
    ['제외 키의 모르는 분류', { exclude: ['1|bed1|tile'] }],
    ['옵션 항목의 모르는 분류', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'tile', level: 0, area: 1, on: true }] }],
    ['옵션 항목의 음수 면적', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'walls', level: 0, area: -1, on: true }] }],
    ['객체가 아님', 'rates'],
    [
      '겹치는 옵션 항목 id',
      {
        items: [
          { id: 'a', name: { ko: 'x', en: 'x' }, cat: 'walls', level: 0, area: 1, on: true },
          { id: 'a', name: { ko: 'y', en: 'y' }, cat: 'ceil', level: 0, area: 2, on: false },
        ],
      },
    ],
    ['이름이 빈 옵션 항목', { items: [{ id: 'x', name: { ko: ' ', en: '' }, cat: 'walls', level: 0, area: 1, on: true }] }],
    ['층 번호가 너무 큰 옵션 항목', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'walls', level: 51, area: 1, on: true }] }],
    ['소수 층 번호', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'walls', level: 1.5, area: 1, on: true }] }],
  ])('%s은 거부한다', (_name, value) => {
    expect(parseEstimate(value).ok).toBe(false)
  })
})

describe('Estimate 보강분(작업 6)', () => {
  it('한쪽 언어 이름만 있는 옵션 항목과 ref를 받는다', () => {
    const parsed = parseEstimate({
      items: [{ id: 'opt-d4', name: { ko: '현관문 D4', en: '' }, cat: 'doors', level: 1, area: 6.53, on: false, ref: 'CC-41' }],
    })
    expect(parsed.ok).toBe(true)
  })

  it('coatsOf는 적지 않은 분류에 기본 2회를 준다', () => {
    expect(coatsOf({ coats: { walls: 3 } }, 'walls')).toBe(3)
    expect(coatsOf({ coats: { walls: 3 } }, 'ceil')).toBe(DEFAULT_COATS)
    expect(DEFAULT_COATS).toBe(2)
  })
})
