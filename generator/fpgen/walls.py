"""방 직사각형 → 벽 도출, 개구부 배치, 벽면과 장부."""
import math

from .source import HouseError
from .core import spans


def derive(b):
    """층별 벽 목록. 벽 = {axis, p, a, b, ids:(앞쪽 방, 뒤쪽 방), t, ops}. 바깥은 ''."""
    S = b.S
    pairs = {frozenset(p) for p in b.house.get('openPairs') or []}
    out = []
    for l, lv in enumerate(b.levels):
        xx, zz = b.bounds[l]
        ws = []
        for axis, positions, cuts in [('x', zz, xx), ('z', xx, zz)]:
            for pos in positions:
                pieces = []
                for a, bb in spans(cuts):
                    mid = (a + bb) / 2
                    if axis == 'x':
                        ids = (b.which(l, mid, pos - .01), b.which(l, mid, pos + .01))
                    else:
                        ids = (b.which(l, pos - .01, mid), b.which(l, pos + .01, mid))
                    if ids[0] == ids[1] or frozenset(ids) in pairs:
                        continue
                    if pieces and pieces[-1][2] == ids and pieces[-1][1] == a:
                        pieces[-1][1] = bb
                    else:
                        pieces.append([a, bb, ids])
                for a, bb, ids in pieces:
                    thick = lv['extWall'] if '' in ids else lv['intWall']
                    ws.append(dict(axis=axis, p=pos, a=a, b=bb, ids=ids, t=thick * S, ops=[]))
        out.append(ws)
    return out


def place_openings(b, walls):
    """개구부마다 축·위치·중심으로 벽 하나를 찾아 붙인다."""
    for o in b.house.get('openings') or []:
        ws = [k for k in walls[o['level']] if k['axis'] == o['axis'] and k['p'] == o['p'] and k['a'] <= o['c'] < k['b']]
        if len(ws) != 1:
            raise HouseError(f'개구부 {o["id"]}: axis {o["axis"]}, p {o["p"]}, c {o["c"]}에 맞는 벽이 {len(ws)}개입니다(1개여야 함)')
        ws[0]['ops'].append(o)


def build(b, walls):
    for l, ws in enumerate(walls):
        for w in ws:
            _wall(b, l, w, ws)


def _wface(b, k, axis, p, a, c, lo, hi, lo2=None, hi2=None):
    if axis == 'x':
        b.side(k, a, p, c, p, lo, hi, hi2, lo2)
    else:
        b.side(k, p, a, p, c, lo, hi, hi2, lo2)


def _wline(b, k, axis, p, a, c, h, H):
    if axis == 'x':
        b.line(k, b.v(a, h, p), b.v(c, H, p))
    else:
        b.line(k, b.v(p, h, a), b.v(p, H, c))


def _opening_rows(b, l, o, w, h, ext):
    """개구부 한 개의 목부 줄(가라지 문은 부르지 않는다). 대상은 개구부 ID.

    외벽(ext)이면 실내 면 한 번(doors·entry·win, arch)과 바깥 면 한 번(…Ext, archExt).
    실내 벽이면 양면 모두 실내 분류에 적는다(면적·아키트레이브 × 2).
    아키트레이브: 문·현관문 2h + w, 창 2(w + h)."""
    id, kind = o['id'], o['kind']
    sides = 1 if ext else 2
    cat = {'door': 'doors', 'entryDoor': 'entry', 'window': 'win'}[kind]
    ref = b.refs.get('doors', '')
    b.record(l, cat, id, w * h * sides, ref=ref, dims=f'{w:.2f} × {h:.2f} × {sides}')
    if ext:
        b.record(l, cat + 'Ext', id, w * h, ref=ref, dims=f'{w:.2f} × {h:.2f} × 1')
    if kind == 'window':
        trim, how = 2 * (w + h), f'2 × ({w:.2f} + {h:.2f})'
    else:
        trim, how = 2 * h + w, f'2 × {h:.2f} + {w:.2f}'
    b.record(l, 'arch', id, trim * sides, ref=ref, dims=how + ('' if ext else ' × 2'), unit='m')
    if ext:
        b.record(l, 'archExt', id, trim, ref=ref, dims=how, unit='m')


def _wall(b, l, w, ws):
    S, key = b.S, b.key
    ax, p, a, bb = w['axis'], w['p'], w['a'], w['b']
    t = w['t']
    ids = w['ids']
    ext = '' in ids
    di = b.facing[('-' if not ids[0] else '+') + ('z' if ax == 'x' else 'x')] if ext else ''
    lv = b.levels[l]

    def coord(s):
        return (s, p) if ax == 'x' else (p, s)

    # 낮은 쪽 바닥을 쓰되, 개구부에 baseRL이 있으면 그 값을 쓴다(예: 위층 계단참으로 열리는 문).
    def obase(o, c):
        if 'baseRL' in o:
            return o['baseRL']
        return min(b.base(l, i, *coord(c)) for i in ids if i)

    openings = [(o, o['c'] - o['w'] * S / 2, o['c'] + o['w'] * S / 2, obase(o, o['c']) + o['sill'],
                 obase(o, o['c']) + o['sill'] + o['h']) for o in w['ops']]
    slat = b.unit('garageSlatUnits', .085)
    slat_at = b.style.get('garageSlatOffsetUnits', .22)
    for o, u, U, lo, hi in openings:
        id, kind, np = o['id'], o['kind'], o.get('panes', 1)
        if u < a - .75 or U > bb + .75:
            raise HouseError(f'개구부 {id}: opening span {u:.1f}–{U:.1f}가 벽 {a}–{bb}를 벗어납니다')
        door = kind != 'window'
        mat = kind if door else 'glass'
        k = key(l, 'body', mat, id)
        _wface(b, k, ax, p, u, U, lo, hi)
        jamb = key(l, 'body', 'frame' if not door else 'reveal', id)
        # 벽면과 같은 면에 들어간 리빌과 좁은 쉐도우 줄눈.
        for u0, u1 in [(u, u + (.045 if not door else .014) * S), (U - (.045 if not door else .014) * S, U)]:
            _wface(b, jamb, ax, p + .05, u0, u1, lo, hi)
            _wface(b, jamb, ax, p - .05, u0, u1, lo, hi)
        for depth in [-.09, .09]:
            at = p + depth
            for y, th in [(hi - .042, .042)] + ([] if door else [(lo, .042)]):
                _wface(b, jamb, ax, at, u, U, y, y + th)
            for i in range(1, np):
                frac = o['mullionAt'][i - 1] / o['w'] if 'mullionAt' in o else i / np
                m = u + (U - u) * frac
                _wface(b, jamb, ax, at, m - .019 * S, m + .019 * S, lo, hi)
            if o.get('style') == 'low':
                _wface(b, jamb, ax, at, u, U, lo + .98, lo + 1.02)
            if not door:
                for s, y, S1, Y in [(u, lo, U, lo), (u, hi, U, hi), (u, lo, u, hi), (U, lo, U, hi)]:
                    _wline(b, key(l, 'body', 'ink', id), ax, at, s, S1, y, Y)
            if door and kind != 'garageDoor':
                _wface(b, key(l, 'body', 'metal', id), ax, at, U - .18 * S, U - .05 * S, lo + .97, lo + 1.005)
        if kind == 'garageDoor':
            for s in range(math.ceil(u), math.floor(U), slat):
                _wline(b, key(l, 'body', 'slat', id), ax, p + slat_at, s, s, lo, hi)
        else:
            _opening_rows(b, l, o, (U - u) / S, hi - lo, ext)
        # 벽을 관통하는 구멍을 닫는 네 면.
        for pos in [u, U]:
            _wface(b, jamb, 'z' if ax == 'x' else 'x', pos, p - t / 2, p + t / 2, lo, hi)
        for y in [lo, hi]:
            if ax == 'x':
                b.plate(jamb, u, p - t / 2, U, p + t / 2, y)
            else:
                b.plate(jamb, p - t / 2, u, p + t / 2, U, y)
    for n, id in enumerate(ids):
        other = ids[1 - n]
        refid = id or other
        outside = not id

        def bottom(s):
            x, z = coord(s)
            step = -.02 if n == 0 else .02
            if outside:
                return b.externalbase(l, refid, x + (step if ax == 'z' else 0), z + (step if ax == 'x' else 0))
            return b.base(l, refid, x, z)

        def top(s):
            return b.exttop(l, refid, *coord(s)) if outside else b.ceil(l, refid, *coord(s))

        room = b.rooms[l].get(id, {})
        # 외벽 바깥면 분류 = 재료(clad·render·brick·other). 방위별 덮어쓰기가 있으면 그 값.
        cat = ((lv.get('extFinishBy') or {}).get(di) or lv['extFinish']) if outside else 'tile' if room.get('wet') else 'walls'
        obj = ('fac' + di if outside else id)
        mat = cat
        at = p + (-1 if n == 0 else 1) * t / 2
        # 모서리와 벽 접합부에서 미장면을 실내 순치수로 자른다.
        A, B = a, bb
        if not outside:
            for end in [a, bb]:
                probes = [j for j in ws if j['axis'] != ax and j['p'] == end and (j['a'] < at < j['b'] or j['a'] == at or j['b'] == at)]
                if probes:
                    trim = max(j['t'] for j in probes) / 2
                    if end == a:
                        A += trim
                    else:
                        B -= trim
        if B <= A:
            continue
        k = key(l, 'body', mat, obj)
        firstquad = len(b.faces[k]) // 4
        split = {A, B}
        for _, u, U, *_ in openings:
            split.update(t0 for t0 in [u, U] if A < t0 < B)
        # 바닥 높이가 바뀌는 구역 경계에서 벽면을 나눈다.
        for zone in room.get('zones', ()):
            if ax in zone.get('cutWalls', ('x', 'z')):
                for c in ('Lt', 'Gt'):
                    edge = zone['when'].get(ax + c)
                    if edge is not None and A < edge < B:
                        split.add(edge)
        gross = net = skirt = 0
        for s, e in spans(split):
            mid = (s + e) / 2
            low = bottom(s + .00001)
            low2 = bottom(e - .00001)
            high = top(s)
            high2 = top(e)
            gross += (e - s) / S * ((high + high2 - low - low2) / 2)
            occ = next((o for o in openings if o[1] <= mid <= o[2]), None)
            bands = [(low, high, low2, high2)] if not occ else [(low, occ[3], low2, occ[3]), (occ[4], high, occ[4], high2)]
            for bot, up, bot2, up2 in bands:
                if (up - bot + up2 - bot2) <= .00001:
                    continue
                _wface(b, k, ax, at, s, e, bot, up, bot2, up2)
                net += (e - s) / S * (up - bot + up2 - bot2) / 2
                off = at + (-.025 if n == 0 else .025)
                if cat == 'walls' and bot == low and up > bot + .11:
                    # 걸레받이: 그리는 선과 같은 조건·같은 구간의 벽 방향 길이. 뷰어가 계단 줄눈(같은 joint 묶음)과
                    # 가려 칠할 수 있게 선과 같은 자리에 바닥부터 0.085 m 띠 면(재질 skirt)도 낸다.
                    _wline(b, key(l, 'body', 'joint', obj), ax, at + (-.02 if n == 0 else .02), s, e, bot + .085, bot2 + .085)
                    _wface(b, key(l, 'body', 'skirt', obj), ax, at + (-.02 if n == 0 else .02), s, e, bot, bot + .085, bot2, bot2 + .085)
                    skirt += (e - s) / S
                if cat == 'clad':
                    for j in range(math.ceil(s / (.4 * S)), math.ceil(e / (.4 * S))):
                        ss = j * .4 * S
                        rr = (ss - s) / (e - s)
                        _wline(b, key(l, 'body', 'cladline', obj), ax, off, ss, ss, bot + (bot2 - bot) * rr, up + (up2 - up) * rr)
                if cat == 'tile':
                    for j in range(math.ceil(s / (.6 * S)), math.ceil(e / (.6 * S))):
                        ss = j * .6 * S
                        rr = (ss - s) / (e - s)
                        _wline(b, key(l, 'body', 'grout', obj), ax, off, ss, ss, bot + (bot2 - bot) * rr, up + (up2 - up) * rr)
                    for j in range(1, 20):
                        y = low + j * .6
                        if bot + .01 < y < min(up, up2):
                            _wline(b, key(l, 'body', 'grout', obj), ax, off, s, e, y, y)
        b.record(l, cat, obj, net, gross, max(0, gross - net), di, b.refs.get('walls', ''), f'{(B - A) / S:.2f} m × {(gross * S / (B - A)):.2f} m')
        if net > .00001:
            b.rows[-1].update(f0=firstquad, f1=len(b.faces[k]) // 4)
        # 걸레받이 줄은 벽 줄(f0·f1을 붙인 줄) 뒤에 적는다.
        length = (B - A) / S
        b.record(l, 'skirt', obj, skirt, length, max(0, length - skirt), ref=b.refs.get('walls', ''),
                 dims=f'{length:.2f} m − {max(0, length - skirt):.2f} m', unit='m')
    # 위가 열린 보기에서 보이는 벽 윗면.
    owner = next(i for i in ids if i)
    for pos in [a, bb]:
        lows = [b.base(l, i, *coord(pos)) for i in ids if i]
        highs = [b.ceil(l, i, *coord(pos)) for i in ids if i]
        _wface(b, key(l, 'body', 'cap', owner), 'z' if ax == 'x' else 'x', pos, p - t / 2, p + t / 2, min(lows), max(highs))

    def hi(s):
        return max(b.ceil(l, i, *coord(s)) for i in ids if i)
    v = b.v
    if ax == 'x':
        b.quad(key(l, 'body', 'cap', owner), v(a, hi(a), p - t / 2), v(bb, hi(bb), p - t / 2), v(bb, hi(bb), p + t / 2), v(a, hi(a), p + t / 2))
    else:
        b.quad(key(l, 'body', 'cap', owner), v(p - t / 2, hi(a), a), v(p + t / 2, hi(a), a), v(p + t / 2, hi(bb), bb), v(p - t / 2, hi(bb), bb))
