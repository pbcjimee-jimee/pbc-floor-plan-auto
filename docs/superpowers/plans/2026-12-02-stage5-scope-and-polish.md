# 5단계: 범위 줄이기 · 정리 · 다듬기 Implementation Plan

작성일 2026-12-02 · 상태: 사용자 확인 끝(2026-12-02), 구현 시작 전 · 배포는 끝남(https://pbc-floor-plan-auto.vercel.app)

**Goal:** 앱을 "도면 분석과 정보 보기"로 줄이고(견적·금액 기능은 `Calculate` 브랜치에 보관), 샘플 자료를 지우고(Bellara 원본과 "102"만 남김), 집 삭제·3D 방 이름표·내부 메모를 더해 직원이 실제 주소에서 쓰게 한다.

**Architecture:** 구조는 그대로다(집 원본 → 파이썬 생성기 → 표시 모델 → 뷰어, Next.js + Supabase + Vercel). 견적 기능은 지우는 것이 아니라 `main`에서만 걷어내고 지금 상태를 `Calculate` 브랜치로 남긴다. DB의 견적 칸(`houses.estimate`의 단가, `company_settings`, `house_shares.show_prices`)은 지우지 않는다. 삭제는 기존 관리자 삭제 권한(RLS)을 쓰는 Server Action으로, 메모는 새 표 `house_notes`로, 방 이름표는 표시 모델에 이미 있는 `meta.roomTags`를 3D에서도 그리는 것으로 만든다.

**Tech Stack:** 4단계와 같다. 새 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md`(맨 위 "2026-12-02 범위 변경" 포함, 4.2·4.4·4.5·4.6절, 5절 5단계, 7절). 지금 앱의 상태는 `docs/stage4-report.md`, 배포는 `CLAUDE.md`의 "배포" 절.

## 사용자가 요청한 변경 (2026-12-02)

| # | 요청 | 이 계획에서 |
|---|---|---|
| 1 | 샘플 데이터 삭제. **Bellara 원본과 "102"만 남기고 전부** | 작업 4 |
| 2 | 만들어진 3D 항목(집)을 목록에서 삭제하는 기능 | 작업 3 |
| 3 | 3D 모델에 공간 이름표(방 1 등) 표시, 켜고 끄는 버튼 | 작업 5 |
| 4 | 프로젝트(집)마다 내부 메모: 추가·수정·삭제 | 작업 6 |
| 5 | 견적·단가·금액 기능은 `Calculate` 브랜치에 보관, 앱은 분석·정보(크기·높이·도장 면)만 | 작업 1, 2 |

## Global Constraints

- 끝났다는 기준(스펙 5절): 실제 주소에서 직원이 쓴다.
- **`main`에 push하면 곧 운영 배포다.** 묶음마다 `npm run verify`가 통과하고 사용자가 확인한 뒤에만 push한다. 커밋·push는 사용자가 말할 때 한다.
- **개발과 실제 사이트가 같은 DB를 쓴다**(`Floor Plan Auto (dev)`). 확인하려고 만든 집·분석은 확인이 끝나면 삭제 기능으로 지운다. 마이그레이션은 운영 DB 적용이므로 사용자 승인 뒤 조정자가 적용한다. 워커는 SQL을 실행하지 않는다. service role 키는 쓰지 않는다.
- 영구 삭제(작업 4)는 지울 목록을 보여 주고 승인받은 뒤에 한다.
- 유료 실행(실제 분석)은 매번 금액 상한을 확인받는다.
- `Calculate` 브랜치는 `main`에서 견적 기능을 빼기 **전에** 만든다. `main`은 DB의 견적 칸을 지우거나 바꾸는 마이그레이션을 하지 않는다.
- 수량(면적) 계산은 생성기 한 곳에서만 한다. 화면은 장부를 걸러서 더하기만 한다.
- 고객 PDF에서 온 글자와 사람이 적은 메모는 화면에서 HTML로 해석되지 않게 한다(React는 글자 그대로, 뷰어는 `esc()`).
- 코딩 규칙은 `CLAUDE.md`(`any` 금지, Server Action은 Zod와 `Result`, 한국어 주석, kebab-case). 새 화면은 한국어/English, WCAG 2.2 AA, `app/styles/tokens.css`의 토큰만 쓴다.
- 고치지 않는 것: `generator/legacy/`, `houses/bellara/house.json`, `houses/bellara/baseline-model.json`, `eval/reference/`, `reference/`.
- 기존 시험이 계속 통과해야 한다(2026-12-02 기준 `npm run test:run` 304개 통과·9개 건너뜀, `npm run test:py` 108개, `node viewer/check-build.cjs`). 견적 기능과 함께 없어지는 시험은 지우고 그 수를 보고한다.
- 실제 주소에는 Claude가 로그인하지 않는다. 로그인 뒤 화면은 로컬 서버(같은 DB)에서 확인하고, 실제 주소는 사용자가 확인한다.

## Review Focus

1. 삭제가 중간에 실패해도(파일은 지웠는데 행은 남음 등) 다시 누르면 끝까지 지워진다. 직원 계정은 지울 수 없다. 분석이 진행 중인 집·분석은 지우지 않는다. → 작업 3
2. 견적 기능을 뺀 뒤에도 면적 합계가 그대로다(Bellara 기준 집 `eval/reference/bellara-house.json`: 벽 541.7, 천장 225.6, 문짝 37.5, 클래딩 265.7, 이브스 69.9, 합계 1,140.3 m². `tests/ledger.test.ts`). 도장 제외와 옵션 항목이 합계에 반영된다. 단가가 저장돼 있던 집을 열어도 오류가 없다. → 작업 2
3. 금액 옵션이 켜져 있던 예전 공유 링크로 열어도 금액이 보이지 않는다(화면 기준. DB 함수 `get_shared_house`는 `show_prices`가 켜진 링크에 단가를 그대로 돌려주므로, 그런 링크가 없어야 한다. 2026-12-02 조회: 0개). → 작업 2
4. 방이 많은 집에서 이름표가 서로 겹치거나 화면 밖·카메라 뒤에 그려지지 않는다. 이름 없는 방은 ID로, 아주 긴 이름은 잘리지 않고 줄어든다. → 작업 5
5. 메모에 HTML, 빈 글, 2,000자를 넘는 글을 넣어도 안전하게 거절되거나 글자 그대로 보인다. 남의 메모는 고치거나 지울 수 없다(관리자는 가능). 공유 링크에는 메모가 나가지 않는다. → 작업 6

## File Structure

```
(git) Calculate 브랜치                              지금 main 그대로(견적 기능 포함)                  (작업 1)
viewer/quote.js, viewer/app.js, viewer/template.html, viewer/style.css
                                                    견적서 탭 → 물량표 탭(단가·금액·페인트 양 제거)   (작업 2)
lib/houses/estimate.ts, lib/houses/ledger.ts        estimate는 exclude·items만                       (작업 2)
lib/houses/shared.ts, lib/actions/shares.ts, components/share-panel.tsx, components/shared-view.tsx, app/s/[token]/page.tsx
                                                    공유 링크의 금액 옵션 제거                        (작업 2)
app/(app)/settings/page.tsx, components/company-settings-form.tsx, components/company-rates-fill.tsx,
lib/actions/settings.ts, lib/houses/company-settings.ts   삭제(작업 7에서 /settings를 분석 설정으로 다시 만든다) (작업 2)
scripts/register-house.mjs                          --estimate는 exclude·items만 받는다               (작업 2)
lib/actions/houses.ts (deleteHouse), lib/actions/analyses.ts (deleteAnalysis), lib/analysis/client.ts·types.ts·fake.ts (원격 삭제)
app/(app)/houses/page.tsx, components/delete-button.tsx   목록의 삭제 버튼과 확인 창               (작업 3)
viewer/app.js, viewer/template.html, viewer/style.css, lib/houses/view.ts   3D 방 이름표와 켜고 끄기  (작업 5)
supabase/migrations/20261203000000_house_notes.sql  house_notes 표와 RLS                             (작업 6)
lib/actions/notes.ts, components/notes-panel.tsx, app/(app)/houses/[id]/page.tsx, components/house-editor.tsx   (작업 6)
supabase/migrations/20261203010000_analysis_default_budget.sql, lib/actions/analysis-settings.ts,
app/(app)/settings/page.tsx, components/analysis-settings-form.tsx   분석 기본 금액 상한($12, "수정" 버튼) (작업 7)
lib/analysis/service.ts (resume·finishStopped), lib/actions/analyses.ts (resumeAnalysis·finishAnalysis),
components/budget-dialog.tsx, components/analysis-progress.tsx   금액 상한에 닿은 뒤의 선택 창 (작업 7)
viewer/template.html·style.css·quote.js·page.html, app/s/[token]/page.tsx   공유 화면 이름 "PBC - Floor Plan Auto" (작업 7)
lib/houses/sheets.ts (pickLabels), components/overlay-panel.tsx   도면 겹쳐 보기의 방 이름 겹침 (작업 7)
```

## 작업 사이의 약속 (인터페이스)

**견적 설정(`houses.estimate`, 작업 2 뒤).** `{ exclude: string[], items: Item[] }`만 읽고 쓴다. 형식은 지금의 `exclude`·`items`와 같다. `rates`·`doorMode`·`coats`·`spread`는 저장돼 있어도 읽지 않는다(Zod가 버린다).

**보기 상태(`lib/houses/view.ts`).** 키 `tab`의 값은 `model | quote` 그대로 둔다(화면 이름만 "물량표"). 새 키 `labels`: 값 `0`이면 방 이름표 끔, 없으면 켬(작업 5).

**Server Action.** 모두 `requireUser()` 먼저, Zod, `Result`.
```ts
// 작업 3 (관리자만. 직원은 code 'forbidden')
deleteHouse(id: string): Promise<Result<{ id: string; remote: 'deleted' | 'skipped' }>>
deleteAnalysis(id: string): Promise<Result<{ id: string; remote: 'deleted' | 'skipped' }>>
// 작업 6
type Note = { id: string; houseId: string; body: string; author: string | null; mine: boolean
              editable: boolean; edited: boolean; createdAt: string; updatedAt: string }
listNotes(houseId: string): Promise<Result<Note[]>>               // 오래된 것부터
addNote(input: { houseId: string; body: string }): Promise<Result<Note>>
updateNote(input: { id: string; body: string }): Promise<Result<Note>>   // 쓴 사람 또는 관리자
deleteNote(id: string): Promise<Result<{ id: string }>>                  // 쓴 사람 또는 관리자
```

**원격 삭제(`AnalysisApi`, 작업 3).** `deleteSession(sessionId: string, pdfMount: string): Promise<void>`와 `deleteFile(fileId: string): Promise<void>`를 더한다(아래 실행 기록의 2026-12-03 참고: 세션에 붙는 파일은 사본이고, 처음 올린 도면은 세션의 `metadata.pdf_file_id`로 찾는다). 세션과 그 세션에 올린 도면 PDF 사본을 Anthropic에서 지운다. Anthropic에 없는 세션(가짜 분석이 적어 둔 ID, 이미 지워진 세션)은 지워진 것으로 보고 오류를 내지 않는다. 키트 파일(안내서·도구·생성기)과 에이전트·환경은 다시 쓰는 설정이므로 지우지 않는다. 호출 형태는 `claude-api` 스킬의 Managed Agents 문서와 설치된 SDK 타입으로 확인한다. PDF 파일 ID는 `analyses`에 적혀 있지 않으므로 세션의 자원 목록에서 찾는다. 찾을 방법이 없으면 멈추고 `analyses.pdf_file_id` 칸을 더하는 SQL을 보고한다.

**삭제 순서(작업 3).** 다시 실행해도 안전하게: ① 집과 딸린 분석을 읽는다 → ② 진행 중(`starting`·`running`·`collecting`)이면 거절 → ③ 원격 삭제(키가 없으면 건너뛰고 `remote: 'skipped'`, 키가 있는데 실패하면 여기서 멈춘다. 세션 ID를 잃지 않게 DB 행은 남긴다) → ④ Storage `previews/<house_id>/*`, `drawings/<analysis_id>/*` → ⑤ `analyses` 행 → ⑥ `houses` 행(공유 링크·메모는 `on delete cascade`).

**메모 표(작업 6).**
```sql
create table public.house_notes (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  author text,   -- 쓴 사람의 이메일. 넣는 순간에 DB 트리거가 적는다
  created_by uuid references public.user_profiles (id) on delete set null,
  updated_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- RLS: select·insert는 활성 사용자, update·delete는 created_by = auth.uid() 또는 관리자.
-- get_shared_house(공유 보기)는 이 표를 읽지 않는다.
```

---

## 묶음 1. 범위 줄이기와 정리

### 작업 1 — 견적 기능을 `Calculate` 브랜치로 보관

- [x] 작업 폴더가 깨끗한지 확인한다(`next-env.d.ts`만 수정 상태).
- [x] `git branch Calculate main`으로 지금 `main`(견적 기능이 모두 있는 상태)을 가리키는 브랜치를 만든다. 기준 커밋의 해시를 적어 둔다.
- [x] 사용자 승인 뒤 `git push origin Calculate`(2026-12-03 push. 이미 배포된 커밋이라 미리보기 배포는 새로 만들어지지 않았다). Vercel이 이 브랜치의 미리보기 배포를 한 번 만든다(운영 주소는 바뀌지 않는다).
- [x] `CLAUDE.md`에 한 줄: 견적·단가·금액 기능은 `Calculate` 브랜치(기준 커밋 해시)에 있고 `main`에는 없다.
- 끝: `git ls-remote origin Calculate`가 기준 커밋을 보여 준다.

### 작업 2 — `main`에서 견적·금액 기능 걷어내기

| 지금 있는 것 | `main`에서 |
|---|---|
| 단가 입력칸, 금액 열, 소계·합계, "GST 별도" 문구 | 뺀다 |
| 문짝 산정 방식(양면 면적 × m² 단가 / 문짝 수 × 개당 단가) | 뺀다. 문짝은 개수와 양면 면적을 함께 보여 준다 |
| 페인트 양(L), 도장 횟수, 도포율 | 뺀다(2026-12-02 사용자 확인) |
| 설정 화면의 회사 기본 단가·페인트 값, 집 화면의 "기본 단가 채우기" | 뺀다 |
| 공유 링크의 "금액 보이기" | 뺀다. 공유 화면은 언제나 금액이 없다 |
| CSV 저장 | 남긴다. 단가·금액 열 없이 물량만 |
| 도장 면적 요약(분류별 m²), 층 필터, 면을 누르면 뜨는 치수 카드 | 남긴다 |
| 도장 포함/제외(방·항목·분류) | 남긴다. 문구는 "견적에 포함" → "도장에 포함" |
| 옵션 항목(사람이 면적을 적는 줄) | 남긴다(2026-12-02 사용자 확인) |
| 산출 근거 표(방별, 벽 구간, 창호·도어, 외부) | 남긴다 |
| 천장고·방·개구부 수정, 확인할 항목, 도면 겹쳐 보기 | 남긴다 |

- [x] 시험 먼저: `tests/estimate.test.ts`(스키마가 `exclude`·`items`만 돌려준다. 단가가 든 저장값을 읽어도 성공한다), `tests/ledger.test.ts`(Review Focus 2의 Bellara 합계, 제외·옵션 항목 반영), `tests/shared-house.test.ts`·`tests/shares-actions.test.ts`(`show_prices`가 true인 행도 금액 없이 나간다, Review Focus 3). 실패를 확인한다.
- [x] `lib/houses/estimate.ts`: `estimateSchema`를 `exclude`·`items`만 남긴다. `coatsOf`, `DEFAULT_COATS`, `DEFAULT_SPREAD`를 지운다. `lib/houses/ledger.ts`에서 금액·페인트 양 계산을 지운다.
- [x] `viewer/quote.js`: `rate`, `subtotal`, `priceSummary`와 표의 단가·금액·횟수·페인트 양·도포율·문짝 방식 칸을 지운다. `csvText`에서 단가·금액 열을 지운다. `viewer/app.js`: `showPrices`, 단가 저장(`estimateChanged`의 `rates`)을 지우고 탭 이름을 "물량표 / Quantities", 버튼을 "물량표 열기 / Open quantities"로 바꾼다. `mount` 옵션 `showPrices`는 받아도 무시한다. `viewer/check-build.cjs`의 검사를 맞춘다.
- [x] 공유: `lib/actions/shares.ts`·`components/share-panel.tsx`에서 금액 옵션을 지운다(새 링크는 `show_prices=false`). `lib/houses/shared.ts`·`components/shared-view.tsx`·`app/s/[token]/page.tsx`는 `show_prices`를 읽지 않는다.
- [x] 설정: `app/(app)/settings/page.tsx`, `components/company-settings-form.tsx`, `components/company-rates-fill.tsx`, `lib/actions/settings.ts`, `lib/houses/company-settings.ts`, `tests/settings-actions.test.ts`를 지우고 머리글 내비게이션에서 "설정"을 뺀다(작업 7에서 다시 넣는다). `components/house-editor.tsx`·`components/viewer-host.tsx`·`app/(app)/houses/[id]/page.tsx`에서 회사 단가를 넘기던 부분을 지운다.
- [x] `scripts/register-house.mjs`: `--estimate`는 `exclude`·`items`만 받는다. `lib/i18n.ts`에서 쓰지 않는 문구를 지운다.
- [x] 문서: `CLAUDE.md` 첫 줄과 실행 명령 설명, `README.md`를 "3D 모델과 도장 면적"으로 고친다.
- [x] `npm run verify`. 로컬 서버에서 집 화면(모델 탐색·물량표·CSV)과 공유 화면을 1280px·390px 폭, 한국어·영어로 확인한다.
- 끝: 화면 어디에도 단가·금액·AUD·GST 글자가 없다(`grep`으로도 확인). 면적 합계는 작업 전과 같다.

### 작업 3 — 집·분석 삭제 기능

- [x] 시험 먼저(`tests/houses-actions.test.ts`, `tests/analyses-actions` 쪽): 직원은 `forbidden`, 진행 중인 분석이 걸려 있으면 거절, 정상 삭제는 "삭제 순서"대로 Storage 경로와 행을 지운다, 원격 삭제가 실패하면 행이 남는다, 키가 없으면 `remote: 'skipped'`로 끝까지 간다, 이미 일부가 지워진 상태에서 다시 불러도 성공한다(Review Focus 1).
- [x] `lib/analysis/types.ts`·`client.ts`·`fake.ts`: `deleteSession` 추가(위 "원격 삭제"). 문서로 호출 형태를 먼저 확인한다.
- [x] `lib/actions/houses.ts`: `deleteHouse(id)`. `lib/actions/analyses.ts`: `deleteAnalysis(id)`(집이 없는 분석: 만들다 만 것, 실패, 멈춤).
- [x] `app/(app)/houses/page.tsx`: 관리자에게만 집 줄과 분석 줄에 "삭제" 버튼(직원은 지울 수 없다. 2026-12-02 사용자 확인). 확인 창에 집 이름과 함께 지워지는 것(3D 모델, 공유 링크, 도면 PDF, 미리보기, 분석 기록, 메모)과 "되돌릴 수 없음"을 적는다. 진행 중이면 버튼 대신 "분석 멈춘 뒤 삭제" 안내. 지운 뒤 목록을 새로 읽고 결과를 알린다(`remote: 'skipped'`면 "Anthropic 쪽 사본은 지우지 못했습니다").
- [x] 접근성: 확인 창은 `<dialog>`, 포커스가 창 안에 머물고 닫으면 누른 버튼으로 돌아간다. 한국어·영어.
- [x] `npm run verify`. 로컬에서 가짜 분석으로 만든 집 하나를 지워 Storage·DB가 비는지 확인한다.
- 끝: 관리자가 목록에서 집과 분석을 지울 수 있고, 지운 집의 공유 링크는 "없는 링크" 화면이 된다.

### 작업 4 — 샘플 데이터 삭제: Bellara 원본과 "102"만 남긴다 (승인 뒤 조정자가 실행)

사용자 결정(2026-12-02): "Bellara 오리지널, 102 빼고 전부 지운다." DB에는 지금 집 9채와 분석 14건이 있다(2026-12-02 조회. 실행 직전에 다시 세어 목록을 보여 준다).

**남기는 것 (집 2채)**

| 집 | ID | 상태 | 딸린 것 |
|---|---|---|---|
| Bellara 원본("4 Bellara Avenue", 2026-11-28 등록, `meta.id` = `bellara`) | `6e39aac2-ce96-4208-893b-082fe46573b6` | 확인 완료 | 공유 링크 1개(그대로 둔다). 분석·도면 PDF 없음(스크립트로 등록) |
| "102"(2026-12-02에 사용자가 실제 주소에서 분석한 집. 도면 파일 이름이 102로 시작) | `2f72a4da-1228-4c5c-90a8-40c8cb08da83` | 초안 | 분석 `47a5c1a3-2064-41cf-8503-b8af1528e715`, 도면 PDF 1개, 미리보기 1장, Anthropic 세션과 도면 사본 |

**지우는 것**

- 집 7채와 딸린 공유 링크·미리보기:
  - "4 Bellara Avenue" 초안 2채 — `cd4623bb-…`(2단계 3회차 결과를 등록한 것), `b92a184b-…`(2026-11-30 실제 분석의 초안). 이름은 같지만 원본이 아니다.
  - "Sample Plan-only House" 5채 — `a7fc4e61-…`, `bd07d97c-…`, `dd4937db-…`, `d218a9e2-…`, `49619df2-…`(가짜 분석으로 만든 것).
- 분석 13건(위 `47a5c1a3-…`만 빼고 전부)과 그 도면 PDF: Bellara 실제 분석 `8d32b8f3-…`, 가짜 분석 12건(끝남 5, 멈춤 4, 실패 1, 만들다 만 것 2).
- Anthropic 쪽: Bellara 실제 분석의 세션과 도면 사본, 2026-11-30 실패한 첫 시작에서 남은 도면 사본 1개, 2단계 시험 때 실행기가 만든 세션 4개(`out/`의 trial-1, judge-1~3 기록에 ID가 있다)와 도면 사본("빼고 전부"에 포함되는 것으로 본다). 가짜 분석의 세션 ID는 Anthropic에 없으므로 건너뛴다.

**지우지 않는 것**: 계정(관리자·직원), `analysis_config`(에이전트·환경·키트 파일 ID), "102"의 Anthropic 세션과 도면 사본, 저장소의 `houses/`·`tests/fixtures/`(회귀 시험 기준), 이 PC의 `out/` 폴더.

- [x] 실행 직전에 DB를 다시 읽어 남길 2채와 지울 목록(집 이름·ID·상태, 분석 상태, 파일 수)을 사용자에게 보여 주고 승인받는다. 그 사이 새로 생긴 집이 있으면 지울 목록에 넣지 않고 묻는다.
- [x] 로컬 서버(같은 DB)에서 관리자 계정으로 작업 3의 삭제 기능을 써서 지운다(기능 확인을 겸한다). 집이 없는 분석도 지운다. 남길 2채의 ID는 지우기 전에 한 번 더 대조한다.
- [x] 2단계 시험 세션 4개와 실패한 시작의 도면 사본은 앱 밖의 것이므로 `out/*/usage.json`의 세션 ID와 Anthropic 목록으로 대상을 확인한 뒤 지운다(실행 전에 세션 ID 목록을 보여 준다).
- [x] 확인: `houses` 2행(위 두 ID), `analyses` 1행(`47a5c1a3-…`), `house_shares`는 Bellara 원본의 1개, `drawings` 버킷 1개, `previews` 버킷 1개. 실제 주소의 집 목록에 두 채만 보이고 Bellara 공유 링크가 그대로 열린다.
- 끝: 실제 사이트에 Bellara 원본과 "102"만 남는다.

## 묶음 2. 새 기능

### 작업 5 — 3D 방 이름표와 켜고 끄기

- [x] 시험 먼저: `tests/` 쪽 `lib/houses/view` 시험에 `labels=0`만 받아들이는 것, `viewer/check-build.cjs`에 `#labelToggle`이 있는 것.
- [x] `viewer/app.js`: 지금 평면 보기에서만 보이는 방 이름표(`roomTags`)를 3D에서도 그린다. 보이는 조건: 이름표가 켜져 있고, 그 방의 층이 화면에 보이고, 보기 방식이 "층 분리" 또는 "평면". "외관"에서는 방이 가려지므로 그리지 않는다. 층 분리에서는 층이 벌어진 만큼 이름표 위치도 옮긴다.
- [x] 겹침 처리(Review Focus 4): 화면에 투영한 뒤 무대 밖·카메라 뒤는 숨기고, 두 이름표의 상자가 겹치면 카메라에서 먼 쪽을 숨긴다.
- [x] `viewer/template.html`·`style.css`: 무대 아래 "도장면" 버튼 옆에 `#labelToggle`("방 이름 / Room labels", `aria-pressed`). 기본 켬.
- [x] `lib/houses/view.ts`: `VIEW_KEYS`에 `labels`(값 `0`). 뷰어 `getView`·`setView`가 주고받는다. 공유 링크에도 실린다.
- [x] `viewer/embed-sample.html`과 로컬 집 화면(남겨 둔 Bellara 원본, 방이 25개인 "102")에서 1280px·390px 폭, 전체 층·한 층·평면, 한국어·영어, 키보드로 버튼 조작을 확인한다.
- 끝: 3D에서 방마다 이름이 보이고 버튼으로 끄고 켤 수 있다. 이름표를 누르면 지금처럼 그 방이 선택된다.

### 작업 6 — 집마다 내부 메모

"interial 메모"는 **직원만 보는 내부 메모**다(공유 링크에는 나가지 않는다. 2026-12-02 사용자 확인).

- [x] `supabase/migrations/20261203000000_house_notes.sql`을 쓴다(위 "메모 표", 색인 `(house_id, created_at)`, 권한·RLS). **사용자 승인 뒤 조정자가 적용**하고 `lib/supabase/database.types.ts`를 갱신한다. 적용 뒤 보안 점검(`get_advisors`)을 본다.
- [x] 시험 먼저(`tests/notes-actions.test.ts`): 빈 글·2,000자 초과 거절, 앞뒤 공백 정리, 남의 메모 수정·삭제는 `forbidden`, 관리자는 가능, 없는 집은 `not_found`. `tests/rls.integration.test.ts`에 직원 두 명 사이의 수정·삭제 규칙과 비활성 사용자 차단. `tests/shared-house.test.ts`에 공유 응답에 메모가 없다는 것(Review Focus 5).
- [x] `lib/actions/notes.ts`: `listNotes`, `addNote`, `updateNote`, `deleteNote`.
- [x] `components/notes-panel.tsx`: 집 화면의 패널 자리(확인할 항목 아래)에 "메모 / Notes". 목록(쓴 사람, 시각, 고쳤으면 "수정됨"), 입력칸과 "추가", 내 메모에는 "수정"·"삭제"(삭제는 한 번 더 묻는다). 글은 글자 그대로, 줄바꿈은 살린다. 저장 실패 시 적던 글을 지우지 않는다.
- [x] `app/(app)/houses/[id]/page.tsx`·`components/house-editor.tsx`에 `notesPanel` 자리를 더한다. 집을 지우면 메모도 함께 지워진다(작업 3의 확인 창 문구에 이미 있다).
- [x] `npm run verify`. 로컬에서 추가·수정·삭제, 직원·관리자 계정, 390px 폭, 키보드, 한국어·영어를 확인한다.
- 끝: 직원이 집마다 메모를 추가·수정·삭제할 수 있고 공유 화면에는 보이지 않는다.

## 묶음 3. 운영 준비

### 작업 7 — 분석 설정과 남은 문제

사용자 결정(2026-12-03): 기본 상한은 **$12**이고 "수정" 버튼으로 바꿀 수 있게 한다. 상한에 닿으면 **안내 창을 열어 "계속 진행"과 "현재까지 진행한 결과로 마무리" 가운데 고르게** 한다. 앱 이름은 "Floor Plan Auto"로 통일하고, 공유 화면의 이름은 **"PBC - Floor Plan Auto"**다.

- [x] 금액 상한에 닿은 뒤의 선택(서버): `lib/analysis/service.ts`에 `resume`(상한을 올려 이어 가기)와 `finishStopped`(지금까지의 결과로 마무리), `lib/analysis/types.ts`·`client.ts`·`fake.ts`에 `updateBudget`, `lib/actions/analyses.ts`에 `resumeAnalysis(id, budgetUsd)`·`finishAnalysis(id)`. Anthropic 세션은 상한에 닿으면 끝나지 않고 멈춰 있고, 상한을 바꾸면 이벤트를 보내지 않아도 스스로 이어 간다(문서로 확인). 새 상한은 지금까지 쓴 금액과 지금 상한보다 크고 $100 이하여야 한다.
- [x] 선택 안내 창(화면): `components/budget-dialog.tsx`. 진행 화면이 상한에 닿은 것을 알게 되면 한 번 저절로 열린다(멈춘 분석을 다시 열었을 때도). "나중에 정하기"·Esc로 닫으면 아무 일도 하지 않고, 진행 화면의 "계속할지 마무리할지 고르기" 버튼으로 다시 연다.
- [x] 분석 기본 금액 상한(코드): `DEFAULT_BUDGET_USD = 12`(`lib/analysis/limits.ts`), `lib/actions/analysis-settings.ts`(`getAnalysisSettings`·`updateDefaultBudget`), `/settings` "분석 설정"(값과 "수정" 버튼 → 입력칸·저장·취소), 머리글의 "설정" 메뉴, 올리기 화면의 금액 상한 기본값.
- [x] 분석 기본 금액 상한(DB): `supabase/migrations/20261203010000_analysis_default_budget.sql`(`analysis_config.default_budget_cents`, 100~10000, 기본 1200, 이 칸은 admin만 바꾸게 하는 트리거). 사용자 승인을 받아 2026-12-03에 실제 DB에 적용했다.
- [x] 4단계에서 남은 문제: 결과 수령에서 실패한 분석(집 원본 없음, 생성기 거부)은 `stop_reason`에 `collect`를 적어 단계 표시가 "결과 받는 중"에서 멈춘 것으로 보인다. 도면 겹쳐 보기의 방 이름은 큰 방부터 자리를 잡고 겹치는 이름을 숨긴다(확대하면 더 보이고, 고른 방·포커스가 있는 방은 언제나 보인다). 뷰어 머리글·바닥글·탭 제목·공유 제목의 "Surface Ledger"를 "PBC - Floor Plan Auto"로 바꿨다(앱 안 화면은 "Floor Plan Auto" 그대로).
- [ ] 실제 API로 "상한을 올려 계속 진행" 한 번 돌려 보기(유료. 금액 상한을 승인받은 뒤). 가짜 분석과 단위 시험으로만 확인했다.
- [x] 사용자: Vercel에 `ANTHROPIC_API_KEY` 등록(2026-12-02. 아래 실제 분석이 돈 것으로 확인).
- [x] 사용자: Supabase에서 새 가입 끄기(2026-12-08. `/auth/v1/settings`의 `disable_signup`이 true인 것을 확인했다. 이메일 로그인은 그대로 켜져 있다).
- [x] 실제 주소에서 분석 한 건: 2026-12-02에 사용자가 "102" 도면(평면 한 장: 지하·1층·지붕 평면)으로 돌려 초안이 만들어졌다. DB 기록: 23.5분, $6.09 / 상한 $10, 도구 호출 62회, 채점 1차 수정 필요 → 2차 통과, 방 25개·2개 층, 확인할 항목 30개, 미리보기 1장. 배포 환경에서 시작·상태 조회·결과 수령이 모두 된다는 뜻이다.
- [ ] 그 초안을 고쳐서 "확인 완료"로 저장하기(사용자). 서버 요청 시간(시작 준비, 결과 수령)은 재지 않았다. Vercel 로그로 본다.
- 끝: 실제 주소에서 새 도면 한 건이 올리기부터 저장까지 간다.

## 그 뒤의 묶음 (시작할 때 묶음마다 계획 파일을 따로 쓴다)

유료 실행과 사용자 결정이 필요해 지금은 범위와 끝 기준만 적는다.

| 묶음 | 내용 | 끝 기준 | 먼저 필요한 것 |
|---|---|---|---|
| 4. 분석 흐름 확장 | 평면만 있는 도면 흐름("외부 도면 없음"), 도면 추가 분석(나중에 입면을 더해 외부 채우기), 메모 붙여 재분석 | 평면만 있는 도면 한 건과, 거기에 입면을 더한 한 건이 끝까지 간다 | 유료 실행 예산. 평면만 있는 실제 사례는 "102"가 있다(입면·단면 없이 분석됐다. 외부가 어떻게 나왔는지부터 본다) |
| 5. 도장 범위 선택 | 2026-12-04 사용자 요청으로 바꿨다: 도면을 올릴 때 칠할 곳(실내 천장·벽·목부, 외벽 재료별, 이브스·페이샤·거터·다운파이프, 외부 목부)을 고르고 그 범위만 도장 면으로 보인다. 계획: `docs/superpowers/plans/2026-12-04-paint-scope-selection.md`. **끝남.** 2026-12-04에 구현 · 시험(걸레받이, 도면의 도장 표기 포함), DB 칸(`analyses.paint_scope`) 적용, 커밋 `c1984e2`·`6469782` 운영 배포까지 했다. 범위를 고른 실제 분석 한 건(2026-12-04, 범위 7개)의 결과는 2026-12-08에 확인했다. 진행 기록: `docs/superpowers/plans/2026-12-04-paint-scope-changes.md` | 범위를 바꾸면 3D와 물량표가 바뀌고 Bellara 회귀 시험이 통과한다 | 계획 파일의 "사용자 확인이 필요한 것" 5개. 발코니 날개벽·바닥 하부, 2층 돌출부 하부는 옵션 항목으로 남긴다. 문짝 산정 방식은 금액 계산이라 `Calculate`로 미룬다 |
| 6. 저장 기록 | 이전 저장본 목록과 되돌리기. **끝남.** 2026-12-08에 구현 · 시험 · DB 적용(`house_versions`), 커밋 `b1294ab` 운영 배포까지 했다. 계획과 기록: `docs/superpowers/plans/2026-12-08-save-history.md` | 저장 → 수정 → 되돌리기가 된다(로컬 화면에서 확인) | — |
| 7. 점검과 보고 | 실제 휴대폰, 스크린리더, 두 언어 전체 화면, `docs/stage5-report.md`. 2026-12-08 시작. 계획: `docs/superpowers/plans/2026-12-08-stage5-check-and-report.md` | 5단계 보고서 | — |

## 이 계획에서 하지 않는 것

- 사용자 관리 화면(계정 추가는 지금처럼 Supabase 대시보드와 `seed:dev`).
- 운영용 DB 분리(무료 플랜 한도. 유료로 바꿀 때 한다).
- 견적 기능의 개선. `Calculate` 브랜치는 보관만 하고 `main`의 변경을 따라가지 않는다.
- 분석 정확도 개선(천장고를 낮게 읽는 문제). 묶음 4에서 안내서를 고칠 때 함께 본다.

## 사용자 확인 결과 (2026-12-02)

1. 샘플 삭제 범위: **Bellara 원본과 "102"만 남기고 전부 지운다**(작업 4의 표). 2단계 시험 때의 Anthropic 세션 4개도 "전부"에 넣었다. 실행 직전에 목록으로 한 번 더 승인받는다.
2. 페인트 양(L)·도장 횟수·도포율: 견적 쪽이므로 뺀다.
3. 옵션 항목(사람이 면적을 적는 줄): 도장 면 정보이므로 남긴다.
4. "interial 메모": 직원만 보는 내부 메모다.
5. 삭제 권한: 관리자만(지금 DB 규칙 그대로. 마이그레이션 없음).

## 아직 정하지 않은 것

- 실행 방식: 묶음 1~2는 뷰어와 집 화면의 같은 파일을 차례로 고치므로 한 세션에서 순서대로 하기를 권한다(작업 1 → 2 → 3 → 4 → 5 → 6).

## 실행 기록

**2026-12-02 — 작업 1~3 구현(커밋 전, 작업 폴더).** 기준 커밋 `f56ce0c`. `Calculate` 브랜치는 로컬에 만들었고 아직 push하지 않았다.

확인한 것: `npm run typecheck`·`npm run lint` 통과, Vitest(견적 시험을 빼고 삭제 시험 40개를 더함), `node viewer/check-build.cjs` 통과(브라우저 실행 검사 포함).
로컬 서버(같은 DB)에서 관리자 계정으로: 물량표 탭(1280px·390px, 한국어·영어), CSV(8칸, 금액 칸 없음), 공유 화면, 집 목록의 삭제 버튼과 확인 창.
삭제는 가짜 분석으로 만든 시험용 집 2채와 실패한 분석 2건을 만들어 지우는 것으로 확인했다(DB 행·도면 PDF·미리보기가 모두 사라지고 기존 자료 수는 그대로).

판단한 것(계획과 다르게 했거나 계획이 정하지 않은 것):

- 실행 방식: 작업 폴더의 `main`에서 차례로 하고, 커밋은 사용자가 말할 때 한다(이 저장소의 관례). 진행은 이 문서의 체크 표시로 남긴다.
- 삭제 action은 `lib/actions/houses.ts`·`analyses.ts`가 아니라 `lib/actions/delete.ts` 한 파일에 둔다(문지기와 결과 문구가 같다). 삭제 순서는 `lib/houses/delete.ts`.
- `deleteSession(sessionId, pdfMount)`: 도면 사본을 마운트 경로로 찾으므로 인자가 하나 늘었다. 세션이 만든 산출 파일도 함께 지운다. 가짜 분석 방식(`FPA_ANALYSIS_FAKE=1`)에서는 실제 세션을 지울 수 없으므로 `remote: 'skipped'`로 알린다.
- 삭제 action은 `revalidatePath`를 부르지 않는다. 부르면 지운 줄의 확인 창이 결과를 보여 주기 전에 사라진다. 창을 닫을 때 화면이 목록을 새로 읽는다.
- 집 줄에는 "분석 멈춘 뒤 삭제" 안내를 따로 두지 않았다. 진행 중이면 서버가 거절하고 그 문구를 창에 보인다. 분석 줄은 진행 중이면 삭제 버튼이 없다.
- 뷰어의 단일 HTML(장부 모드가 아닌 화면)도 같은 물량표를 쓴다(예전의 단가 표 경로를 없앴다).
- 공유 링크를 새로 발급할 때 예전 링크의 금액 표시를 잇지 않는다(언제나 `show_prices=false`).
- `tests/rls.integration.test.ts`의 `company_settings` 시험과 `scripts/dev-seed.mjs`의 그 표 줄은 그대로 둔다(표가 DB에 남아 있다). 머리글의 "설정" 문구(`nav.settings`)도 작업 7에서 다시 쓰므로 남겼다.
- Bellara 원본의 부제 "주택 도장 견적"은 집 자료(`meta.job`)라 그대로다. 화면 문구가 아니다.

**2026-12-02 — 묶음 1 코드 검토(별도 검토자, 읽기 전용)와 반영.** 치명적 문제는 없었다. 반영 뒤 `npm run typecheck`·`npm run lint` 통과, Vitest 322개 통과·9개 건너뜀.

고친 것:

- Anthropic 쪽 삭제(`deleteSession`): 세션에 붙은 파일 가운데 도면 PDF가 아닌 것(키트)은 어떤 경우에도 지우지 않고, 세션 범위 파일은 내려받을 수 있는 산출물만 지운다. 파일을 먼저, 세션을 마지막에 지운다(파일에서 실패하면 세션이 남아 다시 시도할 수 있다). 시험 `tests/analysis-client-delete.test.ts`.
- 집 저장(`saveHouse`): 저장된 `estimate`를 먼저 읽어 이 앱이 읽지 않는 칸(단가 등)은 그대로 두고 `exclude`·`items`만 바꾼다. 그대로 두면 `main`에서 한 번 저장할 때 예전 단가가 지워졌다(남기는 Bellara 원본에 단가가 들어 있다).
- 삭제 확인 창: 지우는 중에 창이 닫힌 뒤 결과가 오면 목록을 새로 읽는다. 쓰지 않는 아이콘과 문구(`errors.settingsMissing`)를 지웠다.

그대로 둔 것(판단):

- `get_shared_house`는 바꾸지 않는다(DB의 견적 관련 부분은 `Calculate`가 쓴다). 지금 `show_prices`가 켜진 링크는 0개이고 이 앱은 그 값을 켜는 길이 없다. 직원 계정으로 DB를 직접 고치면 켤 수 있다는 점은 남는다.
- 집을 지울 때 `analyses.house_id`가 그 집인 분석만 함께 지운다. 결과 수령이 중간에 끊겨 `houses.analysis_id`만 남은 분석은 "집 없는 분석"으로 목록에 남으므로 따로 지운다(드문 경우).
- Anthropic 쪽 삭제는 실제 세션으로 아직 돌려 보지 못했다(가짜 분석만 확인). 작업 4에서 지워도 되는 2단계 시험 세션 하나로 먼저 돌려 보고, 그다음 나머지를 지운다.

**2026-12-03 — 작업 4 실행(사용자 승인 "지워줘").** 지우기 직전에 DB와 Anthropic 목록을 다시 읽어 대상이 그대로인 것을 확인했다.

실제 세션으로 돌려 보며 알게 된 것(코드에 반영):

- 세션에 붙는 파일(도면 PDF, 키트)은 세션마다 새 ID를 받는 **사본**이다. 같은 키트로 만든 두 세션의 키트 파일 ID가 서로 다르다. 그래서 세션의 자원을 지워도 여러 세션이 함께 쓰는 키트 원본은 건드리지 않는다.
- **처음 올린 도면 PDF는 세션을 지워도 Anthropic에 남는다.** 앱은 그 ID를 어디에도 적어 두지 않아 지울 수 없었다. 고친 것: 세션을 만들 때 `metadata.pdf_file_id`에 적고(`lib/analysis/service.ts`), `deleteSession`이 그것도 지운다. 세션 만들기가 실패하면 방금 올린 도면을 바로 지운다(`deleteFile`. 2026-11-30의 주인 없는 사본이 이렇게 생겼다). DB 변경은 없다.
- 세션이 살아 있어도 그 사본과 산출 파일을 지울 수 있다. 파일 먼저, 세션 마지막 순서가 실제로 동작한다.

지운 것:

- 앱의 삭제 기능(로컬 서버, 실제 분석 방식, 관리자 계정)으로 집 7채와 집 없는 분석 7건. 집에 딸린 분석 6건, 도면 PDF 12개, 미리보기 35장이 함께 지워졌다. 14번 모두 "지웠습니다"로 끝났다.
- 11월 30일 Bellara 실제 분석은 앱의 삭제 기능이 Anthropic의 세션, 도면 사본, 산출 파일, 처음 올린 도면까지 지웠다(세션에 `pdf_file_id`를 먼저 적어 준 뒤 실행).
- 한 번 쓰는 스크립트(저장소 밖)로 2단계 시험 세션 4개와 그 도면 사본·산출 파일, 2단계 때 올린 도면 원본 4개, 실패한 시작에서 남은 도면 사본 1개.

남은 것(확인함):

- DB: 집 2채(Bellara 원본 `6e39aac2-…` 확인 완료, "102" `2f72a4da-…` 초안), 분석 1건(`47a5c1a3-…`), 살아 있는 공유 링크 1개(Bellara), `drawings` 1개, `previews` 1개, 계정 2개.
- Anthropic: 세션 1개("102")와 그 도면 원본 1개. "102" 세션에는 나중에 앱으로 지울 때 원본까지 지워지도록 `metadata.pdf_file_id`를 적어 두었다. 도면이 아닌 파일 90개(앱과 2단계 실행기가 올린 키트: 안내서·도구·생성기)는 고객 자료가 아니라 그대로 두었다.
- 실제 주소에서 로그인 화면과 Bellara 공유 링크가 열린다. 끝난 뒤 `npm run verify` 통과(Vitest 326개 통과·9개 건너뜀, 파이썬 108개, 빌드).

**2026-12-03 — 작업 5·6 구현.** 사용자 승인을 받아 `house_notes` 마이그레이션을 실제 DB에 적용했다. 커밋 전.

작업 5(3D 방 이름표):

- 방 이름과 위치는 모델의 `meta.roomTags`에 이미 있다(집 원본의 `tagAt`. 남긴 두 집은 15/16개, 25/25개 방에 있다). 뷰어만 고쳤다.
- 층 분리(3D)에서 보이는 층의 방에 이름표를 그린다. 카메라에 가까운 것부터 자리를 잡고, 겹치거나 무대 밖이면 숨긴다. 평면 보기는 예전처럼 모두 그린다. 외관·정면도에서는 그리지 않고 버튼도 숨긴다.
- 무대 아래 "도장면" 옆에 "방 이름" 버튼(`#labelToggle`, 기본 켬). 끈 상태는 주소의 `labels=0`으로 남아 공유 링크에도 실린다.
- 평면 보기의 촘촘한 바탕은 이름표가 보이는지가 아니라 평면 보기인지(`.stage.is-plan`)로 정한다(3D에서 이름표를 켜도 바탕이 바뀌지 않게).
- 확인: 방 25개짜리 집에서 전체 층 16개·지하층 7개·1층 13개가 겹침 0, 무대 밖 0으로 보인다. 끄기·다시 켜기, 평면, 영어, 이름표를 눌러 방 선택, 390px 폭, 공유 화면의 `labels=0`. Bellara는 외관·정면도에서 이름표와 버튼이 숨는다.

작업 6(내부 메모):

- 표에 `author`(쓴 사람의 이메일) 칸을 더했다. `user_profiles`는 본인 행만 읽을 수 있어 화면이 다른 사람의 이름을 조회할 수 없기 때문이다. 넣는 순간에 DB 트리거가 적는다(화면이 보낸 값은 버린다).
- 로그인한 사람이 고칠 수 있는 칸은 `body` 하나로 좁혔다(`grant update (body)`). 메모를 다른 집으로 옮길 수 없다.
- 메모는 집 저장과 별개로 바로 저장된다. 패널은 다른 패널처럼 접힌 채로 시작하고 메모 수가 접힌 줄에 보인다.
- 확인: 시험 `tests/notes-actions.test.ts` 19개. 실제 DB에서 `npm run test:rls` 10개 통과(메모 권한 포함: 남의 이름으로 넣어도 서버가 고쳐 적음, 직원은 남의 메모를 못 고침, 관리자는 가능, 익명은 못 읽음, 집을 지우면 함께 사라짐). 마이그레이션 뒤 보안 점검의 경고는 전과 같은 3건이다.
- 로컬 화면: 관리자와 직원 계정으로 추가·수정·삭제, HTML이 글자로 보이는 것, 남의 메모에 버튼이 없는 것, 저장 뒤 포커스, 390px 폭. 확인용 메모는 지웠다(메모 0개).
- 알게 된 것: `npm run test:rls`가 끝나며 로그아웃하면 같은 계정의 브라우저 로그인도 끊긴다.

끝난 뒤 `npm run verify` 통과(Vitest 349개 통과·10개 건너뜀, 파이썬 108개, 빌드), `node viewer/check-build.cjs` 통과.

**2026-12-03 — 묶음 1·2 커밋과 배포.** 커밋 `2938806`을 `main`에 push했고 Vercel이 자동으로 운영 배포했다(Ready). `Calculate` 브랜치(`f56ce0c`)도 push했다.
실제 주소에서 확인한 것: 로그인 없이 열면 로그인 화면으로 간다, 생성기는 비밀값 없는 요청을 거절한다, Bellara 공유 화면이 "모델 탐색 / 물량표" 탭과 방 이름표 9개, "방 이름" 버튼으로 열리고 금액 글자가 없다, 물량표의 합계가 1,140.3 m²로 전과 같다, 공유 화면에 메모가 없다.
확인하지 못한 것: 실제 주소의 로그인 뒤 화면(집 목록의 삭제 버튼, 메모 패널). 로컬 서버에서 같은 DB로 확인했다.

**2026-12-03 — 작업 7 구현(커밋 전, 작업 폴더).** 기준 커밋 `2938806`.

판단한 것(계획이 정하지 않았거나 계획과 다르게 한 것):

- 기본 상한의 수정 권한은 **관리자만**이다(직원에게는 값과 "관리자만 바꿀 수 있습니다" 안내만 보인다). 사용자는 "수정 가능하게"라고만 했다. 직원도 분석마다 올리기 화면에서 상한을 바꿀 수 있으므로 일에는 지장이 없다. 직원도 바꾸게 하려면 `updateDefaultBudget`의 역할 검사와 마이그레이션의 트리거를 빼면 된다.
- 기본 상한은 코드 상수($12)와 DB 값 두 곳에 있다. DB 칸이 아직 없거나 읽지 못하면 $12로 동작한다(배포와 DB 적용의 순서에 묶이지 않고, 설정을 못 읽어도 분석은 시작할 수 있다).
- `analysis_config`는 분석을 시작하는 직원도 고치는 표다(에이전트·환경 ID). 표 권한과 RLS 정책은 그대로 두고 `default_budget_cents`만 트리거(`app_auth.guard_default_budget`)로 admin에게 묶었다.
- 선택 창의 처음 포커스는 버튼이 아니라 제목이다. 금액이 드는 선택이고 창이 저절로 열리므로 Enter 한 번에 금액이 나가지 않게 했다.
- "현재까지 진행한 결과로 마무리"로 만든 분석은 `done`이고 `stop_reason`은 `budget_reached`로 남는다. 진행 화면이 "상한에서 멈춘 뒤 현재까지 결과로 만든 초안"이라고 알린다. 결과가 덜 돼 집을 만들 수 없으면 실패로 끝내지 않고 멈춘 상태로 돌아가 이유를 보인다(상한을 올려 계속하기를 다시 고를 수 있다).
- 이어 가면 멈춰 있던 시간은 시간 상한(`maxMinutes`)에 넣지 않는다(`started_at`을 그만큼 뒤로 옮긴다). 사용자가 며칠 뒤에 골라도 바로 시간 상한에 걸리지 않는다.
- 좁은 화면의 공유 화면 머리글: 이름이 길어져 400px 이하에서 글자를 15px로, 380px 이하에서는 13px 두 줄로 접는다. 언어 버튼은 줄바꿈하지 않는다.
- 올리기 화면의 안내 문구("상한에 닿으면 집은 만들어지지 않습니다")를 새 동작에 맞게 고쳤다.

확인한 것:

- 시험: `tests/analysis-service.test.ts`(이어 가기·마무리), `tests/analysis-actions.test.ts`, `tests/analysis-progress-view.test.ts`, `tests/analysis-settings-actions.test.ts`(19개), `tests/sheets.test.ts`(`pickLabels`). `node viewer/check-build.cjs` 통과.
- 로컬 서버(가짜 분석, 같은 DB, 관리자 계정): 상한 $12에서 창이 저절로 열림 → "나중에 정하기"·Esc·다시 열기 → 낮은 값·한도 초과 값의 안내 → $17로 계속 진행(분석 중으로 돌아가 완료, 지난 시간이 이어짐) / 현재까지 결과로 마무리(완료, 초안 열기). 처리 뒤 포커스가 상태 안내로 간다. 390px 폭과 영어.
- 설정 화면: $12.00과 "수정", 입력칸으로 포커스, 잘못된 값 안내, 취소. DB 적용 전에는 저장이 "저장하지 못했습니다"로 끝났고(포커스는 입력칸으로 돌아간다), 적용 뒤에는 $15.50으로 저장 → 올리기 화면의 기본값이 15.5 → 다시 $12로 저장까지 확인했다. 직원 계정에는 "수정" 버튼이 없고 "관리자만 바꿀 수 있습니다"가 보인다.
- DB 적용 뒤: 값 1200, 트리거 2개(`stamp_row`, `guard_default_budget`), 집 2채·분석 1건 그대로. 보안 권고는 전과 같은 3건(공유용 `get_shared_house`, 유출 비밀번호 검사 꺼짐)이고 새로 생긴 것은 없다. `npm run test:rls` 11개 통과(직원은 이 칸을 바꾸면 42501로 거절되고 다른 칸은 고친다, 관리자는 바꾼다, 범위 밖 값은 거절).
- `npm run verify` 통과(Vitest 401개 통과·11개 건너뜀, 파이썬 108개, 빌드에 `/settings` 포함).
- 생성기가 거부하는 가짜 분석: 단계 표시가 "결과 받는 중 (여기서 멈춤)".
- 공유 화면(Bellara): 머리글·바닥글 "PBC - Floor Plan Auto", 탭 제목 "〈집 제목〉 · PBC - Floor Plan Auto". 430·390·380·360·320px, 한국어·영어에서 가로 넘침 없음.
- 도면 겹쳐 보기("102", 1층 방 15개): 맞춤 배율에서 이름 8개(겹침 0), 338%에서 15개(겹침 0), 390px 폭에서 3개(겹침 0). 숨은 방을 고르면 그 이름이 보인다.
- 확인에 쓴 가짜 분석 4건과 시험용 집 3채는 앱의 삭제 기능으로 지웠다(집 2채·분석 1건으로 돌아옴).

확인하지 못한 것:

- 실제 API에서 상한을 올려 이어 가기(유료 실행). 가짜 분석과 문서로만 확인했다. 세션이 멈춘 채로 얼마나 오래 이어 갈 수 있는지도 모른다(이어 가기가 거절되면 창에 "상한을 올리지 못했습니다"가 보이고 멈춘 그대로 남는다).
- "현재까지 결과로 마무리"가 집을 만들지 못하는 화면(단위 시험만).
- 스크린리더, 실제 휴대폰.
- 결과 수령 도중 서버 요청이 끊기면 분석이 "결과 받는 중"에 머문다(4단계부터 있던 한계. 이번에 고치지 않았다).

**2026-12-03 — 작업 7 커밋과 배포.** 커밋 `a8268a6`을 `main`에 push했고 Vercel이 자동으로 운영 배포했다(Ready).
실제 주소에서 로그인 없이 확인한 것: `/`·`/houses`·`/settings`·`/analyses/new`는 로그인 화면으로 간다, 생성기는 비밀값 없는 요청을 401로 거절한다, Bellara 공유 화면의 머리글·바닥글·탭 제목이 "PBC - Floor Plan Auto"이고 360px 폭에서 가로로 넘치지 않는다.
확인하지 못한 것: 실제 주소의 로그인 뒤 화면(설정의 "수정", 새 도면 분석의 기본 상한 12, 상한에 닿았을 때의 선택 창). 로컬 서버에서 같은 DB로 확인했다.

### 2026-12-04 — 묶음 5(도장 범위 선택) 구현

- 사용자 요청으로 묶음 5를 "도면을 올릴 때 칠할 곳을 고르고, 그 범위만 도장 면으로 보인다"로 바꿔 구현했다. 항목은 18개(걸레받이 포함)이고, 외벽을 칠하는지는 도면 표기와 선택으로 확인한다.
- Orca 작업자에게 나눠 맡겼다(작업자는 커밋하지 않았다). `npm run verify` 통과: Vitest 505 통과 / 12 건너뜀, 파이썬 135 통과, 빌드 성공.
- 남은 것: `analyses.paint_scope` 칸을 실제 DB에 적용(승인 대기. 코드 배포보다 먼저), 그 뒤 업로드 흐름 확인과 RLS 시험, 유료 실제 분석 한 건.
- "102" 집은 2026-12-04 아침에 실제 사이트에서 지워졌다(이 작업과 무관. 사용자에게 확인을 부탁했다). 작업 7의 "그 초안을 확인 완료로 저장하기"는 대상이 없어졌다.

### 2026-12-08 — 실제 분석 확인과 묶음 6(저장 기록)

- 사용자가 2026-12-04에 실제 사이트에서 올린 분석 한 건(범위 7개, $7.18, 27분)의 결과가 도장 범위 규칙대로 나온 것을 확인했다(자세한 것은 `2026-12-04-paint-scope-changes.md`).
- 묶음 6을 Orca 작업자 둘(서버 S, 화면 U)과 검토 작업자 하나로 구현했다. `house_versions` 표는 사용자 승인 뒤 실제 DB에 적용했다. `npm run verify` 통과(Vitest 589 통과 / 13 건너뜀, 파이썬 135 통과, 빌드), RLS 시험 13 통과 / 1 건너뜀. 커밋은 아직 하지 않았다.
