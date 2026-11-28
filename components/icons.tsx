// 머리글·로그인·집 목록·집 화면의 아이콘. 선 굵기·크기는 viewer/app.js의 ic()와 같다.
// 장식이므로 모두 aria-hidden이다. 뜻은 옆의 글자가 전한다.

const paths = {
  lang: 'M3 6h11M8 3v3M5 7c1 5 4 8 8 10M12 6c-1 5-4 9-9 12M14 21l4-11 4 11M15 18h6',
  signOut: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  alert: 'M12 3 2 21h20zM12 10v5M12 18h.01',
  info: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5h.01',
  back: 'M15 5l-7 7 7 7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  draft: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  cube: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10',
  list: 'M9 5h11M9 12h11M9 19h11M4 5h.1M4 12h.1M4 19h.1',
  arrow: 'M5 12h14M13 6l6 6-6 6',
} as const

export type IconName = keyof typeof paths

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `flex-none ${className}` : 'flex-none'}
    >
      <path d={paths[name]} />
    </svg>
  )
}
