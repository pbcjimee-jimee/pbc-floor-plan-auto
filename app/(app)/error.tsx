'use client'

import { ErrorMessage } from '@/components/page-error'

// 로그인 뒤 화면의 예기치 않은 오류. 앱 머리글은 그대로 두고 본문 자리에 보인다(문구는 루트 레이아웃이 넘긴다).
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorMessage error={error} retry={retry} />
}
