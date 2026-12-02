import { beforeEach, describe, expect, it, vi } from 'vitest'

// 공유 화면의 집 읽기(lib/houses/shared.ts). Supabase는 가짜다(rpc 호출을 기록한다).

const fake = vi.hoisted(() => ({
  rpc: vi.fn(),
  createClient: vi.fn(),
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: fake.createClient }))

import { loadSharedHouse, SharedHouseUnavailableError } from '@/lib/houses/shared'

const TOKEN = 'Ab3_-'.repeat(8) + 'xyz' // 43자

const model = {
  meta: { id: 'bellara', title: '4 Bellara Avenue', levels: [{ ko: '1층', en: 'Ground' }] },
  rows: [{ l: 0, c: 'walls', o: 'bed1', n: 42 }],
  faces: {},
  lines: {},
  names: { bed1: ['Bedroom 1', '침실 1'] },
  opens: {},
  levels: [{ bed1: 6 }],
}

function shared(showPrices: boolean, estimate: Record<string, unknown>) {
  return {
    title: '4 Bellara Avenue',
    locality: 'North Narrabeen, NSW',
    status: 'draft',
    updated_at: '2026-11-28T03:00:00.000Z',
    show_prices: showPrices,
    model,
    estimate,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:56421'
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test'
  fake.createClient.mockImplementation(() => ({ rpc: fake.rpc }))
  fake.rpc.mockResolvedValue({ data: null, error: null })
})

describe('loadSharedHouse', () => {
  it('모양이 틀린 토큰은 rpc를 부르지 않고 null', async () => {
    for (const token of ['', 'abc', 'a'.repeat(42), 'a'.repeat(129), `${'a'.repeat(42)}=`, `${'a'.repeat(42)}/`, `${'a'.repeat(43)} `]) {
      expect(await loadSharedHouse(token), token).toBeNull()
    }
    expect(fake.rpc).not.toHaveBeenCalled()
    expect(fake.createClient).not.toHaveBeenCalled()
  })

  it('공개 키로 get_shared_house를 부르고, rpc가 null이면(없는 토큰·꺼진 토큰) null', async () => {
    expect(await loadSharedHouse(TOKEN)).toBeNull()
    expect(fake.createClient).toHaveBeenCalledWith(
      'http://127.0.0.1:56421',
      'sb_publishable_test',
      expect.objectContaining({ auth: expect.objectContaining({ persistSession: false }) }),
    )
    expect(fake.rpc).toHaveBeenCalledWith('get_shared_house', { p_token: TOKEN })
  })

  // 금액은 Calculate 브랜치로 옮겼다. 금액 표시가 켜진 예전 링크라도 단가는 나가지 않는다(5단계 작업 2, Review Focus 3).
  it.each([false, true])('show_prices:%s 어느 쪽이든 결과에 단가·금액 칸이 없다', async (showPrices) => {
    fake.rpc.mockResolvedValue({
      data: shared(showPrices, { rates: { walls: 23.5, ceil: 18 }, exclude: ['0|bed1|walls'], coats: { walls: 3 }, spread: 12, doorMode: 'count' }),
      error: null,
    })
    const house = await loadSharedHouse(TOKEN)
    expect(house).toMatchObject({ title: '4 Bellara Avenue', status: 'draft', model: { meta: { id: 'bellara' } } })
    expect(house).not.toHaveProperty('showPrices')
    expect(house?.estimate).toEqual({ exclude: ['0|bed1|walls'], items: [] })
    const text = JSON.stringify(house)
    for (const word of ['"rates"', '23.5', '"coats"', '"spread"', '"doorMode"', 'show_prices']) expect(text).not.toContain(word)
  })

  // 내부 메모(5단계 작업 6)는 직원만 본다. 공유 결과에는 그 자리가 없다.
  it('결과에 메모(notes)가 없다. DB가 실수로 내려도 버린다', async () => {
    fake.rpc.mockResolvedValue({ data: { ...shared(false, {}), notes: [{ body: 'internal-note-text' }] }, error: null })
    const house = await loadSharedHouse(TOKEN)
    expect(house).not.toHaveProperty('notes')
    expect(JSON.stringify(house)).not.toContain('internal-note-text')
  })

  it('결과에 source(집 원본)가 없다. DB가 실수로 내려도 버린다', async () => {
    fake.rpc.mockResolvedValue({ data: { ...shared(false, {}), source: { secret: 'house-source' } }, error: null })
    const house = await loadSharedHouse(TOKEN)
    expect(house).not.toHaveProperty('source')
    expect(JSON.stringify(house)).not.toContain('house-source')
  })

  it('rpc 오류는 null이 아니라 SharedHouseUnavailableError다(없는 링크와 장애를 섞지 않는다)', async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST301', message: 'boom' } })
    await expect(loadSharedHouse(TOKEN)).rejects.toBeInstanceOf(SharedHouseUnavailableError)

    fake.rpc.mockRejectedValue(new TypeError('fetch failed'))
    await expect(loadSharedHouse(TOKEN)).rejects.toBeInstanceOf(SharedHouseUnavailableError)
  })

  it('결과 형식이 틀리면 오류다(모델이 없음)', async () => {
    fake.rpc.mockResolvedValue({ data: { ...shared(false, {}), model: { nope: true } }, error: null })
    await expect(loadSharedHouse(TOKEN)).rejects.toBeInstanceOf(SharedHouseUnavailableError)
  })
})
