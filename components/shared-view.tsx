'use client'

import { useCallback, useEffect, useState } from 'react'
import type { RenderModel } from '@/lib/generator/client'
import type { ViewState } from '@/lib/houses/view'
import type { Lang } from '@/lib/i18n'
import type { HouseStatus } from '@/lib/supabase/database.types'
import { Icon } from './icons'
import { ViewerHost, type ViewerEstimate } from './viewer-host'

// 공유 보기(로그인 없음). 뷰어를 보기 전용으로 올리고, 뷰어 자체 머리글(탭·언어·뷰 공유)을 쓴다.
// - 보기 상태는 주소의 쿼리로 시작하고, 바뀌면 ViewerHost가 주소에 반영한다(history.replaceState).
// - "뷰 공유"는 뷰어 기본 동작(지금 주소 + 보기 상태를 복사)이다.
// - 언어는 뷰어의 언어 버튼이 정한다. 이 컴포넌트의 글자(초안 안내 등)와 문서 lang도 따라 바꾼다.
// 저장·수정·앱 머리글 같은 직원 전용 요소는 없다.

export type SharedViewText = {
  statusLabel: string
  draft: string
  draftNote: string
  viewerLabel: string
  viewerLoading: string
  viewerFailed: string
  viewerRetry: string
}

export function SharedView({
  model,
  estimate,
  showPrices,
  status,
  view,
  lang: initialLang,
  text,
}: {
  model: RenderModel
  estimate: ViewerEstimate
  showPrices: boolean
  status: HouseStatus
  view: ViewState
  lang: Lang
  text: Record<Lang, SharedViewText>
}) {
  const [lang, setLang] = useState<Lang>(initialLang)
  const t = text[lang]

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  const handleView = useCallback((next: ViewState) => {
    if (next.lang === 'ko' || next.lang === 'en') setLang(next.lang)
  }, [])

  return (
    <>
      {status === 'draft' ? (
        <aside
          aria-label={t.statusLabel}
          className="border-b border-line bg-[var(--surface-selected)] px-[clamp(16px,3.4vw,64px)] py-2 max-[950px]:px-[18px]"
        >
          <p className="m-0 mx-auto flex max-w-[1560px] flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[1.45]">
            <span className="inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border border-dashed border-[var(--accent-border)] bg-[var(--surface-white)] px-[7px] py-[3px] text-[12px] font-semibold leading-none">
              <Icon name="draft" size={13} />
              {t.draft}
            </span>
            <span>{t.draftNote}</span>
          </p>
        </aside>
      ) : null}
      <ViewerHost
        model={model}
        estimate={estimate}
        view={view}
        lang={lang}
        onView={handleView}
        editable={false}
        showPrices={showPrices}
        chrome
        text={{ label: t.viewerLabel, loading: t.viewerLoading, failed: t.viewerFailed, retry: t.viewerRetry }}
      />
    </>
  )
}
