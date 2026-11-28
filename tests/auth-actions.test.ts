import { beforeEach, describe, expect, it, vi } from 'vitest'

const fake = vi.hoisted(() => ({
  lang: 'ko' as string | undefined,
  configured: true,
  signInWithPassword: vi.fn(),
  signOut: vi.fn(async () => ({ error: null })),
  profile: { is_active: true } as { is_active: boolean } | null,
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`)
  }),
}))

vi.mock('next/navigation', () => ({ redirect: fake.redirect }))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => (name === 'fpa-lang' && fake.lang ? { name, value: fake.lang } : undefined),
  })),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => {
    if (!fake.configured) throw new Error('설정 없음')
    return {
      auth: { signInWithPassword: fake.signInWithPassword, signOut: fake.signOut },
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle: vi.fn(async () => ({ data: fake.profile, error: null })) })),
        })),
      })),
    }
  }),
}))

import { signIn, signOut } from '@/lib/actions/auth'

function form(values: Record<string, string>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.set(key, value)
  return data
}

describe('signIn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake.lang = 'ko'
    fake.configured = true
    fake.profile = { is_active: true }
  })

  it.each([
    ['빈 값', {}, ['email', 'password']],
    ['빈 문자열', { email: '', password: '' }, ['email', 'password']],
    ['이메일 아님', { email: 'not-an-email', password: 'pw' }, ['email']],
    ['비밀번호 없음', { email: 'staff@example.test', password: '' }, ['password']],
  ])('%s은 Zod가 거부하고 Supabase를 부르지 않는다', async (_name, values, fields) => {
    const result = await signIn(null, form(values))
    expect(result).toEqual({
      ok: false,
      error: { code: 'validation', message: '이메일 주소와 비밀번호를 확인해 주세요.', fields },
    })
    expect(fake.signInWithPassword).not.toHaveBeenCalled()
  })

  it('이메일 앞뒤 공백과 대문자를 정리해 보낸다', async () => {
    fake.signInWithPassword.mockResolvedValueOnce({ data: { user: { id: 'u1' } }, error: null })
    await expect(signIn(null, form({ email: '  Staff@Example.TEST ', password: 'pw' }))).rejects.toThrow(
      'redirect:/houses',
    )
    expect(fake.signInWithPassword).toHaveBeenCalledWith({ email: 'staff@example.test', password: 'pw' })
  })

  it('Supabase가 어떤 오류를 주든 같은 문구를 돌려준다(계정이 있는지 드러내지 않는다)', async () => {
    const errors = [
      new Error('Invalid login credentials'),
      new Error('Email not confirmed'),
      new Error('User not found'),
    ]
    const messages = new Set<string>()
    for (const error of errors) {
      fake.signInWithPassword.mockResolvedValueOnce({ data: { user: null }, error })
      const result = await signIn(null, form({ email: 'someone@example.test', password: 'wrong' }))
      expect(result?.ok).toBe(false)
      if (result && !result.ok) {
        expect(result.error.code).toBe('auth')
        expect(result.error.message).not.toContain(error.message)
        messages.add(result.error.message)
      }
    }
    expect([...messages]).toEqual(['이메일 또는 비밀번호가 맞지 않습니다.'])
  })

  it('프로필이 없거나 비활성이면 로그아웃시키고 같은 문구를 돌려준다', async () => {
    for (const profile of [null, { is_active: false }]) {
      fake.profile = profile
      fake.signInWithPassword.mockResolvedValueOnce({ data: { user: { id: 'u2' } }, error: null })
      const result = await signIn(null, form({ email: 'old@example.test', password: 'right' }))
      expect(result).toEqual({ ok: false, error: { code: 'auth', message: '이메일 또는 비밀번호가 맞지 않습니다.' } })
    }
    expect(fake.signOut).toHaveBeenCalledTimes(2)
    expect(fake.redirect).not.toHaveBeenCalled()
  })

  it('네트워크 예외는 내용을 숨기고 일반 문구로 돌려준다', async () => {
    fake.signInWithPassword.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:56421'))
    const result = await signIn(null, form({ email: 'staff@example.test', password: 'pw' }))
    expect(result).toEqual({
      ok: false,
      error: { code: 'internal', message: '로그인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.' },
    })
  })

  it('Supabase 설정이 없으면 config 오류를 돌려준다', async () => {
    fake.configured = false
    const result = await signIn(null, form({ email: 'staff@example.test', password: 'pw' }))
    expect(result?.ok === false && result.error.code).toBe('config')
  })

  it('언어 쿠키가 en이면 영어 문구를 돌려준다', async () => {
    fake.lang = 'en'
    const result = await signIn(null, form({}))
    expect(result?.ok === false && result.error.message).toBe('Check your email address and password.')
  })

  it('활성 프로필이면 /houses로 보낸다', async () => {
    fake.signInWithPassword.mockResolvedValueOnce({ data: { user: { id: 'u1' } }, error: null })
    await expect(signIn(null, form({ email: 'staff@example.test', password: 'pw' }))).rejects.toThrow(
      'redirect:/houses',
    )
    expect(fake.signOut).not.toHaveBeenCalled()
  })
})

describe('signOut', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fake.configured = true
  })

  it('이 기기의 세션을 끝내고 로그인 화면으로 보낸다', async () => {
    await expect(signOut()).rejects.toThrow('redirect:/login?reason=signed-out')
    expect(fake.signOut).toHaveBeenCalledWith({ scope: 'local' })
  })

  it('Supabase 설정이 없어도 로그인 화면으로 보낸다', async () => {
    fake.configured = false
    await expect(signOut()).rejects.toThrow('redirect:/login?reason=signed-out')
  })
})
