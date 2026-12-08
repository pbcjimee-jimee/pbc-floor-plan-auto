import type { ReactNode } from 'react'
import type { Lang } from '@/lib/i18n'

// 한국어·영어 짝 글자(방 이름, 확인 항목 문구 등)에서 지금 언어 글자를 고른다. 비어 있으면 다른 언어 글자로 대체한다.
// 대체했을 때는 화면 읽기가 그 언어 음성으로 읽도록 lang을 단 span으로 감싼다(WCAG 3.1.2).

type Pair = { ko?: string | null; en?: string | null }

/** 지금 언어 글자가 없어 다른 언어로 대체하면 그 언어, 아니면 undefined. */
export function fallbackLang(pair: Pair, lang: Lang): Lang | undefined {
  const other: Lang = lang === 'en' ? 'ko' : 'en'
  return !pair[lang] && pair[other] ? other : undefined
}

/** 고른 글자. 다른 언어로 대체했으면 <span lang>으로 감싼다. 둘 다 없으면 fallback. */
export function pickedText(pair: Pair, lang: Lang, fallback = ''): ReactNode {
  const other = fallbackLang(pair, lang)
  if (other) return <span lang={other}>{pair[other]}</span>
  return pair[lang] || fallback
}
