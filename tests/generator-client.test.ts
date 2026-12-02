import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GENERATOR_TIMEOUT_MS, generateModel } from '@/lib/generator/client'

const SECRET = 'secret-value-that-must-not-leak-7f3a'
const ADDRESS = 'http://127.0.0.1:8787/api/generate'

const model = {
  meta: { id: 'bellara', title: '4 Bellara Avenue', levels: [{ ko: '1층', en: 'Ground' }] },
  rows: [{ l: 0, c: 'walls', o: 'bed1', n: 10.5, g: 12, d: 1.5 }],
  faces: { '0|bed1|walls|bed1': [[0, 0, 0]] },
  lines: {},
  names: { bed1: ['Bedroom 1', '침실 1'] },
  opens: { D1: [0, 0.9, 2.1, 0, ['bed1'], 'door'] },
  levels: [{ bed1: 6 }],
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.stubEnv('GENERATOR_URL', ADDRESS)
  vi.stubEnv('GENERATOR_SECRET', SECRET)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function expectNoSecret(value: unknown) {
  expect(JSON.stringify(value)).not.toContain(SECRET)
}

describe('generateModel', () => {
  it('200이면 표시 모델을 돌려주고, 비밀값은 헤더로만 보낸다', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true, model }))
    const source = { meta: { id: 'bellara', title: '4 Bellara Avenue' } }

    const result = await generateModel(source)

    expect(result).toEqual({ ok: true, data: model })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(ADDRESS)
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('x-fpa-secret')).toBe(SECRET)
    expect(JSON.parse(String(init?.body))).toEqual({ house: source })
    expect(String(init?.body)).not.toContain(SECRET)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('GENERATOR_URL이 없으면 Vercel 운영 도메인의 /api/generate를 부른다', async () => {
    vi.stubEnv('GENERATOR_URL', '')
    vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'fpa.example.vercel.app')
    fetchMock.mockResolvedValue(json(200, { ok: true, model }))

    const result = await generateModel({})

    expect(result.ok).toBe(true)
    expect(fetchMock.mock.calls[0][0]).toBe('https://fpa.example.vercel.app/api/generate')
  })

  it('422면 code house와 서비스가 준 메시지', async () => {
    const message = '방 bed1: 천장 높이(ceiling.rl 5.9)가 바닥(rl 6)보다 높아야 합니다'
    fetchMock.mockResolvedValue(json(422, { ok: false, error: { type: 'house', message } }))
    const result = await generateModel({})
    expect(result).toEqual({ ok: false, error: { code: 'house', message } })
  })

  it.each([
    [401, { ok: false, error: { type: 'auth', message: '비밀값이 없거나 맞지 않습니다' } }],
    [500, { ok: false, error: { type: 'internal', message: '생성 중 오류가 났습니다' } }],
    [413, { ok: false, error: { type: 'too_large', message: '본문은 2 MB 이하여야 합니다' } }],
  ])('%i이면 code generator(비밀값 없음)', async (status, body) => {
    fetchMock.mockResolvedValue(json(status, body))
    const result = await generateModel({})
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('generator')
    expect(result.error.message).toContain(String(status))
    expectNoSecret(result)
  })

  it('연결 실패면 code generator, 오류 내용(주소)을 싣지 않는다', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed: connect ECONNREFUSED ${ADDRESS} ${SECRET}`))
    const result = await generateModel({})
    expect(result).toEqual({ ok: false, error: { code: 'generator', message: '생성기 서비스에 연결하지 못했습니다.' } })
    expectNoSecret(result)
  })

  it('20초 안에 답이 없으면 code generator', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
      const controller = new AbortController()
      controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      return controller.signal
    })
    fetchMock.mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted()
      return json(200, { ok: true, model })
    })

    const result = await generateModel({})

    expect(timeout).toHaveBeenCalledWith(GENERATOR_TIMEOUT_MS)
    expect(GENERATOR_TIMEOUT_MS).toBe(20_000)
    expect(result).toEqual({
      ok: false,
      error: { code: 'generator', message: '생성기 서비스가 20초 안에 응답하지 않았습니다.' },
    })
    expectNoSecret(result)
  })

  it('200이어도 모델 형태가 아니면 code generator', async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true, model: { meta: {} } }))
    const result = await generateModel({})
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('generator')
  })

  it('422인데 본문이 JSON이 아니어도 code house', async () => {
    fetchMock.mockResolvedValue(new Response('not json', { status: 422 }))
    const result = await generateModel({})
    expect(result).toEqual({ ok: false, error: { code: 'house', message: '생성기가 집 원본을 거부했습니다.' } })
  })

  it('주소나 비밀값이 설정되지 않았으면 부르지 않는다', async () => {
    vi.stubEnv('GENERATOR_SECRET', '')
    const result = await generateModel({})
    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('generator')
  })

  it('실패해도 콘솔에 비밀값을 찍지 않는다', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    )
    fetchMock.mockResolvedValueOnce(json(401, {}))
    await generateModel({})
    fetchMock.mockRejectedValueOnce(new Error(SECRET))
    await generateModel({})
    for (const spy of spies) for (const call of spy.mock.calls) expectNoSecret(call)
  })
})
