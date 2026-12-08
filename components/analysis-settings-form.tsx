'use client'

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from 'react'
import { updateDefaultBudget } from '@/lib/actions/analysis-settings'
import type { Messages } from '@/lib/i18n'
import { Icon } from './icons'
import { checkBudget } from './upload-form-check'

// 분석 설정의 기본 금액 상한(5단계 작업 7). 값을 보여 주고, 관리자는 "수정"을 눌러 고친다.
// - 보통은 값만 보인다(읽기). "수정"을 누르면 그 자리에 입력칸과 저장·취소가 나온다.
// - 직원에게는 "수정" 버튼이 없고 관리자만 바꿀 수 있다는 안내가 보인다(서버와 DB도 역할을 다시 확인한다).
// - 결과는 글자로 알린다(role="status" / role="alert"). 저장에 실패하면 적던 값을 지우지 않는다.
// - 포커스: 수정을 누르면 입력칸으로, 저장·취소 뒤에는 "수정" 버튼으로 돌아간다.

export type AnalysisSettingsText = Messages['settings']

type Notice = { kind: 'status' | 'error'; message: string } | null

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`

/** 입력칸에 넣을 글자: 12, 12.5 → "12", "12.50" */
function draftOf(usd: number): string {
  return Number.isInteger(usd) ? String(usd) : usd.toFixed(2)
}

export function AnalysisSettingsForm({
  initialUsd,
  editable,
  locale,
  text,
}: {
  initialUsd: number
  editable: boolean
  locale: string
  text: AnalysisSettingsText
}) {
  const [value, setValue] = useState(initialUsd)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => draftOf(initialUsd))
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [pending, startTransition] = useTransition()
  const editRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  // 다음 그리기 뒤에 "수정" 버튼으로 포커스를 돌려준다(버튼은 읽기 모양으로 돌아온 뒤에야 생긴다).
  const focusEdit = useRef(false)
  const id = useId()
  const ids = { label: `${id}-label`, hint: `${id}-hint`, input: `${id}-input`, range: `${id}-range`, error: `${id}-error` }

  const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })

  // 서버가 거절했을 때 입력칸으로 포커스를 돌려준다(저장 중에는 입력칸이 꺼져 있어, 켜진 뒤의 그리기까지 기다린다).
  const focusInput = useRef(false)

  useEffect(() => {
    if (focusEdit.current && !editing) {
      editRef.current?.focus()
      focusEdit.current = false
    }
    const input = inputRef.current
    if (focusInput.current && input && !input.disabled) {
      input.focus()
      focusInput.current = false
    }
  })

  function startEdit() {
    setDraft(draftOf(value))
    setFieldError(null)
    setNotice(null)
    setEditing(true)
  }

  // 수정을 누르면 입력칸의 값을 통째로 골라 바로 고쳐 적을 수 있게 한다(실패 뒤 돌아온 포커스에서는 고르지 않는다).
  // 누른 "수정" 버튼은 사라진다. select()만으로는 포커스를 주지 않는 브라우저가 있어 먼저 focus()한다.
  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function cancel() {
    focusEdit.current = true
    setFieldError(null)
    setEditing(false)
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (pending) return
    const checked = checkBudget(draft)
    if (!checked.ok) {
      setFieldError(checked.problem === 'range' ? text.budgetRangeError : text.budgetInvalid)
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setNotice(null)
    startTransition(async () => {
      try {
        const result = await updateDefaultBudget(checked.value)
        if (result.ok) {
          focusEdit.current = true
          setValue(result.data.defaultBudgetUsd)
          setEditing(false)
          setNotice({ kind: 'status', message: text.saved })
        } else {
          focusInput.current = true
          if (result.error.fields?.includes('budgetUsd')) setFieldError(result.error.message)
          else setNotice({ kind: 'error', message: result.error.message })
        }
      } catch {
        focusInput.current = true
        setNotice({ kind: 'error', message: text.saveFailed })
      }
    })
  }

  return (
    <div className="grid gap-3" aria-busy={pending}>
      {editing ? (
        <form onSubmit={save} noValidate className="grid gap-[6px]">
          <label htmlFor={ids.input} className="text-[13px] font-semibold text-deep">
            {text.budgetLabel}
          </label>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="relative w-[140px]">
              <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">
                $
              </span>
              <input
                ref={inputRef}
                id={ids.input}
                name="budget"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                disabled={pending}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  if (fieldError) setFieldError(null)
                }}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={[ids.range, ids.hint, fieldError ? ids.error : ''].filter(Boolean).join(' ')}
                className="block min-h-[44px] w-full rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] pr-3 pl-6 font-[family-name:var(--mono)] text-[16px] text-ink disabled:opacity-55 aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)]"
              />
            </div>
            <span id={ids.range} className="text-[13px] text-muted">
              {text.budgetRange}
            </span>
          </div>
          {fieldError ? (
            <p id={ids.error} className="m-0 flex items-start gap-[6px] text-[13px] leading-[1.45] text-ink">
              <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
              <span>
                <span className="sr-only">{text.errorLabel}: </span>
                {fieldError}
              </span>
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="submit" disabled={pending} className={primary}>
              {pending ? text.saving : text.save}
            </button>
            <button type="button" onClick={cancel} disabled={pending} className={secondary}>
              {text.cancel}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <dl className="m-0 grid gap-1">
            <dt id={ids.label} className="text-[13px] font-semibold text-deep">
              {text.budgetLabel}
            </dt>
            <dd className="m-0 font-[family-name:var(--mono)] text-[24px] leading-[1.2] text-ink">{usd.format(value)}</dd>
          </dl>
          {editable ? (
            <button ref={editRef} type="button" onClick={startEdit} aria-describedby={ids.label} className={secondary}>
              <Icon name="draft" size={15} />
              {text.edit}
            </button>
          ) : null}
        </div>
      )}

      <p id={ids.hint} className="m-0 max-w-[68ch] text-[13px] leading-[1.5] text-muted">
        {text.budgetHint}
      </p>

      {editable ? null : (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-[1.45]">
          <Icon name="info" size={16} className="mt-px text-muted" />
          <span>{text.readOnly}</span>
        </p>
      )}

      {/* 결과는 글자로 알린다(색만으로 전하지 않는다). */}
      <p role="status" className="m-0 min-h-[20px] text-[13px] font-semibold text-deep">
        {notice?.kind === 'status' ? notice.message : ''}
      </p>
      {notice?.kind === 'error' ? (
        <p role="alert" className="m-0 flex items-start gap-2 text-[13px]">
          <Icon name="alert" size={16} className="mt-px text-[var(--invalid)]" />
          {notice.message}
        </p>
      ) : null}
    </div>
  )
}
