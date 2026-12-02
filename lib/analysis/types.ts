import type Anthropic from '@anthropic-ai/sdk'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { AgentSpec, EnvironmentSpec } from './config'

// 분석 서버가 쓰는 타입. AnalysisApi는 서비스가 부르는 Anthropic 메서드만 담은 좁은 인터페이스다.
// 실제 클라이언트(lib/analysis/client.ts)와 가짜(lib/analysis/fake.ts)가 함께 구현한다.

export type DbClient = SupabaseClient<Database>
export type AnalysisRow = Database['public']['Tables']['analyses']['Row']
export type AnalysisConfigRow = Database['public']['Tables']['analysis_config']['Row']

/** 세션에 보내는 이벤트(SDK 형식 그대로) */
export type OutgoingEvent = Anthropic.Beta.Sessions.Events.BetaManagedAgentsEventParams

/** 서비스가 읽는 만큼만 옮긴 세션 이벤트. 모르는 종류도 type·id·processedAt은 남는다. */
export type AnalysisEvent = {
  id: string
  type: string
  /** 처리된 시각(ISO). 아직 대기 중인 이벤트는 null */
  processedAt: string | null
  /** agent.tool_use 등: 도구 이름 */
  toolName?: string
  /** agent.tool_use·agent.mcp_tool_use: 서버가 판단하지 못해 확인을 기다린다(evaluated_permission === 'ask') */
  needsConfirmation?: boolean
  /** session.status_idle: stop_reason.type */
  stopReason?: string
  /** span.outcome_evaluation_end */
  iteration?: number
  result?: string
  explanation?: string
  /** session.usage: 누적 list_cost(센트) */
  listCostCents?: number
  /** session.error: 오류 문구 */
  errorMessage?: string
}

export type SessionFile = { id: string; filename: string; sizeBytes: number; downloadable: boolean }

export type SessionSpec = {
  agent: { id: string; version: number }
  environmentId: string
  title: string
  resources: { fileId: string; mountPath: string }[]
  budgetCents: number
  metadata: Record<string, string>
}

export interface AnalysisApi {
  /** 가짜 분석이면 true(화면 확인용) */
  readonly fake: boolean
  createAgent(spec: AgentSpec): Promise<{ id: string; version: number }>
  createEnvironment(spec: EnvironmentSpec): Promise<{ id: string }>
  uploadFile(file: { name: string; data: Uint8Array; mimeType: string }): Promise<{ id: string }>
  createSession(spec: SessionSpec): Promise<{ id: string }>
  sendEvents(sessionId: string, events: OutgoingEvent[]): Promise<void>
  /** since(ISO, 그 시각 포함) 이후 이벤트를 처리된 시각 순으로 최대 limit개 */
  listEvents(sessionId: string, query: { since: string | null; limit: number }): Promise<AnalysisEvent[]>
  getSession(sessionId: string): Promise<{ status: string; listCostCents: number | null }>
  /** 세션 범위 파일 목록(올린 입력의 사본도 섞여 나온다: downloadable false) */
  listSessionFiles(sessionId: string): Promise<SessionFile[]>
  downloadFile(fileId: string): Promise<Uint8Array>
  /**
   * 그 세션의 도면 PDF 사본(마운트 경로가 pdfMount로 끝나는 파일), 세션이 만든 산출 파일,
   * 처음 올린 도면 PDF(세션의 metadata.pdf_file_id)를 지운 뒤 세션을 지운다.
   * 키트 파일(안내서·도구·생성기)은 다른 세션이 다시 쓰므로 지우지 않는다. 이미 없는 세션은 지워진 것으로 본다.
   * 파일을 지우다 실패하면 세션을 남긴 채 던진다(다시 부르면 이어서 지운다).
   */
  deleteSession(sessionId: string, pdfMount: string): Promise<void>
  /**
   * 세션의 금액 상한을 바꾼다(센트). 상한에 닿아 멈춘 세션은 상한이 바뀌면 멈춘 일을 자동으로 이어 간다.
   * 새 값은 지금까지 쓴 금액보다 커야 한다(아니면 Anthropic이 400으로 거절한다).
   */
  updateBudget(sessionId: string, budgetCents: number): Promise<void>
  /** 올린 파일 하나를 지운다(세션을 만들지 못해 주인이 없어진 도면 PDF). 이미 없으면 지운 것으로 본다. */
  deleteFile(fileId: string): Promise<void>
}
