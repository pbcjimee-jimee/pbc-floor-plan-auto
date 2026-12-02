import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { Icon } from '@/components/icons'
import { SharedView, type SharedViewText } from '@/components/shared-view'
import { loadSharedHouse, type SharedHouse } from '@/lib/houses/shared'
import { parseView } from '@/lib/houses/view'
import { getLang, getMessages, type Lang } from '@/lib/i18n'

// 공유 보기(로그인 없음). proxy는 /s/*에서 Supabase를 부르지 않고 통과시킨다.
// - 살아 있는 토큰이면 보기 전용 뷰어. 없는 토큰·꺼진 토큰·모양이 틀린 토큰은 모두 같은 not-found(404).
// - DB를 읽지 못하면 404가 아니라 "잠시 뒤 다시" 안내(없는 링크와 장애를 섞지 않는다).
// - 금액은 내보내지 않는다(lib/houses/shared.ts가 도장 제외·옵션 항목만 남긴다).
// 응답 헤더(Referrer-Policy·Cache-Control·X-Robots-Tag)는 next.config.ts의 /s/:path* 규칙이 붙인다.

type Props = {
  params: Promise<{ token: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

type Loaded = { kind: 'ok'; house: SharedHouse | null } | { kind: 'unavailable' }

// 한 요청 안에서 generateMetadata와 페이지가 한 번만 읽는다.
const load = cache(async (token: string): Promise<Loaded> => {
  try {
    return { kind: 'ok', house: await loadSharedHouse(token) }
  } catch {
    return { kind: 'unavailable' }
  }
})

const ROBOTS: Metadata['robots'] = { index: false, follow: false, nocache: true }
/** 공유 화면에 보이는 이름. viewer/template.html의 머리글·바닥글과 같다. */
const SHARED_APP_NAME = 'PBC - Floor Plan Auto'

/** 주소의 lang이 있으면 그것, 없으면 언어 쿠키(기본 ko). */
async function viewLang(query: Record<string, string | string[] | undefined>): Promise<Lang> {
  const lang = parseView(query).lang
  return lang === 'en' || lang === 'ko' ? lang : getLang()
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ token }, query] = await Promise.all([params, searchParams])
  const lang = await viewLang(query)
  const loaded = await load(token)
  const title = loaded.kind === 'ok' && loaded.house ? loaded.house.title : getMessages(lang).shared.fallbackTitle
  // 공유 화면의 이름은 뷰어 머리글과 같은 "PBC - Floor Plan Auto"다(앱 안 화면의 제목 틀을 쓰지 않는다).
  return { title: { absolute: `${title} · ${SHARED_APP_NAME}` }, robots: ROBOTS, referrer: 'no-referrer' }
}

function viewerText(lang: Lang): SharedViewText {
  const t = getMessages(lang).shared
  return {
    statusLabel: t.statusLabel,
    draft: t.draft,
    draftNote: t.draftNote,
    viewerLabel: t.viewerLabel,
    viewerLoading: t.viewerLoading,
    viewerFailed: t.viewerFailed,
    viewerRetry: t.viewerRetry,
  }
}

export default async function SharedPage({ params, searchParams }: Props) {
  const [{ token }, query] = await Promise.all([params, searchParams])
  const view = parseView(query)
  const lang = await viewLang(query)
  const loaded = await load(token)

  if (loaded.kind === 'unavailable') {
    const t = getMessages(lang).shared
    return (
      <main className="mx-auto w-full max-w-[640px] px-[18px] py-16">
        <div role="alert" className="flex items-start gap-3 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-5">
          <Icon name="alert" size={20} className="mt-px text-[var(--invalid)]" />
          <div>
            <h1 className="m-0 text-[17px] font-semibold text-deep">{t.unavailableTitle}</h1>
            <p className="m-0 mt-1 text-muted">{t.unavailable}</p>
          </div>
        </div>
      </main>
    )
  }
  if (!loaded.house) notFound()

  const { model, estimate, status } = loaded.house
  return (
    <SharedView
      model={model}
      estimate={estimate}
      status={status}
      view={view}
      lang={lang}
      text={{ ko: viewerText('ko'), en: viewerText('en') }}
    />
  )
}
