# 도장 범위 선택 Implementation Plan (5단계 묶음 5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans(이 세션에서 순서대로) 또는 superpowers:subagent-driven-development. 단계는 체크박스(`- [ ]`)로 따라간다. 시험을 먼저 쓰고 실패를 본 뒤 구현한다.

**Goal:** 도면을 올릴 때 칠할 곳(도장 범위)을 고르면, 분석 결과의 3D 모델과 물량표가 고른 항목만 도장 면으로 보여 준다. 범위는 분석 뒤에도 집 화면에서 바꿀 수 있다.

**Architecture:** 생성기는 범위와 상관없이 **모든 분류의 수량을 언제나 만든다**. 범위는 "어느 분류를 칠하는가"의 목록으로 집마다 저장하고(`houses.estimate.scope`), 뷰어와 합계가 그 목록으로 **걸러서** 보여 준다. 업로드 때 고른 범위는 분석 행(`analyses.paint_scope`)에 적어 두었다가 AI에게 알려 주고, 집이 만들어질 때 집으로 옮긴다.

**Tech Stack:** 파이썬 생성기 `fpgen`(표준 라이브러리), Next.js 16 Server Actions + Zod 4, 뷰어(`viewer/`, three.js·esbuild), Supabase(마이그레이션 1개), Claude Managed Agent 키트(`agent-kit/`).

**Spec:** 따로 없다. 이 문서의 "설계"가 기준이다. 바탕 문서는 `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md`, `docs/superpowers/plans/2026-12-02-stage5-scope-and-polish.md`(묶음 5), `docs/reconciliation.md`.

## 사용자가 요청한 것 (2026-12-04)

도면을 올리고 AI에 칠할 곳의 범위를 고르면, 그 부분을 골라 도장 면으로 보여 준다.

- **Interior**: ceiling, wall, timber(front door, doors, window, architraves)
- **Exterior**: exterior wall(cladding board, render, brick), eaves, fascia, gutter, down pipes, exterior timber(front door, doors, window, architraves)
- 같은 날 추가: **걸레받이(skirting)**도 넣는다(실내 목부).

## 지금 상태와 요청의 차이

지금 생성기가 재는 분류는 5개(실내 벽 `walls`, 천장 `ceil`, 실내 문짝 `doors`, 외부 클래딩 `clad`, 이브스 `eaves`)이고, 욕실 타일 벽 `tile`과 렌더 `render`는 "칠하지 않음"으로 따로 적는다. 요청한 18개 항목과 맞춰 보면 다음과 같다.

| 묶음 | 항목 | 분류 이름 | 단위 | 지금 | 이 계획에서 |
|---|---|---|---|---|---|
| 실내 | 천장 | `ceil` | m² | 잰다 | 그대로 |
| 실내 | 벽 | `walls` | m² | 잰다(욕실 타일 벽은 제외) | 그대로 |
| 실내 목부 | 현관문(실내 면) | `entry` | m² | 그리기만 하고 재지 않는다 | 폭 × 높이 한 면 |
| 실내 목부 | 문 | `doors` | m² | 양면으로 잰다 | 실내 문은 양면 그대로, 외벽에 달린 문은 실내 면 한 면 |
| 실내 목부 | 창(실내 면) | `win` | m² | 재지 않는다 | 폭 × 높이 한 면, 개수 |
| 실내 목부 | 아키트레이브(실내) | `arch` | m | 재지 않는다 | 문 2h + w, 창 2(w + h) |
| 실내 목부 | 걸레받이 | `skirt` | m | 벽 아래 선으로 그리기만 한다 | 실내 벽 아래 길이. 바닥까지 내려오는 문·창의 폭은 빼고, 욕실 타일 벽은 넣지 않는다 |
| 외벽 | 클래딩 보드 | `clad` | m² | 잰다(단 "칠하는 외벽"이라는 뜻으로 씀) | 재료가 클래딩인 외벽 |
| 외벽 | 렌더 | `render` | m² | 재지만 합계에서 뺀다 | 재료가 렌더인 외벽, 고르면 합계에 넣는다 |
| 외벽 | 벽돌 | `brick` | m² | 값이 없다 | 재료가 벽돌인 외벽(새 값) |
| 외부 | 이브스 | `eaves` | m² | 잰다(발코니 처마 하부 포함) | 그대로 |
| 외부 | 페이샤 | `fascia` | m | 그리기만 한다 | 지붕 가장자리 길이 |
| 외부 | 거터 | `gutter` | m | 그리기만 한다 | 낮은 쪽 가장자리 길이 |
| 외부 | 다운파이프 | `downpipe` | m | 그리기만 한다 | 개마다 길이(지붕면 − 하단), 개수 |
| 외부 목부 | 현관문(외부 면) | `entryExt` | m² | 재지 않는다 | 폭 × 높이 한 면 |
| 외부 목부 | 문(외부 면) | `doorsExt` | m² | 실내 문짝에 양면으로 섞여 있다 | 외벽에 달린 문의 바깥 면 |
| 외부 목부 | 창(외부 면) | `winExt` | m² | 재지 않는다 | 폭 × 높이 한 면, 개수 |
| 외부 목부 | 아키트레이브(외부) | `archExt` | m | 재지 않는다 | 외벽 개구부 바깥 둘레 |

- 외벽 재료: 지금 집 원본의 `extFinish`는 재료가 아니라 "칠하는가"를 적는다(`clad` = 칠함, `render` = 안 칠함. 분석 안내서 `agent-kit/GUIDE.md` 220행). 재료별로 고르려면 **재료를 적도록** 바꿔야 한다.
- `docs/reconciliation.md`의 결정 2(현관문)·6(다운파이프)은 이 범위 선택으로 풀린다. 3~5(발코니 날개벽, 발코니 바닥 하부, 2층 돌출부 바닥 하부)는 생성기가 아직 그 면을 만들지 못하므로 지금처럼 물량표의 "옵션 항목(수동 입력)"으로 적는다. 이 계획에 넣지 않는다.

## 설계

### 접근 방식 (셋 가운데 1번)

1. **범위는 거르는 값, 생성기는 전부 잰다(채택).** 분석 뒤에 범위를 바꿔도 다시 분석하지 않는다(돈이 들지 않는다). 생성기 결과가 범위에 따라 달라지지 않아 Bellara 기준 비교가 그대로 선다.
2. AI가 고른 부분만 모델로 만든다. 범위를 바꿀 때마다 유료 재분석이 필요하고, 3D 모델이 집마다 다르게 비어 보인다.
3. 범위를 집 원본(`rules`)에 넣고 생성기가 고른 분류만 낸다. 범위를 바꿀 때마다 모델을 다시 만들어야 하고, 고르지 않은 면을 3D에서 구분해 보여 줄 수 없다.

### 정한 것 (제 판단. 다르면 알려 주세요)

- **범위 = 칠하는 분류 목록.** 위 표의 분류 이름 18개 가운데 고른 것의 배열이다. 예: `["ceil","walls","doors","arch","skirt"]`.
- **범위가 없는 예전 집**(Bellara 원본, "102")은 지금과 같은 5개(`walls, ceil, doors, clad, eaves`)로 읽는다. 그래서 두 집의 합계는 바뀌지 않는다.
- **업로드 화면의 기본값은 전부 켬**이고 하나 이상 골라야 시작된다. "실내", "외부", "실내 목부" 같은 묶음 체크박스로 한 번에 켜고 끈다.
- **단위**: 면은 m², 아키트레이브·걸레받이·페이샤·거터·다운파이프는 길이(m), 문·창·다운파이프는 개수도 함께 보인다. 총합은 m²끼리, m끼리 따로 보인다(섞어 더하지 않는다).
- **걸레받이**: 생성기가 이미 벽 아래에 그리는 선(바닥에서 85 mm, 재질 `joint`)이 놓이는 구간의 길이를 잰다. 그래서 그림과 수량이 같은 규칙이다. Bellara는 174.11 m다(층별 29.14 / 76.74 / 68.23). 처음 적었던 220.99 m는 계단 디딤판 줄눈까지 더한 값이라 틀렸다. 3D 표시용 띠 면(재질 `skirt`)도 생성기가 낸다. 가라지처럼 걸레받이가 없는 방은 물량표에서 그 방만 뺀다.
- **창은 재료를 구분하지 않는다.** "창"을 고르면 그 집의 모든 창을 센다. 알루미늄 창처럼 칠하지 않는 창이 있으면 범위에서 창을 끄거나 물량표에서 그 창만 뺀다.
- **AI는 범위와 상관없이 도면에 있는 것을 모두 모델로 만든다.** 범위는 AI에게 "이 항목에 필요한 자료(외벽 재료, 다운파이프 위치, 현관문, 외벽 문)를 꼭 찾고, 못 찾으면 확인할 항목에 적으라"는 지시로 쓴다. 분석 비용은 범위에 따라 달라지지 않는다.
- **외벽 재료**: `extFinish` 값을 재료로 바꾼다 — `clad`(클래딩 보드), `render`, `brick`, `other`(석재처럼 칠하지 않는 마감). 한 층에서 면마다 다르면 `extFinishBy: {"N":"brick"}`처럼 방위별로 덮어쓴다. 예전 값 `clad`·`render`는 그대로 읽힌다.
- **가라지 문, 난간·스크린 각재**는 요청 목록에 없어 넣지 않는다.

### 저장 위치

| 값 | 위치 | 마이그레이션 |
|---|---|---|
| 집의 범위 | `houses.estimate.scope`(jsonb 안의 배열. 없으면 예전 5개) | 없음 |
| 업로드 때 고른 범위 | `analyses.paint_scope`(jsonb 배열, null 허용) | **있음. 사용자 승인 뒤 적용** |

공유 화면은 `get_shared_house`가 `estimate`를 그대로 주므로(`rates`만 뺀다) 범위가 함께 간다. RPC는 고치지 않는다.

## Global Constraints

- 수량 계산은 생성기(`generator/fpgen`) 한 곳에서만 한다. 앱과 뷰어는 장부 줄을 더하기만 한다.
- `houses/bellara/house.json`, `houses/bellara/baseline-model.json`, `generator/legacy/`, `eval/reference/`, `reference/`는 고치지 않는다.
- Bellara의 기존 분류(`walls, tile, ceil, doors, clad, render, eaves`) 장부 줄과 모든 면·선은 기준 모델과 같아야 한다. 새 분류 줄은 더해지기만 한다.
- `any` 금지, Server Action은 `requireUser()` → Zod → `{ok:true,data} | {ok:false,error}`. 파일 이름 kebab-case. 문서·주석은 한국어.
- 새 화면은 한국어/English, WCAG 2.2 AA(색만으로 전하지 않는다, 키보드, 보이는 포커스, 44px 터치 영역).
- 새 의존성 없음. `main`에 견적·단가·금액을 다시 넣지 않는다.
- 마이그레이션 적용, 유료 분석 실행, 커밋·push는 사용자 승인 뒤. Supabase는 `yacuptcsmbkwaintubyo`만.
- 저장소 파일에 고객 이름·주소를 쓰지 않는다(남겨 둔 집은 "102").
- Next 16 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 문서를 읽는다.

## Review Focus

1. **범위가 없는 예전 집**: Bellara 합계가 지금과 같다 — 실내 벽 541.7, 천장 225.6, 문짝 37.46, 클래딩 138.64, 이브스 69.87 m²(`tests/ledger.test.ts`, 작업 1).
2. **고른 항목인데 도면에 자료가 없을 때**(다운파이프 미표기, 외부 도면 없음): 요약과 물량표에 "0 · 도면에서 찾지 못함"으로 보이고 조용히 빠지지 않는다(작업 3).
3. **단위가 섞이는 합계**: m와 m²를 더하지 않는다. 총합은 m²만, 길이는 따로(`tests/ledger.test.ts`, 작업 1·3).
4. **외벽에 달린 문**: 실내 면 한 면(`doors`)과 외부 면 한 면(`doorsExt`)으로 나뉘고, 실내 문은 양면 그대로다. 외부 목부를 끄면 실내 면만 남는다(`generator/tests/test_scope_rows.py`, 작업 2).
5. **새 분류 줄이 없는 예전 저장 모델**에서 새 항목을 켰을 때: 0으로 보이지 않게 집 화면이 모델을 다시 만든다(`meta.gen`, 작업 4).

## File Structure

| 파일 | 맡는 일 |
|---|---|
| `lib/houses/paint-scope.ts` (새로) | 분류 18개, 묶음, 단위, 예전 기본 범위, Zod 스키마 |
| `lib/houses/estimate.ts` | `scope` 칸, 제외 키·옵션 항목의 분류를 18개로 |
| `lib/houses/ledger.ts` | 범위로 거르기, 단위별 합계, 개수 |
| `generator/fpgen/walls.py`·`roofs.py`·`extras.py`·`source.py`·`__init__.py` | 새 분류 줄, 외벽 재료, `meta.gen` |
| `generator/tests/compare.py`, `generator/tests/test_scope_rows.py`(새로) | 기존 분류만 기준과 비교, 새 분류 시험 |
| `docs/house-format.md`, `agent-kit/GUIDE.md`·`RUBRIC.md`, `agent-kit/tools/fp_validate.py` | 형식 문서, 분석 안내서·채점 기준, 검사 도구 |
| `eval/compare_house.py` | 외벽 합계를 재료를 합쳐 비교 |
| `viewer/scope.js`(새로), `viewer/app.js`, `viewer/quote.js`, `viewer/style.css`, `viewer/check-build.cjs` | 범위 적용, 새 분류의 요약·물량표·CSV·3D 색 |
| `components/paint-scope-fields.tsx`(새로) | 범위 체크박스 묶음(업로드와 집 화면이 함께 쓴다) |
| `components/paint-scope-panel.tsx`(새로), `components/house-editor.tsx`, `app/(app)/houses/[id]/page.tsx` | 집 화면의 "도장 범위" 패널 |
| `components/upload-form.tsx`, `lib/actions/analyses.ts`, `lib/analysis/service.ts`, `lib/analysis/scope-brief.ts`(새로) | 업로드에서 고르기, 저장, AI에 알리기, 집으로 옮기기 |
| `supabase/migrations/20261204000000_analysis_paint_scope.sql`(새로), `lib/supabase/database.types.ts` | `analyses.paint_scope` |
| `lib/i18n.ts` | 문구(ko/en) |

## 작업 사이의 약속 (인터페이스)

```ts
// lib/houses/paint-scope.ts
export const PAINT_CATS = ['ceil','walls','entry','doors','win','arch','skirt',
  'clad','render','brick','eaves','fascia','gutter','downpipe',
  'entryExt','doorsExt','winExt','archExt'] as const
export type PaintCat = (typeof PAINT_CATS)[number]
export const LEGACY_SCOPE: readonly PaintCat[] = ['walls','ceil','doors','clad','eaves']
export const CAT_UNIT: Record<PaintCat, 'm2' | 'm'>   // arch·archExt·skirt·fascia·gutter·downpipe만 'm'
export type ScopeGroup = { id: 'interior' | 'intTimber' | 'exterior' | 'extWall' | 'extTimber'; cats: readonly PaintCat[]; groups?: readonly ScopeGroup[] }
export const SCOPE_TREE: readonly ScopeGroup[]         // interior{ceil,walls,[intTimber]}, exterior{[extWall],eaves,fascia,gutter,downpipe,[extTimber]}
export const scopeSchema: z.ZodType<PaintCat[]>        // 모르는 값 거절, 중복 제거, PAINT_CATS 순서로 정리
export function scopeOf(estimate: { scope?: PaintCat[] }): readonly PaintCat[]  // 없으면 LEGACY_SCOPE

// lib/houses/estimate.ts — CATS는 PAINT_CATS와 같다. estimateSchema에 scope: scopeSchema.optional()
// lib/houses/ledger.ts
export type LedgerRow = { l: number; c: string; o: string; n: number; u?: 'm' }
export type LedgerTotals = { areas: Record<PaintCat, number>; areaM2: number; lengthM: number;
  counts: { doors: number; windows: number; downpipes: number } }   // doorCount는 counts.doors로 옮긴다
// 개수: doors = 분류 doors·doorsExt 줄의 서로 다른 "층|대상" 수, windows = win·winExt의 서로 다른 "층|대상" 수,
// downpipes = 남은 downpipe 줄 수(Bellara의 다운파이프는 대상이 모두 drain이라 대상으로 세면 틀린다). 뷰어도 같은 규칙.

// lib/actions/analyses.ts
createAnalysis(input: { name: string; size: number; budgetUsd: number; scope: PaintCat[] })  // scope는 1개 이상
type AnalysisView = { …; scope: PaintCat[] | null }

// lib/analysis/scope-brief.ts
export function scopeBrief(scope: readonly PaintCat[]): string  // AI에게 줄 글(고른 것, 고르지 않은 것, 항목별로 찾아야 할 자료)
```

생성기 장부 줄(파이썬, `b.record`): 기존 칸 `l, c, o, n, g, d, a, ref, dim`에 길이 분류만 `u: 'm'`을 더한다. 표시 모델 `meta.gen = 2`(새 분류 줄이 들어 있다는 표시). 뷰어는 면 묶음 키 `층|묶음|재질|대상`과 장부 줄 `(c, o)`로 면의 분류를 찾는다(다운파이프는 재질이 `frame`이라 대상 ID로 가린다).

---

## 작업 1 — 범위 정의, 저장 형식, 합계

**Files:** Create `lib/houses/paint-scope.ts`, `tests/paint-scope.test.ts` · Modify `lib/houses/estimate.ts`, `lib/houses/ledger.ts`, `tests/estimate.test.ts`, `tests/ledger.test.ts`, `ledgerTotals`를 쓰는 곳(`doorCount` → `counts.doors`)

- [x] 시험 먼저 `tests/paint-scope.test.ts`: `PAINT_CATS` 18개가 `SCOPE_TREE`에 꼭 한 번씩 나온다(`skirt`는 `intTimber`). `scopeOf({})`는 `LEGACY_SCOPE`. `scopeSchema.parse(['eaves','walls','walls'])`는 `['walls','eaves']`. `['paint']`는 실패. `CAT_UNIT`에서 `'m'`인 것은 `arch, archExt, skirt, fascia, gutter, downpipe`뿐.
- [x] `tests/estimate.test.ts`에 더한다: `scope`가 없는 저장값은 `scope` 없이 읽힌다. `scope: []`는 허용. 제외 키 `0|fascia|gutter`, 옵션 항목 분류 `fascia`가 통과한다.
- [x] `tests/ledger.test.ts`에 더한다(Bellara 기준 모델): 범위 없음 → Review Focus 1의 다섯 값과 `areaM2` = 그 합. 범위에 `render`를 더하면 `areas.render` 186.29. 범위에서 `walls`를 빼면 0. `*|*|clad` 제외와 범위가 함께 걸려도 0. `u:'m'` 줄 `{l:2,c:'gutter',o:'fascia',n:12.5,u:'m'}`은 `lengthM`에만 더해진다(Review Focus 3).
- [x] `npx vitest run tests/paint-scope.test.ts tests/estimate.test.ts tests/ledger.test.ts` → 실패 확인.
- [x] 구현: `paint-scope.ts`, `estimate.ts`(`CATS = PAINT_CATS`, `scope`), `ledger.ts`(`includedRows`에 `scopeOf(estimate)` 조건, 단위별 합, 개수 = 남은 줄의 서로 다른 `층|대상` 수).
- [x] 같은 명령 → 통과. `npm run typecheck`.

끝: 범위를 주면 합계가 바뀌고, 범위가 없으면 지금과 같다.

## 작업 2 — 생성기: 새 분류 줄과 외벽 재료

**Files:** Modify `generator/fpgen/walls.py`, `roofs.py`, `extras.py`, `source.py`, `__init__.py`, `generator/tests/compare.py`, `api/tests/test_generate.py`, `docs/house-format.md`, `agent-kit/tools/fp_validate.py`, `agent-kit/tests/test_validate.py`, `eval/compare_house.py`, `eval/tests/test_compare.py` · Create `generator/tests/test_scope_rows.py`

**Interfaces — Produces:** 장부 분류 `entry, entryExt, doorsExt, win, winExt, arch, archExt, skirt, brick, other, fascia, gutter, downpipe`, 줄 칸 `u`, `meta.gen = 2`, `levels[].extFinish` 값 `clad|render|brick|other`, `levels[].extFinishBy`.

- [x] `generator/tests/compare.py`: `LEGACY_CATS = ('walls','tile','ceil','doors','clad','render','eaves')`를 두고 `diff_models`가 두 모델의 줄을 이 분류로 거른 뒤 비교하게 한다(이유를 주석으로: 기준 모델에는 새 분류가 없다). 면·선·이름 비교는 그대로.
- [x] 시험 먼저 `generator/tests/test_scope_rows.py`(Bellara 집 원본): `entry`·`entryExt`가 D4로 각 3.267 m²(1.21 × 2.70). `win`·`winExt`가 각 26줄. `doorsExt`는 없다(외벽에 `door`가 없다). `arch`는 개구부마다 한 줄로 37줄(실내 문 10개는 양쪽을 합쳐 `(2h + w) × 2`, 창 26개와 현관문 1개는 실내 쪽 한 번), `archExt`는 27줄(창 26, 현관문 1)이고 모두 `u == 'm'`. `downpipe` 4줄, `u == 'm'`, `n > 0`. `fascia`·`gutter` 줄이 지붕마다 있고 `u == 'm'`. `skirt` 줄의 합이 174.11 m(±0.01)이고, 벽 아래에 그린 `joint` 선의 벽 방향 길이 합과 같다(계단 디딤판 줄눈은 뺀다). 욕실 `bath1`·`bath2`·`ens`에는 `skirt` 줄이 없다. `meta['gen'] == 2`.
- [x] 같은 파일, 시험 안에 적는 작은 집(방 하나 4 × 3 m, 천장 2.4 m): 외벽에 `kind: door` 0.82 × 2.04 → `doors` 1.6728(dim `0.82 × 2.04 × 1`)과 `doorsExt` 1.6728(Review Focus 4). `extFinish: 'brick'` → 외벽 줄이 모두 `brick`. `extFinishBy: {'N': 'render'}` → 북쪽 면만 `render`. `extFinish: 'other'` → `other`. 모르는 값이면 `HouseError`.
- [x] `PYTHONIOENCODING=utf-8 python -m unittest discover -s generator/tests -p "test_scope_rows.py"`(저장소의 기존 실행 방식에 맞춘다) → 실패 확인.
- [x] `walls.py`: 개구부마다 위 줄을 적는다(외벽인지는 `'' in ids`). 실내 벽의 창은 `win` 두 면. 가라지 문은 적지 않는다. 벽면 분류는 `lv.get('extFinishBy', {}).get(di) or lv['extFinish']`. `brick`·`other`는 재질 이름도 같게 쓴다.
- [x] `walls.py` 걸레받이: 벽면마다 `joint` 선을 긋는 그 조건(`cat == 'walls' and bot == low and up > bot + .11`)에서 구간 길이 `(e − s) / S`를 모아, 0보다 크면 그 방으로 `skirt` 한 줄(`u='m'`, dim에 벽 길이와 뺀 폭). 선을 긋는 코드와 길이를 모으는 코드가 같은 조건문 안에 있어야 한다.
- [x] `roofs.py`: 페이샤를 그리는 반복에서 가장자리 길이를 모아 지붕마다 `fascia` 한 줄(dim에 깊이), 거터를 그릴 때 `gutter` 한 줄. 대상은 지금 면과 같은 `fascia`. 경사 방향 가장자리는 경사 길이로.
- [x] `extras.py`: `downpipe`마다 `b.record(l, 'downpipe', e['obj'], 지붕면 RL − e['rl'], …)`에 `u='m'`.
- [x] `core.py`의 `record`에 선택 인자 `unit=''`(있을 때만 줄에 `u`). `__init__.py`의 `_meta`에 `'gen': 2`. `source.py`의 `validate`가 `extFinish`·`extFinishBy` 값을 본다.
- [x] `docs/house-format.md`: `extFinish`를 "외벽 재료"로 고치고 `extFinishBy`, 새 분류와 단위, `kind`별 산정(현관문 한 면씩, 외벽 문)을 적는다. `rules` 설명은 "쓰지 않는다. 범위는 앱이 저장한다"로.
- [x] `agent-kit/tools/fp_validate.py`와 시험: 새 `extFinish` 값 허용, 모르는 값 경고.
- [x] `eval/compare_house.py`: 외벽 합계 기준을 `clad` 하나에서 `clad + render + brick` 합으로 바꾼다(재료는 정답 파일에 없으므로 채점하지 않는다). 시험을 맞춘다.
- [x] `npm run test:py` → 전부 통과(기준 비교 포함).

끝: 생성기가 18개 분류를 모두 내고, Bellara의 기존 분류와 면은 기준과 같다.

## 작업 3 — 뷰어: 범위 적용과 새 분류 표시

**Files:** Create `viewer/scope.js` · Modify `viewer/app.js`, `viewer/quote.js`, `viewer/style.css`, `viewer/check-build.cjs`, `tests/paint-scope.test.ts`

**Interfaces — Consumes:** 작업 1의 분류·묶음·단위, 작업 2의 장부 줄. **Produces:** `mount` 옵션의 `estimate.scope`를 읽고, `setEstimate`로 바뀌면 다시 그린다.

- [x] 시험 먼저: `tests/paint-scope.test.ts`에 `viewer/scope.js`를 글자로 읽어 분류 18개와 예전 기본 범위가 `PAINT_CATS`·`LEGACY_SCOPE`와 같은지 본다. `viewer/check-build.cjs`에 묶음 결과에 새 분류 이름표(예: "페이샤", "Fascia")가 있는지 본다.
- [x] `viewer/scope.js`: 분류 순서, 묶음, 단위, 이름(ko/en), 색, 면 재질 대응(`entry·entryExt → entryDoor`, `doors·doorsExt → door`, `win·winExt → frame`, `arch·archExt → reveal·frame`, `skirt → 재질 skirt 면(생성기가 내는 띠)`, `render`, `brick`, `clad`, `eaves → soffit`, `fascia`, `gutter`, `downpipe → roof 묶음의 frame + 다운파이프 줄의 대상`).
- [x] `viewer/app.js`: 범위 = `estimate.scope` 또는 예전 5개. `rows()`에 범위 조건. 요약은 범위에 든 분류를 묶음 순서로, 단위와 개수를 붙여 보인다. 총합은 m² 한 줄과 길이 m 한 줄. 고른 분류에 줄이 없으면 "0 · 도면에서 찾지 못함"(Review Focus 2). "도장면"을 켜면 범위에 든 분류의 면만 색을 입힌다. 면을 누르면 나오는 설명에 새 분류 이름. `catNames`의 렌더는 "외벽 렌더 / Render".
- [x] 걸레받이의 3D 표시: 생성기가 내는 띠 면(`층|body|skirt|방ID`, 높이 85 mm)을 "도장면"이 켜져 있고 범위에 `skirt`가 있을 때만 그려 색을 입힌다. (처음 계획은 뷰어가 `joint` 선 아래에 띠를 그리는 것이었는데, 그 선에 계단 디딤판 줄눈이 같은 키로 섞여 있어 생성기가 내도록 바꿨다.)
- [x] `viewer/quote.js`: 물량표에 실내 목부(걸레받이는 방마다 한 줄), 외부 목부, 지붕 둘레(페이샤·거터·다운파이프) 표를 더한다. 줄마다 포함 체크(기존 `exclude` 방식). CSV에 단위 열. 옵션 항목의 분류 선택을 18개로.
- [x] 색은 묶음마다 한 색 계열로 잡고(18색을 따로 쓰지 않는다) 이름·수량을 늘 글자로 함께 보인다.
- [x] `npm run build:viewer` → `node viewer/check-build.cjs` 통과. `viewer/embed-sample.html`에서 범위를 바꿔 가며 요약·물량표·3D 색을 본다.

끝: 범위가 든 도장 설정을 넣으면 3D와 물량표가 그 범위만 보인다. 범위가 없으면 지금 화면과 같다.

## 작업 4 — 집 화면의 "도장 범위" 패널

**Files:** Create `components/paint-scope-fields.tsx`, `components/paint-scope-panel.tsx` · Modify `components/house-editor.tsx`(패널 자리 `scopePanel`, 맨 위), `app/(app)/houses/[id]/page.tsx`, `lib/actions/houses.ts`, `lib/houses/source-edit.ts`, `lib/i18n.ts`, `tests/houses-actions.test.ts`, `tests/source-edit.test.ts`

- [x] 시험 먼저 `tests/houses-actions.test.ts`: `getHouse`가 `model.meta.gen`이 2보다 낮은 집을 읽을 때 생성기로 모델을 다시 만들어 돌려준다(DB에는 쓰지 않는다). 생성기가 실패하면 저장된 모델을 그대로 준다(Review Focus 5). `saveHouse`가 `scope`가 든 도장 설정을 저장하고, 모르는 분류는 거절한다.
- [x] `components/paint-scope-fields.tsx`: `{ value: PaintCat[]; onChange(next): void; text; disabled?; amounts? }`. `fieldset`·`legend`로 실내/외부, 묶음 체크박스는 일부만 켜지면 섞임 상태(`indeterminate` + `aria-checked="mixed"`). 터치 영역 44px.
- [x] `components/paint-scope-panel.tsx`: `useHouseEditor()`의 `estimate`·`updateEstimate`를 쓴다. 바꾸면 `updateEstimate({ ...estimate, scope })`와 `viewer.current?.setView({ paint: true })`(3D에서 바로 보이게). 항목 옆에 지금 수량과 단위. 저장은 기존 "저장" 버튼이 한다.
- [x] 같은 패널에 "층별 외벽 재료"(클래딩·렌더·벽돌·기타) 선택. `lib/houses/source-edit.ts`에 `setExtFinish(source: Json, level: number, finish: 'clad' | 'render' | 'brick' | 'other'): Json`을 더하고(`tests/source-edit.test.ts`: 그 층만 바뀐다, 없는 층·모르는 값은 원본 그대로) 기존 `previewModel` → `updateSource(source, model)` 흐름을 탄다. AI가 재료를 잘못 읽었을 때 다시 분석하지 않고 고치는 길이다.
- [x] `lib/i18n.ts`에 `houses.scope` 문구(ko/en): 제목, 묶음·항목 이름, 단위, "도면에서 찾지 못함", 외벽 재료.
- [x] `npm run typecheck && npm run lint && npx vitest run tests/houses-actions.test.ts`.

끝: 집 화면에서 범위를 바꾸면 3D와 물량표가 따라 바뀌고, 저장하면 공유 화면에도 같은 범위가 보인다.

## 작업 5 — 업로드에서 범위 고르기와 저장

**Files:** Create `supabase/migrations/20261204000000_analysis_paint_scope.sql` · Modify `lib/supabase/database.types.ts`, `lib/actions/analyses.ts`, `components/upload-form.tsx`, `lib/analysis/service.ts`, `components/analysis-progress.tsx`, `lib/i18n.ts`, `tests/analysis-actions.test.ts`, `tests/analysis-service.test.ts`, `tests/upload-form.test.ts`, `tests/rls.integration.test.ts`

- [x] 마이그레이션을 쓴다. **사용자 승인 뒤 조정자가 적용**하고 보안 점검(`get_advisors`)을 본다. (2026-12-04 사용자 승인 뒤 실제 DB에 적용. 보안 경고는 전과 같은 3건. `npm run test:rls` 12 통과 / 1 건너뜀)

```sql
alter table public.analyses
  add column paint_scope jsonb
    check (paint_scope is null or jsonb_typeof(paint_scope) = 'array');
```

- [x] 시험 먼저: `createAnalysis`가 `scope: []`와 모르는 분류를 `validation`(`fields: ['scope']`)으로 거절하고, 정리된 배열을 `paint_scope`에 넣는다. `toView`가 `scope`를 준다(예전 행은 `null`). 서비스의 결과 수령이 만든 집의 `estimate.scope`가 분석의 범위와 같고, `paint_scope`가 `null`이면 `scope` 칸 없이 만든다. RLS 통합 시험에 직원이 `paint_scope`가 든 분석을 만들 수 있다는 것.
- [x] 구현: `createSchema`에 `scope: scopeSchema`와 1개 이상 조건, `service.ts`의 집 만들기에 `estimate: { ...emptyEstimate(), scope }`.
- [x] `components/upload-form.tsx`: 금액 상한 위에 "도장 범위" 묶음(`PaintScopeFields`, 기본 전부 켬). 하나도 없으면 "칠할 곳을 하나 이상 골라 주세요"를 묶음 아래에 보이고 포커스를 첫 체크박스로 옮긴다. `createAnalysis`에 `scope`를 넘긴다.
- [x] `components/analysis-progress.tsx`: 분석 정보에 고른 범위를 글자로 보인다(예전 분석은 줄을 숨긴다).
- [x] `npm run typecheck && npx vitest run tests/analysis-actions.test.ts tests/analysis-service.test.ts tests/upload-form.test.ts`. 마이그레이션 적용 뒤 `npm run test:rls`.

끝: 범위를 골라 올린 분석이 끝나면 그 범위가 집에 들어 있다.

## 작업 6 — AI에 범위 알리기

**Files:** Create `lib/analysis/scope-brief.ts`, `tests/scope-brief.test.ts` · Modify `lib/analysis/service.ts`(`start`), `agent-kit/GUIDE.md`, `agent-kit/RUBRIC.md`, `tests/analysis-service.test.ts`

- [x] 시험 먼저 `tests/scope-brief.test.ts`: `scopeBrief(['walls','downpipe'])`에 고른 항목 두 개의 이름과 "다운파이프: 지붕 평면·입면에서 위치를 찾아 `extras`의 `downpipe`로 적는다"가 들어 있고, 고르지 않은 항목은 "고르지 않음" 아래에 나온다. `tests/analysis-service.test.ts`: `start`가 보내는 `user.define_outcome`의 `description`과 `rubric.content` 끝에 그 글이 붙고, `paint_scope`가 `null`이면 붙지 않는다.
- [x] 구현: `scope-brief.ts`, `service.ts`의 `start`.
- [x] `agent-kit/GUIDE.md`: 외벽 마감 절을 "재료를 적는다(`clad`·`render`·`brick`·`other`), 면마다 다르면 `extFinishBy`"로 고친다. 새 절 "도장 범위": 범위와 상관없이 도면에 있는 것은 모두 모델로 만든다. 고른 항목에 필요한 자료(외벽 재료, 다운파이프, 현관문 `entryDoor`, 외벽의 여닫이문 `door`, 지붕 조각)를 꼭 찾고, 도면에서 정할 수 없으면 `review.json`에 `check`로 적는다.
- [x] `agent-kit/RUBRIC.md`: "고른 범위 항목마다 필요한 자료가 집 원본에 있거나, 없다면 `review.json`에 이유가 있는가"를 더한다.
- [x] `npx vitest run tests/scope-brief.test.ts tests/analysis-service.test.ts` → 통과. `npm run test:py`(키트 시험). 키트 파일이 바뀌면 다음 분석 시작 때 해시가 달라져 자동으로 다시 올라간다(`ensureKitFiles`). `agent-kit/agent.json`의 `uploads`는 바꾸지 않는다.

끝: 범위를 고른 분석에서 AI가 그 항목의 자료를 찾거나 확인할 항목으로 남긴다.

## 작업 7 — 확인과 실제 분석

- [x] `npm run verify`. (2026-12-04, 검토 결함 수정 뒤 다시: Vitest 505 통과 / 12 건너뜀, 파이썬 135 통과, 빌드 성공)
- [x] 로컬(가짜 분석, 관리자): 범위를 골라 올리기 → 초안 집의 범위 → 패널에서 바꾸기 → 저장 → 공유 화면. (관리자로 패널 · 저장 · 공유 · 업로드 화면의 검사까지는 봤다. DB 칸 적용 뒤 범위(실내 전체 + 외벽 렌더 + 페이샤)를 골라 올린 가짜 분석이 끝나 진행 화면에 범위가 보이고, 만들어진 초안 집에 같은 범위(18개 중 9개)가 들어 있는 것까지 봤다. 직원 계정으로는 보지 않았다.) 1280px·390px, 한국어·영어, 키보드만으로 체크박스 묶음 조작, 섞임 상태 읽힘.
- [x] 예전 집: Bellara 원본의 합계가 그대로이고(1,140.3 m²), 새 항목을 켜면 수량이 나온다(페이샤 84.76 m 등, `meta.gen` 다시 만들기). 저장하지 않았다. ("102"는 2026-12-04 아침에 실제 사이트에서 지워져 볼 수 없었다. Bellara 공유 링크는 새 코드가 배포된 뒤에 본다.)
- [ ] **유료, 사용자가 금액 상한을 승인한 뒤**: 범위를 고른 실제 분석 한 건. 외벽 재료, 다운파이프, 확인할 항목이 범위에 맞게 나오는지 본다.
- [x] `docs/superpowers/plans/2026-12-02-stage5-scope-and-polish.md`의 묶음 5 줄과 실행 기록을 고친다.

## 이 계획에서 하지 않는 것

- 발코니 날개벽·바닥 하부, 2층 돌출부 바닥 하부의 자동 산정(옵션 항목으로 적는다).
- 창의 재료(목재·알루미늄) 구분, 가라지 문, 난간·각재.
- 회사 기본 범위(설정 화면). 업로드 화면의 기본값은 전부 켬이다.
- 범위에 따라 분석을 줄여 비용을 낮추는 것. 평면만 있는 도면에 외부 도면을 더하는 흐름은 묶음 4다.
- 한 층의 같은 면에 재료가 둘 이상 섞인 외벽(방위 단위까지만 나눈다).

## 사용자 확인이 필요한 것

1. 단위: 아키트레이브·걸레받이·페이샤·거터·다운파이프는 길이(m), 문·창은 면적(m²)과 개수로 보이는 것이 맞는지.
2. 창: 재료 구분 없이 모든 창을 한 항목으로 세는 것으로 충분한지(알루미늄 창이 섞인 집은 물량표에서 뺀다).
3. 업로드 화면의 기본값: 전부 켬으로 둘지, 자주 쓰는 조합으로 둘지.
4. `analyses.paint_scope` 마이그레이션을 실제 DB에 적용해도 되는지(작업 5에서 다시 묻는다).
5. 작업 7의 유료 분석 한 건과 그 금액 상한.

## 실행 기록

2026-12-04 — Orca 작업자 다섯(A~E)과 검토 작업자 하나(R)로 작업 1~6을 구현하고 조정자가 전체 시험과 로컬 화면 확인을 했다. 계획과 달라진 것, 더한 것, 고친 오류, 검토 결과, 화면에서 본 것과 못 본 것은 `docs/superpowers/plans/2026-12-04-paint-scope-changes.md`에 있다. 남은 것: DB 칸(`analyses.paint_scope`) 적용(사용자 승인 대기), 그 뒤 업로드 → 분석 → 집 흐름과 RLS 시험, 유료 실제 분석 한 건, 커밋과 push(DB 칸을 먼저 적용한다).
