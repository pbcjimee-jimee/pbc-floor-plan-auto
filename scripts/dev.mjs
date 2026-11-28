// 로컬 개발: 파이썬 생성기 서비스(8787)와 Next 개발 서버(3210)를 함께 띄운다.
// 하나가 끝나거나 Ctrl+C를 누르면 둘 다 끈다.
// .env.local의 GENERATOR_SECRET을 생성기에 넘긴다(값은 출력하지 않는다).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const generatorScript = resolve(root, 'api', 'generate.py')
const nextBin = resolve(root, 'node_modules', 'next', 'dist', 'bin', 'next')
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

// .env.local에서 KEY=VALUE 줄만 읽는다(따옴표는 벗긴다).
function readEnvFile(file) {
  if (!existsSync(file)) return {}
  const env = {}
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/)
    if (!m) continue
    env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2')
  }
  return env
}

const secret = process.env.GENERATOR_SECRET || readEnvFile(resolve(root, '.env.local')).GENERATOR_SECRET || ''

const children = []
let stopping = false

function killTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    // Next는 자식 프로세스를 더 띄우므로 트리째 끈다.
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
}

function stopAll(code) {
  if (stopping) return
  stopping = true
  for (const c of children) killTree(c)
  process.exitCode = code
}

function start(name, command, args, env) {
  const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' })
  child.on('error', (err) => {
    console.error(`[dev] ${name}을(를) 시작하지 못했습니다: ${err.message}`)
    stopAll(1)
  })
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`[dev] ${name}이(가) 끝났습니다(${signal ?? code}). 나머지도 끕니다.`)
      stopAll(code ?? 1)
    }
  })
  children.push(child)
}

if (!existsSync(generatorScript)) {
  console.warn('[dev] api/generate.py가 아직 없습니다. 생성기 없이 Next만 띄웁니다.')
} else if (!secret) {
  console.warn('[dev] GENERATOR_SECRET이 비어 있습니다(.env.local). 생성기 없이 Next만 띄웁니다.')
} else {
  start('생성기(8787)', python, [generatorScript, '--port', '8787'], {
    ...process.env,
    GENERATOR_SECRET: secret,
    PYTHONIOENCODING: 'utf-8',
  })
}

start('Next(3210)', process.execPath, [nextBin, 'dev', '-p', '3210'], process.env)

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => stopAll(0))
