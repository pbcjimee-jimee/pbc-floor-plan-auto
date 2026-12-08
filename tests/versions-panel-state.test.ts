import { describe, expect, it } from 'vitest'
import {
  chipText,
  describeRow,
  focusAfterRestore,
  joinNotice,
  latestIsCurrent,
  panelView,
  restoredMessage,
  versionRows,
  type VersionsText,
} from '@/components/versions-panel-state'
import { fail, ok } from '@/lib/actions/types'
import type { HouseVersion } from '@/lib/houses/versions'
import { getMessages } from '@/lib/i18n'

// 저장 기록 패널(components/versions-panel.tsx)의 순수한 판단.

const ko = getMessages('ko')
const en = getMessages('en')
const text = (lang: 'ko' | 'en'): VersionsText => {
  const m = lang === 'ko' ? ko : en
  return { ...m.versions, statusDraft: m.houses.status.draft, statusConfirmed: m.houses.status.confirmed }
}

const version = (over: Partial<HouseVersion>): HouseVersion => ({
  id: 'v1',
  kind: 'save',
  restoredFrom: null,
  status: 'draft',
  title: '시험 집',
  author: 'staff@example.test',
  createdAt: '2026-12-08T01:00:00.000Z',
  scopeCount: null,
  ...over,
})

const format = (iso: string) => `T(${iso})`

describe('latestIsCurrent: 맨 위 저장본이 지금 집의 상태인가', () => {
  const latest = [version({ createdAt: '2026-12-08T01:00:00.123456+00:00' })]

  it('저장본이 집과 같은 시각이면 지금이다(마이크로초까지)', () => {
    expect(latestIsCurrent(latest, '2026-12-08T01:00:00.123456+00:00')).toBe(true)
  })

  it('저장본이 집보다 새로우면 지금이다', () => {
    expect(latestIsCurrent(latest, '2026-12-08T01:00:00.123455+00:00')).toBe(true)
  })

  it('집이 더 새로우면(마지막 저장이 기록에 남지 않음) 지금이 아니다', () => {
    expect(latestIsCurrent(latest, '2026-12-08T01:00:00.123457+00:00')).toBe(false)
  })

  it('집의 시각을 모르거나 저장본이 없으면 지금이 아니다', () => {
    expect(latestIsCurrent(latest, null)).toBe(false)
    expect(latestIsCurrent([], '2026-12-08T01:00:00+00:00')).toBe(false)
  })
})

describe('versionRows', () => {
  const versions = [
    version({ id: 'v3', kind: 'restore', restoredFrom: 'v1', status: 'confirmed', scopeCount: 4, createdAt: '2026-12-08T03:00:00.000Z' }),
    version({ id: 'v2', kind: 'save', author: null, createdAt: '2026-12-08T02:00:00.000Z' }),
    version({ id: 'v1', kind: 'initial', scopeCount: 0 }),
  ]

  it('맨 위 줄이 기록된 지금 상태면 그 줄만 "지금"이고, 나머지 줄에만 되돌리기 버튼이 있다', () => {
    const rows = versionRows(versions, text('ko'), format, true)
    expect(rows.map((r) => [r.id, r.current, r.restorable])).toEqual([
      ['v3', true, false],
      ['v2', false, true],
      ['v1', false, true],
    ])
  })

  it('맨 위 줄이 지금 상태가 아니면 어느 줄에도 "지금"이 없고 모든 줄을 되돌릴 수 있다', () => {
    const rows = versionRows(versions, text('ko'), format, false)
    expect(rows.map((r) => [r.id, r.current, r.restorable])).toEqual([
      ['v3', false, true],
      ['v2', false, true],
      ['v1', false, true],
    ])
  })

  it('시각 · 저장한 사람 · 상태 · 종류 · 범위 항목 수(있을 때만)를 글로 만든다', () => {
    const [restore, save, initial] = versionRows(versions, text('ko'), format, true)
    expect(restore).toMatchObject({
      when: 'T(2026-12-08T03:00:00.000Z)',
      author: 'staff@example.test',
      statusLabel: '확인 완료',
      kindLabel: '되돌림',
      scopeLabel: '도장 범위 4개 항목',
    })
    expect(save).toMatchObject({ author: '알 수 없음', statusLabel: '초안', kindLabel: '저장', scopeLabel: null, restoredFromLabel: null })
    expect(initial).toMatchObject({ kindLabel: '처음 상태', scopeLabel: '도장 범위 0개 항목' })
  })

  it('"처음 상태" 줄에는 저장한 사람을 보이지 않는다', () => {
    const rows = versionRows(versions, text('ko'), format, true)
    expect(rows[2]?.author).toBeNull()
  })

  it('되돌림 줄은 가리키는 저장본이 목록에 있으면 그 시각을 함께 보인다', () => {
    const [restore] = versionRows(versions, text('ko'), format, true)
    expect(restore?.restoredFromLabel).toBe('T(2026-12-08T01:00:00.000Z) 저장본으로')
    const [missing] = versionRows([version({ id: 'r', kind: 'restore', restoredFrom: 'gone' })], text('ko'), format, true)
    expect(missing?.restoredFromLabel).toBeNull()
    const [cleared] = versionRows([version({ id: 'r', kind: 'restore', restoredFrom: null })], text('ko'), format, true)
    expect(cleared?.restoredFromLabel).toBeNull()
  })

  it('영어 문구(되돌림 줄은 "Restored"로 버튼 "Restore this version"과 구분한다)', () => {
    const [restore, save, initial] = versionRows(versions, text('en'), format, true)
    expect([restore?.kindLabel, save?.kindLabel, initial?.kindLabel]).toEqual(['Restored', 'Save', 'Starting point'])
    expect(restore?.restoredFromLabel).toBe('to the version saved T(2026-12-08T01:00:00.000Z)')
    expect(restore?.statusLabel).toBe('Confirmed')
    expect(restore?.scopeLabel).toBe('Paint scope: 4 items')
  })

  it('저장본이 하나뿐이고 지금 상태면 그 줄은 "지금"이고 되돌릴 줄이 없다', () => {
    const rows = versionRows([version({})], text('ko'), format, true)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ current: true, restorable: false })
  })
})

describe('describeRow: 확인 창의 "되돌릴 저장본" 줄', () => {
  const versions = [
    version({ id: 'v3', kind: 'restore', restoredFrom: 'v1', status: 'confirmed', scopeCount: 4, createdAt: '2026-12-08T03:00:00.000Z' }),
    version({ id: 'v1', kind: 'initial', createdAt: '2026-12-08T01:00:00.000Z' }),
  ]
  const [restore, initial] = versionRows(versions, text('ko'), format, false)

  it('시각 · 사람 · 상태 · 종류(되돌림이면 원본 시각) · 범위 항목 수', () => {
    expect(describeRow(restore!)).toEqual([
      'T(2026-12-08T03:00:00.000Z)',
      'staff@example.test',
      '확인 완료',
      '되돌림 · T(2026-12-08T01:00:00.000Z) 저장본으로',
      '도장 범위 4개 항목',
    ])
  })

  it('"처음 상태"는 사람을 빼고, 범위 칸이 없으면 범위도 뺀다', () => {
    expect(describeRow(initial!)).toEqual(['T(2026-12-08T01:00:00.000Z)', '초안', '처음 상태'])
  })
})

describe('panelView · chipText', () => {
  const t = text('ko')

  it('아직 받지 못했으면 읽는 중, 칩은 없다', () => {
    const view = panelView(null)
    expect(view).toEqual({ kind: 'loading' })
    expect(chipText(view, t)).toBeNull()
  })

  it('읽기 실패는 서버가 준 이유를 그대로 보인다', () => {
    const view = panelView(fail('internal', '잠시 뒤 다시 시도해 주세요.'))
    expect(view).toEqual({ kind: 'failed', message: '잠시 뒤 다시 시도해 주세요.' })
    expect(chipText(view, t)).toBeNull()
  })

  it('표가 없으면(available: false) 쓸 수 없음', () => {
    const view = panelView(ok({ available: false, versions: [], houseUpdatedAt: '2026-12-08T01:00:00+00:00' }))
    expect(view).toEqual({ kind: 'unavailable' })
    expect(chipText(view, t)).toBeNull()
  })

  it('기록이 없으면 빈 상태와 "기록 없음" 칩', () => {
    const view = panelView(ok({ available: true, versions: [], houseUpdatedAt: '2026-12-08T01:00:00+00:00' }))
    expect(view).toEqual({ kind: 'empty' })
    expect(chipText(view, t)).toBe('기록 없음')
    expect(chipText(view, text('en'))).toBe('No history')
  })

  it('기록이 있으면 목록과 "n개" 칩, 맨 위가 지금 상태인지 함께 준다', () => {
    const versions = [version({ id: 'a', createdAt: '2026-12-08T01:00:00.000Z' }), version({ id: 'b' })]
    const view = panelView(ok({ available: true, versions, houseUpdatedAt: '2026-12-08T01:00:00.000Z' }))
    expect(view).toEqual({ kind: 'list', versions, recorded: true })
    expect(panelView(ok({ available: true, versions, houseUpdatedAt: '2026-12-08T02:00:00.000Z' }))).toEqual({
      kind: 'list',
      versions,
      recorded: false,
    })
    expect(panelView(ok({ available: true, versions, houseUpdatedAt: null }))).toMatchObject({ recorded: false })
    expect(chipText(view, t)).toBe('2개')
    expect(chipText(view, text('en'))).toBe('2')
  })
})

describe('알림 글', () => {
  it('joinNotice는 빈 조각을 빼고 띄어 잇는다', () => {
    expect(joinNotice('저장했습니다.', null, false, undefined, '')).toBe('저장했습니다.')
    expect(joinNotice(ko.house.saved, ko.house.historyNotSaved)).toBe('저장했습니다. 저장했지만 저장 기록에는 남기지 못했습니다.')
  })

  it('되돌린 뒤 알림에 저장본 시각이 들어가고, 기록에 남기지 못했으면 덧붙인다', () => {
    expect(restoredMessage(ko.versions, '12월 8일 오후 3:04', true)).toBe('12월 8일 오후 3:04 저장본으로 되돌렸습니다.')
    expect(restoredMessage(ko.versions, '12월 8일 오후 3:04', false)).toBe(
      '12월 8일 오후 3:04 저장본으로 되돌렸습니다. 다만 이번 되돌림은 저장 기록에 남기지 못했습니다.',
    )
    expect(restoredMessage(en.versions, '8 Dec 2026, 3:04 pm', true)).toBe('Restored the version saved 8 Dec 2026, 3:04 pm.')
  })
})

describe('focusAfterRestore', () => {
  const rows = versionRows([version({ id: 'new', kind: 'restore' }), version({ id: 'b' }), version({ id: 'a' })], text('ko'), format, true)

  it('누른 저장본 줄이 아직 있으면 그 버튼으로', () => {
    expect(focusAfterRestore('a', rows)).toBe('opener')
  })

  it('그 줄이 없어졌거나 "지금" 줄이 되었으면 패널 제목으로', () => {
    expect(focusAfterRestore('gone', rows)).toBe('title')
    expect(focusAfterRestore('new', rows)).toBe('title')
    expect(focusAfterRestore('a', [])).toBe('title')
  })
})

describe('문구', () => {
  it('ko·en에 같은 칸이 있다', () => {
    expect(Object.keys(en.versions).sort()).toEqual(Object.keys(ko.versions).sort())
    expect(Object.keys(en.versions.kinds).sort()).toEqual(['initial', 'restore', 'save'])
  })

  it('집 삭제 확인 창의 함께 지워지는 것에 저장 기록이 있다', () => {
    expect(ko.remove.houseItems).toContain('저장 기록')
    expect(en.remove.houseItems).toContain('Save history')
  })

  it('통신이 끊겨 결과를 모를 때는 단정하지 않는다', () => {
    expect(ko.versions.unconfirmed).toBe('결과를 확인하지 못했습니다. 화면을 새로 고쳐 확인해 주세요.')
    expect(en.versions.unconfirmed).toBe('The result could not be confirmed. Reload the page to check.')
    expect(ko.versions.notRecorded).toBe('마지막 저장은 기록에 남지 않았습니다. 되돌리면 지금 상태를 먼저 기록에 남깁니다.')
    expect(en.versions.notRecorded).toBe('The last save was not recorded. Restoring records the current state first.')
  })

  it('저장 기록을 남기지 못했을 때의 저장 알림', () => {
    expect(ko.house.historyNotSaved).toBe('저장했지만 저장 기록에는 남기지 못했습니다.')
    expect(en.house.historyNotSaved).toBe('Saved, but the save history could not be updated.')
  })
})
