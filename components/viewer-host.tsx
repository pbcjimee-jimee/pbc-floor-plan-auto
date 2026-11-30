'use client'

import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import type { RenderModel } from '@/lib/generator/client'
import type { Estimate } from '@/lib/houses/estimate'
import { urlWithView, type ViewKey, type ViewState } from '@/lib/houses/view'
import type { Lang } from '@/lib/i18n'
import { Icon } from './icons'

// 뷰어(public/viewer/viewer.js의 mount)를 올리고 내리는 클라이언트 컴포넌트.
// 약속: 계획 문서 "뷰어(작업 4)". 앱에서는 chrome:false(머리글은 앱 것 하나), persist:'none'(단가는 DB에 저장).
// 공유 화면(작업 7)은 editable:false, chrome:true(뷰어 자체 머리글: 탭·언어·뷰 공유)로 쓴다. 이때 뷰어가 <main>을 그리므로
// 감싸는 요소는 랜드마크가 아닌 <div>다(main이 다른 랜드마크 안에 들어가지 않게).
// - 모델이 바뀌면 destroy 후 다시 mount 하고, 그때까지의 보기 상태(getView())를 이어 준다.
// - 언어가 바뀌면 다시 mount 하지 않고 setView({lang})만 부른다.
// - onView로 받은 보기 상태는 history.replaceState로 주소에만 반영한다(화면 이동 없음).

/** 뷰어에 넣는 견적 설정. 공유 화면에서 금액을 숨기면 rates 키가 없다. */
export type ViewerEstimate = Omit<Estimate, 'rates'> & { rates?: Estimate['rates'] }

export type ViewPatch = Partial<Record<ViewKey, string | boolean | number | null>>

/** 뷰어가 가서 보여 줄 위치(확인할 항목의 where에서 face를 뺀 것). 없는 층·방·창호는 뷰어가 무시한다. */
export type ViewerFocusTarget = { level?: number; room?: string; opening?: string }

export type ViewerHandle = {
  destroy(): void
  /** 모델 탭으로 바꾸고 그 층을 고른 뒤 창호 또는 방을 선택 상태로 만든다(4단계 작업 C). */
  focus(target: ViewerFocusTarget): void
  getView(): ViewState
  setEstimate(estimate: Estimate | null): void
  setView(patch: ViewPatch): void
}

type MountOptions = {
  view?: ViewState
  estimate?: ViewerEstimate
  editable?: boolean
  showPrices?: boolean
  persist?: 'local' | 'none'
  chrome?: boolean
  // 뷰어 안에서 단가·제외·옵션 항목·횟수·도포율·문짝 방식을 고치면 견적 설정 전체를 돌려준다.
  onEstimate?: (estimate: Estimate) => void
  onView?: (view: ViewState) => void
}

type ViewerModule = { mount(root: HTMLElement, model: RenderModel, opts: MountOptions): ViewerHandle }

export type ViewerHostText = { label: string; loading: string; failed: string; retry: string }

const VIEWER_JS = '/viewer/viewer.js'
const VIEWER_CSS = '/viewer/viewer.css'

// 모듈은 한 번만 불러온다. 실패하면 브라우저가 같은 주소의 실패를 기억하므로 다시 시도할 때는 주소를 바꾼다.
let viewerModule: Promise<ViewerModule> | null = null

function loadViewer(attempt: number): Promise<ViewerModule> {
  if (!viewerModule) {
    const url = attempt ? `${VIEWER_JS}?retry=${attempt}` : VIEWER_JS
    viewerModule = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then((mod: unknown) => {
      const mount = (mod as { mount?: unknown } | null)?.mount
      if (typeof mount !== 'function') throw new Error('viewer.js에 mount가 없습니다')
      return mod as ViewerModule
    })
    viewerModule.catch(() => {
      viewerModule = null
    })
  }
  return viewerModule
}

type Status = 'loading' | 'ready' | 'failed'

export function ViewerHost({
  model,
  estimate,
  view,
  lang,
  controllerRef,
  onEstimate,
  onView,
  text,
  editable = true,
  showPrices = true,
  chrome = false,
}: {
  model: RenderModel
  /** 지금 견적 설정. 처음 mount와 다시 mount 할 때 넣는다. 이미 올라간 뷰어에 바꿔 넣을 때는 controllerRef의 setEstimate를 쓴다. */
  estimate: ViewerEstimate
  /** 처음 보기 상태(주소의 쿼리). lang은 앱의 언어가 이긴다. */
  view: ViewState
  lang: Lang
  controllerRef?: RefObject<ViewerHandle | null>
  onEstimate?: (estimate: Estimate) => void
  onView?: (view: ViewState) => void
  text: ViewerHostText
  /** false면 견적서의 단가·제외·옵션 항목을 고칠 수 없다(공유 화면). 기본 true. */
  editable?: boolean
  /** false면 단가 입력·금액·소계를 그리지 않는다. 기본 true. */
  showPrices?: boolean
  /** true면 뷰어 자체 머리글(탭·언어·뷰 공유)과 <main>을 그린다(공유 화면). 기본 false. */
  chrome?: boolean
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef<ViewerHandle | null>(null)
  // 다시 mount 할 때 이어 줄 보기 상태와 견적 설정.
  const viewRef = useRef<ViewState>(view)
  const estimateRef = useRef<ViewerEstimate>(estimate)
  const [status, setStatus] = useState<Status>('loading')
  const [attempt, setAttempt] = useState(0)

  const handleView = useEffectEvent((next: ViewState) => {
    viewRef.current = next
    window.history.replaceState(null, '', urlWithView(window.location, next))
    onView?.(next)
  })
  const handleEstimate = useEffectEvent((next: Estimate) => {
    estimateRef.current = next
    onEstimate?.(next)
  })
  const mountOptions = useEffectEvent(
    (): MountOptions => ({
      view: { ...viewRef.current, lang },
      estimate: estimateRef.current,
      editable,
      showPrices,
      persist: 'none',
      chrome,
      onView: (next) => handleView(next),
      onEstimate: (next) => handleEstimate(next),
    }),
  )
  const publish = useEffectEvent((handle: ViewerHandle | null) => {
    if (controllerRef) controllerRef.current = handle
  })

  useEffect(() => {
    let cancelled = false
    let handle: ViewerHandle | null = null
    loadViewer(attempt).then(
      (mod) => {
        const root = rootRef.current
        if (cancelled || !root) return
        try {
          handle = mod.mount(root, model, mountOptions())
        } catch {
          root.replaceChildren()
          setStatus('failed')
          return
        }
        handleRef.current = handle
        publish(handle)
        setStatus('ready')
      },
      () => {
        if (!cancelled) setStatus('failed')
      },
    )
    return () => {
      cancelled = true
      if (!handle) return
      viewRef.current = handle.getView()
      handle.destroy()
      if (handleRef.current === handle) {
        handleRef.current = null
        publish(null)
      }
    }
  }, [model, attempt])

  // 다시 mount 할 때 쓸 견적 설정은 언제나 부모의 지금 값이다.
  useEffect(() => {
    estimateRef.current = estimate
  }, [estimate])

  // 머리글의 언어 버튼으로 바뀐 언어를 뷰어에 알린다(다시 mount 하지 않는다).
  useEffect(() => {
    handleRef.current?.setView({ lang })
  }, [lang])

  function retry() {
    setStatus('loading')
    setAttempt((n) => n + 1)
  }

  // chrome이면 뷰어가 머리글·<main>을 그리므로 랜드마크가 아닌 div로 감싼다.
  const Wrapper = chrome ? 'div' : 'section'
  return (
    <Wrapper aria-label={chrome ? undefined : text.label} aria-busy={status === 'loading'}>
      {/* React 19가 <head>로 옮기고 한 번만 싣는다. */}
      <link rel="stylesheet" href={VIEWER_CSS} precedence="default" />
      {status === 'loading' ? (
        <p role="status" className="m-0 px-[clamp(16px,3.4vw,64px)] py-10 text-center text-muted max-[950px]:px-[18px]">
          {text.loading}
        </p>
      ) : null}
      {status === 'failed' ? (
        <div
          role="alert"
          className="mx-auto my-8 flex max-w-[640px] flex-wrap items-center gap-3 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-4 max-[735px]:mx-[18px]"
        >
          <Icon name="alert" size={18} className="text-[var(--invalid)]" />
          <p className="m-0 min-w-0 flex-1 basis-[240px]">{text.failed}</p>
          <button
            type="button"
            onClick={retry}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[15px] font-semibold hover:brightness-[.92] active:translate-y-px"
          >
            {text.retry}
          </button>
        </div>
      ) : null}
      {/* 이 div의 안쪽은 뷰어가 그린다(React는 건드리지 않는다). */}
      <div ref={rootRef} hidden={status === 'failed'} />
    </Wrapper>
  )
}
