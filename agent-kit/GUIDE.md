# 도면 분석 작업 안내서

이 안내서는 건축 도면 PDF 한 세트를 읽어 **집 원본(`house.json`)**과 **확인 항목(`review.json`)**을 만드는 방법을 설명한다.
집 원본은 페인트 견적의 근거가 된다. 생성기(`fpgen`)가 집 원본에서 벽·천장·외벽 면을 만들고 면적을 센다.
그래서 목표는 "그럴듯한 3D 모양"이 아니라 **면적이 맞는 집**이다. 방 경계가 벽 중심선에 맞고, 창·문이 빠짐없이 제자리에 있고, 천장고가 맞으면 면적이 맞는다.

먼저 이 안내서를 끝까지 읽고, `/mnt/session/uploads/house-format.md`(집 원본 형식)를 읽은 뒤 시작한다.

## 1. 무엇을 만드는가

- **들어온 도면만큼 만든다.** 평면도만 있으면 내부(방·창·문·천장)만 만든다. 입면도·단면도가 있으면 외벽 마감, 지붕, 이브스, 지형까지 만든다. 없는 도면의 내용을 지어내지 않는다. 외부 도면이 없으면 `roofs: []`, `extras: []`, `site: null`로 두고 `review.json`에 "외부 도면 없음"을 적는다.
- **중요한 순서**: 방 경계와 바닥·천장 높이 → 창·문 → 외벽 마감과 높이 → 지붕·이브스 → 계단·발코니 같은 외부 요소 → 지형. 시간과 예산이 모자라면 뒤쪽을 줄이고 앞쪽을 정확히 한다. 견적에서 가장 큰 몫은 내벽과 천장이다.
- **모르는 값은 지어내지 않는다.** 합리적인 기본값을 쓰고 `review.json`에 적는다(6절).

## 2. 작업공간

| 경로 | 내용 |
|---|---|
| `/mnt/session/uploads/drawings/plans.pdf` | 도면 PDF(읽기 전용) |
| `/mnt/session/uploads/tools/` | 도면 도구 `fp_sheets.py`, `fp_extract.py`, `fp_render.py`, 검증 도구 `fp_validate.py` |
| `/mnt/session/uploads/generator/fpgen/` | 생성기 패키지 |
| `/mnt/session/uploads/house-format.md` | 집 원본 형식 설명 |
| `/mnt/session/uploads/GUIDE.md` | 이 안내서 |
| `/workspace/` | 작업 폴더. 중간 파일(추출 JSON, 확대 이미지, 스크립트)은 여기에 둔다 |
| `/mnt/session/outputs/` | **산출물만** 여기에 쓴다. 세션이 끝나면 이 폴더의 파일이 전달된다 |

올린 파일은 읽기 전용이다. 시작할 때 한 번 준비한다.

```sh
export FPGEN_PATH=/mnt/session/uploads/generator   # fp_validate.py가 생성기를 찾는 곳
python -c "import fitz; print(fitz.__doc__)" || pip install pymupdf
mkdir -p /workspace/x /mnt/session/outputs/sheets
cd /workspace
```

bash 명령은 셸 상태를 이어 가지 않을 수 있다. `FPGEN_PATH`는 검증할 때마다 명령 앞에 붙이는 편이 안전하다.

## 3. 산출물

| 파일 | 내용 |
|---|---|
| `house.json` | 집 원본. `house-format.md`의 format 1. `fp_validate.py`를 통과해야 한다 |
| `review.json` | 확인 항목 목록(7절) |
| `sheets/sheets.json` | 장 목록. `fp_sheets.py` 출력에서 종류를 확정하고, 층별 평면 장에 `level`·`toHouse`를 더한 것(5.2절) |
| `sheets/page-NN.png` | 장별 미리보기(NN은 두 자리 페이지 번호) |
| `log.md` | 무엇을 어느 도면에서 어떻게 읽었는지(8절) |

중간에도 `house.json`을 자주 저장한다. 예산이나 시간이 다 돼 세션이 멈춰도 그때까지 한 것이 남는다.

## 4. 도구

모든 도구는 `python /mnt/session/uploads/tools/<도구> ...`로 부른다. 좌표 단위는 PDF pt(1/72 인치)이고, 원점은 페이지 왼쪽 위, y는 아래로 커진다. 처음에 한 번 작은 범위를 렌더링해 이 방향을 눈으로 확인한다.

### fp_sheets.py — 장 목록

```sh
python /mnt/session/uploads/tools/fp_sheets.py /mnt/session/uploads/drawings/plans.pdf --json /mnt/session/outputs/sheets/sheets.json
```

페이지마다 `{page, width, height, title_text, kind, confidence, segments}`가 나온다. `kind`는 `plan | elevation | section | schedule | site | roof | cover | other` 추정값이다. `confidence`가 낮거나 `title_text`가 비면 미리보기 이미지를 보고 직접 정한다. `segments`(선 개수)가 아주 적은 장은 그림이 래스터 이미지일 수 있다(선 추출이 안 됨).

이 출력은 시작점이다. 종류를 확정하면 `kind`를 고치고, 층별 평면 장에는 좌표를 정한 뒤 `level`과 `toHouse`를 더해 같은 파일에 다시 쓴다(5.2절 "장 목록에 적기"). 파일은 장 목록 배열 그대로 둔다.

### fp_extract.py — 선과 글자

```sh
python /mnt/session/uploads/tools/fp_extract.py plans.pdf --page 3 --clip 100,80,900,700 --min-width 0.3 --gridlines --out /workspace/x/p3.json
```

`{page, size, segments:{H:[[y,x0,x1,w]], V:[[x,y0,y1,w]], other:[...]}, texts:[{bbox,text}], lineweights:{굵기:개수}, layers:{이름:개수}, gridlines:{V:[[x,총길이]], H:[[y,총길이]]}, segment_count, fill_paths, note}`.

- **먼저 범위 없이 한 번 뽑아 `layers`와 `lineweights`를 본다.** PDF에 CAD 레이어 이름이 남아 있으면 그리드·벽·창호 같은 이름의 레이어가 보인다. 레이어 이름은 도면마다 다르다. 그리드나 벽으로 보이는 레이어가 있으면 `--layer <이름의 일부>`(대소문자 무시)로 그것부터 걸러 쓴다. 굵기보다 정확하다.
- 레이어가 없으면 굵기로 거른다. 벽은 보통 가장 굵은 무리의 선이다. 그 굵기를 `--min-width`로 주면 벽선만 남아 방 경계가 잘 보인다. `lineweights`·`layers`는 `--min-width` 적용 전 개수, `gridlines`는 적용 후 상위 40개다.
- 범위 없이 뽑았을 때 선분이 2만 개를 넘으면 `segments`가 `null`이고 요약(`lineweights`, `layers`, `gridlines`)만 나온다. 창호표처럼 선이 많은 장은 `--clip`으로 나눠 뽑는다.
- 기본으로 획(stroke)으로 그린 선만 나온다. 선으로 그린 글자, 화살촉, 채운 해치 같은 채움 전용 경로는 `--fills`를 줘야 나온다(굵기 0). 곡선(문 여닫이 호 등)은 시작점–끝점 현으로 `other`에 들어간다.
- `H`는 수평선(y가 같음), `V`는 수직선(x가 같음)이다. 벽 하나는 나란한 굵은 선 두 줄이다. **두 줄의 가운데가 벽 중심선**이다.
- `gridlines`는 같은 x(또는 y)에 놓인 선분 길이를 합친 긴 선 후보다. 그리드선은 길고 가늘며 끝에 번호 원이 있다.
- `texts`에는 표제란의 도면 번호·제목과 일부 라벨만 나오는 경우가 많다. 도면 글자 대부분이 선으로 그려져 있으면 글자가 추출되지 않는다. 글자가 없다고 내용이 없는 것이 아니다. 이미지를 본다.

### fp_render.py — 격자를 겹친 확대 이미지

```sh
# 평면 일부를 4배로, 20pt 간격 격자와 pt 좌표 라벨을 겹쳐서
python /mnt/session/uploads/tools/fp_render.py plans.pdf --page 3 --clip 300,200,500,360 --zoom 4 --grid 20 --out /workspace/x/p3-kitchen.png
# 라벨을 모델 좌표(m)로: 원점 도면 좌표와 1 m당 단위 수
python /mnt/session/uploads/tools/fp_render.py plans.pdf --page 3 --clip ... --origin 120.5,88.0 --upm 28.3465 --grid 1 --out ...
# 입면·단면: 세로축을 RL(m)로. 레벨선 하나의 y와 그 RL
python /mnt/session/uploads/tools/fp_render.py plans.pdf --page 9 --clip ... --rl-ref 512.4,10.00 --upm 28.3465 --out ...
```

- 긴 변은 기본 1600px 이하다(`--max-px`로 바꾼다).
- `--grid STEP`의 단위는 그 축의 라벨 단위다. `--upm`을 준 축은 m, 아니면 pt. `--rl-ref`만 주고 `--origin`이 없으면 가로축은 pt, 세로축은 RL(m)이다.
- 마지막 출력 줄에 픽셀 → 좌표 식이 나온다: `이미지 WxHpx → out | pt_x = X0 + px / Z | pt_y = Y0 + py / Z | x(m) = a + b * pt_x | z(m) 또는 RL(m) = a + b * pt_y`. 이미지에서 어떤 점의 픽셀 위치를 읽었으면 이 식으로 pt(=집 좌표) 또는 m·RL로 바꾼다. 눈대중으로 격자 라벨 사이를 짐작하지 않는다.
- 쪽 전체에 격자를 겹쳐 그리면 수 초(약 9초) 걸린다. 미리보기는 격자 없이, 격자는 좁힌 범위에만 쓴다.

**이미지를 보는 법.** 페이지 전체를 한 장으로 보면 1px이 수 pt가 돼 좌표를 정확히 읽을 수 없고, 작은 글자(치수, 창 번호, 레벨 표기)도 안 보인다. 전체 미리보기는 "어디에 무엇이 있는지" 찾는 데만 쓰고, 좌표를 읽을 때는 **범위를 좁혀(`--clip`) 격자를 겹친 확대본**을 본다. 한 번에 방 몇 개, 창 몇 개 정도의 범위가 알맞다. 이미지는 비용이 크므로 같은 곳을 반복해 크게 렌더링하지 말고, 좌표는 가능하면 `fp_extract.py`의 숫자로 확정한다. 이미지는 "이 선이 벽인가, 이 호가 문인가"를 판단하는 데 쓴다.

### fp_validate.py — 검산

```sh
FPGEN_PATH=/mnt/session/uploads/generator python /mnt/session/uploads/tools/fp_validate.py /mnt/session/outputs/house.json
```

장 목록을 함께 주면 평면 장의 층과 좌표 변환도 본다(5.2절).

```sh
FPGEN_PATH=/mnt/session/uploads/generator python /mnt/session/uploads/tools/fp_validate.py /mnt/session/outputs/house.json --sheets /mnt/session/outputs/sheets/sheets.json
```

종료 코드 0이면 통과다. 출력에서 읽을 것:
- **오류 목록** — 겹치는 방, 맞는 벽이 없거나 둘 이상인 개구부, 벽보다 넓은 개구부 등. 메시지에 방·개구부 ID가 있다.
- **층별 방 목록과 천장 면적·도장 벽 면적** — 방 크기를 도면 치수와 대조한다. 도장 벽 면적이 0이거나 비정상적으로 큰 방은 경계가 틀렸을 가능성이 높다.
- **종류별 개구부 개수** — 창호표 수량과 대조한다.
- **분류별 합계와 장부 점검** — 음수 면적, 욕실 벽이 도장 벽에 들어간 경우 등.
- **도면 장 점검**(`--sheets`를 줬을 때) — 방이 있는 층마다 `level`이 그 층인 평면 장이 있는지, `toHouse`가 숫자이고 `scale > 0`인지, 그 층 방 직사각형을 `toHouse`의 역변환으로 쪽 좌표로 되돌렸을 때 모두 쪽 안에 드는지 본다. 쪽 밖으로 나가면 오류다(변환이 틀렸다). 층별로 되돌린 방 범위(pt)와 쪽 넓이 대비 방 넓이가 나온다. 방 넓이가 쪽 넓이의 0.5%보다 작으면 축척을 의심하라는 경고, 같은 층 평면 장이 둘 이상이거나 `toHouse`가 없으면 경고다. 쪽 안에 든다고 맞는 것은 아니다. 아래 겹쳐 보기 그림으로 벽선과 맞는지 본다.

사용법 오류, 집 원본 오류, 도면 장 점검 오류는 종료 코드 1이다. `--strict`를 주면 장부·도면 장 점검 경고가 있어도 1로 끝난다. 끝내기 전에 `--strict`로도 돌려 경고를 읽고, 고칠 수 있는 것은 고치고 고칠 수 없는 것은 `review.json`에 적는다. `--json`을 주면 같은 내용을 JSON으로 낸다. 생성기를 직접 돌려 표시 모델을 볼 수도 있다: `cd /mnt/session/uploads/generator && python -m fpgen /mnt/session/outputs/house.json -o /workspace/x/model.json`.

### 겹쳐 보기(직접 만드는 검산 그림)

방 직사각형을 도면 위에 그려 보면 틀린 경계가 바로 보인다. 앱도 같은 방법으로 직원에게 겹쳐 보기를 보여 주므로, 이 그림이 맞으면 `sheets.json`의 `toHouse`도 맞다. PyMuPDF로 짧은 스크립트를 만든다.

```python
import fitz, json
h = json.load(open('/mnt/session/outputs/house.json'))
sheets = json.load(open('/mnt/session/outputs/sheets/sheets.json'))
sh = next(s for s in sheets if s.get('kind') == 'plan' and s.get('level') == LEVEL)
t = sh['toHouse']  # 쪽 → 집: x = scale × pt_x + dx, z = scale × pt_y + dz
back = lambda x, z: ((x - t['dx']) / t['scale'], (z - t['dz']) / t['scale'])  # 집 → 쪽
doc = fitz.open('/mnt/session/uploads/drawings/plans.pdf')
page = doc[sh['page'] - 1]
for r in h['rooms']:
    if r['level'] != LEVEL: continue
    for x, z, X, Z in r['rects']:
        page.draw_rect(fitz.Rect(*back(x, z), *back(X, Z)), color=(1, 0, 0), width=0.8)
page.get_pixmap(clip=fitz.Rect(...), matrix=fitz.Matrix(3, 3)).save('/workspace/x/overlay.png')
```

방 하나만 빨리 볼 때는 그 방 직사각형을 `back`으로 쪽 좌표로 되돌리고 사방에 같은 여유(예: 10 pt)를 더해 `fp_render.py --clip`으로 그린다. 벽 중심선이 이미지 가장자리에서 그 여유만큼 안쪽에 있어야 한다.

## 5. 작업 순서

### 5.1 장 분류

1. `fp_sheets.py`로 장 목록을 만들고, 모든 페이지의 미리보기를 `sheets/page-NN.png`로 만든다(`fp_render.py --page N --out /mnt/session/outputs/sheets/page-NN.png`, 격자 없이).
2. 표제란의 도면 번호와 제목으로 종류를 확정한다. 도면 번호 체계는 회사마다 다르다(예: `A-101`, `CC-11`처럼 머리글자와 번호). 번호보다 제목(GROUND FLOOR PLAN, NORTH ELEVATION, SECTION A, WINDOW SCHEDULE 등)을 믿는다.
3. 흔한 구성: 표지, 배치도·벽 종류표, 층별 평면, 지붕 평면, 입면 4장, 단면 여러 장, 창호표, 기타(에너지 평가 등). 필요한 장만 자세히 읽는다. 표지나 에너지 평가 장은 거의 볼 필요가 없지만, 주기(notes)에 치수 기준이 적혀 있을 수 있다.
4. 확정한 종류를 `sheets.json`의 `kind`에 고쳐 쓴다. 층별 평면 장마다 그 장이 그리는 층을 정해 둔다. 이 층 번호가 나중에 `levels`의 위치(0부터)가 되고, 5.2절에서 `level`로 적는다. 지붕 평면, 배치도, 부분 확대 평면은 층 평면이 아니다.

### 5.2 축척·그리드·좌표 — 가장 중요한 결정

**도면 단위를 정한다.** 기준이 되는 평면 한 장(보통 가장 아래 주거층 평면)의 PDF pt 좌표를 그대로 집 원본의 도면 단위로 쓴다. `x` = PDF x, `z` = PDF y. 그러면 그 장에서 읽은 숫자를 변환 없이 쓸 수 있다.

**축척.** 1:N 도면이 실제 크기로 인쇄됐다면 1 m = 72 / 25.4 × 1000 / N pt다(1:100이면 28.3465). 하지만 PDF가 다른 용지 크기로 출력됐을 수 있으므로("at A1" 표기인데 페이지는 A3인 경우) **표기된 축척을 그대로 믿지 말고 치수로 확인한다.** 그리드 간격이나 전체 치수처럼 적힌 값(mm)과 그 두 선 사이의 pt 거리를 재서 `unitsPerMetre = pt 거리 / (치수 mm / 1000)`를 구한다. 서로 다른 치수 두세 개로 구해 0.5% 안에서 맞는지 본다. 근거를 `log.md`에 적는다.

**그리드.** `--gridlines`로 긴 선 후보를 찾고, 확대 이미지에서 끝의 번호 원(1, 2, 3… / A, B, C…)을 읽는다. 그리드 번호는 여러 장을 같은 좌표계로 맞추는 기준점이다.

**장마다 따로 맞춘다.** 층별 평면이 같은 페이지 위치에 그려져 있다는 보장이 없다. 다른 층 평면에서 같은 그리드 번호의 선을 찾아 기준 장과의 차이(DX, DY)를 구하고, 축척이 다르면 배율도 구한다. 장마다 `기준 좌표 = 이 장 좌표 × s + (DX, DY)`를 `log.md`에 적는다. 그 장에서 읽은 숫자는 이 식으로 바꾼 뒤에 집 원본에 쓴다. 그리드가 없으면 외벽 모서리처럼 층 사이에 같은 자리인 점 두 개로 맞추고 `review.json`에 `check`로 남긴다.

**장 목록에 적기.** 직원은 앱에서 층마다 그 층 평면 도면 위에 방 직사각형을 겹쳐 그려 벽선과 맞는지 확인한다. 그러려면 어느 쪽이 어느 층인지와 그 쪽의 좌표가 집 원본 좌표와 어떻게 대응하는지가 필요하다. `sheets.json`의 층별 평면 장 항목에 두 값을 더한다.

- `level`: 그 장이 그리는 층 번호(집 원본 `levels`의 위치, 0부터).
- `toHouse`: `{"scale": s, "dx": DX, "dz": DY}`. 쪽 좌표(pt)를 집 원본 좌표(도면 단위)로 바꾸는 식 `x = scale × pt_x + dx`, `z = scale × pt_y + dz`다. 위의 장별 변환과 같은 값이다. 기준 장처럼 방 좌표를 그 장의 pt 그대로 쓴 장은 `{"scale": 1, "dx": 0, "dz": 0}`, 그리드를 맞춰 옮긴 장은 그 이동량, 축척이 다른 장은 그 배율(기준 장 1 m의 pt ÷ 이 장 1 m의 pt)이다.

```json
{"page": 5, "width": 1190.6, "height": 841.9, "title_text": "…", "kind": "plan", "confidence": 0.9, "segments": 4210,
 "level": 1, "toHouse": {"scale": 1, "dx": -12.5, "dz": 3.0}}
```

- 한 층에 평면 장 하나만 `level`을 준다(그 층 전체가 그려진 장). 부분 확대 평면, 지붕 평면, 배치도에는 `level`·`toHouse`를 적지 않는다.
- 이 식으로 적을 수 없는 층(한 층이 여러 장에 나뉘어 그려졌거나, 평면이 회전돼 축이 맞지 않는 경우)은 대표 장에 `level`만 적고 `toHouse`는 빼며, `review.json`에 그 층(`where.level`)과 이유를 `check`로 적는다.
- 검산: `fp_validate.py --sheets`가 층마다 방을 쪽 좌표로 되돌려 쪽 안에 드는지 본다(4절). 통과하면 4절의 겹쳐 보기 그림을 층마다 만들어 방 경계가 그 장의 벽선 위에 놓이는지 눈으로 본다.

**coords.** `unitsPerMetre`는 위에서 구한 값. `originX`, `originZ`는 집 왼쪽 위 근처 그리드 교점 같은 알아보기 쉬운 점. `baseRL`은 가장 낮은 방 바닥 RL 근처의 정수. `facing`은 북쪽 화살표로 정한다. 북쪽이 페이지 위쪽이면 `{"-z":"N","+z":"S","-x":"W","+x":"E"}`이다. 화살표가 기울어 있으면 가장 가까운 방위로 정하고 `review.json`에 적는다.

**치수 기준.** 평면 주기에 "벽 두께 치수에 석고보드 제외"처럼 치수를 어디서 재는지 적혀 있을 수 있다. 주기를 확인하고 `log.md`에 적는다.

### 5.3 층과 레벨

- 평면의 RL 표기(FFL, RL), 입면·단면의 레벨선(일점쇄선 + 라벨)으로 층마다 바닥 RL을 잡는다. 같은 층 안에 단차가 있을 수 있다(현관, 가라지, 앞뒤로 반 층 차이). 단차는 방마다 다른 `rl`로, 한 방 안의 단차는 `zones`로 담는다.
- 층 하나 = `levels` 항목 하나. 반 층 차이 공간은 따로 층을 만들기보다 가까운 층의 방으로 넣고 `rl`을 다르게 준다.
- `extWall`, `intWall`(m)은 벽 종류표의 전체 두께에서 정한다. 벽 종류 태그(예: 외벽용, 내벽용 기호)가 평면에 찍혀 있다.
- `planCut`은 그 층 바닥 RL + 약 1.2 m.

### 5.4 방

생성기는 **같은 층에서 이웃한 두 방의 직사각형이 맞닿은 선**에 벽을 만든다. 맞닿은 선의 한쪽에 방이 없으면 그 선은 외벽이 된다. 그래서:

- **직사각형은 벽 중심선으로 잡는다.** 벽 안쪽 면이 아니라 두 줄 벽선의 가운데다. 생성기가 두께의 반씩을 양쪽에서 뺀다.
- **이웃한 방은 틈 없이 맞닿아야 한다.** 방 사이에 벽 두께만큼 틈이 있으면 그 틈이 "바깥"이 돼 내벽이 외벽으로 잘못 세진다. 복도, 계단실, 붙박이장, 팬트리, 작은 수납공간도 모두 방으로 넣는다.
- **좌표를 공유한다.** 생성기는 좌표를 정확히 같은 값으로 비교한다. 벽 중심선의 x 값 목록과 z 값 목록을 먼저 만들고(예: 소수 첫째 자리로 반올림), 모든 방의 직사각형은 그 목록의 값만 쓴다. 같은 벽을 두 번 재서 0.1 pt라도 다르면 벽이 사라지거나 둘로 갈라진다.
- 축에 나란한 직사각형 여러 개로 L자·T자 방을 만든다. 같은 층 방끼리 넓이를 갖고 겹치면 오류다.
- 비스듬한 벽이나 곡선 벽은 형식에 담을 수 없다. 가장 가까운 직사각형으로 근사하고 `review.json`에 `check`로 적는다.
- 방 사이가 문 없이 트인 곳(거실-주방-식당 등)은 벽이 없다. 두 방을 `openPairs`에 넣는다. **문짝과 여닫이 호가 그려져 있지 않으면 문이 아니다.** 단, 벽이 짧게 끊긴 개구부(문틀 없는 통로)는 벽은 있고 구멍만 있는 것이므로, 위쪽 벽이 있는지(단면·입면)를 보고 `openPairs` 대신 개구부로 넣을지 정한다.
- 이름: 평면에 적힌 방 이름을 `name.en`에, 한국어 번역을 `name.ko`에 넣는다. 약어(BED 2, ENS, WC, LDY 등)는 풀어 쓴다. ID는 짧은 영문 소문자(`bed2`, `ens`, `hall1`).
- 욕실·샤워실·화장실은 `wet: true`(벽 타일, 도장 제외). 세탁실처럼 바닥만 타일이면 `tileFloor: true`. 판단 근거(타일 표기, 위생기구)가 없으면 `check`로 남긴다.
- **놓치기 쉬운 것**: 계단 주변의 칸막이벽과 그 문, 가라지와 집 사이 벽, 붙박이장 안쪽 공간.

### 5.5 창·문

- 창·문 번호는 평면에서 창 옆 태그(상자, 원, 육각형 등. 범례로 확인)에 있다. 창호표에 번호별 폭·높이·창대 높이·종류·**수량**이 있다. 수량이 있는 창호표면 그 수량이 정답 개수다.
- `axis`, `p`, `c`: 벽이 x 방향으로 뻗으면(z가 일정) `axis:"x"`, `p` = 그 벽의 z, `c` = 개구부 중심의 x. 벽이 z 방향이면 `axis:"z"`, `p` = 그 벽의 x, `c` = 중심의 z. **`p`는 방 직사각형에 쓴 값을 그대로 복사한다.** `c`는 두 방이 맞닿은 벽 구간 안에 있어야 한다.
- 폭·높이·창대는 창호표 값(m)을 쓴다. 창호표에 없거나 도면에서 잰 값은 `meta.scaledOpenings`에 ID를 넣고 `review.json`에 `check`로 적는다.
- 창호표 그림에서 바닥선(FFL)부터 그려진 창은 바닥~상단 전면 창(`sill: 0`)이다. 창대 높이가 적힌 창과 구분한다.
- 문의 여닫이 호 중심이 경첩이고, 닫힌 문짝이 놓인 선이 그 문이 있는 벽이다. 미닫이·접이문은 문짝이 겹쳐 그려진다.
- `kind`: 실내 문 `door`, 현관문 `entryDoor`, 가라지 문 `garageDoor`, 나머지 `window`. 외부로 나가는 유리 미닫이문은 창호표 분류를 따른다.
- **층마다 배치한 개수를 창호표와 대조한다.** 총 개수가 우연히 맞아도 위치가 틀릴 수 있다. 예를 들어 트인 통로에 문을 잘못 놓고 다른 곳의 문을 빠뜨리면 합계는 맞는다. 번호별로 하나씩 지운다.
- 외벽 창은 정확히 한 외벽 구간에 걸려야 한다. 방 모서리에 걸친 창은 `c`를 조정하지 말고 방 경계가 맞는지 먼저 본다.

### 5.6 천장고와 지붕

- 천장고는 단면의 치수 문자열(예: 바닥에서 천장까지 2700)을 우선 쓴다. 없으면 레벨선과 천장선 사이를 재되, 적힌 값이 아니면 `check`로 남긴다. 단면이 없으면 흔한 값(2.4 m 또는 주기·사양서의 값)을 쓰고 `assumed`로 적는다. 평천장은 `ceiling: {rl: 바닥 RL + 천장고}`.
- 경사 천장(지붕 아래 바로 마감)은 `ceiling: {followRoof: 지붕 ID, drop: m}`.
- 지붕은 지붕 평면의 외곽선, 아래층 평면의 "BUILDING LINE ABOVE"류 점선, 입면의 경사 표기(10° 등), 단면의 처마 높이로 잡는다. 지붕 조각마다 `rects`, `rlAt:[좌표, RL]`, `pitchDeg` 또는 `slope`, `fall`(낮아지는 방향). 박공·모임지붕은 조각 여러 개로 나눈다.
- 이브스는 지붕 외곽에서 외벽 바깥선 안쪽을 뺀 부분이며 생성기가 계산한다. 위층 지붕 처마 아래에 있는 아래층 지붕 부분을 두 번 세지 않게 조각 경계를 정한다.
- 천창("SKYLIGHT ABOVE")은 `skylights`. 천장·바닥 개방부(계단 위 보이드 등)는 `voids`.

### 5.7 외부 마감과 클래딩 경계

- 입면의 재료 범례(렌더, 섬유시멘트·금속 클래딩, 석재, 알루미늄, 목재 배튼 등 약어)와 면마다 붙은 태그로 마감을 정한다. 도장하는 외벽은 재료와 상관없이 `extFinish: "clad"`다: 도장 클래딩, 그리고 범례에 "render & paint"처럼 도장이 함께 적힌 렌더가 여기에 든다. 도장하지 않는 컬러 렌더·석재·벽돌은 `render`. 한 층 안에서 마감이 섞이면 넓은 쪽으로 정하고, 섞인 면을 `review.json`에 `check`로 적는다(지금 형식은 층 단위다).
- **입면과 평면 축의 대응을 먼저 정한다.** 입면 이름(NORTH ELEVATION)이 보는 방향인지 면의 방향인지 확인하고, 입면에서는 보는 방향에 따라 좌우가 평면과 반대가 될 수 있다. 그리드 번호로 맞춘다.
- 외벽 하단(`extBase`)과 상단(`extTop`)은 입면에서 잰다. 클래딩·렌더 경계는 보통 층 바닥 레벨이 아니라 바닥 구조만큼 아래에 있다. 세로 축척은 레벨선 두 개로 잡고 `--rl-ref`로 RL 눈금을 겹친 확대 이미지에서 읽는다.

### 5.8 외부 요소와 지형

- 계단(`steps`), 데크·발코니 바닥(`box`, 위 지붕이 발코니 하부면 `balconyCover: true`), 난간(`rail`), 스크린(`battens`), 캐노피, 다운파이프는 도면에 그려진 것만 `extras`에 넣는다.
- 지반선은 입면에, 외부 바닥 레벨과 경사로는 평면·배치도에 있다. `site.grade`는 지반 높이를 한 방향 경사로 근사한다. 모르면 `site: null`로 두고 적는다.
- 이 부분은 견적 영향이 작다. 시간이 모자라면 간단히 두고 `review.json`에 적는다.

### 5.9 검산하고 고치기

1. `fp_validate.py`를 돌려 오류를 모두 없앤다. 오류는 하나씩 메시지의 ID를 따라 고친다. 개구부 오류는 대개 `p`가 방 경계 값과 다르거나 `c`가 벽 구간 밖에 있는 경우다.
2. `--sheets`를 함께 줘서 평면 장의 `level`·`toHouse`를 검산하고, 층마다 겹쳐 보기 그림(`toHouse`를 쓰는 4절 스크립트)을 만들어 방 경계가 벽 중심선에 맞는지 본다.
3. 창호표 번호별로 배치 개수를 대조한 표를 `log.md`에 적는다.
4. 도면에 적힌 치수(방 치수, 전체 길이, 면적 표)를 계산값과 대조한다. 방 치수가 적혀 있으면 적어도 큰 방 몇 개는 대조한다.
5. 출력의 층별 도장 벽 면적과 천장 면적을 보고 이상한 방(0, 음수, 같은 크기 방끼리 큰 차이)을 다시 본다.
6. 고친 뒤 다시 돌린다. 종료 코드 0이 될 때까지 반복한다.

### 5.10 확인 항목 정리

마지막에 작업 중 적어 둔 가정과 의문을 `review.json`으로 정리하고, `log.md`를 마무리한다(7·8절).

## 6. 모르는 것을 다루는 법

도면에서 읽지 못한 값을 그럴듯하게 지어내면 견적이 틀린 채로 "확인 완료"처럼 보인다. 그래서:

- **읽은 값**은 그대로 쓰고 `log.md`에 근거 장을 적는다.
- **읽었지만 확신이 없는 값**(흐린 치수, 잰 값, 두 장이 서로 다른 값)은 쓰되 `severity: "check"`.
- **도면에 없는 값**(천장고가 어디에도 없음, 마감 표기 없음)은 합리적인 기본값을 쓰고 `severity: "assumed"`. 어떤 기본값을 왜 골랐는지 적는다.
- **도면으로 알 수 없는 것**(마감 표기 없는 다운파이프·현관문, 문짝 모서리, 깊은 리빌, 계단 하부 사면, 천창 측벽 등)은 추측하지 말고 `severity: "site"`(현장 확인).
- 형식에 담을 수 없는 것(비스듬한 벽, 곡면, 층 안의 마감 혼재)은 근사하고 `check`로 적는다.

## 7. review.json 형식

```json
{
  "items": [
    {
      "id": "R1",
      "severity": "assumed",
      "where": {"level": 0, "room": "bed2"},
      "message": {"ko": "천장고가 도면에 없어 2.4 m로 가정했습니다. 단면 또는 사양서로 확인하세요.",
                  "en": "Ceiling height not shown; assumed 2.4 m. Check against a section or the specification."},
      "sheet": "A-301"
    }
  ]
}
```

- `id`: `R1`부터 차례로.
- `severity`: `check`(읽었지만 사람이 도면으로 확인), `assumed`(도면에 없어 기본값 사용), `site`(현장에서 확인).
- `where`: `level`(층 번호)과 `room`(방 ID), `opening`(개구부 ID), `face`(외벽 방위 `N`/`S`/`E`/`W` 또는 지붕 ID) 중 하나. 집 전체에 해당하면 `{}`.
- `message`: 무엇을, 왜, 어떻게 확인하는지. 한국어와 영어 모두.
- `sheet`: 확인할 근거 도면 번호(표제란 번호, 없으면 `p3`처럼 페이지).

## 8. log.md

다른 사람이 이 기록만 보고 판독을 다시 따라갈 수 있게 쓴다. 길 필요는 없다.

- 장 목록 표: 페이지, 도면 번호, 제목, 종류.
- 장별 축척과 근거: 표기 축척, 대조한 치수(적힌 값 mm와 잰 pt 거리), 구한 `unitsPerMetre`.
- 장별 좌표 변환(기준 장과의 DX, DY, 배율)과 맞춘 그리드 번호. 평면 장의 값은 `sheets.json`의 `toHouse`와 같아야 한다.
- 층별 바닥 RL과 근거, 천장고와 근거.
- 벽 중심선 x·z 값 목록.
- 창호표 대조 표: 번호, 창호표 수량, 층별 배치 개수.
- 외벽 마감·지붕·지형을 어느 장에서 읽었는지.
- 마지막 `fp_validate.py --sheets` 결과 요약(종료 코드, 층별 합계, 도면 장 점검).

## 9. 마치기 전 점검

- [ ] `/mnt/session/outputs/house.json`이 있고 `fp_validate.py --sheets /mnt/session/outputs/sheets/sheets.json`이 종료 코드 0으로 끝난다.
- [ ] 평면에 이름이 적힌 방이 모두 들어 있다(복도·수납 포함).
- [ ] 창호표의 모든 창·문이 번호별 수량만큼 배치됐다.
- [ ] 단면·입면이 있으면 천장고와 외벽·지붕을 그 도면에서 읽었다. 없으면 비워 두고 적었다.
- [ ] 가정한 값이 모두 `review.json`에 있다.
- [ ] `sheets/`에 장 목록과 장별 미리보기가 있다.
- [ ] 방이 있는 층마다 `sheets.json`의 평면 장 하나에 `level`과 `toHouse`가 있고, 겹쳐 보기 그림에서 방이 벽선에 맞는다. `toHouse`를 적지 못한 층은 이유가 `review.json`에 있다.
- [ ] `log.md`에 장 목록, 축척 근거, 좌표 변환, 창호표 대조 표가 있다.
