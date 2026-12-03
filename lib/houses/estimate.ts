import { z } from 'zod'
import { PAINT_CATS, scopeSchema } from './paint-scope'

// 집마다 저장하는 도장 설정(houses.estimate): 도장 범위(scope), 도장 제외(exclude)와 옵션 항목(items).
// scope가 없는 예전 집은 칸 없이 읽고(기본값을 채우지 않는다), 합계는 예전 5개 분류로 낸다(paint-scope.ts의 scopeOf).
// 뷰어(viewer/)와 장부 합계(lib/houses/ledger.ts)가 같은 규칙으로 쓴다.
// 단가·횟수·도포율·문짝 산정 방식(rates·coats·spread·doorMode)은 Calculate 브랜치에 있다. 이 앱은 그 칸을 읽지 않고,
// 예전 집에 남아 있어도 오류 없이 버린다(Zod가 모르는 키를 뺀다). DB 칸 이름은 그대로 estimate다.
// 서버와 클라이언트 모두에서 쓸 수 있게 server-only를 붙이지 않는다.

// 제외 키와 옵션 항목이 받는 분류는 도장 범위의 18개와 같다.
export const CATS = PAINT_CATS
export type Cat = (typeof CATS)[number]

const cat = z.enum(CATS)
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
  scope: scopeSchema.optional(),
  exclude: z.array(excludeKey).max(5000).default(() => []),
  items: z
    .array(item)
    .max(500)
    // 뷰어는 id로 항목을 고치고 지우므로 겹치면 안 된다.
    .refine((items) => new Set(items.map((i) => i.id)).size === items.length, { message: '옵션 항목 id가 겹칩니다' })
    .default(() => []),
})

export type Estimate = z.infer<typeof estimateSchema>
export type EstimateItem = Estimate['items'][number]

export function emptyEstimate(): Estimate {
  return { exclude: [], items: [] }
}

/** 저장된 값(또는 입력)을 읽는다. 빠진 칸은 기본값으로 채우고(DB의 {}도), 잘못된 값이면 실패한다. */
export function parseEstimate(value: unknown): { ok: true; data: Estimate } | { ok: false; error: z.ZodError } {
  const parsed = estimateSchema.safeParse(value ?? {})
  return parsed.success ? { ok: true, data: parsed.data } : { ok: false, error: parsed.error }
}
