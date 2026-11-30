import { describe, expect, it } from 'vitest'
import { MAX_REVIEW_ITEMS, emptyReview, parseReview } from '@/lib/houses/review'

// 확인할 항목 형식(lib/houses/review.ts). 에이전트의 review.json과 DB 값을 모두 읽고, 모르는 값은 버린다.

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  severity: 'check',
  where: { level: 1, room: 'bed1' },
  message: { ko: `${id} 문구`, en: `${id} text` },
  sheet: 'CC-11',
  ...extra,
})

describe('parseReview', () => {
  it('배열(에이전트 형식)과 {items} 형식을 똑같이 읽는다', () => {
    const items = [item('R1'), item('R2', { severity: 'site', where: {} })]
    const fromArray = parseReview(items)
    const fromObject = parseReview({ items })
    expect(fromArray).toEqual(fromObject)
    expect(fromArray.items.map((i) => i.id)).toEqual(['R1', 'R2'])
    expect(fromArray.items[0]).toEqual({
      id: 'R1',
      severity: 'check',
      where: { level: 1, room: 'bed1' },
      message: { ko: 'R1 문구', en: 'R1 text' },
      sheet: 'CC-11',
    })
    expect(fromArray.resolved).toEqual({})
  })

  it.each([null, undefined, 'x', 3, {}, { items: 'x' }])('형식이 아닌 값(%s)은 빈 목록', (value) => {
    expect(parseReview(value)).toEqual(emptyReview())
  })

  it('형식이 틀린 항목은 버리고 나머지는 살린다', () => {
    const review = parseReview([
      item('R1'),
      item('R2', { severity: 'urgent' }),
      item('', {}),
      { id: 'R4', severity: 'check', where: {} },
      item('R5', { message: { ko: 'x'.repeat(2001) } }),
      'R6',
      item('R7'),
    ])
    expect(review.items.map((i) => i.id)).toEqual(['R1', 'R7'])
  })

  it('같은 id가 다시 나오면 처음 것만 남긴다', () => {
    const review = parseReview([item('R1'), item('R1', { message: { ko: '두 번째' } })])
    expect(review.items).toHaveLength(1)
    expect(review.items[0].message.ko).toBe('R1 문구')
  })

  it('where가 틀리면 항목은 살리고 위치만 비운다', () => {
    const review = parseReview([
      item('R1', { where: { level: -1 } }),
      item('R2', { where: { level: 1.5 } }),
      item('R3', { where: 'bed1' }),
      item('R4', { where: { room: '' } }),
      item('R5', { where: undefined }),
    ])
    expect(review.items.map((i) => [i.id, i.where])).toEqual([
      ['R1', {}],
      ['R2', {}],
      ['R3', {}],
      ['R4', {}],
      ['R5', {}],
    ])
  })

  it('where의 모르는 키는 버린다', () => {
    const review = parseReview([item('R1', { where: { level: 0, opening: 'W1', face: 'roofL', extra: '<b>x</b>' } })])
    expect(review.items[0].where).toEqual({ level: 0, opening: 'W1', face: 'roofL' })
  })

  it('HTML이 든 문구는 글자 그대로 둔다(그리기는 화면이 글자로 한다)', () => {
    const html = '<img src=x onerror=alert(1)>'
    const review = parseReview([item('R1', { message: { ko: html } })])
    expect(review.items[0].message).toEqual({ ko: html })
  })

  it('resolved는 있는 항목 id의 true만 남긴다', () => {
    const review = parseReview({
      items: [item('R1'), item('R2'), item('R3')],
      resolved: { R1: true, R2: false, R3: 'yes', R9: true },
    })
    expect(review.resolved).toEqual({ R1: true })
  })

  it('resolved가 객체가 아니면 비운다', () => {
    expect(parseReview({ items: [item('R1')], resolved: ['R1'] }).resolved).toEqual({})
  })

  it(`항목은 ${MAX_REVIEW_ITEMS}개까지만 읽는다`, () => {
    const many = Array.from({ length: MAX_REVIEW_ITEMS + 5 }, (_, i) => item(`R${i}`))
    const review = parseReview({ items: many, resolved: { [`R${MAX_REVIEW_ITEMS + 1}`]: true, R0: true } })
    expect(review.items).toHaveLength(MAX_REVIEW_ITEMS)
    // 버린 항목의 확인 표시는 남지 않는다.
    expect(review.resolved).toEqual({ R0: true })
  })
})
