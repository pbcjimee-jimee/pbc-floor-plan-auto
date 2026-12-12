import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Supabase와 Next의 redirect·headers는 가짜로 바꾼다.
type Profile = { email: string; role: string; is_active: boolean } | null
type ClientOptions = { fetch?: typeof fetch } | undefined

const fake = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  authError: null as Error | null,
  /** 있으면 getUser 대신 부른다(장애 흉내). createClient에 넘어온 옵션을 받는다. */
  getUser: null as ((options: ClientOptions) => Promise<unknown>) | null,
  profile: null as { email: string; role: string; is_active: boolean } | null,
  profileError: null as Error | null,
  profileStatus: 200,
  headers: new Map<string, string>(),
  configured: true,
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
}))

vi.mock('next/navigation', () => ({ redirect: fake.redirect }))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => ({
    get: (name: string) => fake.headers.get(name) ?? null,
    has: (name: string) => fake.headers.has(name),
  })),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async (options?: ClientOptions) => {
    if (!fake.configured) throw new Error('설정 없음')
    return {
      auth: {
        getUser: vi.fn(async () =>
          fake.getUser ? fake.getUser(options) : { data: { user: fake.user }, error: fake.authError },
        ),
      },
      from: vi.fn((table: string) => {
        expect(table).toBe('user_profiles')
        return {
          select: vi.fn(() => ({
            eq: vi.fn((column: string, value: string) => {
              expect([column, value]).toEqual(['id', fake.user?.id])
              return {
                maybeSingle: vi.fn(async () => ({
                  data: fake.profile,
                  error: fake.profileError,
                  status: fake.profileStatus,
                })),
              }
            }),
          })),
        }
      }),
    }
  }),
}))

import { getOptionalUser, requireUser, SESSION_ENDED_PATH } from '@/lib/auth/session'
import { SupabaseUnavailableError } from '@/lib/supabase/outage'

function reset() {
  vi.clearAllMocks()
  fake.user = { id: 'user-1', email: 'Staff@Example.test' }
  fake.authError = null
  fake.getUser = null
  fake.profileError = null
  fake.profileStatus = 200
  fake.headers = new Map()
  fake.configured = true
  fake.profile = { email: 'staff@example.test', role: 'staff', is_active: true }
}

function setProfile(profile: Profile) {
  fake.profile = profile
}

describe('requireUser', () => {
  beforeEach(reset)

  it('세션이 없으면 로그인 화면으로 보낸다', async () => {
    fake.user = null
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
    expect(SESSION_ENDED_PATH.startsWith('/login')).toBe(true)
  })

  it('세션 확인이 실패해도 로그인 화면으로 보낸다', async () => {
    fake.authError = new Error('JWT expired')
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })

  it('프로필이 없으면 거부한다', async () => {
    setProfile(null)
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })

  it('비활성 프로필은 거부한다', async () => {
    setProfile({ email: 'staff@example.test', role: 'staff', is_active: false })
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })

  it('모르는 역할은 거부한다', async () => {
    setProfile({ email: 'staff@example.test', role: 'owner', is_active: true })
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })

  it('Supabase 설정이 없으면 거부한다', async () => {
    fake.configured = false
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })

  it('활성 프로필이면 {id, email, role}을 준다', async () => {
    await expect(requireUser()).resolves.toEqual({ id: 'user-1', email: 'staff@example.test', role: 'staff' })
    expect(fake.redirect).not.toHaveBeenCalled()
  })

  it('getOptionalUser는 보내지 않고 null을 준다', async () => {
    setProfile(null)
    await expect(getOptionalUser()).resolves.toBeNull()
    expect(fake.redirect).not.toHaveBeenCalled()
  })

  it('프로필 조회의 다른 오류(4xx)는 로그인 화면으로 보낸다', async () => {
    fake.profileError = new Error('bad request')
    fake.profileStatus = 400
    await expect(requireUser()).rejects.toThrow(`redirect:${SESSION_ENDED_PATH}`)
  })
})

describe('Supabase에 연결할 수 없을 때 requireUser', () => {
  beforeEach(reset)
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('세션 확인이 연결 오류면 로그아웃시키지 않고 안내 화면으로 보낸다(돌아갈 곳은 proxy가 실은 주소)', async () => {
    fake.user = null
    fake.authError = new AuthRetryableFetchError('HTTP 526', 526)
    fake.headers.set('x-fpa-path', '/houses/abc?tab=quote')
    await expect(requireUser()).rejects.toThrow('redirect:/unavailable?next=%2Fhouses%2Fabc%3Ftab%3Dquote')
  })

  it('돌아갈 주소가 없으면 집 목록으로 돌아가게 한다', async () => {
    fake.user = null
    fake.authError = new AuthRetryableFetchError('HTTP 526', 526)
    await expect(requireUser()).rejects.toThrow('redirect:/unavailable?next=%2Fhouses')
  })

  it('Server Action 안이면 화면을 옮기지 않고 SupabaseUnavailableError를 던진다(편집 내용이 남게)', async () => {
    fake.user = null
    fake.authError = new AuthRetryableFetchError('fetch failed', 0)
    fake.headers.set('next-action', 'action-id')
    await expect(requireUser()).rejects.toBeInstanceOf(SupabaseUnavailableError)
    expect(fake.redirect).not.toHaveBeenCalled()
  })

  it.each([0, 503])('프로필 조회가 연결 문제(상태 %i)면 안내 화면으로 보낸다', async (status) => {
    fake.profileError = new Error('upstream')
    fake.profileStatus = status
    await expect(requireUser()).rejects.toThrow('redirect:/unavailable?next=%2Fhouses')
  })

  it('getOptionalUser는 연결 문제를 unavailable로 알린다(null과 구분)', async () => {
    fake.user = null
    fake.authError = new AuthRetryableFetchError('HTTP 526', 526)
    await expect(getOptionalUser()).resolves.toBe('unavailable')
  })

  it('세션 갱신이 끝없이 다시 시도해도 기다리지 않고 바로 안내 화면으로 보낸다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 526 })))
    fake.getUser = async (options) => {
      // auth-js처럼 갱신을 보내고, 실패하면 계속 다시 시도한다(여기서는 끝나지 않는다).
      for (let i = 0; i < 3; i++) {
        await options?.fetch?.('http://127.0.0.1:56421/auth/v1/token?grant_type=refresh_token', { method: 'POST' })
      }
      return new Promise(() => {})
    }
    await expect(requireUser()).rejects.toThrow('redirect:/unavailable?next=%2Fhouses')
  }, 3000)
})
