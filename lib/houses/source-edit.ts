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

// ── 방·개구부 수정(4단계 작업 E) ─────────────────────────────────
// 모두 받은 원본을 바꾸지 않고 새 객체를 돌려준다. 고친 키만 바꾸고 방·개구부·층의 다른 키와 순서는 그대로 둔다.
// 대상이 없거나 값이 범위 밖이면 오류를 던진다(화면이 먼저 막지만, 함수만으로도 틀린 원본을 만들지 않게).
// 형상 오류(바닥이 천장보다 높은 방 등)는 생성기가 거부한다.

export const OPENING_KINDS = ['window', 'door', 'entryDoor', 'garageDoor'] as const
export type OpeningKind = (typeof OPENING_KINDS)[number]

/** 입력칸이 받는 범위 */
export const EDIT_LIMITS = {
  /** 개구부 폭·높이(m) */
  size: { min: 0.2, max: 8 },
  /** 창대(m) */
  sill: { min: 0, max: 4 },
  /** 바닥 RL(m) */
  rl: { min: -50, max: 500 },
  /** 방 이름 글자 수 */
  nameMax: 100,
} as const

type Obj = Record<string, unknown>

function isObj(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function inRange(value: number, range: { min: number; max: number }): boolean {
  return Number.isFinite(value) && value >= range.min && value <= range.max
}

/** 원본의 목록(key)에서 id가 맞는 항목 하나를 바꾼 새 원본. 없으면 오류. */
function replaceItem(source: Json, key: 'rooms' | 'openings', id: string, label: string, update: (item: Obj) => Obj): Json {
  if (!isObj(source) || !Array.isArray(source[key])) throw new Error(`집 원본에 ${key} 목록이 없습니다`)
  const list = source[key] as unknown[]
  const index = list.findIndex((item) => isObj(item) && item.id === id)
  if (index < 0) throw new Error(`${label}을(를) 찾을 수 없습니다: ${id}`)
  const next = [...list]
  next[index] = update(list[index] as Obj)
  return { ...source, [key]: next } as Json
}

/** 방 이름. 앞뒤 공백은 지우고, 빈 쪽은 키를 뺀다(표시할 때 있는 쪽을 쓴다). 둘 다 비거나 100자를 넘으면 오류. */
export function setRoomName(source: Json, roomId: string, name: { ko: string; en: string }): Json {
  const ko = typeof name?.ko === 'string' ? name.ko.trim() : ''
  const en = typeof name?.en === 'string' ? name.en.trim() : ''
  if (!ko && !en) throw new Error('방 이름이 비어 있습니다')
  if (ko.length > EDIT_LIMITS.nameMax || en.length > EDIT_LIMITS.nameMax) {
    throw new Error(`방 이름은 ${EDIT_LIMITS.nameMax}자 이하여야 합니다`)
  }
  return replaceItem(source, 'rooms', roomId, '방', (room) => {
    const next: Obj = { ...(isObj(room.name) ? room.name : {}) }
    if (ko) next.ko = ko
    else delete next.ko
    if (en) next.en = en
    else delete next.en
    return { ...room, name: next }
  })
}

/** 방 바닥 RL(m, −50~500). 천장과의 관계는 생성기가 검사한다. */
export function setRoomFloorRl(source: Json, roomId: string, rl: number): Json {
  if (typeof rl !== 'number' || !inRange(rl, EDIT_LIMITS.rl)) throw new Error(`바닥 RL이 범위 밖입니다: ${rl}`)
  return replaceItem(source, 'rooms', roomId, '방', (room) => ({ ...room, rl: round(rl) }))
}

/** 욕실 여부. 켜면 wet: true, 끄면 wet 키를 뺀다(없으면 욕실이 아니다). */
export function setRoomWet(source: Json, roomId: string, wet: boolean): Json {
  if (typeof wet !== 'boolean') throw new Error('욕실 여부는 true/false여야 합니다')
  return replaceItem(source, 'rooms', roomId, '방', (room) => {
    const next: Obj = { ...room }
    if (wet) next.wet = true
    else delete next.wet
    return next
  })
}

export type OpeningPatch = { w?: number; h?: number; sill?: number; kind?: OpeningKind }

/** 창·문의 폭·높이·창대(m)와 종류. 준 값만 바꾼다. 바꿀 값이 없거나 범위 밖이면 오류. */
export function setOpening(source: Json, openingId: string, patch: OpeningPatch): Json {
  if (!isObj(patch)) throw new Error('바꿀 값이 없습니다')
  const next: Obj = {}
  for (const key of ['w', 'h'] as const) {
    const value = patch[key]
    if (value === undefined) continue
    if (typeof value !== 'number' || !inRange(value, EDIT_LIMITS.size)) throw new Error(`개구부 ${key}가 범위 밖입니다: ${value}`)
    next[key] = round(value)
  }
  if (patch.sill !== undefined) {
    if (typeof patch.sill !== 'number' || !inRange(patch.sill, EDIT_LIMITS.sill)) throw new Error(`창대가 범위 밖입니다: ${patch.sill}`)
    next.sill = round(patch.sill)
  }
  if (patch.kind !== undefined) {
    if (!(OPENING_KINDS as readonly string[]).includes(patch.kind)) throw new Error(`개구부 종류가 틀립니다: ${String(patch.kind)}`)
    next.kind = patch.kind
  }
  if (!Object.keys(next).length) throw new Error('바꿀 값이 없습니다')
  return replaceItem(source, 'openings', openingId, '개구부', (opening) => ({ ...opening, ...next }))
}

// ── 외벽 재료(도장 범위, 계획 2026-12-04 작업 4) ──────────────────────────
// extFinish는 이제 "칠하는가"가 아니라 재료다: clad(클래딩 보드) · render · brick · other(석재처럼 칠하지 않는 마감).
// 한 층에서 방위마다 다르면 extFinishBy: {"N": "brick"}가 그 방위만 덮어쓴다(docs/house-format.md).
// extPaint(불리언, 선택)는 도면의 도장 표기다: true = 도장으로 적힘, false = 칠하지 않는 마감으로 적힘, 없음 = 표기 없음.
// 수량에는 쓰지 않는 참고 값이고, 칠할지는 도장 범위와 물량표의 선택이 정한다. 화면에서 고치지 않는다.

export const EXT_MATERIALS = ['clad', 'render', 'brick', 'other'] as const
export type ExtMaterial = (typeof EXT_MATERIALS)[number]

function isExtMaterial(value: unknown): value is ExtMaterial {
  return (EXT_MATERIALS as readonly unknown[]).includes(value)
}

/**
 * 층의 외벽 재료를 바꾼 새 집 원본. 그 층의 extFinish만 바꾸고 extFinishBy(방위별 재료)·extPaint(도면 도장 표기)는 건드리지 않는다.
 * 없는 층, 모르는 재료, 형식이 틀린 원본이면 받은 원본을 그대로 돌려준다(던지지 않는다).
 */
export function setExtFinish(source: Json, level: number, finish: ExtMaterial): Json {
  if (!isExtMaterial(finish) || !isObj(source) || !Array.isArray(source.levels)) return source
  const levels = source.levels as unknown[]
  if (!Number.isInteger(level) || level < 0 || level >= levels.length || !isObj(levels[level])) return source
  const next = [...levels]
  next[level] = { ...(levels[level] as Obj), extFinish: finish }
  return { ...source, levels: next } as Json
}

export type ExtMaterialLevel = {
  level: number
  name: { ko: string; en: string }
  /** 모르는 값이면 null */
  extFinish: ExtMaterial | null
  /** 방위별 재료(저장된 순서). 모르는 재료는 null, 글자가 아닌 값은 뺀다. */
  by: { side: string; finish: ExtMaterial | null }[]
  /** 도면의 도장 표기(extPaint). 불리언이 아니거나 없으면 null(표기 없음). */
  paint: boolean | null
}

/** 외벽 재료 선택이 그릴 층 목록. 형식이 틀린 층은 건너뛴다. */
export function extMaterialLevels(source: unknown): ExtMaterialLevel[] {
  return listOf(source, 'levels').flatMap((raw, level) => {
    if (!isObj(raw)) return []
    const by = isObj(raw.extFinishBy)
      ? Object.entries(raw.extFinishBy).flatMap(([side, value]) =>
          typeof value === 'string' ? [{ side, finish: isExtMaterial(value) ? value : null }] : [],
        )
      : []
    return [
      {
        level,
        name: nameOf(raw.name),
        extFinish: isExtMaterial(raw.extFinish) ? raw.extFinish : null,
        by,
        paint: typeof raw.extPaint === 'boolean' ? raw.extPaint : null,
      },
    ]
  })
}

// ── 화면이 그릴 목록(형식이 틀린 항목은 건너뛴다. 던지지 않는다) ──────────────

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function nameOf(value: unknown): { ko: string; en: string } {
  return isObj(value) ? { ko: text(value.ko), en: text(value.en) } : { ko: '', en: '' }
}

function listOf(source: unknown, key: string): unknown[] {
  return isObj(source) && Array.isArray(source[key]) ? (source[key] as unknown[]) : []
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export type EditableLevel = { level: number; name: { ko: string; en: string } }

/** 층 목록. name은 저장된 글자 그대로(없으면 빈 글자). 외벽 재료는 extMaterialLevels가 읽는다. */
export function editableLevels(source: unknown): EditableLevel[] {
  return listOf(source, 'levels').flatMap((raw, level) => {
    if (!isObj(raw)) return []
    return [{ level, name: nameOf(raw.name) }]
  })
}

export type EditableRoom = { level: number; id: string; name: { ko: string; en: string }; rl: number; wet: boolean }

/** 방 목록(원본 순서). name은 저장된 글자 그대로(없으면 빈 글자). */
export function editableRooms(source: unknown): EditableRoom[] {
  return listOf(source, 'rooms').flatMap((raw) => {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return []
    const level = num(raw.level)
    const rl = num(raw.rl)
    if (level === null || !Number.isInteger(level) || level < 0 || rl === null) return []
    return [{ level, id: raw.id, name: nameOf(raw.name), rl, wet: raw.wet === true }]
  })
}

export type EditableOpening = { level: number; id: string; kind: OpeningKind | null; w: number; h: number; sill: number }

/** 창·문 목록(원본 순서). kind는 모르는 값이면 null. */
export function editableOpenings(source: unknown): EditableOpening[] {
  return listOf(source, 'openings').flatMap((raw) => {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id) return []
    const level = num(raw.level)
    const w = num(raw.w)
    const h = num(raw.h)
    const sill = num(raw.sill)
    if (level === null || !Number.isInteger(level) || level < 0 || w === null || h === null || sill === null) return []
    const kind = (OPENING_KINDS as readonly string[]).includes(String(raw.kind)) ? (raw.kind as OpeningKind) : null
    return [{ level, id: raw.id, kind, w, h, sill }]
  })
}
