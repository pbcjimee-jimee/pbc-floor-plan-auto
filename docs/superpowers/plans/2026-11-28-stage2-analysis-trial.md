# 2단계: 자동 분석 시험 Implementation Plan

**Goal:** Claude 에이전트가 도면 PDF에서 집 원본(`house.json`)을 만들게 하는 데 필요한 도구·안내서·실행기·평가 스크립트를 만들고, Bellara PDF로 돌려 정확도·시간·비용을 잰다.

**Architecture:** 에이전트는 Anthropic Managed Agents 세션의 작업공간에서 도면 도구(PyMuPDF)로 PDF를 읽고, 1단계 생성기(`generator/fpgen`)로 집 원본을 검산하며 고친다. 실행기가 PDF와 도구 묶음을 올리고 세션을 돌린 뒤 산출물을 내려받는다. 평가 스크립트가 산출물을 정답 집 원본과 비교한다.

**Tech Stack:** Python 3.14 표준 라이브러리, PyMuPDF 1.27(설치돼 있음), `anthropic` SDK(실행기만 사용, 아직 설치 안 됨), 시험은 `unittest`.

**Spec:** `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md` (4.3절, 6절, 7절)

## Global Constraints

- 유료 API 호출은 사용자가 금액 상한을 확인한 뒤에만 한다. 이 계획의 작업 A~C는 API를 한 번도 부르지 않는다.
- 새 패키지를 설치하지 않는다. `anthropic` SDK가 필요한 코드는 SDK 없이도 시험이 돌게(가짜 클라이언트) 짠다.
- 고객 도면 PDF(`C:\Users\kjm12\Downloads\4 Bellara Ave NN- CC arch set issue 3.pdf`)는 읽기만 하고 저장소에 복사하지 않는다. 그 파일이 없어도 시험이 통과해야 한다(있을 때만 도는 시험은 건너뛰기 처리).
- 수량 계산은 `generator/fpgen` 한 곳에서만 한다. 다른 곳에 면적 계산식을 다시 쓰지 않는다.
- `generator/`, `viewer/`, `houses/`, 기존 `docs/`는 고치지 않는다(읽기만).
- 문서와 주석은 한국어, 파일은 UTF-8. 이 PC 콘솔은 cp949라 파이썬 출력에는 `PYTHONIOENCODING=utf-8`이 필요하다.
- 커밋·git init을 하지 않는다.
- 통과 기준(스펙 6절): 내벽 합계와 천장 합계 각각 ±3%, 방의 80% 이상이 방별 벽 면적 ±8%, 창·문 개수 일치, 클래딩 4면 합계 ±5%.

## File Structure

```
agent-kit/                     에이전트 작업공간에 올리는 묶음
  tools/fp_sheets.py           장 목록과 종류 추정            (작업 A)
  tools/fp_extract.py          선·글자 추출, 그리드선 찾기     (작업 A)
  tools/fp_render.py           좌표 격자를 겹친 확대 이미지    (작업 A)
  tools/fp_validate.py         집 원본 검증과 장부 요약        (작업 B)
  tests/test_drawing_tools.py                                 (작업 A)
  tests/test_validate.py                                      (작업 B)
  GUIDE.md                     에이전트 작업 안내서            (작업 C)
  RUBRIC.md                    완료 기준(루브릭)               (작업 C)
eval/
  compare_house.py             후보 집 원본과 정답 비교        (작업 B)
  tests/test_compare.py
runner/
  run_analysis.py              세션 실행: 올리기 → 세션 → 내려받기  (작업 C)
  config.py                    모델·환경·예산 기본값
  tests/test_runner.py
```

## 작업 사이의 약속 (인터페이스)

**도면 도구 (작업 A가 만들고, 작업 C의 안내서가 설명한다)**
- `python fp_sheets.py <pdf> [--json <out>]` — 페이지마다 `{page(1부터), width, height, title_text, kind, confidence, segments}`. `kind`는 `plan | elevation | section | schedule | site | roof | cover | other`.
- `python fp_extract.py <pdf> --page N [--clip x0,y0,x1,y1] [--min-width W] [--gridlines] --out <json>` — `{page, size, segments:{H:[[y,x0,x1,w]], V:[[x,y0,y1,w]], other:[[x0,y0,x1,y1,w]]}, texts:[{bbox,text}], lineweights:{굵기:개수}}`. 좌표 단위는 PDF pt. `--gridlines`는 긴 수평·수직선 후보 `{V:[[x,총길이]], H:[[y,총길이]]}`를 함께 낸다.
- `python fp_render.py <pdf> --page N [--clip ...] [--zoom Z] [--grid STEP] [--origin ox,oy --upm K] [--rl-ref y,rl] --out <png>` — 격자와 좌표 라벨을 겹친 PNG. `--origin`·`--upm`을 주면 라벨이 모델 좌표(m)로, `--rl-ref`를 주면 세로축이 RL(m)로 표시된다. 긴 변은 기본 1600px 이하.

**검증 도구 (작업 B가 만들고, 작업 C의 안내서·루브릭이 쓴다)**
- `python fp_validate.py <house.json> [--json]` — `fpgen`으로 검사·생성한다. 종료 코드 0이면 통과. 출력: 오류 목록, 층별 방 목록과 천장 면적·도장 벽 면적, 종류별 개구부 개수, 분류별 합계, 장부 점검 결과. 생성기는 `FPGEN_PATH` 환경변수 또는 `../../generator`에서 찾는다.

**평가 (작업 B)**
- `python eval/compare_house.py --candidate <house.json> --reference <house.json> [--json <out>] [--offset dx,dz]` — 분류별 합계와 % 차이, 층별, 클래딩 면별, 방 짝짓기(같은 층에서 방 영역 겹침 50% 이상)와 방별 차이, 창·문 개수, 통과 기준별 판정과 최종 판정. 종료 코드 0은 통과, 2는 기준 미달, 1은 오류.

**실행기 (작업 C)**
- `python runner/run_analysis.py --pdf <pdf> --out <dir> [--budget-usd N] [--max-iterations N] [--dry-run]` — `--dry-run`은 API를 부르지 않고 올릴 파일 목록, 세션 설정, 루브릭을 출력한다. 실제 실행은 `<dir>`에 `house.json`, `review.json`, `sheets/`, `log.md`, `usage.json`(토큰·시간·비용)을 남긴다.
- 작업공간 경로: 업로드는 `/mnt/session/uploads/` 아래, 산출물은 `/mnt/session/outputs/` 아래.

## 작업

- [x] **작업 A — 도면 도구.** 지시서: `docs/superpowers/plans/stage2/w1-drawing-tools.md`
- [x] **작업 B — 검증 도구와 평가 스크립트.** 지시서: `docs/superpowers/plans/stage2/w2-validate-eval.md`
- [x] **작업 C — 안내서, 루브릭, 실행기.** 지시서: `docs/superpowers/plans/stage2/w3-guide-runner.md`
- [x] **작업 D — 유료 실행 (사용자 확인 후).** API 키, `anthropic` SDK 설치 승인, 금액 상한을 확인받는다. 첫 1회로 비용·시간을 재고, 이후 3회 판정.
- [x] **작업 E — 보고서.** 정확도(평가 결과), 시간, 비용, 계속할지 판단을 `docs/stage2-report.md`에 쓴다.

A·B·C는 서로 다른 파일만 맡아 동시에 진행한다. D·E는 A~C 결과를 검증한 뒤 한다.

---

## 진행 기록 (2026-11-28)

작업 A~C를 Orca의 Claude 워커 세 개로 동시에 진행해 마쳤다(Run `run_cdfaa5d0a472`). 조정자가 각 결과의 시험을 다시 돌려 확인했다.

- 작업 A: 도면 도구 3종, 시험 13개 통과. Bellara PDF 15장을 모두 맞게 분류한다. 계획에 더한 것: `--fills`, `--layer`(PDF에 CAD 레이어 이름이 있을 때), `--max-px`. 선분이 2만 개를 넘으면 `segments`를 생략한다.
- 작업 B: `fp_validate.py`, `eval/compare_house.py`, 시험 15개 통과. 문 개수는 현관문·가라지 도어를 포함해 센다. 사용법 오류의 종료 코드는 1이다.
- 작업 C: `GUIDE.md`(268줄), `RUBRIC.md`(기준 9개), 실행기, 시험 15개 통과. 실제 PDF로 `--dry-run` 확인(파일 16개, 7.28 MB). 올릴 때 `house-format.md`에서 Bellara 예시 11곳을 지운 사본을 쓴다(정답 누출 방지).

유료 실행 전에 확인할 것
- 실행기에서 문서로 확인하지 못하고 추정으로 짠 부분: 산출물 파일 목록 조회 방식과 파일 이름 형태, 세션 사용량의 토큰 필드 이름, 캐시 쓰기 단가. 첫 실행 전에 공식 문서로 확인하고, 첫 실행에서 실제 응답과 대조한다.
- 도구 권한 정책이 `auto`다. 첫 실행에서 거부된 도구 호출 수(`usage.json`의 `denied_tool_calls`)를 보고 `always_allow`로 바꿀지 정한다.
- `anthropic` SDK 설치(사용자 승인 필요), `ANTHROPIC_API_KEY` 환경변수, 금액 상한 확인.

## 작업 D 준비 기록 (2026-11-28)

- `anthropic` SDK 2.14.0 설치. API 키는 `viewer/.env`에 있다(사용자가 저장). 실행기에 `--env-file`을 더해 그 파일에서 키를 읽는다(값은 출력하지 않는다).
- 추정으로 짰던 부분을 claude-api 스킬 문서와 설치된 SDK의 시그니처·타입으로 대조했다. 모두 맞았다.
  - 산출물 목록: `client.beta.files.list(scope_id=<세션 ID>, betas=["managed-agents-2026-04-01"])`, 항목 필드 `filename`·`size_bytes`, 내려받기 `files.download(id).write_to_file(...)`.
  - 사용량: 세션 `usage`의 `input_tokens`·`output_tokens`·`cache_read_input_tokens`·`cache_creation`·`list_cost {amount(센트 문자열), currency}`·`active_seconds`. 이벤트 `span.model_request_end.model_usage`와 `span.outcome_evaluation_end.usage`의 토큰 필드 4개도 실행기와 같다.
  - 예산: `sessions.create(budget={"type":"limit","max_list_cost":{"amount":"2000","currency":"USD"}})`. 상한에 닿으면 `session.status_idle`의 `stop_reason.type`이 `budget_reached`다.
  - 단가: Opus 5.5 입력 $4, 출력 $20, 캐시 읽기 $0.20 (백만 토큰당). 캐시 쓰기 $5는 1.25배 규칙으로 계산한 값이고, 판정에는 세션이 알려 주는 `list_cost`를 쓴다.
  - 문서로 확인하지 못한 것: 하위 폴더 산출물(`sheets/...`)의 `filename`에 경로가 들어 있는지. 첫 실행 결과로 확인한다.
- 실행기 보완 2건: 스트림이 끊겨 다시 붙을 때 지난 이벤트를 첫 쪽만이 아니라 끝까지 읽는다. 이벤트를 받으면 끊김 횟수를 다시 센다(몇 시간짜리 실행에서 끊김이 쌓여 포기하지 않게). 실행기 시험 16개 통과.
- 과금 없는 사전 점검(에이전트·환경·세션 목록 조회) 통과: 키가 받아들여지고 Managed Agents에 접근된다.
- **막힌 곳:** 실행 직전에 도면 PDF가 없어 멈췄다(API 호출 전, 과금 없음). `C:\Users\kjm12\Downloads`가 비어 있고 휴지통과 다른 폴더에도 사본이 없다. PDF를 다시 넣으면 아래 명령으로 실행한다.

```
python -u runner/run_analysis.py --pdf "<도면 PDF 경로>" --out out/trial-1 --budget-usd 20 --env-file viewer/.env
```

## 작업 D·E 1회차 결과 (2026-11-28)

- 첫 유료 실행 완료: 세션 `sesn_01HgcYm25RxxgF1pPy4X9dzv`, 약 30분, $8.58(상한 $20), 채점 2회째 통과. 산출물은 `out/trial-1/`.
- 내려받기 단계에서 실행기가 멈춰 고쳤다(입력 사본 건너뛰기, `--session-id`로 끝난 세션에서 받기). 실행기 시험 17개 통과.
- 평가 판정은 기준 미달(6개 중 4개 통과). 미달 두 건의 원인과 같은 조건 비교는 `docs/stage2-report.md`에 있다.
- 남은 것: 평가 스크립트의 방 묶음 짝짓기, 1층 렌더 벽 도장 여부(사용자 결정), 3회 판정 실행.

실행 명령

```
python -u runner/run_analysis.py --pdf "<도면 PDF>" --out out/trial-N --budget-usd 20 --env-file viewer/.env
python -u runner/run_analysis.py --session-id <세션 ID> --out out/trial-N --env-file viewer/.env   # 끝난 세션에서 받기만
python eval/compare_house.py --candidate out/trial-N/house.json --reference houses/bellara/house.json
```

## 판정 실행 결과 (2026-11-28)

- 사용자 결정: 1층 렌더 외벽(CW)은 도장에 넣는다. 평가용 정답은 `eval/reference/bellara-house.json`(Bellara 집 원본에서 1층 `extFinish`만 `clad`).
- 평가 스크립트를 방 묶음 비교로 바꿨다(겹치는 방끼리 묶어 합으로 비교). 안내서 5.7절에 "도장이 함께 적힌 렌더는 `clad`" 규칙을 넣었다.
- 판정 3회를 동시에 돌렸다(`out/judge-1`~`3`): 미달(클래딩 +6.1%), 통과, 통과 → **3회 중 2회 통과로 기준 충족.** 비용 $8.36 + $6.66 + $7.66 = $22.68, 각 25~31분.
- 자세한 내용과 흔들린 곳의 원인은 `docs/stage2-report.md`.

비교 명령의 정답 경로가 바뀌었다: `--reference eval/reference/bellara-house.json`
