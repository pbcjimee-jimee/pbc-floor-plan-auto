import { describe, expect, it } from 'vitest'
import {
  announcementKey,
  budgetFloorUsd,
  canCancel,
  checkNewBudget,
  costRatio,
  elapsedMs,
  endKind,
  evaluationKey,
  evaluationRound,
  formatDuration,
  isBudgetPause,
  isTerminal,
  isUnsatisfiedDraft,
  lastEvaluationPassed,
  shouldPoll,
  statusLabel,
  statusTone,
  stepIndex,
  stepStates,
  stopReasonKey,
  suggestBudgetUsd,
} from '@/lib/analysis/progress-view'
import type { AnalysisStatus } from '@/lib/supabase/database.types'

// 진행 화면의 순수 함수(작업 D): 상태별 단계, 채점 문구, 금액 비율, 끝 상태 판정.

const ALL: AnalysisStatus[] = ['created', 'starting', 'running', 'collecting', 'done', 'failed', 'stopped']

describe('상태별 단계', () => {
  it('진행 상태는 제 단계를 가리킨다', () => {
    expect(ALL.slice(0, 5).map((status) => stepIndex({ status, startedAt: null }))).toEqual([0, 1, 2, 3, 4])
  })

  it('failed·stopped는 세션이 시작됐으면 분석 중, 아니면 올림에서 멈춘 것으로 본다', () => {
    expect(stepIndex({ status: 'failed', startedAt: '2026-11-30T00:00:00Z' })).toBe(2)
    expect(stepIndex({ status: 'stopped', startedAt: null })).toBe(0)
  })

  // 5단계 작업 7: 결과를 받다가 실패한 분석(집 원본이 없거나 생성기가 거부)은 '결과 받는 중'에서 멈춘 것으로 보인다.
  it('결과 수령에서 실패한 분석(stopReason collect)은 결과 받는 중에서 멈춘 것으로 본다', () => {
    const view = { status: 'failed' as const, startedAt: '2026-11-30T00:00:00Z', stopReason: 'collect' }
    expect(stepIndex(view)).toBe(3)
    expect(stepStates(view)).toEqual(['done', 'done', 'done', 'halted', 'upcoming'])
    expect(stepIndex({ ...view, stopReason: null })).toBe(2)
    expect(stepIndex({ ...view, status: 'stopped' })).toBe(2)
  })

  it('단계마다 끝남·지금·남음·멈춤', () => {
    expect(stepStates({ status: 'running', startedAt: 'x' })).toEqual(['done', 'done', 'current', 'upcoming', 'upcoming'])
    expect(stepStates({ status: 'done', startedAt: 'x' })).toEqual(['done', 'done', 'done', 'done', 'done'])
    expect(stepStates({ status: 'stopped', startedAt: 'x' })).toEqual(['done', 'done', 'halted', 'upcoming', 'upcoming'])
    expect(stepStates({ status: 'created', startedAt: null })).toEqual(['current', 'upcoming', 'upcoming', 'upcoming', 'upcoming'])
  })

  it('상태를 묻는 것은 starting·running·collecting뿐이다', () => {
    expect(ALL.filter(shouldPoll)).toEqual(['starting', 'running', 'collecting'])
    expect(ALL.filter(isTerminal)).toEqual(['done', 'failed', 'stopped'])
    expect(ALL.filter(canCancel)).toEqual(['created', 'running'])
  })

  it('상태 표시의 모양', () => {
    expect(ALL.map(statusTone)).toEqual(['waiting', 'progress', 'progress', 'progress', 'done', 'problem', 'problem'])
  })
})

describe('채점 문구', () => {
  it('아는 결과는 열쇠로, 모르는 결과는 other', () => {
    expect(evaluationKey('satisfied')).toBe('satisfied')
    expect(evaluationKey('needs_revision')).toBe('needs_revision')
    expect(evaluationKey('max_iterations_reached')).toBe('max_iterations_reached')
    expect(evaluationKey('<b>x</b>')).toBe('other')
  })

  it('반복 번호는 0부터 오고 화면은 1부터 센다', () => {
    expect(evaluationRound(0)).toBe(1)
    expect(evaluationRound(1)).toBe(2)
    expect(evaluationRound(-3)).toBe(1)
  })

  it('마지막 채점(반복 번호가 가장 큰 것)이 통과인지', () => {
    expect(lastEvaluationPassed([])).toBe(false)
    expect(lastEvaluationPassed([{ iteration: 0, result: 'needs_revision' }, { iteration: 1, result: 'satisfied' }])).toBe(true)
    // 순서가 섞여 와도 반복 번호로 고른다
    expect(lastEvaluationPassed([{ iteration: 1, result: 'satisfied' }, { iteration: 0, result: 'needs_revision' }])).toBe(true)
    expect(lastEvaluationPassed([{ iteration: 0, result: 'needs_revision' }, { iteration: 1, result: 'max_iterations_reached' }])).toBe(false)
  })

  it('채점 미통과 초안 경고는 done일 때만', () => {
    const bad = [{ iteration: 0, result: 'max_iterations_reached' }]
    expect(isUnsatisfiedDraft({ status: 'done', evaluations: bad })).toBe(true)
    expect(isUnsatisfiedDraft({ status: 'done', evaluations: [] })).toBe(true)
    expect(isUnsatisfiedDraft({ status: 'done', evaluations: [{ iteration: 0, result: 'satisfied' }] })).toBe(false)
    expect(isUnsatisfiedDraft({ status: 'running', evaluations: bad })).toBe(false)
  })
})

describe('금액 비율', () => {
  it('0~1로 자른다', () => {
    expect(costRatio(5.2, 20)).toBeCloseTo(0.26)
    expect(costRatio(25, 20)).toBe(1)
    expect(costRatio(-1, 20)).toBe(0)
    expect(costRatio(1, 0)).toBe(0)
    expect(costRatio(Number.NaN, 20)).toBe(0)
  })
})

describe('끝 상태 판정', () => {
  it('끝 종류와 멈춘 이유', () => {
    expect(ALL.map(endKind)).toEqual([null, null, null, null, 'done', 'failed', 'stopped'])
    expect(stopReasonKey('budget_reached')).toBe('budget_reached')
    expect(stopReasonKey('timeout')).toBe('timeout')
    expect(stopReasonKey('canceled')).toBe('canceled')
    expect(stopReasonKey('something')).toBe('other')
    expect(stopReasonKey(null)).toBe('other')
  })

  it('상태 글자: 멈춤은 이유까지', () => {
    const t = {
      status: { created: 'c', starting: 's', running: 'r', collecting: 'k', done: 'd', failed: 'f', stopped: 'x' },
      stoppedStatus: { budget_reached: 'x:b', timeout: 'x:t', canceled: 'x:c', not_satisfied: 'x:n', other: 'x' },
    }
    expect(statusLabel({ status: 'stopped', stopReason: 'budget_reached' }, t)).toBe('x:b')
    expect(statusLabel({ status: 'stopped', stopReason: null }, t)).toBe('x')
    expect(statusLabel({ status: 'running', stopReason: null }, t)).toBe('r')
  })

  it('알림 열쇠는 상태(와 멈춘 이유, 시작 오류)가 바뀔 때만 바뀐다', () => {
    const base = { stopReason: null, error: null }
    expect(announcementKey({ ...base, status: 'running' })).toBe(announcementKey({ ...base, status: 'running', error: 'retry' }))
    expect(announcementKey({ ...base, status: 'created' })).not.toBe(announcementKey({ ...base, status: 'created', error: 'x' }))
    expect(announcementKey({ ...base, status: 'stopped', stopReason: 'canceled' })).toBe('stopped:canceled')
  })
})

describe('지난 시간', () => {
  const start = '2026-11-30T00:00:00.000Z'
  it('시작 전이면 null, 진행 중이면 지금까지, 끝났으면 끝난 때까지', () => {
    expect(elapsedMs({ startedAt: null, finishedAt: null }, 0)).toBeNull()
    expect(elapsedMs({ startedAt: start, finishedAt: null }, Date.parse(start) + 65_000)).toBe(65_000)
    expect(elapsedMs({ startedAt: start, finishedAt: '2026-11-30T00:30:00.000Z' }, Date.parse(start) + 99e6)).toBe(1_800_000)
    expect(elapsedMs({ startedAt: start, finishedAt: null }, Date.parse(start) - 5)).toBe(0)
  })

  it('시계 모양', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(65_400)).toBe('1:05')
    expect(formatDuration(3_723_000)).toBe('1:02:03')
  })
})

// 금액 상한에 닿은 뒤의 선택 창(5단계 작업 7).
describe('금액 상한에 닿아 멈춘 분석', () => {
  it('멈춤이면서 이유가 금액 상한일 때만 선택 창을 연다', () => {
    expect(isBudgetPause({ status: 'stopped', stopReason: 'budget_reached' })).toBe(true)
    expect(isBudgetPause({ status: 'stopped', stopReason: 'canceled' })).toBe(false)
    expect(isBudgetPause({ status: 'stopped', stopReason: null })).toBe(false)
    // 지금까지의 결과로 마무리한 분석(done)은 이유가 남아 있어도 멈춘 것이 아니다.
    expect(isBudgetPause({ status: 'done', stopReason: 'budget_reached' })).toBe(false)
  })

  it('새 상한은 지금까지 쓴 금액과 지금 상한 중 큰 값을 넘어야 한다', () => {
    expect(budgetFloorUsd({ costUsd: 12, budgetUsd: 12 })).toBe(12)
    expect(budgetFloorUsd({ costUsd: 12.4, budgetUsd: 12 })).toBe(12.4)
    expect(budgetFloorUsd({ costUsd: 3, budgetUsd: 12 })).toBe(12)
  })

  it('권하는 새 상한은 $5쯤 위의 정수이고 한도($100)를 넘지 않는다. 더 올릴 수 없으면 null', () => {
    expect(suggestBudgetUsd({ costUsd: 12, budgetUsd: 12 })).toBe(17)
    expect(suggestBudgetUsd({ costUsd: 12.4, budgetUsd: 12 })).toBe(17)
    expect(suggestBudgetUsd({ costUsd: 97, budgetUsd: 97 })).toBe(100)
    expect(suggestBudgetUsd({ costUsd: 99.5, budgetUsd: 99 })).toBe(100)
    expect(suggestBudgetUsd({ costUsd: 100, budgetUsd: 100 })).toBeNull()
  })

  it('적은 새 상한을 읽는다: 숫자가 아님, 너무 낮음, 한도 초과', () => {
    const view = { costUsd: 12.4, budgetUsd: 12 }
    expect(checkNewBudget('17', view)).toEqual({ ok: true, value: 17 })
    expect(checkNewBudget(' $12.41 ', view)).toEqual({ ok: true, value: 12.41 })
    expect(checkNewBudget('100', view)).toEqual({ ok: true, value: 100 })
    expect(checkNewBudget('12.4', view)).toEqual({ ok: false, problem: 'low' })
    expect(checkNewBudget('5', view)).toEqual({ ok: false, problem: 'low' })
    expect(checkNewBudget('100.01', view)).toEqual({ ok: false, problem: 'high' })
    for (const text of ['', 'abc', '1e2', '-20', '12.345', '17 usd']) expect(checkNewBudget(text, view)).toEqual({ ok: false, problem: 'invalid' })
  })
})
