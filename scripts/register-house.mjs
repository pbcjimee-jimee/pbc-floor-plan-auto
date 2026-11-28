// 집 원본 파일로 표시 모델을 만들어 개발용 Supabase에 집을 등록한다.
//
//   npm run register-house -- <house.json> [--confirmed] [--replace] [--estimate <estimate.json>]
//
// - 표시 모델은 파이썬 생성기를 직접 돌려 만든다(python -m fpgen, PYTHONPATH=generator).
// - .env.local의 DEV_ADMIN_EMAIL·DEV_ADMIN_PASSWORD로 공개 키 로그인을 해서 RLS를 거쳐 넣는다(service role 키는 쓰지 않는다).
// - 같은 source.meta.id의 집이 이미 있으면 새로 넣지 않고 알려 준다. --replace면 그 집의 source·model·제목·지역·상태를 고친다
//   (견적 설정은 그대로 둔다).
// - --confirmed면 상태를 "확인 완료"로, 아니면 "초안"으로 적는다.
// - --estimate <파일>: 견적 설정 파일(lib/houses/estimate.ts의 Estimate 모양, 예: houses/bellara/estimate.json).
//   새로 넣을 때는 그 파일을 견적 설정으로 쓰고, --replace와 함께 쓰면 기존 견적 설정(단가·제외 등)은 두고 items(옵션 항목)만 바꾼다.
// - 비밀번호·키 값은 화면에 찍지 않는다. 다른 앱의 운영 DB(scripts/supabase-target.mjs의 보호 목록)면 멈춘다.
import { createClient } from '@supabase/supabase-js'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkSupabaseTarget } from './supabase-target.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

/** .env.local에서 KEY=VALUE 줄만 읽는다(따옴표는 벗긴다). */
function readEnvFile(file) {
  if (!existsSync(file)) return {}
  const env = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return env
}

function stop(message) {
  console.error(`[register-house] ${message}`)
  process.exit(1)
}

const USAGE = '사용법: npm run register-house -- <house.json> [--confirmed] [--replace] [--estimate <estimate.json>]'

function parseArgs(argv) {
  const flags = new Set()
  const files = []
  let estimate = null
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--estimate') {
      const value = argv[++i]
      if (!value || value.startsWith('--')) stop(`--estimate 뒤에 파일이 없습니다. ${USAGE}`)
      estimate = resolve(process.cwd(), value)
    } else if (a.startsWith('--')) {
      if (!['--confirmed', '--replace'].includes(a)) stop(`모르는 옵션: ${a}`)
      flags.add(a)
    } else files.push(a)
  }
  if (files.length !== 1) stop(USAGE)
  return { file: resolve(process.cwd(), files[0]), confirmed: flags.has('--confirmed'), replace: flags.has('--replace'), estimate }
}

const CATS = ['walls', 'ceil', 'doors', 'clad', 'eaves']

/**
 * 견적 설정 파일을 읽는다. 앱의 Zod 스키마(lib/houses/estimate.ts)와 같은 규칙으로 items를 확인한다
 * (저장된 값은 앱이 다시 검사하지만, 잘못된 파일을 DB에 넣지 않게 여기서도 막는다).
 */
function readEstimate(file) {
  if (!existsSync(file)) stop(`견적 설정 파일이 없습니다: ${file}`)
  let data
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    stop('견적 설정 파일이 JSON이 아닙니다.')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) stop('견적 설정 파일은 객체여야 합니다.')
  const items = data.items ?? []
  if (!Array.isArray(items) || items.length > 500) stop('items는 500개 이하의 목록이어야 합니다.')
  const ids = new Set()
  items.forEach((item, i) => {
    const where = `items[${i}]`
    const ok =
      item &&
      typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 100 &&
      item.name && typeof item.name.ko === 'string' && typeof item.name.en === 'string' && (item.name.ko.trim() || item.name.en.trim()) &&
      CATS.includes(item.cat) &&
      Number.isInteger(item.level) && item.level >= 0 && item.level <= 50 &&
      typeof item.area === 'number' && Number.isFinite(item.area) && item.area >= 0 && item.area <= 100000 &&
      typeof item.on === 'boolean' &&
      (item.ref === undefined || (typeof item.ref === 'string' && item.ref.length <= 200))
    if (!ok) stop(`${where}의 모양이 틀립니다(id, name{ko,en}, cat, level, area, on, ref?).`)
    if (ids.has(item.id)) stop(`${where}: id가 겹칩니다(${item.id}).`)
    ids.add(item.id)
  })
  return { ...data, items }
}

/** python -m fpgen으로 표시 모델을 만든다. 생성기가 거부하면 그 이유를 보여 주고 멈춘다. */
function generate(file) {
  const dir = mkdtempSync(join(tmpdir(), 'fpa-register-'))
  const out = join(dir, 'model.json')
  let problem = null
  let model = null
  try {
    const run = spawnSync(python, ['-m', 'fpgen', file, '-o', out], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: join(root, 'generator'), PYTHONIOENCODING: 'utf-8' },
      encoding: 'utf8',
    })
    if (run.error) problem = `파이썬을 실행하지 못했습니다(${python}): ${run.error.message}`
    else if (run.status !== 0) problem = `생성기가 집 원본을 거부했습니다.\n${(run.stdout || '') + (run.stderr || '')}`.trim()
    else model = JSON.parse(readFileSync(out, 'utf8'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  if (problem) stop(problem)
  return model
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!existsSync(args.file)) stop(`파일이 없습니다: ${args.file}`)

  let source
  try {
    source = JSON.parse(readFileSync(args.file, 'utf8'))
  } catch {
    stop('집 원본이 JSON이 아닙니다.')
  }
  const meta = source?.meta
  if (typeof meta?.id !== 'string' || !meta.id.trim() || typeof meta?.title !== 'string' || !meta.title.trim()) {
    stop('집 원본에 meta.id와 meta.title이 있어야 합니다.')
  }

  const env = { ...readEnvFile(resolve(root, '.env.local')), ...process.env }
  const url = env.NEXT_PUBLIC_SUPABASE_URL
  const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  const email = env.DEV_ADMIN_EMAIL
  const password = env.DEV_ADMIN_PASSWORD
  const missing = Object.entries({
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
    DEV_ADMIN_EMAIL: email,
    DEV_ADMIN_PASSWORD: password,
  })
    .filter(([, value]) => !value)
    .map(([name]) => name)
  if (missing.length) stop(`.env.local에 값이 없습니다: ${missing.join(', ')}`)

  // 원격 개발용 프로젝트는 허용하되, 보호 목록(다른 앱 운영 DB)은 막는다.
  const target = checkSupabaseTarget(url, { allowRemote: true, keys: [key] })
  if (!target.ok) stop(target.reason)

  const estimateFile = args.estimate ? readEstimate(args.estimate) : null
  if (estimateFile) console.log(`[register-house] 견적 설정 파일: 옵션 항목 ${estimateFile.items.length}개`)

  console.log(`[register-house] 표시 모델을 만드는 중: ${args.file}`)
  const model = generate(args.file)
  const total = model.rows.reduce((sum, row) => sum + row.n, 0)
  console.log(`[register-house] 장부 ${model.rows.length}줄, 순면적 합 ${total.toFixed(1)} m²(모든 분류)`)

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const signIn = await supabase.auth.signInWithPassword({ email, password })
  if (signIn.error) stop(`관리자 계정(DEV_ADMIN_EMAIL)으로 로그인하지 못했습니다: ${signIn.error.message}`)

  try {
    const existing = await supabase.from('houses').select('id, title, status, estimate').eq('source->meta->>id', meta.id)
    if (existing.error) stop(`집 목록을 읽지 못했습니다: ${existing.error.message}`)

    const row = {
      title: meta.title.trim(),
      locality: typeof meta.locality === 'string' && meta.locality.trim() ? meta.locality.trim() : null,
      status: args.confirmed ? 'confirmed' : 'draft',
      source,
      model,
    }

    if (existing.data.length > 0) {
      const ids = existing.data.map((h) => h.id).join(', ')
      if (!args.replace) {
        console.log(`[register-house] 같은 집(meta.id=${meta.id})이 이미 있습니다: ${ids}`)
        console.log('[register-house] 새로 넣지 않았습니다. 그 집을 고치려면 --replace를 붙이세요.')
        return
      }
      if (existing.data.length > 1) stop(`같은 meta.id의 집이 ${existing.data.length}채입니다(${ids}). 하나만 남기고 다시 하세요.`)
      // --estimate: 기존 견적 설정은 두고 옵션 항목만 바꾼다.
      const current = existing.data[0].estimate
      const patch = estimateFile
        ? { ...row, estimate: { ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}), items: estimateFile.items } }
        : row
      const updated = await supabase.from('houses').update(patch).eq('id', existing.data[0].id).select('id')
      if (updated.error) stop(`집을 고치지 못했습니다: ${updated.error.message}`)
      if (!updated.data.length) stop('집을 고치지 못했습니다(0행, 권한을 확인하세요).')
      console.log(`[register-house] 고쳤습니다: ${updated.data[0].id} (${row.status})${estimateFile ? `, 옵션 항목 ${estimateFile.items.length}개` : ''}`)
      return
    }

    const inserted = await supabase
      .from('houses')
      .insert(estimateFile ? { ...row, estimate: estimateFile } : row)
      .select('id')
      .single()
    if (inserted.error) stop(`집을 넣지 못했습니다: ${inserted.error.message}`)
    console.log(`[register-house] 등록했습니다: ${inserted.data.id} (${row.status})`)
    console.log(`[register-house] 화면: /houses/${inserted.data.id}`)
  } finally {
    await supabase.auth.signOut({ scope: 'local' })
  }
}

main().catch((error) => stop(error instanceof Error ? error.message : String(error)))
