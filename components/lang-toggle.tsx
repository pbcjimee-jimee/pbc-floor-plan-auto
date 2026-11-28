import { setLanguage } from '@/lib/actions/lang'
import { getMessages, type Lang } from '@/lib/i18n'
import { Icon } from './icons'

// 언어 전환 버튼(viewer의 .lang과 같은 모양). 자바스크립트 없이도 폼 제출로 동작한다.
export function LangToggle({ lang }: { lang: Lang }) {
  const t = getMessages(lang).lang
  return (
    <form action={setLanguage}>
      <input type="hidden" name="lang" value={t.other} />
      <button
        type="submit"
        aria-label={t.switchLabel}
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[7px] whitespace-nowrap rounded-[var(--r-control)] px-[10px] font-semibold hover:brightness-[.92] active:translate-y-px max-[735px]:px-[5px] max-[430px]:text-[12px]"
      >
        <Icon name="lang" className="max-[430px]:hidden" />
        <span lang={t.other}>{t.otherName}</span>
      </button>
    </form>
  )
}
