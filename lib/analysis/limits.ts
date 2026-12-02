// 업로드·금액 한도와 PDF 이름 정리. 서버(lib/actions/analyses.ts)와 업로드 화면이 함께 쓴다(server-only 아님).

/** PDF 크기 한도(Storage drawings 버킷의 file_size_limit와 같다) */
export const MAX_PDF_BYTES = 50 * 1024 * 1024
/** 분석 한 건의 금액 상한 범위(USD). DB budget_cents 제약 100~10000과 같다 */
export const MIN_BUDGET_USD = 1
export const MAX_BUDGET_USD = 100
/** 새 도면 분석의 기본 금액 상한(USD). 설정(analysis_config.default_budget_cents)을 읽지 못할 때도 이 값을 쓴다 */
export const DEFAULT_BUDGET_USD = 12
export const MAX_PDF_NAME = 200

/**
 * 파일 이름을 정리한다. 제어 문자와 경로 구분자를 없애고, 비었거나 점으로 시작하거나 .pdf로 끝나지 않거나
 * 200자를 넘으면 null(거부). name은 화면에 보일 이름(한글 가능), storageName은 Storage 경로에 쓸 ASCII 이름이다
 * (Supabase Storage 키는 ASCII가 안전하다).
 */
export function sanitizePdfName(raw: string): { name: string; storageName: string } | null {
  const name = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/[/\\]/g, '')
    .trim()
  if (!name || name.length > MAX_PDF_NAME || name.startsWith('.') || !/\.pdf$/i.test(name)) return null
  const stem = name.slice(0, -4)
  if (!stem.trim()) return null
  const safeStem = stem
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
  return { name, storageName: `${/[A-Za-z0-9]/.test(safeStem) ? safeStem.slice(0, 150) : 'drawing'}.pdf` }
}
