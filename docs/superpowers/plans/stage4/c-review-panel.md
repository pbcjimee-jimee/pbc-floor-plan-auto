집 화면에 "확인할 항목" 패널을 만들고, 항목을 누르면 3D 뷰어가 그 층·방으로 가게 한다

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto`. 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다(`lib/analysis/`·`lib/actions/analyses.ts`, 에이전트 키트·`lib/houses/sheets.ts`). git 명령은 쓰지 않는다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 웹앱(Next.js 16 + Supabase)이다. Claude 에이전트가 도면을 분석해 집 초안을 만들 때, 도면에서 확신하지 못한 것을 `review.json`에 남긴다: 도면에서 확인할 것(`check`), 읽지 못해 가정한 값(`assumed`), 현장에서 재야 하는 것(`site`). 한 집에 30~40건쯤 나온다. 직원은 이 목록을 보며 초안을 확인하고 고친 뒤 저장한다. 틀린 수량이 확정값처럼 보이지 않게 하는 것이 이 패널의 목적이다.

지금 집 화면(`app/(app)/houses/[id]/page.tsx`)은 `HouseEditor`(집 줄 + 접히는 패널들 + 뷰어)로 돼 있고, 패널로 공유 링크와 천장고 수정이 있다. DB의 `houses`에는 `review`(`{items, resolved}`) 열이 이미 있다(기본값은 빈 목록).

## 먼저 읽을 것
1. `docs/superpowers/plans/2026-11-30-stage4-upload-analysis-review.md` — Global Constraints, Review Focus 5, "작업 사이의 약속"의 확인할 항목·뷰어·집 화면의 자리. 이 문서가 기준이다.
2. 프로젝트 `CLAUDE.md`, `docs/stage3-report.md`(지금 앱의 상태).
3. 지금 코드: `lib/houses/review.ts`(`ReviewItem`, `Review`, `parseReview`는 이미 있다), `lib/actions/houses.ts`(`getHouse`, `saveHouse`), `components/house-editor.tsx`(`useHouseEditor`, `sharePanel`·`editPanel` 자리, `dirty` 계산), `components/share-panel.tsx`와 `components/ceiling-editor.tsx`(접히는 패널의 모양과 접근성 처리의 본), `components/viewer-host.tsx`, `lib/i18n.ts`, `scripts/register-house.mjs`.
4. 뷰어: `viewer/app.js`의 `mount`와 돌려주는 핸들(`destroy, getView, setEstimate, setView`), 안에서 방을 고르는 `select()`와 `chooseLevel()`, `viewer/check-build.cjs`, `viewer/embed-sample.html`.
5. 실제 항목의 모습(이 PC에만 있는 참고 자료, 저장소에는 없다): `out/judge-3/review.json`(42건), `out/judge-3/house.json`.

## 만들 것
- **뷰어 핸들에 `focus(target)`**: `target = { level?: number; room?: string; opening?: string }`. 그 층을 고르고(`level`), 방이 있으면 그 방을 선택 상태로(강조와 읽어 보기 칸), 창호 번호가 있으면 그 창호를 선택 상태로 만든다. 모델 탭이 아니면 모델 탭으로 바꾼다. 없는 층·방·창호는 조용히 무시한다(Review Focus 5). 보기 상태가 바뀌면 `onView`가 불린다. `viewer/`의 소스를 고치고 `npm run build:viewer`로 `public/viewer/`를 다시 만든다. 단일 HTML 빌드와 `node viewer/check-build.cjs`가 계속 통과해야 하고, 기존 화면은 바뀌지 않는다.
- **`lib/actions/houses.ts`**: `getHouse`가 `review`(`parseReview`를 거친 것)와 `sheets`(`lib/houses/sheets.ts`의 `parseSheets`를 거친 것)를 함께 돌려준다. `saveHouse`의 입력에 선택 항목 `resolved: string[]`(확인한 항목 id들)를 더한다: 서버가 저장돼 있는 `review.items`는 그대로 두고 `resolved`만 바꾼다(없는 id는 버린다). 클라이언트가 보낸 항목 문구는 받지 않는다. `resolved`를 주지 않으면 `review`를 건드리지 않는다.
- **`components/house-editor.tsx`**: 컨텍스트에 `review`와 `setResolved(id, done)`를 더하고, 확인 표시가 바뀌면 `dirty`가 켜지고 저장하면 함께 저장된다. `reviewPanel` 자리를 더한다(패널 순서: 확인할 항목 → 공유 링크 → 천장고 수정. 계획이 정한 `overlayPanel`, `sourcePanel` 자리도 지금 열어 두되 비워 둔다). `sheets`도 컨텍스트에 싣는다(다음 작업이 쓴다).
- **`components/review-panel.tsx`**: 접히는 패널. 접힌 줄에 "확인할 항목"과 남은 수/전체 수가 보인다(예: "12 / 42 남음"). 항목이 하나라도 남아 있으면 처음부터 펼쳐 두고, 다 확인했거나 항목이 없으면 접어 둔다.
  - 종류 고르기: 전체, 도면 확인, 가정, 현장 확인(각각 남은 수). 남은 것만 보기.
  - 항목 한 줄: 확인 체크, 종류 표시(글자 + 아이콘, 색만으로 구분하지 않는다), 위치(층 이름, 방 이름 또는 창호 번호. 이름은 집 원본·표시 모델에서 찾고 없으면 id), 문구(언어에 맞는 것, 없으면 다른 언어), 근거 도면(`sheet`).
  - 위치가 있는 항목은 "3D에서 보기" 버튼: `viewer.current?.focus(where)`를 부르고 뷰어가 보이게 스크롤한다. 위치가 없는 항목에는 버튼이 없다.
  - 문구·도면 제목·방 이름은 글자 그대로 그린다(`dangerouslySetInnerHTML` 금지).
  - 항목이 없는 집(손으로 등록한 집)은 "이 집에는 확인할 항목이 없습니다"와 함께 접힌 채로 둔다.
  - 초안인데 남은 항목이 있을 때 "확인 완료로 저장"을 누르면 남은 수를 알려 주고 한 번 더 묻는다(그래도 저장할 수 있다).
- **집 화면**: `app/(app)/houses/[id]/page.tsx`에서 `reviewPanel`을 넣는다. 공유 화면(`/s/[token]`)에는 확인할 항목이 나가지 않는다(지금 그대로인지 확인만).
- **`scripts/register-house.mjs`**: `--review <review.json>`과 `--sheets <sheets.json>` 옵션(개발용. 분석 결과 폴더의 파일을 함께 등록해 화면을 확인한다).
- 문구는 `lib/i18n.ts`에 한국어/English. 클라이언트 컴포넌트는 문구를 props로 받는다.

## 시험
- Vitest: `parseReview`(배열과 `{items}` 두 형식, 틀린 항목 버리기, 같은 id, `where`가 틀리면 위치만 비움, `resolved`는 있는 id만, 상한), `saveHouse`가 `resolved`만 바꾸고 저장된 항목 문구를 그대로 둔다(클라이언트가 문구를 섞어 보내도 무시), `resolved`를 주지 않으면 `review`를 update에 넣지 않는다, `getHouse`가 `review`·`sheets`를 준다.
- 실제 화면(`npm run dev` → `http://localhost:3210`, **이 워커만 개발 서버를 쓴다**. gstack browse: `B=~/.claude/skills/gstack/browse/dist/browse.exe`, `$B goto`, `$B js`, `$B fill`, `$B console --errors`, `$B screenshot <png>`. 스크린샷은 `C:\Users\kjm12\AppData\Local\Temp\claude\6c3fe7f7498f81ab\a2a27a2f-20a0-40fb-a18a-e8157a025b97\scratchpad\`에). 로그인 화면에 `.env.local`의 `DEV_STAFF_EMAIL`·`DEV_STAFF_PASSWORD` 값을 넣는다(출력하지 않는다. 로그인 양식은 `document.querySelector('input[type=password]').form.requestSubmit()`으로 낸다).
  1. `npm run register-house -- out/judge-3/house.json --review out/judge-3/review.json --sheets out/judge-3/sheets.json`으로 분석 결과를 초안으로 등록한다(이 집의 `meta.id`는 Bellara 등록분과 다르다. 이미 있으면 `--replace`).
  2. 그 집을 열면 패널이 펼쳐져 있고 "42 / 42 남음"(실제 수)이 보인다. 종류별 수가 맞는다.
  3. 방을 가리키는 항목의 "3D에서 보기" → 뷰어가 그 층으로 바뀌고 그 방이 선택된다(뷰어의 층 버튼 상태와 읽어 보기 칸으로 확인). 창호 항목, 층만 있는 항목도 확인한다. 없는 방 id를 넣은 호출(`viewer.focus({level:9, room:'x'})`에 해당하는 것)에 콘솔 오류가 없다.
  4. 항목 두 개를 확인 표시 → 남은 수가 준다 → 저장 → 새로 고침 후 유지. 다시 풀어 저장.
  5. "남은 것만 보기", 종류 고르기가 동작한다.
  6. 문구에 `<img src=x onerror=alert(1)>`가 든 항목(개발용 DB에 그 한 건을 더한 사본으로 확인하고 되돌린다. 또는 `--review`에 줄 임시 파일을 스크래치패드에 만들어 등록)이 글자 그대로 보이고 실행되지 않는다(Review Focus 5).
  7. 손으로 등록한 Bellara(`6e39aac2-ce96-4208-893b-082fe46573b6`)는 패널이 접혀 있고 "확인할 항목이 없습니다".
  8. 폭 390·768·1280에서 가로 넘침 없음. 키보드로 체크·버튼·고르기에 닿고 포커스가 보인다. 체크를 바꾼 뒤 포커스가 그 체크에 남는다. 한국어/English. 콘솔 오류 없음. 공유 화면 응답에 `review`가 없다(공유 링크가 켜진 Bellara로 `curl`).
  9. 끝나면 개발 서버와 생성기 프로세스를 끈다(Windows에서는 부모만 끄면 자식이 남는다. 3210·8787 포트를 쓰는 프로세스가 없는지 확인한다). 등록한 분석 결과 집은 초안으로 남겨 둔다(다음 작업이 쓴다).

## 지킬 것
- Anthropic API를 부르지 않는다. `.env.local`·`viewer/.env`의 값을 출력하지 않는다.
- `npm run build`는 돌리지 않는다(개발 서버와 `.next`를 함께 쓴다. 빌드 확인은 조정자가 한다). `npm run typecheck`, `npm run lint`, `npm run test:run`, `node viewer/check-build.cjs`로 확인한다. `typecheck`에 `lib/analysis/`, `lib/actions/analyses.ts`, `tests/analysis-*`, `lib/houses/sheets.ts`, `tests/sheets.test.ts` 쪽 오류가 보이면 다른 워커가 작업 중인 것이니 고치지 말고 잠시 뒤 다시 돌린다.
- 고칠 수 있는 파일: `viewer/`, `public/viewer/`(빌드 산출물), `lib/actions/houses.ts`, `tests/houses-actions.test.ts`, `components/house-editor.tsx`, `components/review-panel.tsx`와 그에 딸린 새 컴포넌트, `components/icons.tsx`, `app/(app)/houses/[id]/page.tsx`, `lib/i18n.ts`, `scripts/register-house.mjs`, `tests/review.test.ts`. `lib/houses/review.ts`는 꼭 필요하면 고치되 무엇을 왜 바꿨는지 보고한다(다른 워커가 `parseReview`를 쓴다). 그 밖의 파일은 읽기만 한다.
- SQL을 실행하지 않는다. service role 키를 쓰지 않는다.
- 화면: `app/styles/tokens.css`의 토큰만 쓴다. 지금 패널들과 같은 모양. 44px 터치 영역, 보이는 포커스, 접근 가능한 이름.
- 문서·주석은 한국어, 파일은 UTF-8, 파일 이름 kebab-case, `any` 금지.

## 끝났다는 증거 (보고에 넣을 것)
- `npm run typecheck`, `npm run lint`, `npm run test:run`, `node viewer/check-build.cjs`의 마지막 줄.
- 화면 확인 1~9에서 읽은 값. 확인하지 못한 것은 그렇게 적는다.
- 등록한 분석 결과 집의 id.
- 다음 워커(도면 겹쳐 보기, 방·개구부 수정)가 알아야 할 것: `overlayPanel`·`sourcePanel` 자리에 끼우는 법, 컨텍스트에서 `sheets`를 읽는 법, `focus` 쓰는 법.
- 계획의 약속과 다르게 한 것.
