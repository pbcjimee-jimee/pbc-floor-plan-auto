'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { DEFAULT_BUDGET_USD, MAX_BUDGET_USD, MIN_BUDGET_USD } from '@/lib/analysis/limits'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 분석 설정(5단계 작업 7): 새 도면 분석의 기본 금액 상한(analysis_config.default_budget_cents).
// 순서는 requireUser() → 역할 → Zod → DB. 모든 접근은 로그인한 사용자의 클라이언트(RLS)다.
//   * 읽기: 활성 사용자. 저장된 값을 읽지 못하면(칸이 아직 없음, 통신 오류, 범위 밖) 기본값 $12를 돌려준다.
//     새 도면 분석 화면이 이 값을 쓰므로, 설정을 읽지 못해도 분석은 시작할 수 있어야 한다.
//   * 고치기: 관리자만(DB 트리거 app_auth.guard_default_budget도 같은 것을 막는다).
// 이 값은 화면에 처음 들어가는 값일 뿐이다. 실제 상한은 분석마다 createAnalysis가 받아 다시 검사한다.

export type AnalysisSettings = {
  defaultBudgetUsd: number
  /** 고칠 수 있는지: 관리자 */
  editable: boolean
}

const MIN_CENTS = MIN_BUDGET_USD * 100
const MAX_CENTS = MAX_BUDGET_USD * 100

// 센트 단위(소수 둘째 자리)까지만 받는다.
const budgetSchema = z
  .number()
  .finite()
  .min(MIN_BUDGET_USD)
  .max(MAX_BUDGET_USD)
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6)

function usdFromCents(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_CENTS && value <= MAX_CENTS ? value / 100 : null
}

/** 새 도면 분석의 기본 금액 상한. 읽지 못하면 기본값($12). */
export async function getAnalysisSettings(): Promise<Result<AnalysisSettings>> {
  const user = await requireUser()
  const editable = user.role === 'admin'
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.from('analysis_config').select('default_budget_cents').eq('id', true).maybeSingle()
    const stored = error ? null : usdFromCents(data?.default_budget_cents)
    return ok({ defaultBudgetUsd: stored ?? DEFAULT_BUDGET_USD, editable })
  } catch {
    return ok({ defaultBudgetUsd: DEFAULT_BUDGET_USD, editable })
  }
}

/** 기본 금액 상한을 고친다(관리자만). */
export async function updateDefaultBudget(budgetUsd: number): Promise<Result<AnalysisSettings>> {
  const user = await requireUser()
  const t = getMessages(await getLang())
  if (user.role !== 'admin') return fail('forbidden', t.errors.forbidden)
  const parsed = budgetSchema.safeParse(budgetUsd)
  if (!parsed.success) return fail('validation', t.settings.budgetRangeError, ['budgetUsd'])
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('analysis_config')
      .update({ default_budget_cents: Math.round(parsed.data * 100) })
      .eq('id', true)
      .select('default_budget_cents')
    const saved = error ? null : usdFromCents(data?.[0]?.default_budget_cents)
    if (saved === null) return fail('internal', t.settings.saveFailed)
    revalidatePath('/settings')
    revalidatePath('/analyses/new')
    return ok({ defaultBudgetUsd: saved, editable: true })
  } catch {
    return fail('internal', t.settings.saveFailed)
  }
}
