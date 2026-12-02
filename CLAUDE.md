# CLAUDE.md — Floor Plan Auto

도면 PDF에서 집의 3D 모델과 도장 면적(크기·높이·도장 면)을 만드는 사내 웹앱이다.
견적·단가·금액 기능은 2026-12-02에 `main`에서 빼고 `Calculate` 브랜치(기준 커밋 `f56ce0c`)에 보관했다. `main`에 다시 넣지 않는다. DB의 견적 칸(`houses.estimate`의 단가, `company_settings`, `house_shares.show_prices`)은 그 브랜치가 쓰므로 지우지 않는다.
설계: `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md`, 3단계 계획: `docs/superpowers/plans/2026-11-28-stage3-webapp-skeleton.md`.

## 기술 구성

- Next.js 16.4.6(App Router) · React 19.2.4 · TypeScript 5(strict) · Tailwind 4 · Zod 4 · Vitest 4 · ESLint 9
- Supabase(`@supabase/ssr`, `@supabase/supabase-js`, `supabase` CLI). 로컬 Supabase는 Docker, API 포트 56421
- 파이썬 생성기 서비스(`api/generate.py`, 표준 라이브러리)가 집 원본으로 표시 모델을 만든다. 수량 계산은 생성기 한 곳에서만 한다.
- 화면은 `viewer/`를 `mount()` 모듈로 빌드해(`public/viewer/`) 그대로 쓴다.
- Next 16은 이전 버전과 다르다. 코드를 쓰기 전에 `node_modules/next/dist/docs/`를 읽는다. `next lint`는 없고 `eslint`를 직접 쓴다.

## 폴더

| 폴더 | 내용 |
|---|---|
| `app/` | Next 화면. 토큰은 `app/styles/tokens.css` 한 곳(값은 `viewer/style.css`에서 옮김) |
| `lib/`, `components/` | 서버 로직·컴포넌트(작업 2부터) |
| `tests/` | Vitest 시험 |
| `scripts/` | `dev.mjs`(생성기+Next 함께 실행), `test-py.mjs`(파이썬 시험 전부) |
| `api/` | 파이썬 생성기 서비스와 시험 |
| `viewer/` | 3D 뷰어(별도 `package.json`, three·esbuild) |
| `generator/` | 파이썬 생성기 `fpgen`. `generator/legacy/`는 고치지 않는다 |
| `agent-kit/`, `eval/`, `runner/` | 도면 분석 도구·판정·실행기 |
| `houses/` | 집 원본과 기준 모델(Bellara 기준 파일은 고치지 않는다) |
| `reference/` | 원본 사이트 소스(bellara-3d, Surface Ledger). 읽기 전용 참고. `reference/README.md` |
| `out/`, `public/viewer/` | 산출물(git 제외) |

TS·ESLint·Vitest·Tailwind는 앱 폴더만 본다(`viewer/ generator/ agent-kit/ eval/ runner/ out/ houses/ docs/ api/ public/viewer/ reference/` 제외).

## 실행·시험

```
npm install                 # npm 10(Node 22)에서 오류가 나면: npx npm@11 install
npm --prefix viewer install # 뷰어 빌드 의존성
cp .env.example .env.local  # 값 채우기
npm run dev                 # 생성기 http://127.0.0.1:8787 + Next http://localhost:3210
# 가짜 분석: .env.local에 FPA_ANALYSIS_FAKE=1을 두고 npm run dev(Anthropic을 부르지 않음, 고정 자료 tests/fixtures/analysis)
npm run typecheck
npm run lint
npm run test:run            # Vitest(RLS 통합 시험은 Supabase 주소·계정 값이 없으면 건너뛴다)
npm run test:rls            # RLS 통합 시험만(.env.local의 Supabase 주소·공개 키와 DEV_STAFF_*·DEV_ADMIN_* 계정. service role 없이 돈다. 비활성 사용자 시험만 FPA_TEST_SERVICE_ROLE_KEY가 있을 때)
npm run seed:dev            # 개발용 Supabase에 admin·staff 시험 계정. 원격이면 -- --allow-remote
npm run register-house -- <house.json> [--confirmed] [--replace] [--estimate <estimate.json>]  # 집 등록(DEV_ADMIN_* 로그인, RLS). 같은 meta.id가 있으면 --replace로 고친다. --estimate 파일은 도장 제외(exclude)·옵션 항목(items)만 쓴다. --replace와 함께 쓰면 옵션 항목만 바꾼다
npm run analysis:collect -- <세션 ID> [--name <파일 이름>]  # 이미 끝난 실제 분석 세션에서 결과만 받아 집을 만든다(개발용, 실제 API를 부른다)
npm run test:py             # 파이썬 시험 전부(generator·agent-kit·eval·runner·api)
npm run build               # prebuild가 build:viewer를 먼저 돌린다
npm run verify              # typecheck → lint → test:run → test:py → build(build:viewer 포함)
```

## 배포

- 실제 주소: https://pbc-floor-plan-auto.vercel.app (Vercel 팀 `PBC`(`jimee-s-projects`), 프로젝트 `pbc-floor-plan-auto`, 함수 지역 `syd1`). 2026-12-02 첫 배포.
- GitHub 저장소 `pbcjimee-jimee/pbc-floor-plan-auto`와 연결돼 있다(2026-12-02, 운영 브랜치 `main`). `main`에 push하면 운영 주소로, 다른 브랜치에 push하면 Preview로 배포된다. 그래서 `main`에 push하는 것은 곧 운영 배포다.
- 손으로 올릴 때: `vercel deploy --prod --yes < /dev/null`(커밋하지 않은 작업 폴더를 그대로 올린다. `< /dev/null`이 없으면 CLI가 입력을 기다리며 멈출 수 있다).
- 한 프로젝트에 Next.js와 파이썬 함수가 함께 올라간다. `api/generate.py`가 `/api/generate`로 열리고(`vercel.json`의 `functions`, 파이썬 버전은 `.python-version`), `proxy.ts`의 matcher는 `api/`를 건드리지 않는다. Next 쪽에 `app/api` 라우트를 만들지 않는다.
- Vercel 환경변수(Production·Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `GENERATOR_SECRET`. `GENERATOR_URL`은 넣지 않는다(없으면 `VERCEL_PROJECT_PRODUCTION_URL`의 `/api/generate`를 부른다). `ANTHROPIC_API_KEY`는 사용자가 직접 넣는다(Production만). 없으면 새 도면 분석만 꺼져 있다.
- `.vercelignore`는 맨 위 폴더를 `/이름/`으로 적는다. `/` 없이 `houses/`라고 쓰면 `lib/houses`·`app/houses`까지 빠져 빌드가 깨진다.
- 분석 때 서버가 읽는 파일(`agent-kit/`, `docs/house-format.md`, `generator/fpgen/*.py`)은 `next.config.ts`의 `outputFileTracingIncludes`로 묶음에 넣는다. `agent-kit/agent.json`의 `uploads`를 바꾸면 여기도 맞춘다.
- `vercel link`는 `.gitignore` 끝에 `.vercel`·`.env*`를 덧붙이고(`!.env.example`이 무력해진다. 지운다) `.env.local`에 `VERCEL_OIDC_TOKEN`을 적는다.

## 규칙

- `any` 금지, Server Components 기본, 파일 이름 kebab-case, Server Action은 Zod 검증과 `{ok:true,data} | {ok:false,error}` 결과. 문서·주석은 한국어, 파일은 UTF-8.
- 새 화면은 한국어/English를 모두 지원하고 WCAG 2.2 AA를 지킨다.
- `.env*`는 커밋·출력하지 않는다. `viewer/.env`에는 API 키가 있으니 열거나 옮기지 않는다. service role 키는 서버 전용.
- 콘솔이 cp949이므로 파이썬은 `PYTHONIOENCODING=utf-8`로 돌린다.

## 사용자 승인이 필요한 일

프로덕션 DB 적용, Vercel 환경변수·도메인 변경, 데이터 영구 삭제, push·배포, 새 의존성 추가.
Supabase 프로젝트는 `Floor Plan Auto (dev)`(ref `yacuptcsmbkwaintubyo`)만 쓴다. 다른 Supabase 프로젝트(다른 앱의 운영 DB 포함)는 건드리지 않는다.
이름은 dev지만 2026-12-02부터 **실제 사이트의 DB이기도 하다**(무료 플랜은 프로젝트가 2개까지라 운영용을 따로 만들지 못했고, 사용자가 이 DB를 그대로 쓰기로 정했다). 이 PC의 `.env.local`도 같은 DB를 가리키므로 `npm run dev`·`seed:dev`·`register-house`·`test:rls`가 쓰고 지우는 자료는 실제 사이트에 그대로 보인다. 스키마 변경(마이그레이션)은 운영 DB 적용이므로 승인을 받는다. 무료 플랜이라 1주일쯤 쓰지 않으면 일시정지될 수 있다(Supabase 대시보드에서 다시 켠다).
