'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireUser } from '@/lib/auth/session'
import type { HouseSummary } from '@/lib/actions/houses'
import {
  asJson,
  errorMessages as messages,
  generate,
  insertVersions,
  jsonObject,
  sourceColumns,
  sourceSchema,
  SUMMARY_COLUMNS,
  toSummary,
} from '@/lib/houses/house-save'
import { parseReview } from '@/lib/houses/review'
import {
  isMissingTable,
  isRecorded,
  MAX_VERSIONS,
  parseVersions,
  resolvedIds,
  VERSION_LIST_COLUMNS,
  type HouseVersion,
} from '@/lib/houses/versions'
import type { Json } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 집의 저장 기록(5단계 묶음 6): 목록과 되돌리기. 기록을 남기는 것은 saveHouse(lib/actions/houses.ts)다.
// 모든 접근은 로그인한 사용자의 클라이언트(RLS)다. 순서는 requireUser() → Zod → DB.
// 되돌리기는 활성 사용자 누구나(저장과 같은 권한). 기록을 지우거나 고치지 않고 restore 한 줄을 더한다.

const idSchema = z.uuid()

// 저장본에서 되돌릴 때 쓰는 칸. DB check가 형식을 지키지만 손으로 고친 행에 대비해 다시 본다.
const versionSchema = z.object({
  status: z.enum(['draft', 'confirmed']),
  source: sourceSchema,
  estimate: z.record(z.string(), z.json()),
  resolved: z.array(z.unknown()),
})

type Db = Awaited<ReturnType<typeof createClient>>

/**
 * 그 집의 저장 기록(최신순, 최대 30개). 표가 아직 없으면(마이그레이션 전) available: false와 빈 목록.
 * houseUpdatedAt: 집의 updated_at(집이 없으면 null). 화면은 맨 위 저장본의 createdAt이 이보다 늦거나 같을 때만
 * 그 줄을 "지금 상태"로 본다(lib/houses/versions.ts의 isRecorded).
 */
export async function listVersions(
  houseId: string,
): Promise<Result<{ available: boolean; versions: HouseVersion[]; houseUpdatedAt: string | null }>> {
  await requireUser()
  const t = await messages()
  const parsed = idSchema.safeParse(houseId)
  if (!parsed.success) return fail('validation', t.invalidInput, ['houseId'])
  try {
    const supabase = await createClient()
    const house = await supabase.from('houses').select('updated_at').eq('id', parsed.data).maybeSingle()
    if (house.error) return fail('internal', t.internal)
    const houseUpdatedAt = house.data?.updated_at ?? null
    const { data, error } = await supabase
      .from('house_versions')
      .select(VERSION_LIST_COLUMNS)
      .eq('house_id', parsed.data)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(MAX_VERSIONS)
    if (isMissingTable(error)) return ok({ available: false, versions: [], houseUpdatedAt })
    if (error) return fail('internal', t.internal)
    return ok({ available: true, versions: parseVersions(data), houseUpdatedAt })
  } catch {
    return fail('internal', t.internal)
  }
}

/**
 * 집의 지금 상태가 기록에 없으면(집이 가장 새 저장본보다 새롭거나 저장본이 없다) 지금 저장된 값을 save 한 줄로 넣는다.
 * 기록에 이미 있거나 넣었으면 true, 읽거나 넣지 못하면 false(그러면 되돌리지 않는다). 던지지 않는다.
 * 지금 상태가 기록에 없는 경우: 기록 넣기에 실패한 저장, register-house --replace로 고친 집, 기록 기능 전의 집 등.
 */
async function recordCurrent(supabase: Db, houseId: string, house: { review: Json; updated_at: string }): Promise<boolean> {
  try {
    const latest = await supabase
      .from('house_versions')
      .select('created_at')
      .eq('house_id', houseId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
    if (latest.error || !latest.data) return false
    if (isRecorded(latest.data[0]?.created_at ?? null, house.updated_at)) return true
    const current = await supabase
      .from('houses')
      .select('source, status, title, locality, estimate')
      .eq('id', houseId)
      .maybeSingle()
    if (current.error || !current.data) return false
    return insertVersions(supabase, [
      {
        house_id: houseId,
        kind: 'save',
        status: current.data.status,
        title: current.data.title,
        locality: current.data.locality,
        source: current.data.source,
        estimate: jsonObject(current.data.estimate),
        resolved: resolvedIds(house.review),
      },
    ])
  } catch {
    return false
  }
}

/**
 * 고른 저장본으로 집을 되돌린다. 저장본은 집 id와 함께 걸어 읽는다(다른 집의 저장본이면 not_found).
 * 저장본의 원본으로 모델을 다시 만들고(생성기가 거절하면 집을 고치지 않고 그 이유를 돌려준다),
 * 집의 source·model·estimate·status·title·locality와 확인 표시를 한 번의 update로 쓴다.
 * 도장 설정은 통째로 바꾼다(저장 때와 달리 집에 저장된 값과 합치지 않는다. 범위가 없던 저장본이면 범위 칸도 없어진다).
 * 확인 표시는 집의 확인할 항목은 그대로 두고, 저장본의 id 중 그 항목에 있는 것만 쓴다.
 * 고치기 전에 지금 상태가 기록에 있는지 보고, 없으면 save로 먼저 남긴다(recordCurrent). 남기지 못하면 되돌리지 않는다
 * (확인 창이 "지금 상태는 기록에 남아 있어 다시 돌아올 수 있습니다"라고 약속하므로).
 * 그 뒤 restore 한 줄(restored_from)을 넣는다. 넣지 못해도 되돌리기는 성공이고 historySaved가 false다.
 */
export async function restoreVersion(houseId: string, versionId: string): Promise<Result<HouseSummary & { historySaved: boolean }>> {
  await requireUser()
  const t = await messages()
  const house = idSchema.safeParse(houseId)
  if (!house.success) return fail('validation', t.invalidInput, ['houseId'])
  const version = idSchema.safeParse(versionId)
  if (!version.success) return fail('validation', t.invalidInput, ['versionId'])

  try {
    const supabase = await createClient()
    const found = await supabase
      .from('house_versions')
      .select('status, source, estimate, resolved')
      .eq('id', version.data)
      .eq('house_id', house.data)
      .maybeSingle()
    if (found.error) return fail('internal', t.internal)
    if (!found.data) return fail('not_found', t.notFound)

    const stored = await supabase.from('houses').select('review, updated_at').eq('id', house.data).maybeSingle()
    if (stored.error) return fail('internal', t.internal)
    if (!stored.data) return fail('not_found', t.notFound)

    const snapshot = versionSchema.safeParse(found.data)
    if (!snapshot.success) return fail('validation', t.invalidInput, ['versionId'])
    const { status, source, estimate } = snapshot.data

    const model = await generate(source)
    if (!model.ok) return model

    if (!(await recordCurrent(supabase, house.data, stored.data))) return fail('internal', t.restoreNotRecorded)

    const { items } = parseReview(stored.data.review)
    // parseReview가 저장된 항목에 있는 id만 남긴다. 항목이 없는 집(손으로 등록)은 review를 건드리지 않는다.
    const wanted = snapshot.data.resolved.filter((itemId): itemId is string => typeof itemId === 'string')
    const review = parseReview({ items, resolved: Object.fromEntries(wanted.map((itemId) => [itemId, true])) })
    const columns = sourceColumns(source)

    const { data, error } = await supabase
      .from('houses')
      .update({
        ...columns,
        status,
        source: asJson(source),
        model: asJson(model.data),
        estimate: asJson(estimate),
        ...(items.length ? { review: asJson(review) } : {}),
      })
      .eq('id', house.data)
      .select(SUMMARY_COLUMNS)
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.notFound)
    revalidatePath('/houses')

    const historySaved = await insertVersions(supabase, [
      {
        house_id: house.data,
        kind: 'restore',
        restored_from: version.data,
        status,
        ...columns,
        source: asJson(source),
        estimate: asJson(estimate),
        resolved: Object.keys(review.resolved),
      },
    ])
    return ok({ ...toSummary(data[0]), historySaved })
  } catch {
    return fail('internal', t.internal)
  }
}
