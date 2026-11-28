# 3단계: 웹앱 뼈대 Implementation Plan

**Goal:** 직원이 로그인해서 저장된 집(Bellara)을 열고, 천장고·도장 포함 여부·단가를 고쳐 다시 계산하고 저장하고, 보기 전용 공유 링크로 보여 줄 수 있는 Next.js 웹앱을 로컬에서 끝까지 돌린다.

**Architecture:** 프로젝트 맨 위가 Next.js 16 앱이다. 집은 Supabase에 `source`(집 원본) + `model`(표시 모델) + `estimate`(단가·제외·옵션)로 저장한다. 형상이 바뀌는 수정은 서버가 파이썬 생성기 서비스(`api/generate.py`, HTTP)를 불러 표시 모델을 다시 만든다. 화면은 기존 `viewer/`를 `mount(root, model, opts)` 모듈로 바꿔 그대로 쓴다(React로 다시 쓰지 않는다). 이번 단계는 로컬 Supabase(Docker)로 만들고 검증하며, 실제 Supabase·Vercel 프로젝트는 만들지 않는다(5단계).

**Tech Stack:** Next 16.4.3, React 19.2.4, TypeScript 5(strict), Tailwind 4, `@supabase/ssr` 0.10.3, `@supabase/supabase-js` 2.105.4, Zod 4, Vitest 4, ESLint 9, `supabase` CLI(dev), three 0.177.0, esbuild 0.27.0, Python 3 표준 라이브러리(생성기 서비스). 버전은 `바탕 화면\Project\PBC-Quote-cal`과 같다.

**Spec:** `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md` (4.2, 4.5, 4.6, 5절 3단계, 8절)

## Global Constraints

- 끝났다는 기준(스펙 5절): 로그인해서 Bellara를 열고 천장고를 고쳐 다시 계산하고 저장하고 공유 링크로 본다. 산출 근거 표의 합이 견적서 수량과 맞는다.
- **수량 계산은 생성기 한 곳에서만 한다.** 화면과 서버(TypeScript)는 장부(`model.rows`)를 걸러 더하기만 한다. 면적 계산식을 다시 쓰지 않는다.
- 저장할 때 클라이언트가 보낸 표시 모델을 믿지 않는다. 서버가 `source`로 다시 생성해 저장한다.
- 모든 테이블에 RLS를 켠다. service role 키는 서버 전용(`server-only`)이다. 공유 화면은 로그인 없이 열리지만 anon 키로 테이블을 읽지 않고 서버가 토큰을 확인해 내려 준다.
- `.env*`는 커밋·출력하지 않는다. API 키·비밀번호 값을 로그나 답변에 찍지 않는다. 로컬 시험 계정의 비밀번호는 만들어서 `.env.local`에만 적는다.
- 새 의존성은 위 Tech Stack에 적힌 것만 쓴다. 더 필요하면 멈추고 보고한다.
- Next 16은 이전 버전과 다르다. 코드를 쓰기 전에 `node_modules/next/dist/docs/`의 해당 문서를 읽는다(`proxy.ts`, Server Actions, 캐시).
- 코딩 규칙(스펙 8절): `any` 금지, Server Components 기본, 파일 이름 kebab-case, Server Action은 Zod 검증과 `{ok:true,data} | {ok:false,error}` 결과, 문서·주석 한국어.
- 화면은 Surface Ledger의 모양(색·글꼴·간격, `viewer/style.css`)을 유지한다. 새 화면(로그인·목록·설정)도 같은 토큰을 쓰고 한국어/English를 모두 지원한다. WCAG 2.2 AA(보이는 포커스, 접근 가능한 이름, 색만으로 상태 전달 금지, 44px 터치 영역).
- 고치지 않는 것: `generator/legacy/`, `houses/bellara/baseline-model.json`, `houses/bellara/house.json`, `eval/reference/`, `바탕 화면\3D Modeling\...`(읽기만).
- 기존 시험이 계속 통과해야 한다: `generator` 35, `agent-kit` 20, `eval` 10, `runner` 17, `node viewer/check-build.cjs`.
- git init·커밋·push·배포를 하지 않는다. 실제 Supabase·Vercel 프로젝트를 만들거나 건드리지 않는다.
- 콘솔이 cp949다. 파이썬을 돌릴 때 `PYTHONIOENCODING=utf-8`을 설정한다.

## Review Focus

1. 무효화했거나 없는 공유 토큰으로 열면 둘 다 같은 404다(토큰이 있는지 구별되지 않는다). → 작업 7
2. 저장 요청에 조작한 `model`이 들어 있어도 저장된 모델은 `source`에서 다시 만든 것이다. → 작업 5
3. 천장을 바닥보다 낮게 고치는 등 생성기가 거부하는 수정은 알기 쉬운 메시지로 돌아오고 DB는 바뀌지 않는다. → 작업 3, 5
4. 방·항목을 제외하면 물량 요약, 견적서, CSV, 산출 근거 표가 모두 같은 줄을 빼고 합이 서로 맞는다. → 작업 6
5. 금액을 숨긴 공유 화면의 응답(HTML·JSON)에는 단가와 금액이 들어 있지 않다. → 작업 7

## File Structure

```
package.json, next.config.ts, tsconfig.json, eslint.config.mjs, vitest.config.ts, postcss.config.mjs   (작업 1)
proxy.ts                         로그인 쿠키 유무로 /login 보내기                      (작업 2)
.env.example, .gitignore, .vercelignore, vercel.json, CLAUDE.md                        (작업 1)
app/
  layout.tsx, globals.css, styles/tokens.css                                           (작업 1)
  (auth)/login/page.tsx                                                                (작업 2)
  (app)/layout.tsx               머리글(집 목록, 설정, 언어, 로그아웃)                   (작업 2)
  (app)/houses/page.tsx          집 목록                                               (작업 5)
  (app)/houses/[id]/page.tsx     집 화면(뷰어 + 수정 + 저장 + 공유)                     (작업 5, 6, 7)
  (app)/settings/page.tsx        회사 기본 단가·페인트 설정                             (작업 6)
  s/[token]/page.tsx             공유 보기(로그인 없음)                                 (작업 7)
components/
  viewer-host.tsx                뷰어 mount/destroy를 감싼 클라이언트 컴포넌트           (작업 5)
  house-editor.tsx, ceiling-editor.tsx, share-panel.tsx, ui/*                          (작업 5~7)
lib/
  supabase/{client,server,admin,env}.ts, auth/session.ts                               (작업 2)
  actions/{types,auth,houses,shares,settings}.ts                                       (작업 2, 5, 6, 7)
  houses/{estimate,ledger,source-edit}.ts                                              (작업 5, 6)
  generator/client.ts            생성기 서비스 호출                                     (작업 5)
  i18n.ts                        새 화면의 한국어/English 문구                          (작업 2)
api/generate.py                  생성기 서비스(Vercel 파이썬 함수 형태 + 로컬 실행)       (작업 3)
api/tests/test_generate.py                                                             (작업 3)
viewer/                          app.js·quote.js를 mount 모듈로, template.html 분리      (작업 4, 6)
public/viewer/                   뷰어 빌드 산출물(viewer.js, viewer.css). git 제외       (작업 4)
supabase/config.toml, migrations/20261128000000_init.sql, tests/                       (작업 2)
scripts/{dev.mjs,dev-seed.ts,register-house.ts}                                        (작업 1, 2, 5)
tests/*.test.ts(x)               Vitest                                                (작업마다)
```

## 작업 사이의 약속 (인터페이스)

**로컬 주소.** Next `http://localhost:3210`, 생성기 `http://127.0.0.1:8787/api/generate`, Supabase API `http://127.0.0.1:56421`(DB 56422, shadow 56420, pooler 56429, Studio 56423, 메일 56424, analytics 56427. PBC-Quote-cal의 554xx와 겹치지 않게).

**환경변수.** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GENERATOR_URL`, `GENERATOR_SECRET`, `NEXT_PUBLIC_SITE_URL`(공유 링크의 기준 주소, 없으면 요청 주소), `ANTHROPIC_API_KEY`(4단계용, 이번에는 쓰지 않는다), 로컬 시험 계정 `DEV_STAFF_EMAIL`·`DEV_STAFF_PASSWORD`·`DEV_ADMIN_EMAIL`·`DEV_ADMIN_PASSWORD`.

**npm 스크립트(작업 1).** `dev`(생성기와 Next를 함께 띄운다: `node scripts/dev.mjs`), `build`, `typecheck`, `lint`, `test:run`, `build:viewer`(`npm --prefix viewer run build:embed`), `test:py`(파이썬 시험 전부), `verify`(= typecheck → lint → test:run → test:py → build:viewer → build). `predev`·`prebuild`가 `build:viewer`를 돌린다.

**생성기 서비스(작업 3).** `POST /api/generate`, 헤더 `x-fpa-secret: <GENERATOR_SECRET>`, 본문 `{"house": <집 원본>}`(2 MB 이하).
- 200 `{"ok":true,"model":<표시 모델>}`
- 422 `{"ok":false,"error":{"type":"house","message":"..."}}` — 집 원본이 형식에 안 맞거나 생성기가 거부(`HouseError`).
- 401 비밀값 불일치, 413 본문 초과, 400 JSON 아님, 500 `{"ok":false,"error":{"type":"internal","message":"..."}}`(예외 내용은 서버 로그에만).
- 로컬 실행: `python api/generate.py --port 8787`. `GENERATOR_SECRET`이 비어 있으면 시작하지 않는다.

**생성기 클라이언트(작업 5).** `lib/generator/client.ts`: `generateModel(source: unknown): Promise<Result<RenderModel>>`. `server-only`. 422는 `{ok:false,error:{code:'house',message}}`, 그 밖의 실패는 `code:'generator'`.

**DB(작업 2).**
```
user_profiles(id uuid pk → auth.users, email text, display_name text, role text check in ('admin','staff'), is_active boolean)
houses(id uuid pk, title text, locality text, status text check in ('draft','confirmed'),
       source jsonb, model jsonb, estimate jsonb, created_by uuid, updated_by uuid, created_at, updated_at)
house_shares(id uuid pk, house_id uuid → houses on delete cascade, token text unique,
             show_prices boolean default false, revoked_at timestamptz, created_by uuid, created_at)
             -- 집마다 살아 있는(revoked_at is null) 링크는 하나(부분 유일 인덱스)
company_settings(id boolean pk default true check (id), default_rates jsonb, paint jsonb, updated_by, updated_at)
```
RLS: 활성 사용자(`user_profiles.is_active`)만 `houses`·`house_shares`를 읽고 쓴다. `houses` 삭제와 `company_settings` 수정은 admin만. `user_profiles`는 본인 행만 읽는다. anon에는 아무 권한도 주지 않는다.

**세션(작업 2).** `lib/auth/session.ts`: `requireUser(): Promise<{id, email, role}>` — 세션이 없거나 프로필이 비활성이면 `/login`으로 보낸다. Server Action과 페이지는 이것만 쓴다.

**견적 설정(작업 5가 형식을 만들고 작업 6이 채운다).** `lib/houses/estimate.ts`의 Zod 스키마 `Estimate`:
```ts
type Cat = 'walls' | 'ceil' | 'doors' | 'clad' | 'eaves'
type Estimate = {
  rates: Partial<Record<Cat, number | null>>   // AUD/m² (doorMode가 'count'면 doors는 AUD/개)
  doorMode: 'area' | 'count'
  exclude: string[]                            // "층|대상ID|분류" 또는 "*|*|분류"
  coats: Partial<Record<Cat, number>>          // 기본 2
  spread: number                               // m²/L (1회 기준), 기본값은 bellara-3d와 같게
  items: { id: string; name: { ko: string; en: string }; cat: Cat; level: number; area: number; on: boolean; ref?: string }[]
}
```
`items`는 생성기가 아직 만들지 못하는 옵션 항목(발코니 바닥 하부 등)을 면적과 함께 적어 켜고 끄는 줄이다. 면적은 사람이 넣은 값이고 화면에 "수동 입력"으로 표시한다.

**장부 합계(작업 6).** `lib/houses/ledger.ts`: `ledgerTotals(model, estimate, level?): { areas: Record<Cat, number>; litres: Record<Cat, number>; amount: number | null }`. 뷰어(`viewer/`)의 합계와 같은 규칙이다(제외 키 적용, 켜진 `items` 더하기). 뷰어와 이 함수가 어긋나지 않는지 작업 6의 시험이 확인한다.

**뷰어(작업 4).** `viewer/app.js`가 내보내는 것:
```js
mount(root: HTMLElement, model: RenderModel, opts?: {
  view?: { lang?, mode?, floor?, side?, paint?, tab?, cam? },   // 없으면 location.search에서 읽는다
  estimate?: Estimate, editable?: boolean, showPrices?: boolean, // showPrices 기본 true
  persist?: 'local' | 'none',                                    // 'local'이면 지금처럼 localStorage에 단가 저장
  onEstimate?: (e: Estimate) => void, onView?: (v) => void,
  onShare?: (v) => void,                                         // 없으면 지금처럼 현재 주소 + 보기 상태를 복사
}): { destroy(): void; getView(): object; setEstimate(e: Estimate): void }
```
`destroy()`는 WebGL 컨텍스트, ResizeObserver, 예약된 프레임, 이벤트를 모두 정리한다(다시 계산할 때마다 mount를 새로 하기 때문). 빌드: `viewer/` 안에서 `npm run build:embed` → `public/viewer/viewer.js`(ESM, `mount` 내보냄)와 `public/viewer/viewer.css`. 기존 단일 HTML 빌드(`node viewer/build.cjs <model> <out.html>`)와 `check-build.cjs`는 계속 동작한다.

## 작업

- [x] **작업 1 — 뼈대.** 맨 위에 Next.js 앱을 만든다(PBC-Quote-cal의 `package.json`·`tsconfig.json`·`eslint.config.mjs`·`vitest.config.ts`·`next.config.ts`·`vercel.json`을 본으로 삼는다). TS·ESLint·Vitest·Tailwind가 `viewer/ generator/ agent-kit/ eval/ runner/ out/ houses/ docs/ api/ public/viewer/`를 건드리지 않게 제외한다. `app/styles/tokens.css`에 `viewer/style.css`의 색·글꼴·모서리 값을 옮긴다. `scripts/dev.mjs`는 생성기(8787)와 `next dev -p 3210`을 함께 띄우고 함께 끈다. `.gitignore`(`.env*`, `.next`, `node_modules`, `out/`, `public/viewer/`, `runner/state.json`), `.vercelignore`, `.env.example`, 프로젝트 `CLAUDE.md`(실행·시험 명령). 임시 첫 화면 하나.
  - 시험: `npm run typecheck`, `npm run lint`, `npm run test:run`(견본 시험 1개), `npm run build`가 통과한다. `npm run test:py`가 기존 파이썬 시험 82개를 돌린다.
- [x] **작업 2 — DB·로그인.** `supabase/config.toml`(위 포트), 마이그레이션, RLS, `lib/supabase/*`, `lib/auth/session.ts`, `proxy.ts`, 로그인 화면, 로그인 후 레이아웃(머리글·언어 전환·로그아웃), `lib/i18n.ts`, `scripts/dev-seed.ts`(로컬 Supabase에 admin·staff 시험 계정과 `company_settings` 한 줄을 만들고 비밀번호를 `.env.local`에 적는다. 값은 출력하지 않는다).
  - 시험(로컬 Supabase 통합, `supabase/tests` 또는 `tests/rls.test.ts`): anon은 네 테이블 모두 0행·쓰기 거부, 비활성 사용자는 `houses`를 읽지 못함, staff는 `houses`를 만들고 고치지만 지우지 못함, admin은 지움, staff는 `company_settings`를 고치지 못함, 한 집에 살아 있는 공유 링크 두 개는 거부.
  - 시험(Vitest): `proxy`가 쿠키 없는 `/houses`를 `/login`으로 보내고 `/s/abc`와 `/login`은 통과시킨다. `requireUser`가 비활성 프로필을 거부한다.
- [x] **작업 3 — 생성기 서비스.** `api/generate.py`: 위 약속대로. `generator/fpgen`을 `sys.path`에 넣어 `load_house`가 하는 검사와 `generate`를 쓴다(파일이 아니라 dict를 받는 경로가 `fpgen.source`에 없으면 임시 파일 없이 검사 함수를 직접 부른다. `generator/`는 고치지 않는다). Vercel 파이썬 함수 형태(`class handler(BaseHTTPRequestHandler)`)와 로컬 실행(`--port`)을 한 파일에 둔다. Next.js 프로젝트 안에서 `api/*.py` 함수가 배포되는 조건과 `generator/fpgen`을 함수에 포함시키는 설정을 Vercel 공식 문서로 확인해 `docs/stage3-notes.md`에 적는다(배포 자체는 5단계).
  - 시험(`api/tests/test_generate.py`, unittest, 실제로 로컬 포트를 띄운다): Bellara 집 원본 → 200이고 `rows` 합계가 `houses/bellara/baseline-model.json`과 같다. 비밀값 없음·틀림 → 401. 방 직사각형이 겹치는 집 → 422이고 메시지에 방 ID. 천장이 바닥보다 낮은 방 → 422(생성기가 지금 통과시키면 서비스에서 막는다). 2 MB 초과 → 413. JSON 아님 → 400.
- [x] **작업 4 — 뷰어를 mount 모듈로.** `viewer/app.js`·`quote.js`의 맨 위 실행을 `mount()` 안으로 옮기고, `page.html`의 본문을 `viewer/template.html`로 떼어 `mount`가 `root`에 넣는다. `build.cjs`는 `mount(document.body…)`를 부르는 단일 HTML을 지금과 같은 모양으로 만든다. `build:embed`를 추가한다. `opts`는 위 약속대로(`estimate`의 `rates`만 이번 작업에서 쓰고, `exclude`·`items`·`coats`·`doorMode`는 작업 6이 쓴다. `showPrices:false`면 단가 입력·금액·소계를 그리지 않고 CSV에서도 뺀다).
  - 시험: `node viewer/check-build.cjs` 통과. 헤드리스 브라우저(gstack browse)로 단일 HTML과 `public/viewer/`를 쓰는 견본 HTML을 열어 제목, 합계 1,013.3 m²(Bellara 원본), 탭 전환, 언어 전환, `mount → destroy`를 20번 되풀이한 뒤에도 3D가 그려지는지, 콘솔 오류가 없는지 확인한다. `showPrices:false`일 때 문서에 `$`·`AUD` 글자가 없는지 확인한다.
- [x] **작업 5 — 집 저장·목록·열기.** `lib/generator/client.ts`, `lib/houses/estimate.ts`, `lib/actions/houses.ts`(`listHouses`, `getHouse`, `createHouse(source)`, `previewModel(source)`, `saveHouse(id, {source, estimate, status})`), 목록 화면, 집 화면(`viewer-host.tsx`로 뷰어를 올리고 "초안/확인 완료" 표시와 저장 버튼), `scripts/register-house.ts`(`npm run register-house -- <house.json> [--confirmed]`: 집 원본 파일을 생성해 저장한다). Bellara는 `eval/reference/bellara-house.json`(1층 렌더 도장 결정 반영)으로 등록한다.
  - 시험(Vitest, Supabase·생성기는 가짜): `saveHouse`가 보낸 `model`을 무시하고 `generateModel(source)`의 결과를 저장한다(Review Focus 2). 생성기가 `house` 오류를 주면 `{ok:false}`를 돌려주고 update를 부르지 않는다(Review Focus 3). 로그인하지 않으면 모든 action이 거부된다. `Estimate` 스키마가 음수 단가·모르는 분류를 거부한다.
- [x] **작업 6 — 수정 기능.** (a) 방별·항목별 도장 포함/제외, (b) 옵션 항목(`estimate.items` 켜고 끄기, 현관문·차고문은 장부에 줄이 있으면 같은 방식), (c) 도장 횟수·도포율과 페인트 양(L), (d) 문짝 산정 방식(면적/개수), (e) 천장고 수정 → `previewModel` → 뷰어 다시 올리기 → 저장, (f) 회사 기본 단가(설정 화면, 새 집의 `estimate.rates` 기본값). (a)~(d)는 뷰어 안(`viewer/quote.js`와 물량 요약)에서 `estimate`를 고치고 `onEstimate`로 알린다. bellara-3d(`바탕 화면\3D Modeling\4 Bellara Ave\app.js`)의 동작과 기본값을 읽고 옮긴다. 천장고는 평천장(`ceiling.rl`)만 고칠 수 있고 지붕을 따르는 천장은 "지붕을 따름"으로 표시한다.
  - 시험: `ledgerTotals`가 제외 키와 켜진 `items`를 반영한다. Bellara 모델에서 방 하나를 제외했을 때 `ledgerTotals`의 분류별 합 = 남은 장부 줄의 합이고, 헤드리스 브라우저에서 읽은 물량 요약·견적서·산출 근거(실별 표의 벽 합 + 외부 표)의 합과 0.05 m² 안에서 같다(Review Focus 4). 페인트 양 = 면적 × 횟수 ÷ 도포율. `source-edit`가 평천장 방의 `ceiling.rl`만 바꾸고 다른 키는 그대로 둔다.
- [x] **작업 7 — 공유 링크.** `lib/actions/shares.ts`(`createShare`, `revokeShare`, `reissueShare`, `setSharePrices`), 집 화면의 공유 패널(링크 복사, 끄기, 새로 발급, 금액 표시 켜기), `app/s/[token]/page.tsx`(서버가 service role로 토큰을 확인하고 `model`과, `show_prices`일 때만 단가를 내려 준다. `editable:false`). 토큰은 `crypto.randomBytes(32)`의 base64url. 보기 상태는 주소의 쿼리(`lang, mode, floor, side, paint, tab, cam`)로 주고받는다. 공유 화면의 "뷰 공유"는 지금 주소에 보기 상태를 붙여 복사한다. `robots` noindex.
  - 시험: 없는 토큰과 무효화한 토큰이 같은 404(Review Focus 1). `show_prices=false`인 공유 화면의 HTML과 직렬화된 props에 단가·금액이 없다(Review Focus 5). 새로 발급하면 이전 토큰은 404. 공유 화면에서 `source`(집 원본)는 내려가지 않는다.
- [x] **작업 8 — 전체 검증.** `npm run verify`. 로컬에서 끝났다는 기준을 실제 화면으로 따라간다: 로그인 → Bellara 열기 → 천장고 수정 → 다시 계산 → 저장 → 공유 링크 만들기 → 로그아웃 상태로 공유 링크 열기. 화면 폭 390·768·1280, 키보드 이동과 포커스, 한국어/English, 콘솔 오류. 결과와 확인하지 못한 것을 `docs/stage3-report.md`에 쓴다.

작업 1·3·4는 서로 다른 파일만 만지므로 동시에 한다. 작업 2는 1 다음, 작업 5는 2·3·4 다음, 작업 6과 7은 5 다음(같은 집 화면을 만지므로 6 → 7 순서), 작업 8은 마지막이다.

## 결과 (2026-11-28)

작업 1~8을 마쳤다. 끝났다는 기준은 로컬 앱과 Supabase 개발용 프로젝트로 확인했다. 자세한 내용은 `docs/stage3-report.md`.

계획에서 바뀐 것
- DB는 로컬 Docker가 아니라 Supabase 개발용 프로젝트 `Floor Plan Auto (dev)`(ref `yacuptcsmbkwaintubyo`)다. 사용자가 골랐다.
- service role 키를 쓰지 않는다. 공유 화면은 DB 함수 `public.get_shared_house`(`supabase/migrations/20261128010000_share_rpc.sql`)를 공개 키로 부른다. 위 "작업 사이의 약속"과 작업 7의 "service role로 토큰을 확인" 설명은 이것으로 대체됐다.
- proxy는 쿠키 유무만 보지 않고 세션을 갱신한다(`lib/supabase/proxy.ts`).
- Next 16.4.6(보안 수정).
- 뷰어 옵션에 `chrome`과 `setView`가 더해졌고, 뷰어가 모델 글자를 이스케이프한다.
- `scripts/dev-seed`·`register-house`는 `.ts`가 아니라 `.mjs`다. 시험 계정은 `dev-seed`가 아니라 SQL로 만들었다(service role 키가 없어서).
