집 데이터 검증 도구와 정답 비교 스크립트 만들기

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto` (git 저장소 아님). 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 앱이다. 집은 `house.json`(집 원본)으로 적고, 파이썬 생성기 `generator/fpgen`이 그것을 3D 면과 견적 장부(`rows`)로 바꾼다. Claude 에이전트가 도면을 읽어 `house.json`을 만들 예정이다. 이 작업은 두 가지를 만든다.
1. 에이전트가 자기 결과를 스스로 검산할 때 쓰는 **검증 도구**.
2. 에이전트의 결과를 사람이 만든 정답과 비교해 통과 여부를 판정하는 **평가 스크립트**.

먼저 읽을 것
- `docs/superpowers/plans/2026-11-28-stage2-analysis-trial.md` — Global Constraints와 "작업 사이의 약속"의 검증 도구·평가 부분. 명령 이름, 인자, 종료 코드를 그대로 따른다.
- `docs/house-format.md` — 집 원본 형식.
- `generator/fpgen/__init__.py`(`generate`), `generator/fpgen/source.py`(`load_house`, `validate`, `HouseError`), `generator/tests/compare.py`(`totals`).
- 예시 집 원본: `houses/bellara/house.json`(3층, 외부·지붕·지형 있음), `houses/sample-plan-only/house.json`(1층, 내부만).

## 만들 것 (이 파일들만 만든다)
- `agent-kit/tools/fp_validate.py`
- `agent-kit/tests/test_validate.py`
- `eval/compare_house.py`
- `eval/tests/test_compare.py`

### fp_validate.py
`python fp_validate.py <house.json> [--json]`. 생성기는 `FPGEN_PATH` 환경변수가 가리키는 폴더, 없으면 이 파일 기준 `../../generator`에서 찾는다.
- `load_house`로 읽고 `generate`로 생성한다. `HouseError`나 예외가 나면 메시지를 그대로 보여 주고 종료 코드 1.
- 통과하면 종료 코드 0과 함께 다음을 출력한다.
  - 층별 방 목록: 방 ID, 이름, 바닥 RL, 천장 면적, 도장 벽 면적(순), 욕실 여부.
  - 층별 개구부 개수: 종류(`kind`)별, 그리고 번호 목록.
  - 분류별 합계(walls, ceil, doors, clad, eaves, render, tile).
  - 장부 점검: 음수 면적 없음, 욕실 방이 도장 벽(`walls`)에 없음, 모든 방에 천장 줄이 있음, 벽 면적이 0인 방 없음. 어긋나면 "경고"로 나열한다(종료 코드는 0 유지, `--strict`를 주면 1).
- `--json`이면 같은 내용을 JSON 한 덩어리로 출력한다.
- 면적을 다시 계산하지 않는다. 숫자는 전부 생성기의 `rows`를 걸러 더해서 낸다.

### compare_house.py
`python eval/compare_house.py --candidate <house.json> --reference <house.json> [--json <out>] [--offset dx,dz]`.
- 두 집 원본을 각각 `fpgen.generate`로 생성해 장부를 비교한다.
- 보고 내용
  - 분류별 합계(walls, ceil, doors, clad, eaves)와 차이(m², %).
  - 층별 분류 합계. 층 수가 다르면 그 사실을 먼저 보고한다.
  - 클래딩 면별(방위 `a`별) 합계.
  - 창·문 개수: 종류별, 층별.
  - 방 짝짓기와 방별 비교: 같은 층에서 후보 방과 정답 방의 영역(직사각형 묶음)이 겹치는 넓이 ÷ 둘 중 작은 방의 넓이가 0.5 이상이면 같은 방으로 본다. 한 방에 여러 방이 걸리면 가장 많이 겹치는 것과 짝짓는다. 짝지은 방마다 도장 벽 면적과 천장 면적의 차이(%), 짝이 없는 방 목록(양쪽).
  - 통과 기준별 판정과 최종 판정.
    - 내벽 합계와 천장 합계가 각각 ±3% 이내
    - 짝지은 정답 방의 80% 이상이 방별 도장 벽 면적 ±8% 이내(짝 없는 정답 방은 미달로 센다. 욕실처럼 도장 벽이 0인 정답 방은 천장 면적으로 판정)
    - 창 개수와 문 개수가 각각 일치
    - 클래딩 합계 ±5% 이내(정답에 클래딩이 없으면 이 기준은 건너뜀)
- 좌표 맞춤: 두 집 원본은 원점과 축척(`coords`)이 다를 수 있다. 방 영역은 각자의 `coords`로 m로 바꾼 뒤 비교한다. 원점 차이는 전 층 방 영역 전체의 경계 상자 최소 모서리를 맞춰 보정하고, 보정한 이동량을 보고에 적는다. `--offset dx,dz`(m)를 주면 그 값을 쓴다.
- 종료 코드: 0 통과, 2 기준 미달, 1 오류(파일 없음, 생성 실패 등).
- `--json`이면 보고 전체를 JSON 파일로 쓴다.
- 면적 계산식을 다시 쓰지 않는다. 방 영역 겹침 계산(직사각형 교집합 넓이)만 예외다.

## 지킬 것
- 파이썬 표준 라이브러리와 `generator/fpgen`만 쓴다. 새 패키지를 설치하지 않는다.
- `generator/`, `houses/`, `viewer/`, 기존 `docs/`는 읽기만 한다.
- 문서와 주석은 한국어, 파일은 UTF-8. 콘솔이 cp949라 실행할 때 `PYTHONIOENCODING=utf-8`을 설정한다.
- 위 네 파일 외에는 만들거나 고치지 않는다. 커밋·git init을 하지 않는다.

## 시험 (unittest)
`agent-kit/tests/test_validate.py`
- Bellara와 시험 집이 종료 코드 0, 분류별 합계가 생성기 결과와 같다(Bellara: walls 541.7, ceil 225.6, clad 138.6, eaves 69.9 — 소수 1자리).
- 방 직사각형을 다른 방과 겹치게 고친 집 원본은 종료 코드 1이고 메시지에 방 ID가 있다.
- 욕실 방의 `wet`을 지운 집 원본에서는 오류가 아니다(도장 벽이 생길 뿐). 반대로 장부 점검 경고가 나오는 경우를 하나 만들어 `--strict`에서 1이 되는지 확인한다.
- `--json` 출력이 JSON으로 읽힌다.

`eval/tests/test_compare.py`
- 정답을 자기 자신과 비교하면 모든 차이 0%, 방이 전부 짝지어지고, 종료 코드 0.
- 방 하나의 직사각형을 30% 줄인 후보: 그 방이 방별 기준에 미달로 나온다.
- 창 하나를 뺀 후보: 개수 기준 미달, 종료 코드 2.
- 모든 좌표에 같은 값을 더해 원점을 옮긴 후보(`coords.originX/originZ`는 그대로 두고 방·개구부 좌표만 이동): 보정 뒤 전부 짝지어지고 통과.
- 방 하나를 둘로 나눈 후보: 짝 없는 방이 보고되고 합계 기준은 그대로 판정된다.
- 시험 집(1층, 클래딩 없음)을 자기 자신과 비교하면 클래딩 기준을 건너뛰고 통과.
- 없는 파일을 주면 종료 코드 1.

## 끝났다는 증거 (보고에 넣을 것)
- `python -m unittest discover -s agent-kit/tests -p "test_validate.py"` 와 `python -m unittest discover -s eval/tests` 의 마지막 출력 줄.
- Bellara 집 원본에 `fp_validate.py`를 돌린 출력의 앞 30줄.
- Bellara를 자기 자신과 비교한 `compare_house.py` 출력의 판정 부분.
- 계획의 약속과 다르게 한 것이 있으면 무엇을 왜 바꿨는지.
- 확인하지 못한 것.

Placement: this machine (local), set up on this machine.
