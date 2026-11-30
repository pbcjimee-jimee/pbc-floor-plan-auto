도면 겹쳐 보기에 필요한 좌표를 분석 에이전트가 내게 하고, 앱이 그것을 읽는 모듈을 만든다

작업 폴더: `C:\Users\kjm12\OneDrive\바탕 화면\Floor Plan auto`. 다른 워커 두 명이 같은 폴더에서 다른 파일을 동시에 작업한다(`lib/analysis/`, 뷰어·확인할 항목 패널). git 명령은 쓰지 않는다.

## 배경
도면 PDF에서 집의 3D 모델과 페인트 견적 수량을 만드는 사내 웹앱이다. Claude 에이전트가 작업공간에서 도면 PDF를 읽어 집 원본(`house.json`), 확인할 항목(`review.json`), 장 목록(`sheets.json`), 쪽별 미리보기(`sheets/page-NN.png`)를 만든다. 에이전트가 따르는 것은 `agent-kit/GUIDE.md`(안내서), `agent-kit/RUBRIC.md`(완료 기준), `agent-kit/tools/*.py`(도구)다.

직원이 결과를 확인할 때 "도면 겹쳐 보기"를 쓴다: 층마다 그 층의 평면 도면 이미지 위에 에이전트가 잡은 방 직사각형을 그려, 벽선과 맞는지 눈으로 본다. 그러려면 (1) 어느 쪽이 어느 층의 평면인지, (2) 그 쪽의 좌표(PDF pt)가 집 원본 좌표와 어떻게 대응하는지를 알아야 한다. 지금 `sheets.json`에는 쪽 번호, 크기, 제목, 종류만 있다. 집 원본의 방 좌표는 "도면 단위"(기준이 된 평면 장의 PDF pt)이고, 다른 층의 평면 장은 그리드를 맞춰 옮긴 값이라 장마다 평행 이동이 있을 수 있다. 에이전트는 이 값을 이미 계산해 `log.md`에 글로만 적는다.

## 먼저 읽을 것
1. `docs/superpowers/plans/2026-11-30-stage4-upload-analysis-review.md` — Global Constraints, "작업 사이의 약속"의 도면 장 부분. 이 문서가 기준이다.
2. `agent-kit/GUIDE.md` 전체, `agent-kit/RUBRIC.md`, `agent-kit/tools/fp_sheets.py`·`fp_validate.py`·`fp_render.py`, `agent-kit/tests/`.
3. `docs/house-format.md`의 `coords`·`rooms`, `lib/houses/sheets.ts`(`Sheet`, `SheetTransform`, `parseSheets`는 이미 있다).
4. 에이전트가 실제로 낸 것(이 PC에만 있는 참고 자료, 저장소에는 없다): `out/judge-3/sheets.json`, `out/judge-3/log.md`의 좌표 변환 표, `out/judge-3/house.json`의 `coords`·`meta.sheets`.
5. `runner/tests/test_runner.py`에서 안내서·루브릭에 특정 집의 값이 없는지 검사하는 부분.

## 만들 것
### 에이전트 쪽
- `agent-kit/GUIDE.md`: 산출물 `sheets.json`의 평면 장 항목에 두 가지를 더 적게 한다.
  - `level`: 그 장이 그리는 층 번호(집 원본 `levels`의 위치, 0부터).
  - `toHouse`: `{scale, dx, dz}`. 쪽 좌표(pt)를 집 원본 좌표(도면 단위)로 바꾼다: `x = scale × pt_x + dx`, `z = scale × pt_y + dz`. 방 좌표를 그 장의 pt 그대로 쓴 장은 `{scale: 1, dx: 0, dz: 0}`이다. 그리드를 맞춰 옮긴 장은 그 이동량, 축척이 다른 장은 그 비율이 들어간다.
  - 왜 필요한지(사람이 도면 위에 방을 겹쳐 확인한다)와 검산 방법(아래 도구)을 함께 적는다. 한 층이 여러 장에 나뉘어 있거나 평면이 회전돼 있어 이 식으로 못 적는 경우에는 `toHouse`를 빼고 `review.json`에 `check`로 남기게 한다.
  - 안내서의 다른 부분과 말이 어긋나지 않게 관련 절(장 분류, 좌표 정하기, 산출물 목록, 마지막 점검표)을 함께 고친다. 특정 집의 값·도면 번호를 답처럼 넣지 않는다.
- `agent-kit/RUBRIC.md`: 기준 하나를 더하거나 기존 장 목록 기준을 고친다: 방이 있는 층마다 `sheets.json`에 그 층의 평면 장이 `level`·`toHouse`와 함께 있고 검산 도구가 통과한다(못 적은 층은 `review.json`에 이유가 있다). 채점자가 독립적으로 판정할 수 있게 쓴다.
- `agent-kit/tools/fp_validate.py`에 `--sheets <sheets.json>` 옵션: 집 원본과 함께 준다. 검사: 방이 있는 층마다 `level`이 그 층인 평면 장이 하나 있다(여럿이면 경고), `toHouse`가 숫자이고 `scale > 0`, 그 층 방 직사각형들을 쪽 좌표로 되돌렸을 때 전부 쪽 안에 있다(쪽 밖으로 나가면 오류: 변환이 틀린 것이다), 방 전체가 쪽 넓이의 0.5%보다 작으면 경고(축척이 틀렸을 가능성). 결과를 사람이 읽는 출력과 `--json`에 넣는다. 오류면 종료 코드 1. `--sheets`를 주지 않으면 지금과 똑같이 동작한다.
- (선택, 간단하면) `agent-kit/tools/fp_render.py`로 겹침을 눈으로 확인하는 법을 안내서에 한 줄로 적는다. 새 도구는 만들지 않는다.

### 앱 쪽
- `lib/houses/sheets.ts`에 더한다(이미 있는 타입과 `parseSheets`는 유지):
  - `planSheetForLevel(sheets, level)`: 계획의 약속대로. `level`과 `toHouse`가 있는 평면 장이 있으면 그것(`aligned: true`). 없으면 `kind === 'plan'`인 장들을 쪽 순서로 층 0, 1, 2…에 짝짓고 항등 변환(`aligned: false`). 평면 장이 층 수보다 적으면 없는 층은 `null`.
  - `roomOutlines(source, level)`: 집 원본에서 그 층 방들의 `{id, name, rects}`를 꺼낸다(좌표는 집 원본 그대로). 형식이 틀린 방은 건너뛴다. 던지지 않는다.
  - `houseToPage(toHouse, x, z)`와 `pageToHouse(toHouse, px, py)`: 서로 역변환.
  - `rectsOnPage(toHouse, rects)`: 방 직사각형을 쪽 좌표로 바꾼 것(겹쳐 그릴 때 쓴다).
- `tests/sheets.test.ts`: `parseSheets`(제목 `title_text`와 `title`, 틀린 장 버리기, 쪽 순서, 중복 쪽), `planSheetForLevel`(정렬된 경우, 짝짓기로 떨어지는 경우, 평면 장이 모자란 경우), 변환의 왕복, `roomOutlines`가 `houses/sample-plan-only/house.json`에서 방 3개를 낸다, 틀린 입력에 던지지 않는다.

## 시험 (파이썬, `agent-kit/tests/`)
- `fp_validate.py --sheets`: 맞는 `sheets.json`(시험 집 `houses/sample-plan-only/house.json`에 맞춰 만든 것)은 통과. `toHouse`를 크게 틀리게 하면(방이 쪽 밖으로) 종료 코드 1과 층 번호가 든 메시지. 평면 장이 없는 층이 있으면 오류. `--sheets` 없이는 기존 출력과 같다. `--json`에 결과가 들어 있다.
- Bellara 집 원본(`houses/bellara/house.json`, 3개 층)으로: 세 평면 장을 항등 변환으로 적은 `sheets.json`(쪽 크기 1191 × 842)을 시험 안에서 만들어 통과하는지(이 집의 방 좌표는 쪽 안에 있어야 한다. 아니면 그 사실을 보고한다).
- `runner/tests`의 "안내서에 특정 집 값이 없다" 검사가 계속 통과한다.

## 지킬 것
- Anthropic API를 부르지 않는다. 실제 분석을 돌리지 않는다(`runner/run_analysis.py`는 `--dry-run`만 허용). 안내서가 바뀌면 다음 실제 실행부터 적용된다는 점을 보고에 적는다.
- 개발 서버와 `npm run build`를 돌리지 않는다. `npm run typecheck`, `npm run lint`, `npm run test:run`, `npm run test:py`로 확인한다. `typecheck`에 남의 파일 오류가 보이면 고치지 말고 잠시 뒤 다시 돌린다.
- 고칠 수 있는 파일: `agent-kit/GUIDE.md`, `agent-kit/RUBRIC.md`, `agent-kit/tools/fp_validate.py`, `agent-kit/tests/`, `lib/houses/sheets.ts`, `tests/sheets.test.ts`. 그 밖의 파일은 읽기만 한다(`generator/`, `docs/house-format.md`, `runner/`, `lib/analysis/`, `components/`, `viewer/` 포함). 집 원본 형식(`house.json`)은 바꾸지 않는다.
- `out/`의 자료는 고객 도면에서 나온 것이다. 저장소에 복사하지 않는다. 시험 자료는 시험 집으로 만든다.
- 문서·주석은 한국어, 파일은 UTF-8, 파이썬은 `PYTHONIOENCODING=utf-8`로 돌린다. 표준 라이브러리와 `generator/fpgen`만 쓴다.

## 끝났다는 증거 (보고에 넣을 것)
- `npm run test:py`, `npm run test:run`, `npm run typecheck`의 마지막 줄.
- 안내서에서 고친 절의 목록과 새 문단의 요지, 루브릭의 새 기준 전문.
- `fp_validate.py --sheets`를 시험 집에 돌린 출력.
- `out/judge-3`의 실제 산출물로 본 것: 그 실행의 `log.md`에 적힌 장별 변환이 이 형식(`scale, dx, dz`)으로 표현되는지, 세 평면 장을 항등 변환으로 놓았을 때 방들이 쪽 안에 들어가는지(값은 요약만).
- 계획의 약속과 다르게 한 것, 확인하지 못한 것.
