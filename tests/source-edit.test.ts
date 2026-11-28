import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ceilingRooms, setCeilingHeight } from '@/lib/houses/source-edit'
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
