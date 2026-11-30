import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ceilingRooms,
  editableLevels,
  editableOpenings,
  editableRooms,
  setCeilingHeight,
  setLevelExtFinish,
  setOpening,
  setRoomFloorRl,
  setRoomName,
  setRoomWet,
} from '@/lib/houses/source-edit'
import type { Json } from '@/lib/supabase/database.types'

// 집 원본 고치기(lib/houses/source-edit.ts). Bellara 평가용 원본으로 확인한다.
const bellara = JSON.parse(readFileSync(resolve(__dirname, '../eval/reference/bellara-house.json'), 'utf8')) as Json
type Room = { id: string; rl: number; ceiling: Record<string, unknown> } & Record<string, unknown>
const roomsOf = (source: Json) => (source as { rooms: Room[] }).rooms
const roomOf = (source: Json, id: string) => roomsOf(source).find((r) => r.id === id) as Room

describe('setCeilingHeight', () => {
  it('평천장 방의 ceiling.rl만 바닥 rl + 천장고로 바꾼다', () => {
    const before = roomOf(bellara, 'living')
    expect(before.rl).toBe(10)
    expect(before.ceiling).toEqual({ rl: 13.05 })

    const next = setCeilingHeight(bellara, 'living', 3.15)
    const after = roomOf(next, 'living')
    expect(after.ceiling).toEqual({ rl: 13.15 })
    // 방의 다른 키는 그대로
    expect({ ...after, ceiling: null }).toEqual({ ...before, ceiling: null })
    expect(Object.keys(after)).toEqual(Object.keys(before))
  })

  it('원본은 바꾸지 않고, 다른 방과 다른 키는 그대로 둔다', () => {
    const snapshot = JSON.stringify(bellara)
    const next = setCeilingHeight(bellara, 'bed1', 2.7)
    expect(JSON.stringify(bellara)).toBe(snapshot)
    expect(next).not.toBe(bellara)
    const { rooms: nextRooms, ...nextRest } = next as { rooms: Room[] } & Record<string, unknown>
    const { rooms: oldRooms, ...oldRest } = bellara as { rooms: Room[] } & Record<string, unknown>
    expect(nextRest).toEqual(oldRest)
    expect(nextRooms.filter((r) => r.id !== 'bed1')).toEqual(oldRooms.filter((r) => r.id !== 'bed1'))
    expect(roomOf(next, 'bed1').ceiling).toEqual({ rl: 11.7 })
  })

  it('소수 잡음 없이 반올림한다', () => {
    expect(roomOf(setCeilingHeight(bellara, 'bed1', 2.95 + 0.1), 'bed1').ceiling.rl).toBe(12.05)
  })

  it('지붕을 따르는 방은 거부한다', () => {
    expect(roomOf(bellara, 'master').ceiling).toHaveProperty('followRoof')
    expect(() => setCeilingHeight(bellara, 'master', 2.7)).toThrow('지붕을 따르는')
  })

  it('없는 방, 숫자가 아닌 천장고, rooms가 없는 원본은 거부한다', () => {
    expect(() => setCeilingHeight(bellara, 'nope', 2.7)).toThrow('방을 찾을 수 없습니다')
    expect(() => setCeilingHeight(bellara, 'living', Number.NaN)).toThrow()
    expect(() => setCeilingHeight({ meta: {} }, 'living', 2.7)).toThrow()
    expect(() => setCeilingHeight(null, 'living', 2.7)).toThrow()
  })
})

describe('ceilingRooms', () => {
  it('평천장 방은 천장고를, 지붕을 따르는 방은 null을 준다', () => {
    const rooms = ceilingRooms(bellara)
    const living = rooms.find((r) => r.id === 'living')
    expect(living).toMatchObject({ level: 1, floorRl: 10, ceilingRl: 13.05, height: 3.05, name: { ko: '거실 · 다이닝 · 주방' } })
    expect(rooms.find((r) => r.id === 'master')).toMatchObject({ level: 2, ceilingRl: null, height: null })
    expect(rooms).toHaveLength(roomsOf(bellara).length)
  })
})

// ── 방·개구부·외벽 마감(4단계 작업 E) ─────────────────────────────────────

const readHouse = (path: string) => JSON.parse(readFileSync(resolve(__dirname, '..', path), 'utf8')) as Json
const bellaraHouse = readHouse('houses/bellara/house.json')
const samplePlan = readHouse('houses/sample-plan-only/house.json')
type Opening = { id: string } & Record<string, unknown>
type Level = Record<string, unknown>
const openingsOf = (source: Json) => (source as { openings: Opening[] }).openings
const levelsOf = (source: Json) => (source as { levels: Level[] }).levels

/** 바꾼 목록(key)의 대상(id) 하나만 달라졌는지: 다른 최상위 키와 다른 항목은 그대로, 원본은 그대로. */
function expectOnly(before: Json, after: Json, key: 'rooms' | 'openings' | 'levels', match: (item: Record<string, unknown>, i: number) => boolean) {
  const snapshot = JSON.stringify(before)
  expect(after).not.toBe(before)
  const { [key]: nextList, ...nextRest } = after as Record<string, unknown>
  const { [key]: oldList, ...oldRest } = before as Record<string, unknown>
  expect(nextRest).toEqual(oldRest)
  const n = nextList as Record<string, unknown>[]
  const o = oldList as Record<string, unknown>[]
  expect(n).toHaveLength(o.length)
  o.forEach((item, i) => {
    if (!match(item, i)) expect(n[i]).toBe(item)
  })
  expect(JSON.stringify(before)).toBe(snapshot)
}

describe('setRoomName', () => {
  it('그 방의 name만 바꾸고 앞뒤 공백을 지운다', () => {
    const next = setRoomName(bellaraHouse, 'bed1', { ko: ' 침실 하나 ', en: 'Bed one' })
    const before = roomOf(bellaraHouse, 'bed1')
    const after = roomOf(next, 'bed1')
    expect(after.name).toEqual({ ko: '침실 하나', en: 'Bed one' })
    expect({ ...after, name: null }).toEqual({ ...before, name: null })
    expect(Object.keys(after)).toEqual(Object.keys(before))
    expectOnly(bellaraHouse, next, 'rooms', (r) => r.id === 'bed1')
  })

  it('빈 쪽은 키를 뺀다', () => {
    const next = setRoomName(bellaraHouse, 'bed1', { ko: '', en: 'Bedroom' })
    expect(roomOf(next, 'bed1').name).toEqual({ en: 'Bedroom' })
  })

  it('없는 방, 둘 다 빈 이름, 100자를 넘는 이름은 거부한다', () => {
    expect(() => setRoomName(bellaraHouse, 'nope', { ko: '방', en: 'Room' })).toThrow('찾을 수 없습니다')
    expect(() => setRoomName(bellaraHouse, 'bed1', { ko: '  ', en: '' })).toThrow('비어')
    expect(() => setRoomName(bellaraHouse, 'bed1', { ko: '가'.repeat(101), en: '' })).toThrow('100자')
    expect(() => setRoomName(null, 'bed1', { ko: '방', en: '' })).toThrow()
  })
})

describe('setRoomFloorRl', () => {
  it('그 방의 rl만 바꾼다(소수 잡음 없이)', () => {
    const next = setRoomFloorRl(bellaraHouse, 'bed1', 9.1 + 0.2)
    expect(roomOf(next, 'bed1').rl).toBe(9.3)
    expect(roomOf(next, 'bed1').ceiling).toEqual(roomOf(bellaraHouse, 'bed1').ceiling)
    expectOnly(bellaraHouse, next, 'rooms', (r) => r.id === 'bed1')
  })

  it('범위 밖·숫자가 아닌 RL과 없는 방은 거부한다', () => {
    expect(() => setRoomFloorRl(bellaraHouse, 'bed1', 501)).toThrow('범위')
    expect(() => setRoomFloorRl(bellaraHouse, 'bed1', -50.5)).toThrow('범위')
    expect(() => setRoomFloorRl(bellaraHouse, 'bed1', Number.NaN)).toThrow()
    expect(() => setRoomFloorRl(bellaraHouse, 'nope', 10)).toThrow('찾을 수 없습니다')
  })
})

describe('setRoomWet', () => {
  it('켜면 wet: true, 끄면 wet 키를 뺀다', () => {
    const on = setRoomWet(bellaraHouse, 'bed1', true)
    expect(roomOf(on, 'bed1').wet).toBe(true)
    expectOnly(bellaraHouse, on, 'rooms', (r) => r.id === 'bed1')
    const off = setRoomWet(bellaraHouse, 'bath1', false)
    expect(roomOf(off, 'bath1')).not.toHaveProperty('wet')
    expectOnly(bellaraHouse, off, 'rooms', (r) => r.id === 'bath1')
  })

  it('불린이 아닌 값과 없는 방은 거부한다', () => {
    expect(() => setRoomWet(bellaraHouse, 'bed1', 'yes' as unknown as boolean)).toThrow()
    expect(() => setRoomWet(bellaraHouse, 'nope', true)).toThrow('찾을 수 없습니다')
  })
})

describe('setOpening', () => {
  it('준 값만 바꾸고 그 개구부의 다른 키는 그대로 둔다', () => {
    const before = openingsOf(bellaraHouse).find((o) => o.id === 'W101') as Opening
    const next = setOpening(bellaraHouse, 'W101', { w: 1.2, kind: 'door' })
    const after = openingsOf(next).find((o) => o.id === 'W101') as Opening
    expect(after).toEqual({ ...before, w: 1.2, kind: 'door' })
    expect(Object.keys(after)).toEqual(Object.keys(before))
    expectOnly(bellaraHouse, next, 'openings', (o) => o.id === 'W101')
  })

  it('높이·창대도 바꾼다', () => {
    const next = setOpening(samplePlan, 'W1', { h: 1.5, sill: 0.6 })
    expect(openingsOf(next).find((o) => o.id === 'W1')).toMatchObject({ h: 1.5, sill: 0.6 })
  })

  it('범위 밖 값, 모르는 종류, 바꿀 값 없음, 없는 개구부는 거부한다', () => {
    expect(() => setOpening(bellaraHouse, 'W101', { w: 0 })).toThrow('범위')
    expect(() => setOpening(bellaraHouse, 'W101', { h: 8.5 })).toThrow('범위')
    expect(() => setOpening(bellaraHouse, 'W101', { sill: -0.1 })).toThrow('범위')
    expect(() => setOpening(bellaraHouse, 'W101', { kind: 'hatch' as 'door' })).toThrow('종류')
    expect(() => setOpening(bellaraHouse, 'W101', {})).toThrow('바꿀 값')
    expect(() => setOpening(bellaraHouse, 'NOPE', { w: 1 })).toThrow('찾을 수 없습니다')
    expect(() => setOpening({ meta: {} }, 'W101', { w: 1 })).toThrow()
  })
})

describe('setLevelExtFinish', () => {
  it('그 층의 extFinish만 바꾼다', () => {
    const next = setLevelExtFinish(bellaraHouse, 0, 'clad')
    expect(levelsOf(next)[0]).toEqual({ ...levelsOf(bellaraHouse)[0], extFinish: 'clad' })
    expectOnly(bellaraHouse, next, 'levels', (_l, i) => i === 0)
  })

  it('없는 층과 모르는 마감은 거부한다', () => {
    expect(() => setLevelExtFinish(bellaraHouse, 3, 'clad')).toThrow('층을 찾을 수 없습니다')
    expect(() => setLevelExtFinish(bellaraHouse, -1, 'clad')).toThrow()
    expect(() => setLevelExtFinish(bellaraHouse, 0, 'stone' as 'clad')).toThrow('외벽 마감')
  })
})

describe('editableLevels·editableRooms·editableOpenings', () => {
  it.each([
    ['houses/bellara/house.json', bellaraHouse],
    ['houses/sample-plan-only/house.json', samplePlan],
  ])('%s에서 던지지 않고 원본의 모든 항목을 준다', (_name, house) => {
    const levels = editableLevels(house)
    const rooms = editableRooms(house)
    const openings = editableOpenings(house)
    expect(levels).toHaveLength(levelsOf(house).length)
    expect(rooms).toHaveLength(roomsOf(house).length)
    expect(openings).toHaveLength(openingsOf(house).length)
    expect(levels.every((l) => l.extFinish === 'clad' || l.extFinish === 'render')).toBe(true)
    expect(openings.every((o) => o.kind !== null)).toBe(true)
  })

  it('저장된 값을 그대로 준다', () => {
    expect(editableLevels(bellaraHouse)[2]).toEqual({ level: 2, name: { ko: '2층', en: 'Upper' }, extFinish: 'clad' })
    expect(editableRooms(samplePlan).find((r) => r.id === 'bath')).toMatchObject({ wet: true })
    expect(editableOpenings(samplePlan).find((o) => o.id === 'W1')).toMatchObject({ level: 0, kind: 'window', w: 1.8 })
  })

  it('형식이 틀린 원본·항목은 건너뛴다', () => {
    expect(editableLevels(null)).toEqual([])
    expect(editableRooms({ rooms: [{ id: 'a' }, null, { id: 'b', level: 0, rl: 1 }] })).toEqual([
      { level: 0, id: 'b', name: { ko: '', en: '' }, rl: 1, wet: false },
    ])
    expect(editableOpenings({ openings: [{ id: 'W', level: 0, w: 1, h: 1, sill: 0, kind: 'hatch' }] })).toEqual([
      { level: 0, id: 'W', kind: null, w: 1, h: 1, sill: 0 },
    ])
  })
})
