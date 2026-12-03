import { describe, expect, it } from 'vitest'
import { scopeBrief } from '@/lib/analysis/scope-brief'
import { PAINT_CATS } from '@/lib/houses/paint-scope'

// AI에게 주는 도장 범위 안내(도장 범위 선택 계획 작업 6).

/** "고르지 않음" 줄을 기준으로 앞(고른 것)과 뒤(고르지 않은 것과 그 뒤)를 나눈다. */
function split(text: string) {
  const at = text.indexOf('고르지 않음')
  expect(at).toBeGreaterThan(0)
  return { chosen: text.slice(0, at), rest: text.slice(at) }
}

describe('scopeBrief', () => {
  it('고른 항목의 이름(한국어·영어)과 다운파이프에 필요한 자료가 들어 있고, 고르지 않은 항목은 "고르지 않음" 아래에 나온다', () => {
    const text = scopeBrief(['walls', 'downpipe'])
    const { chosen, rest } = split(text)
    expect(chosen).toContain('실내 벽 / Interior walls (`walls`)')
    expect(chosen).toContain('다운파이프 / Downpipes (`downpipe`)')
    expect(chosen).not.toContain('`ceil`')
    expect(text).toContain('다운파이프: 지붕 평면·입면에서 위치를 찾아 `extras`의 `downpipe`로 적는다')
    // 고르지 않은 16개는 모두 "고르지 않음" 아래에 있다
    for (const cat of PAINT_CATS.filter((c) => c !== 'walls' && c !== 'downpipe')) expect(rest).toContain(`(\`${cat}\`)`)
    expect(rest).not.toContain('(`walls`)')
  })

  it('범위와 상관없이 도면에 있는 것은 모두 모델로 만들고, 정할 수 없으면 review.json에 check로 적으라고 말한다', () => {
    const text = scopeBrief(['ceil'])
    expect(text).toContain('범위와 상관없이 도면에 있는 것은 모두 모델로 만든다')
    expect(text).toContain('`review.json`에 `check`로 적는다')
  })

  it('고른 항목에 필요한 자료만 적는다: 외벽 재료, 현관문, 외벽의 여닫이문, 지붕 조각', () => {
    const exterior = scopeBrief(['brick', 'entryExt', 'doorsExt', 'fascia'])
    expect(exterior).toContain('`extFinish`')
    expect(exterior).toContain('`extFinishBy`')
    expect(exterior).toContain('`extPaint`')
    expect(exterior).toContain('`kind: "entryDoor"`')
    expect(exterior).toContain('`kind: "door"`')
    expect(exterior).toContain('`roofs`')
    expect(exterior).not.toContain('다운파이프:')

    const interior = scopeBrief(['ceil', 'walls'])
    expect(interior).not.toContain('`extFinish`')
    expect(interior).not.toContain('`extPaint`')
    expect(interior).not.toContain('`roofs`')
    expect(interior).not.toContain('entryDoor')
  })

  it('전부 고르면 "고르지 않음"에는 없음이라고 적고, 같은 자료를 두 번 적지 않는다', () => {
    const text = scopeBrief(PAINT_CATS)
    const { rest } = split(text)
    expect(rest.split('\n')[1]).toBe('- 없음')
    expect(text.match(/`extFinishBy`/g)).toHaveLength(1)
    expect(text.match(/다운파이프:/g)).toHaveLength(1)
  })

  it('외벽 재료를 고르면 도면의 도장 표기(extPaint)를 적고, 범위와 어긋나거나 표기가 없으면 check로 적으라고 말한다', () => {
    const text = scopeBrief(['render'])
    expect(text).toContain('도장 표기를 `extPaint`로 적는다')
    expect(text).toContain('고른 외벽 재료인데 표기가 `false`이거나 없으면 `check`')
    expect(text).toContain('고르지 않은 외벽 재료인데 `true`이면 `check`')
  })

  it('순서는 입력 순서가 아니라 정해진 순서(PAINT_CATS)다', () => {
    expect(scopeBrief(['downpipe', 'walls'])).toBe(scopeBrief(['walls', 'downpipe']))
  })
})
