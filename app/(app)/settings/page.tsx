import type { Metadata } from 'next'
import { AnalysisSettingsForm } from '@/components/analysis-settings-form'
import { getAnalysisSettings } from '@/lib/actions/analysis-settings'
import { DEFAULT_BUDGET_USD } from '@/lib/analysis/limits'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).settings.title }
}

const pageClass =
  'mx-auto w-full max-w-[880px] break-keep px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'

// 설정(5단계 작업 7): 분석 설정 — 새 도면 분석의 기본 금액 상한. 관리자는 "수정"으로 바꾸고, 직원은 값만 본다.
// 견적 단가 설정은 Calculate 브랜치에 있다(이 화면에는 없다).
export default async function SettingsPage() {
  const user = await requireUser()
  const lang = await getLang()
  const t = getMessages(lang).settings
  const result = await getAnalysisSettings()
  const settings = result.ok ? result.data : { defaultBudgetUsd: DEFAULT_BUDGET_USD, editable: user.role === 'admin' }

  return (
    <div className={pageClass}>
      <h1 className="m-0 pt-6 pb-5 font-serif text-[clamp(32px,3vw,48px)] font-normal leading-[1.12] tracking-[-1.4px] max-[735px]:text-[31px]">
        {t.title}
      </h1>
      <section
        aria-labelledby="analysis-settings"
        className="grid gap-3 rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-5 max-[430px]:px-3"
      >
        <div className="grid gap-1">
          <h2 id="analysis-settings" className="m-0 text-[18px] font-semibold text-deep">
            {t.analysisTitle}
          </h2>
          <p className="m-0 text-[13px] text-muted">{t.intro}</p>
        </div>
        <AnalysisSettingsForm
          initialUsd={settings.defaultBudgetUsd}
          editable={settings.editable}
          locale={lang === 'en' ? 'en-AU' : 'ko-KR'}
          text={t}
        />
      </section>
    </div>
  )
}
