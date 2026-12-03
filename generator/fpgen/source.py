"""집 원본(house.json) 읽기와 검사."""
import json
from pathlib import Path

KINDS = ('window', 'door', 'entryDoor', 'garageDoor')
EXT_FINISHES = ('clad', 'render', 'brick', 'other')     # 외벽 재료. 장부 분류·면 재질 이름과 같다
DIRECTIONS = ('N', 'S', 'E', 'W')


class HouseError(ValueError):
    """집 원본이 잘못됐을 때. 메시지에 방·개구부 ID를 담는다."""


def load_house(path):
    house = json.loads(Path(path).read_text(encoding='utf-8'))
    validate(house)
    return house


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _rect(r):
    return isinstance(r, (list, tuple)) and len(r) == 4 and all(map(_num, r)) and r[0] < r[2] and r[1] < r[3]


def _overlap(r, q):
    return min(r[2], q[2]) > max(r[0], q[0]) and min(r[3], q[3]) > max(r[1], q[1])


def validate(house):
    for k in ('format', 'coords', 'levels', 'rooms'):
        if k not in house:
            raise HouseError(f'필수 키 {k}가 없습니다')
    for k in ('unitsPerMetre', 'originX', 'originZ', 'baseRL'):
        if not _num(house['coords'].get(k)):
            raise HouseError(f'coords.{k}가 숫자가 아닙니다')
    levels = house['levels']
    if not isinstance(levels, list) or not levels:
        raise HouseError('levels가 비어 있습니다')
    for i, lv in enumerate(levels):
        for k in ('extWall', 'intWall', 'extFinish', 'extBase', 'planCut'):
            if k not in lv:
                raise HouseError(f'levels[{i}]에 {k}가 없습니다')
        if lv['extFinish'] not in EXT_FINISHES:
            raise HouseError(f'levels[{i}].extFinish {lv["extFinish"]!r}는 {", ".join(EXT_FINISHES)} 중 하나여야 합니다')
        # extPaint: 도면이 그 층 외벽의 도장을 어떻게 적었는가(참고 값, 수량에 쓰지 않는다).
        if 'extPaint' in lv and not isinstance(lv['extPaint'], bool):
            raise HouseError(f'levels[{i}].extPaint {lv["extPaint"]!r}는 true(도장 표기) 또는 false(칠하지 않음 표기)여야 합니다. '
                             f'표기가 없으면 칸을 빼세요')
        by = lv.get('extFinishBy')
        if by is not None:
            if not isinstance(by, dict):
                raise HouseError(f'levels[{i}].extFinishBy는 {{방위: 재료}} 객체여야 합니다')
            for d, v in by.items():
                if d not in DIRECTIONS or v not in EXT_FINISHES:
                    raise HouseError(f'levels[{i}].extFinishBy {d!r}: {v!r} — 방위는 {", ".join(DIRECTIONS)}, '
                                     f'재료는 {", ".join(EXT_FINISHES)} 중 하나여야 합니다')
    roofs = {r.get('id'): r for r in house.get('roofs') or []}

    def level_of(kind, id, l):
        if not isinstance(l, int) or not 0 <= l < len(levels):
            raise HouseError(f'{kind} {id}: level {l}이 0~{len(levels) - 1} 범위 밖입니다')

    rooms = {}
    for r in house['rooms']:
        id = r.get('id')
        if not id or id in rooms:
            raise HouseError(f'방 ID {id!r}가 비었거나 중복입니다')
        level_of('방', id, r.get('level'))
        if not _num(r.get('rl')):
            raise HouseError(f'방 {id}: rl이 숫자가 아닙니다')
        if not r.get('rects') or not all(map(_rect, r['rects'])):
            raise HouseError(f'방 {id}: rects는 [x, z, X, Z] (x<X, z<Z) 목록이어야 합니다')
        c = r.get('ceiling')
        if not isinstance(c, dict) or not (_num(c.get('rl')) or c.get('followRoof') in roofs):
            raise HouseError(f'방 {id}: ceiling은 {{rl}} 또는 있는 지붕을 가리키는 {{followRoof, drop}}이어야 합니다')
        for other in rooms.values():
            if other['level'] == r['level'] and any(_overlap(a, b) for a in r['rects'] for b in other['rects']):
                raise HouseError(f'방 {other["id"]}와 {id}의 직사각형이 겹칩니다 (level {r["level"]})')
        rooms[id] = r
    for pair in house.get('openPairs') or []:
        for id in pair:
            if id not in rooms:
                raise HouseError(f'openPairs의 방 {id}가 없습니다')
    seen = set()
    for o in house.get('openings') or []:
        id = o.get('id')
        if not id or id in seen:
            raise HouseError(f'개구부 ID {id!r}가 비었거나 중복입니다')
        seen.add(id)
        level_of('개구부', id, o.get('level'))
        if o.get('axis') not in ('x', 'z'):
            raise HouseError(f'개구부 {id}: axis는 x 또는 z여야 합니다')
        for k in ('p', 'c', 'w', 'h', 'sill'):
            if not _num(o.get(k)):
                raise HouseError(f'개구부 {id}: {k}가 숫자가 아닙니다')
        if o['w'] <= 0 or o['h'] <= 0:
            raise HouseError(f'개구부 {id}: 폭과 높이는 0보다 커야 합니다')
        if o.get('kind') not in KINDS:
            raise HouseError(f'개구부 {id}: kind는 {", ".join(KINDS)} 중 하나여야 합니다')
    for id, r in roofs.items():
        level_of('지붕', id, r.get('level'))
        if not r.get('rects') or not all(map(_rect, r['rects'])):
            raise HouseError(f'지붕 {id}: rects가 잘못됐습니다')
        if r.get('fall') not in ('+x', '-x', '+z', '-z'):
            raise HouseError(f'지붕 {id}: fall은 +x, -x, +z, -z 중 하나여야 합니다')
    for s in house.get('skylights') or []:
        if s.get('roof') not in roofs:
            raise HouseError(f'스카이라이트의 지붕 {s.get("roof")}가 없습니다')
