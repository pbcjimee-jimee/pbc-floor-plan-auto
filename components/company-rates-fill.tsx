'use client'

import { useState } from 'react'
import { fillRates, type CompanySettings } from '@/lib/houses/company-settings'
import { useHouseEditor } from './house-editor'

// "회사 기본 단가 채우기"(작업 6 f). 단가가 비어 있는 분류만 회사 기본값으로 채운다(문짝은 산정 방식에 맞는 단가).
// 견적 설정만 바꾸고 저장은 집 줄의 저장 버튼이 한다.

export type CompanyRatesFillText = { fillRates: string; fillRatesHint: string; fillDone: string; fillNone: string; fillUnavailable: string }

export function CompanyRatesFill({ settings, text }: { settings: CompanySettings | null; text: CompanyRatesFillText }) {
  const { estimate, updateEstimate } = useHouseEditor()
  const [message, setMessage] = useState('')

  function fill() {
    if (!settings) {
      setMessage(text.fillUnavailable)
      return
    }
    const result = fillRates(estimate, settings)
    if (!result.filled.length) {
      setMessage(text.fillNone)
      return
    }
    updateEstimate(result.estimate)
    setMessage(`${result.filled.length}${text.fillDone}`)
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--r-panel)] border border-line bg-surface px-[16px] py-2">
      <button
        type="button"
        onClick={fill}
        aria-describedby="company-rates-hint"
        className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[14px] font-semibold text-ink hover:brightness-[.92] active:translate-y-px"
      >
        {text.fillRates}
      </button>
      <p id="company-rates-hint" className="m-0 min-w-0 flex-1 basis-[220px] text-[13px] text-muted">
        {text.fillRatesHint}
      </p>
      <p role="status" className="m-0 basis-full text-[13px]">
        {message}
      </p>
    </div>
  )
}
