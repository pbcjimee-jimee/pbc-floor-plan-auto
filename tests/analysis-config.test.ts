import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentHash, agentParams, environmentParams, hashOf, loadAgentKit } from '@/lib/analysis/config'
import { loadKit, redact, reusableKit } from '@/lib/analysis/kit'

// 앱(lib/analysis/config.ts·kit.ts)과 파이썬 실행기(runner/config.py·run_analysis.py)가 같은 설정을 쓰는지 본다.

const ROOT = process.cwd()
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3')

const PY = `
import json, sys
sys.path.insert(0, 'runner')
import config, run_analysis as ra
text = open('docs/house-format.md', encoding='utf-8').read()
red, n = ra.redact(text, config.REDACT_WORDS)
print(json.dumps({
  'agent': ra.agent_params(), 'environment': ra.environment_params(),
  'budget': config.DEFAULT_BUDGET_USD, 'iterations': config.DEFAULT_MAX_ITERATIONS, 'minutes': config.DEFAULT_MAX_MINUTES,
  'title': config.SESSION_TITLE, 'outcome': config.OUTCOME_DESCRIPTION, 'pdf': config.PDF_MOUNT,
  'kit': config.KIT_FILES, 'rubric': config.RUBRIC_FILE, 'redacted': red, 'count': n,
}, ensure_ascii=False))
`

function runPython(): Record<string, unknown> | null {
  const r = spawnSync(python, ['-c', PY], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' },
  })
  if (r.error || r.status !== 0) return null
  return JSON.parse(r.stdout) as Record<string, unknown>
}

const py = runPython()

describe('agent-kit/agent.json', () => {
  it('읽고 확인한다', () => {
    const kit = loadAgentKit()
    expect(kit.agent.model).toBe('claude-opus-5-5')
    expect(kit.agent.effort).toBe('high')
    expect(kit.session).toMatchObject({ budgetUsd: 20, maxIterations: 3, maxMinutes: 120 })
    expect(kit.uploads.pdfMount).toBe('/drawings/plans.pdf')
  })

  it.skipIf(!py)('파이썬 runner/config.py가 낸 값과 모델·도구·환경·세션 기본값이 같다', () => {
    const kit = loadAgentKit()
    expect(agentParams(kit)).toEqual(py!.agent)
    expect(environmentParams(kit)).toEqual(py!.environment)
    expect(py).toMatchObject({
      budget: kit.session.budgetUsd,
      iterations: kit.session.maxIterations,
      minutes: kit.session.maxMinutes,
      title: kit.session.title,
      outcome: kit.session.outcomeDescription,
      pdf: kit.uploads.pdfMount,
      rubric: kit.uploads.rubricFile,
      kit: kit.uploads.kitFiles.map((f) => [f.src, f.mount]),
    })
  })

  it.skipIf(!py)('house-format.md에서 정답 집 예시를 지우는 규칙이 실행기와 같다', () => {
    const kit = loadAgentKit()
    const out = redact(readFileSync(join(ROOT, 'docs', 'house-format.md'), 'utf8'), kit.redactWords)
    expect(out.text).toBe(py!.redacted)
    expect(out.count).toBe(py!.count)
    expect(out.text.toLowerCase()).not.toContain('bellara')
  })

  it('해시는 키 순서와 상관없고 설정이 바뀌면 달라진다', () => {
    expect(hashOf({ a: 1, b: [1, { c: 2, d: 3 }] })).toBe(hashOf({ b: [1, { d: 3, c: 2 }], a: 1 }))
    const kit = loadAgentKit()
    expect(agentHash({ ...kit, agent: { ...kit.agent, effort: 'xhigh' } })).not.toBe(agentHash(kit))
  })
})

describe('키트 파일', () => {
  it('안내서·형식 문서(지운 사본)·도구·생성기를 모으고 루브릭을 읽는다', () => {
    const kit = loadAgentKit()
    const files = loadKit(kit)
    const mounts = files.files.map((f) => f.mount)
    expect(mounts.slice(0, 2)).toEqual(['/GUIDE.md', '/house-format.md'])
    for (const t of kit.uploads.requiredTools) expect(mounts).toContain(`/tools/${t}`)
    expect(mounts.some((m) => m.startsWith('/generator/fpgen/'))).toBe(true)
    const format = files.files.find((f) => f.mount === '/house-format.md')!
    expect(new TextDecoder().decode(format.data).toLowerCase()).not.toContain('bellara')
    expect(files.rubric.length).toBeGreaterThan(100)
    expect(files.hash).toMatch(/^[0-9a-f]{16}$/)
  })

  it('저장된 키트는 해시가 같고 모든 마운트에 ID가 있을 때만 다시 쓴다', () => {
    const files = loadKit(loadAgentKit())
    const stored = { hash: files.hash, files: files.files.map((f, i) => ({ mount: f.mount, file_id: `file_${i}` })) }
    expect(reusableKit(stored, files)).toEqual(stored)
    expect(reusableKit({ ...stored, hash: 'other' }, files)).toBeNull()
    expect(reusableKit({ ...stored, files: stored.files.slice(1) }, files)).toBeNull()
    expect(reusableKit({}, files)).toBeNull()
  })
})
