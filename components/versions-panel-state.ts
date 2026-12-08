import type { Result } from '@/lib/actions/types'
import { isRecorded, type HouseVersion, type VersionKind } from '@/lib/houses/versions'
import type { HouseStatus } from '@/lib/supabase/database.types'

// 저장 기록 패널(components/versions-panel.tsx)의 순수한 판단: 목록 줄의 글, 어느 줄이 "지금"인가,
// 되돌리기 버튼을 보일 줄, 지금 상태가 기록에 있는지, 패널 상태(읽는 중·없음·실패·쓸 수 없음), 알림 글, 되돌린 뒤 포커스 갈 곳.

/** 서버 문구(lib/i18n.ts의 versions)와 같은 모양. 클라이언트 컴포넌트에 props로 넘긴다. */
export type VersionsText = {
  title: string
  /** {n}: 집마다 남기는 저장본 수 */
  intro: string
  /** {n}: 저장본 수 */
  count: string
  none: string
  listLabel: string
  loading: string
  empty: string
  unavailable: string
  loadFailed: string
  retry: string
  current: string
  /** 맨 위 저장본이 지금 집보다 오래됐을 때(마지막 저장이 기록에 남지 않음) 목록 위 안내 */
  notRecorded: string
  unknownAuthor: string
  kinds: Record<VersionKind, string>
  /** {when}: 되돌림 줄이 가리키는 저장본의 시각 */
  restoredFrom: string
  /** {n}: 도장 범위에 든 항목 수 */
  scope: string
  restore: string
  dialogTitle: string
  dialogTarget: string
  dialogKeep: string
  dialogDirty: string
  confirm: string
  cancel: string
  working: string
  /** {when}: 저장본의 시각 */
  restored: string
  restoredNoHistory: string
  reloadFailed: string
  failed: string
  /** 서버 응답을 받지 못해 되돌렸는지 모를 때 */
  unconfirmed: string
  statusDraft: string
  statusConfirmed: string
}

export type VersionRow = {
  id: string
  createdAt: string
  /** 화면에 보일 시각 */
  when: string
  /** 저장한 사람. "처음 상태" 줄은 그 사람이 만든 상태가 아니므로 null(보이지 않는다). */
  author: string | null
  status: HouseStatus
  statusLabel: string
  kindLabel: string
  /** 되돌림 줄이 가리키는 저장본이 목록에 있으면 "○ 저장본으로", 없으면 null */
  restoredFromLabel: string | null
  /** 도장 범위 항목 수 글. 범위 칸이 없는 저장본은 null */
  scopeLabel: string | null
  /** 지금 집의 상태인 줄(맨 위 줄, 그것이 기록에 남아 있을 때만) */
  current: boolean
  /** 되돌리기 버튼을 보일 줄("지금" 줄을 뺀 나머지) */
  restorable: boolean
}

type RowText = Pick<VersionsText, 'unknownAuthor' | 'kinds' | 'restoredFrom' | 'scope' | 'statusDraft' | 'statusConfirmed'>

/**
 * 맨 위 저장본이 지금 집의 상태인지. 기록은 언제나 집을 고친 뒤에 넣으므로 맨 위 저장본이 집보다 새롭거나 같으면 그렇다.
 * 집의 시각을 모르면(houseUpdatedAt이 null) 아니라고 본다("지금"을 붙이지 않는다).
 */
export function latestIsCurrent(versions: HouseVersion[], houseUpdatedAt: string | null): boolean {
  if (houseUpdatedAt === null) return false
  return isRecorded(versions[0]?.createdAt ?? null, houseUpdatedAt)
}

/**
 * 저장본 목록(최신순)을 화면 줄로. format은 ISO 시각을 화면 글자로 바꾼다.
 * recorded(latestIsCurrent)가 true면 맨 위 줄이 "지금"이고 되돌릴 수 없다. false면 모든 줄을 되돌릴 수 있다.
 */
export function versionRows(versions: HouseVersion[], text: RowText, format: (iso: string) => string, recorded: boolean): VersionRow[] {
  const byId = new Map(versions.map((version) => [version.id, version]))
  return versions.map((version, index) => {
    const current = recorded && index === 0
    const from = version.kind === 'restore' && version.restoredFrom ? byId.get(version.restoredFrom) : undefined
    return {
      id: version.id,
      createdAt: version.createdAt,
      when: format(version.createdAt),
      author: version.kind === 'initial' ? null : version.author || text.unknownAuthor,
      status: version.status,
      statusLabel: version.status === 'confirmed' ? text.statusConfirmed : text.statusDraft,
      kindLabel: text.kinds[version.kind],
      restoredFromLabel: from ? text.restoredFrom.replace('{when}', format(from.createdAt)) : null,
      scopeLabel: version.scopeCount === null ? null : text.scope.replace('{n}', String(version.scopeCount)),
      current,
      restorable: !current,
    }
  })
}

/** 확인 창의 "되돌릴 저장본" 줄: 시각 · 사람(처음 상태는 빼고) · 상태 · 종류(되돌림이면 원본 시각) · 범위 항목 수. */
export function describeRow(row: VersionRow): string[] {
  return [
    row.when,
    row.author,
    row.statusLabel,
    row.restoredFromLabel ? `${row.kindLabel} · ${row.restoredFromLabel}` : row.kindLabel,
    row.scopeLabel,
  ].filter((part): part is string => typeof part === 'string' && part.length > 0)
}

export type VersionsList = { available: boolean; versions: HouseVersion[]; houseUpdatedAt: string | null }

export type PanelView =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'unavailable' }
  | { kind: 'empty' }
  /** recorded: 맨 위 저장본이 지금 집의 상태인지(아니면 목록 위에 안내를 보인다) */
  | { kind: 'list'; versions: HouseVersion[]; recorded: boolean }

/** 마지막으로 받은 listVersions 결과(아직 없으면 null)로 패널에 보일 상태. */
export function panelView(result: Result<VersionsList> | null): PanelView {
  if (!result) return { kind: 'loading' }
  if (!result.ok) return { kind: 'failed', message: result.error.message }
  if (!result.data.available) return { kind: 'unavailable' }
  if (!result.data.versions.length) return { kind: 'empty' }
  return { kind: 'list', versions: result.data.versions, recorded: latestIsCurrent(result.data.versions, result.data.houseUpdatedAt) }
}

/** 접힌 줄의 요약 칩. 아직 모르거나(읽기 전·실패·쓸 수 없음) 보이지 않을 때는 null. */
export function chipText(view: PanelView, text: Pick<VersionsText, 'count' | 'none'>): string | null {
  if (view.kind === 'list') return text.count.replace('{n}', String(view.versions.length))
  if (view.kind === 'empty') return text.none
  return null
}

/** 비지 않은 글만 띄어 잇는다(알림 글에 덧붙이는 경고). */
export function joinNotice(...parts: (string | null | false | undefined)[]): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ')
}

/** 되돌린 뒤 알림 글. 기록에 남기지 못했으면 그 사실을 덧붙인다. */
export function restoredMessage(text: Pick<VersionsText, 'restored' | 'restoredNoHistory'>, when: string, historySaved: boolean): string {
  return joinNotice(text.restored.replace('{when}', when), !historySaved && text.restoredNoHistory)
}

/**
 * 되돌린 뒤 포커스 갈 곳. 누른 버튼(그 저장본 줄의 되돌리기 버튼)이 새 목록에 아직 있으면 그 버튼,
 * 없으면(지워졌거나 "지금" 줄이 되었으면) 패널 제목.
 */
export function focusAfterRestore(openerId: string, rows: VersionRow[]): 'opener' | 'title' {
  return rows.some((row) => row.id === openerId && row.restorable) ? 'opener' : 'title'
}
