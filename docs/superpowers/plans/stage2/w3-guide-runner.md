도면 분석 에이전트의 작업 안내서·루브릭과 세션 실행기 만들기 (API 호출 없이)

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto` (git 저장소 아님). 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 앱이다. Claude 에이전트가 Anthropic Managed Agents 세션의 작업공간에서 도면 PDF를 읽어 집 데이터(`house.json`)를 만든다. 이 작업은 그 에이전트가 따를 **작업 안내서**와 **완료 기준(루브릭)**, 그리고 세션을 돌리는 **실행기**를 만든다.

**이 작업에서는 Anthropic API를 한 번도 부르지 않는다.** API 키가 없고, 유료 실행은 사용자가 금액 상한을 확인한 뒤 따로 한다. 실행기는 `--dry-run`과 가짜 클라이언트 시험까지만 만든다.

먼저 읽을 것
- `docs/superpowers/plans/2026-11-28-stage2-analysis-trial.md` — Global Constraints와 "작업 사이의 약속" 전체. 다른 워커가 만드는 도구(`fp_sheets.py`, `fp_extract.py`, `fp_render.py`, `fp_validate.py`)의 명령과 출력이 거기 정해져 있다. 그 도구들은 지금 만들어지는 중이므로 약속된 명령 형태만 믿고 쓴다.
- `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md` 4.1절(집 원본 → 생성기 → 표시 모델), 4.3절(분석 에이전트), 6절(검증 기준).
- `docs/house-format.md` — 집 원본 형식. 에이전트가 만들어야 하는 것.
- `docs/analysis-lessons.md` — 사람이 도면을 읽으며 배운 것. 안내서의 재료.
- `houses/sample-plan-only/house.json` — 작은 예시 집 원본.
- Claude API 사용법은 `claude-api` 스킬로 확인한다(Managed Agents: 에이전트·환경·세션, 파일 올리기와 마운트, `user.define_outcome`, 세션 예산, 이벤트 조회, 산출물 내려받기). 기억에 의존하지 말고 스킬 문서의 형태를 따른다.

## 만들 것 (이 파일들만 만든다)
- `agent-kit/GUIDE.md`
- `agent-kit/RUBRIC.md`
- `runner/run_analysis.py`
- `runner/config.py`
- `runner/tests/test_runner.py`

### GUIDE.md — 에이전트 작업 안내서
에이전트(Claude)가 읽고 따를 문서다. 무엇을 만들어야 하는지와 왜 그런지를 설명하고, 순서와 검산 방법을 알려 준다. 규칙 나열보다 판단 근거를 적는다.
- 목표: 도면 PDF에서 `house.json`(형식은 `house-format.md`)과 `review.json`을 만든다. 들어온 도면만큼 만든다(평면만 있으면 내부만, 입면·단면이 있으면 외부·지붕·지형까지).
- 작업공간: 입력은 `/mnt/session/uploads/` 아래(PDF, `tools/`, `generator/`, `house-format.md`), 산출물은 `/mnt/session/outputs/`에 쓴다.
- 순서: 장 분류 → 축척·그리드·좌표 정하기(장마다) → 층과 레벨 → 방(축에 나란한 직사각형 묶음, 벽 중심선 기준) → 창·문(창호표와 대조) → 천장고와 지붕(단면·입면) → 외부 마감과 클래딩 경계(입면) → 외부 요소와 지형 → 검증 도구로 검산하고 고치기 → 확인 항목 정리.
- 도구 쓰는 법: 각 명령의 예와, 출력에서 무엇을 읽는지. 큰 이미지를 한꺼번에 보지 말고 범위를 좁혀 격자 겹친 확대본을 보라는 것과 그 이유(좌표를 정확히 읽기 위해).
- 검산: `fp_validate.py`가 통과할 때까지 고친다. 창호표 수량과 배치 개수 대조, 도면에 적힌 치수와 대조.
- 모르는 것을 다루는 법: 도면에서 읽지 못한 값은 지어내지 않는다. 합리적인 기본값을 쓰고 `review.json`에 무엇을, 왜, 어느 도면을 근거로 확인해야 하는지 적는다. `review.json` 항목 형태: `{id, severity: "check"|"assumed"|"site", where: {level, room|opening|face}, message: {ko, en}, sheet}`.
- 산출물 목록: `house.json`, `review.json`, `sheets/`(장별 미리보기 PNG, 장 목록 JSON), `log.md`(무엇을 어느 도면에서 읽었는지 요약).
- `docs/analysis-lessons.md`의 내용을 일반화해 넣는다. **Bellara의 구체적인 치수나 방 배치를 정답으로 넣지 않는다**(이 안내서로 Bellara를 시험할 것이라 답이 새면 안 된다). 도면 번호 체계(CC-xx)도 예시로만 언급한다.

### RUBRIC.md — 완료 기준
세션의 `user.define_outcome`에 넣을 루브릭이다. 채점자가 하나씩 독립적으로 판정할 수 있는 기준 6~10개. 예: `/mnt/session/outputs/house.json`이 있고 `fp_validate.py`가 종료 코드 0으로 끝난다, 평면도에 이름이 적힌 모든 방이 들어 있다, 창호표의 모든 창·문이 배치돼 있고 개수가 수량과 같다, 도면에서 읽지 못해 가정한 값이 모두 `review.json`에 있다, `log.md`에 장 목록과 축척 근거가 있다 등.

### run_analysis.py — 세션 실행기
`python runner/run_analysis.py --pdf <pdf> --out <dir> [--budget-usd N] [--max-iterations N] [--dry-run]`
- 올릴 것: PDF, `agent-kit/tools/*.py`, `agent-kit/GUIDE.md`, `docs/house-format.md`, 생성기 패키지 `generator/fpgen/`(작업공간에서 `fp_validate.py`가 쓰도록, `FPGEN_PATH`가 가리킬 위치에).
- 환경: PyMuPDF를 쓸 수 있어야 한다(패키지 설치 허용).
- 에이전트: 모델 `claude-opus-5-5`. 시스템 프롬프트는 짧게, `GUIDE.md`를 읽고 따르라고 한다.
- 세션: 파일을 마운트하고, `user.define_outcome`으로 시작한다(설명 + `RUBRIC.md` + 반복 횟수 상한). 세션 금액 상한(`--budget-usd`)을 건다.
- 진행: 세션이 끝날 때까지 이벤트를 확인하며 진행 상황(도구 호출 수, 채점 결과)을 한 줄씩 출력한다. 벽시계 기준 시간 상한을 둔다.
- 끝나면 `/mnt/session/outputs/`의 파일을 `<dir>`로 내려받고, `usage.json`에 토큰 사용량, 걸린 시간, 추정 비용, 세션 ID, 채점 결과를 쓴다.
- `--dry-run`: API를 부르지 않고 올릴 파일 목록(크기 포함), 에이전트·환경·세션 설정, 루브릭, 예산을 출력한다. 필요한 파일이 없으면 무엇이 없는지 알려 준다.
- API 키는 SDK의 기본 방식으로 읽는다(코드에 적지 않는다). 키가 없으면 실제 실행 전에 알기 쉬운 메시지로 멈춘다.
- 세션이나 올린 파일을 지우지 않는다(삭제는 사용자가 정한다). 세션 ID와 Console 주소를 출력한다.
- `anthropic` SDK는 이 PC에 설치돼 있지 않다. **설치하지 않는다.** SDK는 실제 실행 경로에서만 import 하고(함수 안에서), `--dry-run`과 시험은 SDK 없이 돈다. 실행 로직은 클라이언트 객체를 인자로 받게 짜서 시험에서 가짜 클라이언트를 넣는다.

### config.py
모델 ID, 환경 설정(패키지, 네트워크), 기본 예산, 반복 상한, 시간 상한, 올릴 파일 목록 같은 기본값을 모은다.

## 지킬 것
- Anthropic API를 부르지 않는다. 새 패키지를 설치하지 않는다.
- `generator/`, `houses/`, `viewer/`, 기존 `docs/`, `agent-kit/tools/`는 읽기만 한다.
- 문서와 주석은 한국어, 파일은 UTF-8. 콘솔이 cp949라 실행할 때 `PYTHONIOENCODING=utf-8`을 설정한다.
- 위 다섯 파일 외에는 만들거나 고치지 않는다. 커밋·git init을 하지 않는다.

## 시험 (`runner/tests/test_runner.py`, unittest)
- `--dry-run`이 종료 코드 0이고 출력에 올릴 파일, 모델 ID, 예산, 루브릭 첫 기준이 있다. `anthropic`이 없어도 돈다.
- 없는 PDF 경로를 주면 0이 아닌 종료 코드와 알기 쉬운 메시지.
- 가짜 클라이언트로 전체 흐름을 돈다: 파일 올리기 호출 수, 세션 생성 인자에 마운트·outcome·예산이 들어 있는지, 가짜 이벤트(진행 → 채점 통과 → 끝)를 받아 끝나는지, 가짜 산출물이 `<dir>`에 쓰이는지, `usage.json`이 쓰이는지.
- 가짜 세션이 예산 상한에 걸려 멈춘 경우와 채점이 끝내 통과하지 못한 경우를 구분해 보고하는지.
- `GUIDE.md`와 `RUBRIC.md`에 Bellara 전용 값이 없는지 검사한다(예: `Bellara`, `Narrabeen`, 방 이름 `WIR`, 레벨 `13.35`, `12.30` 같은 문자열이 없어야 한다).

## 끝났다는 증거 (보고에 넣을 것)
- `python -m unittest discover -s runner/tests` 의 마지막 출력 줄.
- `--dry-run` 출력 전체.
- `GUIDE.md`의 목차(제목 줄들)와 분량, `RUBRIC.md` 전문.
- Managed Agents 호출 형태를 어느 문서에서 확인했는지, 확인하지 못해 추정으로 쓴 호출이 있으면 어느 것인지.
- 계획의 약속과 다르게 한 것, 확인하지 못한 것.

Placement: this machine (local), set up on this machine.
