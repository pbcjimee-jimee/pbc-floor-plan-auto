# 4단계: 업로드 → 분석 → 확인·수정 Implementation Plan

**Goal:** 직원이 앱에서 도면 PDF를 올리면 Claude 에이전트가 분석해 집 초안을 만들고, 직원이 확인할 항목을 보며 고쳐서 저장한다.

**Architecture:** 브라우저가 PDF를 Supabase Storage(비공개 버킷)에 직접 올린다. 서버(`lib/analysis`)가 Anthropic Managed Agents 세션을 시작하고(2단계 실행기와 같은 에이전트·키트·루브릭), 화면이 주기적으로 상태를 물으면 서버가 세션을 읽어 진행을 기록한다. 세션이 끝나면 서버가 산출물을 받아 생성기로 검증하고 집(초안)과 확인할 항목, 도면 장 미리보기를 저장한다. 집 화면에는 확인할 항목 패널, 도면 겹쳐 보기, 방·개구부 수정이 더해진다.

**Tech Stack:** 3단계와 같다(Next 16.4.6, Supabase, Zod, Vitest, 뷰어, 파이썬 생성기). 새 의존성은 `@anthropic-ai/sdk` 하나다(서버 전용).

**Spec:** `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md` (4.3, 4.4, 4.5, 4.6, 5절 4단계, 7절). 실측값은 `docs/stage2-report.md`, 지금 앱의 상태는 `docs/stage3-report.md`.

## Global Constraints

- 끝났다는 기준(스펙 5절): 새 도면 한 건을 올려 초안을 받고 고쳐서 저장한다.
- **구현 담당(워커)은 Anthropic API를 한 번도 부르지 않는다.** API 키를 읽거나 쓰지 않는다. 분석 흐름은 가짜 클라이언트와 저장소 안의 고정 자료(fixture)로 만든다. 실제 유료 실행은 조정자가 사용자에게 금액 상한을 확인받은 뒤에만 한다.
- 새 의존성은 `@anthropic-ai/sdk`뿐이다(작업 A만 추가). 그 밖에 필요하면 멈추고 보고한다.
- Claude API 사용법은 기억에 의존하지 않는다. `claude-api` 스킬의 Managed Agents 문서(TypeScript)와 설치된 SDK의 타입으로 확인한다. 2단계 실행기(`runner/run_analysis.py`, `runner/config.py`)가 실제로 돌아 본 호출 형태다.
- API 키는 서버 전용(`server-only`)이고 브라우저로 나가지 않는다. Preview 환경에서는 분석을 시작하지 않는다.
- 수량 계산은 생성기 한 곳에서만 한다. 에이전트가 만든 집 원본은 생성기 서비스로 검증·생성한 뒤에만 저장한다.
- 에이전트가 만든 글자(방 이름, 확인할 항목 문구, 도면 제목)는 고객 PDF에서 온 것일 수 있다. 화면에서 HTML로 해석되지 않게 한다(React는 글자 그대로, 뷰어는 `esc()`).
- DB는 Supabase 개발용 프로젝트다. `supabase/migrations/20261130000000_analyses.sql`은 이미 적용돼 있고 `lib/supabase/database.types.ts`에 반영돼 있다. 워커는 SQL을 실행하지 않고 마이그레이션을 고치지 않는다. 스키마를 바꿔야 하면 필요한 SQL과 이유를 보고한다. service role 키는 쓰지 않는다.
- `.env.local`·`viewer/.env`의 값을 출력하지 않는다.
- git 명령을 쓰지 않는다(조정자가 커밋한다).
- 여러 워커가 같은 폴더에서 동시에 일한다. 자기 작업의 파일만 고친다. `npm run typecheck`에 남의 파일 오류가 보이면 고치지 말고 잠시 뒤 다시 돌려 보고, 계속되면 보고한다. 개발 서버(`npm run dev`)와 `npm run build`는 지시서가 허락한 워커만 돌린다(포트와 `.next`가 하나뿐이다).
- 코딩 규칙은 프로젝트 `CLAUDE.md`를 따른다(`any` 금지, Server Action은 Zod와 `Result`, 한국어 주석, kebab-case). 새 화면은 한국어/English, WCAG 2.2 AA, `app/styles/tokens.css`의 토큰만 쓴다.
- 고치지 않는 것: `generator/legacy/`, `houses/bellara/house.json`, `houses/bellara/baseline-model.json`, `eval/reference/`, `reference/`.
- 기존 시험이 계속 통과해야 한다(`npm run test:run` 166개, `npm run test:py` 97개, `node viewer/check-build.cjs`).

## Review Focus

1. 두 화면이 동시에 상태를 물어도 결과 수령은 한 번만 일어나고 집은 한 채만 만들어진다. → 작업 A
2. PDF가 아닌 파일, 한도를 넘는 파일, 경로를 건드리는 파일 이름은 거부된다. 다른 분석의 경로로는 올릴 수 없다. → 작업 A, D
3. 세션이 금액 상한이나 시간 상한에 걸리면 "멈춤"과 이유가 보이고, 반쯤 만든 산출물로 집을 만들지 않는다. → 작업 A
4. 에이전트가 만든 집 원본을 생성기가 거부하면 "실패"와 생성기의 메시지가 보이고 집은 만들어지지 않는다. → 작업 A
5. 확인할 항목의 문구에 HTML이 들어 있어도 글자 그대로 보인다. 없는 방·층을 가리키는 항목을 눌러도 오류가 나지 않는다. → 작업 C

## File Structure

```
supabase/migrations/20261130000000_analyses.sql   (적용됨) analyses, analysis_config, houses.review·sheets·analysis_id, Storage 버킷
agent-kit/agent.json                 에이전트·환경·세션 기본값(실행기와 앱이 함께 읽는다)        (작업 A)
lib/analysis/{types,config,kit,client,service,fake}.ts   세션 시작·상태 읽기·결과 수령          (작업 A)
lib/actions/analyses.ts              createAnalysis, startAnalysis, pollAnalysis, …             (작업 A)
scripts/analysis-collect.mjs         이미 끝난 세션에서 결과만 받아 집을 만든다(개발용)          (작업 A)
tests/fixtures/analysis/             house.json, review.json, sheets.json, 작은 PNG 2장          (작업 A)
agent-kit/GUIDE.md, RUBRIC.md, tools/fp_validate.py   평면 장의 층·좌표 변환을 sheets.json에     (작업 B)
lib/houses/sheets.ts                 도면 장 목록, 층별 평면 장과 좌표 변환                     (작업 B)
lib/houses/review.ts                 확인할 항목 형식                                          (작업 C)
components/review-panel.tsx          확인할 항목 패널                                          (작업 C)
viewer/                              핸들에 focus() 추가                                       (작업 C)
app/(app)/analyses/new/page.tsx, app/(app)/analyses/[id]/page.tsx, components/upload-form.tsx, components/analysis-progress.tsx   (작업 D)
components/overlay-panel.tsx         도면 겹쳐 보기                                            (작업 E)
components/source-editor.tsx, lib/houses/source-edit.ts   방·개구부·외벽 마감 수정              (작업 E)
```

## 작업 사이의 약속 (인터페이스)

**분석 한 건의 상태(`analyses.status`).** `created` → `starting` → `running` → `collecting` → `done`. 그 밖의 끝은 `failed`(`error`에 이유)와 `stopped`(`stop_reason`: `budget_reached` | `timeout` | `canceled` | `not_satisfied`).

**Storage 경로.** 원본 PDF는 `drawings` 버킷의 `<analysis_id>/<파일 이름>`(이름은 서버가 정리한 것), 미리보기는 `previews` 버킷의 `<house_id>/page-NN.png`.

**Server Action(작업 A, `lib/actions/analyses.ts`).** 모두 `requireUser()` 먼저, Zod, `Result`.
```ts
type AnalysisView = {
  id: string; status: AnalysisStatus; stopReason: string | null; error: string | null
  pdfName: string; pdfSize: number; budgetUsd: number; costUsd: number
  toolCalls: number; evaluations: { iteration: number; result: string }[]
  houseId: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null
}
createAnalysis(input: { name: string; size: number; budgetUsd: number }): Promise<Result<{ id: string; uploadPath: string }>>
startAnalysis(id: string): Promise<Result<AnalysisView>>     // Storage에 파일이 있는지 확인하고 세션을 시작한다
pollAnalysis(id: string): Promise<Result<AnalysisView>>      // 세션을 읽어 행을 갱신한다. 끝났으면 결과 수령까지 한다
cancelAnalysis(id: string): Promise<Result<AnalysisView>>
getAnalysis(id: string): Promise<Result<AnalysisView>>
listAnalyses(): Promise<Result<AnalysisView[]>>              // 최근 20건
```
브라우저는 `createAnalysis`가 준 `uploadPath`로 `supabase.storage.from('drawings').upload(...)`를 직접 부른다(로그인한 사용자의 권한).

**가짜 분석.** 환경변수 `FPA_ANALYSIS_FAKE=1`이면 `lib/analysis`가 Anthropic을 부르지 않고 `tests/fixtures/analysis/`의 자료로 진행을 흉내 낸다(상태를 물을 때마다 한 걸음씩: 도구 호출 수 증가 → 채점 → 끝 → 수령). 화면 작업과 화면 확인은 이 모드로 한다.

**집에 더해진 것.** `houses.review`(`{items, resolved}`), `houses.sheets`(아래 `Sheet[]`), `houses.analysis_id`.

**확인할 항목(작업 C, `lib/houses/review.ts`).**
```ts
type ReviewItem = {
  id: string; severity: 'check' | 'assumed' | 'site'
  where: { level?: number; room?: string; opening?: string; face?: string }
  message: { ko?: string; en?: string }; sheet?: string
}
type Review = { items: ReviewItem[]; resolved: Record<string, true> }
parseReview(value: unknown): Review   // 에이전트의 review.json({items:[…]} 또는 배열)과 DB 값을 모두 읽는다. 모르는 값은 버린다
```
`getHouse`가 `review`와 `sheets`를 돌려주고, `saveHouse`가 `review.resolved`를 받는다(항목 자체는 서버에 저장된 것을 쓴다).

**도면 장(작업 B, `lib/houses/sheets.ts`).**
```ts
type Sheet = {
  page: number; kind: string; title: string; width: number; height: number   // 쪽 크기는 PDF pt
  preview?: string                                                            // Storage 경로
  level?: number; toHouse?: { scale: number; dx: number; dz: number }         // 평면 장만
}
parseSheets(value: unknown): Sheet[]   // 에이전트의 sheets.json(title_text)과 DB 값을 모두 읽는다
planSheetForLevel(sheets: Sheet[], level: number): { sheet: Sheet; toHouse: { scale: number; dx: number; dz: number }; aligned: boolean } | null
```
`toHouse`는 쪽 좌표(pt)를 집 원본 좌표(도면 단위)로 바꾼다: `x = scale × pt_x + dx`, `z = scale × pt_y + dz`. 에이전트가 적지 않은 장은 `kind === 'plan'`인 장을 층 순서로 짝짓고 항등 변환을 쓰며 `aligned: false`로 알린다.

**뷰어(작업 C).** 핸들에 `focus(target: { level?: number; room?: string; opening?: string })`를 더한다: 그 층을 고르고 방(또는 창호)을 선택 상태로 만든다. 없는 대상은 조용히 무시한다.

**집 화면의 자리.** `HouseEditor`에 `reviewPanel`, `overlayPanel`, `sourcePanel` 자리를 더한다(지금의 `sharePanel`, `editPanel`과 같은 방식, 접힌 채로 시작). 순서는 확인할 항목 → 공유 링크 → 천장고 수정 → 방·개구부 수정 → 도면 겹쳐 보기.

## 작업

- [x] **작업 A — 분석 서버.** 지시서: `docs/superpowers/plans/stage4/a-analysis-server.md`
- [x] **작업 B — 에이전트 키트와 도면 장.** 지시서: `docs/superpowers/plans/stage4/b-kit-sheets.md`
- [x] **작업 C — 확인할 항목.** 지시서: `docs/superpowers/plans/stage4/c-review-panel.md`
- [x] **작업 D — 업로드·진행 화면.** A가 끝난 뒤. 지시서: `docs/superpowers/plans/stage4/d-upload-progress.md`
- [x] **작업 E — 도면 겹쳐 보기와 방·개구부 수정.** B·C가 끝난 뒤. 지시서: `docs/superpowers/plans/stage4/e-overlay-source-editor.md`
- [x] **작업 F — 전체 검증(조정자).** `npm run verify`, 가짜 분석으로 화면 흐름 전체, 사용자에게 금액 상한을 확인받은 뒤 실제 도면 한 건, 보고서 `docs/stage4-report.md`.
  - 2026-11-30: `npm run verify`·`test:rls`·뷰어 빌드 검사 통과, 가짜 분석으로 화면 흐름 전체 확인, 보고서 작성.
  - 2026-11-30: 사용자가 금액 상한 $10를 정하고 키를 넣은 뒤 실제 도면 한 건(Bellara)을 앱에서 돌렸다. $8.11, 30분 10초, 초안과 겹쳐 보기까지 동작. 수량은 2단계 기준으로 미달(내벽 −4.9%, 천장고를 낮게 읽음). 가짜 ID를 실제 분석이 다시 쓰던 버그를 고쳤다. 자세한 것은 보고서의 "실제 도면 한 건".

A·B·C는 서로 다른 파일만 만지므로 Orca 워커 셋이 동시에 한다. D와 E는 같은 문구 파일과 개발 서버를 쓰므로 차례로 한다.
