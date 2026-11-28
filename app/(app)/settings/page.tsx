import type { Metadata } from 'next'
import { CompanySettingsForm } from '@/components/company-settings-form'
import { Icon } from '@/components/icons'
import { getCompanySettings } from '@/lib/actions/settings'
import { requireUser } from '@/lib/auth/session'
import { CATS } from '@/lib/houses/estimate'
import { getLang, getMessages } from '@/lib/i18n'

export async function generateMetadata(): Promise<Metadata> {
  return { title: getMessages(await getLang()).settings.title }
}

const panelClass = 'rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-4'
const cellClass = 'border-b border-line px-[6px] py-[10px]'

// 설정: 회사 기본 단가·페인트 설정(작업 6 f). admin은 고치고 저장하며, staff에게는 읽기 전용 표만 보인다(저장 버튼 없음).
export default async function SettingsPage() {
  const user = await requireUser()
  const t = getMessages(await getLang()).settings
  const result = await getCompanySettings()
  const number = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 2 })
  const show = (n: number | null | undefined) => (n === null || n === undefined ? t.blank : number.format(n))

  return (
    <div className="mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] pb-10 max-[950px]:px-[18px] max-[430px]:px-[10px]">
      <h1 className="m-0 py-[26px] font-serif text-[clamp(36px,3.3vw,55px)] font-normal leading-[1.12] tracking-[-1.8px] max-[735px]:py-5 max-[735px]:text-[35px]">
        {t.title}
      </h1>
      <p className="m-0 mb-4 max-w-[70ch] text-muted">{t.intro}</p>

      {!result.ok ? (
        <p role="alert" className="m-0 flex items-start gap-2 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-6">
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          {t.loadFailed}
        </p>
      ) : user.role === 'admin' ? (
        <CompanySettingsForm
          initial={result.data}
          text={{
            ratesTitle: t.ratesTitle,
            ratesCaption: t.ratesCaption,
            colCat: t.colCat,
            colRate: t.colRate,
            doorEach: t.doorEach,
            doorEachHint: t.doorEachHint,
            paintTitle: t.paintTitle,
            coats: t.coats,
            coatsHint: t.coatsHint,
            spread: t.spread,
            spreadHint: t.spreadHint,
            perM2: t.perM2,
            save: t.save,
            saving: t.saving,
            saved: t.saved,
            saveFailed: t.saveFailed,
            invalidRate: t.invalidRate,
            invalidCoats: t.invalidCoats,
            invalidSpread: t.invalidSpread,
            fixFields: t.fixFields,
            cats: t.cats,
          }}
        />
      ) : (
        <div className="grid gap-4">
          <p className="m-0 flex items-start gap-2 rounded-[var(--r-button)] border border-line bg-surface px-3 py-[10px] text-[13px]">
            <Icon name="info" size={18} className="mt-px text-muted" />
            {t.readOnly}
          </p>
          <section className={panelClass}>
            <h2 className="m-0 text-[15px] font-[650]">{t.ratesTitle}</h2>
            <p className="m-0 mt-1 text-[13px] text-muted">{t.ratesCaption}</p>
            <table className="mt-2 w-full max-w-[520px] border-collapse text-[13px]">
              <thead>
                <tr className="text-[11px] text-muted">
                  <th scope="col" className={`${cellClass} text-left font-semibold`}>
                    {t.colCat}
                  </th>
                  <th scope="col" className={`${cellClass} text-right font-semibold`}>
                    {t.colRate} ({t.perM2})
                  </th>
                </tr>
              </thead>
              <tbody>
                {CATS.map((c) => (
                  <tr key={c}>
                    <th scope="row" className={`${cellClass} text-left font-normal`}>
                      {t.cats[c]}
                    </th>
                    <td className={`${cellClass} text-right tabular-nums`}>{show(result.data.rates[c])}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" className={`${cellClass} text-left font-normal`}>
                    {t.doorEach}
                  </th>
                  <td className={`${cellClass} text-right tabular-nums`}>{show(result.data.doorEach)}</td>
                </tr>
              </tbody>
            </table>
          </section>
          <section className={panelClass}>
            <h2 className="m-0 text-[15px] font-[650]">{t.paintTitle}</h2>
            <dl className="m-0 mt-2 grid max-w-[520px] grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[13px]">
              <dt>{t.coats}</dt>
              <dd className="m-0 text-right tabular-nums">{result.data.coats}</dd>
              <dt>{t.spread}</dt>
              <dd className="m-0 text-right tabular-nums">{number.format(result.data.spread)}</dd>
            </dl>
          </section>
        </div>
      )}
    </div>
  )
}
