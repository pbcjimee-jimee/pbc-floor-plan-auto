// 기존 파이썬 시험(unittest)을 모두 돌리고 묶음별 시험 수와 결과를 요약한다.
// Windows 콘솔(cp949)에서도 깨지지 않게 PYTHONIOENCODING=utf-8로 돌린다.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

const suites = [
  { name: 'generator', cwd: 'generator', args: ['-s', 'tests', '-t', '.'] },
  { name: 'agent-kit', cwd: '.', args: ['-s', 'agent-kit/tests'] },
  { name: 'eval', cwd: '.', args: ['-s', 'eval/tests'] },
  { name: 'runner', cwd: '.', args: ['-s', 'runner/tests'] },
  { name: 'api', cwd: '.', args: ['-s', 'api/tests'], optional: true },
]

const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }
const results = []

for (const s of suites) {
  const testDir = resolve(root, s.cwd, s.args[1])
  if (!existsSync(testDir)) {
    if (s.optional) {
      results.push({ name: s.name, ran: 0, status: '없음(건너뜀)', ok: true })
      continue
    }
    results.push({ name: s.name, ran: 0, status: '폴더 없음', ok: false })
    continue
  }
  console.log(`\n=== ${s.name} ===`)
  const r = spawnSync(python, ['-m', 'unittest', 'discover', ...s.args], {
    cwd: resolve(root, s.cwd),
    env,
    encoding: 'utf8',
  })
  if (r.error) {
    console.error(`파이썬을 실행하지 못했습니다(${python}): ${r.error.message}`)
    process.exit(1)
  }
  const out = `${r.stdout}${r.stderr}`
  process.stdout.write(out)
  const ran = Number(out.match(/Ran (\d+) tests?/)?.[1] ?? 0)
  const skipped = Number(out.match(/skipped=(\d+)/)?.[1] ?? 0)
  const ok = r.status === 0
  const status = ok ? `통과${skipped ? `(건너뜀 ${skipped})` : ''}` : `실패(종료 코드 ${r.status})`
  results.push({ name: s.name, ran, status, ok })
}

console.log('\n=== 파이썬 시험 요약 ===')
for (const r of results) console.log(`${r.name.padEnd(10)} ${String(r.ran).padStart(3)}개  ${r.status}`)
const total = results.reduce((n, r) => n + r.ran, 0)
const allOk = results.every((r) => r.ok)
console.log(`합계       ${String(total).padStart(3)}개  ${allOk ? '모두 통과' : '실패 있음'}`)
process.exit(allOk ? 0 : 1)
