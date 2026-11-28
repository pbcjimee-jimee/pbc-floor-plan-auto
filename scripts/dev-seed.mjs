// 개발용 Supabase에 admin·staff 시험 계정과 프로필을 만든다(이미 있으면 맞춰 고친다).
//
//   npm run seed:dev                    # 로컬(127.0.0.1·localhost)만
//   npm run seed:dev -- --allow-remote  # 개발용 원격 프로젝트일 때
//
// - .env.local의 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY를 쓴다.
// - 이메일은 DEV_ADMIN_EMAIL·DEV_STAFF_EMAIL(없으면 *.test 주소를 만들어 적는다).
// - 비밀번호는 DEV_ADMIN_PASSWORD·DEV_STAFF_PASSWORD. 비어 있으면 무작위로 만들어 .env.local에 적고,
//   이미 있으면 그 값으로 계정 비밀번호를 맞춘다. 비밀번호·키 값은 화면에 찍지 않는다.
// - 다른 앱의 운영 DB(scripts/supabase-target.mjs의 보호 목록)면 무조건 멈춘다.
import { createClient } from '@supabase/supabase-js'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkSupabaseTarget } from './supabase-target.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const envPath = resolve(root, '.env.local')

const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/

/** .env.local에서 KEY=VALUE 줄만 읽는다(따옴표는 벗긴다). */
function readEnvFile(file) {
  if (!existsSync(file)) return {}
  const env = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(ENV_LINE)
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return env
}

/** 비어 있는 KEY= 줄은 채우고, 없는 키는 끝에 붙인다. 이미 값이 있는 줄은 건드리지 않는다. */
function writeEnvValues(file, values) {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text ? text.split(/\r?\n/) : []
  const pending = new Map(Object.entries(values))

  for (let i = 0; i < lines.length; i += 1) {
    const m = lines[i].match(ENV_LINE)
    if (m && pending.has(m[1]) && m[2] === '') {
      lines[i] = `${m[1]}=${pending.get(m[1])}`
      pending.delete(m[1])
    }
  }
  if (pending.size) {
    if (lines.length && lines[lines.length - 1] !== '') lines.push('')
    lines.push('# scripts/dev-seed.mjs가 적은 로컬 시험 계정')
    for (const [key, value] of pending) lines.push(`${key}=${value}`)
    lines.push('')
  }
  writeFileSync(file, lines.join(eol), 'utf8')
}

function newPassword() {
  return randomBytes(18).toString('base64url')
}

async function findUserByEmail(supabase, email) {
  const perPage = 200
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) throw new Error(`사용자 목록을 읽지 못했습니다: ${error.message}`)
    const found = data.users.find((user) => user.email?.toLowerCase() === email)
    if (found) return found
    if (data.users.length < perPage) return null
  }
}

async function ensureAccount(supabase, { email, password, role, displayName }) {
  let userId
  const created = await supabase.auth.admin.createUser({ email, password, email_confirm: true })
  if (created.error) {
    const existing = await findUserByEmail(supabase, email)
    if (!existing) throw new Error(`${role} 계정을 만들지 못했습니다: ${created.error.message}`)
    // .env.local의 비밀번호로 로그인할 수 있게 맞춘다.
    const updated = await supabase.auth.admin.updateUserById(existing.id, { password, email_confirm: true })
    if (updated.error) throw new Error(`${role} 계정을 고치지 못했습니다: ${updated.error.message}`)
    userId = existing.id
  } else {
    userId = created.data.user.id
  }

  const profile = await supabase
    .from('user_profiles')
    .upsert({ id: userId, email, display_name: displayName, role, is_active: true }, { onConflict: 'id' })
  if (profile.error) throw new Error(`${role} 프로필을 만들지 못했습니다: ${profile.error.message}`)
  return userId
}

async function main() {
  const allowRemote = process.argv.includes('--allow-remote')
  const fileEnv = readEnvFile(envPath)
  const env = (key) => process.env[key] || fileEnv[key] || ''

  const url = env('NEXT_PUBLIC_SUPABASE_URL')
  const serviceRoleKey = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !serviceRoleKey) {
    throw new Error('.env.local에 NEXT_PUBLIC_SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY를 먼저 채우세요.')
  }

  const target = checkSupabaseTarget(url, { allowRemote, keys: [serviceRoleKey] })
  if (!target.ok) throw new Error(target.reason)

  const accounts = [
    {
      role: 'admin',
      displayName: 'Dev Admin',
      email: (env('DEV_ADMIN_EMAIL') || 'admin@floor-plan-auto.test').toLowerCase(),
      password: env('DEV_ADMIN_PASSWORD'),
      emailKey: 'DEV_ADMIN_EMAIL',
      passwordKey: 'DEV_ADMIN_PASSWORD',
    },
    {
      role: 'staff',
      displayName: 'Dev Staff',
      email: (env('DEV_STAFF_EMAIL') || 'staff@floor-plan-auto.test').toLowerCase(),
      password: env('DEV_STAFF_PASSWORD'),
      emailKey: 'DEV_STAFF_EMAIL',
      passwordKey: 'DEV_STAFF_PASSWORD',
    },
  ]

  // 계정을 만들기 전에 .env.local에 먼저 적는다(중간에 실패해도 다시 돌리면 같은 값을 쓴다).
  const toWrite = {}
  for (const account of accounts) {
    if (!env(account.emailKey)) toWrite[account.emailKey] = account.email
    if (!account.password) {
      account.password = newPassword()
      toWrite[account.passwordKey] = account.password
    }
  }
  if (Object.keys(toWrite).length) {
    writeEnvValues(envPath, toWrite)
    console.log(`[seed] .env.local에 ${Object.keys(toWrite).join(', ')}를 적었습니다.`)
  }

  const supabase = createClient(url, serviceRoleKey, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  })

  for (const account of accounts) {
    await ensureAccount(supabase, account)
    console.log(`[seed] ${account.role} 계정 준비됨: ${account.email} (비밀번호는 .env.local의 ${account.passwordKey})`)
  }

  // 회사 설정 한 줄(마이그레이션이 넣지만, 지워졌을 때를 위해).
  const settings = await supabase.from('company_settings').upsert({ id: true }, { onConflict: 'id', ignoreDuplicates: true })
  if (settings.error) throw new Error(`회사 설정 줄을 확인하지 못했습니다: ${settings.error.message}`)

  console.log(`[seed] 끝났습니다(${target.local ? '로컬' : '원격'} Supabase).`)
}

main().catch((error) => {
  console.error(`[seed] ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
