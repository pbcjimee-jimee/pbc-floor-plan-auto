import { z } from 'zod'
import type { Json } from '@/lib/supabase/database.types'

// 집 원본(source)을 고치는 함수(작업 6). 언제나 새 객체를 돌려주고 받은 원본은 바꾸지 않는다.
// 형상(면적)은 고친 원본을 생성기(previewModel)에 다시 돌려 얻는다. 여기서는 숫자 하나만 바꾼다.
// 형식: docs/house-format.md의 rooms. ceiling은 {rl} 평천장 또는 {followRoof, drop} 지붕을 따르는 천장.

/** 천장고 입력칸이 받는 범위(m). */
export const CEILING_HEIGHT_MIN = 1.8
export const CEILING_HEIGHT_MAX = 6

const roomSchema = z.looseObject({
  level: z.number().int().nonnegative(),
  id: z.string().min(1),
  name: z.looseObject({ ko: z.string().optional(), en: z.string().optional() }).optional(),
  rl: z.number(),
  ceiling: z.union([
    z.looseObject({ rl: z.number() }),
    z.looseObject({ followRoof: z.string(), drop: z.number().optional() }),
  ]),
})

const sourceSchema = z.looseObject({ rooms: z.array(z.unknown()) })

export type CeilingRoom = {
  level: number
  id: string
  name: { ko: string; en: string }
  /** 바닥 RL(m) */
  floorRl: number
  /** 평천장이면 천장 RL과 천장고, 지붕을 따르면 null */
  ceilingRl: number | null
  height: number | null
}

/** 천장고를 고칠 수 있는지 보여 주기 위한 방 목록(원본 순서). 형식이 맞지 않는 방은 건너뛴다. */
export function ceilingRooms(source: unknown): CeilingRoom[] {
  const parsed = sourceSchema.safeParse(source)
  if (!parsed.success) return []
  const rooms: CeilingRoom[] = []
  for (const raw of parsed.data.rooms) {
    const room = roomSchema.safeParse(raw)
    if (!room.success) continue
    const { level, id, name, rl, ceiling } = room.data
    const flat = 'rl' in ceiling && typeof ceiling.rl === 'number' ? ceiling.rl : null
    const ko = name?.ko || name?.en || id
    const en = name?.en || name?.ko || id
    rooms.push({ level, id, name: { ko, en }, floorRl: rl, ceilingRl: flat, height: flat === null ? null : round(flat - rl) })
  }
  return rooms
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

/**
 * 평천장 방의 천장고를 바꾼 새 집 원본. ceiling.rl = 바닥 rl + height(소수 넷째 자리에서 반올림).
 * 방의 다른 키와 원본의 다른 키는 그대로 둔다. 없는 방, 지붕을 따르는 방, 숫자가 아닌 높이는 오류를 던진다.
 * 범위(1.8~6 m)는 화면이 먼저 막고, 바닥보다 낮은 천장 같은 형상 오류는 생성기가 거부한다.
 */
export function setCeilingHeight(source: Json, roomId: string, height: number): Json {
  if (!Number.isFinite(height)) throw new Error(`천장고가 숫자가 아닙니다: ${height}`)
  const parsed = sourceSchema.safeParse(source)
  if (!parsed.success || !source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('집 원본에 rooms 목록이 없습니다')
  }
  const rooms = parsed.data.rooms
  const index = rooms.findIndex((raw) => roomSchema.safeParse(raw).success && (raw as { id: string }).id === roomId)
  if (index < 0) throw new Error(`방을 찾을 수 없습니다: ${roomId}`)
  const room = roomSchema.parse(rooms[index])
  if (!('rl' in room.ceiling) || typeof room.ceiling.rl !== 'number') {
    throw new Error(`지붕을 따르는 천장은 천장고를 고칠 수 없습니다: ${roomId}`)
  }

  // 파싱한 값이 아니라 받은 객체를 펼쳐 키와 순서를 그대로 둔다.
  const raw = rooms[index] as Record<string, unknown>
  const nextRooms = [...rooms]
  nextRooms[index] = { ...raw, ceiling: { ...(raw.ceiling as Record<string, unknown>), rl: round(room.rl + height) } }
  return { ...source, rooms: nextRooms } as Json
}
