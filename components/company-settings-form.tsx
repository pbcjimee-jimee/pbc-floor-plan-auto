'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { saveCompanySettings } from '@/lib/actions/settings'
import type { CompanySettings } from '@/lib/houses/company-settings'
import { CATS, type Cat } from '@/lib/houses/estimate'
import { Icon } from './icons'

// 회사 기본 단가·페인트 설정 폼(admin 전용, 작업 6 f). staff에게는 설정 화면이 이 폼 대신 읽기 전용 표를 보여 준다.
// 칸은 글자로 들고 있다가 저장할 때 숫자로 바꾼다. 잘못된 칸은 저장하지 않고 칸마다 안내한다(서버도 Zod로 다시 막는다).

export type CompanySettingsText = {
  ratesTitle: string
  ratesCaption: string
  colCat: string
  colRate: string
  doorEach: string
  doorEachHint: string
  paintTitle: string
  coats: string
  coatsHint: string
  spread: string
  spreadHint: string
  perM2: string
  save: string
  saving: string
  saved: string
  saveFailed: string
  invalidRate: string
  invalidCoats: string
  invalidSpread: string
  fixFields: string
  cats: Record<Cat, string>
}

type Field = Cat | 'doorEach' | 'coats' | 'spread'
type Draft = Record<Field, string>

const toText = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

function toDraft(s: CompanySettings): Draft {
  return {
    walls: toText(s.rates.walls),
    ceil: toText(s.rates.ceil),
    doors: toText(s.rates.doors),
    clad: toText(s.rates.clad),
    eaves: toText(s.rates.eaves),
    doorEach: toText(s.doorEach),
    coats: String(s.coats),
    spread: String(s.spread),
  }
}

const NUM = /^\d+(\.\d+)?$/

/** 칸을 읽는다. 잘못된 칸 이름 목록도 돌려준다. */
function read(draft: Draft): { settings: CompanySettings; bad: Field[] } {
  const bad: Field[] = []
  const rate = (field: Field): number | null => {
    const text = draft[field].trim()
    if (text === '') return null
    if (!NUM.test(text) || Number(text) > 1_000_000) {
      bad.push(field)
      return null
    }
    return Number(text)
  }
  const rates: CompanySettings['rates'] = {}
  for (const c of CATS) {
    const value = rate(c)
    if (value !== null) rates[c] = value
  }
  const doorEach = rate('doorEach')
  const coats = Number(draft.coats.trim())
  if (!/^\d+$/.test(draft.coats.trim()) || coats < 1 || coats > 10) bad.push('coats')
  const spread = Number(draft.spread.trim())
  if (!NUM.test(draft.spread.trim()) || spread <= 0 || spread > 100) bad.push('spread')
  return { settings: { rates, doorEach, coats, spread }, bad }
}

const inputClass =
  'min-h-[44px] w-[120px] rounded-[var(--r-chip)] border border-[var(--line-input)] bg-[var(--surface-white)] px-2 text-right text-[16px] text-ink ' +
  'aria-[invalid=true]:border-2 aria-[invalid=true]:border-[var(--invalid)]'

export function CompanySettingsForm({ initial, text }: { initial: CompanySettings; text: CompanySettingsText }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial))
  const [bad, setBad] = useState<Field[]>([])
  const [message, setMessage] = useState<{ kind: 'saved' } | { kind: 'error'; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  function change(field: Field, value: string) {
    setDraft((d) => ({ ...d, [field]: value }))
    setMessage(null)
    if (bad.includes(field)) setBad((b) => b.filter((f) => f !== field))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const { settings, bad: wrong } = read(draft)
    setBad(wrong)
    if (wrong.length) {
      setMessage({ kind: 'error', text: text.fixFields })
      document.getElementById(`cs-${wrong[0]}`)?.focus()
      return
    }
    startTransition(async () => {
      try {
        const result = await saveCompanySettings(settings)
        if (result.ok) {
          setDraft(toDraft(result.data))
          setMessage({ kind: 'saved' })
        } else {
          setMessage({ kind: 'error', text: result.error.message })
        }
      } catch {
        setMessage({ kind: 'error', text: text.saveFailed })
      }
    })
  }

  const hint = (field: Field) => (field === 'coats' ? text.invalidCoats : field === 'spread' ? text.invalidSpread : text.invalidRate)
  const input = (field: Field, label: string, extra?: { describedBy?: string; inputMode?: 'decimal' | 'numeric' }) => {
    const invalid = bad.includes(field)
    const errId = `cs-${field}-err`
    const describedBy = [extra?.describedBy, invalid ? errId : null].filter(Boolean).join(' ') || undefined
    return (
      <>
        <input
          id={`cs-${field}`}
          type="text"
          inputMode={extra?.inputMode ?? 'decimal'}
          autoComplete="off"
          aria-label={label}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={draft[field]}
          readOnly={pending}
          onChange={(event) => change(field, event.target.value)}
          className={inputClass}
        />
        {invalid ? (
          <span id={errId} className="mt-1 block text-[12px] text-[var(--invalid)]">
            <Icon name="alert" size={13} className="mr-1 inline align-[-2px]" />
            {hint(field)}
          </span>
        ) : null}
      </>
    )
  }

  return (
    <form onSubmit={submit} noValidate aria-busy={pending} className="grid gap-4">
      <section className="rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-4">
        <h2 className="m-0 text-[15px] font-[650]">{text.ratesTitle}</h2>
        <p id="cs-rates-caption" className="m-0 mt-1 text-[13px] text-muted">
          {text.ratesCaption}
        </p>
        <table className="mt-2 w-full max-w-[520px] border-collapse text-[13px]">
          <thead>
            <tr className="text-[11px] text-muted">
              <th scope="col" className="border-b border-line px-[6px] py-2 text-left font-semibold">
                {text.colCat}
              </th>
              <th scope="col" className="border-b border-line px-[6px] py-2 text-right font-semibold">
                {text.colRate} ({text.perM2})
              </th>
            </tr>
          </thead>
          <tbody>
            {CATS.map((c) => (
              <tr key={c}>
                <th scope="row" className="border-b border-line px-[6px] py-[6px] text-left font-normal">
                  {text.cats[c]}
                </th>
                <td className="border-b border-line px-[6px] py-[6px] text-right">
                  {input(c, `${text.cats[c]} ${text.colRate} (${text.perM2})`, { describedBy: 'cs-rates-caption' })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-3 grid max-w-[520px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 pr-[6px]">
          <label htmlFor="cs-doorEach" className="font-semibold">
            {text.doorEach}
          </label>
          <div className="text-right">{input('doorEach', text.doorEach, { describedBy: 'cs-doorEach-hint' })}</div>
          <p id="cs-doorEach-hint" className="col-span-2 m-0 text-[12px] text-muted">
            {text.doorEachHint}
          </p>
        </div>
      </section>

      <section className="rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-4">
        <h2 className="m-0 text-[15px] font-[650]">{text.paintTitle}</h2>
        <div className="mt-2 grid max-w-[520px] grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 pr-[6px]">
          <label htmlFor="cs-coats" className="font-semibold">
            {text.coats}
          </label>
          <div className="text-right">{input('coats', text.coats, { describedBy: 'cs-coats-hint', inputMode: 'numeric' })}</div>
          <p id="cs-coats-hint" className="col-span-2 m-0 text-[12px] text-muted">
            {text.coatsHint}
          </p>
          <label htmlFor="cs-spread" className="mt-2 font-semibold">
            {text.spread}
          </label>
          <div className="mt-2 text-right">{input('spread', text.spread, { describedBy: 'cs-spread-hint' })}</div>
          <p id="cs-spread-hint" className="col-span-2 m-0 text-[12px] text-muted">
            {text.spreadHint}
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          aria-disabled={pending || undefined}
          className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--r-button)] bg-deep px-[18px] font-semibold text-[var(--on-deep)] hover:brightness-[.92] active:translate-y-px aria-disabled:cursor-progress aria-disabled:opacity-70"
        >
          {pending ? text.saving : text.save}
        </button>
        <p role="status" className="m-0 text-[13px] text-muted">
          {message?.kind === 'saved' ? text.saved : ''}
        </p>
      </div>
      {message?.kind === 'error' ? (
        <p
          role="alert"
          className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-[var(--invalid)] bg-[var(--surface-selected)] px-3 py-[10px] text-[13px] leading-[1.45]"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          <span>
            <span className="font-semibold">{text.saveFailed}</span> {message.text}
          </span>
        </p>
      ) : null}
    </form>
  )
}
