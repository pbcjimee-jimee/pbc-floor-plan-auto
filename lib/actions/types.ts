// Server Action의 결과 형식(스펙 8절): { ok: true, data } | { ok: false, error }.
// error.message는 화면에 그대로 보여 줄 수 있는 문구다(내부 오류 내용은 넣지 않는다).

export type ErrorCode =
  | 'validation' // 입력이 형식에 맞지 않음
  | 'auth' // 로그인 실패 또는 로그인 필요
  | 'forbidden' // 권한 없음
  | 'not_found'
  | 'config' // 서버 설정(환경변수) 없음
  | 'unavailable' // Supabase(로그인·자료 서버)가 응답하지 않음
  | 'house' // 생성기가 집 원본을 거부(작업 5)
  | 'generator' // 생성기 서비스 실패(작업 5)
  | 'internal'

export type ActionError = {
  code: ErrorCode
  message: string
  /** 잘못된 입력 칸 이름(폼에서 aria-invalid를 붙인다). */
  fields?: string[]
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: ActionError }

export function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}

export function fail(code: ErrorCode, message: string, fields?: string[]): { ok: false; error: ActionError } {
  return { ok: false, error: fields?.length ? { code, message, fields } : { code, message } }
}
