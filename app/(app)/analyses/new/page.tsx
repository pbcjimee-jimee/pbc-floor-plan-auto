import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@/components/icons'
import { UploadForm } from '@/components/upload-form'
import { getAnalysisSettings } from '@/lib/actions/analysis-settings'
import { DEFAULT_BUDGET_USD } from '@/lib/analysis/limits'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).analysis.newTitle }
}

const pageClass =
  'mx-auto w-full max-w-[880px] break-keep px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'

// 새 도면 분석(작업 D): PDF 고르기, 도장 범위(기본 전부 켬), 금액 상한(처음 값은 설정의 기본 금액 상한), 전송 알림 확인 → 시작하면 진행 화면으로 간다.
export default async function NewAnalysisPage() {
  await requireUser()
  const lang = await getLang()
  const messages = getMessages(lang)
  const t = messages.analysis
  // 금액 상한 칸의 처음 값은 설정(/settings)의 기본 금액 상한이다. 읽지 못하면 $12.
  const settings = await getAnalysisSettings()
  const defaultBudgetUsd = settings.ok ? settings.data.defaultBudgetUsd : DEFAULT_BUDGET_USD

  return (
    <div className={pageClass}>
      <p className="m-0 pt-4">
        <Link
          href="/houses"
          className="inline-flex min-h-[44px] items-center gap-[6px] font-semibold text-deep no-underline hover:underline"
        >
          <Icon name="back" size={15} />
          <span aria-hidden="true">{t.back}</span>
          <span className="sr-only">{t.backLabel}</span>
        </Link>
      </p>
      <h1 className="m-0 pt-2 pb-3 font-serif text-[clamp(32px,3vw,48px)] font-normal leading-[1.12] tracking-[-1.4px] max-[735px]:text-[31px]">
        {t.newTitle}
      </h1>
      <p className="m-0 mb-6 max-w-[70ch] text-muted">{t.newIntro}</p>
      <div className="rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-5 max-[430px]:px-3">
        <UploadForm text={t.upload} scopeText={messages.paintScope} locale={lang === 'en' ? 'en-AU' : 'ko-KR'} defaultBudgetUsd={defaultBudgetUsd} />
      </div>
    </div>
  )
}
