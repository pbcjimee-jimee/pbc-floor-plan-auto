import { redirect } from 'next/navigation'

// 첫 화면은 집 목록이다. 로그인하지 않았으면 proxy·requireUser가 /login으로 보낸다.
export default function HomePage() {
  redirect('/houses')
}
