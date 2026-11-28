import { AppHeader } from '@/components/app-header'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'

// 로그인 후 화면의 틀. 머리글은 viewer의 .mast와 같은 모양이다
// (집 화면에서는 뷰어의 머리글을 끄고 이 머리글만 보인다).
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser()
  const lang = await getLang()
  const t = getMessages(lang)

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-[var(--r-control)] focus:border focus:border-[var(--line-control)] focus:bg-[var(--surface-white)] focus:px-4 focus:py-3 focus:font-semibold"
      >
        {t.app.skip}
      </a>
      <AppHeader email={user.email} lang={lang} />
      <main id="main" tabIndex={-1} className="outline-none">
        {children}
      </main>
    </>
  )
}
