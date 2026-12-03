"""좌표 변환, 면·선·장부 모음(Builder), 높이 규칙 해석.

계산 순서와 식은 Surface Ledger model.py와 같게 둔다(장부 숫자가 정확히 같아야 한다).
평면 좌표는 도면 단위, 높이는 RL(m)이다. 표시 모델 좌표는 m이다.
"""
import math
from collections import defaultdict

SLAB = .16          # 바닥판 두께(m)
FACING = {'-z': 'N', '+z': 'S', '-x': 'W', '+x': 'E'}   # coords.facing이 없을 때의 방위


def inside(x, z, r):
    return r[0] < x < r[2] and r[1] < z < r[3]


def spans(xs):
    s = sorted(set(xs))
    return zip(s[:-1], s[1:])


def match(when, x, z):
    """zones·cap의 조건. 모든 조건이 맞아야 한다."""
    return (('xLt' not in when or x < when['xLt']) and ('xGt' not in when or x > when['xGt'])
            and ('zLt' not in when or z < when['zLt']) and ('zGt' not in when or z > when['zGt']))


def grid(xx, zz, classify):
    """평면을 칸으로 나누고 같은 분류의 이웃 칸을 합친다. (분류, x, z, X, Z) 목록."""
    active = {}
    out = []
    for z, Z in spans(zz):
        row = []
        for x, X in spans(xx):
            result = classify((x + X) / 2, (z + Z) / 2)
            if not result:
                continue
            if row and row[-1][0] == result and row[-1][2] == x:
                row[-1] = (result, row[-1][1], X)
            else:
                row.append((result, x, X))
        nxt = {}
        for k in row:
            nxt[k] = active.pop(k, z)
        for (k, x, X), z0 in active.items():
            out.append((k, x, z0, X, z))
        active = nxt
    z = max(zz)
    for (k, x, X), z0 in active.items():
        out.append((k, x, z0, X, z))
    return out


def slope_of(roof):
    return math.tan(math.radians(roof['pitchDeg'])) if 'pitchDeg' in roof else roof['slope']


class Builder:
    def __init__(self, house):
        self.house = house
        c = house['coords']
        self.S = c['unitsPerMetre']
        self.ox, self.oz, self.base_rl = c['originX'], c['originZ'], c['baseRL']
        self.facing = {**FACING, **c.get('facing', {})}
        self.levels = house['levels']
        self.rooms = [{} for _ in self.levels]          # 층별 {방 ID: 방}, 원본 순서
        for r in house['rooms']:
            self.rooms[r['level']][r['id']] = r
        self.roofs = {r['id']: r for r in house.get('roofs') or []}
        self.style = house.get('style') or {}
        self.refs = (house.get('meta') or {}).get('refs') or {}
        self.bounds = []
        for level in self.rooms:
            rs = [r for room in level.values() for r in room['rects']]
            self.bounds.append((sorted(set(i for r in rs for i in (r[0], r[2]))),
                                sorted(set(i for r in rs for i in (r[1], r[3])))))
        self.faces = defaultdict(list)
        self.lines = defaultdict(list)
        self.rows = []
        self.names = {}

    # 단위
    def unit(self, key, metres):
        """style의 도면 단위 값, 없으면 m 기본값을 도면 단위로."""
        return self.style[key] if key in self.style else metres * self.S

    def v(self, x, h, z):
        return [round((x - self.ox) / self.S, 4), round(h - self.base_rl, 4), round((z - self.oz) / self.S, 4)]

    def tag(self, id, en, ko):
        self.names[id] = [en, ko]
        return id

    # 면과 선
    @staticmethod
    def key(l, grp, mat, obj):
        return '|'.join(map(str, (l, grp, mat, obj)))

    def quad(self, k, a, b, c, d):
        self.faces[k].extend([a, b, c, d])

    def line(self, k, a, b):
        self.lines[k].extend([a, b])

    def addline(self, l, grp, mat, obj, x, z, h, X, Z, H):
        self.line(self.key(l, grp, mat, obj), self.v(x, h, z), self.v(X, H, Z))

    def plate(self, k, x, z, X, Z, h):
        f = h if callable(h) else lambda x, z: h
        v = self.v
        self.quad(k, v(x, f(x, z), z), v(x, f(x, Z), Z), v(X, f(X, Z), Z), v(X, f(X, z), z))

    def side(self, k, x, z, X, Z, h, H, top2=None, bot2=None):
        v = self.v
        self.quad(k, v(x, h, z), v(X, h if bot2 is None else bot2, Z), v(X, H if top2 is None else top2, Z), v(x, H, z))

    def box(self, k, x, z, X, Z, h, H):
        self.plate(k, x, z, X, Z, H)
        self.plate(k, x, z, X, Z, h)
        for a, b, c, d in [(x, z, X, z), (X, z, X, Z), (X, Z, x, Z), (x, Z, x, z)]:
            self.side(k, a, b, c, d, h, H)

    def record(self, l, cat, obj, net, gross=0, deduct=0, sidecode='', ref='', dims='', unit=''):
        """장부 한 줄. unit은 길이 분류에만 'm'을 준다(면적 줄에는 u 칸이 없다)."""
        if net > 0.00001:
            self.rows.append(dict(l=l, c=cat, o=obj, n=round(net, 5), g=round(gross or net, 5), d=round(deduct, 5),
                                  a=sidecode, ref=ref, dim=dims))
            if unit:
                self.rows[-1]['u'] = unit

    # 방과 높이 규칙
    def which(self, l, x, z):
        for id, room in reversed(list(self.rooms[l].items())):
            if any(inside(x, z, r) for r in room['rects']):
                return id
        return ''

    def base(self, l, id, x, z):
        room = self.rooms[l][id]
        for zone in room.get('zones', ()):
            if match(zone['when'], x, z):
                return zone['rl']
        return room['rl']

    def roof_rl(self, rid, x, z=0):
        r = self.roofs[rid]
        x0, rl0 = r['rlAt']
        t = ((x if r['fall'][1] == 'x' else z) - x0) / self.S * slope_of(r)
        return rl0 - t if r['fall'][0] == '+' else rl0 + t

    def ceil(self, l, id, x, z):
        c = self.rooms[l][id]['ceiling']
        return self.roof_rl(c['followRoof'], x, z) - c['drop'] if 'followRoof' in c else c['rl']

    def externalbase(self, l, id, x, z):
        eb = self.levels[l]['extBase']
        b = self.base(l, id, x, z)
        if 'dropBelow' in eb:
            edge = b - (eb['dropBelow'][1] if b < eb['dropBelow'][0] else eb['drop'])
        else:
            edge = b - eb['drop']
        rid = eb.get('clipToRoof')
        if rid and any(inside(x, z, r) for r in self.roofs[rid]['rects']):
            return max(edge, self.roof_rl(rid, x, z))
        return edge

    def exttop(self, l, id, x, z):
        et = self.levels[l].get('extTop')
        return self.roof_rl(et['followRoof'], x, z) - et['drop'] if et else self.ceil(l, id, x, z)

    def name(self, id, label):
        """{ko, en} → [en, ko]. 한쪽이 없으면 다른 쪽, 둘 다 없으면 ID."""
        label = label or {}
        en = label.get('en') or label.get('ko') or id
        ko = label.get('ko') or label.get('en') or id
        return self.tag(id, en, ko)
