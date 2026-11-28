import { describe, expect, it } from 'vitest'
import { checkSupabaseTarget } from '../scripts/supabase-target.mjs'

// 가짜 JWT(서명 없음). payload만 본다.
function fakeJwt(payload: Record<string, string>) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${part({ alg: 'HS256' })}.${part(payload)}.signature`
}

describe('checkSupabaseTarget(시험 데이터 안전 확인)', () => {
  it.each(['http://127.0.0.1:56421', 'http://localhost:56421', 'http://[::1]:56421'])('%s는 로컬로 통과', (url) => {
    expect(checkSupabaseTarget(url)).toEqual({ ok: true, local: true })
  })

  it('원격 주소는 --allow-remote 없이 거부한다', () => {
    const result = checkSupabaseTarget('https://abcdefghijklmnopqrst.supabase.co')
    expect(result.ok).toBe(false)
  })

  it('원격 주소는 --allow-remote가 있으면 통과한다', () => {
    expect(checkSupabaseTarget('https://abcdefghijklmnopqrst.supabase.co', { allowRemote: true })).toEqual({
      ok: true,
      local: false,
    })
  })

  it('다른 앱의 운영 DB는 --allow-remote가 있어도 거부한다', () => {
    const result = checkSupabaseTarget('https://ojcrfgguhbxhtlgdflzp.supabase.co', { allowRemote: true })
    expect(result.ok).toBe(false)
  })

  it('주소가 달라도 키의 ref가 운영 DB면 거부한다', () => {
    const key = fakeJwt({ ref: 'ojcrfgguhbxhtlgdflzp', role: 'service_role' })
    const result = checkSupabaseTarget('https://custom.example.com', { allowRemote: true, keys: [key] })
    expect(result.ok).toBe(false)
  })

  it('비었거나 형식이 틀린 주소는 거부한다', () => {
    expect(checkSupabaseTarget(undefined).ok).toBe(false)
    expect(checkSupabaseTarget('not a url').ok).toBe(false)
  })
})
