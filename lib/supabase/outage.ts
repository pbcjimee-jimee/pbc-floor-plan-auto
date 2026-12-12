import { isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'

// Supabase가 멈췄거나 다시 켜지는 중일 때(5xx 응답, 연결 실패, 응답 없음) 오래 기다리지 않게 한다.
// auth-js는 토큰 갱신이 이런 오류로 실패하면 30초 가까이 다시 시도한다(200ms, 400ms, 800ms, …).
// 2026-12-12에는 그 때문에 화면이 30~55초씩 멈췄다.
//
// createOutageGuard()의 fetch를 Supabase 클라이언트에 넘기면, 한 요청 안에서
// - 실패가 FAILURE_LIMIT번 쌓이거나 응답이 REQUEST_TIMEOUT_MS 안에 오지 않으면 멈춤으로 보고 down을 푼다.
// - 그 뒤의 호출은 네트워크에 보내지 않고 바로 실패시킨다. 그래서 뒤에서 계속 도는 재시도가 나중에 토큰을
//   갱신해 놓고 새 쿠키를 놓치는 일(다음 요청에서 세션이 끊김)이 없다.
// 진행 중인 요청은 버리지 않는다(시간이 넘은 요청만 취소한다).

export const FAILURE_LIMIT = 3
export const REQUEST_TIMEOUT_MS = 8_000

export class SupabaseUnavailableError extends Error {
  constructor() {
    super('Supabase에 연결할 수 없습니다.')
    this.name = 'SupabaseUnavailableError'
  }
}

export type OutageGuard = {
  fetch: typeof fetch
  /** 멈춤으로 판단한 순간 풀린다. */
  down: Promise<void>
  isDown: () => boolean
}

export function createOutageGuard({ timeoutMs = REQUEST_TIMEOUT_MS }: { timeoutMs?: number } = {}): OutageGuard {
  let failures = 0
  let markDown = () => {}
  const down = new Promise<void>((resolve) => {
    markDown = resolve
  })
  const isDown = () => failures >= FAILURE_LIMIT
  const fail = (count: number) => {
    failures += count
    if (isDown()) markDown()
  }

  const guarded: typeof fetch = async (input, init) => {
    if (isDown()) throw new SupabaseUnavailableError()
    const timeout = AbortSignal.timeout(timeoutMs)
    const own = init?.signal
    try {
      const response = await globalThis.fetch(input, { ...init, signal: own ? AbortSignal.any([own, timeout]) : timeout })
      if (response.status >= 500) fail(1)
      return response
    } catch (error) {
      // 부른 쪽이 스스로 취소한 것은 Supabase 탓이 아니다. 응답이 없어 시간이 넘었으면 그 한 번으로 멈춤으로 본다.
      if (!own?.aborted) fail(timeout.aborted ? FAILURE_LIMIT : 1)
      throw error
    }
  }

  return { fetch: guarded, down, isDown }
}

export const DOWN = Symbol('supabase-down')

/** work가 끝나거나 guard가 멈춤으로 판단할 때까지 기다린다. 멈춤이면 DOWN. */
export function untilDown<T>(guard: OutageGuard, work: PromiseLike<T>): Promise<Awaited<T> | typeof DOWN> {
  return Promise.race([work, guard.down.then((): typeof DOWN => DOWN)])
}

/** Auth 오류가 '세션이 끝남'이 아니라 'Supabase가 응답하지 못함'인가. */
export function isOutageError(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true
  return isAuthError(error) && typeof error.status === 'number' && error.status >= 500
}

/** PostgREST 결과의 상태값이 연결 문제인가(0은 fetch 실패). */
export function isOutageStatus(status: number): boolean {
  return status === 0 || status >= 500
}
