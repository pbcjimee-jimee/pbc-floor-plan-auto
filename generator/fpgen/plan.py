"""평면(2D) 요소: 벽 단면 띠, 창 유리 띠와 선, 문 여닫이 호. 층별 planCut 높이에 그린다."""
import math


def _strip(b, l, mat, obj, ax, p, a, c, t, h):
    if ax == 'x':
        b.plate(b.key(l, 'plan', mat, obj), a, p - t / 2, c, p + t / 2, h)
    else:
        b.plate(b.key(l, 'plan', mat, obj), p - t / 2, a, p + t / 2, c, h)


def _swings(o):
    return o.get('style') == 'door' and o.get('swing', o['kind'] in ('door', 'entryDoor'))


def build(b, walls):
    S, v = b.S, b.v
    min_glass = .036 * S
    for l, ws in enumerate(walls):
        cut = b.levels[l]['planCut']
        for w in ws:
            ax, p, a, c, t, ids = [w[k] for k in ('axis', 'p', 'a', 'b', 't', 'ids')]
            id = next(i for i in ids if i)
            intervals = sorted((o['c'] - o['w'] * S / 2, o['c'] + o['w'] * S / 2, o['id'], o) for o in w['ops'])
            start = a
            for u, U, i, o in intervals:
                _strip(b, l, 'section', id, ax, p, start, u, t, cut)
                if o['kind'] == 'window':
                    _strip(b, l, 'glass', i, ax, p, u, U, max(t * .5, min_glass), cut + .02)
                    for sign in (-1, 1):
                        at = p + sign * t * .35
                        if ax == 'x':
                            b.line(b.key(l, 'plan', 'ink', i), v(u, cut + .03, at), v(U, cut + .03, at))
                        else:
                            b.line(b.key(l, 'plan', 'ink', i), v(at, cut + .03, u), v(at, cut + .03, U))
                elif _swings(o):
                    # 개략적인 여닫이 호. 수량은 창호표가 정한다.
                    rad = U - u
                    pts = []
                    for j in range(13):
                        angle = j * math.pi / 24
                        sa = u + rad * math.cos(angle)
                        pp = p + rad * math.sin(angle)
                        x, z = (sa, pp) if ax == 'x' else (pp, sa)
                        pts.append(v(x, cut + .03, z))
                    for aa, bb in zip(pts, pts[1:]):
                        b.line(b.key(l, 'plan', 'swing', i), aa, bb)
                    x, z = (u, p) if ax == 'x' else (p, u)
                    b.line(b.key(l, 'plan', 'ink', i), v(x, cut + .03, z), pts[-1])
                start = U
            _strip(b, l, 'section', id, ax, p, start, c, t, cut)
