import 'server-only'
import { z } from 'zod'
import { fail, ok, type Result } from '@/lib/actions/types'

// 생성기 서비스(api/generate.py) 호출. 약속은 계획 문서 "생성기 서비스"·"생성기 클라이언트".
//   422 → code 'house'(서비스가 준 메시지 그대로), 그 밖의 실패 → code 'generator'.
// 비밀값(GENERATOR_SECRET)은 헤더로만 보내고 오류 문구·로그에 넣지 않는다.

export const GENERATOR_TIMEOUT_MS = 20_000

// 표시 모델의 최소 형태. 뷰어와 장부 계산이 쓰는 키만 확인하고 나머지는 그대로 둔다.
const rowSchema = z.looseObject({
  l: z.number().int().nonnegative(), // 층
  c: z.string(), // 분류
  o: z.string(), // 대상 ID
  n: z.number(), // 도장 순면적
})

export const renderModelSchema = z.looseObject({
  meta: z.looseObject({
    id: z.string().min(1),
    title: z.string(),
    levels: z.array(z.unknown()),
  }),
  rows: z.array(rowSchema),
  faces: z.record(z.string(), z.array(z.unknown())),
  lines: z.record(z.string(), z.array(z.unknown())),
  names: z.record(z.string(), z.array(z.string())),
  opens: z.record(z.string(), z.array(z.unknown())),
  levels: z.array(z.record(z.string(), z.number())),
})

export type RenderModel = z.infer<typeof renderModelSchema>
export type RenderRow = RenderModel['rows'][number]

const successSchema = z.object({ ok: z.literal(true), model: renderModelSchema })
const houseErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({ type: z.literal('house'), message: z.string().min(1) }),
})

const MESSAGES = {
  notConfigured: '생성기 서비스가 설정되지 않았습니다.',
  unreachable: '생성기 서비스에 연결하지 못했습니다.',
  timeout: `생성기 서비스가 ${GENERATOR_TIMEOUT_MS / 1000}초 안에 응답하지 않았습니다.`,
  badResponse: '생성기 서비스의 응답 형식이 잘못됐습니다.',
  houseRejected: '생성기가 집 원본을 거부했습니다.',
  status: (status: number) => `생성기 서비스가 실패했습니다(HTTP ${status}).`,
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

/**
 * 생성기 주소. GENERATOR_URL이 없으면 Vercel이 주는 운영 도메인의 /api/generate(같은 프로젝트의 파이썬 함수)를 쓴다.
 * Preview 배포도 운영 도메인의 생성기를 부른다(미리보기 주소는 Vercel 로그인으로 막혀 서버끼리 부를 수 없다).
 */
function generatorUrl(): string | undefined {
  if (process.env.GENERATOR_URL) return process.env.GENERATOR_URL
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
  return host ? `https://${host}/api/generate` : undefined
}

/** 집 원본으로 표시 모델을 만든다. 수량 계산은 생성기 한 곳에서만 한다. */
export async function generateModel(source: unknown): Promise<Result<RenderModel>> {
  const url = generatorUrl()
  const secret = process.env.GENERATOR_SECRET
  if (!url || !secret) return fail('generator', MESSAGES.notConfigured)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-fpa-secret': secret },
      body: JSON.stringify({ house: source }),
      cache: 'no-store',
      signal: AbortSignal.timeout(GENERATOR_TIMEOUT_MS),
    })
  } catch (error) {
    // 오류 내용(주소 등)은 내보내지 않는다.
    return fail('generator', isTimeout(error) ? MESSAGES.timeout : MESSAGES.unreachable)
  }

  let body: unknown = null
  try {
    body = await response.json()
  } catch (error) {
    if (isTimeout(error)) return fail('generator', MESSAGES.timeout)
    body = null
  }

  if (response.status === 422) {
    const parsed = houseErrorSchema.safeParse(body)
    return fail('house', parsed.success ? parsed.data.error.message : MESSAGES.houseRejected)
  }
  if (!response.ok) return fail('generator', MESSAGES.status(response.status))

  const parsed = successSchema.safeParse(body)
  if (!parsed.success) return fail('generator', MESSAGES.badResponse)
  return ok(parsed.data.model)
}
