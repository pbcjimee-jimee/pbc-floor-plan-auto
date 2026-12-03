import { describe, expect, it } from 'vitest'
import { emptyEstimate, parseEstimate } from '@/lib/houses/estimate'

// houses.estimate는 도장 제외(exclude)와 옵션 항목(items)만 읽고 쓴다.
// 단가·횟수·도포율·문짝 방식은 Calculate 브랜치로 옮겼다(5단계 작업 2).

describe('Estimate', () => {
  it('DB의 {}와 null은 기본값으로 채운다', () => {
    const expected = { exclude: [], items: [] }
    expect(parseEstimate({})).toEqual({ ok: true, data: expected })
    expect(parseEstimate(null)).toEqual({ ok: true, data: expected })
    expect(emptyEstimate()).toEqual(expected)
  })

  it('기본값은 매번 새 객체다(서로 공유하지 않는다)', () => {
    const a = parseEstimate({})
    const b = parseEstimate({})
    if (!a.ok || !b.ok) throw new Error('parse 실패')
    a.data.exclude.push('*|*|walls')
    expect(b.data.exclude).toEqual([])
  })

  it('제외 키와 옵션 항목을 받는다', () => {
    const items = [{ id: 'balc', name: { ko: '발코니 하부', en: 'Balcony soffit' }, cat: 'eaves', level: 1, area: 12.5, on: true }]
    const parsed = parseEstimate({ exclude: ['1|bed1|walls', '*|*|eaves'], items })
    expect(parsed).toEqual({ ok: true, data: { exclude: ['1|bed1|walls', '*|*|eaves'], items } })
  })

  it('한쪽 언어 이름만 있는 옵션 항목과 ref를 받는다', () => {
    const parsed = parseEstimate({
      items: [{ id: 'opt-d4', name: { ko: '현관문 D4', en: '' }, cat: 'doors', level: 1, area: 6.53, on: false, ref: 'CC-41' }],
    })
    expect(parsed.ok).toBe(true)
  })

  // 도장 범위(scope). 계획 2026-12-04-paint-scope-selection.md 작업 1.
  it('scope가 없는 저장값은 scope 칸 없이 읽는다(기본값을 채우지 않는다)', () => {
    const parsed = parseEstimate({ exclude: ['1|bed1|walls'] })
    if (!parsed.ok) throw new Error('parse 실패')
    expect(parsed.data).toEqual({ exclude: ['1|bed1|walls'], items: [] })
    expect('scope' in parsed.data).toBe(false)
  })

  it('scope를 받는다(빈 목록도 허용, 중복은 없애고 정리한다)', () => {
    expect(parseEstimate({ scope: [] })).toEqual({ ok: true, data: { exclude: [], items: [], scope: [] } })
    expect(parseEstimate({ scope: ['eaves', 'ceil', 'eaves'] })).toEqual({
      ok: true,
      data: { exclude: [], items: [], scope: ['ceil', 'eaves'] },
    })
  })

  it('제외 키와 옵션 항목이 새 분류(페이샤·거터 등)를 받는다', () => {
    const items = [{ id: 'f1', name: { ko: '페이샤', en: 'Fascia' }, cat: 'fascia', level: 0, area: 4, on: true }]
    const parsed = parseEstimate({ exclude: ['0|fascia|gutter', '*|*|downpipe'], items })
    expect(parsed).toEqual({ ok: true, data: { exclude: ['0|fascia|gutter', '*|*|downpipe'], items } })
  })

  // 예전에 저장된 집에는 단가 칸이 남아 있다. 읽을 때 오류 없이 버린다(값이 이상해도 보지 않는다).
  it.each([
    ['단가·횟수·도포율·문짝 방식', { rates: { walls: 22.5, ceil: null }, doorMode: 'count', coats: { walls: 3 }, spread: 12 }],
    ['모양이 틀린 예전 칸', { rates: { walls: -1, roof: '20' }, doorMode: 'weight', coats: { tile: 0 }, spread: -14 }],
  ])('예전 견적 칸(%s)은 버리고 읽는다', (_name, legacy) => {
    const parsed = parseEstimate({ ...legacy, exclude: ['1|bed1|walls'] })
    expect(parsed).toEqual({ ok: true, data: { exclude: ['1|bed1|walls'], items: [] } })
  })

  it.each([
    ['제외 키 모양', { exclude: ['bed1|walls'] }],
    ['제외 키의 모르는 분류', { exclude: ['1|bed1|tile'] }],
    ['제외 키의 분류 앞부분만 맞음', { exclude: ['1|bed1|wallsX'] }],
    ['옵션 항목의 모르는 분류', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'tile', level: 0, area: 1, on: true }] }],
    ['범위의 모르는 분류', { scope: ['paint'] }],
    ['목록이 아닌 범위', { scope: 'walls' }],
    ['옵션 항목의 음수 면적', { items: [{ id: 'x', name: { ko: 'x', en: 'x' }, cat: 'walls', level: 0, area: -1, on: true }] }],
    ['객체가 아님', 'exclude'],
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
