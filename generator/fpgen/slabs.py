"""바닥·천장 셀 분할.

방 경계, 벽 두께, 개방부, 스카이라이트에서 평면을 나누고 같은 칸을 합쳐
실제 수평 순면적을 잰다(직사각형이 아닌 방 포함).
"""
import math
from collections import defaultdict

from .core import SLAB, grid, inside  # grid는 slabs.grid로도 쓴다.


def _void(b, kind, l):
    rects = (b.house.get('voids') or {}).get(kind) or []
    return list(rects[l]) if l < len(rects) else []


def ceiling_voids(b, l):
    """천장 개방부 = voids.ceiling[l] + 그 층 지붕의 스카이라이트."""
    skies = [s['rect'] for s in b.house.get('skylights') or [] if b.roofs[s['roof']]['level'] == l]
    return _void(b, 'ceiling', l) + skies


def _pitch(b, l, id):
    """경사 계수와 장부 표기. 지붕을 따르는 천장만 경사."""
    c = b.rooms[l][id]['ceiling']
    if 'followRoof' not in c:
        return 1, '0°'
    r = b.roofs[c['followRoof']]
    if 'pitchDeg' in r:
        return 1 / math.cos(math.radians(r['pitchDeg'])), f'{r["pitchDeg"]:g}°'
    a = math.atan(r['slope'])
    return 1 / math.cos(a), f'{math.degrees(a):.1f}°'


def build(b, walls):
    S = b.S
    cuts = b.house.get('gridCuts') or []
    for l in range(len(b.levels)):
        xx, zz = map(list, b.bounds[l])
        wallrect = []
        for w in walls[l]:
            a, bb, p, t = [w[i] for i in ('a', 'b', 'p', 't')]
            wallrect.append((a, p - t / 2, bb, p + t / 2) if w['axis'] == 'x' else (p - t / 2, a, p + t / 2, bb))
        voids = ceiling_voids(b, l)
        void_floor = _void(b, 'floor', l)
        for r in wallrect + voids + void_floor + cuts:
            xx.extend([r[0], r[2]])
            zz.extend([r[1], r[3]])

        def findspace(x, z, ceiling):
            id = b.which(l, x, z)
            if not id or any(inside(x, z, r) for r in (voids if ceiling else void_floor)):
                return ''
            if ceiling and any(inside(x, z, r) for r in wallrect):
                return ''
            return (id, b.base(l, id, x, z))

        for ceilings in (False, True):
            areas = defaultdict(float)
            for (id, rl), x, z, X, Z in grid(xx, zz, lambda x, z: findspace(x, z, ceilings)):
                if ceilings:
                    b.plate(b.key(l, 'ceil', 'ceiling', id), x, z, X, Z, lambda x, z: b.ceil(l, id, x, z))
                    areas[id] += (X - x) * (Z - z) / S ** 2 * _pitch(b, l, id)[0]
                else:
                    room = b.rooms[l][id]
                    mat = 'tileFloor' if room.get('wet') or room.get('tileFloor') else 'floor'
                    b.box(b.key(l, 'slab', mat, id), x, z, X, Z, rl - SLAB, rl)
            for id, area in areas.items():
                b.record(l, 'ceil', id, area, ref=b.refs.get('ceil', ''), dims=_pitch(b, l, id)[1])
