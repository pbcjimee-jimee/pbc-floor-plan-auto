'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

// 머리글의 주 메뉴(viewer의 .mast nav와 같은 모양). 지금 화면의 링크에 aria-current와 밑줄을 둔다.
export function AppNav({ label, items }: { label: string; items: { href: string; label: string }[] }) {
  const pathname = usePathname()

  return (
    <nav aria-label={label} className="flex h-full gap-5 max-[735px]:ml-auto max-[735px]:gap-[5px]">
      {items.map((item) => {
        const current = pathname === item.href || pathname.startsWith(`${item.href}/`)
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            className={
              'flex min-w-[44px] items-center justify-center whitespace-nowrap border-b-2 px-px pt-1 text-[13px] font-semibold no-underline ' +
              'max-[735px]:px-[5px] max-[430px]:text-[12px] ' +
              (current ? 'border-deep text-deep' : 'border-transparent text-muted hover:text-deep')
            }
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
