import { beforeEach, describe, expect, it, vi } from 'vitest'

// 삭제 action의 문지기(로그인·역할·입력)와 결과 문구만 본다. 삭제 순서는 tests/delete-house.test.ts가 본다.

const fake = vi.hoisted(() => ({
  role: 'admin' as 'admin' | 'staff',
  signedIn: true,
  requireUser: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  deleteHouseData: vi.fn(),
  deleteAnalysisData: vi.fn(),
  getAnalysisApi: vi.fn(),
}))

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('next/cache', () => ({ revalidatePath: fake.revalidatePath }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))
vi.mock('@/lib/houses/delete', () => ({ deleteHouseData: fake.deleteHouseData, deleteAnalysisData: fake.deleteAnalysisData }))
vi.mock('@/lib/analysis/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analysis/client')>()),
  getAnalysisApi: fake.getAnalysisApi,
}))

import { deleteAnalysis, deleteHouse } from '@/lib/actions/delete'
import { AnalysisConfigError } from '@/lib/analysis/client'

const ID = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
const API = { fake: false }

beforeEach(() => {
  vi.clearAllMocks()
  fake.role = 'admin'
  fake.signedIn = true
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return { id: 'user-1', email: 'user@example.test', role: fake.role }
  })
  fake.createClient.mockResolvedValue({ marker: 'supabase' })
  fake.getAnalysisApi.mockReturnValue(API)
  fake.deleteHouseData.mockResolvedValue({ ok: true, remote: 'deleted' })
  fake.deleteAnalysisData.mockResolvedValue({ ok: true, remote: 'deleted' })
})

describe.each([
  ['deleteHouse', deleteHouse, () => fake.deleteHouseData],
  ['deleteAnalysis', deleteAnalysis, () => fake.deleteAnalysisData],
] as const)('%s', (_name, action, service) => {
  it('로그인하지 않으면 거부된다', async () => {
    fake.signedIn = false
    await expect(action(ID)).rejects.toThrow('NEXT_REDIRECT')
    expect(service()).not.toHaveBeenCalled()
  })

  it('직원은 지울 수 없다(DB를 부르지 않는다)', async () => {
    fake.role = 'staff'
    expect(await action(ID)).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fake.createClient).not.toHaveBeenCalled()
    expect(service()).not.toHaveBeenCalled()
  })

  it('uuid가 아니면 거부한다', async () => {
    expect(await action('nope')).toMatchObject({ ok: false, error: { code: 'validation', fields: ['id'] } })
    expect(service()).not.toHaveBeenCalled()
  })

  it('관리자면 지운다(목록은 화면이 확인 창을 닫을 때 새로 읽으므로 revalidatePath를 부르지 않는다)', async () => {
    expect(await action(ID)).toEqual({ ok: true, data: { id: ID, remote: 'deleted' } })
    expect(service()).toHaveBeenCalledWith({ supabase: { marker: 'supabase' }, api: API, pdfMount: '/drawings/plans.pdf' }, ID)
    expect(fake.revalidatePath).not.toHaveBeenCalled()
  })

  it('API 키가 없으면 api 없이 부르고 건너뛴 것을 알린다', async () => {
    fake.getAnalysisApi.mockImplementation(() => {
      throw new AnalysisConfigError('no_key', 'no key')
    })
    service().mockResolvedValue({ ok: true, remote: 'skipped' })
    expect(await action(ID)).toEqual({ ok: true, data: { id: ID, remote: 'skipped' } })
    expect(service().mock.calls[0][0]).toMatchObject({ api: null })
  })

  it.each([
    ['not_found', 'not_found'],
    ['busy', 'validation'],
    ['has_house', 'validation'],
    ['remote', 'internal'],
    ['storage', 'internal'],
    ['db', 'internal'],
  ])('실패 이유 %s는 code %s와 문구로 돌려준다', async (reason, code) => {
    service().mockResolvedValue({ ok: false, reason })
    const result = await action(ID)
    expect(result).toMatchObject({ ok: false, error: { code } })
    if (!result.ok) expect(result.error.message.length).toBeGreaterThan(5)
  })
})
