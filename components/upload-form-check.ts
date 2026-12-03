// 업로드 양식의 입력 검사(작업 D). 서버(lib/actions/analyses.ts)와 같은 한도를 쓴다: lib/analysis/limits.ts.
// 브라우저에서 미리 막는 것이고, 서버가 다시 검사한다(Review Focus 2).

import { MAX_BUDGET_USD, MAX_PDF_BYTES, MIN_BUDGET_USD, sanitizePdfName } from '@/lib/analysis/limits'
import type { PaintCat } from '@/lib/houses/paint-scope'

export type FileProblem = 'type' | 'name' | 'empty' | 'size'

/** PDF 파일 앞머리(%PDF-) */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const sig = [0x25, 0x50, 0x44, 0x46, 0x2d]
  return bytes.length >= sig.length && sig.every((b, i) => bytes[i] === b)
}

/**
 * 고른 파일의 문제. 없으면 null.
 * type: 브라우저가 알린 종류가 PDF가 아니거나 앞머리가 %PDF-가 아니다(header를 읽었을 때만 본다).
 * name: sanitizePdfName이 거부(.pdf가 아님, 점으로 시작, 200자 초과 등).
 */
export function checkPdfFile(file: { name: string; size: number; type: string }, header?: Uint8Array): FileProblem | null {
  if (file.type && file.type !== 'application/pdf') return 'type'
  if (!sanitizePdfName(file.name)) return 'name'
  if (file.size <= 0) return 'empty'
  if (file.size > MAX_PDF_BYTES) return 'size'
  if (header && !hasPdfHeader(header)) return 'type'
  return null
}

export type BudgetCheck = { ok: true; value: number } | { ok: false; problem: 'invalid' | 'range' }

/** 금액 상한(USD) 글자를 읽는다. 숫자(소수 둘째 자리까지)이고 MIN~MAX 안이어야 한다. */
export function checkBudget(text: string): BudgetCheck {
  const trimmed = text.trim().replace(/^\$/, '')
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return { ok: false, problem: 'invalid' }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, problem: 'invalid' }
  if (value < MIN_BUDGET_USD || value > MAX_BUDGET_USD) return { ok: false, problem: 'range' }
  return { ok: true, value }
}

/** 크기를 사람이 읽는 글자로(1 KB = 1024 B) */
export function formatBytes(bytes: number, locale: string): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = unit === 0 ? 0 : value < 10 ? 1 : 0
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`
}

/** 도장 범위. 분석을 시작하려면 하나 이상 골라야 한다(서버 createAnalysis도 같은 조건으로 거절한다). */
export function checkScope(scope: readonly PaintCat[]): 'empty' | null {
  return scope.length === 0 ? 'empty' : null
}
