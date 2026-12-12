'use client'

import Link from 'next/link'
import { createContext, useContext, useEffect, type ReactNode } from 'react'
import type { Messages } from '@/lib/i18n'
import { Icon } from './icons'

// 없는 주소(not-found.tsx)와 예기치 않은 오류(error.tsx) 화면의 본문.
// error.tsx는 클라이언트 컴포넌트라 lib/i18n.ts(서버 전용)를 가져오지 못한다. 루트 레이아웃이 문구를
// PageErrorTextProvider로 넘기고, 오류 화면은 useContext로 읽는다(error.tsx는 루트 레이아웃 안에 그려진다).

export type PageErrorText = Messages['pageError']

const PageErrorTextContext = createContext<PageErrorText | null>(null)

export function PageErrorTextProvider({ text, children }: { text: PageErrorText; children: ReactNode }) {
  return <PageErrorTextContext value={text}>{children}</PageErrorTextContext>
}

const pageClass = 'mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] py-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'
const linkButton =
  'inline-flex min-h-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] bg-deep px-[16px] font-semibold text-[var(--on-deep)] no-underline hover:brightness-[.92] active:translate-y-px'
const secondary =
  'inline-flex min-h-[44px] items-center justify-center rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[14px] font-semibold text-ink hover:brightness-[.92] active:translate-y-px'

function PageMessage({
  title,
  body,
  children,
  standalone,
}: {
  title: string
  body: ReactNode
  children: ReactNode
  /** 앱 머리글 밖(루트)에서 그릴 때 true. 본문 영역(main)을 직접 둔다. */
  standalone?: boolean
}) {
  const content = (
    <div className={pageClass}>
      <div className="flex max-w-[640px] items-start gap-3 rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-5">
        <Icon name="info" size={20} className="mt-[4px] flex-none text-deep" />
        <div className="grid min-w-0 gap-3">
          <div>
            <h1 className="m-0 break-keep text-[20px] font-semibold text-deep">{title}</h1>
            <p className="m-0 mt-1 break-keep text-muted">{body}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">{children}</div>
        </div>
      </div>
    </div>
  )
  return standalone ? (
    <main id="main" tabIndex={-1} className="outline-none">
      {content}
    </main>
  ) : (
    content
  )
}

/** 없는 주소. 서버 컴포넌트(not-found.tsx)가 문구를 넘긴다. */
export function NotFoundMessage({ text, standalone }: { text: PageErrorText; standalone?: boolean }) {
  return (
    <PageMessage title={text.notFoundTitle} body={text.notFoundBody} standalone={standalone}>
      <Link href="/houses" className={linkButton}>
        {text.backToHouses}
      </Link>
    </PageMessage>
  )
}

/**
 * Supabase가 응답하지 않을 때(app/unavailable). 서버 컴포넌트가 문구와 돌아갈 주소를 넘긴다.
 * '다시 시도'는 화면 전체를 다시 불러 proxy·requireUser가 처음부터 다시 확인하게 한다.
 */
export function UnavailableMessage({ text, retryHref }: { text: Messages['unavailable']; retryHref: string }) {
  return (
    <PageMessage
      title={text.title}
      body={
        <>
          {text.body}
          <span className="mt-2 block">{text.kept}</span>
        </>
      }
      standalone
    >
      <a href={retryHref} className={linkButton}>
        {text.retry}
      </a>
    </PageMessage>
  )
}

/** 예기치 않은 오류(error.tsx). 오류 번호(digest)는 서버 기록을 찾는 데 쓴다. */
export function ErrorMessage({ error, retry, standalone }: { error: unknown; retry: () => void; standalone?: boolean }) {
  const text = useContext(PageErrorTextContext)
  useEffect(() => {
    console.error(error)
  }, [error])

  const digest = error instanceof Error && 'digest' in error && typeof error.digest === 'string' ? error.digest : null
  // 루트 레이아웃이 문구를 넘기지 못한 경우(있을 수 없지만) 두 언어로 짧게 알린다.
  if (!text) {
    return (
      <PageMessage title="오류 / Error" body={<span lang="en">Something went wrong.</span>} standalone={standalone}>
        <button type="button" onClick={() => retry()} className={secondary}>
          다시 시도 / <span lang="en">Try again</span>
        </button>
      </PageMessage>
    )
  }
  return (
    <PageMessage
      title={text.errorTitle}
      body={
        <>
          {text.errorBody}
          {digest ? (
            <span className="mt-1 block text-[13px]">
              {text.errorRef}: <span className="font-[family-name:var(--mono)]">{digest}</span>
            </span>
          ) : null}
        </>
      }
      standalone={standalone}
    >
      <button type="button" onClick={() => retry()} className={secondary}>
        {text.retry}
      </button>
      <Link href="/houses" className={linkButton}>
        {text.backToHouses}
      </Link>
    </PageMessage>
  )
}
