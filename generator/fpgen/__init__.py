"""어느 집에나 쓰는 평면 → 표시 모델 생성기.

generate(house) -> {faces, lines, rows, names, opens, levels, meta}
순서: 벽 → 바닥·천장 → 지붕 → 외부·대지 → 평면 요소 → 창호표.
"""
from . import extras, plan, roofs, slabs, walls
from .core import Builder
from .source import validate

DIRECTIONS = {'N': ('North', '북'), 'S': ('South', '남'), 'E': ('East', '동'), 'W': ('West', '서')}


def generate(house):
    validate(house)
    b = Builder(house)
    ws = walls.derive(b)
    walls.place_openings(b, ws)
    walls.build(b, ws)
    slabs.build(b, ws)
    roofs.build(b)
    extras.build(b, ws)
    plan.build(b, ws)
    for r in house['rooms']:
        b.name(r['id'], r.get('name'))
    for d, (en, ko) in DIRECTIONS.items():
        b.tag('fac' + d, en + ' elevation', ko + '측 입면')
    for id, label in (house.get('labels') or {}).items():
        b.name(id, label)
    opens = {}
    for l, level in enumerate(ws):
        for w in level:
            for o in w['ops']:
                opens[o['id']] = [l, o['w'], o['h'], o['sill'], [i for i in w['ids'] if i], o['style']]
    return dict(faces=b.faces, lines=b.lines, rows=b.rows, names=b.names, opens=opens,
                levels=[{id: r['rl'] for id, r in level.items()} for level in b.rooms], meta=_meta(b))


def _label(label, fallback):
    label = label or {}
    return {'ko': label.get('ko') or label.get('en') or fallback, 'en': label.get('en') or label.get('ko') or fallback}


def _level_tag(b, l, lv):
    """층 분리 보기의 층 이름표 위치(뷰어 좌표). levels[].labelAt [x, z, RL]이 없으면 그 층 방들의
    x 가운데, 가장 큰 z, 가장 낮은 바닥 + 1 m."""
    if lv.get('labelAt'):
        x, z, rl = lv['labelAt']
        return b.v(x, rl, z)
    rooms = [r for r in b.house['rooms'] if r['level'] == l]
    if not rooms:
        return b.v(b.ox, b.base_rl, b.oz)
    rects = [q for r in rooms for q in r['rects']]
    x = (min(q[0] for q in rects) + max(q[2] for q in rects)) / 2
    return b.v(x, min(r['rl'] for r in rooms) + 1, max(q[3] for q in rects))


def _meta(b):
    """뷰어가 집마다 다른 문구·층·이름표를 읽는 곳. roomTags.at은 뷰어 좌표(m)."""
    h = b.house
    meta = h.get('meta') or {}
    tags = []
    for r in h['rooms']:
        if 'tagAt' in r:
            x, z = r['tagAt']
            tags.append({'l': r['level'], 'id': r['id'], **_label(r.get('tag') or r.get('name'), r['id']),
                         'at': b.v(x, r['rl'] + .4, z)})
    sheets = meta.get('sheets') or {}
    issue = meta.get('issue', '')
    return {
        # gen 2: 도장 범위용 새 분류 줄(entry, win, arch, skirt, fascia 등)이 들어 있다.
        'gen': 2,
        **{k: meta.get(k, '') for k in ('id', 'title', 'locality', 'issued', 'issue')},
        'issueTag': meta.get('issueTag') or issue, 'issueShort': meta.get('issueShort') or issue,
        'job': _label(meta.get('job'), ''),
        'baseRL': b.base_rl,
        'levels': [_label(lv.get('name'), str(l)) for l, lv in enumerate(b.levels)],
        'levelTags': [_level_tag(b, l, lv) for l, lv in enumerate(b.levels)],
        'facing': b.facing,
        'sheets': sheets, 'refs': b.refs, 'notes': meta.get('notes') or {},
        'scaledOpenings': meta.get('scaledOpenings') or [],
        'roomTags': tags,
        'has': {'exterior': bool(h.get('extras') or sheets.get('elev')), 'roof': bool(b.roofs), 'site': bool(h.get('site'))},
    }
