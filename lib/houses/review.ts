// 확인할 항목(review). 분석 에이전트가 review.json으로 내고, 집과 함께 houses.review에 저장한다.
//
// 글자(message, sheet, where의 값)는 고객 도면에서 온 것일 수 있다. 화면에서는 글자 그대로만 보여 준다.

import { z } from 'zod'

export const REVIEW_SEVERITIES = ['check', 'assumed', 'site'] as const
/** check: 도면에서 확인할 것, assumed: 읽지 못해 가정한 값, site: 현장에서 재야 하는 것 */
export type ReviewSeverity = (typeof REVIEW_SEVERITIES)[number]

/** 한 집에 저장하는 항목 수의 상한(넘는 것은 버린다) */
export const MAX_REVIEW_ITEMS = 300

const messageText = z.string().max(2000)

const whereSchema = z.object({
  level: z.number().int().min(0).max(50).optional(),
  room: z.string().min(1).max(80).optional(),
  opening: z.string().min(1).max(80).optional(),
  face: z.string().min(1).max(80).optional(),
})

const itemSchema = z.object({
  id: z.string().min(1).max(60),
  severity: z.enum(REVIEW_SEVERITIES),
  message: z.object({ ko: messageText.optional(), en: messageText.optional() }),
  sheet: z.string().max(120).optional(),
})

export type ReviewWhere = z.infer<typeof whereSchema>
export type ReviewItem = z.infer<typeof itemSchema> & { where: ReviewWhere }
export type Review = { items: ReviewItem[]; resolved: Record<string, true> }

export function emptyReview(): Review {
  return { items: [], resolved: {} }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 에이전트의 review.json(`{items:[…]}` 또는 배열)과 DB 값(`{items, resolved}`)을 모두 읽는다.
 * 형식이 틀린 항목, 같은 id가 다시 나온 항목, 상한을 넘는 항목은 버린다. 던지지 않는다.
 * `where`가 틀리면 항목은 살리고 위치만 비운다(문구는 여전히 쓸모가 있다).
 */
export function parseReview(value: unknown): Review {
  const rawItems = Array.isArray(value) ? value : isRecord(value) && Array.isArray(value.items) ? value.items : []
  const items: ReviewItem[] = []
  const seen = new Set<string>()
  for (const raw of rawItems) {
    if (items.length >= MAX_REVIEW_ITEMS) break
    const parsed = itemSchema.safeParse(raw)
    if (!parsed.success || seen.has(parsed.data.id)) continue
    const where = whereSchema.safeParse(isRecord(raw) ? raw.where : undefined)
    seen.add(parsed.data.id)
    items.push({ ...parsed.data, where: where.success ? where.data : {} })
  }
  const resolved: Record<string, true> = {}
  if (isRecord(value) && isRecord(value.resolved)) {
    for (const [id, done] of Object.entries(value.resolved)) {
      if (done === true && seen.has(id)) resolved[id] = true
    }
  }
  return { items, resolved }
}
