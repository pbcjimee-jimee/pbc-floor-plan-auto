import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import type { Database } from './database.types'
import { AUTH_COOKIE_NAME, requireSupabaseBrowserConfig } from './env'

// 서버(Server Component·Server Action·Route Handler)용 클라이언트. 요청의 로그인 쿠키로
// 그 사용자 권한(RLS)을 쓴다. 설정이 없으면 예외를 던진다.
// fetch를 주면 모든 Supabase 호출에 쓴다(로그인 확인은 lib/supabase/outage.ts의 장애 감지 fetch를 넘긴다).
export async function createClient(options: { fetch?: typeof fetch } = {}) {
  const { url, key } = requireSupabaseBrowserConfig()
  const cookieStore = await cookies()

  return createServerClient<Database>(url, key, {
    ...(options.fetch ? { global: { fetch: options.fetch } } : {}),
    cookieOptions: { name: AUTH_COOKIE_NAME },
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options)
        } catch {
          // Server Component 렌더 중에는 쿠키를 쓸 수 없다(읽기 전용). Server Action에서는 저장된다.
        }
      },
    },
  })
}
