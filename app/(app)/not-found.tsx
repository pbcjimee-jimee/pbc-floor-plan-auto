import type { Metadata } from 'next'
import { NotFoundMessage } from '@/components/page-error'
import { getLang, getMessages } from '@/lib/i18n'

// 로그인 뒤 화면에서 notFound()가 불렸을 때(없는 집·분석). 앱 머리글 아래에 지금 언어로 보인다.
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).pageError.notFoundTitle }
}

export default async function AppNotFound() {
  return <NotFoundMessage text={getMessages(await getLang()).pageError} />
}
