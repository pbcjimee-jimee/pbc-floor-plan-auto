'use client'

import { useId, useMemo, useRef, useState, useTransition } from 'react'
import { previewModel } from '@/lib/actions/houses'
import { ledgerTotals } from '@/lib/houses/ledger'
import { PAINT_CATS, scopeOf, type PaintCat } from '@/lib/houses/paint-scope'
import { EXT_MATERIALS, extMaterialLevels, setExtFinish, type ExtMaterial } from '@/lib/houses/source-edit'
import type { Lang, Messages } from '@/lib/i18n'
import type { Json } from '@/lib/supabase/database.types'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'
import { PaintScopeFields } from './paint-scope-fields'
import { materialChange, paintNoteFor, scopeAmounts, scopeEstimate, type MaterialChoice } from './paint-scope-fields-state'

// 집 화면의 "도장 범위" 패널(계획 2026-12-04 작업 4).
// 1) 범위: 지금 범위는 scopeOf(estimate)(범위가 없는 예전 집은 예전 5개). 바꾸면 updateEstimate로 뷰어에도 넣고
//    3D의 "도장면"을 켠다. 저장은 화면 위 "저장" 버튼이 한다.
//    저장된 설정에 scope가 없는 집에서 예전 5개로 돌아오면 scope 칸을 뺀다(scopeEstimate). 그래야 저장 버튼이 꺼진다.
//    항목 옆 수량은 범위를 전부로 놓은 장부 합계(고르지 않은 항목도 보여야 고를 수 있다).
// 2) 층별 외벽 재료: setExtFinish → previewModel(서버, 생성기) → updateSource(원본, 모델). 천장고 수정과 같은 흐름이다.
//    실패하면 고르기 전 값으로 되돌리고(원본을 바꾸지 않는다) 이유를 글자로 알린다.
//    계산 중에 그 층의 선택칸을 또 바꾸면(방향키) 마지막 값을 기억했다가 계산이 끝난 뒤 그 값으로 다시 계산한다(materialChange).
//    층마다 도면의 도장 표기(extPaint, 고칠 수 없는 참고 값)를 글자로 보이고, 재료·표기·범위가 어긋나면 안내한다(paintNoteFor).

export type PaintScopePanelText = Messages['scopePanel']

type Notice = { kind: 'idle' } | { kind: 'done' } | { kind: 'error'; message: string }

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

export function PaintScopePanel({
  text,
  scopeText,
  lang,
  levelNames,
}: {
  text: PaintScopePanelText
  scopeText: Messages['paintScope']
  lang: Lang
  levelNames: string[]
}) {
  const { estimate, model, source, updateEstimate, updateSource, viewer, dirty } = useHouseEditor()
  // 저장된 도장 설정에 scope가 있는가. 바꾼 것이 없을 때(dirty가 아닐 때)의 estimate가 곧 저장된 값이므로 그때 맞춘다
  // (처음 연 값 → 저장한 뒤의 값). scope를 넣어 저장한 뒤 예전 5개로 돌아와도 scope를 적어야 저장된 범위가 바뀐다.
  const hasScopeNow = estimate.scope !== undefined
  const [savedHasScope, setSavedHasScope] = useState(hasScopeNow)
  if (!dirty && savedHasScope !== hasScopeNow) setSavedHasScope(hasScopeNow)
  const scope = scopeOf(estimate)
  const amounts = useMemo(() => scopeAmounts(model, estimate), [model, estimate])
  const totals = useMemo(() => ledgerTotals(model, estimate), [model, estimate])
  const levels = useMemo(() => extMaterialLevels(source), [source])
  // 다시 계산 중인 층과 고른 재료(그동안 선택칸에 보인다). 실패하면 지우므로 원본 값으로 돌아간다.
  const [choosing, setChoosing] = useState<MaterialChoice | null>(null)
  // 계산 중에 그 층에서 마지막으로 고른 값. 지금 계산이 끝나면 이 값으로 이어서 계산한다.
  const queued = useRef<MaterialChoice | null>(null)
  const [notice, setNotice] = useState<Notice>({ kind: 'idle' })
  const [pending, startTransition] = useTransition()
  const baseId = useId()
  const locale = lang === 'en' ? 'en-AU' : 'ko-KR'
  const number = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  function changeScope(next: PaintCat[]) {
    updateEstimate(scopeEstimate(estimate, next, savedHasScope))
    viewer.current?.setView({ paint: true })
  }

  function changeMaterial(level: number, finish: ExtMaterial) {
    const choice = { level, finish }
    const action = materialChange(pending, choosing, choice)
    if (action === 'ignore') return
    if (action === 'queue') {
      queued.current = choice
      setChoosing(choice)
      return
    }
    if (setExtFinish(source, level, finish) === source) return
    setChoosing(choice)
    setNotice({ kind: 'idle' })
    startTransition(async () => {
      // 이어서 계산할 때는 방금 적용한 원본에서 바꾼다(화면의 source는 아직 이전 값일 수 있다).
      let current: Json = source
      let next: MaterialChoice | null = choice
      try {
        while (next) {
          queued.current = null
          const changed: Json = setExtFinish(current, next.level, next.finish)
          if (changed !== current) {
            const result = await previewModel(changed)
            if (!result.ok) {
              setNotice({ kind: 'error', message: result.error.message })
              return
            }
            updateSource(changed, result.data)
            current = changed
            setNotice({ kind: 'done' })
          }
          next = queued.current
        }
      } catch {
        setNotice({ kind: 'error', message: '' })
      } finally {
        queued.current = null
        setChoosing(null)
      }
    })
  }

  const levelName = (level: number) => levelNames[level] ?? String(level)
  const statusText = pending ? text.recalculating : notice.kind === 'done' && dirty ? text.recalcDone : ''

  return (
    <details className="group rounded-[var(--r-panel)] border border-line bg-surface">
      <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 px-[16px] py-2 font-semibold text-deep [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        {text.title}
        <span className="rounded-[var(--r-tag)] border border-[var(--line-control)] px-[5px] text-[11px] font-semibold text-muted">
          {fill(scopeText.chosen, { n: scope.length, total: PAINT_CATS.length })}
        </span>
      </summary>
      <div className="grid gap-4 border-t border-line px-[16px] pb-4 pt-3 max-[430px]:px-[10px]">
        <p className="m-0 max-w-[80ch] text-[13px] leading-[1.5] text-muted">{text.intro}</p>

        <PaintScopeFields
          value={scope}
          onChange={changeScope}
          text={scopeText}
          legend={text.legend}
          legendHidden
          amounts={amounts}
          locale={locale}
        />

        <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          <span className="font-semibold text-deep">{text.totalLabel}</span>
          <span className="font-[family-name:var(--mono)] tabular-nums">{fill(text.totalArea, { n: number.format(totals.areaM2) })}</span>
          <span className="font-[family-name:var(--mono)] tabular-nums">{fill(text.totalLength, { n: number.format(totals.lengthM) })}</span>
        </p>

        <section aria-labelledby={`${baseId}-material`} className="grid gap-2 border-t border-line pt-3">
          <h3 id={`${baseId}-material`} className="m-0 text-[13px] font-semibold text-deep">
            {text.materialTitle}
          </h3>
          <p className="m-0 max-w-[80ch] text-[13px] leading-[1.5] text-muted">{text.materialIntro}</p>
          {levels.length === 0 ? <p className="m-0 text-[13px] text-muted">{text.noLevels}</p> : null}
          <ul className="m-0 grid list-none gap-2 p-0">
            {levels.map((level) => {
              const selectId = `${baseId}-level-${level.level}`
              const noteId = `${selectId}-note`
              const markId = `${selectId}-mark`
              const paintNoteId = `${selectId}-paint-note`
              const mark = level.paint === true ? text.marks.painted : level.paint === false ? text.marks.unpainted : text.marks.none
              // 안내는 저장된 원본의 재료로 고른다(다시 계산 중에 고른 재료는 아직 원본에 없다).
              const paintNote = paintNoteFor(level.extFinish, level.paint, scope)
              const shown = choosing?.level === level.level ? choosing.finish : level.extFinish
              const byList = level.by
                .map((b) => `${b.side} ${b.finish ? text.materials[b.finish] : text.materialUnknown}`)
                .join(', ')
              return (
                <li key={level.level} className="grid gap-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <label htmlFor={selectId} className="min-w-[120px] text-[13px] font-semibold text-ink">
                      <span aria-hidden="true">{levelName(level.level)}</span>
                      <span className="sr-only">{fill(text.materialLabel, { level: levelName(level.level) })}</span>
                    </label>
                    <select
                      id={selectId}
                      value={shown ?? ''}
                      // 계산 중에는 다른 층을 고칠 수 없다(바꾸기를 무시한다). 계산 중인 층은 마지막 값을 기억해 이어서 계산한다.
                      // 포커스는 잃지 않게 disabled 대신 aria-disabled를 쓴다.
                      aria-disabled={pending || undefined}
                      aria-describedby={[markId, paintNote ? paintNoteId : '', level.by.length ? noteId : '', `${baseId}-status`]
                        .filter(Boolean)
                        .join(' ')}
                      onChange={(event) => {
                        const finish = event.currentTarget.value
                        if ((EXT_MATERIALS as readonly string[]).includes(finish)) changeMaterial(level.level, finish as ExtMaterial)
                      }}
                      className="min-h-[44px] min-w-[200px] rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-2 text-[16px] text-ink aria-disabled:cursor-progress aria-disabled:opacity-70"
                    >
                      {shown === null ? (
                        <option value="" disabled>
                          {text.materialUnknown}
                        </option>
                      ) : null}
                      {EXT_MATERIALS.map((finish) => (
                        <option key={finish} value={finish}>
                          {text.materials[finish]}
                        </option>
                      ))}
                    </select>
                    <p id={markId} className="m-0 text-[13px] text-ink">
                      <span className="text-muted">{text.markLabel}: </span>
                      {mark}
                    </p>
                  </div>
                  {paintNote ? (
                    <p id={paintNoteId} className="m-0 flex items-start gap-[6px] text-[12px] leading-[1.45] text-ink">
                      <Icon name="alert" size={14} className="mt-[2px] flex-none text-[var(--orange)]" />
                      <span>{text.paintNotes[paintNote]}</span>
                    </p>
                  ) : null}
                  {level.by.length ? (
                    <p id={noteId} className="m-0 flex items-start gap-[6px] text-[12px] leading-[1.45] text-ink">
                      <Icon name="info" size={14} className="mt-[2px] flex-none text-deep" />
                      <span>{fill(text.bySide, { list: byList })}</span>
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <p id={`${baseId}-status`} role="status" className="m-0 min-h-[1lh] text-[13px] text-muted">
            {statusText}
          </p>
          {notice.kind === 'error' ? (
            <p
              role="alert"
              className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
            >
              <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
              <span>
                <span className="font-semibold">{text.failed}</span> {notice.message}
              </span>
            </p>
          ) : null}
        </section>
      </div>
    </details>
  )
}
