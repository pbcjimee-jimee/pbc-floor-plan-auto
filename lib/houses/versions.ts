import { PAINT_CATS } from './paint-scope'
import { parseReview } from './review'
import type { HouseStatus } from '@/lib/supabase/database.types'

// 집의 저장 기록(house_versions, 5단계 묶음 6). 서버와 화면이 함께 쓰는 타입과 순수 함수다.
// 저장·되돌리기는 lib/actions/houses.ts(saveHouse)와 lib/actions/versions.ts(listVersions·restoreVersion)가 한다.

/** 집마다 남기는 저장본 수. DB 트리거(app_auth.prune_house_versions)도 같은 수를 쓴다. */
export const MAX_VERSIONS = 30

export const VERSION_KINDS = ['initial', 'save', 'restore'] as const
/** initial: 기록이 없던 집의 첫 저장 직전 상태 · save: 저장 · restore: 되돌림 */
export type VersionKind = (typeof VERSION_KINDS)[number]

export type HouseVersion = {
  id: string
  kind: VersionKind
  /** 되돌림 줄이 가리키는 저장본. 그 저장본이 지워졌으면 null. */
  restoredFrom: string | null
  status: HouseStatus
  title: string
  /** 저장한 사람의 이메일(넣는 순간의 값). */
  author: string | null
  createdAt: string
  /** 도장 범위에 든 항목 수. 범위 칸이 없는 저장본은 null */
  scopeCount: number | null
}

/** 목록에 읽는 칸. 큰 칸(source·estimate 전체)은 읽지 않고 범위만 JSON 경로로 읽는다. */
export const VERSION_LIST_COLUMNS = 'id, kind, restored_from, status, title, author, created_at, scope:estimate->scope'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function scopeCount(scope: unknown): number | null {
  if (!Array.isArray(scope)) return null
  return PAINT_CATS.filter((cat) => scope.includes(cat)).length
}

/** DB 행 하나를 저장본으로. 잘못된 행이면 null(버린다). 모르는 kind는 'save'로 본다. */
export function toHouseVersion(row: unknown): HouseVersion | null {
  if (!isRecord(row)) return null
  const { id, kind, restored_from, status, title, author, created_at, scope } = row
  if (typeof id !== 'string' || !id) return null
  if (status !== 'draft' && status !== 'confirmed') return null
  if (typeof title !== 'string' || typeof created_at !== 'string') return null
  return {
    id,
    kind: VERSION_KINDS.find((k) => k === kind) ?? 'save',
    restoredFrom: typeof restored_from === 'string' ? restored_from : null,
    status,
    title,
    author: typeof author === 'string' ? author : null,
    createdAt: created_at,
    scopeCount: scopeCount(scope),
  }
}

/** DB 행 목록을 저장본 목록으로(순서 그대로, 잘못된 행은 버리고, 최대 MAX_VERSIONS개). */
export function parseVersions(rows: unknown): HouseVersion[] {
  if (!Array.isArray(rows)) return []
  const versions: HouseVersion[] = []
  for (const row of rows) {
    if (versions.length >= MAX_VERSIONS) break
    const version = toHouseVersion(row)
    if (version) versions.push(version)
  }
  return versions
}

/** 저장된 review 값에서 확인한 항목 id(항목 목록에 있는 것만). */
export function resolvedIds(review: unknown): string[] {
  return Object.keys(parseReview(review).resolved)
}

/** ISO 시각을 마이크로초 수로(Postgres timestamptz는 마이크로초까지 있어 Date의 밀리초로는 모자라다). 읽지 못하면 null. */
function toMicros(iso: string): number | null {
  const match = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(iso.trim())
  if (!match) return null
  const [, base, fraction = '', zone] = match
  const seconds = Date.parse(`${base}${zone}`)
  if (Number.isNaN(seconds)) return null
  return seconds * 1000 + Number(fraction.slice(0, 6).padEnd(6, '0'))
}

/**
 * 집의 지금 상태가 저장 기록에 있는지. 기록은 언제나 집 update 뒤에 따로 넣으므로,
 * 가장 새 저장본의 created_at이 집의 updated_at보다 늦거나 같으면 있다. 저장본이 없거나 시각을 읽지 못하면 없다고 본다.
 */
export function isRecorded(latestCreatedAt: string | null, houseUpdatedAt: string): boolean {
  if (!latestCreatedAt) return false
  const latest = toMicros(latestCreatedAt)
  const house = toMicros(houseUpdatedAt)
  return latest !== null && house !== null && latest >= house
}

/**
 * 표가 없을 때의 오류인지(마이그레이션 전). PostgREST는 PGRST205("Could not find the table"),
 * Postgres는 42P01(undefined_table)을 준다.
 */
export function isMissingTable(error: unknown): boolean {
  if (!isRecord(error)) return false
  return error.code === 'PGRST205' || error.code === '42P01'
}
