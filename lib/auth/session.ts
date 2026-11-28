import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import type { UserRole } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'

export type AppUser = { id: string; email: string; role: UserRole }

/** 로그인이 끝났거나 허용되지 않은 사람을 보내는 주소. proxy가 남은 세션 쿠키를 지운다. */
export const SESSION_ENDED_PATH = '/login?reason=session'

/**
 * 지금 요청의 사용자. 세션이 없거나, 프로필이 없거나, 비활성이면 null이다.
 * 세션은 Supabase Auth 서버에 물어 확인한다(getUser). 한 요청 안에서는 한 번만 묻는다.
 */
export const getOptionalUser = cache(async (): Promise<AppUser | null> => {
  let supabase: Awaited<ReturnType<typeof createClient>>
  try {
    supabase = await createClient()
  } catch {
    return null
  }

  const { data: auth, error: authError } = await supabase.auth.getUser()
  if (authError || !auth.user) return null

  const { data: profile, error: profileError } = await supabase
    .from('user_profiles')
    .select('email, role, is_active')
    .eq('id', auth.user.id)
    .maybeSingle()
  if (profileError || !profile || !profile.is_active) return null
  if (profile.role !== 'admin' && profile.role !== 'staff') return null

  return { id: auth.user.id, email: profile.email, role: profile.role }
})

/**
 * 로그인한 활성 사용자를 돌려준다. 아니면 로그인 화면으로 보낸다(돌아오지 않는다).
 * Server Action과 페이지는 권한 확인에 이것만 쓴다.
 */
export async function requireUser(): Promise<AppUser> {
  const user = await getOptionalUser()
  if (!user) redirect(SESSION_ENDED_PATH)
  return user
}
