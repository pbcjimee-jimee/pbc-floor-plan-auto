import { describe, expect, it } from 'vitest'
import { isMissingTable, isRecorded, MAX_VERSIONS, parseVersions, resolvedIds, toHouseVersion } from '@/lib/houses/versions'

const row = {
  id: 'v1',
  kind: 'save',
  restored_from: null,
  status: 'draft',
  title: '시험 집',
  author: 'staff@example.test',
  created_at: '2026-12-08T01:00:00.000Z',
  scope: ['walls', 'ceil'],
}

describe('toHouseVersion', () => {
  it('DB 행을 화면용 저장본으로 바꾸고 범위 항목 수를 센다', () => {
    expect(toHouseVersion(row)).toEqual({
      id: 'v1',
      kind: 'save',
      restoredFrom: null,
      status: 'draft',
      title: '시험 집',
      author: 'staff@example.test',
      createdAt: '2026-12-08T01:00:00.000Z',
      scopeCount: 2,
    })
  })

  it('되돌림 줄은 restored_from을 옮긴다', () => {
    expect(toHouseVersion({ ...row, kind: 'restore', restored_from: 'v0' })).toMatchObject({ kind: 'restore', restoredFrom: 'v0' })
  })

  it('범위 칸이 없으면 scopeCount는 null, 빈 범위는 0', () => {
    expect(toHouseVersion({ ...row, scope: null })?.scopeCount).toBeNull()
    expect(toHouseVersion({ ...row, scope: undefined })?.scopeCount).toBeNull()
    expect(toHouseVersion({ ...row, scope: [] })?.scopeCount).toBe(0)
  })

  it('범위는 아는 분류만, 겹친 것은 한 번만 센다', () => {
    expect(toHouseVersion({ ...row, scope: ['walls', 'walls', 'paint', 3] })?.scopeCount).toBe(1)
  })

  it('모르는 kind는 save로 본다', () => {
    expect(toHouseVersion({ ...row, kind: 'merge' })?.kind).toBe('save')
    expect(toHouseVersion({ ...row, kind: null })?.kind).toBe('save')
  })

  it('author가 없으면 null', () => {
    expect(toHouseVersion({ ...row, author: null })?.author).toBeNull()
  })

  it.each([
    ['id 없음', { ...row, id: undefined }],
    ['모르는 상태', { ...row, status: 'sent' }],
    ['제목 없음', { ...row, title: 3 }],
    ['시각 없음', { ...row, created_at: null }],
    ['객체가 아님', 'v1'],
    ['null', null],
  ])('잘못된 행(%s)은 버린다', (_name, value) => {
    expect(toHouseVersion(value)).toBeNull()
  })
})

describe('parseVersions', () => {
  it('잘못된 행은 빼고 순서는 그대로, 최대 MAX_VERSIONS개', () => {
    const rows = [row, { ...row, id: 'bad', status: 'x' }, { ...row, id: 'v2' }]
    expect(parseVersions(rows).map((v) => v.id)).toEqual(['v1', 'v2'])
    const many = Array.from({ length: MAX_VERSIONS + 5 }, (_, i) => ({ ...row, id: `v${i}` }))
    expect(parseVersions(many)).toHaveLength(MAX_VERSIONS)
    expect(MAX_VERSIONS).toBe(30)
  })

  it('배열이 아니면 빈 목록', () => {
    expect(parseVersions(null)).toEqual([])
    expect(parseVersions({ items: [row] })).toEqual([])
  })
})

describe('resolvedIds', () => {
  it('저장된 review에서 확인한 항목 id만(항목에 있는 것만) 뽑는다', () => {
    const review = {
      items: [
        { id: 'R1', severity: 'check', where: {}, message: { ko: '1' } },
        { id: 'R2', severity: 'site', where: {}, message: { ko: '2' } },
      ],
      resolved: { R1: true, R2: false, R9: true },
    }
    expect(resolvedIds(review)).toEqual(['R1'])
    expect(resolvedIds(null)).toEqual([])
  })
})

describe('isMissingTable', () => {
  it('PostgREST의 "표를 찾을 수 없음"과 Postgres의 42P01만 참', () => {
    expect(isMissingTable({ code: 'PGRST205', message: 'Could not find the table' })).toBe(true)
    expect(isMissingTable({ code: '42P01' })).toBe(true)
    expect(isMissingTable({ code: '42501' })).toBe(false)
    expect(isMissingTable(null)).toBe(false)
    expect(isMissingTable(new Error('down'))).toBe(false)
  })
})

describe('isRecorded', () => {
  const house = '2026-12-08T02:00:00.123456+00:00'

  it('가장 새 저장본이 집보다 새롭거나 같으면 참(마이크로초까지 본다)', () => {
    expect(isRecorded('2026-12-08T02:00:00.123457+00:00', house)).toBe(true)
    expect(isRecorded(house, house)).toBe(true)
    expect(isRecorded('2026-12-08T02:00:01+00:00', house)).toBe(true)
  })

  it('집이 더 새로우면(같은 밀리초 안이라도) 거짓', () => {
    expect(isRecorded('2026-12-08T02:00:00.123455+00:00', house)).toBe(false)
    expect(isRecorded('2026-12-08T02:00:00+00:00', house)).toBe(false)
  })

  it('저장본이 없거나 시각을 읽을 수 없으면 거짓', () => {
    expect(isRecorded(null, house)).toBe(false)
    expect(isRecorded('어제', house)).toBe(false)
    expect(isRecorded(house, 'x')).toBe(false)
  })

  it('시간대 표기가 달라도 같은 순간으로 비교한다', () => {
    expect(isRecorded('2026-12-08T13:00:00.5+11:00', '2026-12-08T02:00:00.4Z')).toBe(true)
    expect(isRecorded('2026-12-08T13:00:00.3+11:00', '2026-12-08T02:00:00.4Z')).toBe(false)
  })
})
