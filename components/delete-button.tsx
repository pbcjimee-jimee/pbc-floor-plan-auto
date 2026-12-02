'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { deleteAnalysis, deleteHouse } from '@/lib/actions/delete'
import { Icon } from './icons'

// 집 목록의 삭제 버튼과 확인 창(5단계 작업 3). 관리자에게만 그린다(서버도 역할을 다시 확인한다).
// - 되돌릴 수 없으므로 <dialog>(모달)에서 대상 이름과 함께 지워지는 것을 보여 주고 한 번 더 묻는다.
//   showModal()이 포커스를 창 안에 가두고 Esc로 닫는다. 지우는 중에는 닫히지 않게 한다.
// - 결과(지웠음 / Anthropic 쪽은 못 지웠음 / 실패)는 창 안에 글자로 알린다. 닫으면 목록을 새로 읽는다.
// - 지우는 동안 버튼이 꺼지면서 포커스를 잃으므로, 끝나면 닫기 버튼(성공)이나 지우기 버튼(실패)으로 포커스를 옮긴다.
// - 지운 줄의 버튼은 사라지므로, 닫은 뒤 포커스는 페이지 제목(h1)으로 옮긴다.
// 이름(name)은 고객 PDF나 도면에서 온 글자일 수 있다. React가 글자 그대로 그린다.

export type DeleteButtonText = {
  button: string
  title: string
  intro: string
  items: string[]
  target: string
  cancel: string
  confirm: string
  working: string
  done: string
  doneSkipped: string
  close: string
  failed: string
}

type State = { kind: 'ask' } | { kind: 'done'; message: string } | { kind: 'error'; message: string }

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] px-[12px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const danger = `${buttonBase} border border-[var(--invalid)] bg-[var(--surface-white)] text-[var(--invalid)]`

export function DeleteButton({ kind, id, name, text }: { kind: 'house' | 'analysis'; id: string; name: string; text: DeleteButtonText }) {
  const router = useRouter()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [state, setState] = useState<State>({ kind: 'ask' })
  const [pending, startTransition] = useTransition()
  const titleId = useId()
  const bodyId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (state.kind === 'error') confirmRef.current?.focus()
    if (state.kind !== 'done') return
    // 지우는 중에 창이 닫혔으면(Esc를 거듭 누름) 결과를 보일 곳이 없다. 목록을 새로 읽어 지운 줄을 없앤다.
    if (dialogRef.current?.open) closeRef.current?.focus()
    else router.refresh()
  }, [state, router])

  function open() {
    setState({ kind: 'ask' })
    dialogRef.current?.showModal()
  }

  function close() {
    dialogRef.current?.close()
  }

  // 창이 닫힌 뒤(버튼·Esc 모두): 지웠으면 목록을 새로 읽고 포커스를 제목으로 옮긴다.
  function onClose() {
    if (state.kind !== 'done') return
    router.refresh()
    document.querySelector<HTMLElement>('h1')?.focus()
  }

  function confirm() {
    startTransition(async () => {
      try {
        const result = await (kind === 'house' ? deleteHouse(id) : deleteAnalysis(id))
        if (result.ok) setState({ kind: 'done', message: result.data.remote === 'skipped' ? text.doneSkipped : text.done })
        else setState({ kind: 'error', message: result.error.message })
      } catch {
        setState({ kind: 'error', message: text.failed })
      }
    })
  }

  return (
    <>
      <button type="button" onClick={open} className={`${danger} max-[640px]:px-[10px]`}>
        <Icon name="trash" size={15} />
        <span className="max-[640px]:sr-only">{text.button}</span>
        <span className="sr-only">: {name}</span>
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onClose={onClose}
        // 지우는 중에는 Esc로 닫지 않는다(결과를 놓치지 않게).
        onCancel={(event) => {
          if (pending) event.preventDefault()
        }}
        className="m-auto w-[min(520px,calc(100vw-24px))] rounded-[var(--r-panel)] border border-line bg-surface p-0 text-left text-ink backdrop:bg-black/40"
      >
        <div className="grid gap-3 px-[18px] py-[18px]">
          <h2 id={titleId} className="m-0 text-[18px] font-semibold text-deep">
            {text.title}
          </h2>
          <div id={bodyId} className="grid gap-2">
            <p className="m-0 break-words">
              <span className="text-[12px] font-semibold text-muted">{text.target}: </span>
              <strong>{name}</strong>
            </p>
            {state.kind === 'done' ? null : (
              <>
                <p className="m-0 text-[13px] text-muted">{text.intro}</p>
                <ul className="m-0 grid gap-1 pl-[18px] text-[14px]">
                  {text.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {/* 결과와 진행은 글자로 알린다(색만으로 전하지 않는다). */}
          <p role="status" className="m-0 min-h-[20px] text-[14px]">
            {pending ? text.working : state.kind === 'done' ? state.message : ''}
          </p>
          {state.kind === 'error' ? (
            <p role="alert" className="m-0 flex items-start gap-2 text-[14px]">
              <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
              {state.message}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            {state.kind === 'done' ? (
              <button ref={closeRef} type="button" onClick={close} className={secondary}>
                {text.close}
              </button>
            ) : (
              <>
                <button type="button" onClick={close} disabled={pending} className={secondary} autoFocus>
                  {text.cancel}
                </button>
                <button ref={confirmRef} type="button" onClick={confirm} disabled={pending} className={danger}>
                  <Icon name="trash" size={15} />
                  {text.confirm}
                </button>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  )
}
