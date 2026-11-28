import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CeilingEditor } from '@/components/ceiling-editor'
import { CompanyRatesFill } from '@/components/company-rates-fill'
import { HouseEditor } from '@/components/house-editor'
import { Icon } from '@/components/icons'
import { SharePanel } from '@/components/share-panel'
import { getHouse } from '@/lib/actions/houses'
import { getCompanySettings } from '@/lib/actions/settings'
import { getShare } from '@/lib/actions/shares'
import { requireUser } from '@/lib/auth/session'
import { parseView } from '@/lib/houses/view'
import { getLang, getMessages } from '@/lib/i18n'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// 한 요청 안에서 generateMetadata와 페이지가 같은 결과를 쓴다.
const loadHouse = cache((id: string) => getHouse(id))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await loadHouse((await params).id)
  return { title: result.ok ? result.data.title : getMessages(await getLang()).houses.title }
}

// 층 이름(표시 모델의 meta.levels: {ko, en}). 형식이 다르면 층 번호를 쓴다.
function levelNames(levels: unknown[], lang: 'ko' | 'en'): string[] {
  return levels.map((level, index) => {
    if (level && typeof level === 'object') {
      const { ko, en } = level as { ko?: unknown; en?: unknown }
      const name = lang === 'en' ? (en ?? ko) : (ko ?? en)
      if (typeof name === 'string' && name) return name
    }
    return String(index)
  })
}

// 집 화면: 서버에서 집을 읽어 편집기(뷰어 포함)에 넘긴다. 보기 상태는 주소의 쿼리에서 읽는다.
// 수정 패널(작업 6): 회사 기본 단가 채우기 + 천장고 수정. 제외·옵션 항목·횟수·문짝 방식은 뷰어 안(견적서 탭)에 있다.
// 공유 패널(작업 7): 살아 있는 공유 링크(서버에서 읽은 처음 상태)와 링크 복사·끄기·새로 발급·금액 표시.
export default async function HousePage({ params, searchParams }: Props) {
  await requireUser()
  const { id } = await params
  const lang = await getLang()
  const messages = getMessages(lang)
  const result = await loadHouse(id)

  if (!result.ok) {
    if (result.error.code === 'not_found' || result.error.code === 'validation') notFound()
    return (
      <div className="mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] py-10 max-[950px]:px-[18px] max-[430px]:px-[10px]">
        <p
          role="alert"
          className="m-0 flex items-start gap-2 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-6"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          {messages.house.loadFailed}
        </p>
      </div>
    )
  }

  const { source, model, estimate, title, locality, status } = result.data
  const t = messages.house
  const [settings, share] = await Promise.all([getCompanySettings(), getShare(result.data.id)])

  return (
    <HouseEditor
      house={{ id: result.data.id, title, locality, status, source, model, estimate }}
      view={parseView(await searchParams)}
      lang={lang}
      text={{
        back: t.back,
        backLabel: t.backLabel,
        barLabel: t.barLabel,
        statusLabel: t.statusLabel,
        statusDraft: messages.houses.status.draft,
        statusConfirmed: messages.houses.status.confirmed,
        tabsLabel: t.tabsLabel,
        tabModel: t.tabModel,
        tabQuote: t.tabQuote,
        save: t.save,
        saving: t.saving,
        saved: t.saved,
        unsaved: t.unsaved,
        confirm: t.confirm,
        revert: t.revert,
        saveFailed: t.saveFailed,
        leaveConfirm: t.leaveConfirm,
      }}
      viewerText={{ label: t.viewerLabel, loading: t.viewerLoading, failed: t.viewerFailed, retry: t.viewerRetry }}
      sharePanel={<SharePanel initial={share.ok ? share.data : null} initialError={!share.ok} text={messages.share} />}
      editPanel={
        <section aria-label={t.editLabel} className="grid gap-3">
          <CompanyRatesFill
            settings={settings.ok ? settings.data : null}
            text={{
              fillRates: t.fillRates,
              fillRatesHint: t.fillRatesHint,
              fillDone: t.fillDone,
              fillNone: t.fillNone,
              fillUnavailable: t.fillUnavailable,
            }}
          />
          <CeilingEditor text={messages.ceiling} lang={lang} levelNames={levelNames(model.meta.levels, lang)} />
        </section>
      }
    />
  )
}
