import { Icon } from '@/components/icons'

// 공유 링크를 열 수 없을 때(없는 토큰, 꺼진 토큰, 모양이 틀린 토큰) 모두 이 화면 하나다(Review Focus 1).
// 어떤 경우인지 구별되는 문구·상태 코드·응답 크기 차이를 만들지 않도록 요청 값(쿠키·주소)을 읽지 않고
// 한국어와 English를 함께 보여 준다.
export default function SharedNotFound() {
  return (
    <main className="mx-auto w-full max-w-[640px] px-[18px] py-16">
      <div className="flex items-start gap-3 rounded-[var(--r-panel)] border border-line bg-surface px-[18px] py-5">
        <Icon name="info" size={20} className="mt-[2px] text-deep" />
        <div className="grid gap-3">
          <div lang="ko">
            <h1 className="m-0 text-[17px] font-semibold text-deep">이 링크는 더 이상 열 수 없습니다</h1>
            <p className="m-0 mt-1 text-muted">링크가 꺼졌거나 주소가 맞지 않습니다. 링크를 보낸 담당자에게 새 링크를 요청해 주세요.</p>
          </div>
          <div lang="en">
            <h2 className="m-0 text-[15px] font-semibold text-deep">This link can no longer be opened</h2>
            <p className="m-0 mt-1 text-muted">
              The link has been turned off or the address is incorrect. Please ask the person who sent it for a new link.
            </p>
          </div>
        </div>
      </div>
    </main>
  )
}
