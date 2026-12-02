import { describe, expect, it } from 'vitest'
import { parseView, urlWithView, VIEW_KEYS } from '@/lib/houses/view'

// 보기 상태(주소의 쿼리). 뷰어의 getView()가 주는 키와 같다.

describe('parseView', () => {
  it('아는 키의 맞는 값만 읽는다', () => {
    expect(parseView({ lang: 'en', mode: 'plan', floor: '1', side: 'N', paint: '1', tab: 'quote', cam: '1.000,2.000,-3.5', x: 'y' })).toEqual({
      lang: 'en',
      mode: 'plan',
      floor: '1',
      side: 'N',
      paint: '1',
      tab: 'quote',
      cam: '1.000,2.000,-3.5',
    })
    expect(parseView({ lang: 'fr', mode: 'top', floor: 'a', side: 'Q', paint: 'yes', tab: 'x', cam: 'alert(1)' })).toEqual({})
  })

  // 방 이름표(5단계 작업 5): 기본은 켬이라 끈 것만 주소에 싣는다.
  it('labels는 0(방 이름표 끔)만 받는다', () => {
    expect(VIEW_KEYS).toContain('labels')
    expect(parseView({ labels: '0' })).toEqual({ labels: '0' })
    for (const value of ['1', 'off', 'false', '']) expect(parseView({ labels: value })).toEqual({})
    expect(parseView({ labels: ['0', '1'] })).toEqual({ labels: '0' })
  })
})

describe('urlWithView', () => {
  it('보기 상태 키만 바꾸고 다른 쿼리와 해시는 그대로 둔다(labels 포함)', () => {
    const location = { pathname: '/houses/abc', search: '?keep=1&labels=0&mode=plan', hash: '#top' }
    expect(urlWithView(location, { mode: 'split', labels: '0' })).toBe('/houses/abc?keep=1&mode=split&labels=0#top')
    expect(urlWithView(location, { mode: 'split' })).toBe('/houses/abc?keep=1&mode=split#top')
  })
})
