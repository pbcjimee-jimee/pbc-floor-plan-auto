import { createBrowserClient } from '@supabase/ssr'
import type { Database } from './database.types'
import { AUTH_COOKIE_NAME, requireSupabaseBrowserConfig } from './env'

// 브라우저용 클라이언트(publishable 키). 테이블은 RLS가 막으므로 로그인한 사용자 권한으로만 읽힌다.
export function createClient() {
  const { url, key } = requireSupabaseBrowserConfig()
  return createBrowserClient<Database>(url, key, { cookieOptions: { name: AUTH_COOKIE_NAME } })
}
