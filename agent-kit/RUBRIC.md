# 도면 분석 완료 기준

각 기준은 따로 판정한다. 파일 경로는 모두 `/mnt/session/outputs/` 아래다. 도면은 `/mnt/session/uploads/drawings/plans.pdf`다.

1. **집 원본이 검증을 통과한다.** `house.json`이 있고, `FPGEN_PATH=/mnt/session/uploads/generator python /mnt/session/uploads/tools/fp_validate.py /mnt/session/outputs/house.json`이 종료 코드 0으로 끝난다.
2. **평면의 방이 모두 있다.** 평면도에 이름이 적힌 모든 방·공간(복도, 계단실, 수납, 욕실 포함)이 `house.json`의 `rooms`에 해당 층으로 들어 있고, 평면에 없는 방을 지어내지 않았다.
3. **창호표의 창·문이 모두 배치됐다.** 창호표(또는 평면의 창·문 번호)의 모든 번호가 `openings`에 있고, 번호별 배치 개수가 창호표 수량과 같다. 창호표가 없으면 평면에 그려진 창·문이 모두 있다.
4. **방 경계가 도면 치수와 맞는다.** 도면에 적힌 방 치수나 전체 치수 가운데 적어도 세 개를 `house.json`의 좌표(`coords.unitsPerMetre`로 환산)와 대조했을 때 각각 2% 이내다. 대조한 값과 결과가 `log.md`에 있다.
5. **높이를 도면에서 읽었다.** 층마다 바닥 RL과 방 천장 높이가 도면(평면 RL 표기, 단면, 입면)에서 읽은 값이고 근거 장이 `log.md`에 있다. 도면에 없어 가정한 높이는 기준 6에 따라 `review.json`에 있다.
6. **가정과 의문이 모두 `review.json`에 있다.** `review.json`이 `{"items": [...]}` 형태이고 각 항목에 `id`, `severity`(`check`/`assumed`/`site`), `where`, `message.ko`, `message.en`, `sheet`가 있다. `house.json`에서 도면으로 읽지 않은 값(기본값, 잰 개구부, 근사한 비스듬한 벽, 한 면 안에 섞인 외벽 재료, 외부 도면이 없어 비운 부분)이 하나도 빠짐없이 항목으로 있다.
7. **들어온 도면만큼 만들었다.** 입면·단면 장이 있으면 `levels`의 외벽 재료(`extFinish`, 면마다 다르면 `extFinishBy`)·하단·상단과 `roofs`가 그 도면에 근거해 채워져 있다. 외벽 재료와 도면의 도장 표기(`extPaint`: 도장으로 적혔으면 `true`, 칠하지 않는 마감으로 적혔으면 `false`, 표기가 없으면 칸 없음)를 도면대로 적었고, 범위와 어긋나거나(고른 재료인데 `false`·표기 없음, 고르지 않은 재료인데 `true`) 범위 글이 없을 때 `false`이거나 표기가 없는 외벽은 층·면과 도면의 글 그대로를 적은 `check` 항목으로 `review.json`에 있다. 그런 장이 없으면 `roofs`·`extras`가 비어 있고 `site`가 `null`이며 그 사실이 `review.json`에 있다. 이 기준 아래에 "## 도장 범위" 글이 붙어 있으면, 그 글의 "고른 항목"마다 필요한 자료("고른 항목에 필요한 자료"에 적힌 것: 외벽 재료 `extFinish`·`extFinishBy`, 다운파이프 `extras`의 `downpipe`, 현관문 `kind: "entryDoor"`, 외벽의 여닫이문 `kind: "door"`, 지붕 조각 `roofs` 등)가 `house.json`에 있거나, 없다면 그 항목을 가리키며 이유(무엇을 찾지 못했는지, 어느 장을 봤는지)를 적은 `check` 항목이 `review.json`에 있다. 고르지 않은 항목이라는 이유로 도면에 있는 방·창·문·지붕·외부 요소를 빼지 않았다.
8. **장 목록과 미리보기가 있다.** `sheets/sheets.json`이 PDF의 모든 페이지를 담고, 페이지마다 `sheets/page-NN.png` 미리보기가 있다.
9. **층별 평면 장에 층과 좌표 변환이 있다.** `house.json`에 방이 있는 층마다 `sheets/sheets.json`에 `kind`가 `plan`이고 `level`이 그 층 번호(`levels`의 위치, 0부터)인 장이 있고, 그 장의 표제란 제목이 그 층의 평면이다. 그 장에 `toHouse: {scale, dx, dz}`(숫자, `scale > 0`)가 있고 `log.md`의 그 장 좌표 변환과 같은 값이다. `FPGEN_PATH=/mnt/session/uploads/generator python /mnt/session/uploads/tools/fp_validate.py /mnt/session/outputs/house.json --sheets /mnt/session/outputs/sheets/sheets.json`이 종료 코드 0으로 끝난다. `toHouse`가 없는 층은 `review.json`에 그 층(`where.level`)을 가리키는 `check` 항목이 있고 적지 못한 이유(한 층이 여러 장에 나뉨, 평면이 회전됨 등)가 적혀 있다.
10. **작업 기록이 판독을 설명한다.** `log.md`에 장 목록(페이지, 도면 번호, 제목, 종류), 장별 축척 근거(대조한 치수와 잰 거리), 장별 좌표 변환, 창호표 번호별 수량과 배치 개수 대조 표, 마지막 `fp_validate.py` 결과가 있다.
