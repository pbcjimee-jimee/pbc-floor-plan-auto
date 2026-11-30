import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

// scripts/analysis-collect.mjs는 실제 API를 부르므로 실행하지 않는다.
// 대신 그 파일의 모듈 훅으로 앱 TypeScript 모듈(서비스·클라이언트·설정)을 읽을 수 있는지만 본다(API를 부르지 않는다).

const ROOT = process.cwd()
const url = (rel: string) => pathToFileURL(join(ROOT, rel)).href

describe('analysis-collect 스크립트의 모듈 훅', () => {
  it('앱 모듈을 형식만 지워 읽는다', () => {
    const code = [
      "import { register } from 'node:module'",
      `register(${JSON.stringify(url('scripts/analysis-collect.mjs'))})`,
      `const s = await import(${JSON.stringify(url('lib/analysis/service.ts'))})`,
      `const c = await import(${JSON.stringify(url('lib/analysis/client.ts'))})`,
      `const k = await import(${JSON.stringify(url('lib/analysis/config.ts'))})`,
      'const kit = k.loadAgentKit()',
      'console.log(JSON.stringify({ poll: typeof s.poll, collect: typeof s.collect, api: typeof c.createAnthropicApi, model: kit.agent.model }))',
    ].join('\n')
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: ROOT, encoding: 'utf8' })
    expect(run.stderr.replace(/.*ExperimentalWarning.*\n?|.*--trace-warnings.*\n?/g, '').trim()).toBe('')
    expect(JSON.parse(run.stdout.trim())).toEqual({ poll: 'function', collect: 'function', api: 'function', model: 'claude-opus-5-5' })
  })
})
