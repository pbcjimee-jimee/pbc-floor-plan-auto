'use server'

import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 공유 링크(작업 7). 직원 쪽 동작은 모두 로그인한 사용자의 클라이언트(RLS)로 house_shares를 읽고 쓴다.
// service role 키는 쓰지 않는다. 공유 화면(로그인 없음)은 lib/houses/shared.ts가 DB 함수로 읽는다.
// 순서는 언제나 requireUser() → Zod 검증 → DB.
//   * 집마다 살아 있는(revoked_at이 비어 있는) 링크는 하나다(DB의 부분 유일 인덱스).
//   * staff는 행을 지울 수 없다. 끄기 = revoked_at 적기.
//   * 바뀐 행이 0개인 update(없는 링크·이미 꺼진 링크·권한 없음)는 실패로 돌려준다.

export type ShareLink = {
  id: string
  /** 43자 base64url. 공유 주소는 `${기준 주소}/s/${token}`. */
  token: string
  showPrices: boolean
  createdAt: string
}

const SHARE_COLUMNS = 'id, token, show_prices, created_at'

type ShareRow = { id: string; token: string; show_prices: boolean; created_at: string }
type Supabase = Awaited<ReturnType<typeof createClient>>

const idSchema = z.uuid()
const pricesSchema = z.boolean()

// Postgres 오류 코드: 유일 제약 위반(살아 있는 링크가 이미 있음), 외래 키 위반(없는 집).
const UNIQUE_VIOLATION = '23505'
const FOREIGN_KEY_VIOLATION = '23503'

function toShare(row: ShareRow): ShareLink {
  return { id: row.id, token: row.token, showPrices: row.show_prices, createdAt: row.created_at }
}

/** crypto.randomBytes(32)의 base64url(43자). 추측할 수 없는 길이다. */
function newToken(): string {
  return randomBytes(32).toString('base64url')
}

async function messages() {
  return getMessages(await getLang()).errors
}

function errorCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : undefined
}

async function liveShare(supabase: Supabase, houseId: string) {
  return supabase
    .from('house_shares')
    .select(SHARE_COLUMNS)
    .eq('house_id', houseId)
    .is('revoked_at', null)
    .maybeSingle()
}

/**
 * 새 링크를 넣는다. 그 사이 다른 사람이 먼저 만들었으면(유일 제약) 그 링크를 돌려준다.
 * 없는 집(외래 키)·읽을 수 없는 집이면 not_found.
 */
async function insertShare(
  supabase: Supabase,
  houseId: string,
  showPrices: boolean,
  t: Awaited<ReturnType<typeof messages>>,
): Promise<Result<ShareLink>> {
  const { data, error } = await supabase
    .from('house_shares')
    .insert({ house_id: houseId, token: newToken(), show_prices: showPrices })
    .select(SHARE_COLUMNS)
    .single()
  if (!error && data) return ok(toShare(data))

  const code = errorCode(error)
  if (code === UNIQUE_VIOLATION) {
    const existing = await liveShare(supabase, houseId)
    if (!existing.error && existing.data) return ok(toShare(existing.data))
  }
  if (code === FOREIGN_KEY_VIOLATION) return fail('not_found', t.notFound)
  return fail('internal', t.internal)
}

/** 집의 살아 있는 공유 링크. 없으면 null. */
export async function getShare(houseId: string): Promise<Result<ShareLink | null>> {
  await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(houseId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['houseId'])
  try {
    const supabase = await createClient()
    const { data, error } = await liveShare(supabase, parsed.data)
    if (error) return fail('internal', t.internal)
    return ok(data ? toShare(data) : null)
  } catch {
    return fail('internal', t.internal)
  }
}

/** 공유 링크를 만든다(금액 숨김). 이미 살아 있는 링크가 있으면 새로 만들지 않고 그것을 돌려준다. */
export async function createShare(houseId: string): Promise<Result<ShareLink>> {
  await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(houseId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['houseId'])
  try {
    const supabase = await createClient()
    const existing = await liveShare(supabase, parsed.data)
    if (existing.error) return fail('internal', t.internal)
    if (existing.data) return ok(toShare(existing.data))
    return await insertShare(supabase, parsed.data, false, t)
  } catch {
    return fail('internal', t.internal)
  }
}

/** 공유 링크를 끈다(revoked_at 적기). 없거나 이미 꺼진 링크면 실패. */
export async function revokeShare(shareId: string): Promise<Result<{ id: string }>> {
  await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(shareId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['shareId'])
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('house_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', parsed.data)
      .is('revoked_at', null)
      .select('id')
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.shareNotFound)
    return ok({ id: data[0].id })
  } catch {
    return fail('internal', t.internal)
  }
}

/**
 * 살아 있는 링크를 끄고 새 링크를 만든다. 금액 표시 여부는 이전 링크의 값을 잇는다(없었으면 숨김).
 * 끄기가 실패하면 새로 만들지 않는다. 만들기가 실패하면 실패를 돌려준다(이전 링크는 이미 꺼져 있다).
 */
export async function reissueShare(houseId: string): Promise<Result<ShareLink>> {
  await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(houseId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['houseId'])
  try {
    const supabase = await createClient()
    const revoked = await supabase
      .from('house_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('house_id', parsed.data)
      .is('revoked_at', null)
      .select('show_prices')
    if (revoked.error) return fail('internal', t.internal)
    const showPrices = revoked.data?.some((row) => row.show_prices) ?? false
    return await insertShare(supabase, parsed.data, showPrices, t)
  } catch {
    return fail('internal', t.internal)
  }
}

/** 공유 화면의 금액 표시를 켜고 끈다. 살아 있는 링크만 바꾼다. */
export async function setSharePrices(shareId: string, show: boolean): Promise<Result<ShareLink>> {
  await requireUser()
  const t = await messages()
  const parsedId = idSchema.safeParse(shareId)
  const parsedShow = pricesSchema.safeParse(show)
  if (!parsedId.success || !parsedShow.success) {
    return fail('validation', t.invalidInput, [...(parsedId.success ? [] : ['shareId']), ...(parsedShow.success ? [] : ['show'])])
  }
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('house_shares')
      .update({ show_prices: parsedShow.data })
      .eq('id', parsedId.data)
      .is('revoked_at', null)
      .select(SHARE_COLUMNS)
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.shareNotFound)
    return ok(toShare(data[0]))
  } catch {
    return fail('internal', t.internal)
  }
}
