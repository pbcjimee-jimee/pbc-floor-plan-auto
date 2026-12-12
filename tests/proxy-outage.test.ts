import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTH_COOKIE_NAME } from '@/lib/supabase/env'
import { proxy } from '@/proxy'

// 2026-12-12 장애를 실제 @supabase/ssr·auth-js로 되풀이한다(proxy.test.ts와 달리 Supabase 라이브러리를 가짜로 바꾸지 않는다).
// Supabase가 다시 켜지는 동안 모든 요청에 526을 돌려줬고, 접근 토큰이 끝난 세션은 갱신이 필요했다.
// auth-js는 갱신을 30초 가까이 다시 시도하므로(200ms, 400ms, 800ms, …) 고치기 전에는 화면이 그만큼 멈췄다.

function expiredSessionCookie(): string {
  const now = Math.floor(Date.now() / 1000)
  const session = {
    access_token: 'expired-access-token',
    refresh_token: 'refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: now - 60,
    user: {
      id: 'user-1',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'staff@example.test',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
    },
  }
  return `${AUTH_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`
}

let calls: string[]

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:56421')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      calls.push(String(input))
      return new Response('', { status: 526 })
    }),
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

function request(path: string, method = 'GET') {
  return new NextRequest(`http://localhost:3210${path}`, { method, headers: { cookie: expiredSessionCookie() } })
}

describe('Supabase가 응답하지 않을 때 proxy', () => {
  it('화면 이동은 오래 기다리지 않고 안내 화면으로 보내며 세션 쿠키는 그대로 둔다', async () => {
    const started = Date.now()
    const response = await proxy(request('/houses/abc?tab=quote'))
    expect(Date.now() - started).toBeLessThan(3000)
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(
      'http://localhost:3210/unavailable?next=%2Fhouses%2Fabc%3Ftab%3Dquote',
    )
    expect(response.cookies.getAll()).toEqual([])
    // 갱신 요청만 3번 보내고, 멈춤으로 판단한 뒤로는 보내지 않는다.
    expect(calls).toHaveLength(3)
    expect(calls.every((url) => url.includes('/auth/v1/token'))).toBe(true)
  }, 5000)

  it('쿠키 있는 /login도 안내 화면으로 보낸다(로그인이 풀리지 않게)', async () => {
    const response = await proxy(request('/login'))
    expect(response.headers.get('location')).toBe('http://localhost:3210/unavailable?next=%2Fhouses')
    expect(response.cookies.getAll()).toEqual([])
  }, 5000)

  it('Server Action(POST)은 보내지 않고 넘긴다(화면이 고치던 내용을 잃지 않게. requireUser가 오류를 낸다)', async () => {
    const response = await proxy(request('/houses/abc', 'POST'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
  }, 5000)
})
