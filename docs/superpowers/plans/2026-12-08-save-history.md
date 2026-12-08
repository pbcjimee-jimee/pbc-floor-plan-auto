# 저장 기록 Implementation Plan (5단계 묶음 6)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans 또는 superpowers:subagent-driven-development. 단계는 체크박스(`- [ ]`)로 따라간다. 시험을 먼저 쓰고 실패를 본 뒤 구현한다.

**Goal:** 집을 저장할 때마다 저장본이 남고, 집 화면의 "저장 기록"에서 이전 저장본으로 되돌릴 수 있다.

**Architecture:** 새 표 `house_versions`에 저장할 때마다 그때의 집 원본·도장 설정·상태·확인 표시를 한 줄로 넣는다. 표시 모델은 넣지 않고 되돌릴 때 생성기로 다시 만든다. 되돌리기는 저장과 같은 길을 타고, 기록을 지우거나 고치지 않고 "되돌림" 한 줄을 더한다.

**Tech Stack:** Supabase(마이그레이션 1개, RLS), Next.js 16 Server Actions + Zod 4, React 19, Vitest 4.

**Spec:** 따로 없다. 이 문서의 "설계"가 기준이다. 바탕: `docs/superpowers/plans/2026-12-02-stage5-scope-and-polish.md`의 묶음 6("이전 저장본 목록과 되돌리기. 끝 기준: 저장 → 수정 → 되돌리기가 된다").

## 설계 (조정자가 정한 것. 다르면 알려 주세요)

- **언제 남기나**: 저장할 때마다 한 줄(`save`). 그 집의 기록이 하나도 없을 때의 첫 저장에서는, 저장하기 전의 상태도 "처음 상태"(`initial`)로 한 줄 남긴다. 그래서 분석이 만든 초안이나 이 기능 전에 만든 집도 첫 수정 전 상태로 돌아갈 수 있다.
- **무엇을 남기나**: 집 원본(`source`), 도장 설정(`estimate` 전체), 상태(초안/확인 완료), 제목·지역, 확인한 항목의 id 목록, 저장한 사람의 이메일과 시각. 표시 모델·도면 미리보기·메모·공유 링크는 남기지 않는다.
- **몇 개까지**: 집마다 최근 30개. 넘으면 가장 오래된 것부터 DB가 지운다.
- **되돌리기**: 활성 사용자 누구나(저장과 같은 권한). 고른 저장본의 내용으로 집을 다시 저장하고(모델은 생성기로 다시 만든다) `restore` 한 줄을 더한다. 되돌리기 직전 상태도 이미 기록에 있으므로 다시 돌아올 수 있다.
- **도장 설정은 통째로 바꾼다**: 평소 저장은 저장된 값의 모르는 칸을 지키려고 합치지만, 되돌리기는 저장본의 `estimate`를 그대로 쓴다(범위가 없던 저장본으로 되돌리면 범위 칸도 없어진다).
- **저장하지 않은 변경이 있을 때**: 되돌리기 확인 창이 "저장하지 않은 변경은 사라집니다"를 알리고, 확인하면 진행한다.
- **기록을 못 쓸 때**: 저장 자체는 성공시킨다(표가 아직 없거나 쓰기가 실패해도). 화면에 "저장했지만 저장 기록에는 남기지 못했습니다"를 알린다. 그래서 코드 배포와 DB 적용의 순서가 바뀌어도 저장이 막히지 않는다.
- **집을 지우면** 저장 기록도 함께 지워진다(삭제 확인 창의 목록에 "저장 기록"을 더한다).
- **하지 않는 것**: 저장본끼리 비교해 보기, 저장본에 이름·설명 붙이기, 저장본 하나만 지우기, 되돌리기 전 미리 보기.

## Global Constraints

- `any` 금지, Server Action은 `requireUser()` → Zod → `{ok:true,data} | {ok:false,error}`. 파일 이름 kebab-case. 문서·주석은 한국어.
- 새 화면은 한국어/English, WCAG 2.2 AA(확인 창은 `<dialog>`, 포커스 이동과 복귀, 색만으로 전하지 않는다, 44px 터치 영역).
- 새 의존성 없음. `main`에 견적·단가·금액을 다시 넣지 않는다.
- 마이그레이션 적용, 커밋·push는 사용자 승인 뒤. Supabase는 `yacuptcsmbkwaintubyo`만. service role 키를 쓰지 않는다(모든 접근은 로그인한 사용자의 RLS).
- 저장소 파일에 고객 이름·주소를 쓰지 않는다.
- Next 16 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 문서를 읽는다.

## Review Focus

1. **기록을 못 써도 저장은 된다**: `house_versions`가 없거나 넣기가 실패해도 `saveHouse`는 성공하고 `historySaved: false`를 준다(`tests/houses-actions.test.ts`).
2. **되돌릴 저장본을 지금 생성기가 거절할 때**: 집은 바뀌지 않고 이유를 알린다(`tests/versions-actions.test.ts`).
3. **"처음 상태"는 한 번만**: 기록이 이미 있으면 다시 넣지 않는다. 기록 읽기에 실패했을 때는 넣지 않는다(중복보다 빠지는 편이 낫다).
4. **되돌리기는 도장 설정을 통째로 바꾼다**: 저장된 설정에 `scope`가 있어도 `scope`가 없는 저장본으로 되돌리면 없어진다.
5. **다른 집의 저장본 id**로 되돌리기를 부르면 `not_found`다(집 id와 저장본 id를 함께 건다).

## 작업 사이의 약속 (인터페이스)

```sql
-- supabase/migrations/20261208000000_house_versions.sql
create table public.house_versions (
  id uuid primary key default gen_random_uuid(),
  house_id uuid not null references public.houses (id) on delete cascade,
  kind text not null default 'save' check (kind in ('initial', 'save', 'restore')),
  restored_from uuid references public.house_versions (id) on delete set null,
  status <houses.status와 같은 타입> not null,
  title text not null,
  locality text,
  source jsonb not null check (jsonb_typeof(source) = 'object'),
  estimate jsonb not null default '{}'::jsonb check (jsonb_typeof(estimate) = 'object'),
  resolved jsonb not null default '[]'::jsonb check (jsonb_typeof(resolved) = 'array'),
  author text check (author is null or char_length(author) <= 320),
  created_by uuid references public.user_profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
-- 색인 (house_id, created_at desc). author는 house_notes와 같은 방식(넣는 순간 서버가 이메일을 적는다).
-- 권한: authenticated는 select · insert만(고치기·지우기 없음). RLS: 활성 사용자만 읽고 넣는다. anon에는 권한도 정책도 없다.
-- 집마다 최근 30개만 남기는 after insert 트리거(app_auth 스키마의 security definer 함수, search_path = '', 실행 권한 모두 회수).
```

```ts
// lib/houses/versions.ts (server-only 아님: 타입과 순수 함수)
export const MAX_VERSIONS = 30
export type VersionKind = 'initial' | 'save' | 'restore'
export type HouseVersion = {
  id: string; kind: VersionKind; restoredFrom: string | null
  status: HouseStatus; title: string; author: string | null; createdAt: string
  /** 도장 범위에 든 항목 수. 범위 칸이 없는 저장본은 null */
  scopeCount: number | null
}

// lib/actions/versions.ts
export async function listVersions(houseId: string): Promise<Result<{ available: boolean; versions: HouseVersion[] }>>
//   최신순. 표가 없으면(마이그레이션 전) ok({ available: false, versions: [] }).
export async function restoreVersion(houseId: string, versionId: string): Promise<Result<HouseSummary & { historySaved: boolean }>>

// lib/actions/houses.ts
export async function saveHouse(…): Promise<Result<HouseSummary & { historySaved: boolean }>>
```

집 화면: `components/versions-panel.tsx`가 `listVersions`·`restoreVersion`을 쓴다. `HouseEditorContextValue`에 저장이 성공할 때마다 올라가는 `saveSeq: number`를 더해 패널이 목록을 다시 읽는다. 되돌린 뒤에는 서버에서 집을 다시 읽어 편집 상태를 통째로 바꾼다(저장 버튼이 꺼진 상태).

---

## 작업 1 — 표, 저장 때 기록 남기기, 목록과 되돌리기 (서버)

**Files:** Create `supabase/migrations/20261208000000_house_versions.sql`, `lib/houses/versions.ts`, `lib/actions/versions.ts`, `tests/versions.test.ts`, `tests/versions-actions.test.ts` · Modify `lib/supabase/database.types.ts`, `lib/actions/houses.ts`, `tests/houses-actions.test.ts`, `tests/rls.integration.test.ts`, 시험용 메모리 DB가 있으면 그 파일

- [x] 마이그레이션을 **파일로만** 쓴다(위 약속, `house_notes` 마이그레이션과 같은 문체·권한 방식). **DB에 적용하지 않는다.** 적용은 사용자 승인 뒤 조정자가 한다.
- [x] `lib/supabase/database.types.ts`에 `house_versions`의 Row·Insert·Update를 손으로 더한다.
- [x] 시험 먼저 `tests/versions.test.ts`: DB 행 → `HouseVersion`(범위 수, 모르는 `kind`는 `save`로, 잘못된 행은 버림).
- [x] 시험 먼저 `tests/houses-actions.test.ts`: 저장이 성공하면 `save` 한 줄이 들어가고 `historySaved: true`. 그 집의 기록이 없으면 저장 전 상태가 `initial`로 먼저 들어간다(저장 전의 원본·설정·상태·확인 표시 그대로). 기록이 있으면 `initial`을 넣지 않는다. 기록 읽기나 넣기가 실패하면(표 없음 포함) 저장은 성공하고 `historySaved: false`(Review Focus 1·3).
- [x] 시험 먼저 `tests/versions-actions.test.ts`: `listVersions`는 최신순, 표가 없으면 `available: false`. `restoreVersion`은 저장본의 원본으로 모델을 다시 만들고 집을 고친 뒤 `restore` 한 줄(`restored_from`)을 넣는다. 도장 설정은 통째로 바뀐다(Review Focus 4). 생성기가 거절하면 집을 고치지 않는다(Review Focus 2). 다른 집의 저장본 id는 `not_found`(Review Focus 5). 잘못된 id는 `validation`.
- [x] 구현: `lib/houses/versions.ts`, `lib/actions/versions.ts`, `saveHouse`의 기록 남기기(집 update가 성공한 뒤에 넣는다).
- [x] `tests/rls.integration.test.ts`에 경우를 더한다(**돌리지 않는다**. 적용 뒤 조정자가 돌린다): 직원이 저장본을 넣고 읽는다, 고치기·지우기는 거절, 31개째를 넣으면 가장 오래된 것이 지워진다, 집을 지우면 함께 지워진다.
- [x] `npx vitest run tests/versions.test.ts tests/versions-actions.test.ts tests/houses-actions.test.ts`, `npm run typecheck`, `npm run lint`, `npm run test:run`.

끝: 저장할 때마다 기록이 남고(표가 있으면), 서버 액션으로 목록을 읽고 되돌릴 수 있다.

## 작업 2 — 집 화면의 "저장 기록" 패널

**Files:** Create `components/versions-panel.tsx`(필요하면 순수 함수 파일과 그 시험) · Modify `components/house-editor.tsx`, `app/(app)/houses/[id]/page.tsx`, `components/delete-button.tsx`(삭제 확인 창 목록), `lib/i18n.ts`

- [x] `components/house-editor.tsx`: 패널 자리 `versionsPanel`(공유 링크 아래), 컨텍스트에 `saveSeq`. 저장 결과의 `historySaved`가 false면 저장 알림에 "저장했지만 저장 기록에는 남기지 못했습니다"를 덧붙인다. 되돌린 뒤 편집 상태를 서버 값으로 통째로 바꾸는 길(예: `router.refresh()`와 집의 `updated_at`을 key로 한 다시 올리기)을 만든다.
- [x] `components/versions-panel.tsx`: 접는 패널 "저장 기록 / Save history". 목록(최신순): 시각, 저장한 사람, 상태, 종류(처음 상태 / 저장 / 되돌림), 도장 범위 항목 수. 맨 위 줄에는 "지금" 표시. 다른 줄에는 "이 저장본으로 되돌리기" 버튼.
- [x] 되돌리기 확인 창(`<dialog>`): 어느 저장본인지(시각·사람), "지금 상태는 기록에 남아 있어 다시 돌아올 수 있습니다", 저장하지 않은 변경이 있으면 "저장하지 않은 변경은 사라집니다". 진행 중에는 버튼을 잠그고, 실패하면 창 안에 이유를 보이고 닫지 않는다. 닫으면 누른 버튼으로 포커스가 돌아간다.
- [x] 상태: 읽는 중, 기록 없음("아직 저장 기록이 없습니다. 저장하면 여기에 남습니다"), 읽기 실패(다시 시도), 표가 없음(`available: false` → "저장 기록을 아직 쓸 수 없습니다").
- [x] 삭제 확인 창의 "함께 지워지는 것" 목록에 "저장 기록"을 더한다(ko/en).
- [x] 관련 시험, `npm run typecheck`, `npm run lint`, `npm run test:run`.

끝: 집 화면에서 저장 → 수정 → 저장 → 이전 저장본으로 되돌리기가 된다.

## 작업 3 — 확인 (조정자)

- [x] 코드 검토(새 눈으로 한 번) 뒤 결함 수정. (높음 0, 중간 1, 낮음 4. 중간 1과 낮음 3을 고쳤고 낮음 1은 고치지 않기로 했다)
- [x] `npm run verify`. (결함 수정 뒤 다시: Vitest 589 통과 / 13 건너뜀, 파이썬 135 통과, 빌드 성공)
- [x] 마이그레이션 적용(사용자 승인 뒤), 보안 점검, `npm run test:rls`. (2026-12-08 적용. 보안 경고는 전과 같은 3건. RLS 시험 13 통과 / 1 건너뜀)
- [x] 로컬 화면(같은 DB, 시험용 집): 저장 두 번 → 목록 → 되돌리기 → 다시 되돌아오기, 저장하지 않은 변경이 있을 때의 확인 창, 390px·영어. 시험용 집은 지웠다. (키보드만으로 하는 조작은 Esc와 포커스 이동만 봤다)
- [x] 5단계 계획의 묶음 6 줄과 실행 기록을 고친다.

## 실행 기록

2026-12-08 — 작업 1(서버, Orca 작업자 S)

- 끝남. 관련 시험 91개, 전체 Vitest 551 통과 / 13 건너뜀, typecheck · lint 통과(작업자가 돌린 결과).
- 계획과 달라진 것 · 더한 것:
  - `lib/houses/house-save.ts`(server-only)를 새로 만들어 `saveHouse`와 `restoreVersion`이 함께 쓰는 조각을 옮겼다(`'use server'` 파일은 async 함수만 내보낼 수 있어서). 동작은 같다.
  - 만든 사람·시각은 기존 `app_auth.stamp_row()`를 넣을 때만 붙였다(이 표에 없는 칸은 그 함수가 무시한다). 저장한 사람의 이메일은 `house_notes`와 같은 함수를 쓴다.
  - 색인 하나를 더했다(`restored_from`의 부분 색인). 목록과 30개 정리의 순서는 시각이 같을 때를 대비해 `created_at desc, id desc`다.
  - 기록 유무를 읽지 못하면(표가 없는 경우 포함) "처음 상태"도 "저장"도 넣지 않고 `historySaved: false`를 준다. "처음 상태" 넣기가 실패해도 "저장"을 넣지 않는다.
  - 되돌릴 때 집에 확인할 항목이 없으면 확인 표시는 건드리지 않는다(`saveHouse`와 같은 방식).
- 조정자: 마이그레이션 SQL을 읽고 사용자 승인("적용해도 돼") 뒤 실제 DB에 적용했다. 보안 점검은 전과 같은 3건(새 경고 없음). `npm run test:rls` 13 통과 / 1 건너뜀(새 `house_versions` 경우 포함). 시험 뒤 DB에 남은 시험 자료는 없다.

2026-12-08 — 작업 2(화면, Orca 작업자 U)

- 끝남. 관련 시험 16개, 전체 Vitest 567 통과 / 13 건너뜀, typecheck · lint 통과(작업자가 돌린 결과). 화면은 작업자가 보지 않았다(조정자가 확인한다).
- 계획과 달라진 것 · 더한 것:
  - 되돌린 뒤에는 서버에서 집을 다시 읽어(`getHouse`) 편집 상태를 통째로 바꾸는 `replaceHouse`를 컨텍스트에 두었다. 편집 패널만 다시 올리고 뷰어는 보기 상태를 이어 간다. 집 화면 전체를 다시 올리는 방식은 저장할 때마다 뷰어까지 다시 올라가 쓰지 않았다.
  - 컨텍스트에 `saving`도 더했다(저장 중에는 되돌리기 버튼을 잠근다).
  - 삭제 확인 창의 목록은 문구 파일에서 오므로 `components/delete-button.tsx`는 고치지 않고 문구만 더했다.
  - 되돌렸는데 집을 다시 읽지 못하면 "저장하기 전에 화면을 새로 고쳐 주세요"를 알리고 편집 상태는 그대로 둔다.
- 작업자가 적은 한계: 기록을 남기지 못한 저장이 있었으면 목록 맨 위 줄이 실제 지금 상태가 아닌데도 "지금"으로 보인다(검토에서 판단한다).

2026-12-08 — 전체 시험, 코드 검토, 화면 확인(1차)

- `npm run verify` 통과(조정자): Vitest 567 통과 / 13 건너뜀, 파이썬 135 통과, 빌드 성공.
- 로컬 화면(관리자, 같은 DB, 시험용 집 한 채를 등록해 씀)에서 본 것: 기록이 없을 때의 빈 상태, 범위를 바꿔 저장 두 번 → 목록 3줄(저장 7개 항목 "지금" · 저장 6개 항목 · 처음 상태), "처음 상태"로 되돌리기 → 범위가 예전 5개로 돌아오고 저장 버튼이 꺼지며 "되돌림" 줄이 맨 위에 생김(4줄), 결과 알림, 포커스가 패널 제목으로 감. 저장하지 않은 변경이 있을 때 확인 창에 "사라집니다" 경고, Esc로 닫으면 누른 버튼으로 포커스 복귀, 변경은 그대로. 390px · 영어에서 가로 넘침 없음, 버튼 높이 44px 이상. 콘솔 오류 없음.
- 화면에서 본 문제: 시각이 분까지만 보여 같은 분의 줄이 구분되지 않는다. "처음 상태" 줄에 첫 저장을 누른 사람이 저장한 사람으로 보인다. 확인 창에 종류가 없다. 영어의 종류 이름 "Restore"가 버튼과 헷갈린다.
- 코드 검토(검토 작업자 R): 높음 0, 중간 1, 낮음 4.
  - 중간: 기록에 없는 "지금 상태"(기록을 남기지 못한 저장 뒤 등)를 되돌리기가 덮어쓰고, 목록 맨 위 줄이 지금 상태가 아닌데 "지금"으로 보인다 → 고치는 중(S: 되돌리기 전에 지금 상태를 먼저 기록, 실패하면 되돌리지 않음. U: "지금" 표시를 집의 마지막 저장 시각과 비교).
  - 낮음: 다시 계산 중에 되돌리면 늦게 온 결과가 덮어씀, 통신이 끊겼을 때 "집은 바뀌지 않았습니다"라고 단정함, 되돌리는 중 Esc를 거듭 누르면 저장과 겹칠 수 있음 → U가 고친다.
  - 낮음(고치지 않기로 함): 기록이 없는 집을 두 사람이 거의 동시에 처음 저장하면 "처음 상태"가 두 줄 생길 수 있다. 막으려면 DB에 제약을 더해야 하는데(새 마이그레이션), 드문 경우이고 잃는 것이 없어 그대로 둔다.
- 시험용 집 "ZZ Versions Test House"가 DB에 남아 있다(마지막 화면 확인 뒤 지운다).

2026-12-08 — 검토 결함 수정(서버, S 후속)

- 끝남. 관련 시험 103개, 전체 Vitest 579 통과 / 13 건너뜀, typecheck · lint 통과(작업자가 돌린 결과). 새 마이그레이션은 없다.
- 되돌리기는 집을 고치기 전에 지금 상태가 기록에 있는지 본다(가장 새 저장본의 시각 ≥ 집의 마지막 저장 시각. 마이크로초까지 비교). 없으면 지금 상태를 "저장" 한 줄로 먼저 넣고, 그 넣기나 읽기에 실패하면 되돌리지 않는다("지금 상태를 기록에 남기지 못해 되돌리지 않았습니다").
- 생성기가 저장본을 거절하면 아무것도 넣지 않는다(지금 상태 기록은 생성기 확인 뒤, 집을 고치기 바로 전에 한다).
- `listVersions`가 집의 마지막 저장 시각(`houseUpdatedAt`)을 함께 준다. 화면의 "지금" 표시는 U가 맞추는 중이다.

2026-12-08 — 검토 결함 수정(화면, U 후속)과 마지막 확인

- U 후속 끝남. 관련 시험 26개, 전체 Vitest 589 통과 / 13 건너뜀(작업자가 돌린 결과).
  - "지금" 표시는 맨 위 저장본이 집의 마지막 저장보다 새롭거나 같을 때만 붙인다. 아니면 안내("마지막 저장은 기록에 남지 않았습니다. 되돌리면 지금 상태를 먼저 기록에 남깁니다.")를 보이고 맨 위 줄도 되돌릴 수 있다.
  - 시각을 초까지 보인다. "처음 상태" 줄에는 사람을 보이지 않는다. 확인 창에 종류와 범위 항목 수를 보인다. "되돌림" 줄에 원래 저장본의 시각을 보인다. 영어 종류 이름 "Restored".
  - 되돌리기 전에 시작한 "다시 계산" 결과는 버린다(세대 번호). 통신이 끊겨 결과를 모를 때는 "결과를 확인하지 못했습니다. 화면을 새로 고쳐 확인해 주세요"로 알린다. 되돌리는 동안 저장 · 상태 바꾸기 버튼을 잠근다.
- 조정자: `npm run verify` 통과(Vitest 589 통과 / 13 건너뜀, 파이썬 135 통과, 빌드 성공).
- 조정자, 로컬 화면에서 다시 봄(같은 DB):
  - 시각이 초까지 보이고, "처음 상태" 줄에 사람이 없고, "되돌림" 줄에 "○ 저장본으로"가 보인다.
  - 기록에 남지 않은 변경을 일부러 만들었다(`register-house --replace`). 안내가 뜨고 "지금" 표시가 없으며 모든 줄을 되돌릴 수 있었다. 되돌리자 지금 상태가 "저장" 한 줄로 먼저 남고 "되돌림" 줄이 맨 위에 생겼다(4줄 → 6줄). 범위와 저장 버튼 상태가 저장본대로 바뀌었다.
  - 390px에서 가로 넘침이 없고 확인 창이 화면 안에 들어오며 버튼 높이는 44px이다.
  - 집 삭제 창의 목록에 "저장 기록"이 보인다. 시험용 집을 지운 뒤 DB의 저장 기록은 0줄이다(함께 지워짐).
- 조정자가 직접 고친 것 하나: 확인 창의 한국어 문구를 "지금 상태는 기록에 남아 있어…"에서 "지금 상태는 기록에 남으므로 다시 돌아올 수 있습니다."로 바꿨다(기록에 없던 지금 상태도 되돌리기 전에 남기므로). 타입 검사와 관련 시험 26개 통과.
- 못 본 것: 직원 계정, 화면 읽기 프로그램, 실제 휴대폰, 30개를 넘겨 오래된 저장본이 지워지는 것을 화면에서(RLS 시험으로는 확인), 생성기가 저장본을 거절하는 경우를 화면에서(단위 시험으로만).
- 남은 것(이때 기준): 커밋과 push(사용자가 말할 때). DB 표는 이미 적용돼 있어 배포 순서 문제는 없다.

2026-12-08 — 커밋과 배포

- 사용자 요청으로 커밋(`b1294ab`, 19개 파일)하고 `main`에 push했다(`6469782..b1294ab`). Vercel 운영 배포 `dpl_GcuE29w1c2CznHNRMgusvycgnomV`가 Ready다.
- 실제 주소에서 로그인 없이 본 것: `/`·`/houses`·`/settings`·`/analyses/new`는 로그인 화면으로 넘어가고, 생성기는 비밀값 없는 요청을 401로 거절한다. Bellara 공유 화면은 합계가 그대로이고(1,140.3 m²) 저장 기록 패널은 공유 화면에 보이지 않는다. 가로 넘침과 콘솔 오류가 없다.
- 로그인 뒤 화면(저장 기록 패널)은 실제 주소에서 보지 않았다(로컬에서 같은 DB로 확인).
