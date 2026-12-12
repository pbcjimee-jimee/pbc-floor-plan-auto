// Supabase에 연결할 수 없을 때 보여 주는 안내 화면(app/unavailable)의 주소.
// proxy와 requireUser가 이리로 보내고, 화면의 '다시 시도'는 next(원래 가려던 앱 안 주소)로 돌아간다.

export const UNAVAILABLE_PATH = '/unavailable'
/** proxy가 지금 주소(경로+쿼리)를 실어 보내는 요청 헤더. requireUser가 돌아갈 곳으로 쓴다. */
export const PATH_HEADER = 'x-fpa-path'

const HOME = '/houses'

export function unavailableUrl(next: string): string {
  return `${UNAVAILABLE_PATH}?next=${encodeURIComponent(safeNext(next))}`
}

/**
 * next를 앱 안 주소로만 받는다. 다른 사이트(`//`, `/\`, 공백·제어 문자 끼우기)나
 * 안내·로그인 화면(되돌이)이면 집 목록으로 돌린다.
 */
export function safeNext(next: unknown): string {
  if (typeof next !== 'string' || !/^\/(?!\/)[^\\\s]*$/.test(next)) return HOME
  if (/^\/(unavailable|login)(?=$|[/?#])/.test(next)) return HOME
  return next
}
