import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { renderModelSchema, type RenderModel } from '@/lib/generator/client'
import { emptyEstimate, parseEstimate, type Estimate } from '@/lib/houses/estimate'
import type { Database, HouseStatus, Json } from '@/lib/supabase/database.types'
import { requireSupabaseBrowserConfig } from '@/lib/supabase/env'

// 공유 화면(로그인 없음, app/s/[token])이 집을 읽는 곳. service role 키를 쓰지 않는다.
// DB 함수 public.get_shared_house(p_token)(supabase/migrations/20261128010000_share_rpc.sql)를
// 쿠키 없는 공개 키(anon) 클라이언트로 부른다. 테이블은 anon에게 닫혀 있고 이 함수만 열려 있다.
//   * 토큰 모양이 틀리면 DB를 부르지 않고 null.
//   * 없는 토큰과 꺼진 토큰은 함수가 똑같이 null을 준다(구별하지 않는다, Review Focus 1).
//   * DB 오류·형식이 틀린 결과는 null이 아니라 SharedHouseUnavailableError다(없는 링크와 장애를 섞지 않는다).
//   * show_prices가 꺼져 있으면 estimate.rates를 여기서도 한 번 더 지운다(Review Focus 5).
//   * 결과에 집 원본(source)은 없다(필요한 키만 골라 담는다).

/** 금액을 숨기면 rates 키 자체가 없다(빈 객체도 내려 보내지 않는다). */
export type SharedEstimate = Omit<Estimate, 'rates'> & { rates?: Estimate['rates'] }

export type SharedHouse = {
  title: string
  locality: string | null
  status: HouseStatus
  updatedAt: string
  showPrices: boolean
  model: RenderModel
  estimate: SharedEstimate
}

export class SharedHouseUnavailableError extends Error {
  constructor(reason: string) {
    super(`공유 화면의 집을 읽지 못했습니다: ${reason}`)
    this.name = 'SharedHouseUnavailableError'
  }
}

/** crypto.randomBytes(32)의 base64url은 43자다. 128자보다 긴 값은 받지 않는다. */
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43,128}$/

/** database.types.ts는 손으로 옮긴 타입이라 함수가 없다. 이 파일에서만 get_shared_house를 더한다. */
export type SharedDatabase = {
  public: Omit<Database['public'], 'Functions'> & {
    Functions: { get_shared_house: { Args: { p_token: string }; Returns: Json } }
  }
}

const resultSchema = z.object({
  title: z.string(),
  locality: z.string().nullable(),
  status: z.enum(['draft', 'confirmed']),
  updated_at: z.string(),
  show_prices: z.boolean(),
  model: renderModelSchema,
  estimate: z.unknown(),
})

function anonClient() {
  const { url, key } = requireSupabaseBrowserConfig()
  return createClient<SharedDatabase>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    // 공유 화면은 언제나 지금 DB 값을 읽는다(꺼진 링크가 캐시로 열리면 안 된다).
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  })
}

function sharedEstimate(raw: unknown, showPrices: boolean): SharedEstimate {
  const parsed = parseEstimate(raw)
  const { rates, ...rest } = parsed.ok ? parsed.data : emptyEstimate()
  return showPrices ? { ...rest, rates } : rest
}

/** 살아 있는 공유 토큰이면 보기 전용 집, 아니면 null. DB를 읽지 못하면 SharedHouseUnavailableError. */
export async function loadSharedHouse(token: string): Promise<SharedHouse | null> {
  if (typeof token !== 'string' || !SHARE_TOKEN_PATTERN.test(token)) return null

  let data: Json | null
  try {
    const result = await anonClient().rpc('get_shared_house', { p_token: token })
    if (result.error) throw new SharedHouseUnavailableError(result.error.code || 'rpc')
    data = result.data
  } catch (error) {
    if (error instanceof SharedHouseUnavailableError) throw error
    throw new SharedHouseUnavailableError('network')
  }
  if (data === null || data === undefined) return null

  const parsed = resultSchema.safeParse(data)
  if (!parsed.success) throw new SharedHouseUnavailableError('shape')
  const row = parsed.data
  return {
    title: row.title,
    locality: row.locality,
    status: row.status,
    updatedAt: row.updated_at,
    showPrices: row.show_prices,
    model: row.model,
    estimate: sharedEstimate(row.estimate, row.show_prices),
  }
}
