분석 서버 만들기: 올린 도면 PDF로 Claude 분석 세션을 시작하고, 진행을 읽고, 결과를 받아 집 초안을 만든다 (Anthropic API는 부르지 않고 가짜 클라이언트로)

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto`. 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다(에이전트 키트·`lib/houses/sheets.ts`, 뷰어·확인할 항목 패널). git 명령은 쓰지 않는다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 웹앱(Next.js 16 + Supabase)이다. 2단계에서 파이썬 실행기(`runner/run_analysis.py`)로 Anthropic Managed Agents 세션을 돌려 도면에서 집 원본(`house.json`)을 만드는 것을 확인했다(한 건에 약 30분, $7~9). 3단계에서 로그인·집 저장·수정·공유가 되는 앱을 만들었다. 이 작업은 그 분석을 앱의 서버에서 시작하고 결과를 집 초안으로 저장하는 부분을 만든다. 화면(업로드·진행 표시)은 이 작업 다음에 다른 워커가 만든다.

## 먼저 읽을 것
1. `docs/superpowers/plans/2026-11-30-stage4-upload-analysis-review.md` — Global Constraints, Review Focus 1~4, "작업 사이의 약속" 전체. 이 문서가 기준이다.
2. 프로젝트 `CLAUDE.md`(명령, npm 설치 우회법, 규칙).
3. 실제로 돌아 본 호출 형태: `runner/run_analysis.py`, `runner/config.py`, `runner/tests/test_runner.py`. 실측 기록은 `docs/stage2-report.md`의 "실행기에서 고친 것"(세션 파일 목록에 입력 사본이 섞여 나온다, 파일 이름은 폴더 없이 온다 등).
4. `claude-api` 스킬을 불러 TypeScript용 Managed Agents 문서(에이전트·환경·세션 만들기, 파일 올리기와 마운트, `user.define_outcome`, 세션 예산, 이벤트 목록, 도구 확인 요청에 답하기, 세션 산출물 목록과 내려받기)를 읽는다. 기억이 아니라 그 문서와 설치된 `@anthropic-ai/sdk`의 타입으로 호출 형태를 정한다. 문서에 없는 것은 추정이라고 보고에 적는다.
5. 지금 코드: `supabase/migrations/20261130000000_analyses.sql`(적용돼 있다), `lib/supabase/database.types.ts`(`analyses`, `analysis_config`, `houses`의 `review`·`sheets`·`analysis_id`), `lib/supabase/server.ts`, `lib/auth/session.ts`, `lib/actions/{types,houses}.ts`, `lib/generator/client.ts`(`generateModel`), `lib/houses/{review,sheets,estimate,company-settings}.ts`(`parseReview`, `parseSheets`는 이미 있다), `tests/houses-actions.test.ts`(Supabase를 가짜로 바꾸는 방식).

## 만들 것
- `agent-kit/agent.json` — 에이전트(모델 `claude-opus-5-5`, effort high, 이름, 시스템 프롬프트, 도구 설정), 환경(패키지 pymupdf, 네트워크), 세션 기본값(제목, outcome 설명, 금액 상한 $20, 채점 반복 3, 시간 상한 120분), 올릴 파일 목록(마운트 경로 포함)과 `house-format.md`에서 지울 낱말을 담는다. 값은 지금 `runner/config.py`에 있는 것 그대로다. `runner/config.py`는 이 파일을 읽어 같은 이름의 상수를 내도록 고친다(실행기와 앱이 한 설정을 쓴다). `runner/tests`가 계속 통과해야 한다.
- `lib/analysis/config.ts`(`server-only`) — `agent-kit/agent.json`을 읽어 Zod로 확인한다. 에이전트·환경 설정의 해시.
- `lib/analysis/kit.ts`(`server-only`) — 올릴 키트 파일을 모은다: `agent-kit/GUIDE.md`, `docs/house-format.md`(실행기의 `redact`와 같은 규칙으로 정답 집 예시를 지운 사본), `agent-kit/tools/*.py`, `generator/fpgen/*.py`, 그리고 루브릭 `agent-kit/RUBRIC.md`. 내용 해시가 `analysis_config.kit`에 적힌 것과 같으면 저장된 파일 ID를 다시 쓰고, 다르면 다시 올려 적는다.
- `lib/analysis/client.ts`(`server-only`) — 실제 Anthropic 클라이언트를 만드는 한 곳. `ANTHROPIC_API_KEY`가 없으면, 또는 `VERCEL_ENV === 'preview'`면 만들지 않고 알기 쉬운 오류를 낸다. 서비스가 쓰는 메서드만 담은 좁은 인터페이스(`AnalysisApi`)를 정의하고 실제 클라이언트와 가짜가 모두 그것을 구현한다.
- `lib/analysis/fake.ts`(`server-only`) — `FPA_ANALYSIS_FAKE=1`일 때 쓰는 가짜 `AnalysisApi`. `FPA_ANALYSIS_FAKE_DIR`(기본 `tests/fixtures/analysis`)의 `house.json`, `review.json`, `sheets.json`, `page-NN.png`를 산출물로 내고, 상태를 물을 때마다 한 걸음씩 나아간다(도구 호출 → 1차 채점 "needs_revision" → 도구 호출 → 2차 채점 "satisfied" → 끝). 진행 위치는 세션 ID에 묶어 프로세스 메모리가 아니라 다시 계산할 수 있는 방식으로 둔다(개발 서버가 다시 시작돼도 이어지게: 예를 들어 이벤트 커서로). 금액 상한에 걸리는 경우, 생성기가 거부하는 집 원본을 내는 경우를 환경변수나 파일 이름으로 고를 수 있게 한다(화면 확인용).
- `lib/analysis/service.ts`(`server-only`) — 아래 세 함수. Supabase 클라이언트와 `AnalysisApi`를 인자로 받는다(시험에서 가짜를 넣는다).
  - `start(analysis)`: 행을 `created → starting`으로 조건부로 바꾼 사람만 진행한다. 에이전트·환경을 `analysis_config`의 해시와 견줘 필요할 때만 만든다. 키트 파일을 준비한다. Storage `drawings`에서 PDF를 내려받아 Files API에 올린다. 세션을 만든다(파일 마운트, 금액 상한 = `budget_cents`). `user.define_outcome`(설명 + 루브릭 + 반복 상한)을 보낸다. `session_id`, `started_at`을 적고 `running`으로 바꾼다. 실패하면: 세션을 만들기 전이면 `created`로 되돌리고 `error`를 적는다(다시 시작할 수 있게). 세션을 만든 뒤면 `failed`.
  - `poll(analysis)`: `running`일 때만 세션을 읽는다. `event_cursor` 다음 이벤트를 끝까지 읽어 도구 호출 수, 확인이 필요한 호출(무인 실행이므로 거부로 답하고 `denied_tool_calls`를 센다), 채점 결과를 행에 더한다. 세션의 `usage.list_cost`를 `list_cost_cents`에 적는다. 끝을 판정한다: 대기(idle)이고 `end_turn`이면 결과 수령으로 넘어간다. `budget_reached`면 `stopped`. `retries_exhausted`나 종료(terminated)면 `failed`. 시작한 지 시간 상한을 넘었으면 `user.interrupt`를 보내고 `stopped`(`timeout`). 한 번의 poll이 오래 걸리지 않게 한다(이벤트 쪽 수 상한을 두고 다음 poll에서 이어 읽는다).
  - `collect(analysis)`: 행을 `running → collecting`으로 조건부로 바꾼 사람만 진행한다(Review Focus 1). 세션 범위 파일 목록에서 내려받을 수 있는 것만 본다. `house.json`이 없거나 JSON이 아니면 `failed`. `generateModel(house)`가 거부하면 `failed`와 그 메시지(Review Focus 4). 통과하면 집을 만든다: `title`·`locality`는 `source.meta`에서, `status`는 `draft`, `estimate`는 회사 기본값(3단계의 `createHouse`와 같은 방식), `review`는 `parseReview(review.json)`의 `items`와 빈 `resolved`, `sheets`는 `parseSheets(sheets.json)`에 미리보기 경로를 붙인 것, `analysis_id`. `page-NN.png`(이름이 이 꼴인 것만, 최대 60장, 장당 5 MB 이하)를 Storage `previews`의 `<house_id>/page-NN.png`로 올린다. 미리보기 올리기가 일부 실패해도 집은 남기고 그 장의 `preview`만 비운다. 끝나면 `house_id`, `finished_at`, `done`. 채점이 끝내 통과하지 못했어도 유효한 `house.json`이 있으면 집을 만든다(초안이고, 채점 결과는 `evaluations`에 남아 화면이 알린다). 금액·시간 상한으로 멈춘 세션에서는 집을 만들지 않는다(Review Focus 3).
- `lib/actions/analyses.ts`(`'use server'`) — 계획의 여섯 action과 `AnalysisView`. `createAnalysis`는 이름을 정리한다(경로 구분자와 제어 문자를 없애고 `.pdf`로 끝나는 것만 받는다, 200자 이하), 크기는 1 B~50 MB, 금액 상한은 $1~$100(Review Focus 2). `startAnalysis`는 Storage에 그 경로의 파일이 실제로 있고 크기가 맞는지 확인한 뒤 시작한다. `pollAnalysis`는 `poll` 뒤 필요하면 `collect`까지 한다. `cancelAnalysis`는 `running`이면 `user.interrupt`를 보내고 `stopped`(`canceled`), `created`면 그대로 `stopped`. API 키가 없어 시작하지 못하면 행은 `created`로 남고 `Result`의 오류로 알린다.
- `scripts/analysis-collect.mjs`와 npm 스크립트 `analysis:collect` — 개발용. `npm run analysis:collect -- <세션 ID> [--name <파일 이름>]`: 이미 끝난 실제 세션에서 결과만 받아 집을 만든다(2단계에서 돈 세션으로 수령 경로를 돈 안 들이고 확인하려는 것). `.env.local`의 `DEV_ADMIN_*`로 로그인하고 `ANTHROPIC_API_KEY`를 쓴다. **이 스크립트는 만들기만 하고 실행하지 않는다**(실제 API를 부른다).
- `tests/fixtures/analysis/` — 고객 도면이 아닌 자료로 만든다: `houses/sample-plan-only/house.json`을 그대로 쓴 `house.json`, 그 집에 맞춘 `review.json`(세 종류의 severity, 방·개구부·층을 가리키는 항목과 위치 없는 항목, HTML 글자가 든 문구 하나), `sheets.json`(평면 1장, `level`과 `toHouse` 포함), 그리고 그 평면을 단순하게 그린 `page-01.png`(방 직사각형과 방 이름. 파이썬 PyMuPDF로 만들고 만드는 스크립트를 `tests/fixtures/analysis/make_fixture.py`로 둔다. `toHouse`와 그림이 실제로 맞아야 한다). 생성기가 거부하는 `house-invalid.json`도 둔다.
- `.env.example`에 `FPA_ANALYSIS_FAKE`, `FPA_ANALYSIS_FAKE_DIR` 설명, `CLAUDE.md`에 새 명령 한두 줄.
- `@anthropic-ai/sdk` 설치(`npx -y npm@11 install @anthropic-ai/sdk`). 다른 패키지는 넣지 않는다.

## 시험 (Vitest, `tests/analysis-*.test.ts`. Supabase·Anthropic·생성기는 가짜)
- `start`: 세션 생성 인자에 마운트·예산이 들어 있다. 시작 이벤트가 `user.define_outcome`이고 루브릭과 반복 상한이 있다. 에이전트·환경은 해시가 같으면 다시 만들지 않는다. 키트는 해시가 같으면 다시 올리지 않는다. 두 번 불러도 세션은 하나다(조건부 갱신에서 진 쪽은 아무것도 하지 않는다). 세션을 만들기 전에 실패하면 `created`와 `error`.
- `poll`: 도구 호출 수·채점 결과·금액이 행에 쌓인다. 확인이 필요한 호출에 거부로 답한다. `end_turn` → 수령으로. `budget_reached` → `stopped`. 시간 상한 → interrupt와 `stopped`(`timeout`). `running`이 아니면 Anthropic을 부르지 않는다.
- `collect`: 동시에 두 번 불러도 집은 한 채(Review Focus 1). 내려받을 수 없는 파일을 건너뛴다. `house.json` 없음 → `failed`. 생성기 거부 → `failed`와 메시지, 집 없음(Review Focus 4). 정상이면 집의 `review.items`·`sheets[].preview`·`analysis_id`가 맞고 미리보기가 약속한 경로에 올라간다. 금액 상한으로 멈춘 뒤에는 수령하지 않는다(Review Focus 3).
- action: 로그인하지 않으면 여섯 개 모두 DB와 Anthropic을 부르지 않는다. `createAnalysis`가 `../x.pdf`, `a.exe`, 빈 이름, 0 B, 60 MB, $0, $500을 거부하고 정상 입력에 `<id>/<정리된 이름>` 경로를 준다(Review Focus 2). `startAnalysis`가 Storage에 파일이 없으면 거부한다. API 키가 없으면 행이 `created`로 남는다.
- 가짜 API: 상태를 물을 때마다 나아가 끝에 이르고, 같은 커서로 다시 물으면 같은 답을 준다.
- `lib/analysis/config.ts`가 `agent-kit/agent.json`을 읽고, 파이썬 `runner/config.py`가 낸 값과 모델·도구·환경이 같다(파이썬을 불러 견주는 시험은 `runner/tests`에 하나 둔다).

## 지킬 것
- Anthropic API를 부르지 않는다. `ANTHROPIC_API_KEY`·`viewer/.env`·`.env.local`의 값을 읽어 출력하지 않는다. `runner/run_analysis.py`를 `--dry-run` 없이 돌리지 않는다. `scripts/analysis-collect.mjs`를 실행하지 않는다.
- 개발 서버(`npm run dev`)와 `npm run build`를 돌리지 않는다(다른 워커가 쓴다). `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run test:py`로 확인한다. `typecheck`에 `viewer/`, `components/`, `lib/houses/`, `agent-kit/` 쪽 오류가 보이면 다른 워커가 작업 중인 것이니 고치지 말고 잠시 뒤 다시 돌린다.
- 고칠 수 있는 파일: `agent-kit/agent.json`, `runner/config.py`, `runner/tests/`, `lib/analysis/`, `lib/actions/analyses.ts`, `scripts/analysis-collect.mjs`, `tests/analysis-*.test.ts`, `tests/fixtures/analysis/`, `package.json`, `package-lock.json`, `.env.example`, `CLAUDE.md`(명령 줄만). 그 밖의 파일(특히 `lib/houses/`, `lib/actions/houses.ts`, `components/`, `app/`, `viewer/`, `agent-kit/GUIDE.md`·`RUBRIC.md`·`tools/`, `supabase/`)은 읽기만 한다. `lib/houses/review.ts`·`sheets.ts`에 고칠 것이 보이면 고치지 말고 보고한다.
- SQL을 실행하지 않는다. service role 키를 쓰지 않는다(모든 DB·Storage 접근은 로그인한 사용자의 클라이언트).
- 문서·주석은 한국어, 파일은 UTF-8, `any` 금지.

## 끝났다는 증거 (보고에 넣을 것)
- `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run test:py`의 마지막 줄.
- Managed Agents 호출마다 어느 문서(파일 경로)에서 확인했는지, 문서로 확인하지 못해 추정한 호출이 무엇인지.
- 실제 API로 확인하지 못한 것의 목록(조정자가 실제 실행 때 확인한다).
- 다음 워커(업로드·진행 화면)가 알아야 할 것: action 부르는 순서, 브라우저에서 Storage에 올리는 법, 가짜 분석을 켜는 법과 한 걸음의 뜻, 상태별로 화면이 보여 줄 것.
- 계획의 약속과 다르게 한 것, 스키마를 바꿔야 한다고 본 것.
