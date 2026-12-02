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
  // 확인할 항목의 종류(도면 확인·가정·현장 확인). 선은 viewer/app.js의 ruler와 같다.
  sheet: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  question: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-.9.8-.9 1.4v.6M12 17h.01',
  ruler: 'm3 16 13-13 5 5L8 21z M7 12l2 2m1-5 2 2m1-5 2 2',
  // 도면 분석(작업 D): 올리기, 진행 중(시계), 멈춤, 더하기
  upload: 'M12 16V4M7 9l5-5 5 5M4 15v5h16v-5',
  clock: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l3.5 2',
  stop: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM9 9h6v6H9z',
  plus: 'M12 5v14M5 12h14',
  // 도면 겹쳐 보기(4단계 작업 E): 확대·축소·맞춤
  zoomIn: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4M8 11h6M11 8v6',
  zoomOut: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4M8 11h6',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  // 집·분석 삭제(5단계 작업 3)
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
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
