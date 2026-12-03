# 집 원본 형식 (house.json, format 1)

집 한 채를 적는 JSON이다. 생성기(`python -m fpgen house.json -o model.json`)가 이것을 표시 모델(면·선·장부)로 바꾼다.
예시는 `houses/bellara/house.json`(4 Bellara Avenue)이다. 파일은 UTF-8이다.

## 단위

- 평면 좌표(x, z)는 **도면 단위**다. `coords.unitsPerMetre`가 1 m의 도면 단위 수다(Bellara 46.77165).
- 개구부 폭·높이·창대, 벽 두께, 떨어뜨림(`drop`)은 **m**다.
- 높이와 레벨은 **RL(m)**이다.
- 직사각형(rect)은 `[x, z, X, Z]`이고 `x < X`, `z < Z`다.
- "도면 단위"라고 적힌 style·extras 값(난간 기둥, 다운파이프 굵기 등)은 도면 단위다.

## 최상위 키

| 키 | 필수 | 뜻 |
|---|---|---|
| `format` | 예 | 형식 번호. 지금은 1. |
| `meta` | | 제목·주소·도면 번호·문구. 계산에는 `meta.refs`만 쓴다(장부의 근거 도면). |
| `coords` | 예 | 도면 좌표 → m 변환과 방위. |
| `levels` | 예 | 층 목록(개수 제한 없음). 층 번호는 목록 위치(0부터). |
| `rooms` | 예 | 방 목록. 순서가 의미 있다(아래 `rooms`). |
| `openPairs` | | 벽 없이 트인 방 쌍 `[[방, 방], ...]`. |
| `openings` | | 창·문. 한 번만 적으면 벽 양쪽 방에 반영된다. |
| `roofs` | | 지붕 조각. 없으면 지붕·이브스·거터를 만들지 않는다. |
| `voids` | | 천장·바닥 개방부(층별). |
| `skylights` | | 스카이라이트. |
| `gridCuts` | | 바닥·천장 칸을 나눌 때 더할 보조 경계선(rect). 면 모양만 바뀐다. |
| `labels` | | 방이 아닌 대상의 이름 `{ID: {ko, en}}`(외부 요소, 지붕, 대지 등). |
| `extras` | | 계단·외부 바닥·난간·스크린·석재·다운파이프 등. 목록 순서대로 그린다. |
| `site` | | 대지 높이 함수, 대지 폴리곤, 흙 채움, 기초벽. 없으면 `null`. |
| `style` | | 그림용 간격(도면 단위). 없으면 m 기준 기본값. |
| `rules` | | 쓰지 않는다. 생성기는 읽지 않고 모든 분류를 언제나 잰다. 무엇을 칠할지(도장 범위)는 앱이 집마다 저장한다(`houses.estimate.scope`). 예전 집에 남아 있어도 괜찮다. |

## meta

```
{ id, title, locality, job:{ko,en}, issued, issue,
  issueTag, issueShort,                       머리글 배지·바닥글의 발행 표기(없으면 issue)
  scaledOpenings:[개구부 ID],                  창호표가 아니라 도면에서 잰 개구부(창호 표에 * 표시)
  sheets:{ plan:[층별 도면 번호], planAll, roof, elev:{S,N,W,E}, section, schedule },
  refs:{ walls, doors, ceil, eaves },          장부 줄의 ref 값
  notes:{ scope:[{ko,en}], levels:[층별 {ko,en}], basis:[{ko,en}] } }
```

- `id`는 뷰어의 브라우저 저장소 키(`fpa.<id>.language`, `fpa.<id>.rates.v1`)에 쓴다.
- `sheets`·`notes`의 항목은 모두 선택이다. 없으면 뷰어가 해당 표시를 비우거나 숨긴다.
- 표시 모델 `meta`에는 위 값과 함께 `levels`(층 이름), `levelTags`(층 이름표 위치), `facing`(방위), `roomTags`, `has`가 들어간다.

## coords

| 필드 | 뜻 | Bellara |
|---|---|---|
| `unitsPerMetre` | 1 m의 도면 단위 수 | 46.77165 |
| `originX`, `originZ` | 표시 모델 원점이 되는 도면 좌표 | 799.8, 293.0 |
| `baseRL` | 표시 모델 높이 0의 RL | 6 |
| `facing` | 외벽이 바라보는 쪽 → 방위(N/S/E/W). 키는 `-x`, `+x`, `-z`, `+z` | `{"-z":"E","+z":"W","-x":"N","+x":"S"}` |

`facing`이 없으면 `-z`=N, `+z`=S, `-x`=W, `+x`=E로 본다.

## levels

| 필드 | 뜻 | Bellara 예 |
|---|---|---|
| `name` | `{ko, en}` | `{"ko":"2층","en":"Upper"}` |
| `extWall`, `intWall` | 외벽·내벽 두께(m) | 0.1, 0.09 |
| `extFinish` | 외벽 재료: `clad`(클래딩 보드), `render`(렌더), `brick`(벽돌), `other`(석재처럼 칠하지 않는 마감). 외벽 바깥면의 장부 분류와 면 재질 이름이 이 값이다. 그 밖의 값은 오류. 칠할지는 적지 않는다(렌더·벽돌도 칠할 수 있고, 칠할지는 앱의 도장 범위와 물량표 선택이 정한다). 도면의 도장 표기는 `extPaint`에 적는다 | 2층 `clad` |
| `extPaint` | 선택, 불리언. 도면(재료 범례·입면 태그)이 그 층 외벽의 도장을 어떻게 적었는가. `true`: 도장으로 적었다(예: "RENDER & PAINT"), `false`: 칠하지 않는 마감으로 적었다(예: 컬러 렌더, 치장 벽돌), 칸이 없음: 도면에 표기가 없다. 불리언이 아니면 오류(`null`도 안 된다. 표기가 없으면 칸을 뺀다). **생성기는 수량에 쓰지 않는다.** 앱이 사용자에게 보여 주는 참고 값이다 | `true` |
| `extFinishBy` | 선택. 방위별 외벽 재료 덮어쓰기 `{"N":"brick"}`. 키는 `N`·`S`·`E`·`W`(`coords.facing`으로 정한 외벽 방위), 값은 `extFinish`와 같다. 없는 방위는 `extFinish` | `{"N":"brick","E":"render"}` |
| `extBase` | 외벽 바깥면 하단 = 방 바닥 − `drop`. `dropBelow:[rl, d]`이면 바닥이 rl보다 낮을 때 d를 쓴다. `clipToRoof`가 있으면 그 지붕 영역 안에서는 지붕면보다 내려가지 않는다. | `{"dropBelow":[13,0.38],"drop":0.23,"clipToRoof":"lower"}` |
| `extTop` | 외벽 바깥면 상단. `null`이면 방 천장, `{followRoof, drop}`이면 지붕면 − drop | `{"followRoof":"upper","drop":0.19}` |
| `planCut` | 평면 보기 단면 높이(RL) | 17.8 |
| `labelAt` | 선택. 층 분리 보기의 층 이름표 위치 `[x, z, RL]`. 없으면 그 층 방들의 x 가운데, 가장 큰 z, 가장 낮은 바닥 + 1 m | `[1075.75274, 812.16531, 14.9]` |

## rooms

| 필드 | 뜻 |
|---|---|
| `level`, `id` | 층 번호, 방 ID(집 안에서 유일) |
| `name` | `{ko, en}`. 한쪽이 없으면 있는 쪽, 둘 다 없으면 ID로 표시 |
| `tag`, `tagAt` | 평면 보기 짧은 이름표 `{ko, en}`와 위치 `[x, z]`. `tagAt`이 없으면 이름표 없음 |
| `rl` | 바닥 RL |
| `rects` | 축에 나란한 직사각형 묶음. **같은 층의 다른 방과 넓이를 갖고 겹치면 오류**다 |
| `wet` | 욕실(벽은 `tile`, 바닥은 타일, 벽 도장 제외) |
| `tileFloor` | 욕실이 아니지만 바닥이 타일(예: 세탁실) |
| `ceiling` | `{rl}` 평천장, 또는 `{followRoof, drop}` 지붕면 − drop의 경사 천장(면적에 경사 계수 적용) |
| `zones` | 방 안에서 바닥 높이가 다른 구역 `[{when, rl, cutWalls}]` |

- `zones[].when`: `xLt`, `xGt`, `zLt`, `zGt` 조건(모두 만족해야 함, 경계 미포함).
- `zones[].cutWalls`: 구역 경계에서 벽면을 나눌 벽 방향 목록. 기본 `["x","z"]`. Bellara `hall2`는 legacy와 같게 `["x"]`.
- 방 순서: 벽을 찾을 때 뒤에 적힌 방부터 본다. 방이 겹치지 않으면 결과에 영향이 없다.

Bellara 예: `{"level":2,"id":"hall2",...,"rl":12.3,"zones":[{"when":{"xLt":1169,"zGt":466},"rl":13.35,"cutWalls":["x"]}]}`

## openings

| 필드 | 뜻 |
|---|---|
| `level`, `id` | 층 번호, 창호 번호 |
| `axis`, `p` | 놓인 벽: `axis:"x"`는 z = p인 벽(x 방향으로 뻗음), `"z"`는 x = p인 벽 |
| `c` | 벽을 따라 잰 중심 위치(도면 단위). 이 위치가 벽 하나 위에 정확히 있어야 한다 |
| `w`, `h`, `sill` | 폭·높이·창대(m) |
| `panes`, `style` | 분할 수, 모양(`awn`, `slide`, `fixed`, `fold`, `swing`, `low`, `door`) |
| `kind` | `window`(창), `door`(여닫이문), `entryDoor`(현관문), `garageDoor`(가라지 문, 슬랫. 산정 제외). 산정은 아래 "장부 분류와 단위" |
| `baseRL` | 선택. 문 아래 기준 RL(기본은 양쪽 방 중 낮은 바닥) |
| `mullionAt` | 선택. 중간 문설주 위치(m, 왼쪽 끝부터) |
| `swing` | 선택. 평면 여닫이 호를 그릴지. 기본은 `door`·`entryDoor`면 그림 |

개구부를 둘 벽이 없거나 둘 이상이면, 또는 개구부가 벽보다 넓으면 개구부 ID를 담은 오류를 낸다.

## roofs

`{ id, level, rects, rlAt:[좌표, RL], pitchDeg | slope, fall, soffitDrop }`

- 지붕면 RL = `rlAt`의 RL ± (좌표 − `rlAt` 좌표) / unitsPerMetre × 기울기. 기울기는 `tan(pitchDeg)` 또는 `slope`.
- `fall`: 낮아지는 방향 `+x`, `-x`, `+z`, `-z`. 거터는 낮은 쪽 가장자리에 단다.
- `soffitDrop`: 이브스 하부·페이샤 깊이(m, 기본 0.18).
- 칸 분류: 윗층 방이 덮으면 없음, 같은 층 방 위면 지붕, `balconyCover` extras 위면 발코니 하부, 나머지는 이브스.

Bellara: lower `{"rlAt":[771,13.24],"slope":0.1,"fall":"-x"}`, upper `{"rlAt":[903,17.5],"pitchDeg":10,"fall":"+x"}`.

## voids, skylights, gridCuts

- `voids.ceiling[층]`, `voids.floor[층]`: 그 층 천장·바닥에서 뺄 rect 목록.
- `skylights`: `[{roof, rect}]`. 그 지붕 층의 천장에서 빠지고 지붕에 유리와 틀을 그린다. 이름은 `SK1`부터.
- `gridCuts`: 모든 층 바닥·천장 칸에 더할 경계선 rect.

## extras

모든 항목에 `op`, 대부분 `level`, `obj`(장부·선택용 대상 ID)가 있다. `group`은 기본 `body`(대지 요소는 `site`).
높이 `rl`에는 숫자, `"grade"`, `"ramp"`, `{"fn":"ramp","add":0.008}`을 쓸 수 있다.

| op | 필드 | 뜻 |
|---|---|---|
| `steps` | `from:[x,z]`, `to:[X,Z]`, `rl:[h,H]`, `count`, `axis` | 계단 디딤판과 줄눈 |
| `box` | `mat`, `rect`, `rl:[h,H]`, `balconyCover` | 상자(외부 바닥, 석재 등). `balconyCover:true`면 그 위 지붕 칸이 발코니 하부 |
| `canopy` | `rect`, `rl:[h,H]` | 유리 캐노피. 지붕 칸 경계에도 쓴다 |
| `poly` | `mat`, `pts`, `rl` | 다각형 바닥(귀 자르기) |
| `plate` | `mat`, `rect`, `rl` | 판 |
| `side` | `mat`, `from`, `to`, `rl:[h,H]`, `rl2:[끝 하단, 끝 상단]` | 세운 면(옹벽 등) |
| `rail` | `from`, `to`, `rl`, `post`(도면 단위) | 유리 난간과 기둥 |
| `battens` | `from`, `to`, `rl`, `h`, `half`, `spacing`(도면 단위) | 스크린 각재 |
| `joints` | `mat`, `axis`, `range:[시작,끝,간격]`, `span:[a,b]`, `rl` | 반복 줄눈 선 |
| `downpipe` | `at:[x,z]`, `rl`(하단), `roof`, `half`(도면 단위) | 상단은 그 지붕면 |
| `stoneJoints` | `seed`, `col`, `row`, `jitter`, `panels:[{level,obj,x,z:[z0,z1],rl:[y0,y1]}]` | 불규칙한 석재 줄눈(같은 seed면 같은 모양) |

## 장부 분류와 단위

표시 모델의 장부 줄(`rows`)은 `{l, c, o, n, g, d, a, ref, dim}`이다(`l` 층, `c` 분류, `o` 대상, `n` 순수량, `g` 총수량,
`d` 공제, `a` 외벽 방위, `dim` 치수 글). 길이 분류 줄에만 `u: "m"`이 있고, 나머지는 면적(m²)이다. 벽 줄에는 뷰어가 면을 찾는
`f0`·`f1`이 붙는다. 생성기는 도장 범위와 상관없이 아래 분류를 모두 낸다. 표시 모델 `meta.gen`이 2이면 새 분류 줄이 들어 있다.

| 분류 | 단위 | 대상 `o` | 산정 |
|---|---|---|---|
| `walls` | m² | 방 | 실내 벽(욕실 제외) |
| `tile` | m² | 방 | 욕실(`wet`) 벽. 칠하지 않음 |
| `ceil` | m² | 방 | 천장 |
| `clad`, `render`, `brick`, `other` | m² | `fac` + 방위 | 외벽 바깥면. 분류 = 그 면의 재료(`extFinishBy` → `extFinish`) |
| `eaves` | m² | `eaves`, `balsoff` | 이브스·발코니 처마 하부 |
| `entry`, `entryExt` | m² | 개구부 | 현관문 실내 면, 바깥 면 각 폭 × 높이 한 면 |
| `doors` | m² | 개구부 | 여닫이문. 실내 벽이면 양면(폭 × 높이 × 2), 외벽이면 실내 면 한 면 |
| `doorsExt` | m² | 개구부 | 외벽에 달린 여닫이문의 바깥 면 한 면 |
| `win`, `winExt` | m² | 개구부 | 창 실내 면, 바깥 면 각 한 면. 실내 벽의 창은 `win`에 양면 |
| `arch`, `archExt` | m | 개구부 | 아키트레이브. 문·현관문 2h + w, 창 2(w + h). 개구부마다 한 줄. 실내 벽이면 `arch`에 양쪽을 합쳐 × 2, 외벽이면 `arch`(실내 쪽)와 `archExt`(바깥쪽) 한 번씩 |
| `skirt` | m | 방 | 걸레받이. 벽면 아래 줄눈 선(바닥 + 85 mm)을 긋는 구간의 벽 방향 길이. 바닥까지 내려오는 문·창 폭은 빠지고 욕실 벽에는 없다. 벽면마다 한 줄. 줄과 함께 같은 구간에 바닥부터 85 mm 높이의 띠 면(`층\|body\|skirt\|방 ID`, 재질 `skirt`)을 낸다. 뷰어는 계단 줄눈과 섞인 `joint` 선 대신 이 띠로 걸레받이를 칠한다 |
| `fascia` | m | `fascia` | 지붕마다 한 줄. 지붕의 바깥 가장자리만(기우는 방향 가장자리는 경사 길이). 위층 벽과 맞닿는 가장자리는 세지 않는다(면은 그곳에도 그린다) |
| `gutter` | m | `fascia` | 지붕마다 한 줄. 낮은 쪽 바깥 가장자리 길이. 위층 벽과 맞닿는 가장자리는 세지 않는다 |
| `downpipe` | m | extras의 `obj` | 다운파이프마다 한 줄. 길이 = 지붕면 RL − 하단 `rl` |

가라지 문(`garageDoor`)은 어느 분류에도 적지 않는다. 외벽인지는 개구부가 놓인 벽의 한쪽이 바깥인지로 정한다.

## site

| 필드 | 뜻 | Bellara |
|---|---|---|
| `grade` | 지반 높이 = clamp(RL − (좌표 − 기준)/unitsPerMetre × perMetre, min, max) | `{"rlAt":[799,9.93],"fall":"+x","perMetre":0.215,"min":5.25,"max":10.05}` |
| `ramp` | x를 따라 구간별로 낮아지는 경사로 `{rl, from, segments:[[끝, 떨어지는 높이]]}` | `{"rl":6.0,"from":1652,"segments":[[1976,0.14],[2327,0.56]]}` |
| `land` | `grade` 높이의 대지 폴리곤 목록(층 0) | 3개 |
| `earth` | 흙 채움: `xs`·`zs` 칸 중 `xLt`보다 왼쪽, `clear` 층 방이 없고 `under` 층 방 아래이거나 `also` 안인 칸. 높이 = min(grade, `cap`의 첫 일치 RL) | |
| `foundation` | `{level}`: 그 층 외벽을 지반까지 내리는 기초벽 | `{"level":1}` |

## style (도면 단위)

`roofRibUnits`(지붕 골 간격), `gutterHalfUnits`(거터 반폭), `skylightFrameUnits`(천창 틀 폭),
`garageSlatUnits`(가라지 도어 슬랫 간격), `garageSlatOffsetUnits`(슬랫 선을 벽면에서 띄우는 거리).

## Bellara에서 legacy와 달리 적은 것

- `garage`와 `st0`, `living`과 `laundry`는 legacy에서 직사각형이 겹쳤다(뒤에 적힌 방이 이김). 겹침을 오류로 보므로
  `garage`, `living`의 직사각형을 같은 좌표만 써서 겹치지 않게 나눴다. 벽·면·장부 결과는 같다.
