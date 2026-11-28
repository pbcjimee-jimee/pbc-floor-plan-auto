'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth/session'
import {
  companySettingsSchema,
  settingsFromRow,
  settingsToRow,
  type CompanySettings,
} from '@/lib/houses/company-settings'
import { getLang, getMessages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 회사 기본 단가·페인트 설정(작업 6). 읽기는 활성 사용자 모두, 저장은 admin만(RLS도 admin만 허용한다).
// 순서는 언제나 requireUser() → 권한 → Zod 검증 → DB.

async function messages() {
  return getMessages(await getLang()).errors
}

export async function getCompanySettings(): Promise<Result<CompanySettings>> {
  await requireUser()
  const t = await messages()
  try {
    const supabase = await createClient()
    const { data, error } = await supabase.from('company_settings').select('default_rates, paint').eq('id', true).maybeSingle()
    if (error) return fail('internal', t.internal)
    // 줄이 없으면(시드 전) 기본값을 보여 준다.
    return ok(settingsFromRow(data))
  } catch {
    return fail('internal', t.internal)
  }
}

export async function saveCompanySettings(input: unknown): Promise<Result<CompanySettings>> {
  const user = await requireUser()
  const t = await messages()
  if (user.role !== 'admin') return fail('forbidden', t.forbidden)
  const parsed = companySettingsSchema.safeParse(input)
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.') || 'input'))]
    return fail('validation', t.invalidInput, fields)
  }

  try {
    const supabase = await createClient()
    // 한 줄짜리 테이블이라 고치기만 한다(로그인한 사람에게는 넣기 권한이 없다). updated_by·updated_at은 트리거가 적는다.
    const { data, error } = await supabase
      .from('company_settings')
      .update(settingsToRow(parsed.data))
      .eq('id', true)
      .select('default_rates, paint')
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('forbidden', t.settingsMissing)
    revalidatePath('/settings')
    return ok(settingsFromRow(data[0]))
  } catch {
    return fail('internal', t.internal)
  }
}
