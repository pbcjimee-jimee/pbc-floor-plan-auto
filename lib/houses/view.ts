// 뷰어의 보기 상태(주소의 쿼리와 같은 글자). 뷰어의 getView()가 주는 키와 같다.
// 서버(page.tsx)와 클라이언트(viewer-host.tsx)가 함께 쓰므로 'use client'·server-only를 붙이지 않는다.

export const VIEW_KEYS = ['lang', 'mode', 'floor', 'side', 'paint', 'labels', 'tab', 'cam'] as const
export type ViewKey = (typeof VIEW_KEYS)[number]
export type ViewState = Partial<Record<ViewKey, string>>

// 값의 모양만 거른다. 맞지 않는 값(없는 층 등)은 뷰어가 무시한다.
const PATTERNS: Record<ViewKey, RegExp> = {
  lang: /^(ko|en)$/,
  mode: /^(split|outside|plan)$/,
  floor: /^\d{1,2}$/,
  side: /^[NSEW]$/,
  paint: /^1$/,
  // 방 이름표는 기본이 켬이다. 끈 것(0)만 싣는다.
  labels: /^0$/,
  tab: /^(model|quote)$/,
  cam: /^[-\d.,]{1,200}$/,
}

/** 주소의 쿼리(searchParams)에서 보기 상태만 읽는다. 같은 키가 여럿이면 처음 것을 쓴다. */
export function parseView(query: Record<string, string | string[] | undefined>): ViewState {
  const view: ViewState = {}
  for (const key of VIEW_KEYS) {
    const raw = query[key]
    const value = Array.isArray(raw) ? raw[0] : raw
    if (typeof value === 'string' && PATTERNS[key].test(value)) view[key] = value
  }
  return view
}

/** 지금 주소의 쿼리에서 보기 상태 키만 바꾼 주소(경로 + 쿼리 + 해시)를 만든다. 다른 키는 그대로 둔다. */
export function urlWithView(location: { pathname: string; search: string; hash: string }, view: ViewState): string {
  const params = new URLSearchParams(location.search)
  for (const key of VIEW_KEYS) params.delete(key)
  for (const key of VIEW_KEYS) {
    const value = view[key]
    if (value) params.set(key, value)
  }
  const query = params.toString()
  return `${location.pathname}${query ? `?${query}` : ''}${location.hash}`
}
