import type { HouseStatus } from '@/lib/supabase/database.types'
import { Icon } from './icons'

// 집 상태 표시(초안/확인 완료). 색만으로 알리지 않게 아이콘 모양과 글자, 테두리 모양(점선/실선)을 함께 바꾼다.
// 서버·클라이언트 컴포넌트 모두에서 쓴다(글자는 props로 받는다).
export function StatusBadge({ status, label }: { status: HouseStatus; label: string }) {
  const confirmed = status === 'confirmed'
  return (
    <span
      className={
        'inline-flex items-center gap-[5px] whitespace-nowrap rounded-[var(--r-chip)] border px-[7px] py-[3px] text-[12px] font-semibold leading-none ' +
        (confirmed
          ? 'border-deep bg-[var(--surface-aside)] text-deep'
          : 'border-dashed border-[var(--accent-border)] bg-[var(--surface-selected)] text-ink')
      }
    >
      <Icon name={confirmed ? 'check' : 'draft'} size={13} />
      {label}
    </span>
  )
}
