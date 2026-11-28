import type { Metadata } from 'next'
import { Brand } from '@/components/brand'
import { Icon } from '@/components/icons'
import { LangToggle } from '@/components/lang-toggle'
import { LoginForm } from '@/components/login-form'
import { getLang, getMessages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).auth.title }
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string | string[] }> }) {
  const lang = await getLang()
  const t = getMessages(lang)
  const { reason } = await searchParams
  const notice = reason === 'session' ? t.auth.sessionEnded : reason === 'signed-out' ? t.auth.signedOut : null

  return (
    <>
      <header className="border-b border-line bg-[var(--surface-mast)]">
        <div className="mx-auto flex h-[65px] w-full max-w-[1560px] items-center gap-[clamp(18px,4vw,70px)] px-[clamp(16px,3.4vw,64px)] max-[950px]:px-[18px] max-[735px]:h-[56px] max-[430px]:px-[10px]">
          <Brand name={t.app.name} />
          <div className="ml-auto flex items-center">
            <LangToggle lang={lang} />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] py-[clamp(28px,8vh,96px)] max-[950px]:px-[18px] max-[430px]:px-[10px]">
        <section
          aria-labelledby="login-title"
          className="mx-auto w-full max-w-[420px] rounded-[var(--r-panel)] border border-line bg-surface p-[clamp(18px,4vw,28px)]"
        >
          <h1
            id="login-title"
            className="m-0 font-serif text-[clamp(32px,3.3vw,44px)] font-normal leading-[1.12] tracking-[-1.2px]"
          >
            {t.auth.title}
          </h1>
          <p className="mt-2 mb-0 text-[13px] leading-[1.5] text-muted">{t.auth.intro}</p>

          {notice ? (
            <p
              role="status"
              className="mt-5 mb-0 flex items-start gap-2 rounded-[var(--r-button)] border border-line bg-[var(--surface-aside)] px-3 py-[10px] text-[13px] leading-[1.45]"
            >
              <Icon name="info" size={18} className="mt-px text-deep" />
              <span>{notice}</span>
            </p>
          ) : null}

          <LoginForm
            text={{
              email: t.auth.email,
              password: t.auth.password,
              submit: t.auth.submit,
              pending: t.auth.pending,
              errorLabel: t.auth.errorLabel,
              invalidInput: t.auth.invalidInput,
              invalidCredentials: t.auth.invalidCredentials,
              notConfigured: t.auth.notConfigured,
              failed: t.auth.failed,
            }}
          />
        </section>
      </main>
    </>
  )
}
