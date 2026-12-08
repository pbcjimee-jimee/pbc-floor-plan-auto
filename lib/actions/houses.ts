'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireUser } from '@/lib/auth/session'
import { generateModel, renderModelSchema, type RenderModel } from '@/lib/generator/client'
import { estimateSchema, parseEstimate, emptyEstimate, type Estimate } from '@/lib/houses/estimate'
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
  type VersionInsert,
} from '@/lib/houses/house-save'
import { MAX_REVIEW_ITEMS, parseReview, type Review } from '@/lib/houses/review'
import { parseSheets, type Sheet } from '@/lib/houses/sheets'
import { resolvedIds } from '@/lib/houses/versions'
import type { HouseStatus, Json } from '@/lib/supabase/database.types'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 집 저장·목록·열기(작업 5). 모든 DB 접근은 로그인한 사용자의 클라이언트(RLS)로 한다.
// 순서는 언제나 requireUser() → Zod 검증 → (생성기) → DB.
// 저장할 때 클라이언트가 보낸 표시 모델은 받지 않는다. 서버가 source로 다시 만든다(Review Focus 2).
// 집 원본 스키마·본문 크기 한도·생성기 도우미는 lib/houses/house-save.ts(되돌리기와 함께 쓴다).

export type HouseSummary = {
  id: string
  title: string
  locality: string | null
  status: HouseStatus
  updatedAt: string
}

export type HouseDetail = HouseSummary & {
  /** 집 원본. 저장할 때 그대로 돌려보낸다(작업 6은 고친 원본을 보낸다). */
  source: Json
  model: RenderModel
  estimate: Estimate
  /** 확인할 항목(4단계). 손으로 등록한 집은 빈 목록. */
  review: Review
  /** 도면 장 목록(4단계). 손으로 등록한 집은 빈 목록. */
  sheets: Sheet[]
}

const idSchema = z.uuid()

// model·review 키는 일부러 없다. z.object는 모르는 키를 버리므로 섞여 온 model·항목 문구는 무시된다.
// resolved: 확인한 항목 id들. 주면 저장된 review.items는 그대로 두고 resolved만 바꾼다. 주지 않으면 review를 건드리지 않는다.
const saveInputSchema = z.object({
  source: sourceSchema,
  estimate: estimateSchema,
  status: z.enum(['draft', 'confirmed']),
  resolved: z.array(z.string().min(1).max(60)).max(MAX_REVIEW_ITEMS).optional(),
})

/** 집 목록. 크고 목록에 필요 없는 source·model·estimate는 읽지 않는다. */
export async function listHouses(): Promise<Result<HouseSummary[]>> {
  await requireUser()
  const t = await messages()
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('houses')
      .select(SUMMARY_COLUMNS)
      .order('updated_at', { ascending: false })
      .limit(500)
    if (error || !data) return fail('internal', t.internal)
    return ok(data.map(toSummary))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 표시 모델 세대. 2 = 도장 범위의 새 분류 줄(현관문 · 창 · 아키트레이브 · 걸레받이 · 페이샤 · 거터 · 다운파이프 등)이 들어 있다. */
const MODEL_GEN = 2

/**
 * 새 분류 줄이 없는 예전 저장 모델(meta.gen이 없거나 2보다 낮다)이면 집 원본으로 다시 만들어 준다(Review Focus 5).
 * 화면에 보여 주기만 하고 DB에는 쓰지 않는다(저장하면 saveHouse가 다시 만든다).
 * 원본이 형식에 맞지 않거나 생성기가 실패하면 저장된 모델을 그대로 준다(집은 열려야 한다).
 */
async function currentModel(stored: RenderModel, source: unknown): Promise<RenderModel> {
  const gen = stored.meta.gen
  if (typeof gen === 'number' && gen >= MODEL_GEN) return stored
  const parsed = sourceSchema.safeParse(source)
  if (!parsed.success) return stored
  try {
    const generated = await generateModel(parsed.data)
    return generated.ok ? generated.data : stored
  } catch {
    return stored
  }
}

export async function getHouse(id: string): Promise<Result<HouseDetail>> {
  await requireUser()
  const t = await messages()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])

  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .from('houses')
      .select(`${SUMMARY_COLUMNS}, source, model, estimate, review, sheets`)
      .eq('id', parsedId.data)
      .maybeSingle()
    if (error) return fail('internal', t.internal)
    if (!data) return fail('not_found', t.notFound)

    const model = renderModelSchema.safeParse(data.model)
    const estimate = parseEstimate(data.estimate)
    // 저장된 값이 형식에 맞지 않으면(손으로 고친 행 등) 열지 않는다. 도장 설정만 깨졌으면 기본값으로 연다.
    if (!model.success) return fail('internal', t.internal)
    return ok({
      ...toSummary(data),
      source: data.source,
      model: await currentModel(model.data, data.source),
      estimate: estimate.ok ? estimate.data : emptyEstimate(),
      // 둘 다 던지지 않고 모르는 값은 버린다(빈 값이면 빈 목록).
      review: parseReview(data.review),
      sheets: parseSheets(data.sheets),
    })
  } catch {
    return fail('internal', t.internal)
  }
}

/** 집 원본으로 표시 모델을 만들어 초안으로 저장한다. 도장 설정(제외·옵션 항목)은 빈 값으로 시작한다. */
export async function createHouse(source: unknown): Promise<Result<HouseSummary>> {
  await requireUser()
  const t = await messages()
  const parsed = sourceSchema.safeParse(source)
  if (!parsed.success) return fail('validation', t.invalidInput, ['source'])

  const model = await generate(parsed.data)
  if (!model.ok) return model

  try {
    const supabase = await createClient()
    // created_by·updated_by·created_at·updated_at은 트리거가 적는다.
    const { data, error } = await supabase
      .from('houses')
      .insert({
        ...sourceColumns(parsed.data),
        status: 'draft',
        source: asJson(parsed.data),
        model: asJson(model.data),
        estimate: asJson(emptyEstimate()),
      })
      .select(SUMMARY_COLUMNS)
      .single()
    if (error || !data) return fail('internal', t.internal)
    revalidatePath('/houses')
    return ok(toSummary(data))
  } catch {
    return fail('internal', t.internal)
  }
}

/** 집 원본으로 표시 모델을 만들기만 한다(저장하지 않는다). 작업 6의 "다시 계산"이 쓴다. */
export async function previewModel(source: unknown): Promise<Result<RenderModel>> {
  await requireUser()
  const t = await messages()
  const parsed = sourceSchema.safeParse(source)
  if (!parsed.success) return fail('validation', t.invalidInput, ['source'])
  return generate(parsed.data)
}

type Db = Awaited<ReturnType<typeof createClient>>

/**
 * 저장 전에 그 집의 저장 기록을 본다. 기록이 이미 있으면 [], 하나도 없으면 저장 전 상태를 담은 initial 한 줄,
 * 읽지 못하면(표가 없는 경우 포함) null: 이번 저장은 기록하지 않는다(처음 상태가 두 번 들어가는 것보다 빠지는 편이 낫다).
 * 던지지 않는다.
 */
async function initialRows(supabase: Db, houseId: string, stored: { estimate: Json; review: Json }): Promise<VersionInsert[] | null> {
  try {
    const history = await supabase.from('house_versions').select('id').eq('house_id', houseId).limit(1)
    if (history.error || !history.data) return null
    if (history.data.length > 0) return []
    const before = await supabase.from('houses').select('source, status, title, locality').eq('id', houseId).maybeSingle()
    if (before.error || !before.data) return null
    return [
      {
        house_id: houseId,
        kind: 'initial',
        status: before.data.status,
        title: before.data.title,
        locality: before.data.locality,
        source: before.data.source,
        estimate: jsonObject(stored.estimate),
        resolved: resolvedIds(stored.review),
      },
    ]
  } catch {
    return null
  }
}

/**
 * 집을 저장한다. 표시 모델은 받지 않고 source로 다시 만들어 source·model·estimate·status·title·locality를
 * 한 번의 update로 쓴다. 생성기가 실패하면 DB를 부르지 않는다. 0행(없는 집·권한 없음)이면 실패다.
 * 저장된 estimate를 먼저 읽어, 이 앱이 읽지 않는 칸(Calculate 브랜치의 단가·횟수·도포율·문짝 방식)은 그대로 두고
 * exclude·items만 바꾼다(저장 한 번으로 예전 단가가 지워지지 않게).
 * resolved를 주면 저장된 review의 항목은 그대로 두고 resolved만 바꿔 같은 update에 넣는다(없는 id는 버린다).
 *
 * 저장 기록(house_versions): update가 성공한 뒤에 save 한 줄을 넣는다. 그 집의 기록이 하나도 없으면 저장 전 상태를
 * initial로 먼저 넣는다(update 전에 읽어 둔 값). 기록을 읽거나 넣지 못해도(표가 아직 없어도) 저장은 성공이고
 * historySaved가 false다(코드 배포와 DB 적용의 순서가 바뀌어도 저장이 막히지 않게).
 */
export async function saveHouse(
  id: string,
  input: { source: unknown; estimate: unknown; status: HouseStatus; resolved?: string[] },
): Promise<Result<HouseSummary & { historySaved: boolean }>> {
  await requireUser()
  const t = await messages()
  const parsedId = idSchema.safeParse(id)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  const parsed = saveInputSchema.safeParse(input)
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0] ?? 'input')))]
    return fail('validation', t.invalidInput, fields)
  }
  const { source, estimate, status, resolved } = parsed.data

  const model = await generate(source)
  if (!model.ok) return model

  try {
    const supabase = await createClient()
    const stored = await supabase.from('houses').select('estimate, review').eq('id', parsedId.data).maybeSingle()
    if (stored.error) return fail('internal', t.internal)
    if (!stored.data) return fail('not_found', t.notFound)
    const merged = { ...jsonObject(stored.data.estimate), ...estimate }
    let review: Review | null = null
    if (resolved) {
      const { items } = parseReview(stored.data.review)
      // parseReview가 저장된 항목에 있는 id만 남긴다.
      review = parseReview({ items, resolved: Object.fromEntries(resolved.map((itemId) => [itemId, true])) })
    }
    const initial = await initialRows(supabase, parsedId.data, stored.data)
    const columns = sourceColumns(source)
    const { data, error } = await supabase
      .from('houses')
      .update({
        ...columns,
        status,
        source: asJson(source),
        model: asJson(model.data),
        estimate: asJson(merged),
        ...(review ? { review: asJson(review) } : {}),
      })
      .eq('id', parsedId.data)
      .select(SUMMARY_COLUMNS)
    if (error) return fail('internal', t.internal)
    if (!data || data.length === 0) return fail('not_found', t.notFound)
    revalidatePath('/houses')

    const historySaved =
      initial !== null &&
      (await insertVersions(supabase, [
        ...initial,
        {
          house_id: parsedId.data,
          kind: 'save',
          status,
          ...columns,
          source: asJson(source),
          estimate: asJson(merged),
          resolved: review ? Object.keys(review.resolved) : resolvedIds(stored.data.review),
        },
      ]))
    return ok({ ...toSummary(data[0]), historySaved })
  } catch {
    return fail('internal', t.internal)
  }
}

/** 미리보기 서명 주소의 유효 시간(초) */
const PREVIEW_URL_SECONDS = 60 * 60

export type SheetPreviewUrl = { page: number; url: string }

/**
 * 집의 도면 장 미리보기 이미지(Storage previews 버킷)의 서명된 주소(1시간). 도면 겹쳐 보기(4단계 작업 E)가 쓴다.
 * preview가 없는 장은 빼고, 경로가 `<그 집 id>/<파일 이름>`이 아닌 장도 뺀다(다른 집의 이미지를 가리키지 못하게).
 * 서명하지 못한 장도 빠진다(화면은 "주소를 받지 못함"으로 알린다).
 */
export async function getSheetPreviewUrls(houseId: string): Promise<Result<SheetPreviewUrl[]>> {
  await requireUser()
  const t = await messages()
  const parsedId = idSchema.safeParse(houseId)
  if (!parsedId.success) return fail('validation', t.invalidInput, ['id'])
  const id = parsedId.data.toLowerCase()

  try {
    const supabase = await createClient()
    const { data, error } = await supabase.from('houses').select('id, sheets').eq('id', id).maybeSingle()
    if (error) return fail('internal', t.internal)
    if (!data) return fail('not_found', t.notFound)

    const ownPath = new RegExp(`^${id}/[A-Za-z0-9_-][A-Za-z0-9._-]{0,199}$`)
    const wanted = parseSheets(data.sheets).flatMap((sheet) =>
      sheet.preview && ownPath.test(sheet.preview) && !sheet.preview.includes('..') ? [{ page: sheet.page, path: sheet.preview }] : [],
    )
    if (!wanted.length) return ok([])

    const signed = await supabase.storage.from('previews').createSignedUrls(
      wanted.map((w) => w.path),
      PREVIEW_URL_SECONDS,
    )
    if (signed.error || !signed.data) return fail('internal', t.internal)
    const byPath = new Map<string, string>()
    for (const item of signed.data) if (item.path && item.signedUrl && !item.error) byPath.set(item.path, item.signedUrl)
    return ok(wanted.flatMap((w) => (byPath.has(w.path) ? [{ page: w.page, url: byPath.get(w.path) as string }] : [])))
  } catch {
    return fail('internal', t.internal)
  }
}
