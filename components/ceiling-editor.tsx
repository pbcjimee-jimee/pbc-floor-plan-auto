'use client'

import { useId, useMemo, useState, useTransition } from 'react'
import { previewModel } from '@/lib/actions/houses'
import {
  CEILING_HEIGHT_MAX,
  CEILING_HEIGHT_MIN,
  ceilingRooms,
  setCeilingHeight,
} from '@/lib/houses/source-edit'
import type { Lang } from '@/lib/i18n'
import type { Json } from '@/lib/supabase/database.types'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'
import { pickedText } from './picked-text'

// 천장고 수정(작업 6 e). 층별로 방 이름·바닥 RL·천장고 입력칸. 지붕을 따르는 천장은 읽기 전용.
// "다시 계산": 고친 칸마다 setCeilingHeight로 새 원본을 만들고 previewModel(서버, 생성기)로 모델을 받는다.
//   성공 → updateSource(원본, 모델): 뷰어가 다시 올라오고 저장 버튼이 켜진다.
//   실패 → 생성기가 준 메시지를 이 자리에 보이고 아무것도 바꾸지 않는다(Review Focus 3).
// 범위(1.8~6 m) 밖이거나 숫자가 아니면 계산하지 않고 칸마다 안내한다.

export type CeilingEditorText = {
  title: string
  intro: string
  colRoom: string
  colFloor: string
  colHeight: string
  heightLabel: string
  followsRoof: string
  followsRoofHint: string
  range: string
  recalc: string
  recalculating: string
  recalcDone: string
  noChange: string
  invalid: string
  invalidCount: string
  failed: string
  noRooms: string
  changed: string
}

type Notice = { kind: 'idle' } | { kind: 'done' } | { kind: 'noChange' } | { kind: 'invalid'; count: number } | { kind: 'error'; message: string }

const fmt = (n: number) => n.toFixed(2)

/** 입력 글자를 천장고로 읽는다. 범위 밖이거나 숫자가 아니면 null. */
function parseHeight(raw: string): number | null {
  const text = raw.trim().replace(',', '.')
  if (!/^\d+(\.\d+)?$/.test(text)) return null
  const value = Number(text)
  return value >= CEILING_HEIGHT_MIN && value <= CEILING_HEIGHT_MAX ? value : null
}

export function CeilingEditor({ text, lang, levelNames }: { text: CeilingEditorText; lang: Lang; levelNames: string[] }) {
  const { source, updateSource, dirty } = useHouseEditor()
  const rooms = useMemo(() => ceilingRooms(source), [source])
  // 고치는 중인 글자(방 id → 글자). 다시 계산에 성공하면 비운다(새 원본의 값이 보인다).
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<Notice>({ kind: 'idle' })
  const [pending, startTransition] = useTransition()
  const baseId = useId()

  const levels = useMemo(() => {
    const byLevel = new Map<number, typeof rooms>()
    for (const room of rooms) byLevel.set(room.level, [...(byLevel.get(room.level) ?? []), room])
    return [...byLevel.entries()].sort(([a], [b]) => a - b)
  }, [rooms])

  const changes = rooms.flatMap((room) => {
    const raw = draft[room.id]
    if (raw === undefined || room.height === null) return []
    const value = parseHeight(raw)
    if (value !== null && Math.abs(value - room.height) < 0.00005) return []
    return [{ room, raw, value }]
  })
  const invalid = changes.filter((c) => c.value === null)

  function recalc() {
    if (pending) return
    if (invalid.length) {
      setNotice({ kind: 'invalid', count: invalid.length })
      document.getElementById(`${baseId}-${invalid[0].room.id}`)?.focus()
      return
    }
    if (!changes.length) {
      setNotice({ kind: 'noChange' })
      return
    }
    let next: Json = source
    try {
      for (const change of changes) next = setCeilingHeight(next, change.room.id, change.value as number)
    } catch (error) {
      setNotice({ kind: 'error', message: error instanceof Error ? error.message : String(error) })
      return
    }
    setNotice({ kind: 'idle' })
    startTransition(async () => {
      try {
        const result = await previewModel(next)
        if (result.ok) {
          updateSource(next, result.data)
          setDraft({})
          setNotice({ kind: 'done' })
        } else {
          setNotice({ kind: 'error', message: result.error.message })
        }
      } catch {
        setNotice({ kind: 'error', message: '' })
      }
    })
  }

  const statusText =
    pending ? text.recalculating
    // "저장해야 반영됩니다"는 저장하기 전까지만 보인다(저장하면 dirty가 꺼진다).
    : notice.kind === 'done' && dirty ? text.recalcDone
    : notice.kind === 'noChange' ? text.noChange
    : ''

  return (
    <details className="group rounded-[var(--r-panel)] border border-line bg-surface">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-[16px] py-2 font-semibold text-deep [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {text.title}
        {changes.length ? (
          <span className="ml-1 rounded-[var(--r-tag)] border border-[var(--line-control)] px-[5px] text-[11px] font-semibold text-muted">
            {changes.length} {text.changed}
          </span>
        ) : null}
      </summary>
      <div className="grid gap-3 border-t border-line px-[16px] pb-4 pt-3">
        <p className="m-0 text-[13px] leading-[1.5] text-muted">{text.intro}</p>
        {rooms.length === 0 ? <p className="m-0 text-muted">{text.noRooms}</p> : null}

        {levels.map(([level, list]) => (
          <div key={level} className="overflow-x-auto">
            <table className="w-full min-w-[320px] border-collapse text-[13px]">
              <caption className="pb-1 text-left text-[13px] font-semibold text-ink">{levelNames[level] ?? String(level)}</caption>
              <thead>
                <tr className="text-[11px] text-muted">
                  <th scope="col" className="border-b border-line px-[6px] py-2 text-left font-semibold">
                    {text.colRoom}
                  </th>
                  <th scope="col" className="w-[96px] border-b border-line px-[6px] py-2 text-right font-semibold">
                    {text.colFloor}
                  </th>
                  <th scope="col" className="w-[150px] border-b border-line px-[6px] py-2 text-right font-semibold">
                    {text.colHeight}
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((room) => {
                  // 원본은 한쪽 언어 이름만 있어도 된다. 다른 곳(pick)과 같이 다른 언어 → id 순으로 대체한다.
                  const name = (lang === 'en' ? room.name.en || room.name.ko : room.name.ko || room.name.en) || room.id
                  const inputId = `${baseId}-${room.id}`
                  const hintId = `${inputId}-hint`
                  const raw = draft[room.id]
                  const bad = raw !== undefined && parseHeight(raw) === null
                  return (
                    <tr key={room.id}>
                      <th scope="row" className="border-b border-line px-[6px] py-[6px] text-left font-normal">
                        {pickedText(room.name, lang, room.id)}
                      </th>
                      <td className="border-b border-line px-[6px] py-[6px] text-right font-[family-name:var(--mono)] tabular-nums">
                        {fmt(room.floorRl)}
                      </td>
                      <td className="border-b border-line px-[6px] py-[6px] text-right">
                        {room.height === null ? (
                          <span className="text-muted" title={text.followsRoofHint}>
                            {text.followsRoof}
                            <span className="sr-only"> — {text.followsRoofHint}</span>
                          </span>
                        ) : (
                          <>
                            <input
                              id={inputId}
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              aria-label={`${name} ${text.heightLabel}`}
                              aria-invalid={bad || undefined}
                              aria-describedby={bad ? hintId : undefined}
                              value={raw ?? fmt(room.height)}
                              readOnly={pending}
                              onChange={(event) => {
                                const value = event.target.value
                                setDraft((d) => ({ ...d, [room.id]: value }))
                                if (notice.kind !== 'idle') setNotice({ kind: 'idle' })
                              }}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') recalc()
                              }}
                              className="min-h-[44px] w-[96px] rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-2 text-right text-[16px] text-ink aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)] read-only:opacity-70"
                            />
                            {bad ? (
                              <span id={hintId} className="mt-1 block text-[12px] text-[var(--invalid)]">
                                <Icon name="alert" size={13} className="mr-1 inline align-[-2px]" />
                                {text.invalid}
                              </span>
                            ) : null}
                          </>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ))}

        {rooms.length ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={recalc}
              // 계산 중에도 포커스를 잃지 않게 disabled 대신 aria-disabled를 쓴다(recalc가 pending이면 무시한다).
              aria-disabled={pending || undefined}
              aria-describedby={`${baseId}-status`}
              className="inline-flex min-h-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] bg-deep px-[14px] font-semibold text-[var(--on-deep)] hover:brightness-[.92] active:translate-y-px aria-disabled:cursor-progress aria-disabled:opacity-70"
            >
              {pending ? text.recalculating : text.recalc}
            </button>
            <p id={`${baseId}-status`} role="status" className="m-0 text-[13px] text-muted">
              {statusText}
            </p>
          </div>
        ) : null}

        {notice.kind === 'invalid' || notice.kind === 'error' ? (
          <p
            role="alert"
            className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
          >
            <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
            <span>
              {notice.kind === 'invalid' ? (
                `${notice.count}${text.invalidCount}`
              ) : (
                <>
                  <span className="font-semibold">{text.failed}</span> {notice.message}
                </>
              )}
            </span>
          </p>
        ) : null}
      </div>
    </details>
  )
}
