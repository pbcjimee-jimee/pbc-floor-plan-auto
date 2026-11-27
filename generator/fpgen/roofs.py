"""지붕, 이브스·발코니 하부, 페이샤·거터, 스카이라이트.

지붕 하나 = 직사각형 묶음 + 한 방향으로 기우는 평면(rlAt, pitchDeg 또는 slope, fall).
윗층 방이 덮는 칸은 지우고(낮은 지붕은 높은 벽에서 끝남), 같은 층 방 위는 지붕,
나머지는 이브스, 발코니 덮개(extras의 balconyCover) 위는 발코니 하부로 나눈다.
"""
import math
from collections import defaultdict

from .core import grid, inside, slope_of, spans

DEFAULT_NAMES = {'eaves': ('Eaves lining', '이브스 하부'), 'balsoff': ('Covered balcony soffit', '발코니 처마 하부'),
                 'roof': ('Roof', '지붕'), 'fascia': ('Fascia & gutter', '페이샤 · 거터')}


def build(b):
    if not b.roofs:
        return
    S, key = b.S, b.key
    extras = b.house.get('extras') or []
    covers = [(e['level'], e['rect']) for e in extras if e.get('balconyCover')]
    canopies = [e['rect'] for e in extras if e['op'] == 'canopy']
    skylights = b.house.get('skylights') or []
    rib = b.unit('roofRibUnits', .15)
    gut = b.unit('gutterHalfUnits', .06)
    for id, (en, ko) in DEFAULT_NAMES.items():
        b.tag(id, en, ko)
    for roof in b.roofs.values():
        rid, l, rects = roof['id'], roof['level'], roof['rects']
        slope = slope_of(roof)
        drop = roof.get('soffitDrop', .18)
        along, low_plus = roof['fall'][1], roof['fall'][0] == '+'
        sky = [s['rect'] for s in skylights if s['roof'] == rid]
        mine = [r for lv, r in covers if lv == l]
        xx, zz = map(list, b.bounds[l])
        for r in rects + [r for _, r in covers] + canopies + sky:
            xx.extend([r[0], r[2]])
            zz.extend([r[1], r[3]])

        def H(x, z):
            return b.roof_rl(rid, x, z)

        def roofcell(x, z):
            if not any(inside(x, z, r) for r in rects):
                return ''
            if any(inside(x, z, r) for r in sky):
                return 'skylight'
            if any(b.which(m, x, z) for m in range(l + 1, len(b.levels))):
                return ''
            if b.which(l, x, z):
                return 'roof'
            if any(inside(x, z, r) for r in mine):
                return 'balsoff'
            return 'eaves'

        areas = defaultdict(float)
        for cat, x, z, X, Z in grid(xx, zz, roofcell):
            if cat == 'skylight':
                continue
            b.plate(key(l, 'roof', 'roof', 'roof'), x, z, X, Z, H)
            if cat in ('eaves', 'balsoff'):
                b.plate(key(l, 'roof', 'soffit', cat), x, z, X, Z, lambda x, z: H(x, z) - drop)
                areas[cat] += (X - x) * (Z - z) / S ** 2 * math.sqrt(1 + slope ** 2)
            # 골은 기우는 방향으로 놓인다.
            if along == 'x':
                for j in range(math.ceil(z / rib), math.ceil(Z / rib)):
                    y0 = j * rib
                    b.addline(l, 'roof', 'roofline', 'roof', x, y0, H(x, y0) + .005, X, y0, H(X, y0) + .005)
            else:
                for j in range(math.ceil(x / rib), math.ceil(X / rib)):
                    x0 = j * rib
                    b.addline(l, 'roof', 'roofline', 'roof', x0, z, H(x0, z) + .005, x0, Z, H(x0, Z) + .005)
        # 안쪽 이음매는 지우고, 바깥 가장자리에 페이샤, 낮은 쪽 가장자리에 거터.
        for axis, pp, cc in [('x', zz, xx), ('z', xx, zz)]:
            for p in sorted(set(pp)):
                for a, c in spans(cc):
                    m = (a + c) / 2
                    q, r = (roofcell(m, p - .02), roofcell(m, p + .02)) if axis == 'x' else (roofcell(p - .02, m), roofcell(p + .02, m))
                    if bool(q) == bool(r):
                        continue
                    x, z, X, Z = (a, p, c, p) if axis == 'x' else (p, a, p, c)
                    b.side(key(l, 'roof', 'fascia', 'fascia'), x, z, X, Z, H(x, z) - drop, H(x, z), H(X, Z), H(X, Z) - drop)
                    if axis != along and (q if low_plus else r):
                        if along == 'x':
                            b.box(key(l, 'roof', 'gutter', 'fascia'), x - gut, z, x + gut, Z, H(x, z) - .15, H(x, z) - .035)
                        else:
                            b.box(key(l, 'roof', 'gutter', 'fascia'), x, z - gut, X, z + gut, H(x, z) - .15, H(x, z) - .035)
        for cat, n in areas.items():
            b.record(l, 'eaves', cat, n, ref=b.refs.get('eaves', ''), dims=f'{math.degrees(math.atan(slope)):.1f}°')
    frame = b.unit('skylightFrameUnits', .043)
    for j, s in enumerate(skylights):
        id = b.tag('SK' + str(j + 1), 'Skylight ' + str(j + 1), '천창 ' + str(j + 1))
        rid = s['roof']
        l = b.roofs[rid]['level']
        x, z, X, Z = s['rect']
        b.plate(key(l, 'roof', 'glass', id), x, z, X, Z, lambda x, z: b.roof_rl(rid, x, z) + .065)
        for a, c, d, e in [(x, z, X, z + frame), (x, Z - frame, X, Z), (x, z, x + frame, Z), (X - frame, z, X, Z)]:
            b.plate(key(l, 'roof', 'frame', id), a, c, d, e, lambda x, z: b.roof_rl(rid, x, z) + .09)
