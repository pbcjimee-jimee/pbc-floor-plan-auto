// 분석 진행 화면의 순수 함수(작업 D). 상태를 화면 말(단계·채점·금액 비율·끝 상태)로 바꾼다.
// 서버·브라우저 모두에서 쓴다(server-only 아님). 문구는 여기서 고르지 않고 열쇠만 돌려준다(문구는 lib/i18n.ts).

import type { AnalysisStatus } from '@/lib/supabase/database.types'
import { MAX_BUDGET_USD } from './limits'

/** 단계 표시: 올림 → 분석 준비 → 분석 중 → 결과 받는 중 → 완료 */
export const PROGRESS_STEPS = ['upload', 'starting', 'running', 'collecting', 'done'] as const
export type ProgressStep = (typeof PROGRESS_STEPS)[number]

/** 상태를 물어야 하는 상태(서버 쪽 일이 남았다) */
export function shouldPoll(status: AnalysisStatus): boolean {
  return status === 'starting' || status === 'running' || status === 'collecting'
}

export function isTerminal(status: AnalysisStatus): boolean {
  return status === 'done' || status === 'failed' || status === 'stopped'
}

/** 멈출 수 있는 상태(cancelAnalysis가 바꾸는 상태) */
export function canCancel(status: AnalysisStatus): boolean {
  return status === 'created' || status === 'running'
}

/**
 * 단계 표시에서 지금(또는 끝난) 자리. failed·stopped는 어디까지 갔는지만 안다:
 * 세션이 시작됐으면(startedAt) 분석 중, 아니면 올림 단계에서 멈춘 것으로 본다.
 * 결과를 받다가 실패한 분석(stopReason이 collect: 집 원본이 없거나 생성기가 거부)은 결과 받는 중에서 멈춘 것이다.
 */
export function stepIndex(view: { status: AnalysisStatus; startedAt: string | null; stopReason?: string | null }): number {
  switch (view.status) {
    case 'created':
      return 0
    case 'starting':
      return 1
    case 'running':
      return 2
    case 'collecting':
      return 3
    case 'done':
      return 4
    default:
      if (view.status === 'failed' && view.stopReason === 'collect') return 3
      return view.startedAt ? 2 : 0
  }
}

export type StepState = 'done' | 'current' | 'upcoming' | 'halted'

/** 단계마다 완료·지금·남음·멈춤. done이면 모두 완료다. */
export function stepStates(view: { status: AnalysisStatus; startedAt: string | null; stopReason?: string | null }): StepState[] {
  const at = stepIndex(view)
  const halted = view.status === 'failed' || view.status === 'stopped'
  return PROGRESS_STEPS.map((_, i) => {
    if (view.status === 'done' || i < at) return 'done'
    if (i === at) return halted ? 'halted' : 'current'
    return 'upcoming'
  })
}

export type EvaluationKey = 'satisfied' | 'needs_revision' | 'max_iterations_reached' | 'failed' | 'interrupted' | 'other'

const EVALUATION_KEYS: readonly EvaluationKey[] = ['satisfied', 'needs_revision', 'max_iterations_reached', 'failed', 'interrupted']

/** 채점 결과를 문구 열쇠로. 모르는 값은 other(화면은 원래 글자를 그대로 보인다). */
export function evaluationKey(result: string): EvaluationKey {
  return (EVALUATION_KEYS as readonly string[]).includes(result) ? (result as EvaluationKey) : 'other'
}

/** 화면에 보이는 채점 차수. 서버의 반복 번호는 0부터 온다. */
export function evaluationRound(iteration: number): number {
  return Math.max(0, Math.trunc(iteration)) + 1
}

/** 마지막 채점이 통과(satisfied)인지. 채점이 없으면 false */
export function lastEvaluationPassed(evaluations: { iteration: number; result: string }[]): boolean {
  if (!evaluations.length) return false
  const last = evaluations.reduce((a, b) => (b.iteration >= a.iteration ? b : a))
  return last.result === 'satisfied'
}

/** 완료됐지만 채점을 통과하지 못한 초안인지(경고를 보인다) */
export function isUnsatisfiedDraft(view: { status: AnalysisStatus; evaluations: { iteration: number; result: string }[] }): boolean {
  return view.status === 'done' && !lastEvaluationPassed(view.evaluations)
}

/** 사용 금액 / 상한(0~1). 상한이 없거나 0이면 0 */
export function costRatio(costUsd: number, budgetUsd: number): number {
  if (!Number.isFinite(costUsd) || !Number.isFinite(budgetUsd) || budgetUsd <= 0) return 0
  return Math.min(1, Math.max(0, costUsd / budgetUsd))
}

export type EndKind = 'done' | 'failed' | 'stopped'

export function endKind(status: AnalysisStatus): EndKind | null {
  return status === 'done' || status === 'failed' || status === 'stopped' ? status : null
}

export type StopReasonKey = 'budget_reached' | 'timeout' | 'canceled' | 'not_satisfied' | 'other'

const STOP_REASONS: readonly StopReasonKey[] = ['budget_reached', 'timeout', 'canceled', 'not_satisfied']

export function stopReasonKey(reason: string | null): StopReasonKey {
  return reason && (STOP_REASONS as readonly string[]).includes(reason) ? (reason as StopReasonKey) : 'other'
}

/** 시작 뒤 지난 시간(ms). 아직 시작하지 않았으면 null. 끝났으면 끝난 때까지. */
export function elapsedMs(view: { startedAt: string | null; finishedAt: string | null }, nowMs: number): number | null {
  if (!view.startedAt) return null
  const from = Date.parse(view.startedAt)
  if (Number.isNaN(from)) return null
  const to = view.finishedAt ? Date.parse(view.finishedAt) : nowMs
  return Number.isNaN(to) ? null : Math.max(0, to - from)
}

/** 12:05 또는 1:02:03 (언어와 상관없는 시계 모양) */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** 화면 읽기 프로그램에 알릴 상태 열쇠. 이것이 바뀔 때만 알림 영역의 글자가 바뀐다. */
export function announcementKey(view: { status: AnalysisStatus; stopReason: string | null; error: string | null }): string {
  if (view.status === 'stopped') return `stopped:${stopReasonKey(view.stopReason)}`
  if (view.status === 'created') return view.error ? 'created:error' : 'created'
  return view.status
}

export type StatusTone = 'waiting' | 'progress' | 'done' | 'problem'

/** 상태 표시의 모양(components/status-badge.tsx의 AnalysisStatusBadge) */
export function statusTone(status: AnalysisStatus): StatusTone {
  if (status === 'done') return 'done'
  if (status === 'failed' || status === 'stopped') return 'problem'
  if (status === 'created') return 'waiting'
  return 'progress'
}

/** 상태 글자. 멈춤은 이유까지(예: "멈춤: 금액 상한"). 문구는 lib/i18n.ts의 analysis.progress */
export function statusLabel(
  view: { status: AnalysisStatus; stopReason: string | null },
  t: { status: Record<AnalysisStatus, string>; stoppedStatus: Record<StopReasonKey, string> },
): string {
  return view.status === 'stopped' ? t.stoppedStatus[stopReasonKey(view.stopReason)] : t.status[view.status]
}

// ── 금액 상한에 닿아 멈춘 분석(5단계 작업 7): 상한을 올려 계속하거나 지금까지의 결과로 마무리한다 ──

/** 금액 상한에 닿아 멈춘 분석인지. 이때 화면이 선택 창을 연다. */
export function isBudgetPause(view: { status: AnalysisStatus; stopReason: string | null }): boolean {
  return view.status === 'stopped' && view.stopReason === 'budget_reached'
}

/** 새 상한이 넘어야 하는 금액(USD): 지금까지 쓴 금액과 지금 상한 중 큰 값(서버 resume와 같은 규칙). */
export function budgetFloorUsd(view: { costUsd: number; budgetUsd: number }): number {
  return Math.max(view.costUsd, view.budgetUsd)
}

/** 입력칸에 미리 넣어 줄 새 상한: 넘어야 하는 금액보다 $5쯤 위의 정수, 한도 이하. 더 올릴 수 없으면 null. */
export function suggestBudgetUsd(view: { costUsd: number; budgetUsd: number }): number | null {
  const floor = budgetFloorUsd(view)
  if (!(floor < MAX_BUDGET_USD)) return null
  return Math.min(MAX_BUDGET_USD, Math.floor(floor) + 5)
}

export type NewBudgetCheck = { ok: true; value: number } | { ok: false; problem: 'invalid' | 'low' | 'high' }

/** 적은 새 상한(USD)을 읽는다. 숫자(소수 둘째 자리까지)이고, 넘어야 하는 금액보다 크고, 한도 이하여야 한다. */
export function checkNewBudget(text: string, view: { costUsd: number; budgetUsd: number }): NewBudgetCheck {
  const trimmed = text.trim().replace(/^\$/, '')
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return { ok: false, problem: 'invalid' }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, problem: 'invalid' }
  if (value > MAX_BUDGET_USD) return { ok: false, problem: 'high' }
  if (value <= budgetFloorUsd(view)) return { ok: false, problem: 'low' }
  return { ok: true, value }
}
