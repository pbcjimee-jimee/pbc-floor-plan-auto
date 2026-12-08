'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { cancelAnalysis, pollAnalysis, startAnalysis, type AnalysisView } from '@/lib/actions/analyses'
import {
  PROGRESS_STEPS,
  announcementKey,
  canCancel,
  costRatio,
  elapsedMs,
  evaluationKey,
  evaluationRound,
  formatDuration,
  isBudgetPause,
  isTerminal,
  isUnsatisfiedDraft,
  shouldPoll,
  statusLabel,
  statusTone,
  stepStates,
  stopReasonKey,
} from '@/lib/analysis/progress-view'
import type { Messages } from '@/lib/i18n'
import { BudgetDialog } from './budget-dialog'
import { Icon } from './icons'
import { describeScope } from './paint-scope-fields-state'
import { AnalysisStatusBadge } from './status-badge'

// 분석 진행 화면(작업 D). 서버가 읽은 처음 상태에서 시작해 pollAnalysis를 5초마다 부른다
// (탭이 가려지면 30초마다, 다시 보이면 바로 한 번). 한 호출이 끝나기 전에는 다음 호출을 보내지 않는다.
// 분석은 이 호출 안에서 한 걸음씩 기록되고 끝(결과 수령)도 이 호출 안에서 처리된다. 화면을 닫아도 세션은 계속 돈다.
//
// 금액 상한에 닿아 멈추면(5단계 작업 7) 선택 창(BudgetDialog)이 열린다: 상한을 올려 계속 진행하거나 현재까지 결과로 마무리한다.
// 창은 멈춘 것을 알게 된 때(화면을 열었을 때 이미 멈춰 있었거나, 상태를 묻다가 멈춘 것을 봤을 때) 한 번 저절로 열리고,
// 닫은 뒤에는 화면의 버튼으로 다시 연다.
//
// 분석 정보에 업로드 때 고른 도장 범위를 묶음 이름과 항목 이름으로 보인다(범위가 없는 예전 분석은 그 줄을 숨긴다).
//
// 행의 error·파일 이름·채점 결과는 고객 PDF나 에이전트에서 온 글자일 수 있다. React 글자로만 그린다.
// 상태가 바뀔 때만 알림 영역(aria-live="polite")의 글자가 바뀐다. 지난 시간은 매초 바뀌지만 알림 영역 밖이다.

export type AnalysisProgressText = Messages['analysis']['progress']

const VISIBLE_MS = 5_000
const HIDDEN_MS = 30_000

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] px-[14px] font-semibold no-underline ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const panel = 'rounded-[var(--r-panel)] border border-line bg-surface'
const alertBox =
  'flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45] text-ink'
const noteBox = 'flex items-start gap-2 text-[13px] leading-[1.45]'

function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match))
}

function announcement(view: AnalysisView, t: AnalysisProgressText): string {
  const key = announcementKey(view)
  if (key === 'created:error') return t.announce.createdError
  if (key.startsWith('stopped:')) return `${t.announce.stopped} ${t.stopReason[stopReasonKey(view.stopReason)]}`
  return t.announce[view.status]
}

/** 상태를 몇 초마다 묻는다. 겹쳐 보내지 않고, 탭이 가려지면 늦춘다. */
function usePolling(id: string, active: boolean, onResult: (view: AnalysisView | null) => void) {
  const inFlight = useRef(false)
  const onResultRef = useRef(onResult)
  useEffect(() => {
    onResultRef.current = onResult
  })

  useEffect(() => {
    if (!active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const schedule = (ms = document.hidden ? HIDDEN_MS : VISIBLE_MS) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(tick, ms)
    }

    async function tick() {
      if (stopped) return
      if (inFlight.current) return schedule()
      inFlight.current = true
      let next: AnalysisView | null = null
      try {
        const result = await pollAnalysis(id)
        next = result.ok ? result.data : null
      } catch {
        next = null
      } finally {
        inFlight.current = false
      }
      onResultRef.current(next)
      // 끝난 상태면 onResult가 active를 false로 바꿔 이 효과를 정리한다.
      if (!next || shouldPoll(next.status)) schedule()
    }

    const onVisibility = () => {
      if (document.hidden) schedule(HIDDEN_MS)
      else if (!inFlight.current) {
        clearTimeout(timer)
        void tick()
      }
    }

    void tick() // 화면을 열면 바로 한 번(서버가 읽은 처음 상태 다음 걸음)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [id, active])
}

/** 1초마다 바뀌는 지금 시각. 서버 렌더와 첫 그림은 null(시계를 그리지 않는다)이라 화면이 서로 어긋나지 않는다. */
function useNow(running: boolean): number | null {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!running) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const timer = setInterval(tick, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [running])
  return now
}

export function AnalysisProgress({
  initial,
  locale,
  text: t,
  scopeText,
}: {
  initial: AnalysisView
  locale: string
  text: AnalysisProgressText
  /** 도장 범위의 묶음·항목 이름 */
  scopeText: Messages['paintScope']
}) {
  const [view, setView] = useState(initial)
  const [pollFailed, setPollFailed] = useState(false)
  const [actionError, setActionError] = useState<{ title: string; message: string } | null>(null)
  const [pendingAction, setPendingAction] = useState<'cancel' | 'start' | null>(null)
  // 금액 상한에서 멈춘 채로 화면을 열었으면 선택 창을 바로 연다.
  const [budgetOpen, setBudgetOpen] = useState(() => isBudgetPause(initial))
  const statusRef = useRef<HTMLElement>(null)
  const reopenRef = useRef<HTMLButtonElement>(null)
  const focusStatus = useRef(false)
  useEffect(() => {
    if (!focusStatus.current) return
    focusStatus.current = false
    statusRef.current?.focus()
  })

  const polling = shouldPoll(view.status)
  usePolling(view.id, polling, (next) => {
    if (next) {
      // 방금 금액 상한에 닿았다: 선택 창을 연다.
      if (isBudgetPause(next) && !isBudgetPause(view)) setBudgetOpen(true)
      setView(next)
      setPollFailed(false)
    } else {
      setPollFailed(true)
    }
  })

  const ticking = !isTerminal(view.status) && !!view.startedAt
  const now = useNow(ticking)
  // 끝난 분석은 끝난 때까지, 진행 중이면 지금까지. 시계가 아직 없으면(첫 그림) 비운다.
  const elapsed = ticking && now === null ? null : elapsedMs(view, now ?? 0)
  const clockPending = ticking && now === null

  const usd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
  const ratio = costRatio(view.costUsd, view.budgetUsd)
  const pct = Math.round(ratio * 100)
  const states = stepStates(view)
  const busy = pendingAction !== null

  async function cancel() {
    if (busy || !window.confirm(t.cancelConfirm)) return
    setActionError(null)
    setPendingAction('cancel')
    try {
      const result = await cancelAnalysis(view.id)
      if (result.ok) setView(result.data)
      else setActionError({ title: t.cancelFailed, message: result.error.message })
    } catch {
      setActionError({ title: t.cancelFailed, message: t.pollFailed })
    } finally {
      // 누른 버튼은 처리 중 꺼지고, 성공하면 사라진다. 결과가 그려진 뒤 포커스를 상태 안내로 옮긴다.
      focusStatus.current = true
      setPendingAction(null)
    }
  }

  async function start() {
    if (busy) return
    setActionError(null)
    setPendingAction('start')
    try {
      const result = await startAnalysis(view.id)
      if (result.ok) setView(result.data)
      else
        setActionError({
          title: result.error.code === 'config' ? t.configTitle : t.createdErrorTitle,
          message: result.error.message,
        })
    } catch {
      setActionError({ title: t.createdErrorTitle, message: t.pollFailed })
    } finally {
      focusStatus.current = true
      setPendingAction(null)
    }
  }

  const evaluations = [...view.evaluations].sort((a, b) => a.iteration - b.iteration)
  const budgetPause = isBudgetPause(view)

  // 선택 창에서 고른 일이 끝났다(이어 감 또는 완료): 창을 없애고, 다음 그리기 뒤에 포커스를 상태 안내로 옮긴다
  // (창이 떠 있는 동안에는 창 밖으로 포커스를 줄 수 없다).
  function onBudgetResolved(next: AnalysisView) {
    focusStatus.current = true
    setView(next)
    setBudgetOpen(false)
  }

  // 고르지 않고 닫았다: 창을 다시 여는 버튼으로 포커스를 돌려준다.
  function onBudgetClose() {
    setBudgetOpen(false)
    reopenRef.current?.focus()
  }

  return (
    <div className="grid gap-4">
      {/* 알림 영역: 상태가 바뀔 때만 글자가 바뀐다 */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement(view, t)}
      </p>

      <section className={`${panel} grid gap-4 px-[18px] py-4`} aria-labelledby="analysis-summary">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="grid min-w-0 gap-1">
            <h2 id="analysis-summary" className="m-0 text-[12px] font-semibold text-muted">
              {t.fileLabel}
            </h2>
            <p className="m-0 break-all text-[16px] font-semibold">{view.pdfName}</p>
          </div>
          <p className="m-0 flex items-center gap-2 text-[13px]">
            <span className="sr-only">{t.statusLabel}: </span>
            <AnalysisStatusBadge tone={statusTone(view.status)} label={statusLabel(view, t)} stopped={view.status === 'stopped'} />
          </p>
        </div>

        {/* 단계 표시 */}
        <ol aria-label={t.stepsLabel} className="m-0 grid list-none grid-cols-5 gap-2 p-0 max-[640px]:grid-cols-1 max-[640px]:gap-1">
          {PROGRESS_STEPS.map((step, i) => {
            const state = states[i]
            return (
              <li
                key={step}
                aria-current={state === 'current' || state === 'halted' ? 'step' : undefined}
                className={
                  'flex min-w-0 items-center gap-2 border-t-[3px] pt-2 text-[13px] max-[640px]:border-t-0 max-[640px]:border-l-[3px] max-[640px]:pt-0 max-[640px]:pl-2 ' +
                  (state === 'done'
                    ? 'border-deep text-deep'
                    : state === 'current'
                      ? 'border-[var(--accent-border)] font-semibold text-ink'
                      : state === 'halted'
                        ? 'border-[var(--invalid)] font-semibold text-ink'
                        : 'border-dashed border-line text-muted')
                }
              >
                <Icon
                  name={state === 'done' ? 'check' : state === 'current' ? 'clock' : state === 'halted' ? 'alert' : 'info'}
                  size={15}
                  className={state === 'halted' ? 'text-[var(--invalid)]' : state === 'upcoming' ? 'opacity-60' : undefined}
                />
                <span className="min-w-0">
                  {t.steps[step]}
                  <span className="sr-only"> ({t.stepState[state]})</span>
                </span>
              </li>
            )
          })}
        </ol>

        {/* 수치 */}
        <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-x-6 gap-y-3">
          <div className="grid content-start gap-1">
            <dt className="text-[12px] font-semibold text-muted">{isTerminal(view.status) ? t.summaryDuration : t.elapsed}</dt>
            <dd className="m-0 font-[family-name:var(--mono)] text-[18px]">{clockPending ? '—' : elapsed === null ? t.notStarted : formatDuration(elapsed)}</dd>
          </div>
          <div className="grid content-start gap-1">
            <dt className="text-[12px] font-semibold text-muted">{t.toolCalls}</dt>
            <dd className="m-0 font-[family-name:var(--mono)] text-[18px]">{new Intl.NumberFormat(locale).format(view.toolCalls)}</dd>
          </div>
          <div className="grid content-start gap-1">
            <dt className="text-[12px] font-semibold text-muted">{t.cost}</dt>
            <dd className="m-0 grid gap-[6px]">
              <span className="font-[family-name:var(--mono)] text-[18px]">
                {usd.format(view.costUsd)} / {usd.format(view.budgetUsd)}
              </span>
              <span aria-hidden="true" className="block h-[8px] overflow-hidden rounded-[var(--r-tag)] border border-[var(--line-control)] bg-[var(--surface-white)]">
                <span
                  className={`block h-full ${ratio >= 1 ? 'bg-[var(--invalid)]' : 'bg-deep'}`}
                  style={{ width: `${pct}%` }}
                />
              </span>
              <span className="text-[12px] text-muted">{fill(t.costPercent, { pct })}</span>
            </dd>
          </div>
          {view.scope ? (
            <div className="col-span-full grid content-start gap-1">
              <dt className="text-[12px] font-semibold text-muted">{t.scopeLabel}</dt>
              <dd className="m-0 grid gap-[2px] text-[14px] leading-[1.5]">
                {describeScope(view.scope, scopeText).map((line) => (
                  <p key={line.group} className="m-0">
                    <span className="font-semibold">{line.group}</span> — {line.items}
                  </p>
                ))}
              </dd>
            </div>
          ) : null}
        </dl>

        {/* 채점 결과 */}
        <div className="grid gap-2">
          <h3 className="m-0 text-[12px] font-semibold text-muted">{t.evaluations}</h3>
          {evaluations.length ? (
            <ol className="m-0 grid list-none gap-1 p-0">
              {evaluations.map((e) => {
                const key = evaluationKey(e.result)
                const passed = key === 'satisfied'
                return (
                  <li key={e.iteration} className="flex flex-wrap items-center gap-x-2 text-[14px]">
                    <Icon name={passed ? 'check' : 'alert'} size={15} className={passed ? 'text-deep' : 'text-[var(--orange)]'} />
                    <span className="font-semibold">{fill(t.round, { n: evaluationRound(e.iteration) })}:</span>
                    <span>{key === 'other' ? `${t.evaluation.other} (${e.result})` : t.evaluation[key]}</span>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p className="m-0 text-[13px] text-muted">{t.noEvaluations}</p>
          )}
        </div>
      </section>

      {/* 상태별 안내와 동작 */}
      <section ref={statusRef} tabIndex={-1} className={`${panel} grid gap-3 px-[18px] py-4`} aria-label={t.statusLabel}>
        {view.status === 'created' ? (
          <>
            {view.error ? (
              <div className={alertBox}>
                <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
                <p className="m-0 min-w-0">
                  <strong className="font-semibold">{t.createdErrorTitle} </strong>
                  <span className="break-words">{view.error}</span>
                </p>
              </div>
            ) : (
              <p className={noteBox}>
                <Icon name="info" size={16} className="mt-px text-deep" />
                <span>{t.createdHint}</span>
              </p>
            )}
          </>
        ) : null}

        {view.status === 'starting' ? (
          <p className={noteBox}>
            <Icon name="clock" size={16} className="mt-px text-deep" />
            <span>{t.startingHint}</span>
          </p>
        ) : null}

        {view.status === 'running' && view.error ? (
          <p className={noteBox}>
            <Icon name="info" size={16} className="mt-px text-deep" />
            <span className="min-w-0 break-words">
              {t.retrying} <span className="text-muted">{view.error}</span>
            </span>
          </p>
        ) : null}

        {view.status === 'collecting' ? (
          <p className={noteBox}>
            <Icon name="clock" size={16} className="mt-px text-deep" />
            <span>{t.collectingHint}</span>
          </p>
        ) : null}

        {view.status === 'done' ? (
          <div className="grid gap-3">
            <p className="m-0 flex items-center gap-2 text-[16px] font-semibold text-deep">
              <Icon name="check" size={18} />
              {t.doneTitle}
            </p>
            {view.stopReason === 'budget_reached' ? (
              <p className={alertBox}>
                <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
                <span>{t.budget.budgetDraft}</span>
              </p>
            ) : isUnsatisfiedDraft(view) ? (
              <p className={alertBox}>
                <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
                <span>{t.unsatisfied}</span>
              </p>
            ) : null}
            <p className="m-0 text-[13px] text-muted">
              {t.summaryDuration}: {elapsed === null ? '—' : formatDuration(elapsed)} · {t.summaryCost}: {usd.format(view.costUsd)} ·{' '}
              {t.toolCalls}: {view.toolCalls}
            </p>
            {view.houseId ? (
              <div>
                <Link href={`/houses/${view.houseId}`} className={primary}>
                  {t.openDraft}
                  <Icon name="arrow" size={15} />
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {view.status === 'failed' || view.status === 'stopped' ? (
          <div className="grid gap-3">
            <div className={alertBox}>
              <Icon name={view.status === 'stopped' ? 'stop' : 'alert'} size={18} className="mt-px text-[var(--invalid)]" />
              <div className="grid min-w-0 gap-1">
                <p className="m-0 font-semibold">{view.status === 'stopped' ? t.stoppedTitle : t.failedTitle}</p>
                <p className="m-0 break-words">
                  {view.status === 'stopped' ? t.stopReason[stopReasonKey(view.stopReason)] : view.error || t.noReason}
                </p>
                <p className="m-0">{budgetPause ? t.budget.pausedHint : t.noHouse}</p>
              </div>
            </div>
            {/* 현재까지 결과로 마무리를 골랐지만 집을 만들지 못한 이유(다시 열었을 때도 보이게) */}
            {budgetPause && view.error ? (
              <p className={noteBox}>
                <Icon name="info" size={16} className="mt-px text-deep" />
                <span className="min-w-0 break-words">
                  <strong className="font-semibold">{t.budget.lastTryTitle}: </strong>
                  {view.error}
                </span>
              </p>
            ) : null}
            <p className="m-0 text-[13px] text-muted">
              {t.summaryCost}: {usd.format(view.costUsd)} · {t.toolCalls}: {view.toolCalls}
            </p>
            <div className="flex flex-wrap gap-2">
              {budgetPause ? (
                <button ref={reopenRef} type="button" onClick={() => setBudgetOpen(true)} className={primary}>
                  {t.budget.reopen}
                </button>
              ) : null}
              <Link href="/analyses/new" className={budgetPause ? secondary : primary}>
                <Icon name="plus" size={15} />
                {t.newAnalysis}
              </Link>
              <Link href="/houses" className={secondary}>
                {t.houses}
              </Link>
            </div>
          </div>
        ) : null}

        {!isTerminal(view.status) ? (
          <p className={noteBox}>
            <Icon name="info" size={16} className="mt-px text-deep" />
            <span>{t.keepOpen}</span>
          </p>
        ) : null}

        {pollFailed && polling ? (
          <p role="status" className={noteBox}>
            <Icon name="alert" size={16} className="mt-px text-[var(--invalid)]" />
            <span>{t.pollFailed}</span>
          </p>
        ) : null}

        {actionError ? (
          <div role="alert" className={alertBox}>
            <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
            <p className="m-0 min-w-0">
              <strong className="font-semibold">{actionError.title} </strong>
              <span className="break-words">{actionError.message}</span>
            </p>
          </div>
        ) : null}

        {view.status === 'created' || canCancel(view.status) ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            {view.status === 'created' ? (
              <button type="button" onClick={() => void start()} disabled={busy} className={primary}>
                {view.error ? t.restart : t.start}
              </button>
            ) : null}
            {canCancel(view.status) ? (
              <button type="button" onClick={() => void cancel()} disabled={busy} className={secondary}>
                <Icon name="stop" size={15} />
                {pendingAction === 'cancel' ? t.canceling : t.cancel}
              </button>
            ) : null}
            <p role="status" className="m-0 min-h-[1lh] text-[13px] font-semibold text-deep">
              {pendingAction === 'start' ? t.restarting : pendingAction === 'cancel' ? t.working : ''}
            </p>
          </div>
        ) : null}
      </section>

      {/* 멈춰 있는 동안만 둔다. 이어 가거나 끝나면 없어지고, 다시 멈추면 새로 만들어져 권하는 값도 새로 정해진다. */}
      {budgetPause ? (
        <BudgetDialog view={view} open={budgetOpen} locale={locale} text={t.budget} onView={setView} onResolved={onBudgetResolved} onClose={onBudgetClose} />
      ) : null}
    </div>
  )
}
