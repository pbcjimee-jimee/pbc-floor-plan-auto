// RLS 통합 시험. 실제 Supabase(로컬 또는 개발용 프로젝트)에 마이그레이션을 적용한 뒤 돌린다.
//
//   npm run test:rls        (.env.local을 읽는다)
//
// service role 키 없이 돈다. 공개 키(anon)와 시험 계정(DEV_STAFF_*·DEV_ADMIN_*, npm run seed:dev가 만든다)으로
// 로그인해서 확인한다. 주소·공개 키는 FPA_TEST_SUPABASE_URL·FPA_TEST_PUBLISHABLE_KEY가 있으면 그것을,
// 없으면 앱과 같은 NEXT_PUBLIC_SUPABASE_URL·NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY를 쓴다.
// 주소·공개 키·두 계정 중 하나라도 없으면 건너뛴다.
//
// "비활성 사용자" 시험만 사용자를 새로 만들어야 하므로 FPA_TEST_SERVICE_ROLE_KEY가 있을 때만 돈다.
// 시험이 만든 집(과 함께 지워지는 공유 링크)은 끝나고 admin으로 지우고, 회사 설정은 원래 값으로 되돌린다.
// 다른 앱의 운영 DB면 시작하지 않는다(scripts/supabase-target.mjs).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SharedDatabase } from '@/lib/houses/shared'
import type { Json } from '@/lib/supabase/database.types'
import { checkSupabaseTarget } from '../scripts/supabase-target.mjs'

const env = process.env
const url = env.FPA_TEST_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const publishableKey = env.FPA_TEST_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
const serviceRoleKey = env.FPA_TEST_SERVICE_ROLE_KEY
const accounts = {
  staff: { email: env.DEV_STAFF_EMAIL, password: env.DEV_STAFF_PASSWORD },
  admin: { email: env.DEV_ADMIN_EMAIL, password: env.DEV_ADMIN_PASSWORD },
}
const configured = Boolean(
  url && publishableKey && accounts.staff.email && accounts.staff.password && accounts.admin.email && accounts.admin.password,
)

type Client = SupabaseClient<SharedDatabase>
type Table = keyof SharedDatabase['public']['Tables']
const TABLES: Table[] = ['user_profiles', 'houses', 'house_shares', 'company_settings']

const clientOptions = { auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false } }
const run = randomBytes(4).toString('hex')

function token() {
  return randomBytes(32).toString('base64url')
}

function newClient(key: string): Client {
  return createClient<SharedDatabase>(url as string, key, clientOptions)
}

/** 쓰기가 거부됐는지: 오류가 났거나, 바뀐 행이 하나도 없다. */
function expectNoRowsWritten(result: { error: unknown; data: unknown[] | null }) {
  if (result.error) return
  expect(result.data ?? []).toHaveLength(0)
}

describe.skipIf(!configured)('RLS 통합 시험(실제 Supabase, service role 없음)', () => {
  let anon: Client
  const users = {} as Record<'admin' | 'staff', { id: string; client: Client }>
  const houseIds: string[] = []
  let originalSettings: { default_rates: Json; paint: Json } | null = null

  async function signIn(role: 'admin' | 'staff') {
    const { email, password } = accounts[role]
    const client = newClient(publishableKey as string)
    const signedIn = await client.auth.signInWithPassword({ email: email as string, password: password as string })
    if (signedIn.error) throw new Error(`${role} 시험 계정으로 로그인하지 못했다(${signedIn.error.code ?? signedIn.error.status})`)
    return { id: signedIn.data.user.id, client }
  }

  /** staff가 집을 하나 만든다. 끝나고 admin이 지운다. */
  async function staffHouse(title: string, estimate: Json = {}) {
    const { data, error } = await users.staff.client
      .from('houses')
      .insert({ title: `RLS ${title} ${run}`, source: { rls: run }, model: { rls: run }, estimate })
      .select('id')
      .single()
    if (error) throw error
    houseIds.push(data.id)
    return data.id
  }

  async function staffShare(houseId: string, showPrices = false) {
    const value = token()
    const { error } = await users.staff.client
      .from('house_shares')
      .insert({ house_id: houseId, token: value, show_prices: showPrices })
    if (error) throw error
    return value
  }

  beforeAll(async () => {
    const target = checkSupabaseTarget(url, { allowRemote: true, keys: [serviceRoleKey, publishableKey] })
    if (!target.ok) throw new Error(target.reason)

    anon = newClient(publishableKey as string)
    users.admin = await signIn('admin')
    users.staff = await signIn('staff')

    const settings = await users.admin.client.from('company_settings').select('default_rates, paint').eq('id', true).single()
    if (settings.error) throw settings.error
    originalSettings = settings.data
  })

  afterAll(async () => {
    const admin = users.admin?.client
    if (!admin) return
    // 공유 링크는 집을 지우면 함께 지워진다(on delete cascade).
    if (houseIds.length) await admin.from('houses').delete().in('id', houseIds)
    if (originalSettings) await admin.from('company_settings').update(originalSettings).eq('id', true)
    await Promise.all([users.admin.client.auth.signOut(), users.staff?.client.auth.signOut()])
  })

  it('anon은 네 테이블 모두 한 행도 읽지 못한다', async () => {
    const houseId = await staffHouse('anon-read')
    await staffShare(houseId)
    for (const table of TABLES) {
      const { data } = await anon.from(table).select('*').limit(5)
      expect(data ?? [], table).toHaveLength(0)
    }
  })

  it('anon은 네 테이블 모두 쓰지 못한다', async () => {
    const houseId = await staffHouse('anon-write')
    const writes = [
      await anon
        .from('user_profiles')
        .insert({ id: users.staff.id, email: `anon-${run}@example.test`, role: 'admin' })
        .select(),
      await anon.from('houses').insert({ title: 'anon', source: {}, model: {} }).select(),
      await anon.from('houses').update({ title: 'anon' }).eq('id', houseId).select(),
      await anon.from('houses').delete().eq('id', houseId).select(),
      await anon.from('house_shares').insert({ house_id: houseId, token: token() }).select(),
      await anon.from('company_settings').update({ paint: { anon: true } }).eq('id', true).select(),
    ]
    for (const result of writes) {
      expect(result.error).not.toBeNull()
      expect(result.data ?? []).toHaveLength(0)
    }
    const still = await users.staff.client.from('houses').select('title').eq('id', houseId).single()
    expect(still.data?.title).toBe(`RLS anon-write ${run}`)
  })

  it('staff는 자기 user_profiles 행만 읽고, 역할을 바꾸지 못한다', async () => {
    const staff = users.staff.client
    const other = await staff.from('user_profiles').select('id').eq('id', users.admin.id)
    expect(other.data ?? []).toHaveLength(0)

    const all = await staff.from('user_profiles').select('id, role')
    expect(all.data).toEqual([{ id: users.staff.id, role: 'staff' }])

    const promote = await staff.from('user_profiles').update({ role: 'admin' }).eq('id', users.staff.id).select()
    expect(promote.error).not.toBeNull()
  })

  it('staff는 houses를 만들고 고치지만 지우지 못한다. created_by는 서버가 적는다', async () => {
    const staff = users.staff.client
    const created = await staff
      .from('houses')
      .insert({ title: `RLS staff ${run}`, source: { a: 1 }, model: { a: 1 }, created_by: users.admin.id })
      .select('id, created_by, updated_by')
      .single()
    expect(created.error).toBeNull()
    if (!created.data) throw new Error('집을 만들지 못했다')
    houseIds.push(created.data.id)
    // 남의 이름으로 만들 수 없다: 트리거가 만든 사람을 로그인한 사람으로 적는다.
    expect(created.data.created_by).toBe(users.staff.id)
    expect(created.data.updated_by).toBe(users.staff.id)

    const updated = await staff
      .from('houses')
      .update({ title: `RLS staff edited ${run}`, status: 'confirmed', created_by: users.admin.id })
      .eq('id', created.data.id)
      .select('title, status, created_by')
    expect(updated.error).toBeNull()
    expect(updated.data).toEqual([{ title: `RLS staff edited ${run}`, status: 'confirmed', created_by: users.staff.id }])

    const deleted = await staff.from('houses').delete().eq('id', created.data.id).select()
    expectNoRowsWritten(deleted)
    const still = await staff.from('houses').select('id').eq('id', created.data.id)
    expect(still.data).toHaveLength(1)
  })

  it('한 집에 살아 있는 공유 링크는 하나뿐이다(두 번째는 거부, 끄면 새로 만들 수 있다). staff는 지우지 못한다', async () => {
    const houseId = await staffHouse('share')
    const staff = users.staff.client

    const first = await staff.from('house_shares').insert({ house_id: houseId, token: token() }).select('id').single()
    expect(first.error).toBeNull()

    const second = await staff.from('house_shares').insert({ house_id: houseId, token: token() }).select()
    expect(second.error?.code).toBe('23505')

    const revoked = await staff
      .from('house_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', first.data?.id ?? '')
      .select('id')
    expect(revoked.data).toHaveLength(1)

    const third = await staff.from('house_shares').insert({ house_id: houseId, token: token() }).select('id')
    expect(third.error).toBeNull()
    expect(third.data).toHaveLength(1)

    const staffDelete = await staff.from('house_shares').delete().eq('house_id', houseId).select()
    expectNoRowsWritten(staffDelete)
    const left = await staff.from('house_shares').select('id').eq('house_id', houseId)
    expect(left.data).toHaveLength(2)
  })

  it('짧은 토큰은 받지 않는다', async () => {
    const houseId = await staffHouse('short-token')
    const result = await users.staff.client.from('house_shares').insert({ house_id: houseId, token: 'short' }).select()
    expect(result.error?.code).toBe('23514')
  })

  it('staff는 company_settings를 읽지만 고치지 못하고, admin은 고친다', async () => {
    const staff = users.staff.client
    const read = await staff.from('company_settings').select('id')
    expect(read.data).toEqual([{ id: true }])

    const staffUpdate = await staff.from('company_settings').update({ paint: { staff: run } }).eq('id', true).select()
    expectNoRowsWritten(staffUpdate)
    const afterStaff = await staff.from('company_settings').select('paint').eq('id', true).single()
    expect(afterStaff.data?.paint).toEqual(originalSettings?.paint)

    const adminUpdate = await users.admin.client
      .from('company_settings')
      .update({ paint: { admin: run } })
      .eq('id', true)
      .select('paint, updated_by')
    expect(adminUpdate.error).toBeNull()
    expect(adminUpdate.data).toEqual([{ paint: { admin: run }, updated_by: users.admin.id }])

    const insert = await staff.from('company_settings').insert({ id: true }).select()
    expect(insert.error).not.toBeNull()

    if (originalSettings) {
      const restored = await users.admin.client.from('company_settings').update(originalSettings).eq('id', true).select('id')
      expect(restored.data).toHaveLength(1)
    }
  })

  it('anon은 get_shared_house로 살아 있는 토큰만 읽는다. 꺼진 토큰·없는 토큰은 똑같이 null', async () => {
    const estimate = { rates: { walls: 23.5 }, exclude: ['0|bed1|walls'] }
    const houseId = await staffHouse('rpc', estimate)
    const live = await staffShare(houseId)

    const read = await anon.rpc('get_shared_house', { p_token: live })
    expect(read.error).toBeNull()
    expect(read.data).toMatchObject({ title: `RLS rpc ${run}`, status: 'draft', show_prices: false, model: { rls: run } })
    expect(read.data).not.toHaveProperty('source')
    // 금액을 숨긴 링크: 단가는 빠지고 수량 쪽 설정(제외 등)은 남는다.
    expect(read.data).toHaveProperty('estimate')
    expect((read.data as { estimate: Record<string, unknown> }).estimate).not.toHaveProperty('rates')
    expect((read.data as { estimate: Record<string, unknown> }).estimate.exclude).toEqual(['0|bed1|walls'])
    expect(JSON.stringify(read.data)).not.toContain('23.5')

    const priced = await users.staff.client.from('house_shares').update({ show_prices: true }).eq('token', live).select('id')
    expect(priced.data).toHaveLength(1)
    const withPrices = await anon.rpc('get_shared_house', { p_token: live })
    expect(withPrices.data).toMatchObject({ show_prices: true, estimate: { rates: { walls: 23.5 } } })

    const off = await users.staff.client
      .from('house_shares')
      .update({ revoked_at: new Date().toISOString() })
      .eq('token', live)
      .select('id')
    expect(off.data).toHaveLength(1)
    const revoked = await anon.rpc('get_shared_house', { p_token: live })
    const missing = await anon.rpc('get_shared_house', { p_token: token() })
    expect(revoked).toMatchObject({ data: null, error: null })
    expect(missing).toMatchObject({ data: null, error: null })
  })

  // 내부 메모(5단계 작업 6, supabase/migrations/20261203000000_house_notes.sql).
  it('house_notes: 쓴 사람은 서버가 적고, 남의 메모는 고치거나 지우지 못하며(admin은 가능), 집을 지우면 함께 사라진다', async () => {
    const houseId = await staffHouse('notes')
    const otherHouseId = await staffHouse('notes-other')
    const staff = users.staff.client
    const admin = users.admin.client

    // 남의 이름·이메일로 넣어도 서버가 로그인한 사람으로 적는다.
    const mine = await staff
      .from('house_notes')
      .insert({ house_id: houseId, body: `staff note ${run}`, author: 'forged@example.test', created_by: users.admin.id })
      .select('id, author, created_by')
      .single()
    expect(mine.error).toBeNull()
    if (!mine.data) throw new Error('메모를 만들지 못했다')
    expect(mine.data).toMatchObject({ author: accounts.staff.email, created_by: users.staff.id })
    const theirs = await admin.from('house_notes').insert({ house_id: houseId, body: `admin note ${run}` }).select('id').single()
    expect(theirs.error).toBeNull()
    if (!theirs.data) throw new Error('메모를 만들지 못했다')

    // anon은 읽지도 넣지도 못한다.
    const anonRead = await anon.from('house_notes').select('id').eq('house_id', houseId)
    expect(anonRead.data ?? []).toHaveLength(0)
    expect((await anon.from('house_notes').insert({ house_id: houseId, body: 'anon' })).error).not.toBeNull()

    // 빈 글과 2,000자를 넘는 글은 DB가 거절한다.
    expect((await staff.from('house_notes').insert({ house_id: houseId, body: '   ' })).error).not.toBeNull()
    expect((await staff.from('house_notes').insert({ house_id: houseId, body: 'a'.repeat(2001) })).error).not.toBeNull()

    // 쓴 사람은 body만 고친다. 다른 집으로 옮길 수 없다(고칠 수 있는 칸은 body뿐).
    const edited = await staff.from('house_notes').update({ body: 'edited' }).eq('id', mine.data.id).select('body, created_by')
    expect(edited.error).toBeNull()
    expect(edited.data).toEqual([{ body: 'edited', created_by: users.staff.id }])
    // Update 타입에는 body만 있다. 타입을 속여 다른 칸을 보내도 DB가 거절하는지 본다.
    const moved = await staff
      .from('house_notes')
      .update({ house_id: otherHouseId } as never)
      .eq('id', mine.data.id)
      .select('id')
    expect(moved.error).not.toBeNull()

    // staff는 admin의 메모를 고치거나 지우지 못한다.
    expectNoRowsWritten(await staff.from('house_notes').update({ body: 'x' }).eq('id', theirs.data.id).select())
    expectNoRowsWritten(await staff.from('house_notes').delete().eq('id', theirs.data.id).select())

    // admin은 staff의 메모를 고치고 지운다.
    const adminEdit = await admin.from('house_notes').update({ body: 'by admin' }).eq('id', mine.data.id).select('body, created_by')
    expect(adminEdit.data).toEqual([{ body: 'by admin', created_by: users.staff.id }])
    const adminDelete = await admin.from('house_notes').delete().eq('id', mine.data.id).select('id')
    expect(adminDelete.data).toEqual([{ id: mine.data.id }])

    // 집을 지우면 메모도 사라진다(on delete cascade).
    expect((await admin.from('houses').delete().eq('id', houseId).select('id')).data).toEqual([{ id: houseId }])
    const left = await admin.from('house_notes').select('id').eq('house_id', houseId)
    expect(left.data).toHaveLength(0)
  })

  // 저장 기록(5단계 묶음 6, supabase/migrations/20261208000000_house_versions.sql).
  it('house_versions: 직원이 넣고 읽으며(쓴 사람은 서버가 적는다) 고치기·지우기는 거절, 31개째를 넣으면 가장 오래된 것이 지워지고, 집을 지우면 함께 사라진다', async () => {
    const houseId = await staffHouse('versions')
    const otherHouseId = await staffHouse('versions-other')
    const staff = users.staff.client
    const admin = users.admin.client
    const row = (house: string, n: number) => ({
      house_id: house,
      kind: 'save' as const,
      status: 'draft' as const,
      title: `v${n}`,
      source: { rls: run, n },
      estimate: {},
      resolved: [],
    })

    // 남의 이름·이메일로 넣어도 서버가 로그인한 사람으로 적는다.
    const first = await staff
      .from('house_versions')
      .insert({ ...row(houseId, 0), author: 'forged@example.test', created_by: users.admin.id })
      .select('id, author, created_by')
      .single()
    expect(first.error).toBeNull()
    if (!first.data) throw new Error('저장본을 넣지 못했다')
    expect(first.data).toMatchObject({ author: accounts.staff.email, created_by: users.staff.id })
    const other = await staff.from('house_versions').insert(row(otherHouseId, 0)).select('id').single()
    expect(other.error).toBeNull()

    // anon은 읽지도 넣지도 못한다.
    const anonRead = await anon.from('house_versions').select('id').eq('house_id', houseId)
    expect(anonRead.data ?? []).toHaveLength(0)
    expect((await anon.from('house_versions').insert(row(houseId, 99))).error).not.toBeNull()

    // 모르는 종류, 배열이 아닌 resolved, 객체가 아닌 source는 DB가 거절한다.
    expect((await staff.from('house_versions').insert({ ...row(houseId, 98), kind: 'merge' as never })).error).not.toBeNull()
    expect((await staff.from('house_versions').insert({ ...row(houseId, 97), resolved: {} })).error).not.toBeNull()
    expect((await staff.from('house_versions').insert({ ...row(houseId, 96), source: [] })).error).not.toBeNull()

    // 고치기·지우기 권한이 없다(admin도). Update 타입이 비어 있어 타입을 속여 보낸다.
    for (const client of [staff, admin]) {
      const edit = await client
        .from('house_versions')
        .update({ title: 'edited' } as never)
        .eq('id', first.data.id)
        .select('id')
      expect(edit.error).not.toBeNull()
      const removed = await client.from('house_versions').delete().eq('id', first.data.id).select('id')
      expect(removed.error).not.toBeNull()
    }
    const kept = await staff.from('house_versions').select('title').eq('id', first.data.id).single()
    expect(kept.data?.title).toBe('v0')

    // 30개를 더 넣으면(모두 31개) 가장 오래된 것이 지워지고 30개가 남는다. 다른 집의 기록은 그대로다.
    for (let n = 1; n <= 30; n++) {
      const added = await staff.from('house_versions').insert(row(houseId, n))
      expect(added.error).toBeNull()
    }
    const left = await staff
      .from('house_versions')
      .select('id, title')
      .eq('house_id', houseId)
      .order('created_at', { ascending: false })
    expect(left.data).toHaveLength(30)
    expect(left.data?.map((r) => r.id)).not.toContain(first.data.id)
    expect(left.data?.[0]?.title).toBe('v30')
    const otherLeft = await staff.from('house_versions').select('id').eq('house_id', otherHouseId)
    expect(otherLeft.data).toEqual([{ id: other.data?.id }])

    // 되돌림 줄은 저장본을 가리키고, 가리키던 저장본이 밀려 지워지면 null이 된다.
    const oldest = left.data?.[29]?.id as string
    const restored = await staff
      .from('house_versions')
      .insert({ ...row(houseId, 31), kind: 'restore', restored_from: oldest })
      .select('id')
      .single()
    expect(restored.error).toBeNull()
    // insert의 returning은 정리 트리거 전 값이라 다시 읽는다.
    const reread = await staff.from('house_versions').select('restored_from').eq('id', restored.data?.id ?? '').single()
    expect(reread.data).toEqual({ restored_from: null })
    expect((await staff.from('house_versions').select('id').eq('id', oldest)).data).toHaveLength(0)

    // 집을 지우면 기록도 사라진다(on delete cascade).
    expect((await admin.from('houses').delete().eq('id', houseId).select('id')).data).toEqual([{ id: houseId }])
    const gone = await admin.from('house_versions').select('id').eq('house_id', houseId)
    expect(gone.data).toHaveLength(0)
  })

  // 5단계 작업 7: 새 도면 분석의 기본 금액 상한. analysis_config는 직원도 고치는 표라(에이전트·환경 ID), 이 칸만 트리거가 admin으로 막는다.
  it('analysis_config.default_budget_cents: staff는 읽지만 바꾸지 못하고(다른 칸은 고친다), admin은 범위 안에서 바꾼다', async () => {
    const staff = users.staff.client
    const admin = users.admin.client
    const before = await admin.from('analysis_config').select('default_budget_cents, agent_hash').eq('id', true).single()
    expect(before.error).toBeNull()
    const original = before.data!.default_budget_cents
    expect(original).toBeGreaterThanOrEqual(100)
    const other = original === 1300 ? 1400 : 1300

    try {
      const staffRead = await staff.from('analysis_config').select('default_budget_cents').eq('id', true).single()
      expect(staffRead.data?.default_budget_cents).toBe(original)

      // staff: 기본 상한은 거절(42501), 다른 칸은 그대로 고칠 수 있다(값은 그대로 다시 적는다).
      const staffUpdate = await staff.from('analysis_config').update({ default_budget_cents: other }).eq('id', true).select('default_budget_cents')
      expect(staffUpdate.error?.code).toBe('42501')
      const staffOther = await staff.from('analysis_config').update({ agent_hash: before.data!.agent_hash }).eq('id', true).select('id')
      expect(staffOther.error).toBeNull()
      expect(staffOther.data).toHaveLength(1)

      const adminUpdate = await admin.from('analysis_config').update({ default_budget_cents: other }).eq('id', true).select('default_budget_cents')
      expect(adminUpdate.error).toBeNull()
      expect(adminUpdate.data?.[0]?.default_budget_cents).toBe(other)

      // 범위(100~10000) 밖은 admin도 넣지 못한다.
      for (const bad of [99, 10001]) {
        const outOfRange = await admin.from('analysis_config').update({ default_budget_cents: bad }).eq('id', true).select('default_budget_cents')
        expect(outOfRange.error?.code).toBe('23514')
      }
    } finally {
      // 실제 설정이다. 시험이 어떻게 끝나든 원래 값으로 돌려놓는다.
      await admin.from('analysis_config').update({ default_budget_cents: original }).eq('id', true)
    }
    const after = await admin.from('analysis_config').select('default_budget_cents').eq('id', true).single()
    expect(after.data?.default_budget_cents).toBe(original)
  })

  it('staff는 paint_scope(도장 범위)가 든 분석을 만들고 읽는다. 배열이 아닌 값은 DB가 거부한다', async () => {
    // 20261204000000_analysis_paint_scope.sql을 적용한 뒤에 돈다.
    const staff = users.staff.client
    const created = await staff
      .from('analyses')
      .insert({ pdf_path: `rls/${run}/plan.pdf`, pdf_name: 'plan.pdf', pdf_size: 4, budget_cents: 100, paint_scope: ['ceil', 'walls'] })
      .select('id, paint_scope, created_by')
      .single()
    expect(created.error).toBeNull()
    if (!created.data) throw new Error('분석을 만들지 못했다')
    try {
      expect(created.data).toEqual({ id: created.data.id, paint_scope: ['ceil', 'walls'], created_by: users.staff.id })
      const read = await staff.from('analyses').select('paint_scope').eq('id', created.data.id).single()
      expect(read.data?.paint_scope).toEqual(['ceil', 'walls'])

      const notArray = await staff
        .from('analyses')
        .insert({ pdf_path: `rls/${run}/x.pdf`, pdf_name: 'x.pdf', pdf_size: 4, budget_cents: 100, paint_scope: { walls: true } })
        .select('id')
      expect(notArray.error).not.toBeNull()
    } finally {
      // 분석은 admin만 지운다.
      await users.admin.client.from('analyses').delete().eq('id', created.data.id)
    }
  })

  it('admin은 houses를 지우고, 그 집의 공유 링크도 함께 사라진다', async () => {
    const houseId = await staffHouse('admin-delete')
    const live = await staffShare(houseId)

    const deleted = await users.admin.client.from('houses').delete().eq('id', houseId).select('id')
    expect(deleted.error).toBeNull()
    expect(deleted.data).toEqual([{ id: houseId }])

    const gone = await users.admin.client.from('houses').select('id').eq('id', houseId)
    expect(gone.data).toHaveLength(0)
    const shares = await users.admin.client.from('house_shares').select('id').eq('house_id', houseId)
    expect(shares.data).toHaveLength(0)
    const rpc = await anon.rpc('get_shared_house', { p_token: live })
    expect(rpc.data).toBeNull()
  })

  // 비활성 사용자를 만들려면 service role이 있어야 한다. 키가 없으면 이 한 건만 건너뛴다.
  describe.skipIf(!serviceRoleKey)('비활성 사용자(service role 필요)', () => {
    let service: Client
    let inactive: { id: string; client: Client } | null = null

    beforeAll(async () => {
      service = newClient(serviceRoleKey as string)
      const email = `rls-${run}-inactive@example.test`
      const password = randomBytes(18).toString('base64url')
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true })
      if (created.error) throw created.error
      const id = created.data.user.id
      const profile = await service.from('user_profiles').insert({ id, email, role: 'staff', is_active: false })
      if (profile.error) throw profile.error
      const client = newClient(publishableKey as string)
      const signedIn = await client.auth.signInWithPassword({ email, password })
      if (signedIn.error) throw signedIn.error
      inactive = { id, client }
    })

    afterAll(async () => {
      // 프로필은 auth.users를 지우면 함께 지워진다(on delete cascade).
      if (inactive) await service.auth.admin.deleteUser(inactive.id)
    })

    it('houses를 읽지도 만들지도 못하고, 자기 프로필은 읽는다', async () => {
      if (!inactive) throw new Error('비활성 사용자를 만들지 못했다')
      await staffHouse('inactive-read')
      const { data } = await inactive.client.from('houses').select('id')
      expect(data ?? []).toHaveLength(0)

      const insert = await inactive.client.from('houses').insert({ title: 'x', source: {}, model: {} }).select()
      expect(insert.error).not.toBeNull()

      const profile = await inactive.client.from('user_profiles').select('is_active')
      expect(profile.data).toEqual([{ is_active: false }])
    })
  })
})
