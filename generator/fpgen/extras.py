"""외부·대지 요소: 계단, 외부 바닥, 난간, 스크린, 석재, 다운파이프, 대지 높이, 흙 채움, 기초벽.

extras는 목록 순서대로 그린다(같은 묶음 안에서는 순서가 면 순서다).
높이 값(rl)은 숫자, 'grade' 또는 'ramp'(site의 높이 함수), {fn, add} 중 하나다.
"""
import math
import random

from .core import SLAB, grid, inside, match
from .source import HouseError


def _site_fns(b):
    site = b.house.get('site') or {}
    S = b.S
    fns = {}
    g = site.get('grade')
    if g:
        x0, rl0 = g['rlAt']
        axis, sign = g.get('fall', '+x')[1], g.get('fall', '+x')[0]

        def grade(x, z):
            t = ((x if axis == 'x' else z) - x0) / S * g['perMetre']
            return max(g['min'], min(g['max'], rl0 - t if sign == '+' else rl0 + t))
        fns['grade'] = grade
    r = site.get('ramp')
    if r:
        def ramp(x, z):
            # 구간별로 떨어지는 경사로. 첫 구간은 시작점 앞으로, 끝 구간은 끝점 뒤로 늘인다.
            h, start, last = r['rl'], r['from'], len(r['segments']) - 1
            for i, (end, d) in enumerate(r['segments']):
                t = min(x, end) if i < last else x
                h = h - (max(0, t - start) if i else t - start) / (end - start) * d
                start = end
            return h
        fns['ramp'] = ramp
    return fns


def _height(spec, fns):
    if isinstance(spec, str):
        return fns[spec]
    if isinstance(spec, dict):
        f, add = fns[spec['fn']], spec.get('add', 0)
        return lambda x, z: f(x, z) + add
    return spec


def polyplane(b, l, grp, mat, obj, pts, h):
    """단순 외곽선을 귀 자르기로 삼각형(겹친 점 사각형)으로 나눈다."""
    pts = [tuple(p) for p in pts]
    area = sum(x * pts[(i + 1) % len(pts)][1] - z * pts[(i + 1) % len(pts)][0] for i, (x, z) in enumerate(pts))
    if area < 0:
        pts.reverse()

    def cross(a, c, d):
        return (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0])
    f = h if callable(h) else lambda x, z: h
    while len(pts) > 2:
        for i, c in enumerate(pts):
            a, d = pts[i - 1], pts[(i + 1) % len(pts)]
            if cross(a, c, d) <= 0:
                continue
            if any(min(cross(a, c, e), cross(c, d, e), cross(d, a, e)) > 0 for e in pts if e not in (a, c, d)):
                continue
            b.quad(b.key(l, grp, mat, obj), *[b.v(x, f(x, z), z) for x, z in (a, c, d, d)])
            pts.pop(i)
            break
        else:
            raise HouseError(f'{obj}: 외곽선을 나눌 수 없습니다(자기 교차 또는 잘못된 점 순서)')


def steps(b, l, obj, x, z, X, Z, h, H, count, ax):
    for i in range(count):
        a = i / count
        c = (i + 1) / count
        xa, xb = (x + (X - x) * a, x + (X - x) * c) if ax == 'x' else (x, X)
        za, zb = (z + (Z - z) * a, z + (Z - z) * c) if ax == 'z' else (z, Z)
        level = h + (H - h) * c
        b.box(b.key(l, 'body', 'steps', obj), min(xa, xb), min(za, zb), max(xa, xb), max(za, zb), min(h, level) - .13, level)
        b.addline(l, 'body', 'joint', obj, xa, za, level + .004, xa if ax == 'x' else xb, zb if ax == 'x' else za, level + .004)


def rail(b, l, obj, x, z, X, Z, h, post):
    b.side(b.key(l, 'body', 'railGlass', obj), x, z, X, Z, h + .04, h + 1)
    b.addline(l, 'body', 'metal', obj, x, z, h + 1, X, Z, h + 1)
    n = max(1, math.ceil(math.hypot(X - x, Z - z) / b.S / 1.2))
    for i in range(n + 1):
        a = x + (X - x) * i / n
        c = z + (Z - z) * i / n
        b.box(b.key(l, 'body', 'frame', obj), a - post, c - post, a + post, c + post, h, h + 1)


def battens(b, l, obj, x, z, X, Z, rl, h, half, spacing):
    n = max(1, int(math.hypot(X - x, Z - z) / spacing))
    for i in range(n):
        xa = x + (X - x) * i / n
        za = z + (Z - z) * i / n
        b.box(b.key(l, 'body', 'batten', obj), xa - half, za - half, xa + half, za + half, rl, rl + h)


def stone_joints(b, e):
    """불규칙한 석재 줄눈. 같은 씨앗이면 같은 모양."""
    rng = random.Random(e.get('seed', 0))
    jc, jr = e.get('jitter', (.28, .24))
    for panel in e['panels']:
        l, x, (z0, z1), (y0, y1) = panel['level'], panel['x'], panel['z'], panel['rl']
        ncol = max(2, round((z1 - z0) / (b.S * e.get('col', .34))))
        nrow = max(2, round((y1 - y0) / e.get('row', .20)))
        points = {}
        for r in range(nrow + 1):
            for c in range(ncol + 1):
                z = z0 + (z1 - z0) / ncol * (c + (0 if c in (0, ncol) else rng.uniform(-jc, jc)))
                h = y0 + (y1 - y0) / nrow * (r + (0 if r in (0, nrow) else rng.uniform(-jr, jr)))
                points[r, c] = b.v(x, h, z)
        for (r, c), vv in points.items():
            for idx in [(r, c + 1), (r + 1, c)]:
                if idx in points:
                    b.line(b.key(l, 'body', 'stonejoint', panel['obj']), vv, points[idx])


def build(b, walls):
    fns = _site_fns(b)
    key = b.key
    for e in b.house.get('extras') or []:
        op, l = e['op'], e.get('level')
        grp = e.get('group', 'body')
        if op == 'steps':
            steps(b, l, e['obj'], *e['from'], *e['to'], *e['rl'], e['count'], e['axis'])
        elif op in ('box', 'canopy'):
            b.box(key(l, grp, 'canopy' if op == 'canopy' else e['mat'], e['obj']), *e['rect'], *e['rl'])
        elif op == 'poly':
            polyplane(b, l, grp, e['mat'], e['obj'], e['pts'], _height(e['rl'], fns))
        elif op == 'plate':
            b.plate(key(l, grp, e['mat'], e['obj']), *e['rect'], _height(e['rl'], fns))
        elif op == 'side':
            h, H = e['rl']
            bot2, top2 = e.get('rl2', (None, None))
            b.side(key(l, grp, e['mat'], e['obj']), *e['from'], *e['to'], h, H, top2, bot2)
        elif op == 'rail':
            rail(b, l, e['obj'], *e['from'], *e['to'], e['rl'], e.get('post', .013 * b.S))
        elif op == 'battens':
            battens(b, l, e['obj'], *e['from'], *e['to'], e['rl'], e['h'], e.get('half', .02 * b.S), e.get('spacing', .085 * b.S))
        elif op == 'joints':
            a, c = e['span']
            for s in range(*e['range']):
                x, z, X, Z = (s, a, s, c) if e['axis'] == 'x' else (a, s, c, s)
                b.addline(l, grp, e.get('mat', 'joint'), e['obj'], x, z, e['rl'], X, Z, e['rl'])
        elif op == 'downpipe':
            x, z = e['at']
            half = e.get('half', .036 * b.S)
            top = b.roof_rl(e['roof'], x, z)
            b.box(key(l, 'roof', 'frame', e['obj']), x - half, z - half, x + half, z + half, e['rl'], top)
            # 다운파이프는 개마다 한 줄(길이 = 지붕면 − 하단, m).
            b.record(l, 'downpipe', e['obj'], top - e['rl'], ref=b.refs.get('eaves', ''),
                     dims=f'RL {e["rl"]:.2f} → {top:.2f}', unit='m')
        elif op == 'stoneJoints':
            stone_joints(b, e)
        else:
            raise HouseError(f'extras: 알 수 없는 op {op}')
    _site(b, walls, fns)


def _site(b, walls, fns):
    site = b.house.get('site')
    if not site:
        return
    grade = fns.get('grade')
    for pts in site.get('land') or []:
        polyplane(b, 0, 'site', 'land', 'site', pts, grade)
    earth = site.get('earth')
    if earth:
        l = earth['level']

        def classify(x, z):
            if x < earth['xLt'] and not b.which(earth['clear'], x, z) and (
                    b.which(earth['under'], x, z) or any(inside(x, z, r) for r in earth.get('also', ()))):
                return 'earth'
            return ''

        def height(x, z):
            cap = next(c['rl'] for c in earth['cap'] if match(c.get('when', {}), x, z))
            return min(grade(x, z), cap)
        for _, x, z, X, Z in grid(earth['xs'], earth['zs'], classify):
            b.plate(b.key(l, 'site', 'land', 'site'), x, z, X, Z, height)
    found = site.get('foundation')
    if found:
        # 드러난 층 외곽 벽을 경사진 지면까지 내린다.
        l = found['level']
        for w in walls[l]:
            if '' not in w['ids']:
                continue
            id = next(i for i in w['ids'] if i)
            ax, p, a, c = [w[k] for k in ('axis', 'p', 'a', 'b')]
            x, z, X, Z = (a, p, c, p) if ax == 'x' else (p, a, p, c)
            top = b.rooms[l][id]['rl'] - SLAB
            if min(grade(x, z), grade(X, Z)) < top:
                b.side(b.key(l, 'foundation', 'retaining', 'site'), x, z, X, Z, min(top, grade(x, z)), top, top, min(top, grade(X, Z)))
