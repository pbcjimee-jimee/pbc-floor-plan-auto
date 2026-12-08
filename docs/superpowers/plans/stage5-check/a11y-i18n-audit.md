# 코드로 보는 접근성·다국어 점검 (5단계 묶음 7, 작업자 A)

작성일 2026-12-08 · 읽기 전용 점검(코드를 고치지 않았다, 개발 서버·DB를 쓰지 않았다)

범위: `app/`(/login, /houses, /houses/[id], /analyses/new, /analyses/[id], /settings, /s/[token]), `components/`, `lib/i18n.ts`, `viewer/`의 화면 코드(app.js, quote.js, scope.js, template.html, style.css). `public/viewer/`, `node_modules`, `viewer/.env`는 보지 않았다.
기준: WCAG 2.2 AA, 한국어/English 두 언어 지원.

## 요약

| 심각도 | 개수 |
|---|---|
| 높음 | 1 |
| 중간 | 9 |
| 낮음 | 16 |
| 합계 | 26 (그중 확신이 "화면에서 확인 필요"인 것 8) |

가장 중요한 5개

1. **뷰어 안 버튼을 누르면 키보드 포커스가 사라진다**(높음). 층·보기 방식·요약 줄·외벽 방향·물량표 층 거르기 버튼이 누를 때마다 새로 그려진다.
2. **입력칸 테두리 대비가 1.71:1**이다(중간). 앱과 뷰어 모든 입력칸에 해당한다. 기준은 3:1이다.
3. **누른 버튼이 사라지면 포커스를 잃는 곳이 세 군데**다(중간): 메모 편집 취소, 공유 링크 만들기·끄기, 분석 시작·취소.
4. **앱에 `not-found.tsx`·`error.tsx`가 없다**(중간). 없는 집·분석 주소나 예기치 않은 오류가 나면 Next 기본 화면이 영어로만 나오고, 앱 머리글도 없다.
5. **천장고 표의 방 이름에 다른 언어 대체가 없다**(중간). 한쪽 언어 이름이 비면 행 머리글과 입력칸 이름이 빈다.

잘 된 점(결함 아님): 건너뛰기 링크, `html lang`이 언어 쿠키를 따름, 전역 `:focus-visible` 외곽선(대비 3.9:1 이상), 모든 확인 창이 `<dialog>.showModal()` + `aria-labelledby`/`aria-describedby` + 처리 중 Esc 막기 + 닫은 뒤 포커스 돌려주기, 상태 표시가 아이콘·테두리 모양·글자를 함께 씀, 결과 알림에 `role="status"`/`role="alert"`, 입력 오류의 `aria-invalid`·`aria-describedby`, 앱 버튼 대부분 44px. `lib/i18n.ts`는 `const en: Messages`라 타입 검사가 한국어·영어 키 차이를 막는다. 빈 값(`''`)은 없다. 뷰어 문구도 모두 `T(ko, en)` 또는 `{ko, en}` 짝으로 되어 있다.

## 결함 목록

| 심각도 | 파일:줄 | 문제 | 사용자에게 생기는 일 | 고치는 방법(한 줄) | 확신 |
|---|---|---|---|---|---|
| 높음 | viewer/app.js:234, 244, 251–252, 268, 272 (`update()`의 `replaceChildren()` + `makeBtn`) | 층(`levelButtons`), 보기 방식(`modes`), 머리글 탭(`nav`), 요약 줄(`summary`), 외벽 방향(`elevs`), 도구(`tools`의 "사선 뷰 복원")를 누르면 `update()`가 그 버튼을 지우고 새로 만든다. `keepFocus`는 `data-fk`가 있는 물량표 칸에만 쓰이고, `makeBtn`은 `data-fk`를 달지 않는다. | 키보드·화면 읽기 사용자가 버튼을 누를 때마다 포커스가 `body`로 빠진다. 다음 버튼으로 가려면 처음부터 다시 Tab 해야 하고, 화면 읽기는 위치를 잃는다. | `makeBtn`에 `data-fk`(예: `lv-1`, `mode-plan`)를 달고 `chooseLevel`·`chooseMode`·`changeTab`·`toggleCat`·`chooseDir`에서 `keepFocus(update)`를 쓴다. | 확실(포커스가 정확히 어디로 가는지는 화면에서 확인) |
| 중간 | app/styles/tokens.css:33 (`--line-input: #bfc9bb`), 쓰는 곳: components/login-form.tsx:29, upload-form.tsx:393, budget-dialog.tsx:217, ceiling-editor.tsx:194, share-panel.tsx:66, paint-scope-panel.tsx:158, notes-panel·source-editor·analysis-settings-form의 입력칸, viewer/style.css의 입력칸 | 입력칸 테두리가 흰 바탕에서 1.71:1이다(WCAG 1.4.11은 3:1). 입력칸 바탕(#fff)과 패널(#fdfdf9)도 거의 같아 테두리 말고는 칸을 알아볼 단서가 없다. | 저시력 사용자, 밝은 곳에서 휴대폰을 보는 사용자가 입력칸 위치를 찾기 어렵다. | 입력 테두리만 3:1 이상으로 진하게(예: #7f8b80 계열, 흰 바탕 기준 3:1 이상) 바꾼다. 뷰어 값도 함께. | 확실(대비 계산) |
| 중간 | components/notes-panel.tsx:208 | 메모 편집의 "취소"는 `setEditing(null)`만 한다. 편집 칸과 취소 버튼이 사라지고 포커스를 돌려줄 곳을 정하지 않는다(저장 때는 `focusAfter`로 "수정" 버튼에 돌려준다). | 키보드 사용자가 취소하면 포커스가 사라져 페이지 처음으로 돌아간다. | 취소할 때도 `focusAfter.current = editButtonId(note.id)`를 둔다. | 확실 |
| 중간 | components/share-panel.tsx:109–119, 234, 244 | "공유 링크 만들기"가 성공하면 만들기 버튼이 사라지고, "링크 끄기"가 성공하면 끄기 버튼이 사라진다. 처리하는 동안에도 버튼이 `disabled`라 포커스를 잃는다. 끝난 뒤 포커스를 옮기지 않는다. | 키보드·화면 읽기 사용자가 결과("만들었습니다")는 듣지만 다음 동작(복사 버튼)으로 가려면 처음부터 찾아야 한다. | 성공 뒤 만들기면 링크 칸이나 "복사" 버튼, 끄기면 "만들기" 버튼으로 포커스를 옮긴다(notes-panel의 `focusAfter` 방식). | 확실 |
| 중간 | components/analysis-progress.tsx:499–511 | "분석 시작/다시 시작"을 누르면 상태가 `created`에서 바뀌어 시작 버튼이 사라진다. "분석 중지"가 성공해도 중지 버튼이 사라진다. 포커스를 옮기지 않는다(금액 창이 끝났을 때만 `focusStatus`로 상태 안내에 포커스를 준다). | 키보드 사용자의 포커스가 사라진다. 상태 변화는 알림 영역이 읽어 준다. | 시작·중지 결과가 오면 `focusStatus.current = true`로 상태 안내 구역(`statusRef`)에 포커스를 준다. | 확실 |
| 중간 | components/ceiling-editor.tsx:155, 163, 181 | `const name = lang === 'en' ? room.name.en : room.name.ko`에 다른 언어 대체가 없다(다른 곳은 `pick(name, id)`로 대체한다). 원본은 한쪽 이름만 있어도 된다(`lib/houses/source-edit.ts:128`). | 영어로 볼 때 영어 이름이 없는 방은 행 머리글이 비고, 입력칸 이름이 " Ceiling height"뿐이라 화면 읽기 사용자가 어느 방인지 모른다. | `pick`과 같은 대체(`en || ko || id`)를 쓴다. | 확실 |
| 중간 | app/(app)/houses/[id]/page.tsx:62, app/(app)/analyses/[id]/page.tsx:33 (`app/not-found.tsx`·`app/error.tsx`·`app/global-error.tsx` 없음) | `notFound()`는 Next 기본 404를 보인다("404 / This page could not be found."). 예기치 않은 오류는 Next 기본 오류 화면이 나온다. 둘 다 영어로만 나오고 앱 머리글·돌아갈 링크가 없다. | 한국어 사용자가 영어 화면을 보고, 집 목록으로 돌아갈 방법이 브라우저 뒤로 가기뿐이다. | `app/(app)/not-found.tsx`와 `error.tsx`를 i18n 문구, 집 목록 링크와 함께 만든다. | 확실(실제 모양은 화면에서 확인) |
| 중간 | components/paint-scope-panel.tsx:146–158 | 층별 외벽 재료 `<select>`의 `onChange`가 바로 다시 계산한다. 계산 중에는 `aria-disabled`로 다른 바꾸기를 무시하고 값을 되돌린다. | Windows Chrome에서 닫힌 선택 칸에 방향키를 쓰면 한 번 누를 때마다 `change`가 일어난다. 첫 방향키에서 계산이 시작되고, 원하는 값까지 가는 도중의 키 입력은 무시되어 값이 튀어 보인다(WCAG 3.2.2 위험). | 바꾼 값을 따로 두었다가 "다시 계산" 버튼이나 `blur` 때 계산한다. 또는 계산 중 고른 값을 줄 세워 끝난 뒤 적용한다. | 화면에서 확인 필요 |
| 중간 | viewer/style.css(`.room-tag{font-size:11px;padding:2px 4px}`, 좁은 화면 `font-size:9px;padding:2px 3px`), viewer/app.js:131–132 | 3D 위 방 이름표는 누르면 방을 고르는 `<button>`인데, 높이가 약 15–17px다. | 휴대폰에서 방 이름표를 정확히 누르기 어렵다(WCAG 2.5.8은 24px 또는 간격 예외). 9px 글자는 읽기도 어렵다. | 글자는 그대로 두고 `::before` 등으로 누르는 영역만 24px 이상 넓힌다. 겹침 계산(`placed`)도 넓힌 크기로 한다. | 화면에서 확인 필요(간격 예외에 드는지) |
| 중간 | components/review-panel.tsx:188, notes-panel.tsx:156, share-panel.tsx:166, versions-panel.tsx:194 | 접는 패널의 `<summary>` 안에 `<h2>`가 있다. `summary`는 버튼 역할이라, 브라우저·화면 읽기에 따라 안의 제목이 제목 목록에 나오지 않는다. | 화면 읽기 사용자가 "제목으로 이동"(H 키)으로 패널을 찾지 못할 수 있다. | 화면 읽기에서 제목이 안 잡히면 `<h2>` 안에 `<summary>`를 넣는 구조로 바꾸지 말고, `summary` 앞에 보이지 않는 제목을 두거나 `details` 바깥에 `h2`를 둔다. | 화면에서 확인 필요(NVDA·내레이터) |
| 낮음 | components/review-panel.tsx:94–97, overlay-panel.tsx:353, source-editor.tsx:299 (`pick`), viewer의 `L()` | 지금 언어 문구가 없을 때 다른 언어 문구로 대체하는데, 그 글자에 `lang` 속성이 없다. | 영어 화면에서 한국어로 대체된 확인 항목·방 이름을 화면 읽기가 영어 음성으로 읽어 알아듣기 어렵다. | 대체했을 때만 `<span lang="ko">`(또는 `en`)로 감싼다. | 확실 |
| 낮음 | components/analysis-progress.tsx:366, 389, 440, 451, budget-dialog.tsx:149, 265 | `view.error`(에이전트·생성기에서 온 글자)를 그대로 보인다. 한 언어로만 올 수 있다. | 다른 언어 사용자가 이유를 읽지 못할 수 있다. 앞의 제목·안내는 번역되어 있어 피해는 작다. | 알려진 오류 코드는 i18n 문구로 바꾸고, 원문은 "자세한 내용"으로 둔다. | 화면에서 확인 필요(실제 오류 글자) |
| 낮음 | app/layout.tsx:7 | 사이트 `description`이 한국어로만 되어 있다. | 영어 사용자에게 링크 미리보기 설명이 한국어로 보인다(사내 도구라 영향 작음). | `generateMetadata`에서 언어별로 고른다. | 확실 |
| 낮음 | app/s/[token]/not-found.tsx:441–442 | 영어 묶음에는 `lang="en"`이 있지만 한국어 묶음에는 `lang`이 없다. 문서 `lang`은 언어 쿠키를 따르므로 `en`일 수 있다. | 쿠키가 English면 화면 읽기가 한국어 안내를 영어 음성으로 읽는다. | 한국어 묶음에 `lang="ko"`를 단다. | 확실 |
| 낮음 | app/layout.tsx:24–26, components/shared-view.tsx:46–48 | 공유 화면은 주소의 `?lang=`을 따르지만, 서버가 그리는 `html lang`은 쿠키를 따른다. 클라이언트 효과가 돈 뒤에야 맞춰진다. | 처음 열 때 잠깐 문서 언어와 내용 언어가 다를 수 있다(화면 읽기가 첫 읽기에 잘못된 음성을 쓸 수 있다). | 공유 경로에서는 루트 레이아웃이 `viewLang`과 같은 규칙으로 `lang`을 정하게 한다. | 화면에서 확인 필요 |
| 낮음 | components/upload-form.tsx:396 | 금액 상한 범위 글자(`text.budgetRange`)에 `id`가 없어 입력칸 설명(`aria-describedby`)에 들지 않는다(설정 화면·금액 창은 들어 있다). | 화면 읽기 사용자가 입력할 때 허용 범위를 듣지 못한다. | 범위 글자에 `id`를 주고 `aria-describedby`에 더한다. | 확실 |
| 낮음 | components/notes-panel.tsx:218–231 | 메모마다 "수정"·"삭제" 버튼 이름이 같다. | 화면 읽기의 버튼 목록에서 어느 메모의 버튼인지 구별되지 않는다(목록 안에서 읽으면 알 수 있다). | `sr-only`로 작성자·시각을 붙인다(집 목록의 "열기: 제목"과 같은 방식). | 확실 |
| 낮음 | app/(app)/houses/page.tsx:92, 237 | 표의 각 줄 첫 칸(파일 이름·집 제목)이 `td`다. | 화면 읽기가 표를 칸 단위로 읽을 때 줄 이름을 함께 읽지 않는다. | 첫 칸을 `<th scope="row">`로 바꾼다(모양은 그대로). | 확실 |
| 낮음 | viewer/app.js:129, 216–221 | 3D의 면·창호를 골라 치수를 보는 기능(`pick`)은 마우스·터치로만 된다. 치수 안내(`#readout`)는 알림 영역이 아니다. | 키보드 사용자는 면 단위 치수를 3D에서 볼 수 없다. 같은 수량은 물량표에 있어 대체 경로는 있다. | 대체 경로(물량표)를 안내 글에 적거나, 방 이름표처럼 창호 이름표 버튼을 둔다. | 확실 |
| 낮음 | viewer/app.js:`toast()`(3.5초 뒤 지움) | "뷰 공유" 결과 같은 알림이 3.5초 뒤 사라진다. | 천천히 읽는 사용자가 결과를 놓칠 수 있다(`role="status"`라 화면 읽기는 읽는다). | 시간을 늘리거나 다음 동작 때 지운다. | 확실 |
| 낮음 | components/house-editor.tsx:480–508, viewer/template.html(`.intro h1`) | 집 화면의 `h1`(집 제목)은 뷰어 안에 있어 모든 패널의 `h2` 아래에 나온다. 뷰어를 불러오지 못하면 `h1`이 없다. | 화면 읽기 사용자가 제목 구조로 화면을 파악하기 어렵다. | 앱 쪽 집 이름 줄(house-editor.tsx:408–414)을 `h1`로 하고 뷰어 제목을 `h2`나 장식으로 낮춘다. | 확실 |
| 낮음 | components/overlay-panel.tsx:358–375 | 도면 겹쳐 보기의 방 사각형은 도면 축척대로 그려진다. 좁은 화면에서는 작은 방이 24px보다 작아질 수 있다. | 휴대폰에서 작은 방을 누르기 어렵다(확대하면 된다. 키보드는 Tab으로 고를 수 있다). | 고칠 필요는 낮다. 안내 글에 "확대해서 누르기"를 적는 정도로 충분하다. | 화면에서 확인 필요 |
| 낮음 | components/analysis-settings-form.tsx:71–81 | "수정"을 누르면 그 버튼이 사라지고 입력칸의 `select()`만 부른다. 포커스를 따로 옮기지 않는다. | Chrome은 `select()`가 포커스를 주지만 Firefox는 주지 않을 수 있어, 그때 포커스가 사라진다. | 효과에서 `inputRef.current?.focus()` 뒤에 `select()`를 부른다. | 화면에서 확인 필요(Firefox) |
| 낮음 | viewer/app.js:245 | 뷰어 머리글의 언어 버튼 글자("English"/"한국어")에 `lang`이 없다(앱의 `LangToggle`에는 있다). | 화면 읽기가 버튼 글자를 지금 언어 음성으로 읽는다. 공유 화면에만 보인다. | 버튼 안 글자를 `<span lang="en">`/`<span lang="ko">`로 감싼다. | 확실 |
| 낮음 | components/analysis-progress.tsx:263 | 단계 표시가 641px 이상에서 5칸 한 줄이다. 영어 단계 이름은 더 길다. | 641–900px 폭에서 단계 이름이 잘게 줄바꿈되어 읽기 어려울 수 있다. | 중간 폭에서는 2–3칸으로 나눈다. | 화면에서 확인 필요 |
| 낮음 | components/versions-panel.tsx:214–218 | 저장 기록을 불러오는 중 글자에 `role="status"`가 없다(패널의 `aria-busy`만 있다). | 화면 읽기 사용자는 펼친 뒤 불러오는 중인지 모를 수 있다. 결과는 알려 준다. | 불러오는 중 문구를 패널의 상태 알림 영역에 넣는다. | 확실 |

## 취향 문제(결함 아님, 짧게)

- 확인을 묻는 방식이 둘로 나뉜다: 삭제·되돌리기·금액 상한은 앱 대화 상자, 메모 삭제·공유 끄기/새로 발급·분석 중지·떠나기·남은 항목 확인은 `window.confirm`. 접근성 문제는 아니지만 모양과 말투가 다르다.
- 뷰어의 층·보기 버튼은 34px, 도구 버튼은 37px다. 24px 기준은 넘지만 44px 권장보다 작다. 앱 버튼은 44px다.
- 뷰어 `.floor-label` 10px, 좁은 화면 `.room-tag` 9px 글자는 작다(글자 크기 자체는 AA 기준이 아니다. 확대 200%는 화면에서 확인).
- 보조 글자색(--muted #56665a)은 모든 바탕에서 5:1 이상이라 대비 문제는 없다.

## 조정자가 화면에서 볼 목록

브라우저에서 확인할 것(가짜 분석, 관리자·직원, 한국어·English)

1. **뷰어 포커스(높음 항목)**: /houses/[id]의 3D에서 Tab으로 층 버튼 → Enter → 다음 Tab이 어디로 가는지 본다. 보기 방식, 요약 줄, 외벽 방향, 물량표 탭의 층 거르기, 공유 화면(/s/[token])의 "모델 탐색/물량표" 탭도 같은 방법으로 본다.
2. **외벽 재료 선택 칸**(paint-scope-panel.tsx:146): 키보드로 포커스한 뒤 방향키 ↓를 두 번 빠르게 눌러 계산이 몇 번 시작되는지, 값이 원하는 곳에 멈추는지 본다.
3. **방 이름표 크기**(viewer .room-tag): 390px·320px 폭에서 3D와 평면의 이름표를 누를 수 있는지, 이웃 이름표와 24px 이상 떨어져 있는지 본다.
4. **summary 안 h2**: NVDA(또는 내레이터)의 제목 목록에 "확인할 항목", "메모", "공유 링크", "저장 기록"이 나오는지 본다(사용자 확인 목록으로 넘겨도 된다).
5. **에이전트 오류 글자 언어**: 가짜 분석의 실패·멈춤 화면과 금액 창 "현재까지 결과로 마무리" 실패에서 `view.error`가 어떤 언어로 나오는지 본다.
6. **공유 화면 첫 문서 언어**: 언어 쿠키 ko 상태에서 `/s/<token>?lang=en`을 열고 서버 응답 HTML의 `<html lang>`과 그 뒤 값을 비교한다.
7. **도면 겹쳐 보기 작은 방**: 390px에서 확대하지 않은 상태로 작은 방(욕실·창고)을 누를 수 있는지 본다.
8. **설정 화면 "수정"**: Firefox에서 "수정"을 누른 뒤 포커스가 입력칸에 있는지 본다(Chrome만 있으면 생략하고 남은 것에 적는다).
9. **분석 단계 표시**: English, 700px·800px 폭에서 단계 5칸의 줄바꿈을 본다.
10. **없는 주소**: `/houses/00000000-0000-0000-0000-000000000000`, `/analyses/<없는 id>`를 열어 기본 404가 영어로만 나오는지 본다.

중간 항목 가운데 코드로 확실한 것(입력칸 대비, 메모 취소·공유·분석 시작/중지의 포커스, 천장고 이름 대체)도 고친 뒤 키보드로 한 번씩 다시 확인한다.
