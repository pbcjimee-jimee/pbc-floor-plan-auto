import 'server-only'
import type { AnalysisApi, DbClient } from '@/lib/analysis/types'

// 집과 분석을 지운다(5단계 작업 3). 모두 로그인한 사용자의 클라이언트(RLS)로 하며, 지울 권한은 관리자에게만 있다
// (houses·analyses·storage.objects의 *_delete_admin 정책). 권한이 없으면 오류 없이 0행이 지워지므로 지운 행 수를 확인한다.
//
// 순서(다시 실행해도 안전하게):
//   ① 집과 딸린 분석을 읽는다 → ② 진행 중이면 거절 → ③ Anthropic 쪽 세션·도면 사본 → ④ Storage 파일 → ⑤ analyses 행 → ⑥ houses 행
// ③이 실패하면 거기서 멈춘다(세션 ID가 적힌 행을 남겨야 나중에 다시 지울 수 있다).
// 공유 링크와 메모는 houses 행을 지울 때 DB가 함께 지운다(on delete cascade).

export type DeleteContext = {
  supabase: DbClient
  /** Anthropic 클라이언트. 키가 없어 만들 수 없으면 null(원격 삭제를 건너뛴다). */
  api: AnalysisApi | null
  /** 세션에 올린 도면 PDF의 마운트 경로 끝부분(agent-kit/agent.json의 uploads.pdfMount) */
  pdfMount: string
}

export type DeleteOutcome =
  | { ok: true; remote: 'deleted' | 'skipped' }
  | { ok: false; reason: 'not_found' | 'busy' | 'has_house' | 'remote' | 'storage' | 'db' }

type Linked = { id: string; status: string; session_id: string | null; pdf_path: string }

const BUSY = new Set(['starting', 'running', 'collecting'])
const ANALYSIS_COLUMNS = 'id, status, session_id, pdf_path, house_id'
/** 실제 세션 ID의 머리말. 가짜 분석이 적는 ID(fake_…)는 Anthropic에 없다. */
const REAL_SESSION = /^sesn_/

/**
 * 분석들의 세션과 도면 사본을 Anthropic에서 지운다. 지울 수 없는 실제 세션이 있었으면 'skipped'
 * (키 없음, 가짜 분석 방식). 지우다 실패하면 던진다.
 */
async function deleteRemote(ctx: DeleteContext, analyses: Linked[]): Promise<'deleted' | 'skipped'> {
  let remote: 'deleted' | 'skipped' = 'deleted'
  for (const analysis of analyses) {
    if (!analysis.session_id || !REAL_SESSION.test(analysis.session_id)) continue
    if (!ctx.api || ctx.api.fake) {
      remote = 'skipped'
      continue
    }
    await ctx.api.deleteSession(analysis.session_id, ctx.pdfMount)
  }
  return remote
}

/** 버킷의 폴더 바로 아래 파일을 모두 지운다. 없는 폴더는 성공이다. */
async function removeFolder(supabase: DbClient, bucket: string, folder: string): Promise<boolean> {
  const listed = await supabase.storage.from(bucket).list(folder, { limit: 1000 })
  if (listed.error) return false
  const paths = (listed.data ?? []).map((file) => `${folder}/${file.name}`)
  if (!paths.length) return true
  return !(await supabase.storage.from(bucket).remove(paths)).error
}

async function removeDrawings(supabase: DbClient, analyses: Linked[]): Promise<boolean> {
  for (const analysis of analyses) {
    // 도면은 drawings/<분석 ID>/<이름>.pdf 하나다. 폴더째 지워 다시 올린 파일이 남지 않게 한다.
    if (!(await removeFolder(supabase, 'drawings', analysis.id))) return false
  }
  return true
}

/** 집 한 채와 딸린 것(분석, 도면 PDF, 미리보기, Anthropic 쪽 세션·도면 사본)을 지운다. */
export async function deleteHouseData(ctx: DeleteContext, houseId: string): Promise<DeleteOutcome> {
  const { supabase } = ctx
  const house = await supabase.from('houses').select('id').eq('id', houseId).maybeSingle()
  if (house.error) return { ok: false, reason: 'db' }
  if (!house.data) return { ok: false, reason: 'not_found' }

  const linked = await supabase.from('analyses').select(ANALYSIS_COLUMNS).eq('house_id', houseId)
  if (linked.error) return { ok: false, reason: 'db' }
  const analyses: Linked[] = linked.data ?? []
  if (analyses.some((a) => BUSY.has(a.status))) return { ok: false, reason: 'busy' }

  let remote: 'deleted' | 'skipped'
  try {
    remote = await deleteRemote(ctx, analyses)
  } catch {
    return { ok: false, reason: 'remote' }
  }

  if (!(await removeFolder(supabase, 'previews', houseId))) return { ok: false, reason: 'storage' }
  if (!(await removeDrawings(supabase, analyses))) return { ok: false, reason: 'storage' }

  if (analyses.length) {
    const gone = await supabase.from('analyses').delete().eq('house_id', houseId).select('id')
    if (gone.error || (gone.data ?? []).length !== analyses.length) return { ok: false, reason: 'db' }
  }
  const removed = await supabase.from('houses').delete().eq('id', houseId).select('id')
  if (removed.error || (removed.data ?? []).length !== 1) return { ok: false, reason: 'db' }
  return { ok: true, remote }
}

/** 집이 없는 분석 한 건(만들다 만 것, 실패, 멈춤)을 지운다. 집이 딸린 분석은 집을 지워야 한다. */
export async function deleteAnalysisData(ctx: DeleteContext, analysisId: string): Promise<DeleteOutcome> {
  const { supabase } = ctx
  const found = await supabase.from('analyses').select(ANALYSIS_COLUMNS).eq('id', analysisId).maybeSingle()
  if (found.error) return { ok: false, reason: 'db' }
  if (!found.data) return { ok: false, reason: 'not_found' }
  if (found.data.house_id) return { ok: false, reason: 'has_house' }
  if (BUSY.has(found.data.status)) return { ok: false, reason: 'busy' }

  let remote: 'deleted' | 'skipped'
  try {
    remote = await deleteRemote(ctx, [found.data])
  } catch {
    return { ok: false, reason: 'remote' }
  }
  if (!(await removeDrawings(supabase, [found.data]))) return { ok: false, reason: 'storage' }

  const removed = await supabase.from('analyses').delete().eq('id', analysisId).select('id')
  if (removed.error || (removed.data ?? []).length !== 1) return { ok: false, reason: 'db' }
  return { ok: true, remote }
}
