import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'
import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// @supabase/ssr는 가짜로 바꾼다. 가짜 클라이언트의 getSession()이 fake.behaviour대로
// setAll을 부르고 결과를 돌려준다(실제 Supabase에 접속하지 않는다).
type SetAll = (
  cookies: { name: string; value: string; options: Record<string, unknown> }[],
  headers: Record<string, string>,
) => void

const fake = vi.hoisted(() => ({
  behaviour: 'valid' as 'valid' | 'refreshed' | 'dead' | 'network' | 'throws',
  createServerClient: vi.fn(),
  seenCookies: [] as { name: string; value: string }[],
}))

vi.mock('@supabase/ssr', () => ({
  createServerClient: fake.createServerClient,
}))

import { AUTH_COOKIE_NAME } from '@/lib/supabase/env'
import { config, proxy } from '@/proxy'

const NO_STORE = 'private, no-cache, no-store, must-revalidate, max-age=0'

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:56421')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'test-publishable-key')
  fake.behaviour = 'valid'
  fake.createServerClient.mockReset()
  fake.createServerClient.mockImplementation(
    (_url: string, _key: string, options: { cookies: { getAll: () => { name: string; value: string }[]; setAll: SetAll } }) => ({
      auth: {
        getSession: vi.fn(async () => {
          fake.seenCookies = options.cookies.getAll()
          const headers = { 'Cache-Control': NO_STORE, Expires: '0', Pragma: 'no-cache' }
          switch (fake.behaviour) {
            case 'valid':
              return { data: { session: { access_token: 'still-valid' } }, error: null }
            case 'refreshed':
              options.cookies.setAll([{ name: AUTH_COOKIE_NAME, value: 'new-session', options: { path: '/', sameSite: 'lax' } }], headers)
              return { data: { session: { access_token: 'new' } }, error: null }
            case 'dead':
              options.cookies.setAll([{ name: AUTH_COOKIE_NAME, value: '', options: { path: '/', maxAge: 0 } }], headers)
              return { data: { session: null }, error: new AuthApiError('Invalid Refresh Token: Already Used', 400, 'refresh_token_already_used') }
            case 'network':
              return { data: { session: null }, error: new AuthRetryableFetchError('fetch failed', 0) }
            case 'throws':
              throw new Error('뜻밖의 오류')
          }
        }),
      },
    }),
  )
})

afterEach(() => {
  vi.unstubAllEnvs()
})

function request(path: string, cookie = '', method = 'GET') {
  return new NextRequest(`http://localhost:3210${path}`, {
    method,
    headers: cookie ? { cookie } : undefined,
  })
}

const session = `${AUTH_COOKIE_NAME}=base64-session`

describe('proxy 길 나누기', () => {
  it('쿠키 없는 /houses는 /login으로 보내고 Supabase 클라이언트를 만들지 않는다', async () => {
    const response = await proxy(request('/houses'))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost:3210/login')
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })

  it('쿠키 없는 첫 화면(/)도 /login으로 보낸다', async () => {
    expect((await proxy(request('/'))).headers.get('location')).toBe('http://localhost:3210/login')
  })

  it.each(['/s/abc', '/login', '/unavailable', '/viewer/viewer.js', '/_next/static/chunks/app.js'])(
    '쿠키 없어도 %s는 통과시킨다',
    async (path) => {
      const response = await proxy(request(path))
      expect(response.status).toBe(200)
      expect(response.headers.get('location')).toBeNull()
      expect(fake.createServerClient).not.toHaveBeenCalled()
    },
  )

  it.each(['/s/abc', '/viewer/viewer.js', '/unavailable?next=%2Fhouses'])('세션 쿠키가 있어도 %s는 Supabase를 부르지 않는다', async (path) => {
    const response = await proxy(request(path, session))
    expect(response.status).toBe(200)
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })

  it('쿠키 있는 /login은 세션이 살아 있으면 /houses로 보낸다', async () => {
    const response = await proxy(request('/login', session))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost:3210/houses')
  })

  it('쿠키 있는 /login인데 세션이 끝났으면 /login?reason=session으로 보낸다(되돌이 없음)', async () => {
    fake.behaviour = 'dead'
    const response = await proxy(request('/login', session))
    expect(response.headers.get('location')).toBe('http://localhost:3210/login?reason=session')
  })

  it('나뉜 쿠키 조각(.0)만 있어도 로그인으로 본다', async () => {
    const response = await proxy(request('/login', `${AUTH_COOKIE_NAME}.0=part`))
    expect(response.headers.get('location')).toBe('http://localhost:3210/houses')
  })

  it('다른 앱의 Supabase 쿠키는 로그인으로 보지 않는다', async () => {
    const response = await proxy(request('/houses', 'sb-127-auth-token=other-app'))
    expect(response.headers.get('location')).toBe('http://localhost:3210/login')
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })

  it('/login?reason=session은 남은 세션 쿠키를 지우고 로그인 화면을 보여 준다(Supabase 안 부름)', async () => {
    const response = await proxy(request('/login?reason=session', `${session}; ${AUTH_COOKIE_NAME}.1=part`))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    const cleared = response.cookies.getAll().map((c) => [c.name, c.value])
    expect(cleared).toEqual(
      expect.arrayContaining([
        [AUTH_COOKIE_NAME, ''],
        [`${AUTH_COOKIE_NAME}.1`, ''],
      ]),
    )
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })

  it('/login으로 가는 POST(로그인 Server Action)는 보내거나 지우거나 갱신하지 않는다', async () => {
    const response = await proxy(request('/login?reason=session', session, 'POST'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })

  it('matcher는 정적 파일과 뷰어 산출물을 거치지 않게 한다', () => {
    expect(config.matcher).toEqual([expect.stringContaining('_next/static')])
    expect(config.matcher[0]).toContain('viewer/')
  })

  it('matcher는 파이썬 생성기 함수(/api/generate)를 거치지 않게 한다(쿠키 없는 서버 요청이 /login으로 가지 않게)', () => {
    const pattern = new RegExp(`^${config.matcher[0]}$`)
    expect(pattern.test('/api/generate')).toBe(false)
    expect(pattern.test('/houses')).toBe(true)
    expect(pattern.test('/apiary')).toBe(true)
  })
})

describe('proxy 세션 갱신', () => {
  it('살아 있는 세션은 쿠키를 바꾸지 않고 통과시킨다', async () => {
    const response = await proxy(request('/houses', session))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
    expect(fake.createServerClient).toHaveBeenCalledTimes(1)
    expect(fake.createServerClient.mock.calls[0][2]).toMatchObject({ cookieOptions: { name: AUTH_COOKIE_NAME } })
    expect(fake.seenCookies).toEqual([{ name: AUTH_COOKIE_NAME, value: 'base64-session' }])
  })

  it('갱신된 쿠키와 캐시 금지 헤더를 응답에 싣고, 요청에도 실어 이번 렌더가 새 토큰을 쓴다', async () => {
    fake.behaviour = 'refreshed'
    const response = await proxy(request('/houses', `${session}; fpa-lang=en`))
    expect(response.status).toBe(200)
    expect(response.cookies.get(AUTH_COOKIE_NAME)?.value).toBe('new-session')
    expect(response.headers.get('cache-control')).toBe(NO_STORE)
    // NextResponse.next({ request: { headers } })로 넘긴 요청 쿠키(서버 컴포넌트가 보는 값)
    expect(response.headers.get('x-middleware-request-cookie')).toContain(`${AUTH_COOKIE_NAME}=new-session`)
    expect(response.headers.get('x-middleware-request-cookie')).toContain('fpa-lang=en')
  })

  it('Server Action(POST)도 갱신된 쿠키를 받는다', async () => {
    fake.behaviour = 'refreshed'
    const response = await proxy(request('/houses/abc', session, 'POST'))
    expect(response.status).toBe(200)
    expect(response.cookies.get(AUTH_COOKIE_NAME)?.value).toBe('new-session')
  })

  it('갱신에 실패하면(만료·무효) /login?reason=session으로 보내고 쿠키를 지운다', async () => {
    fake.behaviour = 'dead'
    const response = await proxy(request('/houses', session))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost:3210/login?reason=session')
    expect(response.cookies.get(AUTH_COOKIE_NAME)?.value).toBe('')
  })

  it('갱신에 실패한 POST는 보내지 않고 넘긴다(requireUser가 거절한다)', async () => {
    fake.behaviour = 'dead'
    const response = await proxy(request('/houses/abc', session, 'POST'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-request-cookie')).not.toContain('base64-session')
  })

  it('Supabase에 연결할 수 없으면(network) 화면 이동은 안내 화면으로 보내고 쿠키는 지우지 않는다', async () => {
    fake.behaviour = 'network'
    const response = await proxy(request('/houses?sort=new', session))
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost:3210/unavailable?next=%2Fhouses%3Fsort%3Dnew')
    expect(response.cookies.getAll()).toEqual([])
  })

  it('Supabase에 연결할 수 없어도 Server Action(POST)은 넘긴다', async () => {
    fake.behaviour = 'network'
    const response = await proxy(request('/houses/abc', session, 'POST'))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
  })

  it('쿠키 있는 /login인데 Supabase에 연결할 수 없으면 안내 화면으로 보낸다', async () => {
    fake.behaviour = 'network'
    const response = await proxy(request('/login', session))
    expect(response.headers.get('location')).toBe('http://localhost:3210/unavailable?next=%2Fhouses')
    expect(response.cookies.getAll()).toEqual([])
  })

  it('예상하지 못한 예외(throws)면 막지 않고 쿠키도 지우지 않는다', async () => {
    fake.behaviour = 'throws'
    const response = await proxy(request('/houses', session))
    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
    expect(response.cookies.getAll()).toEqual([])
  })

  it('Supabase 클라이언트에 장애 감지 fetch를 넘긴다', async () => {
    await proxy(request('/houses', session))
    expect(fake.createServerClient.mock.calls[0][2]).toMatchObject({ global: { fetch: expect.any(Function) } })
  })

  it('통과시킬 때 지금 주소를 요청 헤더(x-fpa-path)에 실어 requireUser가 안내 화면의 돌아갈 곳으로 쓴다', async () => {
    const response = await proxy(request('/houses/abc?tab=quote', session))
    expect(response.headers.get('x-middleware-request-x-fpa-path')).toBe('/houses/abc?tab=quote')
  })

  it('Supabase 주소가 설정돼 있지 않으면 클라이언트를 만들지 않고 통과시킨다', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    const response = await proxy(request('/houses', session))
    expect(response.status).toBe(200)
    expect(response.cookies.getAll()).toEqual([])
    expect(fake.createServerClient).not.toHaveBeenCalled()
  })
})
