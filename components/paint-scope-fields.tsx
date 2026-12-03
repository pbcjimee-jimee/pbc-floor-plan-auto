'use client'

import { useEffect, useId, useRef, type RefObject } from 'react'
import { CAT_UNIT, SCOPE_TREE, type PaintCat, type ScopeGroup } from '@/lib/houses/paint-scope'
import type { Messages } from '@/lib/i18n'
import { amountState, groupCats, groupEntries, groupState, toggleCat, toggleGroup, type ScopeAmount } from './paint-scope-fields-state'

// 도장 범위 체크박스 묶음. 업로드 화면(upload-form.tsx)과 집 화면의 "도장 범위" 패널(paint-scope-panel.tsx)이 함께 쓴다.
// SCOPE_TREE 그대로: 실내(천장 · 벽 · [실내 목부]), 외부([외벽] · 이브스 · 페이샤 · 거터 · 다운파이프 · [외부 목부]).
// 묶음마다 fieldset·legend, 묶음 체크박스는 legend 안에 있다. 안의 항목이 일부만 켜지면 섞임 상태
// (indeterminate + aria-checked="mixed")이고, 누르면 전부 켜거나(일부·없음일 때) 전부 끈다(전부일 때).
// 상태는 체크 표시 모양과 "n개 중 m개" 글자로도 보인다(색만으로 전하지 않는다). 켜고 끄는 논리는 paint-scope-fields-state.ts.

export type PaintScopeFieldsText = Messages['paintScope']

const fieldBox = 'h-[20px] w-[20px] flex-none accent-[var(--deep)]'
const rowLabel =
  'grid min-h-[44px] cursor-pointer grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-x-[9px] py-[2px] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55'

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

/** 섞임 상태를 DOM의 indeterminate로도 알린다(React에는 속성이 없다). */
function GroupBox({
  state,
  disabled,
  onToggle,
  inputRef,
}: {
  state: 'all' | 'some' | 'none'
  disabled?: boolean
  onToggle(): void
  inputRef?: RefObject<HTMLInputElement | null>
}) {
  const own = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (own.current) own.current.indeterminate = state === 'some'
  }, [state])
  return (
    <input
      ref={(node) => {
        own.current = node
        if (inputRef) inputRef.current = node
      }}
      type="checkbox"
      checked={state === 'all'}
      aria-checked={state === 'some' ? 'mixed' : undefined}
      disabled={disabled}
      onChange={onToggle}
      className={fieldBox}
    />
  )
}

export function PaintScopeFields({
  value,
  onChange,
  text,
  legend,
  legendHidden,
  hint,
  disabled,
  amounts,
  describedBy,
  locale = 'en-AU',
  firstInputRef,
}: {
  value: readonly PaintCat[]
  /** 고친 범위(PAINT_CATS 순서로 정리된 배열) */
  onChange(next: PaintCat[]): void
  text: PaintScopeFieldsText
  /** 바깥 묶음의 이름 */
  legend: string
  /** 이름을 화면에서 숨긴다(화면 읽기는 읽는다). 패널처럼 제목이 따로 보일 때. */
  legendHidden?: boolean
  /** 이름 아래 안내 글(바깥 묶음의 설명으로도 읽힌다) */
  hint?: string
  disabled?: boolean
  /** 항목 옆 수량. 없으면 수량을 보이지 않는다(업로드 화면). */
  amounts?: Record<PaintCat, ScopeAmount>
  /** 바깥 묶음을 설명하는 다른 요소(오류 글 등)의 id */
  describedBy?: string
  locale?: string
  /** 첫 체크박스(실내 묶음). 오류 때 포커스를 옮길 곳. */
  firstInputRef?: RefObject<HTMLInputElement | null>
}) {
  const id = useId()
  const hintId = `${id}-hint`
  const number = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const describedByIds = [hint ? hintId : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined

  function amountText(cat: PaintCat): { text: string; missing: boolean } | null {
    const amount = amounts?.[cat]
    if (!amount) return null
    // 0이면 왜 0인지 글자로: 모두 제외했다(excluded) / 도면에서 찾지 못했다(notFound).
    const state = amountState(amount)
    if (state === 'excluded') return { text: `0 · ${text.excluded}`, missing: true }
    if (state === 'notFound') return { text: `0 · ${text.notFound}`, missing: true }
    const unit = text.units[CAT_UNIT[cat]]
    const count = amount.count ? ` · ${fill(text.count, { n: amount.count })}` : ''
    return { text: `${number.format(amount.qty)} ${unit}${count}`, missing: false }
  }

  function renderGroup(group: ScopeGroup, depth: number, inputRef?: RefObject<HTMLInputElement | null>) {
    const cats = groupCats(group)
    const chosen = cats.filter((c) => value.includes(c)).length
    return (
      <fieldset
        key={group.id}
        className={
          'm-0 min-w-0 ' +
          (depth === 0
            ? 'rounded-[var(--r-panel)] border border-line bg-[var(--surface-white)] px-3 pb-2'
            : 'border-0 border-l-2 border-line py-0 pr-0 pl-3')
        }
      >
        <legend className="float-left w-full p-0">
          <label className={`${rowLabel} font-semibold text-ink`}>
            <GroupBox
              state={groupState(group, value)}
              disabled={disabled}
              onToggle={() => onChange(toggleGroup(value, group))}
              inputRef={inputRef}
            />
            <span className="min-w-0">{text.groups[group.id]}</span>
            <span className="text-right text-[12px] font-normal text-muted">
              {fill(text.chosen, { n: chosen, total: cats.length })}
            </span>
          </label>
        </legend>
        <ul className="clear-left m-0 grid list-none gap-0 p-0">
          {groupEntries(group).map((entry) => {
            if (entry.kind === 'group') return <li key={entry.group.id}>{renderGroup(entry.group, depth + 1)}</li>
            const { cat } = entry
            const amount = amountText(cat)
            return (
              <li key={cat}>
                <label className={rowLabel}>
                  <input
                    type="checkbox"
                    checked={value.includes(cat)}
                    disabled={disabled}
                    onChange={(event) => onChange(toggleCat(value, cat, event.currentTarget.checked))}
                    className={fieldBox}
                  />
                  <span className="min-w-0 break-words">{text.cats[cat]}</span>
                  {amount ? (
                    <span
                      className={
                        'text-right text-[12px] ' +
                        (amount.missing ? 'text-muted' : 'font-[family-name:var(--mono)] text-ink tabular-nums')
                      }
                    >
                      {amount.text}
                    </span>
                  ) : (
                    <span />
                  )}
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>
    )
  }

  return (
    <fieldset disabled={disabled} aria-describedby={describedByIds} className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className={legendHidden ? 'sr-only' : 'mb-1 p-0 text-[13px] font-semibold text-deep'}>{legend}</legend>
      {hint ? (
        <p id={hintId} className="m-0 max-w-[70ch] text-[13px] leading-[1.5] text-muted">
          {hint}
        </p>
      ) : null}
      <div className="grid items-start gap-3 min-[760px]:grid-cols-2">
        {SCOPE_TREE.map((group, index) => renderGroup(group, 0, index === 0 ? firstInputRef : undefined))}
      </div>
    </fieldset>
  )
}
