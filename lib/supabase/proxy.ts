import { createServerClient } from '@supabase/ssr'
import type { NextRequest, NextResponse } from 'next/server'
import type { Database } from './database.types'
import { AUTH_COOKIE_NAME, getSupabasePublishableKey, getSupabaseUrl } from './env'
import { createOutageGuard, DOWN, isOutageError, untilDown } from './outage'

// proxy 전용: 세션 쿠키의 토큰이 곧 끝나면 갱신하고, 새 쿠키를 요청과 응답 양쪽에 싣는다.
// (@supabase/ssr의 middleware 방식. 서버 컴포넌트는 쿠키를 쓸 수 없어 여기서 갱신해야 한다.)
// 권한 판단은 하지 않는다. 사용자가 허용된 사람인지는 서버의 requireUser()가 확인한다.

/**
 * - ok: 세션이 살아 있다(필요하면 갱신했다).
 * - dead: 세션이 끝났다(갱신 토큰이 만료·무효). 쿠키는 지우는 쪽으로 바뀌었다.
 * - unavailable: Supabase가 응답하지 않는다(멈춤·다시 켜지는 중·네트워크). 쿠키를 건드리지 않는다.
 * - unknown: 판단하지 못했다(Supabase 설정 없음, 예상하지 못한 예외). 쿠키를 건드리지 않는다.
 */
export type SessionState = 'ok' | 'dead' | 'unavailable' | 'unknown'

type CookieToSet = { name: string; value: string; options: Parameters<NextResponse['cookies']['set']>[2] }

export type SessionRefresh = {
  state: SessionState
  /** 갱신된(또는 지울) 세션 쿠키와 캐시 금지 헤더를 응답에 싣는다. */
  apply: <R extends NextResponse>(response: R) => R
}

const noop: SessionRefresh = { state: 'unknown', apply: (response) => response }
const unavailable: SessionRefresh = { state: 'unavailable', apply: (response) => response }

/**
 * 세션 쿠키가 있는 요청에서만 부른다. request.cookies를 갱신된 값으로 바꿔 두므로,
 * 이어서 `NextResponse.next({ request: { headers: request.headers } })`로 넘기면
 * 같은 요청의 서버 컴포넌트·Server Action이 새 토큰을 본다.
 */
export async function refreshSession(request: NextRequest): Promise<SessionRefresh> {
  const url = getSupabaseUrl()
  const key = getSupabasePublishableKey()
  if (!url || !key) return noop

  const cookiesToSet: CookieToSet[] = []
  let headersToSet: Record<string, string> = {}
  const guard = createOutageGuard()

  const supabase = createServerClient<Database>(url, key, {
    global: { fetch: guard.fetch },
    cookieOptions: { name: AUTH_COOKIE_NAME },
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookies, headers) {
        for (const { name, value, options } of cookies) {
          request.cookies.set(name, value)
          cookiesToSet.push({ name, value, options })
        }
        headersToSet = { ...headersToSet, ...headers }
      },
    },
  })

  let state: SessionState
  try {
    // getSession()은 토큰이 끝나 갈 때만 Auth 서버에 갱신을 요청한다(그 밖에는 왕복 없음).
    // 돌려받은 사용자 정보는 검증된 것이 아니므로 권한 판단에 쓰지 않는다.
    // 갱신이 5xx·연결 실패로 다시 시도되는 동안 guard가 멈춤으로 보면 더 기다리지 않는다.
    const result = await untilDown(guard, supabase.auth.getSession())
    if (result === DOWN) return unavailable
    const { data, error } = result
    if (data.session) state = 'ok'
    else if (error && (isOutageError(error) || guard.isDown())) return unavailable // 쿠키를 지우지 않는다
    else state = 'dead'
  } catch {
    // 예상하지 못한 예외. 막지 않고 requireUser에 맡긴다.
    return noop
  }

  return {
    state,
    apply(response) {
      for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options)
      for (const [name, value] of Object.entries(headersToSet)) response.headers.set(name, value)
      return response
    },
  }
}
