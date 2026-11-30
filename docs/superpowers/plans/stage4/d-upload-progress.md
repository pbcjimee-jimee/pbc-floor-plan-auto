도면 PDF를 올려 분석을 시작하는 화면과, 분석이 진행되는 것을 보여 주는 화면을 만든다 (가짜 분석으로 확인)

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto`. 지금 이 폴더에서 일하는 다른 워커는 없다. git 명령은 쓰지 않는다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 웹앱(Next.js 16 + Supabase)이다. 직원이 도면 PDF를 올리면 Claude 에이전트가 약 30분 동안 분석해 집 초안을 만든다(한 건에 $7~9, 금액 상한에 닿으면 멈춘다). 서버 쪽(세션 시작, 진행 읽기, 결과를 받아 집 초안 만들기)은 이미 있다: `lib/analysis/`와 `lib/actions/analyses.ts`. 이 작업은 그것을 쓰는 화면 두 개를 만든다. 분석은 서버에 상주하는 프로세스가 아니라 화면이 주기적으로 상태를 물을 때(`pollAnalysis`) 한 걸음씩 기록되고, 끝나는 것도 그 호출 안에서 처리된다. 화면을 닫아도 Anthropic 쪽 세션은 계속 돌고, 다시 열면 이어서 보인다.

실제 Anthropic API는 부르지 않는다. `.env.local`에 `FPA_ANALYSIS_FAKE=1`이 이미 들어 있어 개발 서버에서는 가짜 분석이 돈다(상태를 물을 때마다 한 걸음).

## 먼저 읽을 것
1. `docs/superpowers/plans/2026-11-30-stage4-upload-analysis-review.md` — Global Constraints, Review Focus 2·3·4, "작업 사이의 약속". 이 문서가 기준이다.
2. 프로젝트 `CLAUDE.md`, `docs/stage3-report.md`.
3. 서버 쪽: `lib/actions/analyses.ts`(여섯 action과 `AnalysisView`), `lib/analysis/limits.ts`(`MAX_PDF_BYTES`, `MIN_BUDGET_USD`, `MAX_BUDGET_USD`, `sanitizePdfName` — 브라우저에서 써도 된다), `lib/analysis/fake.ts`(가짜 분석의 걸음과 시나리오), `lib/analysis/service.ts`(상태가 바뀌는 조건), `agent-kit/agent.json`(기본 금액 상한 $20, 시간 상한 120분).
4. 화면의 본: `app/(app)/houses/page.tsx`, `app/(app)/layout.tsx`, `components/app-header.tsx`, `components/login-form.tsx`(양식의 오류·진행 상태 처리), `components/share-panel.tsx`(알림 영역, 확인 창), `components/status-badge.tsx`, `lib/i18n.ts`, `app/styles/tokens.css`, `lib/supabase/client.ts`(브라우저용 Supabase 클라이언트).
5. `node_modules/next/dist/docs/`에서 클라이언트 컴포넌트에서 Server Action 부르기, `useTransition`, 화면 이동(`redirect`, `useRouter`) 관련 문서.

## 서버 쪽 쓰는 법 (작업 A의 보고에서)
1. 브라우저에서 미리 검사: `sanitizePdfName(file.name)`이 null이면 거부, 크기는 `MAX_PDF_BYTES`(50 MB) 이하, 금액 상한은 $1~$100.
2. `createAnalysis({ name: file.name, size: file.size, budgetUsd })` → `{ id, uploadPath }`.
3. 브라우저 Supabase 클라이언트로 `supabase.storage.from('drawings').upload(uploadPath, file, { contentType: 'application/pdf', upsert: false })`. 로그인한 사용자의 권한으로 올라간다.
4. `startAnalysis(id)`. 처음에는 도구 묶음을 올리느라 수십 초 걸릴 수 있다. 두 번 눌러도 세션은 하나다. 결과의 오류 코드 `config`는 API 키가 없거나 Preview 환경(행은 `created`로 남는다), `validation`(fields `['file']`)은 Storage에 파일이 없거나 크기가 다름. `ok`인데 `status: 'created'`이고 `error`가 있으면 세션을 만들기 전에 실패한 것이라 "다시 시작"(같은 `startAnalysis(id)`)을 보여 준다.
5. `pollAnalysis(id)`를 `status`가 `starting`·`running`·`collecting`인 동안 5초쯤마다 부른다. `done`·`failed`·`stopped`면 멈춘다. `done`이 되는 호출은 결과 수령까지 해서 몇 초 걸릴 수 있다.
6. `cancelAnalysis(id)`는 `created`·`running`에서만 멈춘다(`stopped`, `stopReason: 'canceled'`).
7. `getAnalysis(id)`, `listAnalyses()`(최근 20건).

상태별로 보여 줄 것: `created`(올리는 중이거나 시작 대기. `error`가 있으면 오류와 다시 시작), `starting`(세션 준비 중), `running`(도구 호출 수, 사용 금액/상한, 채점 결과 목록 — 반복 번호는 0부터 온다, 시작 뒤 지난 시간, 멈춤 버튼. 생성기 서비스가 잠시 안 되면 `running`인 채 `error`에 "다시 시도합니다"가 적힌다), `collecting`(결과 받는 중), `done`(집으로 가는 링크 `/houses/<houseId>`. 마지막 채점이 `satisfied`가 아니면 "채점을 통과하지 못한 초안입니다" 경고), `failed`(`error`를 글자로), `stopped`(`stopReason`: `budget_reached` 금액 상한, `timeout` 시간 상한, `canceled` 사용자가 멈춤. 집은 없다). 행의 `error` 문구는 "한국어 / English" 한 줄이고 고객 PDF나 에이전트에서 온 글자가 섞일 수 있으니 React 글자로만 그린다.

가짜 분석의 걸음(`pollAnalysis` 한 번 = 한 걸음): 도구 호출 3회($1.50) → 1차 채점 `needs_revision`($3.20) → 도구 호출 2회($4.50) → 2차 채점 `satisfied`($5.20) → 끝과 수령 → `done`. PDF 이름에 낱말을 넣어 시나리오를 고른다: `budget`(금액 상한에서 멈춤), `invalid`(생성기가 거부 → `failed`), `fail`(`failed`), `unsatisfied`(채점 미통과지만 집은 만든다). 수령에는 생성기 서비스(8787)가 떠 있어야 한다(`npm run dev`가 함께 띄운다).

## 만들 것
- **`app/(app)/analyses/new/page.tsx`와 `components/upload-form.tsx`** — 새 도면 분석.
  - PDF 고르기(파일 버튼과 끌어다 놓기. 끌어다 놓기는 보조 수단이고 키보드로는 파일 버튼을 쓴다). 고른 파일의 이름과 크기를 보여 주고 바꿀 수 있다. PDF가 아니거나 50 MB를 넘거나 이름이 틀리면 그 자리에서 이유를 알린다(Review Focus 2).
  - 금액 상한(USD, 기본 20, 1~100). 옆에 "보통 한 건에 $7~9, 약 30분이 걸립니다. 상한에 닿으면 분석이 멈추고 집은 만들어지지 않습니다"를 적는다(숫자는 `docs/stage2-report.md`의 실측).
  - 알림: "도면은 분석을 위해 Anthropic으로 전송되고 세션 기록이 보관됩니다. 고객 주소가 들어 있는 도면이면 이 점을 알고 진행하세요." 확인 체크를 해야 시작할 수 있다.
  - 시작: `createAnalysis` → Storage에 올리기 → `startAnalysis` → `/analyses/<id>`로 이동. 단계마다 무엇을 하는 중인지 글자로 보이고(올리는 중, 분석 준비 중), 그동안 양식은 잠근다. 올리기가 실패하면 그 분석을 `cancelAnalysis`로 닫고 오류와 함께 다시 시도할 수 있게 한다(고른 파일과 입력은 남긴다). `startAnalysis`가 `config` 오류면 "분석 서버 설정이 필요합니다"와 서버가 준 문구를 보여 주고 올린 분석은 남긴다(진행 화면에서 다시 시작할 수 있다).
- **`app/(app)/analyses/[id]/page.tsx`와 `components/analysis-progress.tsx`** — 분석 진행.
  - 서버에서 `getAnalysis`로 처음 상태를 읽고(없으면 404), 클라이언트가 5초마다 `pollAnalysis`를 부른다. 탭이 가려져 있으면 30초마다로 늦추고 다시 보이면 바로 한 번 부른다. 한 호출이 끝나기 전에 다음 호출을 겹쳐 보내지 않는다. 호출이 실패하면(네트워크) 화면을 깨지 말고 "상태를 읽지 못했습니다. 다시 시도합니다"를 보이며 계속한다.
  - 단계 표시(올림 → 분석 준비 → 분석 중 → 결과 받는 중 → 완료)와 지금 단계. 파일 이름, 시작 뒤 지난 시간(1초마다 갱신하되 화면 읽기 프로그램에 매초 읽히지 않게), 도구 호출 수, 사용 금액과 상한(막대 + 숫자), 채점 결과(1차 "수정 필요", 2차 "통과"처럼 사람 말로. 반복 번호는 1부터 보인다).
  - "이 화면을 닫아도 분석은 계속됩니다. 다시 열면 이어서 보입니다."
  - 멈춤 버튼(확인을 거친다: "지금까지 쓴 금액은 청구되고 집은 만들어지지 않습니다").
  - 끝 상태: `done`이면 "초안 열기"(주요 버튼, `/houses/<houseId>`)와 걸린 시간·금액 요약, 채점 미통과 경고. `failed`·`stopped`면 이유와 "새 도면 분석"·"집 목록" 링크. `created`에 `error`가 있으면 "다시 시작".
  - 상태가 바뀔 때 화면 읽기 프로그램에 알린다(`aria-live="polite"`, 바뀐 때만).
- **집 목록 `app/(app)/houses/page.tsx`** — "새 도면 분석" 버튼(주요 동작)과 "최근 분석" 구역(`listAnalyses`: 파일 이름, 상태, 시작한 때, 금액. 진행 중인 것은 진행 화면으로, 끝난 것은 집으로 가는 링크). 분석이 한 건도 없으면 구역을 그리지 않는다. 목록은 DB에 적힌 마지막 상태를 보여 주므로 진행 중인 건에는 "열어서 확인" 같은 말을 붙인다(목록 화면에서 poll 하지 않는다).
- 문구는 `lib/i18n.ts`에 한국어/English. 클라이언트 컴포넌트는 문구를 props로 받는다.
- 상태를 화면 말로 바꾸는 순수 함수가 생기면 `lib/analysis/progress-view.ts`에 두고 Vitest로 시험한다(상태별 단계, 채점 문구, 금액 비율, 끝 상태 판정).

## 시험
- Vitest: 위 순수 함수. 양식의 입력 검사(파일 종류·크기·이름, 금액 범위)가 `lib/analysis/limits.ts`와 같은 결과를 내는지.
- 실제 화면(`npm run dev` → `http://localhost:3210`. gstack browse: `B=~/.claude/skills/gstack/browse/dist/browse.exe`, `$B goto`, `$B js`, `$B fill`, `$B upload <선택자> <파일>`, `$B console --errors`, `$B screenshot <png>`. 스크린샷은 `C:\Users\kjm12\AppData\Local\Temp\claude\6c3fe7f7498f81ab\a2a27a2f-20a0-40fb-a18a-e8157a025b97\scratchpad\`에). 로그인 화면에 `.env.local`의 `DEV_STAFF_EMAIL`·`DEV_STAFF_PASSWORD` 값을 넣는다(출력하지 않는다. 양식은 `document.querySelector('input[type=password]').form.requestSubmit()`으로 낸다). 올릴 PDF는 스크래치패드에 파이썬 PyMuPDF로 작은 것을 만든다(고객 도면을 쓰지 않는다): `plan-test.pdf`, `plan-budget.pdf`, `plan-invalid.pdf`, `plan-unsatisfied.pdf`.
  1. 집 목록의 "새 도면 분석" → 양식. PDF가 아닌 파일, 이름이 `.pdf`가 아닌 파일, 확인 체크 없이 시작, 금액 0과 500을 각각 거부하고 이유가 보인다.
  2. `plan-test.pdf`로 시작 → 진행 화면으로 이동. 걸음마다 도구 호출 수·금액·채점 결과가 바뀌고 끝에 "완료"와 "초안 열기"가 보인다. 열면 집 화면(초안, 확인할 항목 패널에 고정 자료의 항목)이 뜬다. Supabase Storage에 PDF가 올라갔는지는 진행 화면이 `starting`을 지난 것으로 확인한다.
  3. 진행 중에 화면을 새로 고쳐도 이어서 보인다. 진행 화면을 두 탭에서 동시에 열어 끝까지 가도 집이 한 채만 만들어진다(집 목록의 수로 확인. Review Focus 1은 서버가 막고, 여기서는 화면이 두 번 부르는 상황을 실제로 만들어 본다).
  4. `plan-budget.pdf` → "멈춤: 금액 상한"과 집이 없다는 안내(Review Focus 3). `plan-invalid.pdf` → "실패"와 생성기가 준 메시지(Review Focus 4). `plan-unsatisfied.pdf` → 완료와 "채점을 통과하지 못한 초안" 경고.
  5. 진행 중에 멈춤 → 확인 창 → "멈춤: 사용자가 멈춤".
  6. 집 목록의 "최근 분석"에 위 건들이 상태와 함께 보이고 링크가 맞다.
  7. 폭 390·768·1280에서 가로 넘침 없음. 키보드만으로 파일 고르기·금액·체크·시작·멈춤에 닿고 포커스가 보인다. 상태가 바뀔 때 알림 영역의 글자가 바뀐다. 한국어/English. 콘솔 오류와 CSP 위반 없음(Storage 올리기가 CSP에 막히지 않는지 본다. 막히면 `next.config.ts`의 `connect-src`를 Supabase 주소만큼만 넓히고 보고한다).
  8. `.env.local`에서 `FPA_ANALYSIS_FAKE`를 잠깐 지우고(값을 출력하지 않는다) 개발 서버를 다시 띄워 시작하면: API 키가 없어 "분석 서버 설정이 필요합니다"가 보이고 분석은 `created`로 남는다. **이때 Anthropic에 요청이 나가면 안 된다**(키가 `.env.local`에 없는 것을 먼저 확인한다. 있으면 이 확인은 하지 않는다). 확인 뒤 `FPA_ANALYSIS_FAKE=1`을 되돌린다.
  9. 끝나면 개발 서버와 생성기 프로세스를 끈다(Windows에서는 부모만 끄면 자식이 남는다. 3210·8787 포트를 쓰는 프로세스가 없는지 확인한다). 시험하며 만들어진 집과 분석 행은 지우지 않아도 된다(만든 것의 수와 id를 보고에 적는다. 조정자가 정리한다).

## 지킬 것
- Anthropic API를 부르지 않는다. `ANTHROPIC_API_KEY`를 `.env.local`에 넣지 않는다. `.env.local`·`viewer/.env`의 값을 출력하지 않는다.
- 고칠 수 있는 파일: `app/(app)/analyses/`, `app/(app)/houses/page.tsx`, `components/upload-form.tsx`, `components/analysis-progress.tsx`와 그에 딸린 새 컴포넌트, `components/app-nav.tsx`, `components/icons.tsx`, `components/status-badge.tsx`, `lib/analysis/progress-view.ts`, `lib/i18n.ts`, `tests/analysis-progress-view.test.ts`, `tests/upload-form.test.ts`, 필요하면 `next.config.ts`의 CSP. `lib/analysis/`의 다른 파일과 `lib/actions/analyses.ts`는 화면을 만드는 데 막히는 결함이 있을 때만 가장 작게 고치고, 무엇을 왜 바꿨는지 보고한다. 그 밖의 파일은 읽기만 한다.
- SQL을 실행하지 않는다. service role 키를 쓰지 않는다. 새 패키지를 넣지 않는다.
- 화면: `app/styles/tokens.css`의 토큰만 쓴다. 지금 화면들과 같은 모양. 44px 터치 영역, 보이는 포커스, 접근 가능한 이름, 상태를 색만으로 알리지 않는다. 움직임을 쓰면 `prefers-reduced-motion`을 따른다.
- 문서·주석은 한국어, 파일은 UTF-8, 파일 이름 kebab-case, `any` 금지.

## 끝났다는 증거 (보고에 넣을 것)
- `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run build`의 마지막 줄.
- 화면 확인 1~9에서 읽은 값. 확인하지 못한 것은 그렇게 적는다.
- 시험하며 만든 집과 분석 행의 수와 id.
- `lib/analysis/`나 action을 고쳤으면 그 내용. CSP를 바꿨으면 그 내용.
- 계획의 약속과 다르게 한 것, 실제 분석(가짜가 아닌)에서 달라질 수 있는 점.
