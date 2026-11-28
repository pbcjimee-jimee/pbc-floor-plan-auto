import { z } from 'zod'

// 견적 설정(houses.estimate). 형식은 계획 문서 "견적 설정"의 약속을 따른다.
// rates·exclude·items·coats·doorMode·spread를 뷰어(viewer/)와 장부 합계(lib/houses/ledger.ts)가 같은 규칙으로 쓴다.
// 서버와 클라이언트 모두에서 쓸 수 있게 server-only를 붙이지 않는다.

export const CATS = ['walls', 'ceil', 'doors', 'clad', 'eaves'] as const
export type Cat = (typeof CATS)[number]

/** 분류마다 도장 횟수를 적지 않았을 때의 값. */
export const DEFAULT_COATS = 2
/** 도포율(m²/L, 1회 기준) 기본값. bellara-3d(app.js의 coverage)와 같다. */
export const DEFAULT_SPREAD = 14

const cat = z.enum(CATS)
// AUD/m²(doorMode가 'count'면 doors는 AUD/개). 비운 칸은 null. 뷰어 입력칸의 최댓값과 같게 막는다.
const rate = z.number().nonnegative().max(1_000_000).nullable()
const coats = z.number().int().positive().max(10)
// "층|대상ID|분류" 또는 "*|*|분류"
const excludeKey = z
  .string()
  .max(200)
  .regex(new RegExp(`^(\\*|\\d+)\\|[^|]+\\|(${CATS.join('|')})$`))

// 옵션 항목: 생성기가 아직 만들지 못하는 면을 사람이 면적과 함께 적는 줄(화면에 "수동 입력"으로 표시).
// 이름은 한쪽 언어만 있어도 되지만 둘 다 비면 안 된다.
const item = z
  .object({
    id: z.string().min(1).max(100),
    name: z.object({ ko: z.string().trim().max(200), en: z.string().trim().max(200) }),
    cat,
    level: z.number().int().nonnegative().max(50),
    area: z.number().nonnegative().max(100_000),
    on: z.boolean(),
    ref: z.string().max(200).optional(),
  })
  .refine((value) => value.name.ko !== '' || value.name.en !== '', { message: '옵션 항목 이름이 비었습니다', path: ['name'] })

export const estimateSchema = z.object({
  rates: z.partialRecord(cat, rate).default(() => ({})),
  doorMode: z.enum(['area', 'count']).default('area'),
  exclude: z.array(excludeKey).max(5000).default(() => []),
  coats: z.partialRecord(cat, coats).default(() => ({})),
  spread: z.number().positive().max(100).default(DEFAULT_SPREAD),
  items: z
    .array(item)
    .max(500)
    // 뷰어는 id로 항목을 고치고 지우므로 겹치면 안 된다.
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, { message: '옵션 항목 id가 겹칩니다' })
    .default(() => []),
})

export type Estimate = z.infer<typeof estimateSchema>
export type EstimateItem = Estimate['items'][number]

/** 분류의 도장 횟수(적지 않았으면 기본 2회). */
export function coatsOf(estimate: Pick<Estimate, 'coats'>, c: Cat): number {
  return estimate.coats[c] ?? DEFAULT_COATS
}

export function emptyEstimate(): Estimate {
  return { rates: {}, doorMode: 'area', exclude: [], coats: {}, spread: DEFAULT_SPREAD, items: [] }
}

/** 저장된 값(또는 입력)을 읽는다. 빠진 칸은 기본값으로 채우고(DB의 {}도), 잘못된 값이면 실패한다. */
export function parseEstimate(value: unknown): { ok: true; data: Estimate } | { ok: false; error: z.ZodError } {
  const parsed = estimateSchema.safeParse(value ?? {})
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, error: parsed.error }
}
