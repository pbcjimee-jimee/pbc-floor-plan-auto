'use server'

import { z } from 'zod'
import { AnalysisConfigError, getAnalysisApi } from '@/lib/analysis/client'
import { loadAgentKit } from '@/lib/analysis/config'
import type { AnalysisApi } from '@/lib/analysis/types'
import { requireUser } from '@/lib/auth/session'
import { deleteAnalysisData, deleteHouseData, type DeleteContext, type DeleteOutcome } from '@/lib/houses/delete'
import { getLang, getMessages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/server'
import { fail, ok, type Result } from './types'

// 집·분석 삭제(5단계 작업 3). 관리자만 한다(DB의 삭제 권한도 관리자뿐이다).
// 순서는 requireUser() → 역할 확인 → Zod → 삭제(lib/houses/delete.ts). 되돌릴 수 없으므로 화면에서 한 번 더 확인한 뒤 부른다.
// 여기서 revalidatePath를 부르지 않는다: 부르면 응답과 함께 목록이 새로 그려져 지운 줄의 확인 창이 결과를 보여 주기 전에 사라진다.
// 목록은 확인 창을 닫을 때 화면(components/delete-button.tsx)이 router.refresh()로 새로 읽는다.

export type Deleted = {
  id: string
  /** 'skipped': Anthropic 쪽 세션·도면 사본은 지우지 못했다(API 키 없음 또는 가짜 분석 방식). */
  remote: 'deleted' | 'skipped'
}

const idSchema = z.uuid()

/** 원격 삭제에 쓸 Anthropic 클라이언트. 설정이 없어 만들 수 없으면 null(원격은 건너뛴다). */
function analysisApi(): AnalysisApi | null {
  try {
    return getAnalysisApi()
  } catch (error) {
    if (error instanceof AnalysisConfigError) return null
    throw error
  }
}

async function run(id: string, action: (ctx: DeleteContext, id: string) => Promise<DeleteOutcome>): Promise<Result<Deleted>> {
  const user = await requireUser()
  const t = getMessages(await getLang()).errors
  if (user.role !== 'admin') return fail('forbidden', t.forbidden)
  const parsed = idSchema.safeParse(id)
  if (!parsed.success) return fail('validation', t.invalidInput, ['id'])
  try {
    const supabase = await createClient()
    const outcome = await action({ supabase, api: analysisApi(), pdfMount: loadAgentKit().uploads.pdfMount }, parsed.data)
    if (!outcome.ok) {
      switch (outcome.reason) {
        case 'not_found':
          return fail('not_found', t.deleteNotFound)
        case 'busy':
          return fail('validation', t.deleteBusy)
        case 'has_house':
          return fail('validation', t.deleteHasHouse)
        case 'remote':
          return fail('internal', t.deleteRemote)
        default:
          return fail('internal', t.deleteFailed)
      }
    }
    return ok({ id: parsed.data, remote: outcome.remote })
  } catch {
    return fail('internal', t.deleteFailed)
  }
}

/** 집 한 채와 딸린 공유 링크·도면 PDF·미리보기·분석 기록·메모를 지운다. */
export async function deleteHouse(id: string): Promise<Result<Deleted>> {
  return run(id, deleteHouseData)
}

/** 집이 없는 분석 한 건(만들다 만 것, 실패, 멈춤)을 지운다. */
export async function deleteAnalysis(id: string): Promise<Result<Deleted>> {
  return run(id, deleteAnalysisData)
}
