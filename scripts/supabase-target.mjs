// 시험 계정·시험 데이터를 만드는 스크립트(dev-seed.mjs)와 RLS 통합 시험이 함께 쓰는 안전 확인.
// 다른 앱의 운영 DB에 시험 사용자를 만들거나 지우는 일을 막는다.

/** 절대 건드리면 안 되는 Supabase 프로젝트 ref(PBC-Quote-cal 운영 DB). */
export const PROTECTED_PROJECT_REFS = ['ojcrfgguhbxhtlgdflzp']

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * JWT 형식 키(옛 service role·anon 키)면 payload의 ref를 읽는다. 아니면 null.
 * @param {string} key
 * @returns {string | null}
 */
function jwtRef(key) {
  const parts = key.split('.')
  if (parts.length !== 3) return null
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    return typeof payload.ref === 'string' ? payload.ref : null
  } catch {
    return null
  }
}

/**
 * Supabase 주소(와 키)가 시험 데이터를 만들어도 되는 곳인지 본다.
 * - 보호한 프로젝트 ref가 주소나 JWT 키에 있으면 언제나 거부한다.
 * - 127.0.0.1·localhost·[::1]이 아니면 allowRemote가 있어야 한다.
 * @param {string | undefined} url
 * @param {{ allowRemote?: boolean, keys?: (string | undefined)[] }} [options]
 * @returns {{ ok: true, local: boolean } | { ok: false, reason: string }}
 */
export function checkSupabaseTarget(url, options = {}) {
  const { allowRemote = false, keys = [] } = options
  if (!url) return { ok: false, reason: 'Supabase 주소가 비어 있습니다.' }

  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return { ok: false, reason: 'Supabase 주소 형식이 맞지 않습니다.' }
  }

  const lowered = url.toLowerCase()
  for (const ref of PROTECTED_PROJECT_REFS) {
    if (lowered.includes(ref) || keys.some((key) => key && jwtRef(key) === ref)) {
      return { ok: false, reason: `보호한 프로젝트(${ref})입니다. 이 DB에는 시험 데이터를 만들지 않습니다.` }
    }
  }

  const local = LOCAL_HOSTS.has(parsed.hostname.toLowerCase())
  if (!local && !allowRemote) {
    return {
      ok: false,
      reason: `로컬 주소가 아닙니다(${parsed.hostname}). 개발용 원격 프로젝트가 맞다면 --allow-remote를 붙이세요.`,
    }
  }
  return { ok: true, local }
}
