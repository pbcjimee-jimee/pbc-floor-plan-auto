import { beforeEach, describe, expect, it, vi } from 'vitest'

// Supabase와 Next의 redirect는 가짜로 바꾼다.
type Profile = { email: string; role: string; is_active: boolean } | null

const fake = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  authError: null as Error | null,
  profile: null as { email: string; role: string; is_active: boolean } | null,
  profileError: null as Error | null,
  configured: true,
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
}))

vi.mock('next/navigation', () => ({ redirect: fake.redirect }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => {
    if (!fake.configured) throw new Error('설정 없음')
    return {
      auth: {
        getUser: vi.fn(async () => ({ data: { user: fake.user }, error: fake.authError })),
      },
      from: vi.fn((table: string) => {
        expect(table).toBe('user_profiles')
        return {
          select: vi.fn(() => ({
            eq: vi.fn((column: string, value: string) => {
              expect([column, value]).toEqual(['id', fake.user?.id])
              return { maybeSingle: vi.fn(async () => ({ data: fake.profile, error: fake.profileError })) }
            }),
          })),
        }
      }),
    }
  }),
}))

import { getOptionalUser, requireUser, SESSION_ENDED_PATH } from '@/lib/auth/session'

function setProfile(profile: Profile) {
  fake.profile = profile
}

describe('requireUser', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake.user = { id: 'user-1', email: 'Staff@Example.test' }
    fake.authError = null
    fake.profileError = null
    fake.configured = true
    setProfile({ email: 'staff@example.test', role: 'staff', is_active: true })
  })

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
})
