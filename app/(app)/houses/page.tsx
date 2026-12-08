import type { Metadata } from 'next'
import Link from 'next/link'
import { DeleteButton, type DeleteButtonText } from '@/components/delete-button'
import { Icon } from '@/components/icons'
import { AnalysisStatusBadge, StatusBadge } from '@/components/status-badge'
import { listAnalyses, type AnalysisView } from '@/lib/actions/analyses'
import { listHouses } from '@/lib/actions/houses'
import { isTerminal, statusLabel, statusTone } from '@/lib/analysis/progress-view'
import { requireUser } from '@/lib/auth/session'
import { getLang, getMessages, type Messages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).houses.title }
}

const pageClass =
  'mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]'
const headClass = 'px-[14px] py-[10px] text-left text-[12px] font-semibold text-muted max-[640px]:px-[10px]'
const cellClass = 'border-t border-line px-[14px] py-[10px] align-middle max-[640px]:px-[10px]'

const linkButton =
  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[12px] font-semibold text-ink no-underline hover:brightness-[.92] active:translate-y-px'

// 최근 분석(작업 D). DB에 적힌 마지막 상태를 보인다(이 화면은 상태를 묻지 않는다).
// 끝난 것 중 집이 있으면 집으로, 그 밖에는 진행 화면으로 간다. 파일 이름은 고객 PDF의 이름이라 글자로만 그린다.
// 관리자에게는 집이 없는 분석(만들다 만 것·실패·멈춤)에 삭제 버튼을 보인다. 집이 딸린 분석은 집을 지울 때 함께 지워진다.
const BUSY = new Set(['starting', 'running', 'collecting'])

function RecentAnalyses({
  analyses,
  t,
  date,
  usd,
  deleteText,
}: {
  analyses: AnalysisView[]
  t: Messages['analysis']
  date: Intl.DateTimeFormat
  usd: Intl.NumberFormat
  /** 관리자일 때만 준다(삭제 버튼의 글자). */
  deleteText: DeleteButtonText | null
}) {
  const l = t.list
  return (
    <section aria-labelledby="recent-analyses" className="mt-10">
      <h2 id="recent-analyses" className="m-0 text-[20px] font-semibold text-deep">
        {l.title}
      </h2>
      <p className="m-0 mt-1 mb-3 break-keep text-[13px] text-muted">{l.intro}</p>
      <div className="overflow-hidden rounded-[var(--r-panel)] border border-line bg-surface">
        <table className="w-full table-fixed border-collapse">
          <caption className="sr-only">{l.caption}</caption>
          <thead>
            <tr>
              <th scope="col" className={headClass}>
                {l.colFile}
              </th>
              <th scope="col" className={`${headClass} w-[190px] max-[640px]:hidden`}>
                {l.colStatus}
              </th>
              <th scope="col" className={`${headClass} w-[200px] max-[640px]:hidden`}>
                {l.colCreated}
              </th>
              <th scope="col" className={`${headClass} w-[140px] max-[640px]:hidden`}>
                {l.colCost}
              </th>
              <th scope="col" className={`${headClass} text-right ${deleteText ? 'w-[230px] max-[640px]:w-[156px]' : 'w-[130px] max-[640px]:w-[104px]'}`}>
                <span className="sr-only">{l.colOpen}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {analyses.map((a) => {
              const inProgress = !isTerminal(a.status)
              const status = (
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                  <AnalysisStatusBadge tone={statusTone(a.status)} label={statusLabel(a, t.progress)} stopped={a.status === 'stopped'} />
                  {inProgress ? <span className="text-[12px] text-muted">{l.lastRecorded}</span> : null}
                </span>
              )
              const created = <time dateTime={a.createdAt}>{date.format(new Date(a.createdAt))}</time>
              const cost = (
                <span className="font-[family-name:var(--mono)]">
                  {usd.format(a.costUsd)} / {usd.format(a.budgetUsd)}
                </span>
              )
              const house = a.status === 'done' && a.houseId
              const href = house ? `/houses/${a.houseId}` : `/analyses/${a.id}`
              const label = house ? l.openHouse : inProgress ? l.openProgress : l.openDetail
              return (
                <tr key={a.id}>
                  <th scope="row" className={`${cellClass} text-left font-normal`}>
                    <span className="block break-all font-semibold">{a.pdfName}</span>
                    {/* 좁은 화면: 상태·시작한 때·금액을 이름 아래에 */}
                    <span className="mt-[6px] hidden text-[12px] text-muted max-[640px]:block">{status}</span>
                    <span className="mt-1 hidden flex-wrap gap-x-2 text-[12px] text-muted max-[640px]:flex">
                      <span>
                        <span className="sr-only">{l.colCreated}: </span>
                        {created}
                      </span>
                      <span>
                        <span className="sr-only">{l.colCost}: </span>
                        {cost}
                      </span>
                    </span>
                  </th>
                  <td className={`${cellClass} max-[640px]:hidden`}>{status}</td>
                  <td className={`${cellClass} text-[13px] text-muted max-[640px]:hidden`}>{created}</td>
                  <td className={`${cellClass} text-[13px] max-[640px]:hidden`}>{cost}</td>
                  <td className={`${cellClass} text-right`}>
                    <span className="flex flex-wrap items-center justify-end gap-2">
                      <Link href={href} className={`${linkButton} text-center leading-[1.2]`}>
                        {label}
                        <span className="sr-only">: {a.pdfName}</span>
                      </Link>
                      {deleteText && !a.houseId && !BUSY.has(a.status) ? (
                        <DeleteButton kind="analysis" id={a.id} name={a.pdfName} text={deleteText} />
                      ) : null}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// 집 목록. 좁은 화면(640px 이하)에서는 지역·상태·고친 때를 제목 칸 아래에 모아 세 칸으로 줄인다
// (같은 표를 유지하고 가로로 넘치지 않게). 위에 "새 도면 분석"(주요 동작), 아래에 최근 분석.
export default async function HousesPage() {
  // 레이아웃은 화면을 옮길 때 다시 그려지지 않으므로 페이지도 직접 확인한다.
  const user = await requireUser()
  const lang = await getLang()
  const messages = getMessages(lang)
  const t = messages.houses
  // 삭제는 관리자만(서버 action과 DB 권한도 같다).
  const r = messages.remove
  const deleteText = (kind: 'house' | 'analysis'): DeleteButtonText | null =>
    user.role !== 'admin'
      ? null
      : {
          button: r.button,
          title: kind === 'house' ? r.houseTitle : r.analysisTitle,
          intro: kind === 'house' ? r.houseIntro : r.analysisIntro,
          items: kind === 'house' ? r.houseItems : r.analysisItems,
          target: r.target,
          cancel: r.cancel,
          confirm: r.confirm,
          working: r.working,
          done: r.done,
          doneSkipped: r.doneSkipped,
          close: r.close,
          failed: messages.errors.deleteFailed,
        }
  const houseDelete = deleteText('house')
  const [result, analyses] = await Promise.all([listHouses(), listAnalyses()])
  const usd = new Intl.NumberFormat(lang === 'en' ? 'en-AU' : 'ko-KR', {
    style: 'currency',
    currency: 'USD',
    currencyDisplay: 'narrowSymbol',
  })

  const date = new Intl.DateTimeFormat(lang === 'en' ? 'en-AU' : 'ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Australia/Sydney',
  })

  return (
    <div className={pageClass}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-[26px] max-[735px]:py-5">
        <div className="flex flex-wrap items-baseline gap-x-4">
          {/* tabIndex: 집·분석을 지운 뒤 포커스를 여기로 옮긴다(지운 줄의 버튼은 사라진다). */}
          <h1
            tabIndex={-1}
            className="m-0 font-serif text-[clamp(36px,3.3vw,55px)] font-normal leading-[1.12] tracking-[-1.8px] max-[735px]:text-[35px]"
          >
            {t.title}
          </h1>
          {result.ok && result.data.length > 0 ? <p className="m-0 text-muted">{t.count(result.data.length)}</p> : null}
        </div>
        <Link
          href="/analyses/new"
          className="inline-flex min-h-[44px] items-center justify-center gap-[7px] rounded-[var(--r-button)] bg-deep px-[16px] font-semibold text-[var(--on-deep)] no-underline hover:brightness-[.92] active:translate-y-px"
        >
          <Icon name="plus" size={16} />
          {messages.analysis.list.newAnalysis}
        </Link>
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
                <th scope="col" className={`${headClass} text-right ${houseDelete ? 'w-[210px] max-[640px]:w-[136px]' : 'w-[110px] max-[640px]:w-[84px]'}`}>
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
                    <th scope="row" className={`${cellClass} text-left font-normal`}>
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
                    </th>
                    <td className={`${cellClass} break-words max-[640px]:hidden`}>{locality}</td>
                    <td className={`${cellClass} max-[640px]:hidden`}>{status}</td>
                    <td className={`${cellClass} text-[13px] text-muted max-[640px]:hidden`}>{updated}</td>
                    <td className={`${cellClass} text-right`}>
                      <span className="flex flex-wrap items-center justify-end gap-2">
                        <Link
                          href={`/houses/${house.id}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-[6px] rounded-[var(--r-button)] border border-[var(--line-control)] bg-[var(--surface-white)] px-[12px] font-semibold text-ink no-underline hover:brightness-[.92] active:translate-y-px"
                        >
                          {t.open}
                          <span className="sr-only">: {house.title}</span>
                          <Icon name="arrow" size={15} className="max-[640px]:hidden" />
                        </Link>
                        {houseDelete ? <DeleteButton kind="house" id={house.id} name={house.title} text={houseDelete} /> : null}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {analyses.ok && analyses.data.length > 0 ? (
        <RecentAnalyses analyses={analyses.data} t={messages.analysis} date={date} usd={usd} deleteText={deleteText('analysis')} />
      ) : !analyses.ok ? (
        <p role="alert" className="mt-10 flex items-start gap-2 text-[13px]">
          <Icon name="alert" size={16} className="mt-px text-[var(--invalid)]" />
          {messages.analysis.list.loadFailed}
        </p>
      ) : null}
    </div>
  )
}
