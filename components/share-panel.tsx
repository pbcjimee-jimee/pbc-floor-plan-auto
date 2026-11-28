'use client'

import { useId, useRef, useState, useSyncExternalStore, useTransition } from 'react'
import { createShare, reissueShare, revokeShare, setSharePrices, type ShareLink } from '@/lib/actions/shares'
import type { Result } from '@/lib/actions/types'
import { urlWithView } from '@/lib/houses/view'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'

// 집 화면의 공유 링크 패널(작업 7). HouseEditor의 sharePanel 자리에 들어간다.
// 상태: 링크 없음 / 켜짐. 켜져 있으면 링크 글자, 링크 복사, 지금 보는 화면으로 복사, 금액 표시, 링크 끄기, 새로 발급.
// - 링크의 기준 주소는 NEXT_PUBLIC_SITE_URL, 없으면 지금 창의 origin.
// - 복사 결과는 글자로 알린다(role="status"). 클립보드가 막혀 있으면 주소 칸을 선택해 직접 복사하게 한다.
// - 링크 끄기·새로 발급은 이전 주소가 바로 못 쓰게 되므로 확인을 거친다.

export type SharePanelText = {
  title: string
  intro: string
  stateLabel: string
  stateOff: string
  stateOn: string
  create: string
  creating: string
  created: string
  linkLabel: string
  copy: string
  copyView: string
  copyViewHint: string
  copied: string
  copiedView: string
  copyFailed: string
  viewLinkLabel: string
  prices: string
  pricesHint: string
  pricesOn: string
  pricesOff: string
  revoke: string
  revokeConfirm: string
  revoked: string
  reissue: string
  reissueConfirm: string
  reissued: string
  working: string
  failed: string
  unsavedNote: string
  loadFailed: string
}

type Notice = { kind: 'status'; message: string } | { kind: 'error'; message: string } | null

const noopSubscribe = () => () => {}

/** 기준 주소. 서버 렌더에서는 NEXT_PUBLIC_SITE_URL만 쓰고, 없으면 브라우저에서 origin을 채운다. */
function useSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, '') || ''
  const origin = useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => '',
  )
  return configured || origin
}

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const inputClass =
  'min-h-[44px] w-full min-w-0 rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-2 font-[family-name:var(--mono)] text-[13px] text-ink'

export function SharePanel({
  initial,
  initialError,
  text,
}: {
  /** 서버가 읽은 살아 있는 링크(없으면 null). */
  initial: ShareLink | null
  /** 서버에서 링크 상태를 읽지 못했으면 true. 만들기 버튼은 그대로 둔다(이미 있으면 그 링크를 돌려준다). */
  initialError?: boolean
  text: SharePanelText
}) {
  const { houseId, viewer, dirty } = useHouseEditor()
  const [share, setShare] = useState<ShareLink | null>(initial)
  const [notice, setNotice] = useState<Notice>(initialError ? { kind: 'error', message: text.loadFailed } : null)
  const [viewUrl, setViewUrl] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const linkRef = useRef<HTMLInputElement>(null)
  const viewLinkRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const origin = useSiteOrigin()

  const path = share ? `/s/${share.token}` : ''
  const link = share && origin ? `${origin}${path}` : path

  function run(action: () => Promise<Result<ShareLink | null>>, done: string) {
    setViewUrl(null)
    startTransition(async () => {
      try {
        const result = await action()
        if (result.ok) {
          setShare(result.data)
          setNotice({ kind: 'status', message: done })
        } else {
          setNotice({ kind: 'error', message: result.error.message })
        }
      } catch {
        setNotice({ kind: 'error', message: text.failed })
      }
    })
  }

  function create() {
    run(() => createShare(houseId), text.created)
  }

  function revoke() {
    if (!share || !window.confirm(text.revokeConfirm)) return
    const shareId = share.id
    run(async () => {
      const result = await revokeShare(shareId)
      return result.ok ? { ok: true, data: null } : result
    }, text.revoked)
  }

  function reissue() {
    if (!share || !window.confirm(text.reissueConfirm)) return
    run(() => reissueShare(houseId), text.reissued)
  }

  function togglePrices(show: boolean) {
    if (!share) return
    const shareId = share.id
    run(() => setSharePrices(shareId, show), show ? text.pricesOn : text.pricesOff)
  }

  async function copy(value: string, done: string, field: () => HTMLInputElement | null) {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard')
      await navigator.clipboard.writeText(value)
      setNotice({ kind: 'status', message: done })
    } catch {
      setNotice({ kind: 'error', message: text.copyFailed })
      // 주소 칸을 선택해 둔다(직접 Ctrl+C로 복사).
      requestAnimationFrame(() => {
        const input = field()
        input?.focus()
        input?.select()
      })
    }
  }

  function copyLink() {
    setViewUrl(null)
    void copy(link, text.copied, () => linkRef.current)
  }

  function copyView() {
    const view = viewer.current?.getView() ?? {}
    const url = `${origin}${urlWithView({ pathname: path, search: '', hash: '' }, view)}`
    setViewUrl(url)
    void copy(url, text.copiedView, () => viewLinkRef.current)
  }

  const titleId = `${id}-title`
  const linkId = `${id}-link`
  const viewLinkId = `${id}-view-link`
  const pricesHintId = `${id}-prices-hint`
  const viewHintId = `${id}-view-hint`

  return (
    // 접어 둔 채로 시작한다(천장고 수정과 같은 모양). 집 화면의 주인공인 3D와 물량이 위로 올라온다.
    // 상태(켜짐/꺼짐)는 접힌 줄에서도 보인다.
    <details aria-busy={pending} className="group rounded-[var(--r-panel)] border border-line bg-surface">
      <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-[16px] py-2 [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="text-deep transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <h2 id={titleId} className="m-0 text-[15px] font-semibold text-deep">
          {text.title}
        </h2>
        <span className="inline-flex items-center gap-[5px] text-[12px] font-semibold">
          <span className="sr-only">{text.stateLabel}: </span>
          <span
            className={
              'inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border px-[7px] py-[3px] leading-none ' +
              (share
                ? 'border-deep bg-[var(--surface-aside)] text-deep'
                : 'border-dashed border-[var(--line-control)] bg-[var(--surface-white)] text-muted')
            }
          >
            <Icon name={share ? 'check' : 'info'} size={13} />
            {share ? text.stateOn : text.stateOff}
          </span>
        </span>
      </summary>
      <div className="grid gap-3 border-t border-line px-[16px] pb-3 pt-3">
      <p className="m-0 min-w-0 text-[13px] text-muted">{text.intro}</p>

      {share ? (
        <div className="grid gap-3">
          <div className="grid gap-1">
            <label htmlFor={linkId} className="text-[12px] font-semibold text-muted">
              {text.linkLabel}
            </label>
            <input
              ref={linkRef}
              id={linkId}
              type="text"
              readOnly
              value={link}
              onFocus={(event) => event.currentTarget.select()}
              className={inputClass}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={copyLink} className={primary}>
              {text.copy}
            </button>
            <button type="button" onClick={copyView} aria-describedby={viewHintId} className={secondary}>
              {text.copyView}
            </button>
            <p id={viewHintId} className="m-0 min-w-0 flex-1 basis-[200px] text-[12px] text-muted">
              {text.copyViewHint}
            </p>
          </div>

          {viewUrl ? (
            <div className="grid gap-1">
              <label htmlFor={viewLinkId} className="text-[12px] font-semibold text-muted">
                {text.viewLinkLabel}
              </label>
              <input
                ref={viewLinkRef}
                id={viewLinkId}
                type="text"
                readOnly
                value={viewUrl}
                onFocus={(event) => event.currentTarget.select()}
                className={inputClass}
              />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-[9px] font-semibold text-ink has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55">
              <input
                type="checkbox"
                checked={share.showPrices}
                disabled={pending}
                onChange={(event) => togglePrices(event.currentTarget.checked)}
                aria-describedby={pricesHintId}
                className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
              />
              {text.prices}
            </label>
            <p id={pricesHintId} className="m-0 min-w-0 flex-1 basis-[220px] text-[12px] text-muted">
              {text.pricesHint}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button type="button" onClick={revoke} disabled={pending} className={secondary}>
              {text.revoke}
            </button>
            <button type="button" onClick={reissue} disabled={pending} className={secondary}>
              {text.reissue}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={create} disabled={pending} className={primary}>
            {pending ? text.creating : text.create}
          </button>
        </div>
      )}

      {dirty ? (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-[1.45]">
          <Icon name="info" size={16} className="mt-px text-deep" />
          <span>{text.unsavedNote}</span>
        </p>
      ) : null}

      <p role="status" className="m-0 min-h-[1lh] text-[13px]">
        {pending ? text.working : notice?.kind === 'status' ? notice.message : ''}
      </p>
      {notice?.kind === 'error' ? (
        <p
          role="alert"
          className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          <span>{notice.message}</span>
        </p>
      ) : null}
      </div>
    </details>
  )
}
