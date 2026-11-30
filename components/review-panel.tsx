'use client'

import { useId, useMemo, useState } from 'react'
import { REVIEW_SEVERITIES, type ReviewItem, type ReviewSeverity, type ReviewWhere } from '@/lib/houses/review'
import type { Lang } from '@/lib/i18n'
import type { Json } from '@/lib/supabase/database.types'
import { useHouseEditor } from './house-editor'
import { Icon, type IconName } from './icons'
import type { ViewerFocusTarget } from './viewer-host'

// 확인할 항목 패널(4단계 작업 C). HouseEditor의 reviewPanel 자리에 들어간다.
// - 접힌 줄: 제목과 남은 수/전체 수. 남은 항목이 있으면 펼친 채로, 다 확인했거나 항목이 없으면 접은 채로 시작한다.
// - 종류 고르기(전체·도면 확인·가정·현장 확인, 각각 남은 수)와 "남은 것만 보기".
// - 항목 한 줄: 확인 체크, 종류(글자+아이콘), 위치(층·방 이름 또는 창호 번호), 문구, 근거 도면, "3D에서 보기".
// - 문구·도면 번호·방 이름은 고객 도면에서 온 글자일 수 있다. React 글자로만 그린다(HTML로 넣지 않는다, Review Focus 5).
// - "남은 것만 보기"에서 체크한 항목은 고르기를 바꿀 때까지 목록에 남겨 둔다(체크한 칸에서 포커스를 잃지 않게).

export type ReviewPanelText = {
  title: string
  intro: string
  remaining: string
  allDone: string
  none: string
  countLabel: string
  empty: string
  filterLabel: string
  all: string
  severity: Record<ReviewSeverity, string>
  severityLabel: string
  leftSuffix: string
  hideDone: string
  listLabel: string
  markDone: string
  whereLabel: string
  sheetLabel: string
  show: string
  showLabel: string
  shown: string
  viewerNotReady: string
  noMatch: string
  noneLeft: string
}

type Filter = 'all' | ReviewSeverity

const SEVERITY_ICON: Record<ReviewSeverity, IconName> = { check: 'sheet', assumed: 'question', site: 'ruler' }
// 색만으로 나누지 않는다: 아이콘·글자에 더해 테두리 모양도 다르다.
const SEVERITY_CLASS: Record<ReviewSeverity, string> = {
  check: 'border-deep bg-[var(--surface-white)] text-deep',
  assumed: 'border-dashed border-[var(--accent-border)] bg-[var(--surface-selected)] text-ink',
  site: 'border-double border-[3px] border-[var(--line-control)] bg-[var(--surface-aside)] text-ink',
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickName(value: unknown, lang: Lang): string | null {
  if (!isRecord(value)) return null
  const { ko, en } = value
  const first = lang === 'en' ? en : ko
  const second = lang === 'en' ? ko : en
  if (typeof first === 'string' && first.trim()) return first
  if (typeof second === 'string' && second.trim()) return second
  return null
}

type RoomInfo = { name: string | null; level: number | null }

/** 집 원본의 방(id → 이름·층). 형식이 다르면 빈 표. */
function sourceRooms(source: Json, lang: Lang): Map<string, RoomInfo> {
  const rooms = new Map<string, RoomInfo>()
  if (!isRecord(source) || !Array.isArray(source.rooms)) return rooms
  for (const room of source.rooms) {
    if (!isRecord(room) || typeof room.id !== 'string' || rooms.has(room.id)) continue
    const level = typeof room.level === 'number' && Number.isInteger(room.level) ? room.level : null
    rooms.set(room.id, { name: pickName(room.name, lang), level })
  }
  return rooms
}

function hasTarget(where: ReviewWhere): boolean {
  return where.level !== undefined || where.room !== undefined || where.opening !== undefined
}

function focusTarget(where: ReviewWhere): ViewerFocusTarget {
  const target: ViewerFocusTarget = {}
  if (where.level !== undefined) target.level = where.level
  if (where.room !== undefined) target.room = where.room
  if (where.opening !== undefined) target.opening = where.opening
  return target
}

function messageOf(item: ReviewItem, lang: Lang): string {
  const { ko, en } = item.message
  return (lang === 'en' ? en || ko : ko || en) || ''
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))

const segmentButton =
  'inline-flex min-h-[44px] items-center gap-[6px] rounded-[var(--r-chip)] px-[11px] text-[13px] font-semibold'

export function ReviewPanel({ text, lang }: { text: ReviewPanelText; lang: Lang }) {
  const { review, setResolved, source, model, viewer, viewerBox } = useHouseEditor()
  const { items, resolved } = review
  const total = items.length
  const left = items.filter((item) => !resolved[item.id]).length
  const [open, setOpen] = useState(() => left > 0)
  const [filter, setFilter] = useState<Filter>('all')
  const [hideDone, setHideDone] = useState(false)
  // "남은 것만 보기"에서 방금 체크한 항목(고르기를 바꿀 때까지 보인다).
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set())
  const [notice, setNotice] = useState('')
  const baseId = useId()

  const leftBy = useMemo(() => {
    const counts: Record<Filter, number> = { all: 0, check: 0, assumed: 0, site: 0 }
    for (const item of items) {
      if (resolved[item.id]) continue
      counts.all += 1
      counts[item.severity] += 1
    }
    return counts
  }, [items, resolved])

  const rooms = useMemo(() => sourceRooms(source, lang), [source, lang])
  const levelNames = useMemo(() => model.meta.levels.map((level, index) => pickName(level, lang) ?? String(index)), [model, lang])

  function whereText(where: ReviewWhere): string {
    const room = where.room !== undefined ? rooms.get(where.room) : undefined
    const level = where.level ?? room?.level ?? null
    const parts: string[] = []
    if (level !== null) parts.push(levelNames[level] ?? String(level))
    if (where.room !== undefined) {
      const names = model.names[where.room]
      const fromModel = names ? (lang === 'en' ? names[0] || names[1] : names[1] || names[0]) : null
      parts.push(room?.name ?? fromModel ?? where.room)
    }
    if (where.opening !== undefined) parts.push(where.opening)
    if (where.face !== undefined) parts.push(where.face)
    return parts.join(' · ')
  }

  function chooseFilter(next: Filter) {
    setFilter(next)
    setKept(new Set())
  }

  function toggleHideDone(next: boolean) {
    setHideDone(next)
    setKept(new Set())
  }

  function toggle(item: ReviewItem, done: boolean) {
    setResolved(item.id, done)
    if (hideDone && done) setKept((current) => new Set(current).add(item.id))
  }

  function show(item: ReviewItem, where: string) {
    const handle = viewer.current
    if (!handle) {
      setNotice(text.viewerNotReady)
      return
    }
    handle.focus(focusTarget(item.where))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    viewerBox.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
    setNotice(fill(text.shown, { where }))
  }

  const visible = items.filter(
    (item) => (filter === 'all' || item.severity === filter) && (!hideDone || !resolved[item.id] || kept.has(item.id)),
  )

  const titleId = `${baseId}-title`
  const summaryText = total === 0 ? text.none : left === 0 ? fill(text.allDone, { total }) : fill(text.remaining, { left, total })

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="group rounded-[var(--r-panel)] border border-line bg-surface"
    >
      <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-[16px] py-2 [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="text-deep transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <h2 id={titleId} className="m-0 text-[15px] font-semibold text-deep">
          {text.title}
        </h2>
        <span className="inline-flex items-center gap-[5px] text-[12px] font-semibold">
          <span className="sr-only">{text.countLabel}: </span>
          <span
            className={
              'inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border px-[7px] py-[3px] leading-none tabular-nums ' +
              (left > 0
                ? 'border-dashed border-[var(--accent-border)] bg-[var(--surface-selected)] text-ink'
                : 'border-[var(--line-control)] bg-[var(--surface-white)] text-muted')
            }
          >
            <Icon name={left > 0 ? 'alert' : total ? 'check' : 'info'} size={13} />
            {summaryText}
          </span>
        </span>
      </summary>

      <div className="grid gap-3 border-t border-line px-[16px] pb-3 pt-3">
        {total === 0 ? (
          <p className="m-0 text-[13px] text-muted">{text.empty}</p>
        ) : (
          <>
            <p className="m-0 min-w-0 break-keep text-[13px] leading-[1.5] text-muted">{text.intro}</p>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div
                role="group"
                aria-label={text.filterLabel}
                className="flex flex-wrap rounded-[var(--r-button)] bg-[var(--surface-segment)] p-[3px]"
              >
                {(['all', ...REVIEW_SEVERITIES] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => chooseFilter(key)}
                    className={
                      segmentButton +
                      ' ' +
                      (filter === key
                        ? 'bg-[var(--surface-white)] text-deep shadow-[var(--shadow-on)] underline decoration-2 underline-offset-[5px]'
                        : 'text-muted hover:text-deep')
                    }
                  >
                    {key === 'all' ? null : <Icon name={SEVERITY_ICON[key]} size={15} />}
                    {key === 'all' ? text.all : text.severity[key]}
                    <span className="font-[family-name:var(--mono)] tabular-nums">
                      {leftBy[key]}
                      <span className="sr-only">{text.leftSuffix}</span>
                    </span>
                  </button>
                ))}
              </div>

              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-[9px] font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={hideDone}
                  onChange={(event) => toggleHideDone(event.currentTarget.checked)}
                  className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
                />
                {text.hideDone}
              </label>
            </div>

            {visible.length === 0 ? (
              <p className="m-0 text-[13px] text-muted">{hideDone && left === 0 ? text.noneLeft : text.noMatch}</p>
            ) : (
              // 항목이 30~40건이라 목록 높이를 묶어 둔다(아래의 3D 뷰어가 너무 멀어지지 않게). 안의 체크·버튼으로 키보드 스크롤이 된다.
              <ul
                aria-label={text.listLabel}
                className="m-0 grid max-h-[min(62vh,720px)] list-none overflow-y-auto overscroll-contain rounded-[var(--r-chip)] border border-line bg-[var(--surface-white)] p-0 px-2"
              >
                {visible.map((item) => {
                  const done = !!resolved[item.id]
                  const where = whereText(item.where)
                  const messageId = `${baseId}-${item.id}-message`
                  return (
                    <li
                      key={item.id}
                      className="grid min-w-0 grid-cols-[44px_minmax(0,1fr)] gap-x-2 border-t border-line py-2 first:border-t-0"
                    >
                      <label className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-start justify-center pt-[12px]">
                        <input
                          type="checkbox"
                          checked={done}
                          onChange={(event) => toggle(item, event.currentTarget.checked)}
                          aria-label={fill(text.markDone, { id: item.id })}
                          aria-describedby={messageId}
                          className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
                        />
                      </label>
                      <div className="grid min-w-0 gap-[6px] py-[8px]">
                        <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                          <span className="sr-only">{text.severityLabel}: </span>
                          <span
                            className={
                              'inline-flex items-center gap-[5px] whitespace-nowrap rounded-[var(--r-chip)] border px-[7px] py-[3px] font-semibold leading-none ' +
                              SEVERITY_CLASS[item.severity]
                            }
                          >
                            <Icon name={SEVERITY_ICON[item.severity]} size={13} />
                            {text.severity[item.severity]}
                          </span>
                          <span className="font-[family-name:var(--mono)] text-muted">{item.id}</span>
                          {where ? (
                            <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">
                              <span className="sr-only">{text.whereLabel}: </span>
                              {where}
                            </span>
                          ) : null}
                        </p>
                        <p
                          id={messageId}
                          className={'m-0 break-keep text-[13px] leading-[1.5] [overflow-wrap:anywhere] ' + (done ? 'text-muted' : 'text-ink')}
                        >
                          {messageOf(item, lang)}
                        </p>
                        {item.sheet || hasTarget(item.where) ? (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {item.sheet ? (
                              <p className="m-0 min-w-0 text-[12px] text-muted [overflow-wrap:anywhere]">
                                {text.sheetLabel}: <span className="font-[family-name:var(--mono)]">{item.sheet}</span>
                              </p>
                            ) : null}
                            {hasTarget(item.where) ? (
                              <button
                                type="button"
                                onClick={() => show(item, where)}
                                aria-label={fill(text.showLabel, { where: where || item.id })}
                                className="inline-flex min-h-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[12px] text-[13px] font-semibold text-ink hover:brightness-[.92] active:translate-y-px"
                              >
                                <Icon name="cube" size={15} />
                                {text.show}
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            <p role="status" className="m-0 min-h-[1lh] text-[13px]">
              {notice}
            </p>
          </>
        )}
      </div>
    </details>
  )
}
