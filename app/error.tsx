'use client'

import { ErrorMessage } from '@/components/page-error'

// 앱 머리글 밖(로그인, 공유 화면, 로그인 뒤 레이아웃 자체)의 예기치 않은 오류.
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} standalone />
}
