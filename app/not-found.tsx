import type { Metadata } from 'next'
import { NotFoundMessage } from '@/components/page-error'
import { getLang, getMessages } from '@/lib/i18n'

// 어느 화면에도 맞지 않는 주소. 앱 머리글 없이 지금 언어로 보인다.
export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).pageError.notFoundTitle }
}

export default async function RootNotFound() {
  return <NotFoundMessage text={getMessages(await getLang()).pageError} standalone />
}
