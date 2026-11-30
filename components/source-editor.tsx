'use client'

import { useId, useMemo, useState, useTransition, type KeyboardEvent, type ReactNode } from 'react'
import { previewModel } from '@/lib/actions/houses'
import {
  EDIT_LIMITS,
  EXT_FINISHES,
  OPENING_KINDS,
  editableLevels,
  editableOpenings,
  editableRooms,
  setLevelExtFinish,
  setOpening,
  setRoomFloorRl,
  setRoomName,
  setRoomWet,
  type ExtFinish,
  type OpeningKind,
  type OpeningPatch,
} from '@/lib/houses/source-edit'
import type { Lang, Messages } from '@/lib/i18n'
import type { Json } from '@/lib/supabase/database.types'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'

// 방·개구부 수정(4단계 작업 E). HouseEditor의 sourcePanel 자리, 접힌 채로 시작한다.
// 층마다: 외벽 마감(도장하는 외벽/도장하지 않는 외벽), 방 표(이름 한국어·English, 바닥 RL, 욕실), 창·문 표(종류, 폭·높이·창대).
// 천장고 수정(ceiling-editor)과 같은 방식: 바꾼 칸을 모아 "다시 계산" 한 번 → previewModel(새 원본)
//   성공 → updateSource(원본, 모델): 뷰어가 다시 올라오고 저장 버튼이 켜진다.
//   실패 → 생성기가 준 메시지를 이 자리에 보이고 아무것도 바꾸지 않는다.
// 틀린 칸(숫자가 아님·범위 밖·빈 이름)이 있으면 계산하지 않고 칸마다 안내한다.
// 방 이름·창호 번호는 고객 도면에서 온 글자일 수 있다. React 글자로만 그린다.

export type SourceEditorText = Messages['sourceEdit']

type Notice = { kind: 'idle' } | { kind: 'done' } | { kind: 'noChange' } | { kind: 'invalid'; count: number } | { kind: 'error'; message: string }

type Range = { min: number; max: number }

/** 입력 글자를 숫자로 읽는다. 쉼표 소수점과 유니코드 빼기(−)도 받는다. 범위 밖이거나 숫자가 아니면 null. */
function parseNumber(raw: string, range: Range): number | null {
  const text = raw.trim().replace(',', '.').replace('−', '-')
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null
  const value = Number(text)
  return value >= range.min && value <= range.max ? value : null
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.00005
/** 입력칸의 처음 글자: 소수 둘째 자리까지(천장고 수정과 같게), 더 정밀한 값은 넷째 자리까지 그대로. */
const fmt = (n: number) => {
  const rounded = Math.round(n * 10_000) / 10_000
  return Number(rounded.toFixed(2)) === rounded ? rounded.toFixed(2) : String(rounded)
}
const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? values[key] : match))

// 칸 키. 방·창호 id는 고객 글자라 DOM id에는 쓰지 않고 목록 위치를 쓴다.
const key = (kind: 'r' | 'o' | 'l', id: string | number, field: string) => `${kind}\n${id}\n${field}`
const domId = (baseId: string, kind: 'r' | 'o', index: number, field: string) => `${baseId}-${kind}${index}-${field}`

/** 한 칸의 검사 결과. 바뀌지 않은 칸은 만들지 않는다. */
type FieldState = { domId: string; invalid: string | null }

const inputClass =
  'min-h-[44px] w-full rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-2 text-[16px] text-ink ' +
  'aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)] read-only:opacity-70'
const numberClass = `${inputClass} text-right font-[family-name:var(--mono)] tabular-nums`
const cellClass = 'border-b border-line px-[6px] py-[6px] align-top'
const headClass = 'border-b border-line px-[6px] py-2 text-left font-semibold'

export function SourceEditor({ text, lang }: { text: SourceEditorText; lang: Lang }) {
  const { source, updateSource, dirty } = useHouseEditor()
  const levels = useMemo(() => editableLevels(source), [source])
  const rooms = useMemo(() => editableRooms(source), [source])
  const openings = useMemo(() => editableOpenings(source), [source])
  // 고치는 중인 글자(칸 키 → 글자). 다시 계산에 성공하면 비운다(새 원본의 값이 보인다).
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<Notice>({ kind: 'idle' })
  const [pending, startTransition] = useTransition()
  const baseId = useId()
  const wetHintId = `${baseId}-wet-hint`
  const kindHintId = `${baseId}-kind-hint`

  const pick = (name: { ko: string; en: string }, fallback: string) =>
    (lang === 'en' ? name.en || name.ko : name.ko || name.en) || fallback
  const levelName = (level: number) => {
    const found = levels.find((l) => l.level === level)
    return found ? pick(found.name, String(level)) : String(level)
  }


  // 바뀐 칸과 적용할 수정. 칸 하나하나를 센다(이름 두 칸은 한 번의 setRoomName으로 적용).
  const plan = useMemo(() => {
    const fields = new Map<string, FieldState>()
    const edits: ((s: Json) => Json)[] = []

    for (const level of levels) {
      const raw = draft[key('l', level.level, 'ext')]
      if (raw === undefined || raw === level.extFinish) continue
      fields.set(key('l', level.level, 'ext'), { domId: `${baseId}-l${level.level}-ext`, invalid: null })
      edits.push((s) => setLevelExtFinish(s, level.level, raw as ExtFinish))
    }

    rooms.forEach((room, index) => {
      const koRaw = draft[key('r', room.id, 'ko')]
      const enRaw = draft[key('r', room.id, 'en')]
      const ko = (koRaw ?? room.name.ko).trim()
      const en = (enRaw ?? room.name.en).trim()
      const koChanged = koRaw !== undefined && koRaw.trim() !== room.name.ko.trim()
      const enChanged = enRaw !== undefined && enRaw.trim() !== room.name.en.trim()
      if (koChanged || enChanged) {
        const bad = (!ko && !en) || ko.length > EDIT_LIMITS.nameMax || en.length > EDIT_LIMITS.nameMax
        if (koChanged) fields.set(key('r', room.id, 'ko'), { domId: domId(baseId, 'r', index, 'ko'), invalid: bad ? text.invalidName : null })
        if (enChanged) fields.set(key('r', room.id, 'en'), { domId: domId(baseId, 'r', index, 'en'), invalid: bad ? text.invalidName : null })
        if (!bad) edits.push((s) => setRoomName(s, room.id, { ko, en }))
      }

      const rlRaw = draft[key('r', room.id, 'rl')]
      if (rlRaw !== undefined) {
        const value = parseNumber(rlRaw, EDIT_LIMITS.rl)
        if (value === null) fields.set(key('r', room.id, 'rl'), { domId: domId(baseId, 'r', index, 'rl'), invalid: text.invalidRl })
        else if (!same(value, room.rl)) {
          fields.set(key('r', room.id, 'rl'), { domId: domId(baseId, 'r', index, 'rl'), invalid: null })
          edits.push((s) => setRoomFloorRl(s, room.id, value))
        }
      }

      const wetRaw = draft[key('r', room.id, 'wet')]
      if (wetRaw !== undefined && (wetRaw === '1') !== room.wet) {
        fields.set(key('r', room.id, 'wet'), { domId: domId(baseId, 'r', index, 'wet'), invalid: null })
        edits.push((s) => setRoomWet(s, room.id, wetRaw === '1'))
      }
    })

    openings.forEach((opening, index) => {
      const patch: OpeningPatch = {}
      const sizes: [('w' | 'h' | 'sill'), Range, string][] = [
        ['w', EDIT_LIMITS.size, text.invalidSize],
        ['h', EDIT_LIMITS.size, text.invalidSize],
        ['sill', EDIT_LIMITS.sill, text.invalidSill],
      ]
      for (const [field, range, message] of sizes) {
        const raw = draft[key('o', opening.id, field)]
        if (raw === undefined) continue
        const value = parseNumber(raw, range)
        if (value === null) fields.set(key('o', opening.id, field), { domId: domId(baseId, 'o', index, field), invalid: message })
        else if (!same(value, opening[field])) {
          fields.set(key('o', opening.id, field), { domId: domId(baseId, 'o', index, field), invalid: null })
          patch[field] = value
        }
      }
      const kindRaw = draft[key('o', opening.id, 'kind')]
      if (kindRaw !== undefined && kindRaw !== opening.kind && (OPENING_KINDS as readonly string[]).includes(kindRaw)) {
        fields.set(key('o', opening.id, 'kind'), { domId: domId(baseId, 'o', index, 'kind'), invalid: null })
        patch.kind = kindRaw as OpeningKind
      }
      if (Object.keys(patch).length) edits.push((s) => setOpening(s, opening.id, patch))
    })

    const invalid = [...fields.values()].filter((f) => f.invalid !== null)
    return { fields, edits, invalid }
  }, [draft, levels, rooms, openings, baseId, text])

  function change(fieldKey: string, value: string) {
    setDraft((d) => ({ ...d, [fieldKey]: value }))
    if (notice.kind !== 'idle') setNotice({ kind: 'idle' })
  }

  function recalc() {
    if (pending) return
    if (plan.invalid.length) {
      setNotice({ kind: 'invalid', count: plan.invalid.length })
      document.getElementById(plan.invalid[0].domId)?.focus()
      return
    }
    if (!plan.edits.length) {
      setNotice({ kind: 'noChange' })
      return
    }
    let next: Json = source
    try {
      for (const edit of plan.edits) next = edit(next)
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

  /** 칸 아래의 안내(틀린 칸만). */
  function hint(fieldKey: string): { invalid: boolean; describedBy?: string; node: ReactNode } {
    const state = plan.fields.get(fieldKey)
    if (!state?.invalid) return { invalid: false, node: null }
    const hintId = `${state.domId}-hint`
    return {
      invalid: true,
      describedBy: hintId,
      node: (
        <span id={hintId} className="mt-1 block text-left text-[12px] font-normal leading-[1.4] text-[var(--invalid)]">
          <Icon name="alert" size={13} className="mr-1 inline align-[-2px]" />
          {state.invalid}
        </span>
      ),
    }
  }

  const onEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      recalc()
    }
  }

  const statusText =
    pending ? text.recalculating
    : notice.kind === 'done' && dirty ? text.recalcDone
    : notice.kind === 'noChange' ? text.noChange
    : ''

  const levelList = levels.length
    ? levels.map((l) => l.level)
    : [...new Set([...rooms.map((r) => r.level), ...openings.map((o) => o.level)])].sort((a, b) => a - b)
  const empty = !levels.length && !rooms.length && !openings.length

  return (
    <details className="group rounded-[var(--r-panel)] border border-line bg-surface">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 px-[16px] py-2 font-semibold text-deep [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {text.title}
        {plan.fields.size ? (
          <span className="ml-1 rounded-[var(--r-tag)] border border-[var(--line-control)] px-[5px] text-[11px] font-semibold text-muted">
            {plan.fields.size} {text.changed}
          </span>
        ) : null}
      </summary>

      <div className="grid gap-3 border-t border-line px-[16px] pb-4 pt-3 max-[430px]:px-[10px]">
        <p className="m-0 break-keep text-[13px] leading-[1.5] text-muted">{text.intro}</p>
        {empty ? (
          <p className="m-0 text-muted">{text.noData}</p>
        ) : (
          <>
            <ul className="m-0 grid list-none gap-1 p-0 text-[12px] leading-[1.45] text-muted">
              <li id={wetHintId} className="flex items-start gap-[6px] break-keep">
                <Icon name="info" size={14} className="mt-px" />
                {text.wetHint}
              </li>
              <li id={kindHintId} className="flex items-start gap-[6px] break-keep">
                <Icon name="info" size={14} className="mt-px" />
                {text.kindHint}
              </li>
            </ul>

            {/* 방 30개·창호 40개쯤이라 패널 안에서 스크롤한다(뷰어가 너무 멀어지지 않게). 안의 입력칸으로 키보드 스크롤이 된다. */}
            <div className="grid max-h-[min(66vh,760px)] gap-5 overflow-y-auto overscroll-contain rounded-[var(--r-chip)] border border-line bg-[var(--surface-white)] p-3 max-[430px]:p-2">
              {levelList.map((level) => {
                const info = levels.find((l) => l.level === level)
                const levelRooms = rooms.map((room, index) => ({ room, index })).filter((r) => r.room.level === level)
                const levelOpenings = openings.map((opening, index) => ({ opening, index })).filter((o) => o.opening.level === level)
                const name = levelName(level)
                const extKey = key('l', level, 'ext')
                const ext = (draft[extKey] ?? info?.extFinish ?? '') as ExtFinish | ''
                return (
                  <section key={level} aria-labelledby={`${baseId}-l${level}-title`} className="grid min-w-0 gap-3">
                    <h3 id={`${baseId}-l${level}-title`} className="m-0 border-b border-line pb-1 text-[14px] font-semibold text-deep">
                      {name}
                    </h3>

                    {info ? (
                      <fieldset className="m-0 grid min-w-0 gap-1 border-0 p-0">
                        <legend className="mb-1 p-0 text-[12px] font-semibold text-muted">{text.extTitle}</legend>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {EXT_FINISHES.map((finish) => (
                            <label key={finish} className="inline-flex min-h-[44px] cursor-pointer items-center gap-[9px] text-[13px] text-ink">
                              <input
                                type="radio"
                                id={finish === EXT_FINISHES[0] ? `${baseId}-l${level}-ext` : undefined}
                                name={`${baseId}-l${level}-ext`}
                                value={finish}
                                checked={ext === finish}
                                disabled={pending}
                                onChange={() => change(extKey, finish)}
                                className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
                              />
                              {finish === 'clad' ? text.extClad : text.extRender}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ) : null}

                    <div className="min-w-0 overflow-x-auto">
                      <table className="w-full min-w-[540px] border-collapse text-[13px]">
                        <caption className="pb-1 text-left text-[12px] font-semibold text-muted">
                          {text.roomsTitle} · {name}
                        </caption>
                        <thead>
                          <tr className="text-[11px] text-muted">
                            <th scope="col" className={headClass}>
                              {text.colName} ({text.nameKo})
                            </th>
                            <th scope="col" className={headClass}>
                              {text.colName} ({text.nameEn})
                            </th>
                            <th scope="col" className={`${headClass} w-[108px] text-right`}>
                              {text.colRl}
                            </th>
                            <th scope="col" className={`${headClass} w-[64px] text-center`}>
                              {text.colWet}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {levelRooms.length === 0 ? (
                            <tr>
                              <td colSpan={4} className={`${cellClass} text-muted`}>
                                {text.noRooms}
                              </td>
                            </tr>
                          ) : null}
                          {levelRooms.map(({ room, index }) => {
                            const label = pick(room.name, room.id)
                            const koKey = key('r', room.id, 'ko')
                            const enKey = key('r', room.id, 'en')
                            const rlKey = key('r', room.id, 'rl')
                            const wetKey = key('r', room.id, 'wet')
                            const koHint = hint(koKey)
                            const enHint = hint(enKey)
                            const rlHint = hint(rlKey)
                            const wet = draft[wetKey] !== undefined ? draft[wetKey] === '1' : room.wet
                            return (
                              <tr key={room.id}>
                                <td className={cellClass}>
                                  <input
                                    id={domId(baseId, 'r', index, 'ko')}
                                    type="text"
                                    lang="ko"
                                    autoComplete="off"
                                    maxLength={EDIT_LIMITS.nameMax + 20}
                                    aria-label={fill(text.nameKoLabel, { name: label })}
                                    aria-invalid={koHint.invalid || undefined}
                                    aria-describedby={koHint.describedBy}
                                    value={draft[koKey] ?? room.name.ko}
                                    readOnly={pending}
                                    onChange={(event) => change(koKey, event.target.value)}
                                    onKeyDown={onEnter}
                                    className={`${inputClass} min-w-[140px]`}
                                  />
                                  {koHint.node}
                                </td>
                                <td className={cellClass}>
                                  <input
                                    id={domId(baseId, 'r', index, 'en')}
                                    type="text"
                                    lang="en"
                                    autoComplete="off"
                                    maxLength={EDIT_LIMITS.nameMax + 20}
                                    aria-label={fill(text.nameEnLabel, { name: label })}
                                    aria-invalid={enHint.invalid || undefined}
                                    aria-describedby={enHint.describedBy}
                                    value={draft[enKey] ?? room.name.en}
                                    readOnly={pending}
                                    onChange={(event) => change(enKey, event.target.value)}
                                    onKeyDown={onEnter}
                                    className={`${inputClass} min-w-[140px]`}
                                  />
                                  {enHint.node}
                                </td>
                                <td className={`${cellClass} text-right`}>
                                  <input
                                    id={domId(baseId, 'r', index, 'rl')}
                                    type="text"
                                    inputMode="decimal"
                                    autoComplete="off"
                                    aria-label={fill(text.rlLabel, { name: label })}
                                    aria-invalid={rlHint.invalid || undefined}
                                    aria-describedby={rlHint.describedBy}
                                    value={draft[rlKey] ?? fmt(room.rl)}
                                    readOnly={pending}
                                    onChange={(event) => change(rlKey, event.target.value)}
                                    onKeyDown={onEnter}
                                    className={`${numberClass} w-[96px]`}
                                  />
                                  {rlHint.node}
                                </td>
                                <td className={`${cellClass} text-center`}>
                                  <label className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center">
                                    <input
                                      id={domId(baseId, 'r', index, 'wet')}
                                      type="checkbox"
                                      checked={wet}
                                      disabled={pending}
                                      aria-label={fill(text.wetLabel, { name: label })}
                                      aria-describedby={wetHintId}
                                      onChange={(event) => change(wetKey, event.currentTarget.checked ? '1' : '0')}
                                      className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
                                    />
                                  </label>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="min-w-0 overflow-x-auto">
                      <table className="w-full min-w-[480px] border-collapse text-[13px]">
                        <caption className="pb-1 text-left text-[12px] font-semibold text-muted">
                          {text.openingsTitle} · {name}
                        </caption>
                        <thead>
                          <tr className="text-[11px] text-muted">
                            <th scope="col" className={headClass}>
                              {text.colId}
                            </th>
                            <th scope="col" className={headClass}>
                              {text.colKind}
                            </th>
                            <th scope="col" className={`${headClass} w-[92px] text-right`}>
                              {text.colW}
                            </th>
                            <th scope="col" className={`${headClass} w-[92px] text-right`}>
                              {text.colH}
                            </th>
                            <th scope="col" className={`${headClass} w-[92px] text-right`}>
                              {text.colSill}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {levelOpenings.length === 0 ? (
                            <tr>
                              <td colSpan={5} className={`${cellClass} text-muted`}>
                                {text.noOpenings}
                              </td>
                            </tr>
                          ) : null}
                          {levelOpenings.map(({ opening, index }) => {
                            const kindKey = key('o', opening.id, 'kind')
                            const kind = draft[kindKey] ?? opening.kind ?? ''
                            return (
                              <tr key={opening.id}>
                                <th
                                  scope="row"
                                  className={`${cellClass} min-h-[44px] whitespace-nowrap text-left font-[family-name:var(--mono)] font-normal leading-[44px]`}
                                >
                                  {opening.id}
                                </th>
                                <td className={cellClass}>
                                  <select
                                    id={domId(baseId, 'o', index, 'kind')}
                                    aria-label={fill(text.kindLabel, { id: opening.id })}
                                    aria-describedby={kindHintId}
                                    value={kind}
                                    disabled={pending}
                                    onChange={(event) => change(kindKey, event.target.value)}
                                    className={`${inputClass} min-w-[124px] max-w-[220px] text-[15px]`}
                                  >
                                    {opening.kind === null ? (
                                      <option value="" disabled>
                                        {text.kindUnknown}
                                      </option>
                                    ) : null}
                                    {OPENING_KINDS.map((k) => (
                                      <option key={k} value={k}>
                                        {text.kinds[k]}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                {(
                                  [
                                    ['w', text.wLabel],
                                    ['h', text.hLabel],
                                    ['sill', text.sillLabel],
                                  ] as const
                                ).map(([field, labelTemplate]) => {
                                  const fieldKey = key('o', opening.id, field)
                                  const fieldHint = hint(fieldKey)
                                  return (
                                    <td key={field} className={`${cellClass} text-right`}>
                                      <input
                                        id={domId(baseId, 'o', index, field)}
                                        type="text"
                                        inputMode="decimal"
                                        autoComplete="off"
                                        aria-label={fill(labelTemplate, { id: opening.id })}
                                        aria-invalid={fieldHint.invalid || undefined}
                                        aria-describedby={fieldHint.describedBy}
                                        value={draft[fieldKey] ?? fmt(opening[field])}
                                        readOnly={pending}
                                        onChange={(event) => change(fieldKey, event.target.value)}
                                        onKeyDown={onEnter}
                                        className={`${numberClass} w-[80px]`}
                                      />
                                      {fieldHint.node}
                                    </td>
                                  )
                                })}
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )
              })}
            </div>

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

            {notice.kind === 'invalid' || notice.kind === 'error' ? (
              <p
                role="alert"
                className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
              >
                <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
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
          </>
        )}
      </div>
    </details>
  )
}
