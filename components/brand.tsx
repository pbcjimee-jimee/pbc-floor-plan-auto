import Link from 'next/link'

// 앱 로고. viewer/template.html의 머리글(.brand, Surface Ledger 표기)과 같은 모양이다.
// 색은 토큰(--deep, --page)을 쓴다.

const brandClass =
  'flex items-center gap-[10px] whitespace-nowrap font-serif text-2xl tracking-[-1px] text-ink no-underline ' +
  'max-[735px]:gap-[7px] max-[735px]:text-[20px] max-[430px]:text-[17px]'

function Mark() {
  return (
    <svg viewBox="0 0 32 32" width={31} height={31} aria-hidden="true" className="flex-none max-[735px]:w-[27px]">
      <rect x="0" y="0" width="32" height="32" rx="7" className="fill-deep" />
      <path
        d="m6 12 10-6 10 6-10 6-10-6Zm0 5 10 6 10-6M6 22l10 6 10-6"
        fill="none"
        className="stroke-page"
        strokeLinejoin="round"
        strokeWidth={1.6}
      />
    </svg>
  )
}

export function Brand({ name, href, label }: { name: string; href?: string; label?: string }) {
  if (!href) {
    return (
      <span className={brandClass}>
        <Mark />
        <span>{name}</span>
      </span>
    )
  }
  return (
    <Link href={href} aria-label={label} className={`${brandClass} min-h-[44px] rounded-[var(--r-control)]`}>
      <Mark />
      {/* 아주 좁은 화면(380px 미만)에서는 로고만 보인다. 링크 이름은 aria-label이 전한다. */}
      <span className="max-[379px]:sr-only">{name}</span>
    </Link>
  )
}
