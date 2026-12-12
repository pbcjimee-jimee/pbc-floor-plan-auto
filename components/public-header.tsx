import type { Lang } from '@/lib/i18n'
import { Brand } from './brand'
import { LangToggle } from './lang-toggle'

// 로그인 전 화면(로그인, 연결 안내)의 머리글. 앱 머리글과 높이·여백이 같다.
export function PublicHeader({ name, lang }: { name: string; lang: Lang }) {
  return (
    <header className="border-b border-line bg-[var(--surface-mast)]">
      <div className="mx-auto flex h-[65px] w-full max-w-[1560px] items-center gap-[clamp(18px,4vw,70px)] px-[clamp(16px,3.4vw,64px)] max-[950px]:px-[18px] max-[735px]:h-[56px] max-[430px]:px-[10px]">
        <Brand name={name} />
        <div className="ml-auto flex items-center">
          <LangToggle lang={lang} />
        </div>
      </div>
    </header>
  )
}
