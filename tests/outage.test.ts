import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { safeNext, unavailableUrl } from '@/lib/auth/unavailable'
import {
  createOutageGuard,
  DOWN,
  FAILURE_LIMIT,
  isOutageError,
  isOutageStatus,
  SupabaseUnavailableError,
  untilDown,
} from '@/lib/supabase/outage'

afterEach(() => {
  vi.unstubAllGlobals()
})

type Handler = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

function stubFetch(handler: Handler) {
  const fn = vi.fn(handler)
  vi.stubGlobal('fetch', fn)
  return fn
}

/** 답하지 않는 서버. 신호가 취소되면 그 이유로 실패한다. */
const hang: Handler = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  })

describe('createOutageGuard', () => {
  it('정상 응답은 그대로 돌려주고 멈춤으로 보지 않는다', async () => {
    const base = stubFetch(async () => new Response('{}', { status: 200 }))
    const guard = createOutageGuard()
    const response = await guard.fetch('http://supabase.test/auth/v1/user')
    expect(response.status).toBe(200)
    expect(guard.isDown()).toBe(false)
    expect(base).toHaveBeenCalledTimes(1)
  })

  it('4xx(토큰 만료·무효 등)는 몇 번이 와도 실패로 세지 않는다', async () => {
    stubFetch(async () => new Response('{}', { status: 400 }))
    const guard = createOutageGuard()
    for (let i = 0; i < FAILURE_LIMIT + 2; i++) await guard.fetch('http://supabase.test/auth/v1/token')
    expect(guard.isDown()).toBe(false)
  })

  it(`5xx·52x가 ${FAILURE_LIMIT}번 쌓이면 멈춤으로 보고, 그 뒤 호출은 네트워크에 보내지 않고 바로 실패시킨다`, async () => {
    const base = stubFetch(async () => new Response('', { status: 526 }))
    const guard = createOutageGuard()
    for (let i = 0; i < FAILURE_LIMIT; i++) {
      expect(guard.isDown()).toBe(false)
      expect((await guard.fetch('http://supabase.test/auth/v1/token')).status).toBe(526)
    }
    expect(guard.isDown()).toBe(true)
    await expect(guard.down).resolves.toBeUndefined()
    await expect(guard.fetch('http://supabase.test/auth/v1/token')).rejects.toBeInstanceOf(SupabaseUnavailableError)
    expect(base).toHaveBeenCalledTimes(FAILURE_LIMIT)
  })

  it('연결 실패(예외)도 실패로 센다', async () => {
    stubFetch(async () => {
      throw new TypeError('fetch failed')
    })
    const guard = createOutageGuard()
    for (let i = 0; i < FAILURE_LIMIT; i++) await expect(guard.fetch('http://supabase.test')).rejects.toThrow('fetch failed')
    expect(guard.isDown()).toBe(true)
  })

  it('응답이 시간 안에 오지 않으면 요청을 취소하고 그 한 번으로 멈춤으로 본다', async () => {
    let seen: AbortSignal | null | undefined
    stubFetch((input, init) => {
      seen = init?.signal
      return hang(input, init)
    })
    const guard = createOutageGuard({ timeoutMs: 20 })
    await expect(guard.fetch('http://supabase.test')).rejects.toBeDefined()
    expect(seen?.aborted).toBe(true)
    expect(guard.isDown()).toBe(true)
  })

  it('부른 쪽이 스스로 취소한 요청은 실패로 세지 않는다', async () => {
    stubFetch(hang)
    const guard = createOutageGuard()
    const controller = new AbortController()
    const pending = guard.fetch('http://supabase.test', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toBeDefined()
    expect(guard.isDown()).toBe(false)
  })
})

describe('untilDown', () => {
  it('일이 먼저 끝나면 그 결과를 준다', async () => {
    await expect(untilDown(createOutageGuard(), Promise.resolve('ok'))).resolves.toBe('ok')
  })

  it('멈춤으로 판단되면 끝나지 않는 일(재시도 중인 갱신)을 기다리지 않고 DOWN을 준다', async () => {
    stubFetch(async () => new Response('', { status: 503 }))
    const guard = createOutageGuard()
    const result = untilDown(guard, new Promise<string>(() => {}))
    for (let i = 0; i < FAILURE_LIMIT; i++) await guard.fetch('http://supabase.test')
    await expect(result).resolves.toBe(DOWN)
  })
})

describe('연결 문제 판단', () => {
  it.each([
    ['재시도할 수 있는 응답 오류(526)', new AuthRetryableFetchError('HTTP 526', 526), true],
    ['연결 실패(상태 0)', new AuthRetryableFetchError('fetch failed', 0), true],
    ['5xx API 오류', new AuthApiError('project paused', 540, undefined), true],
    ['갱신 토큰 무효(세션 끝남)', new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'), false],
    ['세션 없음', new AuthSessionMissingError(), false],
    ['보통 Error', new Error('뜻밖의 오류'), false],
    ['없음', null, false],
  ])('%s → %s', (_name, error, expected) => {
    expect(isOutageError(error)).toBe(expected)
  })

  it('PostgREST 상태값은 0(연결 실패)과 5xx만 연결 문제로 본다', () => {
    expect([0, 500, 503, 526].map(isOutageStatus)).toEqual([true, true, true, true])
    expect([200, 400, 401, 404, 406].map(isOutageStatus)).toEqual([false, false, false, false, false])
  })
})

describe('안내 화면 주소', () => {
  it('돌아갈 앱 안 주소를 next에 싣는다', () => {
    expect(unavailableUrl('/houses/abc?tab=quote')).toBe('/unavailable?next=%2Fhouses%2Fabc%3Ftab%3Dquote')
  })

  it.each([
    ['/houses/abc?tab=quote', '/houses/abc?tab=quote'],
    ['/settings', '/settings'],
    [undefined, '/houses'],
    [['/settings', '/houses'], '/houses'],
    ['', '/houses'],
    ['houses', '/houses'],
    ['//evil.example', '/houses'],
    ['/\\evil.example', '/houses'],
    ['/\t/evil.example', '/houses'],
    ['https://evil.example', '/houses'],
    ['/unavailable?next=%2Fhouses', '/houses'],
    ['/login', '/houses'],
  ])('safeNext(%j)는 %s로 돌려보낸다(다른 사이트나 되돌이로 보내지 않는다)', (next, expected) => {
    expect(safeNext(next)).toBe(expected)
  })
})
