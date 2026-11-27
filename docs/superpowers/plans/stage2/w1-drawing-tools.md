도면 도구 3종 만들기 (장 목록, 선·글자 추출, 격자 겹친 확대 이미지)

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto` (git 저장소 아님). 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 앱이다. Claude 에이전트가 서버 작업공간에서 도면 PDF를 읽어 집 데이터(`house.json`)를 만든다. 에이전트가 PDF를 읽을 때 쓸 명령줄 도구를 만든다. 에이전트는 이 도구의 출력(JSON, PNG)만 보고 도면을 판독하므로, 출력이 작고 좌표를 읽기 쉬워야 한다.

먼저 읽을 것
- `docs/superpowers/plans/2026-11-28-stage2-analysis-trial.md` — Global Constraints와 "작업 사이의 약속"의 도면 도구 부분. 명령 이름과 인자, 출력 키를 그대로 따른다.
- `docs/analysis-lessons.md` — 사람이 이 도면을 읽으며 어떤 정보가 필요했는지.

## 만들 것 (이 파일들만 만든다)
- `agent-kit/tools/fp_sheets.py`
- `agent-kit/tools/fp_extract.py`
- `agent-kit/tools/fp_render.py`
- `agent-kit/tests/test_drawing_tools.py`

### fp_sheets.py
`python fp_sheets.py <pdf> [--json <out>]`. 페이지마다 한 줄 요약을 출력하고, `--json`이면 파일로도 쓴다. 항목: `page`(1부터), `width`·`height`(pt), `title_text`(표제란에서 찾은 도면 번호·제목·축척 글자), `kind`(`plan | elevation | section | schedule | site | roof | cover | other`), `confidence`(0~1), `segments`(선분 개수). 종류는 글자의 키워드(PLAN, ELEVATION, SECTION, SCHEDULE, SITE, ROOF, COVER 등)로 추정하고, 근거가 약하면 `other`와 낮은 `confidence`를 낸다.

### fp_extract.py
`python fp_extract.py <pdf> --page N [--clip x0,y0,x1,y1] [--min-width W] [--gridlines] --out <json>`.
- `segments`: 수평 `H:[[y,x0,x1,w]]`, 수직 `V:[[x,y0,y1,w]]`, 그 밖 `other:[[x0,y0,x1,y1,w]]`. `w`는 선 굵기. 사각형은 네 변으로 푼다. 좌표는 PDF pt, 소수 2자리.
- `texts`: `[{bbox:[x0,y0,x1,y1], text}]`.
- `lineweights`: 굵기별 선분 개수.
- `--min-width`: 그 굵기 이상의 선만(벽선만 보기).
- `--gridlines`: 같은 x(또는 y)에 놓인 선분 길이를 합쳐 긴 것부터 `{V:[[x,총길이]], H:[[y,총길이]]}` 후보를 함께 낸다(그리드선 찾기용).
- 선분이 매우 많은 페이지에서도 출력이 지나치게 커지지 않게 한다. `--clip` 없이 전체를 뽑을 때 선분이 2만 개를 넘으면 굵기별 개수만 내고, 범위나 굵기를 좁히라는 안내를 표준 오류로 출력한다.

### fp_render.py
`python fp_render.py <pdf> --page N [--clip ...] [--zoom Z] [--grid STEP] [--origin ox,oy --upm K] [--rl-ref y,rl] --out <png>`.
- 지정 범위를 PNG로 저장한다. 긴 변은 기본 1600px 이하가 되도록 `--zoom`을 줄인다(줄였으면 실제 배율을 출력).
- `--grid STEP`: 격자선과 좌표 라벨을 겹친다. 라벨은 격자 교차점마다가 아니라 읽을 수 있는 간격으로 찍는다.
- `--origin ox,oy --upm K`: 라벨을 모델 좌표(m)로 표시한다. 모델 x = (pt_x − ox) / K, 모델 z = (pt_y − oy) / K.
- `--rl-ref y,rl`(입면·단면용): pt 높이 `y`가 RL `rl`(m)인 것으로 보고 세로 격자를 RL로 표시한다. 세로 축척은 `--upm`을 쓴다.
- 출력 끝에 이미지 크기와, 픽셀 ↔ 좌표 변환식을 한 줄로 적는다.

## 지킬 것
- 파이썬 표준 라이브러리와 PyMuPDF(`import fitz`, 1.27 설치돼 있음)만 쓴다. 새 패키지를 설치하지 않는다.
- 세 도구는 서로 import 하지 않아도 각각 실행된다(작업공간에 파일만 복사해 쓴다).
- 입력 PDF를 고치지 않는다.
- 문서와 주석은 한국어, 파일은 UTF-8. 콘솔이 cp949라 실행할 때 `PYTHONIOENCODING=utf-8`을 설정한다.
- 위 네 파일 외에는 만들거나 고치지 않는다. 커밋·git init을 하지 않는다.

## 시험 (`agent-kit/tests/test_drawing_tools.py`, unittest)
- 시험 안에서 PyMuPDF로 작은 PDF를 만들어 쓴다: 알려진 위치에 굵은 선·가는 선·사각형·글자("GF PLAN", "CC-11", "SCALE 1:100")를 그린 2~3쪽짜리.
  - `fp_sheets`: 쪽 수, 종류 추정(plan / elevation), 표제 글자 포함.
  - `fp_extract`: 그린 선분이 좌표·굵기와 함께 나오는지, `--min-width`로 가는 선이 빠지는지, `--clip`으로 범위 밖 선이 빠지는지, `--gridlines`가 긴 선을 앞에 내는지.
  - `fp_render`: PNG가 만들어지고 긴 변이 1600px 이하인지, `--origin`·`--upm`·`--rl-ref`가 오류 없이 도는지, 출력한 변환식으로 알려진 점을 역산하면 맞는지.
- 실제 도면이 있을 때만 도는 시험(없으면 `skipTest`): `C:\Users\kjm12\Downloads\4 Bellara Ave NN- CC arch set issue 3.pdf`
  - 15쪽이다.
  - 4쪽과 5쪽의 `--gridlines` 수직 후보에 x = 484.52, 586.52, 664.4, 780.08, 895.76, 1001.24 (±0.5)가 들어 있다.
  - 4쪽의 `fp_sheets` 결과가 `plan`이다.

## 끝났다는 증거 (보고에 넣을 것)
- `python -m unittest discover -s agent-kit/tests -p "test_drawing_tools.py"` 의 마지막 출력 줄과 통과·건너뜀 수.
- 실제 도면으로 `fp_sheets`를 돌린 15쪽 요약 표(쪽, 종류, 표제 글자).
- 계획의 약속과 다르게 한 것이 있으면 무엇을 왜 바꿨는지.
- 확인하지 못한 것.

Placement: this machine (local), set up on this machine.
