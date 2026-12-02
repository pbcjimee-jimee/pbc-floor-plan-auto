import { signOut } from '@/lib/actions/auth'
import { getMessages, type Lang } from '@/lib/i18n'
import { AppNav } from './app-nav'
import { Brand } from './brand'
import { Icon } from './icons'
import { LangToggle } from './lang-toggle'

// 로그인 후 머리글: 로고, 집 목록·설정, 계정, 언어 전환, 로그아웃.
// viewer/template.html의 .mast와 같은 높이·간격·글꼴이다(좁은 화면 규칙도 viewer/style.css를 따른다).
export function AppHeader({ email, lang }: { email: string; lang: Lang }) {
  const t = getMessages(lang)
  return (
    <header className="border-b border-line bg-[var(--surface-mast)]">
      <div className="mx-auto flex h-[65px] w-full max-w-[1560px] items-center gap-[clamp(18px,4vw,70px)] px-[clamp(16px,3.4vw,64px)] max-[950px]:gap-[28px] max-[950px]:px-[18px] max-[735px]:h-[56px] max-[735px]:gap-2 max-[430px]:gap-1 max-[430px]:px-[10px]">
        <Brand name={t.app.name} href="/houses" label={t.app.home} />

        <AppNav
          label={t.nav.label}
          items={[
            { href: '/houses', label: t.nav.houses },
            { href: '/settings', label: t.nav.settings },
          ]}
        />

        <div className="ml-auto flex items-center gap-3 max-[735px]:ml-0 max-[735px]:gap-px">
          <span className="hidden max-w-[240px] truncate text-[12px] text-muted min-[1100px]:inline" title={email}>
            <span className="sr-only">{t.auth.signedInAs}: </span>
            {email}
          </span>
          <LangToggle lang={lang} />
          <form action={signOut}>
            <button
              type="submit"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] rounded-[var(--r-control)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[15px] font-semibold hover:brightness-[.92] active:translate-y-px max-[735px]:px-2"
            >
              <Icon name="signOut" />
              <span className="max-[735px]:sr-only">{t.auth.signOut}</span>
            </button>
          </form>
        </div>
      </div>
    </header>
  )
}
