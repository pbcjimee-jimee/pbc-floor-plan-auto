import 'server-only'
import { z } from 'zod'
import type { HouseSummary } from '@/lib/actions/houses'
import { fail, type Result } from '@/lib/actions/types'
import { generateModel, type RenderModel } from '@/lib/generator/client'
import { getLang, getMessages } from '@/lib/i18n'
import type { Database, HouseStatus, Json } from '@/lib/supabase/database.types'
import type { DbClient } from '@/lib/analysis/types'

// 집 저장(saveHouse)과 되돌리기(restoreVersion)가 함께 쓰는 서버 조각.
// 'use server' 파일은 async 함수만 내보낼 수 있어 스키마·도우미를 여기에 둔다.

// 본문 크기: Server Action 요청 본문의 기본 한도는 1 MB다(next.config의 serverActions.bodySizeLimit,
// node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/serverActions.md).
// 집 원본은 약 30 KB, 도장 설정은 수 KB라 기본 한도로 충분하므로 한도를 바꾸지 않는다.
// 생성기 서비스의 한도(2 MB)보다 먼저 아래 MAX_SOURCE_BYTES로 막는다.
const MAX_SOURCE_BYTES = 900 * 1024

// 집 원본은 생성기가 자세히 검사한다. 여기서는 제목·지역을 읽을 만큼만 본다.
export const sourceSchema = z
  .looseObject({
    meta: z.looseObject({
      id: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1).max(300),
      locality: z.string().max(300).nullish(),
    }),
  })
  .refine((value) => new TextEncoder().encode(JSON.stringify(value)).length <= MAX_SOURCE_BYTES, {
    message: 'source가 너무 큽니다',
  })

export type Source = z.infer<typeof sourceSchema>

export function sourceColumns(source: Source) {
  return {
    title: source.meta.title.trim(),
    locality: source.meta.locality?.trim() || null,
  }
}

// DB의 jsonb 칸에 넣는 값. JSON에서 읽은 값이므로 그대로 JSON이다.
export function asJson(value: unknown): Json {
  return value as Json
}

/** jsonb 값이 객체면 그대로, 아니면(손으로 고친 행 등) 빈 객체. */
export function jsonObject(value: Json): { [key: string]: Json | undefined } {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

export const SUMMARY_COLUMNS = 'id, title, locality, status, updated_at'

type SummaryRow = { id: string; title: string; locality: string | null; status: HouseStatus; updated_at: string }

export function toSummary(row: SummaryRow): HouseSummary {
  return { id: row.id, title: row.title, locality: row.locality, status: row.status, updatedAt: row.updated_at }
}

export async function errorMessages() {
  return getMessages(await getLang()).errors
}

/** 생성기 결과를 action 결과로. 'house'는 서비스 메시지 그대로, 그 밖에는 화면 문구로 바꾼다. */
export async function generate(source: Source): Promise<Result<RenderModel>> {
  const generated = await generateModel(source)
  if (generated.ok || generated.error.code === 'house') return generated
  return fail('generator', (await errorMessages()).generator)
}

export type VersionInsert = Database['public']['Tables']['house_versions']['Insert']

/**
 * 저장 기록을 차례로 넣는다(한 줄씩: 줄마다 created_at이 달라 순서가 분명하다).
 * 하나라도 실패하면(표가 없는 경우 포함) 거기서 멈추고 false. 던지지 않는다.
 * author·created_by·created_at은 DB 트리거가 적는다.
 */
export async function insertVersions(supabase: DbClient, rows: VersionInsert[]): Promise<boolean> {
  try {
    for (const row of rows) {
      const { error } = await supabase.from('house_versions').insert(row)
      if (error) return false
    }
    return true
  } catch {
    return false
  }
}
