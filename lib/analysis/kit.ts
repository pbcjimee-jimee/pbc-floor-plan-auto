import 'server-only'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { hashOf, projectRoot, type AgentKit } from './config'

// 세션에 올릴 키트 파일(안내서, 형식 문서, 도면 도구, 생성기)과 루브릭.
// 실행기 runner/run_analysis.py의 collect_uploads·redact와 같은 규칙이다.
// 루브릭은 올리지 않고 user.define_outcome에 글로 넣는다.

export type KitFile = { name: string; mount: string; data: Uint8Array; mimeType: string }
export type Kit = { files: KitFile[]; rubric: string; hash: string }

/** analysis_config.kit에 적는 값: 올린 키트 파일의 Anthropic 파일 ID */
export const storedKitSchema = z.object({
  hash: z.string().min(1),
  files: z.array(z.object({ mount: z.string().min(1), file_id: z.string().min(1) })),
})
export type StoredKit = z.infer<typeof storedKitSchema>

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function splitLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/)
  if (lines.length && lines[lines.length - 1] === '') lines.pop() // 파이썬 splitlines처럼 끝의 빈 줄은 없다
  return lines
}

/**
 * 정답 집의 실제 값이 든 예시를 지운다: 괄호, 표의 예시 열, 그 낱말이 제목인 절, 그 낱말이 든 문장.
 * runner/run_analysis.py의 redact를 그대로 옮겼다(시험에서 두 결과를 견준다). 돌려주는 값: 지운 글과 지운 곳 수.
 */
export function redact(text: string, words: string[]): { text: string; count: number } {
  if (!words.length) return { text, count: 0 }
  const source = words.map(escapeRegExp).join('|')
  const pat = new RegExp(source, 'i')
  const paren = new RegExp(`\\s*\\([^()]*(?:${source})[^()]*\\)`, 'gi')
  const out: string[] = []
  let n = 0
  let skipLevel: number | null = null
  let dropCol: number | null = null
  let inTable = false
  for (let line of splitLines(text)) {
    const head = /^(#+)\s/.exec(line)
    if (head) {
      const level = head[1].length
      if (skipLevel !== null && level <= skipLevel) skipLevel = null
      if (skipLevel === null && pat.test(line)) {
        skipLevel = level
        n += 1
        continue
      }
    }
    if (skipLevel !== null) continue
    if (line.startsWith('|')) {
      const cells = line.trim().replace(/^\|+|\|+$/g, '').split('|')
      if (!inTable && pat.test(cells[cells.length - 1])) {
        dropCol = cells.length - 1
        n += 1
      }
      inTable = true
      if (dropCol !== null && cells.length > dropCol) line = `|${cells.slice(0, dropCol).join('|')}|`
    } else {
      dropCol = null
      inTable = false
    }
    let k = 0
    line = line.replace(paren, () => {
      k += 1
      return ''
    })
    n += k
    const m = pat.exec(line)
    if (m) {
      n += 1
      const before = line.slice(0, m.index)
      const cut = Math.max(before.lastIndexOf('. '), before.lastIndexOf('다. '))
      if (cut < 0) continue // 문장 전체가 예시다
      line = before.slice(0, cut + 1).trimEnd()
    }
    out.push(line)
  }
  return { text: `${out.join('\n')}\n`, count: n }
}

/** "폴더/*.py" 꼴의 glob에 맞는 파일(이름 순). 이 형식만 쓴다. */
function globFiles(root: string, pattern: string): string[] {
  const dir = dirname(pattern)
  const suffix = pattern.slice(dir.length + 1).replace(/^\*/, '') // "*.py" → ".py"
  const abs = join(root, dir)
  if (!existsSync(abs)) return []
  return readdirSync(abs, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(suffix))
    .map((e) => e.name)
    .sort()
}

function mimeOf(name: string): string {
  return name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/plain'
}

function sha256(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

/** 키트 파일을 모은다. 빠진 파일이 있으면 예외(설정 문제). */
export function loadKit(kit: AgentKit, root: string = projectRoot()): Kit {
  const up = kit.uploads
  const files: KitFile[] = []
  const missing: string[] = []
  const add = (mount: string, data: Uint8Array) => {
    const name = mount.split('/').pop() ?? mount
    files.push({ name, mount, data, mimeType: mimeOf(name) })
  }

  for (const f of up.kitFiles) {
    const abs = join(root, f.src)
    if (!existsSync(abs)) {
      missing.push(f.src)
      continue
    }
    if (f.src.endsWith('house-format.md') && kit.redactWords.length) {
      add(f.mount, new TextEncoder().encode(redact(readFileSync(abs, 'utf8'), kit.redactWords).text))
    } else {
      add(f.mount, new Uint8Array(readFileSync(abs)))
    }
  }
  const tools = globFiles(root, up.toolsGlob)
  for (const name of up.requiredTools) if (!tools.includes(name)) missing.push(`${dirname(up.toolsGlob)}/${name}`)
  for (const name of tools) add(`${up.toolsMountDir}/${name}`, new Uint8Array(readFileSync(join(root, dirname(up.toolsGlob), name))))
  const gen = globFiles(root, up.generatorGlob)
  if (!gen.length) missing.push(up.generatorGlob)
  for (const name of gen) add(`${up.generatorMountDir}/${name}`, new Uint8Array(readFileSync(join(root, dirname(up.generatorGlob), name))))
  const rubricPath = join(root, up.rubricFile)
  if (!existsSync(rubricPath)) missing.push(up.rubricFile)
  if (missing.length) throw new Error(`분석 키트 파일이 없습니다: ${missing.join(', ')}`)

  const hash = hashOf(files.map((f) => ({ mount: f.mount, sha256: sha256(f.data) })))
  return { files, rubric: readFileSync(rubricPath, 'utf8'), hash }
}

/** 저장된 키트를 그대로 다시 쓸 수 있는지: 내용 해시가 같고 모든 마운트에 파일 ID가 있어야 한다. */
export function reusableKit(stored: unknown, kit: Kit): StoredKit | null {
  const parsed = storedKitSchema.safeParse(stored)
  if (!parsed.success || parsed.data.hash !== kit.hash) return null
  const mounts = new Set(parsed.data.files.map((f) => f.mount))
  return kit.files.every((f) => mounts.has(f.mount)) ? parsed.data : null
}
