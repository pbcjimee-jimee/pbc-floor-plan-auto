import { beforeEach, describe, expect, it, vi } from 'vitest'

// 집마다 내부 메모(5단계 작업 6). Supabase와 세션은 가짜다. DB 호출은 메서드 사슬과 차례로 돌려줄 결과로 흉내 낸다.
// 순서는 언제나 requireUser() → Zod → DB. 고치기·지우기는 쓴 사람 또는 관리자만(DB의 RLS도 같다).

type Call = { method: string; args: unknown[] }
type DbResult = { data: unknown; error: unknown }

const fake = vi.hoisted(() => ({
  signedIn: true,
  user: { id: 'user-1', email: 'staff@example.test', role: 'staff' as 'staff' | 'admin' },
  results: [] as DbResult[],
  queries: [] as { table: string; calls: Call[] }[],
  requireUser: vi.fn(),
  createClient: vi.fn(),
}))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({ get: () => undefined })) }))
vi.mock('@/lib/auth/session', () => ({ requireUser: fake.requireUser }))
vi.mock('@/lib/supabase/server', () => ({ createClient: fake.createClient }))

import { addNote, deleteNote, listNotes, updateNote } from '@/lib/actions/notes'

const HOUSE = '3f2b8c1e-9a4d-4c2b-8e1f-2a3b4c5d6e7f'
const NOTE = '7a1c9b2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'
const T1 = '2026-12-03T01:00:00.000Z'
const T2 = '2026-12-03T02:00:00.000Z'

function row(patch: Record<string, unknown> = {}) {
  return { id: NOTE, house_id: HOUSE, body: '현관 색 확정 전', author: 'staff@example.test', created_by: 'user-1', created_at: T1, updated_at: T1, ...patch }
}

function queryBuilder(table: string) {
  const query = { table, calls: [] as Call[] }
  fake.queries.push(query)
  const builder: Record<string, unknown> = {}
  for (const method of ['select', 'insert', 'update', 'delete', 'eq', 'order', 'limit', 'single', 'maybeSingle']) {
    builder[method] = (...args: unknown[]) => {
      query.calls.push({ method, args })
      return builder
    }
  }
  builder.then = (resolve: (value: DbResult) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve(fake.results.shift() ?? { data: null, error: null }).then(resolve, reject)
  return builder
}

const methods = (i: number) => fake.queries[i].calls.map((c) => c.method)
const args = (i: number, method: string) => fake.queries[i].calls.find((c) => c.method === method)?.args

beforeEach(() => {
  vi.clearAllMocks()
  fake.signedIn = true
  fake.user = { id: 'user-1', email: 'staff@example.test', role: 'staff' }
  fake.results = []
  fake.queries = []
  fake.requireUser.mockImplementation(async () => {
    if (!fake.signedIn) throw new Error('NEXT_REDIRECT:/login?reason=session')
    return fake.user
  })
  fake.createClient.mockImplementation(async () => ({ from: (table: string) => queryBuilder(table) }))
})

describe('로그인하지 않으면', () => {
  it('네 action 모두 DB를 부르지 않고 거부된다', async () => {
    fake.signedIn = false
    const calls = [() => listNotes(HOUSE), () => addNote({ houseId: HOUSE, body: 'x' }), () => updateNote({ id: NOTE, body: 'x' }), () => deleteNote(NOTE)]
    for (const call of calls) await expect(call()).rejects.toThrow('NEXT_REDIRECT')
    expect(fake.createClient).not.toHaveBeenCalled()
  })
})

describe('입력 검증', () => {
  it('uuid가 아니면 DB를 부르지 않는다', async () => {
    expect(await listNotes('nope')).toMatchObject({ ok: false, error: { code: 'validation', fields: ['houseId'] } })
    expect(await addNote({ houseId: 'nope', body: 'x' })).toMatchObject({ ok: false, error: { code: 'validation', fields: ['houseId'] } })
    expect(await updateNote({ id: 'nope', body: 'x' })).toMatchObject({ ok: false, error: { code: 'validation', fields: ['id'] } })
    expect(await deleteNote('nope')).toMatchObject({ ok: false, error: { code: 'validation', fields: ['id'] } })
    expect(fake.queries).toHaveLength(0)
  })

  it.each([
    ['빈 글', ''],
    ['공백뿐인 글', ' \n\t '],
    ['2,000자를 넘는 글', 'a'.repeat(2001)],
    ['글자가 아닌 값', 42],
  ])('%s은 거절한다(넣기·고치기 모두)', async (_name, body) => {
    expect(await addNote({ houseId: HOUSE, body: body as string })).toMatchObject({ ok: false, error: { code: 'validation', fields: ['body'] } })
    expect(await updateNote({ id: NOTE, body: body as string })).toMatchObject({ ok: false, error: { code: 'validation', fields: ['body'] } })
    expect(fake.queries).toHaveLength(0)
  })
})

describe('listNotes', () => {
  it('그 집의 메모를 오래된 것부터 읽고, 내 것과 고칠 수 있는 것을 표시한다', async () => {
    fake.results = [{ data: [row(), row({ id: 'n2', author: 'admin@example.test', created_by: 'user-9', updated_at: T2 })], error: null }]
    const result = await listNotes(HOUSE)
    expect(result).toEqual({
      ok: true,
      data: [
        { id: NOTE, houseId: HOUSE, body: '현관 색 확정 전', author: 'staff@example.test', mine: true, editable: true, edited: false, createdAt: T1, updatedAt: T1 },
        { id: 'n2', houseId: HOUSE, body: '현관 색 확정 전', author: 'admin@example.test', mine: false, editable: false, edited: true, createdAt: T1, updatedAt: T2 },
      ],
    })
    expect(fake.queries[0].table).toBe('house_notes')
    expect(args(0, 'eq')).toEqual(['house_id', HOUSE])
    expect(args(0, 'order')).toEqual(['created_at', { ascending: true }])
  })

  it('관리자는 남의 메모도 고칠 수 있다고 표시한다', async () => {
    fake.user = { id: 'admin-1', email: 'admin@example.test', role: 'admin' }
    fake.results = [{ data: [row()], error: null }]
    const result = await listNotes(HOUSE)
    expect(result.ok && result.data[0]).toMatchObject({ mine: false, editable: true })
  })

  it('DB 오류면 실패이고 오류 내용을 내보내지 않는다', async () => {
    fake.results = [{ data: null, error: { message: 'relation "house_notes" does not exist' } }]
    const result = await listNotes(HOUSE)
    expect(result).toMatchObject({ ok: false, error: { code: 'internal' } })
    expect(JSON.stringify(result)).not.toContain('relation')
  })
})

describe('addNote', () => {
  it('앞뒤 공백을 정리해 넣는다. 쓴 사람은 서버(DB 트리거)가 적으므로 보내지 않는다', async () => {
    fake.results = [{ data: row({ body: '첫 줄\n둘째 줄' }), error: null }]
    const result = await addNote({ houseId: HOUSE, body: '  첫 줄\n둘째 줄\n ' })
    expect(result).toMatchObject({ ok: true, data: { body: '첫 줄\n둘째 줄', mine: true, editable: true } })
    expect(args(0, 'insert')).toEqual([{ house_id: HOUSE, body: '첫 줄\n둘째 줄' }])
  })

  it('HTML은 글자 그대로 저장한다(화면이 글자로만 그린다)', async () => {
    const body = '<img src=x onerror=alert(1)>'
    fake.results = [{ data: row({ body }), error: null }]
    const result = await addNote({ houseId: HOUSE, body })
    expect(result.ok && result.data.body).toBe(body)
  })

  it('없는 집이면 not_found', async () => {
    fake.results = [{ data: null, error: { code: '23503' } }]
    expect(await addNote({ houseId: HOUSE, body: 'x' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('updateNote', () => {
  it('내 메모의 body만 고친다', async () => {
    fake.results = [
      { data: { created_by: 'user-1' }, error: null },
      { data: [row({ body: '고친 글', updated_at: T2 })], error: null },
    ]
    const result = await updateNote({ id: NOTE, body: ' 고친 글 ' })
    expect(result).toMatchObject({ ok: true, data: { body: '고친 글', edited: true } })
    expect(args(1, 'update')).toEqual([{ body: '고친 글' }])
    expect(args(1, 'eq')).toEqual(['id', NOTE])
  })

  it('남의 메모는 forbidden이고 update를 부르지 않는다', async () => {
    fake.results = [{ data: { created_by: 'user-9' }, error: null }]
    expect(await updateNote({ id: NOTE, body: 'x' })).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fake.queries).toHaveLength(1)
    expect(methods(0)).not.toContain('update')
  })

  it('관리자는 남의 메모도 고친다', async () => {
    fake.user = { id: 'admin-1', email: 'admin@example.test', role: 'admin' }
    fake.results = [
      { data: { created_by: 'user-9' }, error: null },
      { data: [row({ created_by: 'user-9', body: 'x' })], error: null },
    ]
    expect(await updateNote({ id: NOTE, body: 'x' })).toMatchObject({ ok: true, data: { mine: false, editable: true } })
  })

  it('없는 메모는 not_found, DB가 0행을 돌려줘도(권한 없음) not_found', async () => {
    fake.results = [{ data: null, error: null }]
    expect(await updateNote({ id: NOTE, body: 'x' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
    fake.results = [
      { data: { created_by: 'user-1' }, error: null },
      { data: [], error: null },
    ]
    expect(await updateNote({ id: NOTE, body: 'x' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('deleteNote', () => {
  it('내 메모를 지운다', async () => {
    fake.results = [
      { data: { created_by: 'user-1' }, error: null },
      { data: [{ id: NOTE }], error: null },
    ]
    expect(await deleteNote(NOTE)).toEqual({ ok: true, data: { id: NOTE } })
    expect(methods(1)).toEqual(['delete', 'eq', 'select'])
    expect(args(1, 'eq')).toEqual(['id', NOTE])
  })

  it('남의 메모는 forbidden이고 delete를 부르지 않는다. 관리자는 지운다', async () => {
    fake.results = [{ data: { created_by: 'user-9' }, error: null }]
    expect(await deleteNote(NOTE)).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(fake.queries).toHaveLength(1)

    fake.user = { id: 'admin-1', email: 'admin@example.test', role: 'admin' }
    fake.queries = []
    fake.results = [
      { data: { created_by: 'user-9' }, error: null },
      { data: [{ id: NOTE }], error: null },
    ]
    expect(await deleteNote(NOTE)).toEqual({ ok: true, data: { id: NOTE } })
  })

  it('없는 메모와 0행은 not_found', async () => {
    fake.results = [{ data: null, error: null }]
    expect(await deleteNote(NOTE)).toMatchObject({ ok: false, error: { code: 'not_found' } })
    fake.results = [
      { data: { created_by: 'user-1' }, error: null },
      { data: [], error: null },
    ]
    expect(await deleteNote(NOTE)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})
