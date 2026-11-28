import type { Metadata } from 'next'
import Link from 'next/link'
import { Icon } from '@/components/icons'
import { StatusBadge } from '@/components/status-badge'
import { listHouses } from '@/lib/actions/houses'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).houses.title }
}

const pageClass =
  'mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'
const headClass = 'px-[14px] py-[10px] text-left text-[12px] font-semibold text-muted max-[640px]:px-[10px]'
const cellClass = 'border-t border-line px-[14px] py-[10px] align-middle max-[640px]:px-[10px]'

// 집 목록. 좁은 화면(640px 이하)에서는 지역·상태·고친 때를 제목 칸 아래에 모아 세 칸으로 줄인다
// (같은 표를 유지하고 가로로 넘치지 않게).
export default async function HousesPage() {
  // 레이아웃은 화면을 옮길 때 다시 그려지지 않으므로 페이지도 직접 확인한다.
  await requireUser()
  const lang = await getLang()
  const t = getMessages(lang).houses
  const result = await listHouses()

  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-AU' : 'ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Australia/Sydney',
  })

  return (
    <div className={pageClass}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="m-0 py-[26px] font-serif text-[clamp(36px,3.3vw,55px)] font-normal leading-[1.12] tracking-[-1.8px] max-[735px]:py-5 max-[735px]:text-[35px]">
          {t.title}
        </h1>
        {result.ok && result.data.length > 0 ? <p className="m-0 text-muted">{t.count(result.data.length)}</p> : null}
      </div>

      {!result.ok ? (
        <section
          role="alert"
          className="flex items-start gap-2 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-6"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          <p className="m-0">{t.loadFailed}</p>
        </section>
      ) : result.data.length === 0 ? (
        <section className="rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-10 text-center">
          <p className="m-0 font-semibold">{t.empty}</p>
          <p className="m-0 mt-2 text-muted">{t.emptyHint}</p>
        </section>
      ) : (
        <div className="overflow-hidden rounded-[var(--r-panel)] border border-line bg-surface">
          <table className="w-full table-fixed border-collapse">
            <caption className="sr-only">{t.caption}</caption>
            <thead>
              <tr>
                <th scope="col" className={headClass}>
                  {t.colTitle}
                </th>
                <th scope="col" className={`${headClass} w-[22%] max-[640px]:hidden`}>
                  {t.colLocality}
                </th>
                <th scope="col" className={`${headClass} w-[130px] max-[640px]:hidden`}>
                  {t.colStatus}
                </th>
                <th scope="col" className={`${headClass} w-[200px] max-[640px]:hidden`}>
                  {t.colUpdated}
                </th>
                <th scope="col" className={`${headClass} w-[110px] text-right max-[640px]:w-[84px]`}>
                  <span className="sr-only">{t.colOpen}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {result.data.map((house) => {
                const updated = <time dateTime={house.updatedAt}>{date.format(new Date(house.updatedAt))}</time>
                const status = <StatusBadge status={house.status} label={t.status[house.status]} />
                const locality = house.locality || <span className="text-muted">{t.noLocality}</span>
                return (
                  <tr key={house.id}>
                    <td className={cellClass}>
                      <span className="block break-words font-semibold">{house.title}</span>
                      {/* 좁은 화면: 지역·상태·고친 때를 제목 아래에 */}
                      <span className="mt-1 hidden text-[13px] text-muted max-[640px]:block">{locality}</span>
                      <span className="mt-[6px] hidden flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted max-[640px]:flex">
                        {status}
                        <span>
                          <span className="sr-only">{t.colUpdated}: </span>
                          {updated}
                        </span>
                      </span>
                    </td>
                    <td className={`${cellClass} break-words max-[640px]:hidden`}>{locality}</td>
                    <td className={`${cellClass} max-[640px]:hidden`}>{status}</td>
                    <td className={`${cellClass} text-[13px] text-muted max-[640px]:hidden`}>{updated}</td>
                    <td className={`${cellClass} text-right`}>
                      <Link
                        href={`/houses/${house.id}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[12px] font-semibold text-ink no-underline hover:brightness-[.92] active:translate-y-px"
                      >
                        {t.open}
                        <span className="sr-only">: {house.title}</span>
                        <Icon name="arrow" size={15} className="max-[640px]:hidden" />
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
