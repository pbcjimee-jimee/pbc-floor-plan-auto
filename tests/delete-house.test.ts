import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type { AnalysisApi } from '@/lib/analysis/types'
import { deleteAnalysisData, deleteHouseData } from '@/lib/houses/delete'
import { MemoryDb } from './fixtures/analysis/memory-db'

// 집·분석 삭제(5단계 작업 3). 순서: 읽기 → 진행 중이면 거절 → Anthropic 쪽 삭제 → Storage → analyses 행 → houses 행.
// 다시 실행해도 안전해야 하고, Anthropic 쪽 삭제가 실패하면 세션 ID를 잃지 않게 DB 행을 남긴다(Review Focus 1).

const PDF_MOUNT = '/drawings/plans.pdf'
const bytes = new Uint8Array([1, 2, 3])

function api(fake = false) {
  const deleteSession = vi.fn<AnalysisApi['deleteSession']>(async () => {})
  return { fake, deleteSession } as unknown as AnalysisApi & { deleteSession: typeof deleteSession }
}

/** 집 한 채 + 끝난 분석 한 건 + 도면 PDF + 미리보기 두 장 */
function seed(db: MemoryDb, patch: { status?: string; sessionId?: string | null } = {}) {
  const house = db.addHouse()
  const sessionId = patch.sessionId === undefined ? 'sesn_abc' : patch.sessionId
  const analysis = db.addAnalysis({ status: patch.status ?? 'done', session_id: sessionId, house_id: house.id })
  const pdfPath = `${analysis.id}/plan.pdf`
  db.row('analyses', analysis.id)!.pdf_path = pdfPath
  db.row('houses', house.id)!.analysis_id = analysis.id
  db.storage.drawings.set(pdfPath, { data: bytes })
  db.storage.previews.set(`${house.id}/page-01.png`, { data: bytes })
  db.storage.previews.set(`${house.id}/page-02.png`, { data: bytes })
  return { houseId: house.id as string, analysisId: analysis.id as string, pdfPath }
}

function ctx(db: MemoryDb, a: AnalysisApi | null) {
  return { supabase: db.client(), api: a, pdfMount: PDF_MOUNT }
}

describe('deleteHouseData', () => {
  it('세션과 도면 사본, 도면 PDF, 미리보기, 분석 행, 집 행을 지운다', async () => {
    const db = new MemoryDb()
    const a = api()
    const other = seed(db) // 다른 집은 건드리지 않는다
    const { houseId } = seed(db)

    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: true, remote: 'deleted' })

    expect(a.deleteSession).toHaveBeenCalledTimes(1)
    expect(a.deleteSession).toHaveBeenCalledWith('sesn_abc', PDF_MOUNT)
    expect(db.tables.houses.map((r) => r.id)).toEqual([other.houseId])
    expect(db.tables.analyses.map((r) => r.id)).toEqual([other.analysisId])
    expect([...db.storage.drawings.keys()]).toEqual([other.pdfPath])
    expect([...db.storage.previews.keys()].every((k) => k.startsWith(`${other.houseId}/`))).toBe(true)
    expect(db.storage.previews.size).toBe(2)
  })

  it('원격 삭제를 가장 먼저 하고 집 행을 가장 나중에 지운다', async () => {
    const db = new MemoryDb()
    const a = api()
    const order: string[] = []
    a.deleteSession.mockImplementation(async () => {
      order.push('remote')
    })
    const { houseId } = seed(db)
    db.calls = []
    await deleteHouseData(ctx(db, a), houseId)
    const writes = db.calls.filter((c) => /remove|delete/.test(c))
    expect(order).toEqual(['remote'])
    expect(writes[writes.length - 1]).toBe('houses.delete')
    expect(writes.indexOf('analyses.delete')).toBeGreaterThan(writes.indexOf('storage.drawings.remove'))
  })

  it.each(['starting', 'running', 'collecting'])('분석이 %s이면 거절하고 아무것도 지우지 않는다', async (status) => {
    const db = new MemoryDb()
    const a = api()
    const { houseId } = seed(db, { status })
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: false, reason: 'busy' })
    expect(a.deleteSession).not.toHaveBeenCalled()
    expect(db.tables.houses).toHaveLength(1)
    expect(db.tables.analyses).toHaveLength(1)
    expect(db.storage.drawings.size).toBe(1)
    expect(db.storage.previews.size).toBe(2)
  })

  it('원격 삭제가 실패하면 멈추고 행과 파일을 남긴다(세션 ID를 잃지 않는다)', async () => {
    const db = new MemoryDb()
    const a = api()
    a.deleteSession.mockRejectedValue(new Error('503'))
    const { houseId, analysisId } = seed(db)
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: false, reason: 'remote' })
    expect(db.row('analyses', analysisId)?.session_id).toBe('sesn_abc')
    expect(db.tables.houses).toHaveLength(1)
    expect(db.storage.drawings.size).toBe(1)
    expect(db.storage.previews.size).toBe(2)
  })

  it('API 키가 없으면(api 없음) 원격은 건너뛰고 끝까지 지운다', async () => {
    const db = new MemoryDb()
    const { houseId } = seed(db)
    expect(await deleteHouseData(ctx(db, null), houseId)).toEqual({ ok: true, remote: 'skipped' })
    expect(db.tables.houses).toHaveLength(0)
    expect(db.tables.analyses).toHaveLength(0)
  })

  it('가짜 분석 방식에서는 실제 세션을 지울 수 없으므로 건너뛴 것으로 알린다', async () => {
    const db = new MemoryDb()
    const a = api(true)
    const { houseId } = seed(db)
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: true, remote: 'skipped' })
    expect(a.deleteSession).not.toHaveBeenCalled()
  })

  it('가짜 분석이 적어 둔 세션 ID는 Anthropic에 없으므로 부르지 않고 지운 것으로 본다', async () => {
    const db = new MemoryDb()
    const a = api()
    const { houseId } = seed(db, { sessionId: 'fake_ok_2000_1b2c' })
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: true, remote: 'deleted' })
    expect(a.deleteSession).not.toHaveBeenCalled()
    expect(db.tables.houses).toHaveLength(0)
  })

  it('분석 없이 등록한 집(스크립트 등록)도 지운다', async () => {
    const db = new MemoryDb()
    const house = db.addHouse()
    expect(await deleteHouseData(ctx(db, api()), house.id as string)).toEqual({ ok: true, remote: 'deleted' })
    expect(db.tables.houses).toHaveLength(0)
  })

  it('중간까지 지워진 상태에서 다시 불러도 끝까지 간다', async () => {
    const db = new MemoryDb()
    const a = api()
    const { houseId } = seed(db)
    // 첫 시도: Storage와 분석 행까지 지우고 집 행에서 막혔다고 본다.
    db.denyDelete.add('houses')
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: false, reason: 'db' })
    expect(db.tables.houses).toHaveLength(1)
    expect(db.tables.analyses).toHaveLength(0)
    db.denyDelete.clear()
    expect(await deleteHouseData(ctx(db, a), houseId)).toEqual({ ok: true, remote: 'deleted' })
    expect(db.tables.houses).toHaveLength(0)
  })

  it('파일을 지우지 못하면 멈추고 행을 남긴다', async () => {
    const db = new MemoryDb()
    const { houseId } = seed(db)
    db.failRemove.add('previews')
    expect(await deleteHouseData(ctx(db, api()), houseId)).toEqual({ ok: false, reason: 'storage' })
    expect(db.tables.houses).toHaveLength(1)
    expect(db.tables.analyses).toHaveLength(1)
  })

  it('없는 집은 not_found', async () => {
    const db = new MemoryDb()
    expect(await deleteHouseData(ctx(db, api()), '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f')).toEqual({ ok: false, reason: 'not_found' })
  })
})

describe('deleteAnalysisData', () => {
  it('집이 없는 분석(멈춤·실패·만들다 만 것)의 세션, 도면 PDF, 행을 지운다', async () => {
    const db = new MemoryDb()
    const a = api()
    const row = db.addAnalysis({ status: 'stopped', session_id: 'sesn_stop' })
    db.row('analyses', row.id)!.pdf_path = `${row.id}/plan.pdf`
    db.storage.drawings.set(`${row.id}/plan.pdf`, { data: bytes })
    expect(await deleteAnalysisData(ctx(db, a), row.id as string)).toEqual({ ok: true, remote: 'deleted' })
    expect(a.deleteSession).toHaveBeenCalledWith('sesn_stop', PDF_MOUNT)
    expect(db.tables.analyses).toHaveLength(0)
    expect(db.storage.drawings.size).toBe(0)
  })

  it('세션을 만들기 전에 멈춘 분석(세션 없음)도 지운다', async () => {
    const db = new MemoryDb()
    const a = api()
    const row = db.addAnalysis({ status: 'created' })
    expect(await deleteAnalysisData(ctx(db, a), row.id as string)).toEqual({ ok: true, remote: 'deleted' })
    expect(a.deleteSession).not.toHaveBeenCalled()
    expect(db.tables.analyses).toHaveLength(0)
  })

  it('집이 딸린 분석은 여기서 지우지 않는다(집을 지워야 한다)', async () => {
    const db = new MemoryDb()
    const { analysisId } = seed(db)
    expect(await deleteAnalysisData(ctx(db, api()), analysisId)).toEqual({ ok: false, reason: 'has_house' })
    expect(db.tables.analyses).toHaveLength(1)
  })

  it('진행 중이면 거절한다', async () => {
    const db = new MemoryDb()
    const row = db.addAnalysis({ status: 'running', session_id: 'sesn_run' })
    expect(await deleteAnalysisData(ctx(db, api()), row.id as string)).toEqual({ ok: false, reason: 'busy' })
    expect(db.tables.analyses).toHaveLength(1)
  })

  it('없는 분석은 not_found, 권한이 없어 0행이면 db', async () => {
    const db = new MemoryDb()
    expect(await deleteAnalysisData(ctx(db, api()), '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f')).toEqual({ ok: false, reason: 'not_found' })
    const row = db.addAnalysis({ status: 'failed' })
    db.denyDelete.add('analyses')
    expect(await deleteAnalysisData(ctx(db, api()), row.id as string)).toEqual({ ok: false, reason: 'db' })
  })
})
