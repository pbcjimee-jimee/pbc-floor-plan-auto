import 'server-only'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

// 분석 에이전트·환경·세션 기본값(agent-kit/agent.json). 파이썬 실행기(runner/config.py)와 같은 파일을 읽는다.
// 값을 바꾸면 해시가 달라져 다음 분석을 시작할 때 에이전트·환경을 새로 만든다(lib/analysis/service.ts).

const relPath = z.string().min(1).max(200).refine((p) => !p.startsWith('/') && !p.split('/').includes('..'), {
  message: '프로젝트 안의 상대 경로여야 합니다',
})
const mountPath = z.string().regex(/^\/[A-Za-z0-9._/-]+$/).refine((p) => !p.split('/').includes('..'))

// 도구 설정은 API 형식 그대로 보낸다. 여기서는 모양만 본다(모르는 키는 그대로 둔다).
const toolsetSchema = z.looseObject({ type: z.string().min(1) })

export const agentKitSchema = z.object({
  agent: z.object({
    name: z.string().min(1).max(256),
    model: z.string().min(1),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
    system: z.string().min(1),
    tools: z.array(toolsetSchema).min(1),
  }),
  environment: z.object({
    name: z.string().min(1).max(256),
    config: z.looseObject({ type: z.literal('cloud') }),
  }),
  session: z.object({
    title: z.string().min(1).max(200),
    outcomeDescription: z.string().min(1),
    budgetUsd: z.number().min(1).max(100),
    maxIterations: z.number().int().min(1).max(20),
    maxMinutes: z.number().positive().max(24 * 60),
  }),
  uploads: z.object({
    pdfMount: mountPath,
    kitFiles: z.array(z.object({ src: relPath, mount: mountPath })),
    toolsGlob: relPath,
    toolsMountDir: mountPath,
    requiredTools: z.array(z.string().min(1)),
    generatorGlob: relPath,
    generatorMountDir: mountPath,
    rubricFile: relPath,
  }),
  redactWords: z.array(z.string().min(1)),
})

export type AgentKit = z.infer<typeof agentKitSchema>

/** 프로젝트 폴더. 개발 서버·시험·스크립트 모두 프로젝트 폴더에서 돈다. */
export function projectRoot(): string {
  return process.cwd()
}

/** agent-kit/agent.json을 읽어 확인한다. 형식이 틀리면 예외(설정 실수는 바로 드러나야 한다). */
export function loadAgentKit(root: string = projectRoot()): AgentKit {
  const raw: unknown = JSON.parse(readFileSync(join(root, 'agent-kit', 'agent.json'), 'utf8'))
  return agentKitSchema.parse(raw)
}

/** 키 순서와 상관없는 JSON(해시용). */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function hashOf(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex').slice(0, 16)
}

/** agents.create에 보낼 값(실행기 run_analysis.agent_params와 같다). */
export function agentParams(kit: AgentKit) {
  return {
    name: kit.agent.name,
    model: { id: kit.agent.model, effort: kit.agent.effort },
    system: kit.agent.system,
    tools: kit.agent.tools,
  }
}

/** environments.create에 보낼 값(실행기 run_analysis.environment_params와 같다). */
export function environmentParams(kit: AgentKit) {
  return { name: kit.environment.name, config: kit.environment.config }
}

export type AgentSpec = ReturnType<typeof agentParams>
export type EnvironmentSpec = ReturnType<typeof environmentParams>

export function agentHash(kit: AgentKit): string {
  return hashOf(agentParams(kit))
}

export function environmentHash(kit: AgentKit): string {
  return hashOf(environmentParams(kit))
}
