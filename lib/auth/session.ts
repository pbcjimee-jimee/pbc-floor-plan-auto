import 'server-only'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { PATH_HEADER, unavailableUrl } from '@/lib/auth/unavailable'
import type { UserRole } from '@/lib/supabase/database.types'
import {
  createOutageGuard,
  DOWN,
  isOutageError,
  isOutageStatus,
  SupabaseUnavailableError,
  untilDown,
} from '@/lib/supabase/outage'
import { createClient } from '@/lib/supabase/server'

export type AppUser = { id: string; email: string; role: UserRole }

/** 로그인이 끝났거나 허용되지 않은 사람을 보내는 주소. proxy가 남은 세션 쿠키를 지운다. */
export const SESSION_ENDED_PATH = '/login?reason=session'

/**
 * 지금 요청의 사용자. 세션이 없거나, 프로필이 없거나, 비활성이면 null이다.
 * Supabase가 응답하지 않으면(멈춤·다시 켜지는 중) 'unavailable'이다. 세션이 끝난 것과 구분해 로그아웃시키지 않는다.
 * 세션은 Supabase Auth 서버에 물어 확인한다(getUser). 한 요청 안에서는 한 번만 묻는다.
 */
export const getOptionalUser = cache(async (): Promise<AppUser | null | 'unavailable'> => {
  const guard = createOutageGuard()
  let supabase: Awaited<ReturnType<typeof createClient>>
  try {
    supabase = await createClient({ fetch: guard.fetch })
  } catch {
    return null
  }

  const auth = await untilDown(guard, supabase.auth.getUser())
  if (auth === DOWN) return 'unavailable'
  if (auth.error || !auth.data.user) return isOutageError(auth.error) || guard.isDown() ? 'unavailable' : null

  const profile = await untilDown(
    guard,
    supabase.from('user_profiles').select('email, role, is_active').eq('id', auth.data.user.id).maybeSingle(),
  )
  if (profile === DOWN) return 'unavailable'
  if (profile.error) return isOutageStatus(profile.status) || guard.isDown() ? 'unavailable' : null
  const row = profile.data
  if (!row || !row.is_active) return null
  if (row.role !== 'admin' && row.role !== 'staff') return null

  return { id: auth.data.user.id, email: row.email, role: row.role }
})

/**
 * 로그인한 활성 사용자를 돌려준다. 아니면 로그인 화면으로 보낸다(돌아오지 않는다).
 * Supabase가 응답하지 않으면 화면은 안내 화면(/unavailable)으로 보내고, Server Action에서는
 * SupabaseUnavailableError를 던진다(화면을 옮기지 않아 편집 중인 내용이 남고, 화면이 실패 문구를 보인다).
 * Server Action과 페이지는 권한 확인에 이것만 쓴다.
 */
export async function requireUser(): Promise<AppUser> {
  const user = await getOptionalUser()
  if (user === 'unavailable') {
    const request = await headers()
    if (request.has('next-action')) throw new SupabaseUnavailableError()
    redirect(unavailableUrl(request.get(PATH_HEADER) ?? '/houses'))
  }
  if (!user) redirect(SESSION_ENDED_PATH)
  return user
}
