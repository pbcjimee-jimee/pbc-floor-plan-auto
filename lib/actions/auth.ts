'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { getLang, getMessages } from '@/lib/i18n'
import { createOutageGuard, isOutageError, isOutageStatus } from '@/lib/supabase/outage'
import { createClient } from '@/lib/supabase/server'
import { fail, type Result } from './types'

const signInSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(1024),
})

export type SignInState = Result<null> | null

/**
 * 이메일·비밀번호 로그인. 성공하면 /houses로 보낸다(돌아오지 않는다).
 * 계정이 없음·비밀번호 틀림·프로필 없음·비활성은 모두 같은 문구로 돌려준다
 * (어떤 이메일이 등록돼 있는지 알 수 없게).
 */
export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const t = getMessages(await getLang()).auth

  const parsed = signInSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  })
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))]
    return fail('validation', t.invalidInput, fields)
  }

  const guard = createOutageGuard()
  let supabase: Awaited<ReturnType<typeof createClient>>
  try {
    supabase = await createClient({ fetch: guard.fetch })
  } catch {
    return fail('config', t.notConfigured)
  }

  const invalid = () => fail('auth', t.invalidCredentials)
  // Supabase가 응답하지 않으면 비밀번호가 틀렸다고 하지 않는다.
  const unavailable = () => fail('unavailable', t.unavailable)

  try {
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data)
    if (error && (isOutageError(error) || guard.isDown())) return unavailable()
    if (error || !data.user) return invalid()

    const {
      data: profile,
      error: profileError,
      status,
    } = await supabase.from('user_profiles').select('is_active').eq('id', data.user.id).maybeSingle()
    if (profileError && (isOutageStatus(status) || guard.isDown())) {
      // 방금 받은 세션 쿠키만 지운다(서버에 로그아웃을 보내도 응답이 없다).
      await supabase.auth.signOut({ scope: 'local' })
      return unavailable()
    }
    if (profileError || !profile?.is_active) {
      await supabase.auth.signOut()
      return invalid()
    }
  } catch {
    // 네트워크 오류 등. 내용은 화면에 내보내지 않는다.
    return fail('internal', t.failed)
  }

  redirect('/houses')
}

/**
 * 로그아웃하고 로그인 화면으로 보낸다. 이 기기의 세션만 끝낸다.
 * Supabase 호출이 실패해도 proxy가 `?reason=`이 붙은 /login에서 세션 쿠키를 지운다.
 */
export async function signOut(): Promise<void> {
  try {
    const supabase = await createClient()
    await supabase.auth.signOut({ scope: 'local' })
  } catch {
    // 설정이 없거나 이미 끝난 세션이어도 로그인 화면으로 보낸다.
  }
  redirect('/login?reason=signed-out')
}
