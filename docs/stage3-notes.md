# 3단계 메모: 생성기 서비스의 Vercel 배포 조건

> **2026-12-02 실제 배포로 확인한 결과(아래 [추정]·[확인하지 못함]을 대신한다).** 대안 A가 그대로 된다.
> - Next.js 프로젝트 맨 위의 `api/generate.py`는 설정 없이 파이썬 함수로 함께 배포되고 `/api/generate`로 응답한다(`syd1`, 파이썬 3.14, `.python-version`으로 고정).
> - `vercel.json`의 `functions["api/generate.py"]`(`maxDuration`, `excludeFiles`)가 프레임워크가 Next.js여도 받아들여진다. `generator/fpgen`은 `includeFiles` 없이도 함수에 들어간다(파이썬 함수는 프로젝트 파일을 모두 넣는다).
> - Bellara 집으로 부른 결과가 로컬 생성기와 같다(174행, 분류별 합계 일치, 응답 410 KB, 0.7초).
> - 문서에 없던 함정 둘: (1) Next의 `proxy.ts`가 `/api/generate`도 가로채 `/login`으로 보낸다 → matcher에서 `api/`를 뺐다. (2) `.vercelignore`의 `houses/`가 `lib/houses`·`app/houses`까지 뺀다 → `/houses/`처럼 맨 위만 가리키게 적는다.
> - 서버끼리 부르는 주소는 운영 도메인이다(배포마다 붙는 주소와 Preview 주소는 Vercel 로그인으로 막힌다). `lib/generator/client.ts`가 `VERCEL_PROJECT_PRODUCTION_URL`로 만든다.

확인한 날: 2026-11-28. 이번 단계는 배포하지 않는다(`vercel link`·배포 안 함). 설계가 막다른 길이 아닌지만 문서로 확인했다.
표시: **[문서]** 공식 문서에 적혀 있음, **[추정]** 문서에서 직접 확인하지 못한 판단, **[확인하지 못함]** 문서를 찾지 못함.

## 결론

1. **되는지**: 파일 기반 파이썬 함수(`api/*.py`, `class handler(BaseHTTPRequestHandler)`)는 Vercel이 지금도 지원하지만, 문서는 "파이썬 백엔드를 다른 프레임워크(Next.js)와 함께 돌리려면 Services를 쓰라"고 안내한다. Next.js 프로젝트 맨 위의 `api/generate.py`가 설정 없이 함께 배포되는지는 문서로 확인하지 못했다. 막다른 길은 아니다: 안 되면 Services(베타) 또는 별도 Vercel 프로젝트로 옮기면 되고, `api/generate.py`는 표준 HTTP 약속만 쓰므로 거의 그대로 옮겨진다.
2. **필요한 설정**: `vercel.json`의 `functions["api/generate.py"]`에 `includeFiles: "generator/fpgen/**"`, 시험 폴더 제외(`excludeFiles` 또는 `.vercelignore`에 `api/tests`), 파이썬 버전 고정(`.python-version` 또는 `pyproject.toml`, 3.12~3.14), 환경변수 `GENERATOR_SECRET`. Services로 가면 `functions`는 서비스 안으로 옮기고 `rewrites`로 `/api/generate`를 파이썬 서비스에 보내거나, 바인딩으로 비공개로 둔다.
3. **남은 위험**: (a) Next.js + 맨 위 `api/*.py` 동시 배포가 문서로 보장되지 않음(5단계에서 미리보기 배포로 먼저 확인), (b) `api/tests/test_generate.py`도 함수로 잡혀 빌드가 깨질 수 있음, (c) Services는 베타이고 서비스 루트 밖 폴더(`generator/`)를 가져올 수 있는지, 파일 기반 handler를 받는지 문서에 없음, (d) 로컬은 3.14로만 시험했고 Vercel 기본은 3.12.

## 1. Next.js 프로젝트 안의 맨 위 `api/*.py`

- **[문서]** 파일 기반 파이썬 함수는 "existing projects"를 위한 방식으로 계속 지원된다. 프레임워크 프리셋이 없으면 `/api` 안의 `.py` 파일마다 함수 하나가 되고 파일 경로로 서비스된다(`api/users.py` → `/api/users`). 파일에는 `app`, `application`, 또는 `BaseHTTPRequestHandler`를 상속한 `handler` 중 하나가 있어야 한다. — https://vercel.com/docs/functions/runtimes/python/api-directory (last_updated 2026-08-12)
- **[문서]** 같은 문서: "To run a Python backend alongside another framework, use Services." 파이썬 프레임워크 프리셋(FastAPI 등)이 감지되면 그 앱이 모든 요청을 받고 `/api` 파일은 따로 함수가 되지 않는다. → 우리는 파이썬 의존성 파일을 두지 않으므로 파이썬 프리셋이 잡힐 일은 없다 **[추정]**.
- **[문서]** `vercel.json`의 `functions` 키는 `api/` 아래 함수 파일을 glob으로 가리킨다(`api/*.js`, `api/test.js` 예). `api` 접두사가 없는 glob은 허용되지 않는다. `includeFiles`/`excludeFiles`는 "Not supported in Next.js"(Next 라우트에는 `outputFileTracingIncludes`를 쓰라)지만, 런타임 문서는 "Other frameworks and the `api` directory: Use `includeFiles`"라고 적는다. — https://vercel.com/docs/project-configuration/vercel-json (last_updated 2026-08-14), https://vercel.com/docs/functions/runtimes (last_updated 2026-08-12)
- **[확인하지 못함]** 프레임워크가 Next.js인 프로젝트에서 맨 위 `api/*.py`가 Next 빌드와 함께 함수로 만들어진다는 명시적인 문장. (예전부터 그렇게 동작한다고 알려져 있으나 **[추정]**이며, 지금 문서는 Services 쪽으로 안내한다.)
- **[확인하지 못함]** 맨 위 `api/generate.py`와 Next의 `app/api/generate/route.ts`가 같은 경로일 때 어느 쪽이 이기는지. 지금 계획(`lib/generator/client.ts`가 서버에서 호출)에는 `app/api/*` 라우트가 없으므로 겹치지 않게 유지하면 된다. Next 쪽에 `app/api/generate`를 만들지 않는다.

필요해 보이는 설정(5단계에서 미리보기 배포로 확인할 것) **[추정]**:

```json
{
  "functions": {
    "api/generate.py": {
      "includeFiles": "generator/fpgen/**",
      "excludeFiles": "{api/tests/**,generator/tests/**,generator/legacy/**,**/__pycache__/**}",
      "maxDuration": 30
    }
  }
}
```

`.vercelignore`에 `api/tests/`를 넣는 편이 더 확실하다(`api/tests/test_generate.py`가 별도 함수로 잡혀 `handler`가 없다는 빌드 오류를 낼 수 있음 **[추정]**). `.vercelignore`·`vercel.json`은 작업 1의 파일이라 이번에 고치지 않았다.

## 2. `generator/fpgen` 포함, 파이썬 버전, 크기·시간

- **[문서]** "By default, Python Vercel Functions include all files from your project that are reachable at build time. There is no automatic tree-shaking for Python." 필요 없는 파일은 `functions[...].excludeFiles`로 뺀다. — https://vercel.com/docs/functions/runtimes/python (last_updated 2026-08-12)
- **[문서]** 추적이 놓치는 파일은 `api` 디렉터리 함수의 경우 `vercel.json`의 `includeFiles`로 넣는다. — https://vercel.com/docs/functions/runtimes
- **[문서]** 상대 경로 `open()`의 기준은 프로젝트 루트다(파일이 있는 폴더가 아님). `api/generate.py`는 `__file__` 기준 `../generator`를 `sys.path`에 넣으므로 이 차이와 무관하고, 필요하면 `FPGEN_PATH`로 바꿀 수 있다.
- **[추정]** `fpgen`은 `sys.path` 조작으로 불러오므로 정적 추적으로 잡히지 않을 수 있다. 그래서 `includeFiles: "generator/fpgen/**"`를 명시하는 것이 안전하다.
- **[문서]** 파이썬 버전: 3.12(기본), 3.13, 3.14. `pyproject.toml`, `.python-version`, `Pipfile.lock`으로 정한다. 정하지 않거나 지원하지 않으면 기본값. — https://vercel.com/docs/functions/runtimes/python
- 로컬 시험은 3.14.3으로만 돌렸다. `api/generate.py`와 `generator/fpgen/*.py`가 3.12 문법으로 파싱되는지만 `ast.parse(feature_version=(3,12))`로 확인했다(실제 3.12 실행은 하지 않음).
- **[문서]** 한도(Fluid compute): 번들 500 MB(파이썬, 압축 전), 메모리 Hobby 2 GB·Pro 4 GB, 최대 실행 시간 기본 300초(Hobby 최대 300초, Pro 최대 800초), **요청 본문 4.5 MB**(413 `FUNCTION_PAYLOAD_TOO_LARGE`), **응답 본문 4.5 MB**(스트리밍 제외). Hobby는 프레임워크 없이 쓰는 함수가 배포당 12개까지. — https://vercel.com/docs/functions/limitations (last_updated 2026-08-24), https://vercel.com/docs/functions/runtimes
- 우리 값: 요청 한도 2 MB(서비스가 먼저 413), Bellara 요청 약 27 KB, 응답 약 410 KB, 로컬 생성 시간 약 0.2초. 한도까지 여유가 크다. 집이 커져 응답이 4.5 MB에 가까워지면 문제가 된다 **[추정]**.

## 3. 안 될 때의 대안

| 대안 | 문서로 확인한 것 | 장점 | 단점 |
| --- | --- | --- | --- |
| A. 지금 설계(같은 프로젝트, 맨 위 `api/generate.py`) | 파일 기반 함수·`includeFiles` 지원 [문서]. Next와 함께 배포되는지는 [확인하지 못함] | 설정 최소, 한 배포·한 도메인, `GENERATOR_URL`이 같은 사이트 | 문서가 권장하는 방식이 아님. 함수가 공개 주소로 열림(비밀값 헤더로만 막음) |
| B. Services(같은 프로젝트, 베타) | `services`로 Next 서비스와 파이썬 서비스를 함께 빌드, 맨 위 `rewrites`로 공개 경로 연결, 바인딩으로 비공개 호출(대상 URL을 환경변수로 주입) [문서: https://vercel.com/docs/services (2026-08-10), /docs/services/routing, /docs/services/bindings (2026-07-15), /docs/services/config-reference (2026-06-30), KB https://vercel.com/kb/guide/vercel-services] | 공식 권장. 바인딩이면 생성기가 인터넷에 공개되지 않음. 프리뷰 배포끼리 자동 연결 | 베타. `services`가 있으면 맨 위 `functions`·`framework`·`buildCommand` 등을 서비스 안으로 옮겨야 함 [문서]. 서비스 루트 밖(`generator/`)을 import할 수 있는지, 파일 기반 `handler`를 받는지(예시는 ASGI `main:app`)는 [확인하지 못함]. 바인딩은 인증을 하지 않으므로 비밀값 검사는 계속 필요 [문서] |
| C. 별도 Vercel 프로젝트(같은 저장소, 루트 디렉터리 다르게) | 프로젝트마다 루트 디렉터리 설정, 루트 밖 소스 사용 옵션(`sourceFilesOutsideRootDirectory`)이 REST API에 있음 [문서: https://vercel.com/docs/rest-api/deployments/create-a-new-deployment]. 세부 동작은 [확인하지 못함] | Next 프로젝트와 완전히 분리, 각자 배포·로그 | 프로젝트 둘 관리, 환경변수 두 곳, 프리뷰끼리 주소를 맞춰야 함, 공개 주소 |
| D. 생성기를 Next 쪽 Node에서 돌리기 | — | 배포 하나 | 수량 계산을 두 언어로 갖게 되어 Global Constraints("수량 계산은 생성기 한 곳에서만") 위반. 채택하지 않는다 |

B로 옮길 때 필요한 변경 **[추정]**: `api/generate.py`의 `handler`를 그대로 쓰지 못하면 같은 파일에 WSGI `app`(표준 라이브러리 `wsgiref` 수준의 얇은 함수)을 추가해 `build_model`을 재사용한다. 생성 논리(`build_model`)와 HTTP 처리 부분이 나뉘어 있어 옮기기 쉽다.

## 5단계에서 먼저 할 확인

1. 미리보기 배포에서 `POST /api/generate`가 파이썬 함수로 응답하는지(Next 404가 아닌지), `fpgen` import가 되는지.
2. 빌드 로그에 `api/tests/...`가 함수로 잡히지 않는지.
3. `VERCEL_ANALYZE_BUILD_OUTPUT=1`로 함수 크기와 포함 파일 확인.
4. 안 되면 B(Services)로 전환하고 위 표의 [확인하지 못함] 항목을 미리보기로 확인.
