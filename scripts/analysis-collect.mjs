// 개발용: 이미 끝난 실제 분석 세션에서 결과만 받아 집(초안)을 만든다. 세션을 다시 돌리지 않는다.
//
//   npm run analysis:collect -- <세션 ID> [--name <파일 이름>]
//
// - 2단계에서 돈 세션으로 결과 수령 경로(lib/analysis/service.ts의 poll·collect)를 돈 안 들이고 확인하려는 것이다.
//   세션 이벤트 목록·파일 목록·내려받기만 부른다(모델 요청 없음). 그래도 실제 Anthropic API를 부른다.
// - .env.local의 DEV_ADMIN_EMAIL·DEV_ADMIN_PASSWORD로 공개 키 로그인을 해서 RLS를 거쳐 넣는다(service role 키는 쓰지 않는다).
//   ANTHROPIC_API_KEY도 .env.local(또는 환경변수)에서 읽는다. 값은 화면에 찍지 않는다.
// - analyses에 그 세션의 행을 만들고(status running, pdf_path는 external/<세션 ID>.pdf), 이벤트를 끝까지 읽은 뒤(poll)
//   대기(end_turn)면 결과를 받아 집을 만든다(collect). 금액 상한으로 멈춘 세션이면 집을 만들지 않는다.
//   같은 세션 ID의 행이 이미 있으면 그 행으로 이어서 한다.
// - 표시 모델은 생성기 서비스 대신 파이썬 생성기를 직접 돌려 만든다(python -m fpgen, register-house와 같다).
// - 앱의 TypeScript 모듈을 그대로 쓴다: 이 파일이 Node 모듈 훅으로 '@/…' 경로와 형식 지우기(module.stripTypeScriptTypes)를 맡는다.
//   (Node 22.13 이상. 훅은 이 파일을 다른 스레드에서 다시 읽어 resolve·load만 쓴다.)
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { register, stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isMainThread } from 'node:worker_threads'

const root = resolvePath(dirname(fileURLToPath(import.meta.url)), '..')
const rootUrl = pathToFileURL(`${root}/`).href

// ── 모듈 훅(앱 TypeScript 읽기) ─────────────────────────────────────────────

/** 확장자 없는 가져오기('./estimate', '@/lib/x')를 실제 파일로 */
function firstExisting(base) {
  const candidates = /\.[cm]?[jt]sx?$/.test(base) ? [base] : [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]
  return candidates.find((c) => existsSync(c)) ?? null
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') {
    return { url: pathToFileURL(join(root, 'node_modules/next/dist/compiled/server-only/empty.js')).href, shortCircuit: true }
  }
  let base = null
  if (specifier.startsWith('@/')) base = join(root, specifier.slice(2))
  else if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.endsWith('.ts')) {
    base = join(dirname(fileURLToPath(context.parentURL)), specifier)
  }
  if (base) {
    const file = firstExisting(base)
    if (file) return { url: pathToFileURL(file).href, shortCircuit: true }
  }
  return nextResolve(specifier, context)
}

export async function load(url, context, nextLoad) {
  if (url.startsWith(rootUrl) && url.endsWith('.ts')) {
    const source = stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'strip' })
    return { format: 'module', source, shortCircuit: true }
  }
  return nextLoad(url, context)
}

// ── 명령 ─────────────────────────────────────────────────────────────────

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')
const USAGE = '사용법: npm run analysis:collect -- <세션 ID> [--name <파일 이름>]'

function stop(message) {
  console.error(`[analysis-collect] ${message}`)
  process.exit(1)
}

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

function parseArgs(argv) {
  let sessionId = null
  let name = null
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--name') {
      name = argv[++i]
      if (!name || name.startsWith('--')) stop(`--name 뒤에 이름이 없습니다. ${USAGE}`)
    } else if (argv[i].startsWith('--')) stop(`모르는 옵션: ${argv[i]}`)
    else if (sessionId) stop(USAGE)
    else sessionId = argv[i]
  }
  if (!sessionId || !/^sesn_[A-Za-z0-9]{6,90}$/.test(sessionId)) stop(`세션 ID(sesn_…)가 필요합니다. ${USAGE}`)
  return { sessionId, name }
}

/** 파이썬 생성기로 표시 모델을 만든다. 결과 형식은 lib/generator/client.ts의 generateModel과 같다. */
async function generateWithPython(source) {
  const dir = mkdtempSync(join(tmpdir(), 'fpa-collect-'))
  try {
    const file = join(dir, 'house.json')
    const out = join(dir, 'model.json')
    writeFileSync(file, JSON.stringify(source), 'utf8')
    const run = spawnSync(python, ['-m', 'fpgen', file, '-o', out], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: join(root, 'generator'), PYTHONIOENCODING: 'utf-8' },
      encoding: 'utf8',
    })
    if (run.error) return { ok: false, error: { code: 'generator', message: `파이썬을 실행하지 못했습니다: ${run.error.message}` } }
    if (run.status !== 0) {
      const message = `${run.stdout || ''}${run.stderr || ''}`.replace(/^오류:\s*/m, '').trim().slice(0, 1000)
      return { ok: false, error: { code: 'house', message: message || '생성기가 집 원본을 거부했습니다.' } }
    }
    return { ok: true, data: JSON.parse(readFileSync(out, 'utf8')) }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const env = { ...readEnvFile(resolvePath(root, '.env.local')), ...process.env }
  const need = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'DEV_ADMIN_EMAIL', 'DEV_ADMIN_PASSWORD', 'ANTHROPIC_API_KEY']
  const missing = need.filter((k) => !env[k])
  if (missing.length) stop(`.env.local에 값이 없습니다: ${missing.join(', ')}`)

  const { checkSupabaseTarget } = await import('./supabase-target.mjs')
  const target = checkSupabaseTarget(env.NEXT_PUBLIC_SUPABASE_URL, { allowRemote: true, keys: [env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY] })
  if (!target.ok) stop(target.reason)

  // 훅을 건 뒤에 앱 모듈을 읽는다
  const { createClient } = await import('@supabase/supabase-js')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { createAnthropicApi } = await import(pathToFileURL(join(root, 'lib/analysis/client.ts')).href)
  const { loadAgentKit } = await import(pathToFileURL(join(root, 'lib/analysis/config.ts')).href)
  const service = await import(pathToFileURL(join(root, 'lib/analysis/service.ts')).href)

  const supabase = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const signIn = await supabase.auth.signInWithPassword({ email: env.DEV_ADMIN_EMAIL, password: env.DEV_ADMIN_PASSWORD })
  if (signIn.error) stop(`관리자 계정(DEV_ADMIN_EMAIL)으로 로그인하지 못했습니다: ${signIn.error.message}`)

  const ctx = {
    supabase,
    api: createAnthropicApi(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })),
    kit: loadAgentKit(root),
    root,
    generate: generateWithPython,
  }

  try {
    const existing = await supabase.from('analyses').select('*').eq('session_id', args.sessionId).order('created_at', { ascending: false }).limit(1)
    if (existing.error) stop(`분석 목록을 읽지 못했습니다: ${existing.error.message}`)
    let row = existing.data[0]
    if (!row) {
      const pdfName = (args.name ?? `${args.sessionId}.pdf`).replace(/[\u0000-\u001f/\\]/g, '').slice(0, 200)
      const inserted = await supabase
        .from('analyses')
        .insert({
          status: 'running',
          session_id: args.sessionId,
          pdf_path: `external/${args.sessionId}.pdf`,
          pdf_name: /\.pdf$/i.test(pdfName) ? pdfName : `${pdfName}.pdf`,
          pdf_size: 1,
          budget_cents: 2000,
          started_at: new Date().toISOString(),
        })
        .select('*')
        .single()
      if (inserted.error) stop(`분석 행을 만들지 못했습니다: ${inserted.error.message}`)
      row = inserted.data
      console.log(`[analysis-collect] 분석 행을 만들었습니다: ${row.id}`)
    } else {
      console.log(`[analysis-collect] 이 세션의 분석 행이 있습니다: ${row.id} (${row.status})`)
    }

    for (let i = 0; i < 50 && row.status === 'running'; i++) {
      const res = await service.poll(ctx, row)
      row = res.row
      console.log(`[analysis-collect] 이벤트 읽음: 도구 호출 ${row.tool_calls}회, 채점 ${row.evaluations.length}회, 금액 $${(row.list_cost_cents / 100).toFixed(2)}`)
      if (res.ready) {
        console.log('[analysis-collect] 세션이 끝났습니다(end_turn). 결과를 받습니다.')
        row = await service.collect(ctx, row)
        break
      }
    }
    console.log(`[analysis-collect] 상태: ${row.status}${row.stop_reason ? ` (${row.stop_reason})` : ''}`)
    if (row.error) console.log(`[analysis-collect] 오류: ${row.error}`)
    if (row.house_id) console.log(`[analysis-collect] 집: ${row.house_id}  (/houses/${row.house_id})`)
    if (row.status === 'running') console.log('[analysis-collect] 세션이 아직 끝나지 않았습니다. 나중에 다시 실행하세요.')
  } finally {
    await supabase.auth.signOut()
  }
}

const isCli = isMainThread && process.argv[1] && resolvePath(process.argv[1]) === fileURLToPath(import.meta.url)
if (isCli) {
  register(import.meta.url)
  await main()
}
