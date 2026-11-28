import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

describe('뼈대', () => {
  it('tokens.css의 색은 모두 viewer/style.css에 있는 값이다', () => {
    const tokens = read('app/styles/tokens.css')
    const viewer = read('viewer/style.css').toLowerCase()
    const colors = [...tokens.matchAll(/--[\w-]+:\s*(#[0-9a-f]{3,8})\b/gi)].map((m) => m[1].toLowerCase())

    expect(colors.length).toBeGreaterThan(10)
    for (const c of colors) expect(viewer, c).toContain(c)
  })

  it('약속한 npm 스크립트가 있다', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    for (const name of ['dev', 'build', 'typecheck', 'lint', 'test:run', 'build:viewer', 'test:py', 'verify']) {
      expect(scripts[name], name).toBeTruthy()
    }
    expect(scripts.predev).toBe('npm run build:viewer')
    expect(scripts.prebuild).toBe('npm run build:viewer')
  })
})
