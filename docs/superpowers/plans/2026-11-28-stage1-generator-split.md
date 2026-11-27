# 1단계: 생성기 분리 + 집 원본 형식 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Surface Ledger의 `model.py`를 "어느 집에나 쓰는 생성기"와 "Bellara 집 원본(JSON)"으로 나누고, 뷰어가 Bellara 고정값 없이 표시 모델만 읽게 만든다.

**Architecture:** 집 원본(`house.json`) → 생성기(Python, 표준 라이브러리만) → 표시 모델(`model.json`: 면·선·장부) → 뷰어(Three.js, 프레임워크 없음). 기존 `model.py`가 만든 `model.json`을 기준값으로 고정해 두고, 나눈 뒤 다시 만든 결과가 기준값과 같은지로 매 작업을 검증한다.

**Tech Stack:** Python 3 표준 라이브러리(`json`, `math`, `random`, `unittest`), Node + esbuild 0.27.0 + three 0.177.0(뷰어 빌드, Surface Ledger와 같은 버전).

**Spec:** `docs/superpowers/specs/2026-11-27-floor-plan-auto-design.md` (4.1, 4.2, 5절 1단계, 6절, 12절)

## Global Constraints

- 생성기는 Python 표준 라이브러리만 쓴다. 새 의존성은 사용자 승인 없이 추가하지 않는다.
- 수량 계산은 생성기 한 곳에서만 한다. 뷰어는 장부(`rows`)를 걸러서 더하기만 한다.
- 뷰어는 React로 다시 쓰지 않는다. 동작은 Surface Ledger와 같게 유지한다.
- 회귀 기준(스펙 6절): 실내 벽 541.7 m², 실내 천장 225.6 m², 실내 문짝 37.464 m²(10개), 외부 클래딩 138.6 m², 이브스 하부 69.9 m², 창 26개.
- 집 원본의 평면 좌표는 도면 좌표(Bellara는 1 m = 46.77165 단위, 원점 799.8 / 293.0)로 두고 `coords`에 축척과 원점을 적는다. 개구부 크기와 높이는 m, 레벨은 RL(m)이다. (스펙 4.1의 "단위는 m"를 이렇게 구체화한다. 에이전트가 도면에서 읽는 값이 도면 좌표이기 때문이다.)
- 고객 도면 PDF는 저장소에 넣지 않는다.
- 문서와 주석은 한국어. 파일 이름은 kebab-case(파이썬 모듈은 snake_case).
- 커밋·push는 사용자가 요청할 때만 한다. 각 작업은 "검증 통과"로 끝낸다.
- 원본 `바탕 화면\3D Modeling\4 Bellara Ave\Surface Ledger`는 읽기만 하고 고치지 않는다.

## Review Focus

스펙이 암시하지만 놓치기 쉬운 입력과, 그 검사를 맡는 작업:

1. 층이 3개가 아닌 집(1층짜리, 4층짜리). 생성기가 층 수를 가정하면 안 된다. → 작업 3, 9
2. 지붕·외부·지형이 없는 집(평면도만). 빈 항목에서 멈추지 않고 내부만 만든다. → 작업 9
3. 개구부가 벽 하나에 정확히 놓이지 않는 경우(벽 밖, 벽 두 개에 걸침, 벽보다 넓음). 개구부 번호와 이유를 담은 오류를 낸다. → 작업 3
4. 방 직사각형이 다른 방과 겹치는 경우. 두 방 ID를 담은 오류를 낸다. → 작업 2
5. 이름에 한국어·영어 중 하나가 없는 방. 있는 쪽 이름, 그것도 없으면 ID로 표시한다. → 작업 7, 8

## File Structure

```
Floor Plan auto/
  generator/
    fpgen/
      __init__.py        generate(house: dict) -> dict  (표시 모델)
      source.py          load_house(path), validate(house)  집 원본 읽기·검사
      core.py            좌표 변환, 면·선·장부 모음(Builder), 높이 규칙 해석
      walls.py           방 직사각형 → 벽 도출, 개구부, 벽면과 장부
      slabs.py           바닥·천장 셀 분할
      roofs.py           지붕·이브스·페이샤·거터·스카이라이트
      extras.py          계단, 외부 바닥, 난간, 스크린, 석재, 대지, 기초벽, 다운파이프
      plan.py            평면(2D) 요소
      __main__.py        python -m fpgen <house.json> -o <model.json>
    legacy/model.py      Surface Ledger 원본 사본 (비교용, 수정 금지)
    tests/
      compare.py         표시 모델 비교 도우미
      test_baseline.py   기준값과 legacy 재현 확인
      test_source.py     집 원본 검사
      test_walls.py, test_slabs.py, test_roofs.py, test_full.py, test_sample.py
  houses/
    bellara/house.json            Bellara 집 원본
    bellara/baseline-model.json   Surface Ledger model.json 사본 (회귀 기준, 수정 금지)
    sample-plan-only/house.json   평면만 있는 시험 집
  viewer/
    app.js, quote.js, style.css, page.html, build.cjs, package.json
  docs/
    house-format.md      집 원본 형식 설명
    reconciliation.md    두 산출의 차이 정리표
```

---

### Task 1: 뼈대, 기준값 고정, 비교 도우미

**Files:**
- Create: `generator/legacy/model.py` (원본 복사), `houses/bellara/baseline-model.json` (원본 `model.json` 복사)
- Create: `generator/tests/compare.py`, `generator/tests/helpers.py`, `generator/tests/test_baseline.py`, `generator/fpgen/__init__.py`(빈 패키지)

**Interfaces:**
- Produces: `compare.totals(model) -> dict[str, float]` (분류 `c`별 순면적 합), `compare.diff_models(a, b, tol=1e-4, ignore=('meta',)) -> list[str]` (차이 설명 목록, 같으면 빈 목록). 비교 규칙: `rows`는 줄 수와 각 줄의 모든 필드가 정확히 같아야 하고, `faces`·`lines`는 키 집합과 키별 좌표 개수가 같고 좌표 차이가 `tol` 이하, `names`·`opens`·`levels`는 정확히 같아야 한다.
- Produces: `compare.BASELINE` = `houses/bellara/baseline-model.json` 경로, `compare.baseline() -> dict` (기준값을 읽어 돌려줌), `compare.diff_faces(a, b, groups=None, mats=None, tol=1e-4) -> list[str]` (묶음·재질을 골라 `faces`와 `lines`만 비교), `compare.run_legacy() -> dict` (legacy 스크립트를 임시 폴더에서 실행한 결과).
- Produces: `generator/tests/helpers.py` — `BELLARA`, `SAMPLE` 경로와 `minimal_house() -> dict`(1층·방 1개 4 m × 3 m·문 1개), `two_level_house() -> dict`(2층·층마다 방 1개). 뒤 작업의 시험이 함께 쓴다.

- [x] **Step 1:** 원본 두 파일을 복사한다. `legacy/model.py`는 끝의 출력 경로만 인자로 받을 수 있게 하지 말고 그대로 둔다(같은 폴더에 `model.json`을 쓴다).
- [x] **Step 2: 실패하는 시험 작성** `test_baseline.py`

```python
class Baseline(unittest.TestCase):
    def test_pinned_totals(self):
        t = totals(json.load(open(BASELINE, encoding='utf-8')))
        self.assertAlmostEqual(t['walls'], 541.7, delta=0.05)
        self.assertAlmostEqual(t['ceil'], 225.6, delta=0.05)
        self.assertAlmostEqual(t['doors'], 37.464, delta=0.001)
        self.assertAlmostEqual(t['clad'], 138.6, delta=0.05)
        self.assertAlmostEqual(t['eaves'], 69.9, delta=0.05)
    def test_legacy_reproduces_baseline(self):
        # legacy/model.py를 임시 폴더에 복사해 실행하고 나온 model.json을 기준값과 비교
        self.assertEqual(diff_models(run_legacy(), baseline()), [])
    def test_diff_detects_change(self):
        m = baseline(); m['rows'][0]['n'] += 0.01
        self.assertTrue(diff_models(m, baseline()))
```

- [x] **Step 3:** `python -m unittest discover -s generator/tests -t generator` → 실패 확인(`compare` 없음).
- [x] **Step 4:** `compare.py` 구현.
- [x] **Step 5:** 같은 명령 → 3개 통과.

### Task 2: 집 원본 형식과 Bellara 집 원본

**Files:**
- Create: `generator/fpgen/source.py`, `houses/bellara/house.json`, `docs/house-format.md`, `generator/tests/test_source.py`

**Interfaces:**
- Produces: `source.load_house(path) -> dict` (JSON을 읽고 `validate`를 거친 dict), `source.validate(house) -> None` (문제가 있으면 `source.HouseError(message)`; 메시지에 방·개구부 ID 포함).
- Produces: 집 원본 최상위 키(아래). 뒤 작업은 이 이름을 그대로 쓴다.

```
format: 1
meta:    { id, title, locality, job:{ko,en}, issued, issue, sheets:{plan:[층별], roof, elev:{S,N,W,E}, section, schedule},
           refs:{walls, doors, ceil, eaves}, notes:{scope:[{ko,en}], levels:[{ko,en}], basis:[{ko,en}]} }
coords:  { unitsPerMetre, originX, originZ, baseRL }
levels:  [ { name:{ko,en}, extWall, intWall, extFinish:'render'|'clad', extBase:{drop | dropBelow:[rl,drop], drop, clipToRoof},
             extTop:null | {followRoof, drop}, planCut } ]
rooms:   [ { level, id, name:{ko,en}, tag:{ko,en}, tagAt:[x,z], rl, rects:[[x,z,X,Z]], wet, tileFloor,
             ceiling:{rl} | {followRoof, drop}, zones:[{when:{xLt,xGt,zLt,zGt}, rl}] } ]
openPairs: [[roomId, roomId]]
openings: [ { level, id, axis:'x'|'z', p, c, w, h, sill, panes, style, kind:'window'|'door'|'entryDoor'|'garageDoor',
              baseRL(선택), mullionAt(선택, m 단위 위치 목록) } ]
roofs:   [ { id, level, rects, rlAt:[x, rl], pitchDeg | slope, soffitDrop, gutterSide:'+'|'-' } ]
voids:   { ceiling:[층별 [rect]], floor:[층별 [rect]] }
skylights: [rect]
gridCuts: [rect]
extras:  [ { op:'steps'|'box'|'poly'|'rail'|'battens'|'side'|'downpipe'|'stoneJoints'|'canopy', ...op별 필드 } ]
site:    null | { grade:{...}, ramp:{...}, land:[poly], earth:{...}, foundation:true }
style:   { roofRibUnits, garageSlatUnits }   (없으면 m 기준 기본값)
rules:   { doors:'area'|'count', entryDoor:false, ... }   (1단계에서는 Bellara 현재 동작을 적어 두기만 한다)
```

- [x] **Step 1: 실패하는 시험** `test_source.py`

```python
def test_bellara_loads(self):
    h = load_house(BELLARA)
    self.assertEqual(len(h['levels']), 3)
    self.assertEqual(sum(o['kind'] == 'window' for o in h['openings']), 26)
    self.assertEqual(sum(o['id'].startswith(('D1-', 'D2-', 'D3-')) for o in h['openings']), 10)
    self.assertEqual({r['id'] for r in h['rooms'] if r.get('wet')}, {'bath1', 'bath2', 'ens'})
def test_overlapping_rooms_rejected(self):   # Review Focus 4
    h = minimal_house(); h['rooms'].append({**h['rooms'][0], 'id': 'dup'})
    with self.assertRaisesRegex(HouseError, 'dup'): validate(h)
def test_missing_level_rejected(self):
    h = minimal_house(); h['rooms'][0]['level'] = 5
    with self.assertRaisesRegex(HouseError, 'level'): validate(h)
```

`minimal_house()`는 `tests/helpers.py`의 도우미다(작업 1).

- [x] **Step 2:** 실행 → 실패 확인.
- [x] **Step 3:** `source.py` 구현. `validate`는 필수 키, 층 번호 범위, 방 직사각형 겹침(같은 층에서 서로 다른 방의 직사각형이 넓이를 갖고 겹치면 오류), 개구부 필드를 검사한다.
- [x] **Step 4:** `houses/bellara/house.json` 작성. `legacy/model.py`의 값을 그대로 옮긴다.
  - `room(...)`, `W(...)`, `D(...)` 호출 → `rooms`, `openings`. `bath2`의 RL은 덮어쓴 값 12.30.
  - `base()`의 2층 복도 예외 → `hall2.zones = [{when:{xLt:1169, zGt:466}, rl:13.35}]`.
  - `ceil()` → 가라지 방 `ceiling:{rl:8.60}`, 1층은 방 RL이 10이면 `{rl:13.05}` 아니면 `{rl:11.95}`, 2층은 `{followRoof:'upper', drop:0.25}`.
  - `externalbase()` → 층별 `extBase`: 0층 `{drop:0.1}`, 1층 `{drop:0.18}`, 2층 `{dropBelow:[13, 0.38], drop:0.23, clipToRoof:'lower'}`.
  - 외벽 상단 → 2층 `extTop:{followRoof:'upper', drop:0.19}`.
  - `roof`, `lowroof`, `upper`, `lower` → `roofs`: upper `{rlAt:[903, 17.50], pitchDeg:10, 방향 −}`, lower `{rlAt:[771, 13.24], slope:0.10}`.
  - `obase`의 D1-3 예외 → 그 개구부에 `baseRL:13.35`. W205 멀리언 → `mullionAt:[0.78, 2.02]`.
  - 계단·외부 바닥·난간·스크린·석재·대지·다운파이프 → `extras`, `site`.
  - 문구(주소, 도면 번호, 범위 설명, 층별 외부 설명, 도면 근거)는 `viewer` 원본의 `app.js`·`quote.part`·`page.html`에서 옮겨 `meta`에 넣는다.
- [x] **Step 5:** `docs/house-format.md`에 위 키 표와 각 필드의 뜻, Bellara 예를 적는다.
- [x] **Step 6:** 실행 → 통과.

### Task 3: 벽 도출, 개구부, 벽면과 장부

**Files:**
- Create: `generator/fpgen/core.py`, `generator/fpgen/walls.py`, `generator/tests/test_walls.py`

**Interfaces:**
- Consumes: `source.load_house`, 집 원본 키(작업 2).
- Produces: `core.Builder(house)` — `faces: dict[str, list]`, `lines: dict[str, list]`, `rows: list[dict]`, `names: dict`, 메서드 `v(x, h, z)`, `quad(k, a, b, c, d)`, `line(k, a, b)`, `plate(...)`, `side(...)`, `box(...)`, `key(l, grp, mat, obj)`, `record(l, cat, obj, net, gross=0, deduct=0, sidecode='', ref='', dims='')`, `which(l, x, z)`, `base(l, id, x, z)`, `ceil(l, id, x, z)`, `externalbase(l, id, x, z)`, `roof_rl(roofId, x)`. legacy의 같은 이름 함수와 같은 계산을 한다.
- Produces: `walls.derive(b: Builder) -> list[list[dict]]` (층별 벽 목록, legacy `walls`와 같은 dict 모양), `walls.place_openings(b, walls)`, `walls.build(b, walls)`.

- [x] **Step 1: 실패하는 시험** `test_walls.py`

```python
WALL_CATS = {'walls', 'doors', 'clad', 'render', 'tile'}
def test_wall_rows_match_baseline(self):
    b = Builder(load_house(BELLARA)); w = walls.derive(b); walls.place_openings(b, w); walls.build(b, w)
    mine = [r for r in b.rows if r['c'] in WALL_CATS]
    ref = [r for r in baseline()['rows'] if r['c'] in WALL_CATS]
    self.assertEqual(mine, ref)
def test_wall_faces_match_baseline(self):
    # 재질이 render/walls/cap/door/reveal/metal/garageDoor/glass/frame/tile/entryDoor/clad 인 body 묶음 비교
    self.assertEqual(diff_faces(built(), baseline(), groups=('body',), mats=WALL_MATS), [])
def test_two_level_house(self):                 # Review Focus 1
    b = Builder(two_level_house()); w = walls.derive(b); self.assertEqual(len(w), 2)
def test_opening_off_wall(self):                # Review Focus 3
    h = minimal_house(); h['openings'][0]['c'] = 99999
    with self.assertRaisesRegex(HouseError, h['openings'][0]['id']): build_walls(h)
def test_opening_wider_than_wall(self):         # Review Focus 3
    h = minimal_house(); h['openings'][0]['w'] = 50
    with self.assertRaisesRegex(HouseError, 'span'): build_walls(h)
```

- [x] **Step 2:** 실행 → 실패 확인.
- [x] **Step 3:** `core.py`, `walls.py` 구현. legacy의 벽 도출 루프, `op`, `wallmodel`을 옮기되 층 수는 `len(house['levels'])`, 벽 두께·마감·높이 규칙은 집 원본에서 읽는다. 계산 순서와 식은 legacy와 같게 유지한다(장부 숫자가 정확히 같아야 한다). 2층 복도의 벽 분할(1169)은 방의 `zones` 경계에서 나오게 한다. `ValueError`는 `HouseError`로 바꾸고 개구부 ID를 메시지에 넣는다.
- [x] **Step 4:** 실행 → 통과.

### Task 4: 바닥·천장 셀 분할

**Files:**
- Create: `generator/fpgen/slabs.py`, `generator/tests/test_slabs.py`

**Interfaces:**
- Consumes: `core.Builder`, `walls.derive` 결과.
- Produces: `slabs.grid(xx, zz, classify) -> list[tuple]` (legacy `grid`와 같음, 작업 5·6도 사용), `slabs.build(b, walls)`.

- [x] **Step 1: 실패하는 시험** — `ceil` 장부 줄이 기준값과 정확히 같고, `ceil`·`slab` 묶음의 면이 `tol` 안에서 같다.
- [x] **Step 2:** 실행 → 실패 확인.
- [x] **Step 3:** 구현. 개방부는 `voids`, 스카이라이트는 `skylights`, 보조 분할선은 `gridCuts`, 타일 바닥은 방의 `wet`·`tileFloor`, 경사 계수는 방 천장이 따르는 지붕의 `pitchDeg`(없으면 `slope`)에서 legacy와 같은 식으로 구한다.
- [x] **Step 4:** 실행 → 통과.

### Task 5: 지붕, 이브스, 스카이라이트

**Files:**
- Create: `generator/fpgen/roofs.py`, `generator/tests/test_roofs.py`

**Interfaces:**
- Consumes: `core.Builder`, `slabs.grid`.
- Produces: `roofs.build(b)`. 지붕이 없으면 아무것도 만들지 않는다.

- [x] **Step 1: 실패하는 시험** — `eaves` 장부 줄(대상 `eaves`, `balsoff`)이 기준값과 정확히 같고, `roof` 묶음의 면·선이 `tol` 안에서 같다. 지붕이 없는 `minimal_house()`에서 `roofs.build`가 오류 없이 끝난다.
- [x] **Step 2:** 실행 → 실패 확인.
- [x] **Step 3:** 구현. 발코니 하부 분류에 쓰는 테라스·캐노피 영역은 `extras`의 해당 항목(`balconyCover:true`, `op:'canopy'`)에서 읽는다. 지붕 골 간격은 `style.roofRibUnits`(없으면 0.15 m × 축척).
- [x] **Step 4:** 실행 → 통과.

### Task 6: 외부·대지 요소와 평면(2D) 요소, 전체 일치

**Files:**
- Create: `generator/fpgen/extras.py`, `generator/fpgen/plan.py`, `generator/tests/test_full.py`
- Modify: `generator/fpgen/__init__.py`

**Interfaces:**
- Consumes: 작업 3~5.
- Produces: `fpgen.generate(house: dict) -> dict` — 키 `faces, lines, rows, names, opens, levels` (기준값과 같은 모양). 순서: 벽 → 바닥·천장 → 지붕 → 외부·대지 → 평면 요소 → 창호표.

- [x] **Step 1: 실패하는 시험** `test_full.py`

```python
def test_full_model_matches_baseline(self):
    self.assertEqual(diff_models(generate(load_house(BELLARA)), baseline()), [])
def test_ledger_invariants(self):
    m = generate(load_house(BELLARA)); wet = {'bath1', 'bath2', 'ens'}
    self.assertFalse([r for r in m['rows'] if r['n'] < 0 or r['d'] < 0])
    self.assertFalse([r for r in m['rows'] if r['o'] in wet and r['c'] == 'walls'])
```

- [x] **Step 2:** 실행 → 실패 확인.
- [x] **Step 3:** `extras.py` 구현: `op`별 처리(steps, box, poly, rail, battens, side, canopy, downpipe, stoneJoints), 대지(`site.grade`·`site.ramp` 높이 함수, land 폴리곤, earth 채움, 기초벽). 석재 줄눈은 legacy와 같은 난수 씨앗(41)과 호출 순서를 쓴다.
- [x] **Step 4:** `plan.py` 구현: 벽 단면 띠, 창 유리 띠와 선, 문 여닫이 호.
- [x] **Step 5:** `generate` 조립, 실행 → 통과. 통과하지 못하면 `diff_models`가 내는 첫 차이부터 고친다.

### Task 7: 표시 모델 meta와 명령줄 도구

**Files:**
- Create: `generator/fpgen/__main__.py`
- Modify: `generator/fpgen/__init__.py`, `generator/tests/test_full.py`

**Interfaces:**
- Produces: `generate`가 `meta`를 추가로 낸다: `{ id, title, locality, job, issued, issue, baseRL, levels:[{ko,en}], sheets, refs, notes, roomTags:[{l, id, ko, en, at:[x, y, z]}], has:{exterior, roof, site} }`. `roomTags.at`은 뷰어 좌표(m)다.
- Produces: `python -m fpgen <house.json> -o <model.json>` — 성공하면 층별 분류 합계를 출력하고 0으로 끝난다. `HouseError`면 메시지를 출력하고 1로 끝난다.

- [x] **Step 1: 실패하는 시험**

```python
def test_meta(self):
    m = generate(load_house(BELLARA))['meta']
    self.assertEqual(m['title'], '4 Bellara Avenue'); self.assertEqual(m['baseRL'], 6.0)
    self.assertEqual([l['en'] for l in m['levels']], ['Garage', 'Ground', 'Upper'])
    self.assertEqual(m['has'], {'exterior': True, 'roof': True, 'site': True})
def test_name_fallback(self):                   # Review Focus 5
    h = minimal_house(); h['rooms'][0]['name'] = {'en': 'Room'}
    self.assertEqual(generate(h)['names'][h['rooms'][0]['id']], ['Room', 'Room'])
def test_cli_writes_file(self): ...             # 임시 폴더에 쓰고 JSON으로 읽히는지, 종료 코드 0
def test_cli_reports_error(self): ...           # 잘못된 집 원본 → 종료 코드 1, 메시지에 ID
```

- [x] **Step 2~4:** 실패 확인 → 구현 → 통과. `test_full_model_matches_baseline`은 `meta`를 무시하므로 계속 통과해야 한다.

### Task 8: 뷰어 가져오기와 Bellara 고정값 제거

**Files:**
- Create: `viewer/app.js`, `viewer/quote.js`(원본 `quote.part`), `viewer/style.css`, `viewer/page.html`, `viewer/build.cjs`, `viewer/package.json`, `viewer/check-build.cjs`

**Interfaces:**
- Consumes: 표시 모델 `meta`(작업 7).
- Produces: `node viewer/build.cjs <model.json> <out.html>` — 모델 하나를 담은 단일 HTML.

- [x] **Step 1:** 원본 5개 파일을 복사하고 `npm install`(three 0.177.0, esbuild 0.27.0)한다. `build.cjs`는 모델 경로와 출력 경로를 인자로 받게 고친다.
- [x] **Step 2: 실패하는 시험** `check-build.cjs` — `houses/sample-plan-only`가 아직 없으므로 `minimal` 모델(시험 안에서 `python -m fpgen`으로 생성)로 빌드한 HTML에서 모델 JSON 부분을 뺀 나머지에 `Bellara`, `Narrabeen`, `CC-`, `ISSUE 03`이 없어야 한다.
- [x] **Step 3:** 실행 → 실패 확인.
- [x] **Step 4:** 고정값을 `M.meta`에서 읽게 고친다.
  - 제목·부제·발행일·이슈 표시, 바닥글 → `meta.title`, `meta.locality`, `meta.job`, `meta.issued`, `meta.issue`.
  - `floors()` → `meta.levels`. 층 버튼·층 이름표·층 필터는 층 수만큼 만든다.
  - 도면 번호 표시 → `meta.sheets`(층별 평면, 방위별 입면, 창호표).
  - 평면 보기의 방 이름표와 좌표 변환(`(x-799.8)/46.77165`, `-6`) → `meta.roomTags`.
  - 도장 범위 설명, 층별 외부 설명, 도면 근거 문구 → `meta.notes`.
  - `localStorage` 키 → `fpa.<meta.id>.language`, `fpa.<meta.id>.rates.v1`. CSV 파일 이름과 공유 제목 → `meta.title`.
  - `meta.has`가 거짓인 항목(외부·지붕·지형)은 해당 물량 줄과 외벽 4면 카드를 숨기고 "외부 도면 없음"을 한 줄로 표시한다(한/영).
- [x] **Step 5:** `check-build.cjs` 실행 → 통과.
- [x] **Step 6: 화면 확인** — Bellara 모델로 빌드한 HTML을 브라우저에서 열어 원본 사이트와 비교한다. 확인할 것: 도장 물량 1,013.3 m², 5개 항목 수치, 층 선택 시 수치 변화(1층 375.0 m²), 층 분리·외관·평면 보기, 면 선택 카드, 견적서 탭과 CSV 저장, 한국어/English, 모바일 폭(390). 콘솔 오류가 없어야 한다.

### Task 9: 평면만 있는 시험 집

**Files:**
- Create: `houses/sample-plan-only/house.json`, `generator/tests/test_sample.py`

**Interfaces:**
- Consumes: `fpgen.generate`, 뷰어 빌드.

시험 집: 1층, 천장고 2.7 m, 외벽 0.24 m·내벽 0.09 m, 방 3개(거실 5 × 4 m, 침실 3 × 4 m, 욕실 2 × 2 m — 욕실은 `wet`), 창 2개, 실내 문 2개, 지붕·외부·지형 없음. 축척은 1 m = 100 단위.

- [x] **Step 1: 실패하는 시험**

```python
def test_generates_interior_only(self):          # Review Focus 2
    m = generate(load_house(SAMPLE))
    self.assertEqual({r['c'] for r in m['rows']} - {'walls', 'ceil', 'doors', 'render', 'tile'}, set())
    self.assertEqual(m['meta']['has'], {'exterior': False, 'roof': False, 'site': False})
def test_ceiling_areas(self):
    t = totals(generate(load_house(SAMPLE)))
    # 천장 = 방 안쪽 치수 기준. 손으로 계산한 값을 house.json 옆 주석 문서에 적고 여기서 대조한다.
    self.assertAlmostEqual(t['ceil'], EXPECTED_CEIL, delta=0.05)
def test_bathroom_walls_not_painted(self):
    self.assertFalse([r for r in generate(load_house(SAMPLE))['rows'] if r['o'] == 'bath' and r['c'] == 'walls'])
```

`EXPECTED_CEIL`은 집 원본을 쓴 뒤 벽 두께를 뺀 방 안쪽 넓이를 손으로 계산해 시험 파일에 상수로 적는다.

- [x] **Step 2~4:** 실패 확인 → 집 원본 작성(필요하면 생성기의 빈 항목 처리 보완) → 통과.
- [x] **Step 5: 화면 확인** — 시험 집으로 빌드한 HTML을 열어 내부만 그려지고 "외부 도면 없음"이 보이며 콘솔 오류가 없는지 확인한다.

### Task 10: 두 산출의 차이 정리표

**Files:**
- Create: `docs/reconciliation.md`

스펙 12.3절의 10개 항목마다 다음을 적는다: 두 사이트의 값, 도면에서 다시 확인한 근거(도면 장과 읽은 값), 권고(어느 쪽을 따를지 또는 현장 확인), 수량에 주는 영향(m²). 도면 확인에는 `C:\Users\kjm12\Downloads\4 Bellara Ave NN- CC arch set issue 3.pdf`를 쓴다(읽기만).

- [x] **Step 1:** 1층 앞쪽 천장고(단면 CC-31~33), 클래딩 하단(입면 CC-21~24), 가라지 도어 높이(남측 입면)를 도면에서 다시 잰다.
- [x] **Step 2:** 10개 항목 표를 쓰고, 사용자가 정할 항목을 맨 위에 모은다.
- [x] **Step 3:** 사용자에게 표를 보여 주고 결정을 받는다. 결정은 2단계 시작 전에 Bellara 집 원본과 `rules`에 반영한다(이 계획의 범위 밖).

---

## 전체 검증

- `python -m unittest discover -s generator/tests -t generator` 전부 통과.
- `node viewer/check-build.cjs` 통과.
- 작업 8·9의 화면 확인을 마치고, 확인한 화면·폭·못 한 확인을 보고에 적는다.

---

## 결과 (2026-11-28)

작업 1~10을 마쳤다. 작업 10의 사용자 결정(정리표 1절의 6가지)만 남아 있다.

- 생성기 시험 35개 통과. Bellara 집 원본에서 다시 만든 모델은 기준값과 장부 174줄이 같고 면·선 좌표 차이가 0이다.
- `node viewer/check-build.cjs` 통과.
- 실제 브라우저(헤드리스 Chromium)로 확인: Bellara 새 빌드의 머리글·도장 물량 1,013.3 m²·1층 선택 시 375.0 m²·평면 보기 방 이름표와 도면 번호, 모바일 폭 390의 영어 견적서 화면(가로 넘침 없음), 시험 집의 내부만 표시와 "외부 도면 없음". 콘솔 오류 없음.
- 확인하지 못한 것: 실제 휴대폰, 면 선택 카드와 CSV 저장의 실제 클릭(가짜 DOM 비교로만 확인), 지붕이 z 방향으로 기우는 집.

계획과 달라진 점
- 집 원본 형식에 추가된 것: `zones[].cutWalls`, 지붕 `fall`(낮은 쪽 방향), `skylights[{roof, rect}]`, `site.foundation{level}`, `labels`, `coords.facing`, `style`의 세부 키, extras 연산 `plate`·`joints`, 개구부 `swing`. 설명은 `docs/house-format.md`.
- 표시 모델 `meta`에 추가된 것: `issueTag`, `issueShort`, `scaledOpenings`, `levelTags`, `facing`.
- 뷰어는 모델을 JSON 블록으로 넣고 `viewer/model.js`가 읽는다.

뷰어에 남은 Bellara 모양 (3단계에서 처리)
- 외벽 4면 카드의 입면 스케치 아이콘이 Bellara 모양이다.
- 화면 맞춤이 대지 ID(`drive`, `path`)와 고정된 그림자 범위를 쓴다.
- 평면 보기의 기본 층이 `min(1, 층수-1)`이다.
