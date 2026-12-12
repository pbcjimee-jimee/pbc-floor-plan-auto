import type { Metadata } from 'next'
import { UnavailableMessage } from '@/components/page-error'
import { PublicHeader } from '@/components/public-header'
import { safeNext } from '@/lib/auth/unavailable'
import { getLang, getMessages } from '@/lib/i18n'

// Supabase(로그인·자료 서버)가 응답하지 않을 때 proxy·requireUser가 보내는 안내 화면.
// 이 화면은 Supabase를 부르지 않는다(proxy도 이 경로에서는 부르지 않는다). 로그인 쿠키를 그대로 두므로
// 서버가 돌아오면 '다시 시도'로 원래 가려던 화면(next)이 다시 로그인 없이 열린다.

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).unavailable.title }
}

export default async function UnavailablePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>
}) {
  const lang = await getLang()
  const t = getMessages(lang)
  const { next } = await searchParams

  return (
    <>
      <PublicHeader name={t.app.name} lang={lang} />
      <UnavailableMessage text={t.unavailable} retryHref={safeNext(next)} />
    </>
  )
}
