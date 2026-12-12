import { NextResponse, type NextRequest } from 'next/server'
import { PATH_HEADER, UNAVAILABLE_PATH, unavailableUrl } from '@/lib/auth/unavailable'
import { isAuthCookieName } from '@/lib/supabase/env'
import { refreshSession } from '@/lib/supabase/proxy'

// 로그인 쿠키로 길을 나누고, 세션 토큰이 끝나 가면 갱신해 새 쿠키를 싣는다(@supabase/ssr의
// middleware 방식). 서버 컴포넌트는 쿠키를 쓸 수 없으므로 갱신은 여기서 해야 한다.
// 권한 판단은 하지 않는다. 사용자가 허용된 사람인지는 서버의 requireUser()가 확인한다.
// (Server Action도 proxy와 상관없이 직접 확인한다.)
//
// - 로그인 없이 열리는 곳: /login, /unavailable(연결 안내), /s/*(공유 보기), /viewer/*(뷰어 정적 파일), Next 내부 경로.
//   /unavailable·/s/*·/viewer/*·정적 파일과 세션 쿠키가 없는 요청은 Supabase를 부르지 않는다.
// - 쿠키가 없으면 그 밖의 경로는 /login으로 보낸다.
// - 쿠키가 있으면 세션을 갱신한다.
//     살아 있음 → 새 쿠키를 요청·응답에 싣고 통과(/login이면 /houses로).
//     끝남(만료·무효) → /login?reason=session.
//     Supabase가 응답 안 함 → 쿠키를 건드리지 않고 /unavailable?next=<지금 주소>(화면 이동만. POST는 통과).
//     판단 못 함(설정 없음, 예상하지 못한 예외) → 쿠키를 건드리지 않고 통과. requireUser가 최종 판단.
//   통과시킬 때는 지금 주소를 요청 헤더(PATH_HEADER)에 실어 requireUser가 안내 화면의 돌아갈 곳으로 쓴다.
// - /login?reason=...(로그아웃, 세션 끝남)이면 남은 세션 쿠키를 지우고 로그인 화면을 보여 준다.

const SESSION_ENDED = '/login?reason=session'

function isPublicPath(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === UNAVAILABLE_PATH ||
    pathname === '/s' ||
    pathname.startsWith('/s/') ||
    pathname.startsWith('/viewer/') ||
    pathname.startsWith('/_next/') ||
    pathname === '/favicon.ico' ||
    pathname === '/robots.txt'
  )
}

function isRead(request: NextRequest): boolean {
  return request.method === 'GET' || request.method === 'HEAD'
}

function redirect(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, request.url))
}

export async function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl
  const authCookies = request.cookies.getAll().filter((cookie) => isAuthCookieName(cookie.name))
  const hasSession = authCookies.length > 0

  if (pathname === '/login') {
    // 로그인·언어 바꾸기 Server Action(POST)은 그대로 보낸다. 여기서 쿠키를 지우거나 갱신하면
    // 로그인 성공으로 새로 쓴 세션 쿠키와 겹친다.
    if (!isRead(request)) return NextResponse.next()

    if (searchParams.has('reason')) {
      const response = NextResponse.next()
      for (const cookie of authCookies) response.cookies.delete(cookie.name)
      return response
    }
    if (!hasSession) return NextResponse.next()

    const session = await refreshSession(request)
    if (session.state === 'dead') return session.apply(redirect(request, SESSION_ENDED))
    if (session.state === 'unavailable') return redirect(request, unavailableUrl('/houses'))
    return session.apply(redirect(request, '/houses'))
  }

  if (isPublicPath(pathname)) return NextResponse.next()
  if (!hasSession) return redirect(request, '/login')

  const here = pathname + request.nextUrl.search
  const session = await refreshSession(request)
  // 화면 이동(GET)이면 로그인·안내 화면으로 보낸다. Server Action(POST)은 넘겨서 requireUser()가
  // 거절하게 한다(POST를 리다이렉트하면 액션 응답이 깨진다). 세션이 끝났으면 요청 쿠키는 이미 지워진 상태다.
  if (isRead(request)) {
    if (session.state === 'dead') return session.apply(redirect(request, SESSION_ENDED))
    if (session.state === 'unavailable') return redirect(request, unavailableUrl(here))
  }

  // 갱신된 쿠키를 요청에도 실어 이번 렌더·Server Action이 새 토큰을 쓰게 한다.
  request.headers.set(PATH_HEADER, here)
  return session.apply(NextResponse.next({ request: { headers: request.headers } }))
}

export const config = {
  matcher: [
    // 정적 파일과 이미지 최적화, 뷰어 빌드 산출물은 proxy를 거치지 않는다.
    // api/는 파이썬 생성기 함수(api/generate.py)다. 서버끼리 부르는 요청이라 쿠키가 없고 비밀값 헤더로 막는다.
    // 여기를 거치면 /login으로 돌려보내 생성이 깨진다. Next 쪽에는 app/api 라우트를 만들지 않는다.
    '/((?!api/|_next/static|_next/image|viewer/|favicon\\.ico|robots\\.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
}
