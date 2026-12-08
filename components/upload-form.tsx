'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState } from 'react'
import { cancelAnalysis, createAnalysis, startAnalysis } from '@/lib/actions/analyses'
import { PAINT_CATS, type PaintCat } from '@/lib/houses/paint-scope'
import type { Messages } from '@/lib/i18n'
import { createClient } from '@/lib/supabase/client'
import { Icon } from './icons'
import { PaintScopeFields } from './paint-scope-fields'
import { checkBudget, checkPdfFile, checkScope, formatBytes, type FileProblem } from './upload-form-check'

// 새 도면 분석 양식(작업 D).
// 도장 범위(2026-12-04): 칠할 곳을 고른다(기본 전부 켬, 하나 이상). 고른 범위를 createAnalysis에 넘긴다.
// 흐름: 입력 검사 → createAnalysis → 브라우저에서 Storage(drawings)에 올리기 → startAnalysis → /analyses/<id>로 이동.
// 단계마다 하는 일을 글자로 알리고(role="status") 그동안 양식을 잠근다.
// 올리기가 실패하면 그 분석을 cancelAnalysis로 닫고, 고른 파일과 입력을 남긴 채 다시 시도하게 한다.
// startAnalysis가 실패하면(config 등) 올린 분석은 남기고 진행 화면 링크를 보인다(거기서 다시 시작할 수 있다).

export type UploadFormText = Messages['analysis']['upload']

type Phase = 'idle' | 'creating' | 'uploading' | 'starting' | 'moving'
type Field = 'file' | 'scope' | 'budget' | 'consent'
type FormError = { title?: string; message: string; analysisId?: string; kept?: boolean } | null

const buttonBase =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] px-[14px] font-semibold ' +
  'hover:brightness-[.92] active:translate-y-px disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:brightness-100 disabled:active:translate-y-0'
const primary = `${buttonBase} bg-deep text-[var(--on-deep)] disabled:cursor-progress`
const secondary = `${buttonBase} border border-[var(--line-control)] bg-[var(--surface-white)] text-ink`
const alertBox =
  'flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45] text-ink'
const fieldError = 'm-0 flex items-start gap-[6px] text-[13px] leading-[1.45] text-ink'

function fileProblemText(problem: FileProblem | 'missing' | 'read', t: UploadFormText): string {
  switch (problem) {
    case 'missing':
      return t.fileMissing
    case 'type':
      return t.fileType
    case 'name':
      return t.fileName
    case 'empty':
      return t.fileEmpty
    case 'size':
      return t.fileSize
    default:
      return t.fileRead
  }
}

/** 앞 5바이트(%PDF-)를 읽는다. 읽지 못하면 null */
async function readHeader(file: File): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await file.slice(0, 5).arrayBuffer())
  } catch {
    return null
  }
}

export function UploadForm({
  text,
  scopeText,
  locale,
  defaultBudgetUsd,
}: {
  text: UploadFormText
  /** 도장 범위의 묶음·항목 이름 */
  scopeText: Messages['paintScope']
  locale: string
  /** 금액 상한 칸에 처음 들어가는 값(설정의 기본 금액 상한) */
  defaultBudgetUsd: number
}) {
  const router = useRouter()
  const id = useId()
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [scope, setScope] = useState<PaintCat[]>(() => [...PAINT_CATS])
  const [scopeError, setScopeError] = useState<string | null>(null)
  const [budget, setBudget] = useState(() => String(defaultBudgetUsd))
  const [budgetError, setBudgetError] = useState<string | null>(null)
  const [consent, setConsent] = useState(false)
  const [consentError, setConsentError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [error, setError] = useState<FormError>(null)

  const fileRef = useRef<HTMLInputElement>(null)
  const scopeRef = useRef<HTMLInputElement | null>(null)
  const budgetRef = useRef<HTMLInputElement>(null)
  const consentRef = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)

  const busy = phase !== 'idle'
  const ids = {
    file: `${id}-file`,
    fileHint: `${id}-file-hint`,
    fileError: `${id}-file-error`,
    fileChosen: `${id}-file-chosen`,
    scopeError: `${id}-scope-error`,
    budget: `${id}-budget`,
    budgetHint: `${id}-budget-hint`,
    budgetRange: `${id}-budget-range`,
    budgetError: `${id}-budget-error`,
    notice: `${id}-notice`,
    consentError: `${id}-consent-error`,
  }

  // 검사에 걸리면 고칠 칸(또는 오류 상자)으로 포커스를 옮긴다. 오류 상자는 다음 그림에서 생기므로 한 프레임 뒤에.
  function focusLater(field: Field | 'error') {
    requestAnimationFrame(() => {
      const target = { file: fileRef, scope: scopeRef, budget: budgetRef, consent: consentRef, error: errorRef }[field].current
      target?.focus()
    })
  }

  async function pick(next: File | null | undefined) {
    if (busy) return
    setError(null)
    if (!next) return
    const header = await readHeader(next)
    const problem = header ? checkPdfFile(next, header) : 'read'
    setFile(next)
    setFileError(problem ? fileProblemText(problem, text) : null)
  }

  function validate(): Field | null {
    let first: Field | null = null
    if (!file) {
      setFileError(text.fileMissing)
      first = 'file'
    } else if (fileError) {
      first = 'file'
    }
    if (checkScope(scope)) {
      setScopeError(text.scopeMissing)
      first ??= 'scope'
    } else {
      setScopeError(null)
    }
    const b = checkBudget(budget)
    if (!b.ok) {
      setBudgetError(b.problem === 'range' ? text.budgetRangeError : text.budgetInvalid)
      first ??= 'budget'
    } else {
      setBudgetError(null)
    }
    if (!consent) {
      setConsentError(text.consentMissing)
      first ??= 'consent'
    } else {
      setConsentError(null)
    }
    return first
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError(null)
    const bad = validate()
    const b = checkBudget(budget)
    if (bad || !file || !b.ok) {
      focusLater(bad ?? 'file')
      return
    }

    const fail = (next: NonNullable<FormError>) => {
      setError(next)
      setPhase('idle')
      focusLater('error')
    }

    // 1) 분석 행 만들기
    setPhase('creating')
    let created: Awaited<ReturnType<typeof createAnalysis>>
    try {
      created = await createAnalysis({ name: file.name, size: file.size, budgetUsd: b.value, scope })
    } catch {
      return fail({ message: text.createFailed })
    }
    if (!created.ok) {
      const fields = created.error.fields ?? []
      if (fields.includes('name') || fields.includes('size')) setFileError(fields.includes('size') ? text.fileSize : text.fileName)
      if (fields.includes('scope')) setScopeError(text.scopeMissing)
      if (fields.includes('budgetUsd')) setBudgetError(text.budgetRangeError)
      return fail({ message: created.error.code === 'validation' ? text.fixFields : created.error.message })
    }
    const { id: analysisId, uploadPath } = created.data

    // 2) Storage에 올리기(로그인한 사용자의 권한). 실패하면 그 분석을 닫는다.
    setPhase('uploading')
    let uploadFailed = false
    try {
      const { error: uploadError } = await createClient()
        .storage.from('drawings')
        .upload(uploadPath, file, { contentType: 'application/pdf', upsert: false })
      uploadFailed = !!uploadError
    } catch {
      uploadFailed = true
    }
    if (uploadFailed) {
      await cancelAnalysis(analysisId).catch(() => undefined)
      return fail({ message: text.uploadFailed })
    }

    // 3) 분석 시작. 처음에는 도구 묶음을 올리느라 수십 초 걸릴 수 있다.
    setPhase('starting')
    let started: Awaited<ReturnType<typeof startAnalysis>>
    try {
      started = await startAnalysis(analysisId)
    } catch {
      return fail({ title: text.startFailed, message: '', analysisId, kept: true })
    }
    if (!started.ok) {
      if (started.error.code === 'validation') {
        // Storage에 파일이 없거나 크기가 다르다. 이 분석은 닫고 처음부터 다시 하게 한다.
        await cancelAnalysis(analysisId).catch(() => undefined)
        return fail({ title: text.startFailed, message: started.error.message })
      }
      return fail({
        title: started.error.code === 'config' ? text.configTitle : text.startFailed,
        message: started.error.message,
        analysisId,
        kept: true,
      })
    }

    // 4) 진행 화면으로(시작 전에 실패한 경우도 그 화면이 오류와 "다시 시작"을 보인다)
    setPhase('moving')
    router.push(`/analyses/${analysisId}`)
  }

  const phaseText = { idle: '', creating: text.creating, uploading: text.uploading, starting: text.starting, moving: text.moving }[phase]

  return (
    <form onSubmit={submit} noValidate aria-busy={busy} className="grid gap-5">
      {error ? (
        <div ref={errorRef} tabIndex={-1} role="alert" className={`${alertBox} outline-none focus-visible:outline-[3px]`}>
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          <div className="grid min-w-0 gap-1">
            <p className="m-0">
              <span className="sr-only">{text.errorLabel}: </span>
              {error.title ? <strong className="font-semibold">{error.title} </strong> : null}
              <span className="break-words">{error.message}</span>
            </p>
            {error.kept ? <p className="m-0">{text.keptNote}</p> : null}
            {error.analysisId ? (
              <p className="m-0">
                <Link href={`/analyses/${error.analysisId}`} className="font-semibold text-deep underline underline-offset-2">
                  {text.openProgress}
                </Link>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* 1. 파일: 파일 버튼(키보드)과 끌어다 놓기(보조) */}
      <fieldset disabled={busy} className="m-0 grid min-w-0 gap-2 border-0 p-0">
        <legend className="mb-2 p-0 text-[13px] font-semibold text-deep">{text.fileLabel}</legend>
        <div
          onDragEnter={(event) => {
            event.preventDefault()
            if (!busy) setDragging(true)
          }}
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            void pick(event.dataTransfer.files[0])
          }}
          className={
            'grid gap-3 rounded-[var(--r-panel)] border-2 px-4 py-5 ' +
            (dragging
              ? 'border-solid border-[var(--accent-border)] bg-[var(--surface-selected)]'
              : fileError
                ? 'border-solid border-[var(--invalid)] bg-[var(--surface-white)]'
                : 'border-dashed border-[var(--line-input)] bg-[var(--surface-white)]')
          }
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {/* 진짜 파일 칸은 화면에서 숨기고(키보드·화면 읽기는 닿는다) 라벨을 버튼 모양으로 보인다 */}
            <label
              htmlFor={ids.file}
              className={`${secondary} cursor-pointer has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--focus)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55`}
            >
              <Icon name="upload" />
              {file ? text.change : text.choose}
              <input
                ref={fileRef}
                id={ids.file}
                name="file"
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                aria-invalid={fileError ? true : undefined}
                aria-describedby={[ids.fileChosen, ids.fileHint, fileError ? ids.fileError : ''].filter(Boolean).join(' ')}
                onChange={(event) => {
                  void pick(event.currentTarget.files?.[0])
                  event.currentTarget.value = '' // 같은 파일을 다시 골라도 onChange가 오게
                }}
              />
            </label>
            <p id={ids.fileHint} className="m-0 text-[13px] text-muted">
              {dragging ? text.dropActive : text.drop} {text.fileHint}
            </p>
          </div>

          <p id={ids.fileChosen} className="m-0 flex min-w-0 items-start gap-2 text-[14px]">
            {file ? (
              <>
                <Icon name="sheet" size={18} className="mt-px text-deep" />
                <span className="min-w-0">
                  <span className="sr-only">{text.selected}: </span>
                  <span className="break-all font-semibold">{file.name}</span>
                  <span className="text-muted">
                    {' · '}
                    <span className="sr-only">{text.sizeLabel} </span>
                    {formatBytes(file.size, locale)}
                  </span>
                </span>
              </>
            ) : (
              <span className="text-muted">{text.noFile}</span>
            )}
          </p>
        </div>
        {fileError ? (
          <p id={ids.fileError} className={fieldError}>
            <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
            <span>{fileError}</span>
          </p>
        ) : null}
      </fieldset>

      {/* 2. 도장 범위(기본 전부 켬, 하나 이상) */}
      <div className="grid gap-2">
        <PaintScopeFields
          value={scope}
          onChange={(next) => {
            setScope(next)
            // 다 끄면 바로 알리고(포커스는 옮기지 않는다), 하나라도 켜면 지운다.
            setScopeError(checkScope(next) ? text.scopeMissing : null)
          }}
          text={scopeText}
          legend={text.scopeLabel}
          hint={text.scopeHint}
          disabled={busy}
          describedBy={scopeError ? ids.scopeError : undefined}
          locale={locale}
          firstInputRef={scopeRef}
        />
        {scopeError ? (
          <p id={ids.scopeError} role="alert" className={fieldError}>
            <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
            <span>{scopeError}</span>
          </p>
        ) : null}
      </div>

      {/* 3. 금액 상한 */}
      <div className="grid gap-[6px]">
        <label htmlFor={ids.budget} className="text-[13px] font-semibold text-deep">
          {text.budgetLabel}
        </label>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="relative w-[140px]">
            <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">
              $
            </span>
            <input
              ref={budgetRef}
              id={ids.budget}
              name="budget"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              disabled={busy}
              value={budget}
              onChange={(event) => {
                setBudget(event.target.value)
                if (budgetError) setBudgetError(null)
              }}
              aria-invalid={budgetError ? true : undefined}
              aria-describedby={[ids.budgetRange, ids.budgetHint, budgetError ? ids.budgetError : ''].filter(Boolean).join(' ')}
              className="block min-h-[44px] w-full rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] pr-3 pl-6 font-[family-name:var(--mono)] text-[16px] text-ink disabled:opacity-55 aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)]"
            />
          </div>
          <span id={ids.budgetRange} className="text-[13px] text-muted">
            {text.budgetRange}
          </span>
        </div>
        <p id={ids.budgetHint} className="m-0 max-w-[62ch] text-[13px] leading-[1.5] text-muted">
          {text.budgetHint}
        </p>
        {budgetError ? (
          <p id={ids.budgetError} className={fieldError}>
            <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
            <span>{budgetError}</span>
          </p>
        ) : null}
      </div>

      {/* 4. 전송 알림과 확인 */}
      <section aria-labelledby={`${ids.notice}-title`} className="grid gap-2 rounded-[var(--r-panel)] border border-line bg-[var(--surface-aside)] px-4 py-3">
        <h2 id={`${ids.notice}-title`} className="m-0 flex items-center gap-2 text-[14px] font-semibold text-deep">
          <Icon name="info" />
          {text.noticeTitle}
        </h2>
        <p id={ids.notice} className="m-0 max-w-[70ch] text-[13px] leading-[1.5]">
          {text.notice}
        </p>
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-[9px] self-start font-semibold text-ink has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-55">
          <input
            ref={consentRef}
            type="checkbox"
            name="consent"
            checked={consent}
            disabled={busy}
            onChange={(event) => {
              setConsent(event.currentTarget.checked)
              if (event.currentTarget.checked) setConsentError(null)
            }}
            aria-invalid={consentError ? true : undefined}
            aria-describedby={[ids.notice, consentError ? ids.consentError : ''].filter(Boolean).join(' ')}
            className="h-[20px] w-[20px] flex-none accent-[var(--deep)]"
          />
          {text.consent}
        </label>
        {consentError ? (
          <p id={ids.consentError} className={fieldError}>
            <Icon name="alert" size={16} className="mt-[2px] text-[var(--invalid)]" />
            <span>{consentError}</span>
          </p>
        ) : null}
      </section>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="submit" disabled={busy} className={primary}>
          {text.submit}
        </button>
        <p role="status" className="m-0 min-h-[1lh] text-[13px] font-semibold text-deep">
          {phaseText}
        </p>
      </div>
    </form>
  )
}
