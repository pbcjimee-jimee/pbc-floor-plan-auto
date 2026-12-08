'use client'

import { useEffect, useId, useRef, useState, useTransition } from 'react'
import { addNote, deleteNote, updateNote, type Note } from '@/lib/actions/notes'
import type { Result } from '@/lib/actions/types'
import { NOTE_MAX_LENGTH } from '@/lib/houses/notes'
import type { Lang } from '@/lib/i18n'
import { useHouseEditor } from './house-editor'
import { Icon } from './icons'

// 집 화면의 내부 메모 패널(5단계 작업 6). HouseEditor의 notesPanel 자리에 들어간다. 공유 화면에는 없다.
// - 메모는 집 저장과 별개로 바로 저장된다(추가·수정·삭제마다 Server Action).
// - 글은 사람이 적은 글자다. React가 글자 그대로 그리고 줄바꿈만 살린다(HTML로 해석하지 않는다).
// - 결과는 글자로 알린다(role="status" / role="alert"). 저장에 실패하면 적던 글을 지우지 않는다.
// - 고치기·지우기 버튼은 내 메모(관리자는 모든 메모)에만 보인다. 서버와 DB도 같은 것을 확인한다.
// - 지운 메모의 버튼은 사라지므로 지운 뒤 포커스는 새 메모 입력칸으로 옮긴다.

export type NotesPanelText = {
  title: string
  intro: string
  /** "{n}개"처럼 {n} 자리에 메모 수가 들어간다. */
  count: string
  none: string
  empty: string
  listLabel: string
  unknownAuthor: string
  mine: string
  edited: string
  addLabel: string
  addHint: string
  add: string
  adding: string
  added: string
  edit: string
  editLabel: string
  save: string
  saving: string
  saved: string
  cancel: string
  remove: string
  removeConfirm: string
  removed: string
  failed: string
  loadFailed: string
}

type Notice = { kind: 'status' | 'error'; message: string } | null

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] whitespace-nowrap rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)]`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const textareaClass =
  'min-h-[88px] w-full min-w-0 resize-y rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-[10px] py-2 text-[14px] leading-[1.5] text-ink'
const chip = 'inline-flex items-center rounded-[var(--r-chip)] border border-line px-[6px] py-[2px] text-[11px] font-semibold leading-none text-muted'

export function NotesPanel({
  initial,
  initialError,
  lang,
  text,
}: {
  /** 서버가 읽은 메모(오래된 것부터). */
  initial: Note[]
  /** 서버에서 읽지 못했으면 true(표가 아직 없거나 통신 오류). */
  initialError?: boolean
  lang: Lang
  text: NotesPanelText
}) {
  const { houseId } = useHouseEditor()
  const [notes, setNotes] = useState<Note[]>(initial)
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null)
  const [notice, setNotice] = useState<Notice>(initialError ? { kind: 'error', message: text.loadFailed } : null)
  const [pending, startTransition] = useTransition()
  const addRef = useRef<HTMLTextAreaElement>(null)
  // 다음 그리기 뒤에 포커스를 줄 요소의 id(고친 메모의 "수정" 버튼은 다시 그려진 뒤에야 생긴다).
  const focusAfter = useRef<string | null>(null)
  const id = useId()
  const titleId = `${id}-title`
  const addId = `${id}-add`
  const hintId = `${id}-hint`
  const editButtonId = (noteId: string) => `${id}-edit-${noteId}`

  useEffect(() => {
    if (!focusAfter.current) return
    const target = document.getElementById(focusAfter.current)
    // 저장이 끝나기 전의 그리기에서는 버튼이 꺼져 있다(포커스를 받지 못한다). 켜진 뒤의 그리기까지 기다린다.
    if (!target || (target instanceof HTMLButtonElement && target.disabled)) return
    target.focus()
    focusAfter.current = null
  })

  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-AU' : 'ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Australia/Sydney' })

  function run<T>(action: () => Promise<Result<T>>, done: (data: T) => string) {
    startTransition(async () => {
      try {
        const result = await action()
        setNotice(result.ok ? { kind: 'status', message: done(result.data) } : { kind: 'error', message: result.error.message })
      } catch {
        setNotice({ kind: 'error', message: text.failed })
      }
    })
  }

  function add() {
    const body = draft.trim()
    if (!body) return
    run(
      () => addNote({ houseId, body }),
      (note) => {
        setNotes((list) => [...list, note])
        setDraft('')
        addRef.current?.focus()
        return text.added
      },
    )
  }

  function save() {
    if (!editing) return
    const { id: noteId, body } = editing
    if (!body.trim()) return
    run(
      () => updateNote({ id: noteId, body }),
      (note) => {
        setNotes((list) => list.map((n) => (n.id === note.id ? note : n)))
        setEditing(null)
        // 고친 메모의 "수정" 버튼으로 포커스를 돌려준다(편집 칸은 사라진다).
        focusAfter.current = editButtonId(note.id)
        return text.saved
      },
    )
  }

  function remove(note: Note) {
    if (!window.confirm(text.removeConfirm)) return
    run(
      () => deleteNote(note.id),
      (deleted) => {
        setNotes((list) => list.filter((n) => n.id !== deleted.id))
        if (editing?.id === deleted.id) setEditing(null)
        addRef.current?.focus()
        return text.removed
      },
    )
  }

  return (
    // 다른 패널처럼 접어 둔 채로 시작한다. 메모 수는 접힌 줄에서도 보인다.
    <details aria-busy={pending} className="group rounded-[var(--r-panel)] border border-line bg-surface">
      <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-[16px] py-2 [&::-webkit-details-marker]:hidden">
        <Icon name="arrow" size={15} className="text-deep transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <h2 id={titleId} className="m-0 text-[15px] font-semibold text-deep">
          {text.title}
        </h2>
        <span
          className={
            'inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border px-[7px] py-[3px] text-[12px] font-semibold leading-none ' +
            (notes.length
              ? 'border-deep bg-[var(--surface-aside)] text-deep'
              : 'border-dashed border-[var(--line-control)] bg-[var(--surface-white)] text-muted')
          }
        >
          {notes.length ? text.count.replace('{n}', String(notes.length)) : text.none}
        </span>
      </summary>

      <div className="grid gap-3 border-t border-line px-[16px] pb-3 pt-3">
        <p className="m-0 min-w-0 text-[13px] text-muted">{text.intro}</p>

        {notes.length ? (
          <ul aria-label={text.listLabel} className="m-0 grid list-none gap-2 p-0">
            {notes.map((note) => {
              const isEditing = editing?.id === note.id
              const editId = `${id}-body-${note.id}`
              // 메모마다 같은 "수정"·"삭제" 버튼을 화면 읽기의 버튼 목록에서 구별하도록 작성자·시각을 붙인다.
              const whose = (
                <span className="sr-only" suppressHydrationWarning>
                  : {note.author ?? text.unknownAuthor}, {date.format(new Date(note.createdAt))}
                </span>
              )
              return (
                <li key={note.id} className="grid gap-2 rounded-[var(--r-chip)] border border-line bg-[var(--surface-white)] px-[12px] py-[10px]">
                  <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                    <span className="min-w-0 break-all font-semibold text-ink">{note.author ?? text.unknownAuthor}</span>
                    {/* 날짜 글자는 서버와 브라우저의 로케일 자료가 조금 다를 수 있다. */}
                    <time dateTime={note.createdAt} suppressHydrationWarning>
                      {date.format(new Date(note.createdAt))}
                    </time>
                    {note.mine ? <span className={chip}>{text.mine}</span> : null}
                    {note.edited ? <span className={chip}>{text.edited}</span> : null}
                  </p>

                  {isEditing ? (
                    <>
                      <label htmlFor={editId} className="sr-only">
                        {text.editLabel}
                      </label>
                      <textarea
                        id={editId}
                        autoFocus
                        value={editing.body}
                        maxLength={NOTE_MAX_LENGTH}
                        onChange={(event) => setEditing({ id: note.id, body: event.currentTarget.value })}
                        className={textareaClass}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={save} disabled={pending || !editing.body.trim()} className={primary}>
                          {pending ? text.saving : text.save}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(null)
                            // 편집 칸과 이 버튼이 사라지므로 그 메모의 "수정" 버튼으로 포커스를 돌려준다.
                            focusAfter.current = editButtonId(note.id)
                          }}
                          disabled={pending}
                          className={secondary}
                        >
                          {text.cancel}
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="m-0 min-w-0 whitespace-pre-wrap break-words text-[14px] leading-[1.55]">{note.body}</p>
                      {note.editable ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            id={editButtonId(note.id)}
                            type="button"
                            onClick={() => setEditing({ id: note.id, body: note.body })}
                            disabled={pending}
                            className={secondary}
                          >
                            <Icon name="draft" size={15} />
                            {text.edit}
                            {whose}
                          </button>
                          <button type="button" onClick={() => remove(note)} disabled={pending} className={secondary}>
                            <Icon name="trash" size={15} />
                            {text.remove}
                            {whose}
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="m-0 text-[14px] text-muted">{text.empty}</p>
        )}

        <div className="grid gap-2 border-t border-line pt-3">
          <label htmlFor={addId} className="text-[13px] font-semibold text-ink">
            {text.addLabel}
          </label>
          <textarea
            ref={addRef}
            id={addId}
            value={draft}
            maxLength={NOTE_MAX_LENGTH}
            aria-describedby={hintId}
            onChange={(event) => setDraft(event.currentTarget.value)}
            className={textareaClass}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" onClick={add} disabled={pending || !draft.trim()} className={primary}>
              <Icon name="plus" size={15} />
              {pending && !editing ? text.adding : text.add}
            </button>
            <p id={hintId} className="m-0 min-w-0 flex-1 basis-[180px] text-[12px] text-muted">
              {text.addHint}
            </p>
          </div>
        </div>

        {/* 결과는 글자로 알린다(색만으로 전하지 않는다). */}
        <p role="status" className="m-0 min-h-[20px] text-[13px] text-muted">
          {notice?.kind === 'status' ? notice.message : ''}
        </p>
        {notice?.kind === 'error' ? (
          <p role="alert" className="m-0 flex items-start gap-2 text-[13px]">
            <Icon name="alert" size={16} className="mt-px text-[var(--invalid)]" />
            {notice.message}
          </p>
        ) : null}
      </div>
    </details>
  )
}
