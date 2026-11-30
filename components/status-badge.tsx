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

export type AnalysisTone = 'waiting' | 'progress' | 'done' | 'problem'

// 분석 상태 표시(작업 D). 집 상태와 같은 모양이고, 아이콘·테두리 모양(점선/실선)·글자로 구분한다.
//   waiting  시작 대기(점선, 정보)   progress 진행 중(점선, 시계)
//   done     완료(실선, 체크)        problem  실패·멈춤(실선 경고색 테두리, 경고/멈춤 아이콘)
export function AnalysisStatusBadge({ tone, label, stopped = false }: { tone: AnalysisTone; label: string; stopped?: boolean }) {
  const look: Record<AnalysisTone, string> = {
    waiting: 'border-dashed border-[var(--line-control)] bg-[var(--surface-white)] text-ink',
    progress: 'border-dashed border-[var(--accent-border)] bg-[var(--surface-selected)] text-ink',
    done: 'border-deep bg-[var(--surface-aside)] text-deep',
    problem: 'border-[var(--invalid)] bg-[var(--surface-white)] text-ink',
  }
  const icon = tone === 'done' ? 'check' : tone === 'progress' ? 'clock' : tone === 'waiting' ? 'info' : stopped ? 'stop' : 'alert'
  return (
    <span
      className={
        'inline-flex items-center gap-[5px] rounded-[var(--r-chip)] border px-[7px] py-[3px] text-[12px] font-semibold leading-[1.2] ' +
        look[tone]
      }
    >
      <Icon name={icon} size={13} className={tone === 'problem' ? 'text-[var(--invalid)]' : undefined} />
      {label}
    </span>
  )
}
