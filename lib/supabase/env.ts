// Supabase 공개 설정. 브라우저·proxy·서버 어디서나 읽을 수 있는 값만 둔다.
// service role 키는 여기서 읽지 않는다(lib/supabase/admin.ts 한 곳에서만 읽는다).

/**
 * 로그인 세션 쿠키 이름. 기본값(sb-<호스트 첫 마디>-auth-token)은 로컬에서
 * 127.0.0.1을 쓰는 다른 앱(PBC-Quote-cal)과 이름이 같아 서로 덮어쓰므로 이 앱만의 이름을 쓴다.
 * 세션이 크면 `<이름>.0`, `<이름>.1`처럼 나뉘어 저장된다.
 */
export const AUTH_COOKIE_NAME = 'sb-fpa-auth-token'

export function getSupabaseUrl(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_URL || undefined
}

export function getSupabasePublishableKey(): string | undefined {
  return process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || undefined
}

export function requireSupabaseBrowserConfig(): { url: string; key: string } {
  const url = getSupabaseUrl()
  const key = getSupabasePublishableKey()
  if (!url || !key) {
    throw new Error(
      'Supabase 설정이 없습니다. NEXT_PUBLIC_SUPABASE_URL과 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY를 채우세요.',
    )
  }
  return { url, key }
}

/** 쿠키 이름이 로그인 세션 쿠키(나뉜 조각 포함)인지 본다. */
export function isAuthCookieName(name: string): boolean {
  if (name === AUTH_COOKIE_NAME) return true
  const prefix = `${AUTH_COOKIE_NAME}.`
  return name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length))
}
