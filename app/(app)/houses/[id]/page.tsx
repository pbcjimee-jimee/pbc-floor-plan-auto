import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CeilingEditor } from '@/components/ceiling-editor'
import { HouseEditor } from '@/components/house-editor'
import { Icon } from '@/components/icons'
import { NotesPanel } from '@/components/notes-panel'
import { OverlayPanel } from '@/components/overlay-panel'
import { PaintScopePanel } from '@/components/paint-scope-panel'
import { ReviewPanel } from '@/components/review-panel'
import { SharePanel } from '@/components/share-panel'
import { SourceEditor } from '@/components/source-editor'
import { VersionsPanel } from '@/components/versions-panel'
import { getHouse } from '@/lib/actions/houses'
import { listNotes } from '@/lib/actions/notes'
import { getShare } from '@/lib/actions/shares'
import { requireUser } from '@/lib/auth/session'
import { parseView } from '@/lib/houses/view'
import { getLang, getMessages } from '@/lib/i18n'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

// 한 요청 안에서 generateMetadata와 페이지가 같은 결과를 쓴다.
const loadHouse = cache((id: string) => getHouse(id))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const result = await loadHouse((await params).id)
  return { title: result.ok ? result.data.title : getMessages(await getLang()).houses.title }
}

// 층 이름(표시 모델의 meta.levels: {ko, en}). 형식이 다르면 층 번호를 쓴다.
function levelNames(levels: unknown[], lang: 'ko' | 'en'): string[] {
  return levels.map((level, index) => {
    if (level && typeof level === 'object') {
      const { ko, en } = level as { ko?: unknown; en?: unknown }
      const name = lang === 'en' ? (en ?? ko) : (ko ?? en)
      if (typeof name === 'string' && name) return name
    }
    return String(index)
  })
}

// 집 화면: 서버에서 집을 읽어 편집기(뷰어 포함)에 넘긴다. 보기 상태는 주소의 쿼리에서 읽는다.
// 수정 패널: 천장고 수정. 도장 제외·옵션 항목은 뷰어 안(물량표 탭)에 있다.
// 공유 패널(작업 7): 살아 있는 공유 링크(서버에서 읽은 처음 상태)와 링크 복사·끄기·새로 발급.
// 메모 패널(5단계 작업 6): 직원만 보는 내부 메모. 서버에서 읽은 목록으로 시작하고 추가·수정·삭제는 바로 저장된다. 공유 화면에는 나가지 않는다.
// 도장 범위 패널(2026-12-04 작업 4, 맨 위): 칠할 곳 고르기와 층별 외벽 재료. 범위는 저장 버튼으로 저장되고 공유 화면에도 간다.
// 저장 기록 패널(5단계 묶음 6, 공유 링크 아래): 저장본 목록과 되돌리기. 처음 펼칠 때 목록을 읽는다. 공유 화면에는 나가지 않는다.
// 확인할 항목 패널(4단계 작업 C): 분석 에이전트가 남긴 항목과 확인 표시. 공유 화면(/s/[token])에는 나가지 않는다.
// 방·개구부 수정과 도면 겹쳐 보기(4단계 작업 E): 집 원본을 고쳐 다시 계산, 평면 도면 위에 방 직사각형. 공유 화면에는 나가지 않는다.
export default async function HousePage({ params, searchParams }: Props) {
  await requireUser()
  const { id } = await params
  const lang = await getLang()
  const messages = getMessages(lang)
  const result = await loadHouse(id)

  if (!result.ok) {
    if (result.error.code === 'not_found' || result.error.code === 'validation') notFound()
    return (
      <div className="mx-auto w-full max-w-[1560px] px-[clamp(16px,3.4vw,64px)] py-10 max-[950px]:px-[18px] max-[430px]:px-[10px]">
        <p
          role="alert"
          className="m-0 flex items-start gap-2 rounded-[var(--r-panel)] border border-[var(--invalid)] bg-surface px-[18px] py-6"
        >
          <Icon name="alert" size={18} className="mt-px text-[var(--invalid)]" />
          {messages.house.loadFailed}
        </p>
      </div>
    )
  }

  const { source, model, estimate, review, sheets, title, locality, status } = result.data
  const t = messages.house
  const [share, notes] = await Promise.all([getShare(result.data.id), listNotes(result.data.id)])

  return (
    <HouseEditor
      house={{ id: result.data.id, title, locality, status, source, model, estimate, review, sheets }}
      view={parseView(await searchParams)}
      lang={lang}
      text={{
        back: t.back,
        backLabel: t.backLabel,
        barLabel: t.barLabel,
        statusLabel: t.statusLabel,
        statusDraft: messages.houses.status.draft,
        statusConfirmed: messages.houses.status.confirmed,
        tabsLabel: t.tabsLabel,
        tabModel: t.tabModel,
        tabQuote: t.tabQuote,
        save: t.save,
        saving: t.saving,
        saved: t.saved,
        unsaved: t.unsaved,
        confirm: t.confirm,
        revert: t.revert,
        saveFailed: t.saveFailed,
        historyNotSaved: t.historyNotSaved,
        leaveConfirm: t.leaveConfirm,
        confirmRemaining: t.confirmRemaining,
      }}
      viewerText={{ label: t.viewerLabel, loading: t.viewerLoading, failed: t.viewerFailed, retry: t.viewerRetry }}
      scopePanel={
        <PaintScopePanel
          text={messages.scopePanel}
          scopeText={messages.paintScope}
          lang={lang}
          levelNames={levelNames(model.meta.levels, lang)}
        />
      }
      reviewPanel={<ReviewPanel text={messages.review} lang={lang} />}
      notesPanel={<NotesPanel initial={notes.ok ? notes.data : []} initialError={!notes.ok} lang={lang} text={messages.notes} />}
      sharePanel={<SharePanel initial={share.ok ? share.data : null} initialError={!share.ok} text={messages.share} />}
      versionsPanel={
        <VersionsPanel
          lang={lang}
          text={{ ...messages.versions, statusDraft: messages.houses.status.draft, statusConfirmed: messages.houses.status.confirmed }}
        />
      }
      editPanel={
        <section aria-label={t.editLabel} className="grid gap-3">
          <CeilingEditor text={messages.ceiling} lang={lang} levelNames={levelNames(model.meta.levels, lang)} />
        </section>
      }
      sourcePanel={<SourceEditor text={messages.sourceEdit} lang={lang} />}
      overlayPanel={<OverlayPanel text={messages.overlay} lang={lang} />}
    />
  )
}
