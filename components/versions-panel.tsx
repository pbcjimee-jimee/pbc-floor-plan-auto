'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { getHouse } from '@/lib/actions/houses'
import { fail, type Result } from '@/lib/actions/types'
import { listVersions, restoreVersion } from '@/lib/actions/versions'
import { MAX_VERSIONS } from '@/lib/houses/versions'
import type { Lang } from '@/lib/i18n'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'
import {
  chipText,
  describeRow,
  focusAfterRestore,
  joinNotice,
  panelView,
  restoredMessage,
  versionRows,
  type VersionRow,
  type VersionsList,
  type VersionsText,
} from './versions-panel-state'

// 집 화면의 저장 기록 패널(5단계 묶음 6). HouseEditor의 versionsPanel 자리(공유 링크 아래)에 들어간다.
// - 접어 둔 채로 시작한다. 처음 펼칠 때와 저장이 성공할 때마다(saveSeq) listVersions로 목록을 읽는다.
// - 맨 위 줄이 지금 집의 상태("지금")이고, 다른 줄마다 "이 저장본으로 되돌리기" 버튼이 있다.
// - 되돌리기는 <dialog>(모달)에서 한 번 더 묻는다. 처음 포커스는 창 제목, 닫으면 누른 버튼으로 돌아간다.
//   되돌리는 중에는 버튼을 잠그고 Esc로 닫지 않는다. 실패하면 창 안에 이유를 보이고 닫지 않는다.
// - 되돌리면 서버에서 집을 다시 읽어(getHouse) 편집 상태를 통째로 바꾼다(replaceHouse). 저장 버튼은 꺼진다.
// - 결과는 글자로 알린다(role="status" / role="alert"). 저장한 사람(이메일)은 React가 글자 그대로 그린다.

type Loaded = { key: string; result: Result<VersionsList> }
type Notice = { kind: 'status' | 'error'; message: string } | null
// 다음 그리기 뒤 포커스를 줄 곳: 실패 뒤 창의 되돌리기 버튼, 또는 되돌린 뒤(목록을 다시 읽은 다음) 누른 버튼·패널 제목.
type PendingFocus = { kind: 'confirm' } | { kind: 'restored'; openerId: string } | null

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const chip = 'inline-flex items-center rounded-[var(--r-chip)] border border-line px-[6px] py-[2px] text-[11px] font-semibold leading-none text-muted'

export function VersionsPanel({ lang, text }: { lang: Lang; text: VersionsText }) {
  const { houseId, dirty, saving, saveSeq, replaceHouse, setRestoring } = useHouseEditor()
  const [opened, setOpened] = useState(false)
  const [reload, setReload] = useState(0)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [target, setTarget] = useState<VersionRow | null>(null)
  // 창 안에 보일 되돌리기 오류 글. null이면 오류 없음.
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  const [pending, startTransition] = useTransition()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const dialogTitleRef = useRef<HTMLHeadingElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const summaryRef = useRef<HTMLElement>(null)
  const pendingFocus = useRef<PendingFocus>(null)
  const id = useId()
  const titleId = `${id}-title`
  const dialogTitleId = `${id}-dialog-title`
  const dialogBodyId = `${id}-dialog-body`
  const restoreButtonId = (versionId: string) => `${id}-restore-${versionId}`

  // 이 키가 바뀌면 다시 읽는다(저장 성공, 다시 시도, 되돌린 뒤). 받은 결과의 키가 다르면 읽는 중이다.
  const requestKey = `${houseId}:${saveSeq}:${reload}`
  const busy = opened && loaded?.key !== requestKey

  useEffect(() => {
    if (!opened) return
    let cancelled = false
    listVersions(houseId).then(
      (result) => {
        if (!cancelled) setLoaded({ key: requestKey, result })
      },
      () => {
        // 통신이 끊긴 경우: 덧붙일 이유 없이 "불러오지 못했습니다"만 보인다.
        if (!cancelled) setLoaded({ key: requestKey, result: fail('internal', '') })
      },
    )
    return () => {
      cancelled = true
    }
  }, [opened, requestKey, houseId])

  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-AU' : 'ko-KR', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Australia/Sydney' })
  const view = panelView(loaded?.result ?? null)
  const rows = view.kind === 'list' ? versionRows(view.versions, text, (iso) => date.format(new Date(iso)), view.recorded) : []
  // 다시 읽는 동안: 목록이 있으면 그대로 보이며 버튼만 잠그고, 없으면(실패·빈 상태 뒤) 읽는 중을 보인다.
  const shown = busy && view.kind !== 'list' ? ({ kind: 'loading' } as const) : view
  const chipLabel = chipText(view, text)
  const locked = pending || busy || saving

  useEffect(() => {
    const want = pendingFocus.current
    if (!want || pending) return
    if (want.kind === 'confirm') {
      // 되돌리는 동안 꺼졌던 버튼이 다시 켜진 뒤에 포커스를 준다.
      const button = confirmRef.current
      if (!button || button.disabled || !dialogRef.current?.open) return
      pendingFocus.current = null
      button.focus()
      return
    }
    if (busy) return
    pendingFocus.current = null
    const button = focusAfterRestore(want.openerId, rows) === 'opener' ? document.getElementById(restoreButtonId(want.openerId)) : null
    if (button instanceof HTMLButtonElement && !button.disabled) button.focus()
    else summaryRef.current?.focus()
  })

  function openDialog(row: VersionRow) {
    setTarget(row)
    setDialogError(null)
    dialogRef.current?.showModal()
    dialogTitleRef.current?.focus()
  }

  function closeDialog() {
    dialogRef.current?.close()
  }

  // 창이 닫힌 뒤(버튼·Esc 모두): 되돌리지 않았으면 누른 버튼으로 포커스를 돌려준다.
  function onDialogClose() {
    if (pendingFocus.current?.kind === 'restored' || !target) return
    pendingFocus.current = null
    document.getElementById(restoreButtonId(target.id))?.focus()
  }

  function showError(message: string) {
    if (dialogRef.current?.open) {
      setDialogError(message)
      pendingFocus.current = { kind: 'confirm' }
    } else {
      // 되돌리는 중에 창이 닫혔으면(Esc를 거듭 누름) 패널에 알린다.
      setNotice({ kind: 'error', message })
    }
  }

  function confirm() {
    const row = target
    if (!row) return
    setDialogError(null)
    setNotice(null)
    // 되돌리는 동안 집 화면의 저장·상태 버튼을 잠근다(창이 Esc로 닫혀도 저장이 겹치지 않게).
    setRestoring(true)
    startTransition(async () => {
      try {
        let result: Awaited<ReturnType<typeof restoreVersion>>
        try {
          result = await restoreVersion(houseId, row.id)
        } catch {
          // 서버 응답을 받지 못했다. 서버에서는 끝났을 수 있으므로 단정하지 않고 목록을 다시 읽는다.
          showError(text.unconfirmed)
          setReload((n) => n + 1)
          return
        }
        if (!result.ok) {
          // 서버가 실패를 돌려줬으면 집은 바뀌지 않았다.
          showError(joinNotice(text.failed, result.error.message))
          return
        }
        // 집은 이미 되돌려졌다. 편집 상태를 서버 값으로 바꾼다(못 읽으면 새로 고치라고 알린다).
        const detail = await getHouse(houseId).catch(() => null)
        if (detail?.ok) replaceHouse(detail.data)
        setNotice(
          detail?.ok
            ? { kind: 'status', message: restoredMessage(text, row.when, result.data.historySaved) }
            : { kind: 'error', message: text.reloadFailed },
        )
        pendingFocus.current = { kind: 'restored', openerId: row.id }
        setReload((n) => n + 1)
        closeDialog()
      } finally {
        setRestoring(false)
      }
    })
  }

  return (
    <>
      <details
        aria-busy={busy || pending}
        onToggle={(event) => {
          if (event.currentTarget.open) setOpened(true)
        }}
        className="group rounded-[var(--r-panel)] border border-line bg-surface"
      >
        <summary
          ref={summaryRef}
          className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-[16px] py-2 [&::-webkit-details-marker]:hidden"
        >
          <Icon name="arrow" size={15} className="text-deep transition-transform group-open:rotate-90 motion-reduce:transition-none" />
          <h2 id={titleId} className="m-0 text-[15px] font-semibold text-deep">
            {text.title}
          </h2>
          {chipLabel ? (
            <span
              className={
                'inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border px-[7px] py-[3px] text-[12px] font-semibold leading-none ' +
                (view.kind === 'list'
                  ? 'border-deep bg-[var(--surface-aside)] text-deep'
                  : 'border-dashed border-[var(--line-control)] bg-[var(--surface-white)] text-muted')
              }
            >
              {chipLabel}
            </span>
          ) : null}
        </summary>

        <div className="grid gap-3 border-t border-line px-[16px] pb-3 pt-3">
          <p className="m-0 min-w-0 text-[13px] text-muted">{text.intro.replace('{n}', String(MAX_VERSIONS))}</p>

          {shown.kind === 'loading' ? (
            // 화면 읽기에는 아래 상태 알림 영역이 "불러오는 중"을 알린다(두 번 읽지 않게 여기는 숨긴다).
            <p aria-hidden="true" className="m-0 flex items-center gap-2 text-[14px] text-muted">
              <Icon name="clock" size={16} />
              {text.loading}
            </p>
          ) : shown.kind === 'failed' ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <p role="alert" className="m-0 flex min-w-0 flex-1 basis-[220px] items-start gap-2 text-[14px]">
                <Icon name="alert" size={16} className="mt-[2px] shrink-0 text-[var(--invalid)]" />
                <span>
                  <span className="font-semibold">{text.loadFailed}</span> {shown.message}
                </span>
              </p>
              <button type="button" onClick={() => setReload((n) => n + 1)} className={secondary}>
                {text.retry}
              </button>
            </div>
          ) : shown.kind === 'unavailable' ? (
            <p className="m-0 flex items-start gap-2 text-[14px] text-muted">
              <Icon name="info" size={16} className="mt-[2px] shrink-0" />
              {text.unavailable}
            </p>
          ) : shown.kind === 'empty' ? (
            <p className="m-0 text-[14px] text-muted">{text.empty}</p>
          ) : (
            <>
              {shown.recorded ? null : (
                <p className="m-0 flex items-start gap-2 text-[13px]">
                  <Icon name="info" size={16} className="mt-px shrink-0 text-deep" />
                  {text.notRecorded}
                </p>
              )}
              <ul aria-label={text.listLabel} className="m-0 grid list-none gap-2 p-0">
                {rows.map((row) => (
                  <li
                    key={row.id}
                    className={
                      'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--r-chip)] border px-[12px] py-[10px] ' +
                      (row.current ? 'border-deep bg-[var(--surface-aside)]' : 'border-line bg-[var(--surface-white)]')
                    }
                  >
                    <div className="grid min-w-0 flex-1 basis-[220px] gap-1">
                      <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px]">
                        {/* 날짜 글자는 서버와 브라우저의 로케일 자료가 조금 다를 수 있다. */}
                        <time dateTime={row.createdAt} className="font-semibold text-ink" suppressHydrationWarning>
                          {row.when}
                        </time>
                        {row.current ? (
                          <span className="inline-flex items-center gap-[4px] rounded-[var(--r-chip)] border border-deep bg-[var(--surface-white)] px-[6px] py-[2px] text-[11px] font-semibold leading-none text-deep">
                            <Icon name="check" size={12} />
                            {text.current}
                          </span>
                        ) : null}
                      </p>
                      {row.author ? <p className="m-0 min-w-0 break-all text-[12px] text-muted">{row.author}</p> : null}
                      <p className="m-0 flex flex-wrap items-center gap-[6px]">
                        <span className={chip}>{row.statusLabel}</span>
                        <span className={chip}>{row.kindLabel}</span>
                        {row.restoredFromLabel ? <span className="text-[12px] text-muted">{row.restoredFromLabel}</span> : null}
                        {row.scopeLabel ? <span className={chip}>{row.scopeLabel}</span> : null}
                      </p>
                    </div>
                    {row.restorable ? (
                      <button
                        id={restoreButtonId(row.id)}
                        type="button"
                        onClick={() => openDialog(row)}
                        disabled={locked}
                        className={`${secondary} max-[430px]:w-full`}
                      >
                        <Icon name="back" size={15} />
                        {text.restore}
                        <span className="sr-only">: {row.when}</span>
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          )}

          {/* 결과는 글자로 알린다(색만으로 전하지 않는다). */}
          <p role="status" className="m-0 min-h-[20px] text-[13px] text-muted">
            {shown.kind === 'loading' ? <span className="sr-only">{text.loading}</span> : notice?.kind === 'status' ? notice.message : ''}
          </p>
          {notice?.kind === 'error' ? (
            <p role="alert" className="m-0 flex items-start gap-2 text-[13px]">
              <Icon name="alert" size={16} className="mt-px shrink-0 text-[var(--invalid)]" />
              {notice.message}
            </p>
          ) : null}
        </div>
      </details>

      {/* 창은 패널 밖에 둔다(접힌 <details> 안의 요소는 그려지지 않는다). */}
      <dialog
        ref={dialogRef}
        aria-labelledby={dialogTitleId}
        aria-describedby={dialogBodyId}
        onClose={onDialogClose}
        // 되돌리는 중에는 Esc로 닫지 않는다(결과를 놓치지 않게).
        onCancel={(event) => {
          if (pending) event.preventDefault()
        }}
        className="m-auto w-[min(520px,calc(100vw-24px))] rounded-[var(--r-panel)] border border-line bg-surface p-0 text-left text-ink backdrop:bg-black/40"
      >
        <div className="grid gap-3 px-[18px] py-[18px]">
          <h2 ref={dialogTitleRef} id={dialogTitleId} tabIndex={-1} className="m-0 text-[18px] font-semibold text-deep">
            {text.dialogTitle}
          </h2>
          <div id={dialogBodyId} className="grid gap-2">
            {target ? (
              <p className="m-0 break-words">
                <span className="text-[12px] font-semibold text-muted">{text.dialogTarget}: </span>
                <strong>{target.when}</strong>
                <span className="break-all"> · {describeRow(target).slice(1).join(' · ')}</span>
              </p>
            ) : null}
            <p className="m-0 text-[14px]">{text.dialogKeep}</p>
            {dirty ? (
              <p className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[14px] font-semibold">
                <Icon name="alert" size={18} className="mt-px shrink-0 text-[var(--invalid)]" />
                {text.dialogDirty}
              </p>
            ) : null}
          </div>
          <p role="status" className="m-0 min-h-[20px] text-[14px]">
            {pending ? text.working : ''}
          </p>
          {dialogError !== null ? (
            <p role="alert" className="m-0 flex items-start gap-2 text-[14px]">
              <Icon name="alert" size={16} className="mt-[2px] shrink-0 text-[var(--invalid)]" />
              <span>{dialogError}</span>
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={closeDialog} disabled={pending} className={secondary}>
              {text.cancel}
            </button>
            <button ref={confirmRef} type="button" onClick={confirm} disabled={pending} className={primary}>
              <Icon name="back" size={15} />
              {pending ? text.working : text.confirm}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
