집 화면에 "도면 겹쳐 보기"와 "방·개구부 수정" 패널을 만든다

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto`. 지금 이 폴더에서 일하는 다른 워커는 없다. git 명령은 쓰지 않는다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 웹앱(Next.js 16 + Supabase)이다. Claude 에이전트가 도면을 분석해 집 초안을 만들면, 직원이 집 화면에서 확인하고 고쳐 저장한다. 집 화면에는 지금 확인할 항목, 공유 링크, 회사 기본 단가, 천장고 수정 패널이 있다. 이 작업은 직원이 초안을 검증하고 고치는 데 필요한 두 가지를 더한다.

1. **도면 겹쳐 보기** — 층마다 그 층의 평면 도면 이미지 위에 에이전트가 잡은 방 직사각형을 그려, 벽선과 맞는지 눈으로 확인한다(보기 전용). 에이전트는 방을 "벽 중심선에 맞춘 직사각형 묶음"으로 적는데, 좌표를 조금만 잘못 읽어도 면적이 달라진다. 숫자만 봐서는 알 수 없고 도면 위에 겹쳐 봐야 보인다.
2. **방·개구부 수정** — 틀린 값을 고친다: 방 이름, 바닥 RL, 욕실 여부, 창·문의 폭·높이·창대와 종류, 층별 외벽 마감(도장하는 외벽인지). 고치면 생성기가 면적을 다시 만든다.

수량 계산은 파이썬 생성기 한 곳에서만 한다. 화면은 집 원본(`source`)을 고쳐 `previewModel`로 표시 모델을 다시 받는다.

## 먼저 읽을 것
1. `docs/superpowers/plans/2026-11-30-stage4-upload-analysis-review.md` — Global Constraints, "작업 사이의 약속"의 도면 장·집 화면의 자리. 이 문서가 기준이다.
2. 프로젝트 `CLAUDE.md`, `docs/house-format.md`(`levels`의 `extFinish`, `rooms`의 `name`·`rl`·`wet`·`rects`, `openings`의 `w`·`h`·`sill`·`kind`).
3. 지금 코드: `components/house-editor.tsx`(`useHouseEditor()`: `source, model, sheets, review, viewer, viewerBox, updateSource, …`와 `sourcePanel`·`overlayPanel` 자리), `components/ceiling-editor.tsx`(집 원본을 고쳐 다시 계산하는 패널의 본: 바꾼 칸을 모아 "다시 계산" 한 번, 생성기 오류를 그 자리에 보이기), `lib/houses/source-edit.ts`(`setCeilingHeight`, `ceilingRooms`), `lib/houses/sheets.ts`(`planSheetForLevel`, `roomOutlines`, `rectsOnPage`, `houseToPage`), `lib/actions/houses.ts`(`previewModel`, `getHouse`), `components/review-panel.tsx`(패널 모양, 목록 높이 처리), `app/(app)/houses/[id]/page.tsx`, `lib/i18n.ts`, `lib/supabase/server.ts`.
4. 생성기가 무엇을 거부하는지: `generator/fpgen/source.py`의 `validate`, `api/generate.py`의 추가 검사(천장이 바닥보다 낮은 방).
5. 확인에 쓸 집: 개발용 DB에 분석 결과로 등록된 초안 `cd4623bb-d995-478e-815f-e3d7d2151726`(4 Bellara, 3개 층, 확인할 항목 42건, 도면 장 15장. 미리보기 이미지는 아직 Storage에 없다). 그 분석의 원래 산출물은 이 PC의 `out/judge-3/`에 있다(`page-01.png`~`page-15.png`, `sheets.json`, `log.md`. 저장소에는 없고 고객 도면에서 나온 것이라 저장소에 복사하지 않는다).

## 만들 것
### 도면 겹쳐 보기
- **미리보기 주소**: `lib/actions/houses.ts`에 `getSheetPreviewUrls(houseId)`를 더한다: `requireUser()` 뒤 그 집의 `sheets`에서 `preview`가 있는 장마다 Storage `previews` 버킷의 서명된 주소(유효 1시간)를 만들어 `{ page, url }[]`로 돌려준다. 경로가 `<그 집 id>/`로 시작하지 않는 `preview`는 버린다(다른 집의 이미지를 가리키지 못하게).
- **`components/overlay-panel.tsx`**(`overlayPanel` 자리, 접힌 채로 시작): 펼칠 때 미리보기 주소를 받아 온다.
  - 층 고르기(집 원본의 층 이름). 고른 층의 평면 장을 `planSheetForLevel(sheets, level)`로 찾는다.
  - 그 장의 미리보기 이미지를 깔고, 그 위에 SVG로 그 층 방들의 직사각형을 그린다: `roomOutlines(source, level)`의 `rects`를 `rectsOnPage(toHouse, rects)`로 쪽 좌표(pt)로 바꾸고, SVG의 `viewBox`를 쪽 크기(`0 0 width height`)로 두면 이미지와 같은 좌표가 된다. 방마다 테두리와 옅은 채움, 방 이름(한 방이 여러 직사각형이면 가장 큰 것에). 색은 토큰에서 고르고 도면 선 위에서 읽히게 한다.
  - `aligned: false`면(에이전트가 이 장의 좌표 변환을 적지 않아 쪽 순서로 짝지은 것) "이 층은 도면과의 정렬이 확인되지 않았습니다. 겹친 위치가 어긋날 수 있습니다"를 보인다.
  - 방을 누르면(또는 키보드로 고르면) 그 방의 이름·바닥 RL·직사각형 수를 보여 주고 "3D에서 보기"(`viewer.current?.focus({ level, room })`)를 준다.
  - 확대·축소·맞춤 버튼과 끌어서 옮기기(마우스·터치), 방 채움 켜고 끄기. 새 라이브러리 없이 한다.
  - 평면 장이 없는 층, 미리보기 이미지가 없는 장(손으로 등록한 집, 올리기에 실패한 장), 주소를 받지 못한 경우를 각각 글자로 알린다. 이미지가 없어도 방 직사각형만으로는 그리지 않는다(도면 없이 겹쳐 보기는 뜻이 없다).
  - 이미지의 `alt`는 장 제목(글자 그대로)이고, SVG의 방들에는 접근 가능한 이름이 있다. 장 제목과 방 이름은 고객 도면에서 온 글자다. React 글자로만 그린다.
- **개발용 미리보기 올리기**: `scripts/register-house.mjs`에 `--previews <폴더>` 옵션을 더한다: 폴더의 `page-NN.png`를 Storage `previews`의 `<house_id>/page-NN.png`로 올리고(DEV_ADMIN 로그인, 덮어쓰기) 그 집 `sheets`의 해당 장에 `preview` 경로를 적는다. `--sheets`와 함께 쓸 수 있다.

### 방·개구부 수정
- **`lib/houses/source-edit.ts`**에 순수 함수를 더한다(원본을 바꾸지 않고 새 객체를 돌려준다. 다른 키는 그대로 둔다. 대상이 없거나 값이 틀리면 오류):
  - `setRoomName(source, roomId, { ko, en })`, `setRoomFloorRl(source, roomId, rl)`, `setRoomWet(source, roomId, wet)`
  - `setOpening(source, openingId, { w?, h?, sill?, kind? })` — `kind`는 `window | door | entryDoor | garageDoor`
  - `setLevelExtFinish(source, level, 'clad' | 'render')`
  - 목록용: `editableRooms(source)`, `editableOpenings(source)`, `editableLevels(source)`(화면이 그릴 값만)
- **`components/source-editor.tsx`**(`sourcePanel` 자리, 접힌 채로 시작). 천장고 수정과 같은 방식: 바꾼 칸을 모아 "다시 계산" 한 번 → `previewModel(새 source)` → 성공하면 `updateSource(source, model)`(뷰어가 다시 올라오고 저장 버튼이 켜진다), 실패하면 생성기가 준 메시지를 그 자리에 보이고 아무것도 바꾸지 않는다.
  - 층별 외벽 마감: 층마다 "도장하는 외벽(클래딩·도장 렌더)" / "도장하지 않는 외벽(컬러 렌더·석재)".
  - 방: 층별 표. 이름(한국어, English), 바닥 RL(m), 욕실 여부(벽 타일이라 벽 도장에서 빠진다는 설명).
  - 창·문: 층별 표. 번호, 종류, 폭·높이·창대(m). 종류를 바꾸면 산정이 달라진다는 점을 한 줄로 알린다(문은 문짝 양면, 현관문·차고문은 산정 제외).
  - 입력 검사(숫자, 범위: 폭·높이 0.2~8 m, 창대 0~4 m, RL은 −50~500, 이름 100자 이하)와 칸별 안내. 바꾼 칸 수를 접힌 줄에 보인다.
  - 방이 30개, 창호가 40개쯤 되므로 표는 층별로 나누고 패널 안에서 스크롤한다. 좁은 화면에서 가로로 넘치지 않거나 표 안에서만 스크롤한다.
- 집 화면(`app/(app)/houses/[id]/page.tsx`)에 두 패널을 넣는다. 패널 순서는 확인할 항목 → 공유 링크 → 천장고 수정 → 방·개구부 수정 → 도면 겹쳐 보기.
- 문구는 `lib/i18n.ts`에 한국어/English. 클라이언트 컴포넌트는 문구를 props로 받는다.

## 시험
- Vitest: `source-edit`의 새 함수(대상만 바뀜, 다른 키 보존, 원본 불변, 없는 대상·틀린 값 거부), `getSheetPreviewUrls`(로그인 없으면 거부, 다른 집 경로 버림, `preview` 없는 장 제외), `editable*`가 `houses/sample-plan-only/house.json`과 `houses/bellara/house.json`에서 던지지 않는다.
- 실제 화면(`npm run dev` → `http://localhost:3210`. gstack browse: `B=~/.claude/skills/gstack/browse/dist/browse.exe`, `$B goto`, `$B js`, `$B fill`, `$B console --errors`, `$B screenshot <png>`. 스크린샷은 `C:\Users\kjm12\AppData\Local\Temp\claude\6c3fe7f7498f81ab\a2a27a2f-20a0-40fb-a18a-e8157a025b97\scratchpad\`에. 스크린샷을 직접 열어 눈으로 본다). 로그인은 `.env.local`의 `DEV_STAFF_EMAIL`·`DEV_STAFF_PASSWORD`(출력하지 않는다. 양식은 `document.querySelector('input[type=password]').form.requestSubmit()`으로 낸다).
  1. `npm run register-house -- out/judge-3/house.json --replace --review out/judge-3/review.json --sheets out/judge-3/sheets.json --previews out/judge-3`로 그 초안(`cd4623bb-…`)에 미리보기를 붙인다.
  2. 그 집의 도면 겹쳐 보기: 1층과 2층에서 방 직사각형이 도면의 벽선과 맞게 겹치는지 스크린샷으로 확인한다(이 분석에서 1층·2층 평면은 항등 변환이 맞다). 지하층은 이 `sheets.json`에 좌표 변환이 없어 "정렬이 확인되지 않았습니다"가 보이고 실제로 어긋나 있다(그 분석의 `log.md`에 따르면 지하 평면은 `{scale: 1, dx: 562.05, dz: 13.45}`이다). `sheets.json` 사본(스크래치패드)에 세 평면 장의 `level`과 `toHouse`를 넣어 다시 등록하면 지하층도 맞게 겹치고 경고가 사라지는지 확인한다. 확인 뒤 어느 상태로 남겼는지 보고한다(좌표 변환을 넣은 상태로 남긴다).
  3. 방을 눌러 이름이 보이고 "3D에서 보기"가 뷰어를 그 방으로 옮긴다. 확대·축소·옮기기·맞춤이 된다.
  4. 손으로 등록한 Bellara(`6e39aac2-ce96-4208-893b-082fe46573b6`)는 "이 집에는 도면 이미지가 없습니다" 같은 안내가 보인다.
  5. 방·개구부 수정: 방 하나의 욕실 여부를 켜면 다시 계산 뒤 실내 벽 합이 줄고 타일 벽이 는다. 창 하나의 폭을 키우면 그 벽의 도장 면적이 준다. 1층 외벽 마감을 "도장하지 않는 외벽"으로 바꾸면 외부 클래딩 합이 준다. 각각 바뀐 수치를 적는다. 저장 → 새로 고침 후 유지 → 원래 값으로 되돌려 저장.
  6. 틀린 입력(폭 0, 글자, 범위 밖 RL)은 계산하지 않고 그 칸에 안내가 뜬다. 생성기가 거부하는 수정(예: 바닥 RL을 천장보다 높게)을 넣으면 생성기의 메시지가 패널에 보이고 아무것도 바뀌지 않는다.
  7. 폭 390·768·1280에서 가로 넘침 없음. 키보드로 층 고르기·방 고르기·확대 버튼·입력칸·다시 계산에 닿고 포커스가 보인다. 한국어/English. 콘솔 오류와 CSP 위반 없음(Storage의 서명된 주소 이미지가 CSP `img-src`에 막히지 않는지 본다. 막히면 `next.config.ts`에서 Supabase 주소만큼만 넓히고 보고한다).
  8. 공유 화면(`/s/<토큰>`)에는 두 패널과 미리보기 이미지가 나가지 않는다.
  9. 끝나면 개발 서버와 생성기 프로세스를 끈다(3210·8787 포트 확인).

## 지킬 것
- Anthropic API를 부르지 않는다. `.env.local`·`viewer/.env`의 값을 출력하지 않는다.
- 고칠 수 있는 파일: `components/overlay-panel.tsx`, `components/source-editor.tsx`와 그에 딸린 새 컴포넌트, `components/icons.tsx`, `lib/houses/source-edit.ts`, `lib/actions/houses.ts`(`getSheetPreviewUrls` 추가만), `app/(app)/houses/[id]/page.tsx`, `lib/i18n.ts`, `scripts/register-house.mjs`, `tests/source-edit.test.ts`, `tests/houses-actions.test.ts`, 새 시험 파일, 필요하면 `next.config.ts`의 CSP. `components/house-editor.tsx`는 패널을 끼우는 데 꼭 필요한 만큼만. `lib/houses/sheets.ts`는 결함이 있을 때만 고치고 보고한다. 그 밖의 파일(`viewer/`, `lib/analysis/`, `generator/`, `api/`, `supabase/` 포함)은 읽기만 한다. 집 원본 형식은 바꾸지 않는다.
- SQL을 실행하지 않는다. service role 키를 쓰지 않는다. 새 패키지를 넣지 않는다.
- `out/`의 자료는 고객 도면에서 나온 것이다. 저장소 안으로 복사하지 않는다(스크래치패드와 개발용 Storage에만 둔다).
- 화면: `app/styles/tokens.css`의 토큰만 쓴다. 지금 패널들과 같은 모양. 44px 터치 영역, 보이는 포커스, 접근 가능한 이름, 상태를 색만으로 알리지 않는다.
- 문서·주석은 한국어, 파일은 UTF-8, 파일 이름 kebab-case, `any` 금지.

## 끝났다는 증거 (보고에 넣을 것)
- `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run build`의 마지막 줄.
- 화면 확인 1~9에서 본 것과 읽은 값. 겹쳐 보기 스크린샷의 경로(층별)와, 겹침이 맞는지에 대한 판단. 확인하지 못한 것은 그렇게 적는다.
- CSP를 바꿨으면 그 내용.
- 계획의 약속과 다르게 한 것.
