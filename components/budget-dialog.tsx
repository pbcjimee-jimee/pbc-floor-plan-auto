'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { finishAnalysis, resumeAnalysis, type AnalysisView } from '@/lib/actions/analyses'
import { MAX_BUDGET_USD } from '@/lib/analysis/limits'
import { budgetFloorUsd, checkNewBudget, isBudgetPause, suggestBudgetUsd } from '@/lib/analysis/progress-view'
import type { Messages } from '@/lib/i18n'
import { Icon } from './icons'

// 금액 상한에 닿아 멈춘 분석의 선택 창(5단계 작업 7). 진행 화면(AnalysisProgress)이 연다.
// 고를 수 있는 것은 둘이다.
//   1) 상한을 올려 계속 진행  → resumeAnalysis: 분석이 멈춘 곳에서 이어 간다(금액이 더 든다).
//   2) 현재까지 진행한 결과로 마무리 → finishAnalysis: 지금까지의 결과로 집 초안을 만든다(금액은 더 들지 않는다).
//      결과가 덜 돼 집을 만들 수 없으면 멈춘 상태로 돌아오고 이유를 창 안에 보인다(1번을 다시 고를 수 있다).
// "나중에 정하기"나 Esc로 닫으면 아무 일도 하지 않는다. 진행 화면의 버튼으로 다시 열 수 있다.
//
// - <dialog>.showModal()이 포커스를 창 안에 가둔다. 금액이 드는 선택이라 처음 포커스는 버튼이 아닌 제목에 둔다
//   (창이 저절로 열렸을 때 Enter를 눌러 바로 금액이 나가지 않게).
// - 처리 중에는 버튼을 끄고 Esc로 닫히지 않게 한다. 결과는 글자로 알린다(role="status" / role="alert").
// - 실패하면 포커스를 그 알림(또는 고칠 입력칸)으로 옮긴다. 버튼이 꺼지면서 포커스를 잃기 때문이다.
// - 행의 error는 에이전트·생성기에서 온 글자일 수 있다. React 글자로만 그린다.

export type BudgetDialogText = Messages['analysis']['progress']['budget']

type Failure = { title?: string; message: string; hint?: string }

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const optionBox = 'grid gap-2 rounded-[var(--r-button)] border border-line bg-[var(--surface-white)] px-[14px] py-3'
const alertBox =
  'flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45] text-ink'

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

export function BudgetDialog({
  view,
  open,
  locale,
  text,
  onView,
  onResolved,
  onClose,
}: {
  view: AnalysisView
  open: boolean
  locale: string
  text: BudgetDialogText
  /** 아직 멈춘 상태인 새 상태(현재까지 결과로 마무리하지 못해 이유가 적혔다). */
  onView: (view: AnalysisView) => void
  /** 고른 일이 끝나 더는 멈춘 상태가 아니다(이어 감 또는 완료). 진행 화면이 이 창을 없애고 포커스를 옮긴다. */
  onResolved: (view: AnalysisView) => void
  /** 고르지 않고 창을 닫았다("나중에 정하기", Esc). */
  onClose: () => void
}) {
  const suggested = suggestBudgetUsd(view)
  const [budget, setBudget] = useState(suggested === null ? '' : String(suggested))
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [pending, setPending] = useState<'resume' | 'finish' | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const failureRef = useRef<HTMLDivElement>(null)
  const id = useId()
  const ids = {
    title: `${id}-title`,
    intro: `${id}-intro`,
    resume: `${id}-resume`,
    finish: `${id}-finish`,
    input: `${id}-budget`,
    range: `${id}-range`,
    error: `${id}-error`,
  }

  const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
  const money = { cost: usd.format(view.costUsd), budget: usd.format(view.budgetUsd), min: usd.format(budgetFloorUsd(view)), max: usd.format(MAX_BUDGET_USD) }
  const busy = pending !== null

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
      titleRef.current?.focus()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  // 실패 알림이 그려진 뒤 포커스를 그리로 옮긴다(입력칸 오류는 입력칸으로).
  useEffect(() => {
    if (fieldError) inputRef.current?.focus()
    else if (failure) failureRef.current?.focus()
  }, [fieldError, failure])

  /** 새 상태를 알린다. 더는 멈춘 상태가 아니면 true(진행 화면이 이 창을 없앤다). */
  function settle(next: AnalysisView): boolean {
    if (isBudgetPause(next)) {
      onView(next)
      return false
    }
    onResolved(next)
    return true
  }

  async function resume(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const checked = checkNewBudget(budget, view)
    if (!checked.ok) {
      setFailure(null)
      setFieldError(
        checked.problem === 'low' ? fill(text.budgetLow, money) : checked.problem === 'high' ? fill(text.budgetHigh, money) : text.budgetInvalid,
      )
      inputRef.current?.focus()
      return
    }
    setFieldError(null)
    setFailure(null)
    setPending('resume')
    try {
      const result = await resumeAnalysis(view.id, checked.value)
      if (result.ok) {
        // 다른 요청이 먼저 바꿨어도 지금 상태를 그대로 받는다. 아직 멈춰 있으면 창을 둔다.
        if (!settle(result.data)) setFailure({ message: text.failed })
      } else if (result.error.fields?.includes('budgetUsd')) setFieldError(result.error.message)
      else setFailure({ message: result.error.message })
    } catch {
      setFailure({ message: text.failed })
    } finally {
      setPending(null)
    }
  }

  async function finish() {
    if (busy) return
    setFieldError(null)
    setFailure(null)
    setPending('finish')
    try {
      const result = await finishAnalysis(view.id)
      if (!result.ok) setFailure({ message: result.error.message })
      // 멈춘 상태로 돌아왔다: 지금까지의 결과로는 집을 만들 수 없다(이유는 행의 error).
      else if (!settle(result.data)) setFailure({ title: text.finishFailedTitle, message: result.data.error ?? '', hint: text.finishFailedHint })
    } catch {
      setFailure({ message: text.failed })
    } finally {
      setPending(null)
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={ids.title}
      aria-describedby={ids.intro}
      onClose={onClose}
      // 처리 중에는 Esc로 닫지 않는다(결과를 놓치지 않게).
      onCancel={(event) => {
        if (busy) event.preventDefault()
      }}
      className="m-auto max-h-[calc(100dvh-24px)] w-[min(560px,calc(100vw-24px))] overflow-y-auto rounded-[var(--r-panel)] border border-line bg-surface p-0 text-left text-ink backdrop:bg-black/40"
    >
      <div className="grid gap-3 px-[18px] py-[18px] max-[430px]:px-3">
        <div className="grid gap-2">
          <h2 id={ids.title} ref={titleRef} tabIndex={-1} className="m-0 flex items-center gap-2 text-[18px] font-semibold text-deep">
            <Icon name="stop" size={18} />
            {text.title}
          </h2>
          <p id={ids.intro} className="m-0 text-[14px] leading-[1.5]">
            {fill(text.intro, money)}
          </p>
        </div>

        {/* 선택 1: 상한을 올려 계속 진행 */}
        <form onSubmit={(event) => void resume(event)} noValidate aria-labelledby={ids.resume} className={optionBox}>
          <h3 id={ids.resume} className="m-0 text-[15px] font-semibold text-deep">
            {text.continueTitle}
          </h3>
          {suggested === null ? (
            <p className="m-0 flex items-start gap-2 text-[13px] leading-[1.5]">
              <Icon name="info" size={16} className="mt-px text-deep" />
              <span>{fill(text.atMax, money)}</span>
            </p>
          ) : (
            <>
              <p className="m-0 text-[13px] leading-[1.5] text-muted">{text.continueHint}</p>
              <div className="grid gap-[6px]">
                <label htmlFor={ids.input} className="text-[13px] font-semibold text-deep">
                  {text.newBudgetLabel}
                </label>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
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
                      disabled={busy}
                      value={budget}
                      onChange={(event) => {
                        setBudget(event.target.value)
                        if (fieldError) setFieldError(null)
                      }}
                      aria-invalid={fieldError ? true : undefined}
                      aria-describedby={[ids.range, fieldError ? ids.error : ''].filter(Boolean).join(' ')}
                      className="block min-h-[44px] w-full rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] pr-3 pl-6 font-[family-name:var(--mono)] text-[16px] text-ink disabled:opacity-55 aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)]"
                    />
                  </div>
                  <span id={ids.range} className="text-[13px] text-muted">
                    {fill(text.newBudgetRange, money)}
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
              </div>
              <div>
                <button type="submit" disabled={busy} className={primary}>
                  {pending === 'resume' ? text.continuing : text.continue}
                </button>
              </div>
            </>
          )}
        </form>

        {/* 선택 2: 현재까지 진행한 결과로 마무리 */}
        <section aria-labelledby={ids.finish} className={optionBox}>
          <h3 id={ids.finish} className="m-0 text-[15px] font-semibold text-deep">
            {text.finishTitle}
          </h3>
          <p className="m-0 text-[13px] leading-[1.5] text-muted">{text.finishHint}</p>
          <div>
            <button type="button" onClick={() => void finish()} disabled={busy} className={secondary}>
              {text.finish}
            </button>
          </div>
        </section>

        {/* 진행과 결과는 글자로 알린다(색만으로 전하지 않는다). */}
        <p role="status" className="m-0 min-h-[20px] text-[14px] font-semibold text-deep">
          {pending === 'resume' ? text.continuing : pending === 'finish' ? text.finishing : ''}
        </p>
        {failure ? (
          <div ref={failureRef} tabIndex={-1} role="alert" className={alertBox}>
            <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
            <div className="grid min-w-0 gap-1">
              {failure.title ? <p className="m-0 font-semibold">{failure.title}</p> : null}
              {failure.message ? <p className="m-0 break-words">{failure.message}</p> : null}
              {failure.hint ? <p className="m-0">{failure.hint}</p> : null}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          <button type="button" onClick={() => dialogRef.current?.close()} disabled={busy} className={secondary}>
            {text.later}
          </button>
        </div>
      </div>
    </dialog>
  )
}
