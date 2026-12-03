'use client'

import Link from 'next/link'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type RefObject,
} from 'react'
import { saveHouse } from '@/lib/actions/houses'
import type { RenderModel } from '@/lib/generator/client'
import type { Estimate } from '@/lib/houses/estimate'
import type { Review } from '@/lib/houses/review'
import type { Sheet } from '@/lib/houses/sheets'
import type { ViewState } from '@/lib/houses/view'
import type { Lang } from '@/lib/i18n'
import type { HouseStatus, Json } from '@/lib/supabase/database.types'
import { Icon } from './icons'
import { StatusBadge } from './status-badge'
import { ViewerHost, type ViewerHandle, type ViewerHostText } from './viewer-host'

// 집 화면의 틀: 집 줄(목록으로, 제목, 상태, 탭, 저장) + 패널 자리 + 뷰어.
// 패널 자리(위에서부터): scopePanel(도장 범위, 2026-12-04) → reviewPanel(확인할 항목) → notesPanel(내부 메모) → sharePanel(공유 링크) → editPanel(천장고 수정) →
// sourcePanel(방·개구부 수정, 4단계 작업 E) → overlayPanel(도면 겹쳐 보기, 4단계 작업 E).
// 각 자리에는 클라이언트 컴포넌트를 넣고, 편집 상태가 필요하면 useHouseEditor()로 읽고 바꾼다.
// 확인 표시(review.resolved)도 편집 상태다: 바꾸면 저장 버튼이 켜지고, 저장할 때 resolved id 목록만 보낸다.

export type HouseEditorText = {
  back: string
  backLabel: string
  barLabel: string
  statusLabel: string
  statusDraft: string
  statusConfirmed: string
  tabsLabel: string
  tabModel: string
  tabQuote: string
  save: string
  saving: string
  saved: string
  unsaved: string
  confirm: string
  revert: string
  saveFailed: string
  leaveConfirm: string
  /** 초안을 확인 완료로 저장할 때 남은 항목이 있으면 묻는 글. {n}에 남은 수가 들어간다. */
  confirmRemaining: string
}

export type EditableHouse = {
  id: string
  title: string
  locality: string | null
  status: HouseStatus
  source: Json
  model: RenderModel
  estimate: Estimate
  review: Review
  sheets: Sheet[]
}

export type HouseEditorContextValue = {
  houseId: string
  status: HouseStatus
  source: Json
  model: RenderModel
  estimate: Estimate
  /** 확인할 항목. items는 서버에 저장된 것, resolved는 지금 화면의 확인 표시(저장 전 포함). */
  review: Review
  /** 도면 장 목록(getHouse가 준 것, 이 화면에서는 바꾸지 않는다). */
  sheets: Sheet[]
  dirty: boolean
  /** 뷰어 핸들(setView·getView·focus 등). 뷰어가 올라가기 전과 다시 올리는 동안에는 null. */
  viewer: RefObject<ViewerHandle | null>
  /** 뷰어를 감싼 요소. 패널에서 뷰어로 스크롤할 때 쓴다. */
  viewerBox: RefObject<HTMLDivElement | null>
  /** 항목 하나의 확인 표시를 바꾼다(없는 id는 무시). */
  setResolved(id: string, done: boolean): void
  /** 도장 설정(범위·제외·옵션 항목)을 바꾼다. 뷰어에도 넣는다(뷰어 안에서 바뀐 것은 자동으로 들어온다). */
  updateEstimate(estimate: Estimate): void
  /** 고친 집 원본과 previewModel로 만든 모델을 함께 바꾼다. 뷰어는 보기 상태를 이어 다시 올라간다. */
  updateSource(source: Json, model: RenderModel): void
}

const HouseEditorContext = createContext<HouseEditorContextValue | null>(null)

/** editPanel·sharePanel 안의 컴포넌트가 편집 상태를 읽고 바꾼다. */
export function useHouseEditor(): HouseEditorContextValue {
  const value = useContext(HouseEditorContext)
  if (!value) throw new Error('useHouseEditor는 HouseEditor 안에서만 쓸 수 있습니다')
  return value
}

// 도장 설정 비교용 글자. 키 순서를 맞추고 비운 칸(null)은 없는 것과 같게 본다.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([, item]) => item !== null && item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    )
  })
}

// 확인 표시 비교용 글자(id 순서와 무관).
function resolvedKey(resolved: Record<string, true>): string {
  return Object.keys(resolved).sort().join('\n')
}

type SaveState = { kind: 'idle' } | { kind: 'saved' } | { kind: 'error'; message: string }

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'

export function HouseEditor({
  house,
  view,
  lang,
  text,
  viewerText,
  scopePanel,
  reviewPanel,
  notesPanel,
  editPanel,
  sharePanel,
  sourcePanel,
  overlayPanel,
}: {
  house: EditableHouse
  view: ViewState
  lang: Lang
  text: HouseEditorText
  viewerText: ViewerHostText
  /** 천장고 수정 패널(도장 제외·옵션 항목은 뷰어 안). */
  editPanel?: ReactNode
  /** 작업 7: 공유 링크 패널. */
  sharePanel?: ReactNode
  /** 도장 범위 패널(계획 2026-12-04 작업 4). 맨 위에 놓는다. */
  scopePanel?: ReactNode
  /** 4단계 작업 C: 확인할 항목 패널. */
  reviewPanel?: ReactNode
  /** 5단계 작업 6: 내부 메모 패널(공유 화면에는 없다). */
  notesPanel?: ReactNode
  /** 4단계 작업 E: 방·개구부·외벽 마감 수정 패널(지금은 비어 있다). */
  sourcePanel?: ReactNode
  /** 4단계 작업 E: 도면 겹쳐 보기 패널(지금은 비어 있다). */
  overlayPanel?: ReactNode
}) {
  // 서버가 다시 그려 보내는 props(언어 전환·저장 뒤)로 편집 중인 값과 뷰어를 덮지 않게 처음 값만 쓴다.
  const [model, setModel] = useState(house.model)
  const [source, setSource] = useState(house.source)
  const [estimate, setEstimate] = useState(house.estimate)
  const [status, setStatus] = useState(house.status)
  const [savedKey, setSavedKey] = useState(() => canonical(house.estimate))
  const [resolved, setResolvedMap] = useState(house.review.resolved)
  const [savedResolved, setSavedResolved] = useState(() => resolvedKey(house.review.resolved))
  const [sourceDirty, setSourceDirty] = useState(false)
  const [tab, setTab] = useState<'model' | 'quote'>(view.tab === 'quote' ? 'quote' : 'model')
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' })
  const [saving, startSaving] = useTransition()
  const viewerRef = useRef<ViewerHandle | null>(null)
  const viewerBoxRef = useRef<HTMLDivElement | null>(null)
  // 저장하는 동안 원본이 또 바뀌었는지 알기 위한 번호.
  const sourceVersion = useRef(0)

  const reviewItems = house.review.items
  const review = useMemo<Review>(() => ({ items: reviewItems, resolved }), [reviewItems, resolved])
  const remaining = reviewItems.filter((item) => !resolved[item.id]).length
  const dirty = sourceDirty || canonical(estimate) !== savedKey || resolvedKey(resolved) !== savedResolved

  const setResolved = useCallback(
    (id: string, done: boolean) => {
      if (!reviewItems.some((item) => item.id === id)) return
      setResolvedMap((current) => {
        if (!!current[id] === done) return current
        const next = { ...current }
        if (done) next[id] = true
        else delete next[id]
        return next
      })
      setSaveState({ kind: 'idle' })
    },
    [reviewItems],
  )

  const updateEstimate = useCallback((next: Estimate) => {
    setEstimate(next)
    viewerRef.current?.setEstimate(next)
  }, [])
  const updateSource = useCallback((nextSource: Json, nextModel: RenderModel) => {
    sourceVersion.current += 1
    setSource(nextSource)
    setModel(nextModel)
    setSourceDirty(true)
  }, [])

  const handleViewerEstimate = useCallback((next: Estimate) => {
    setEstimate(next)
    setSaveState({ kind: 'idle' })
  }, [])
  const handleViewerView = useCallback((next: ViewState) => {
    setTab(next.tab === 'quote' ? 'quote' : 'model')
  }, [])

  // 저장하지 않고 떠날 때: 창을 닫거나 새로 고치면 브라우저 기본 확인, 앱 안의 링크를 누르면 확인 창.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(anchor instanceof HTMLAnchorElement) || anchor.target === '_blank' || anchor.hasAttribute('download')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return
      if (!window.confirm(text.leaveConfirm)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty, text.leaveConfirm])

  function save(nextStatus: HouseStatus) {
    // 초안을 확인 완료로 바꿀 때 남은 항목이 있으면 한 번 더 묻는다(그래도 저장할 수 있다).
    if (
      nextStatus === 'confirmed' &&
      status !== 'confirmed' &&
      remaining > 0 &&
      !window.confirm(text.confirmRemaining.replace('{n}', String(remaining)))
    )
      return
    // 항목이 있는 집만 확인 표시를 보낸다(서버는 항목 문구를 받지 않고 저장된 것을 쓴다).
    const sentResolved = Object.keys(resolved)
    const sent = {
      source,
      estimate,
      status: nextStatus,
      ...(reviewItems.length ? { resolved: sentResolved } : {}),
    }
    const version = sourceVersion.current
    startSaving(async () => {
      try {
        const result = await saveHouse(house.id, sent)
        if (result.ok) {
          setSavedKey(canonical(sent.estimate))
          setSavedResolved(resolvedKey(Object.fromEntries(sentResolved.map((id) => [id, true] as const))))
          setStatus(result.data.status)
          if (sourceVersion.current === version) setSourceDirty(false)
          setSaveState({ kind: 'saved' })
        } else {
          setSaveState({ kind: 'error', message: result.error.message })
        }
      } catch {
        setSaveState({ kind: 'error', message: text.saveFailed })
      }
    })
  }

  function chooseTab(next: 'model' | 'quote') {
    setTab(next)
    viewerRef.current?.setView({ tab: next })
  }

  const context = useMemo<HouseEditorContextValue>(
    () => ({
      houseId: house.id,
      status,
      source,
      model,
      estimate,
      review,
      sheets: house.sheets,
      dirty,
      viewer: viewerRef,
      viewerBox: viewerBoxRef,
      setResolved,
      updateEstimate,
      updateSource,
    }),
    [house.id, status, source, model, estimate, review, house.sheets, dirty, setResolved, updateEstimate, updateSource],
  )

  const statusText = saving ? text.saving : saveState.kind === 'saved' && !dirty ? text.saved : dirty ? text.unsaved : ''
  const statusLabel = status === 'confirmed' ? text.statusConfirmed : text.statusDraft

  return (
    <HouseEditorContext.Provider value={context}>
      <div className="border-b border-line bg-surface">
        <div
          role="group"
          aria-label={text.barLabel}
          className="mx-auto flex w-full max-w-[1560px] flex-wrap items-center gap-x-4 gap-y-2 px-[clamp(16px,3.4vw,64px)] py-2 max-[950px]:px-[18px] max-[430px]:gap-x-2 max-[430px]:px-[10px]"
        >
          <Link
            href="/houses"
            aria-label={text.backLabel}
            className="inline-flex min-h-[44px] min-w-[44px] items-center gap-[6px] rounded-[var(--r-control)] px-[6px] font-semibold text-deep no-underline hover:brightness-[.92]"
          >
            <Icon name="back" />
            <span className="max-[430px]:sr-only">{text.back}</span>
          </Link>

          <p className="m-0 flex min-w-0 flex-1 basis-[180px] items-center gap-2">
            <span className="truncate font-semibold" title={house.title}>
              {house.title}
            </span>
            <span className="sr-only">{text.statusLabel}: </span>
            <StatusBadge status={status} label={statusLabel} />
          </p>

          <div role="group" aria-label={text.tabsLabel} className="flex rounded-[var(--r-button)] bg-[var(--surface-segment)] p-[3px]">
            {(
              [
                ['model', 'cube', text.tabModel],
                ['quote', 'list', text.tabQuote],
              ] as const
            ).map(([key, icon, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                onClick={() => chooseTab(key)}
                className={
                  'inline-flex min-h-[44px] items-center gap-[6px] rounded-[var(--r-chip)] px-[12px] text-[13px] font-semibold max-[430px]:px-[9px] ' +
                  (tab === key
                    ? 'bg-[var(--surface-white)] text-deep shadow-[var(--shadow-on)] underline decoration-2 underline-offset-[5px]'
                    : 'text-muted hover:text-deep')
                }
              >
                <Icon name={icon} size={15} />
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 max-[735px]:w-full max-[735px]:justify-end">
            <p role="status" className="m-0 min-h-[1lh] text-[12px] text-muted max-[735px]:mr-auto">
              {statusText}
            </p>
            <button
              type="button"
              onClick={() => save(status)}
              disabled={!dirty || saving}
              className={`${buttonBase} bg-deep text-[var(--on-deep)]`}
            >
              {saving ? text.saving : text.save}
            </button>
            <button
              type="button"
              onClick={() => save(status === 'confirmed' ? 'draft' : 'confirmed')}
              disabled={saving}
              className={`${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`}
            >
              <Icon name={status === 'confirmed' ? 'draft' : 'check'} size={15} />
              {status === 'confirmed' ? text.revert : text.confirm}
            </button>
          </div>
        </div>

        {saveState.kind === 'error' ? (
          <div className="mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] pb-2 max-[950px]:px-[18px] max-[430px]:px-[10px]">
            <p
              role="alert"
              className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
            >
              <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
              <span>
                <span className="font-semibold">{text.saveFailed}</span> {saveState.message}
              </span>
            </p>
          </div>
        ) : null}
      </div>

      {scopePanel || reviewPanel || notesPanel || sharePanel || editPanel || sourcePanel || overlayPanel ? (
        <div className="mx-auto grid w-full max-w-[1560px] gap-3 px-[clamp(16px,3.4vw,64px)] pt-3 max-[950px]:px-[18px] max-[430px]:px-[10px]">
          {scopePanel}
          {reviewPanel}
          {notesPanel}
          {sharePanel}
          {editPanel}
          {sourcePanel}
          {overlayPanel}
        </div>
      ) : null}

      <div ref={viewerBoxRef} className="scroll-mt-2">
        <ViewerHost
          model={model}
          estimate={estimate}
          view={view}
          lang={lang}
          controllerRef={viewerRef}
          onEstimate={handleViewerEstimate}
          onView={handleViewerView}
          text={viewerText}
        />
      </div>
    </HouseEditorContext.Provider>
  )
}
