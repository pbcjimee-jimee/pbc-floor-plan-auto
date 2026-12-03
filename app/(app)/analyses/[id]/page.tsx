import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { AnalysisProgress } from '@/components/analysis-progress'
import { Icon } from '@/components/icons'
import { getAnalysis } from '@/lib/actions/analyses'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'

type Props = { params: Promise<{ id: string }> }

// 한 요청 안에서 generateMetadata와 페이지가 같은 결과를 쓴다.
const loadAnalysis = cache((id: string) => getAnalysis(id))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await loadAnalysis((await params).id)
  const title = getMessages(await getLang()).analysis.progress.title
  return { title: result.ok ? `${title}: ${result.data.pdfName}` : title }
}

const pageClass =
  'mx-auto w-full max-w-[1100px] break-keep px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'

// 분석 진행(작업 D): 서버가 처음 상태를 읽고, 화면(AnalysisProgress)이 몇 초마다 pollAnalysis를 부른다.
export default async function AnalysisPage({ params }: Props) {
  await requireUser()
  const { id } = await params
  const lang = await getLang()
  const messages = getMessages(lang)
  const t = messages.analysis
  const result = await loadAnalysis(id)
  if (!result.ok && (result.error.code === 'not_found' || result.error.code === 'validation')) notFound()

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
      <h1 className="m-0 pt-2 pb-5 font-serif text-[clamp(32px,3vw,48px)] font-normal leading-[1.12] tracking-[-1.4px] max-[735px]:text-[31px]">
        {t.progress.title}
      </h1>
      {result.ok ? (
        <AnalysisProgress
          initial={result.data}
          locale={lang === 'en' ? 'en-AU' : 'ko-KR'}
          text={t.progress}
          scopeText={messages.paintScope}
        />
      ) : (
        <p
          role="alert"
          className="m-0 flex items-start gap-2 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-6"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          {t.progress.loadFailed}
        </p>
      )}
    </div>
  )
}
