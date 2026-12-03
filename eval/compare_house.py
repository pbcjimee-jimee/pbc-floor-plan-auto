"""후보 집 원본을 정답 집 원본과 비교해 통과 여부를 판정한다.

python eval/compare_house.py --candidate <house.json> --reference <house.json> [--json <out>] [--offset dx,dz]

- 두 집 원본을 각각 fpgen.generate로 생성해 장부(rows)를 비교한다. 생성기는 FPGEN_PATH 환경변수가
  가리키는 폴더, 없으면 이 파일 기준 ../generator에서 찾는다.
- 면적은 다시 계산하지 않는다. 예외는 방 짝짓기에 쓰는 방 영역 겹침(직사각형 교집합 넓이)뿐이다.
- 방별 비교는 묶음으로 한다: 같은 층에서 겹침 ÷ 작은 방 넓이 ≥ 0.5인 방끼리 이어 묶고 묶음의 합을 비교한다.
  한쪽이 방을 더 잘게 나눠도(붙박이장, 식당·주방 등) 같은 공간끼리 비교된다.
- 좌표 맞춤: 방 영역을 각자의 coords로 m로 바꾼다. 원점 차이는 전 층 방 영역 경계 상자의 최소 모서리를
  맞춰 보정한다(후보 + 이동량 = 정답 좌표). --offset dx,dz(m)를 주면 그 값을 쓴다.
- 종료 코드: 0 통과, 2 기준 미달, 1 오류(파일 없음, 생성 실패 등).
"""
import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, os.environ.get('FPGEN_PATH') or str(Path(__file__).resolve().parents[1] / 'generator'))
from fpgen import generate  # noqa: E402
from fpgen.source import load_house  # noqa: E402

CATEGORIES = ('walls', 'ceil', 'doors', 'clad', 'render', 'brick', 'eaves')
EXT_CATS = ('clad', 'render', 'brick')   # 외벽 합계 기준. 재료는 정답 파일에 없으므로 재료별로는 채점하지 않는다
TOTAL_TOL = 3.0     # 내벽·천장 합계 ±%
ROOM_TOL = 8.0      # 방별 도장 벽(또는 천장) ±%
ROOM_SHARE = 0.8    # 방별 기준을 맞춰야 하는 정답 방 비율
EXT_TOL = 5.0       # 외벽(클래딩 + 렌더 + 벽돌) 합계 ±%
MATCH_RATIO = 0.5   # 겹친 넓이 ÷ 작은 방 넓이


def _sum(rows, **match):
    """match의 키·값이 모두 같은 줄의 순면적(n) 합."""
    return sum(r['n'] for r in rows if all(r.get(k) == v for k, v in match.items()))


def _ext(rows, **match):
    """외벽 재료(EXT_CATS)를 합친 순면적."""
    return sum(_sum(rows, c=c, **match) for c in EXT_CATS)


def _pct(c, r):
    """정답 대비 % 차이. 정답이 0이면 후보도 0일 때만 0, 아니면 None(비교 불가)."""
    if r == 0:
        return 0.0 if c == 0 else None
    return (c - r) / r * 100


def _diff(c, r):
    p = _pct(c, r)
    # + 0.0은 -0.0을 0.0으로 바꿔 표에 -0.00이 찍히지 않게 한다.
    return {'candidate': round(c, 2), 'reference': round(r, 2), 'diff': round(c - r, 2) + 0.0,
            'pct': None if p is None else round(p, 2) + 0.0}


def _within(d, tol):
    return d['pct'] is not None and abs(d['pct']) <= tol


def _load(path):
    house = load_house(path)
    return house, generate(house)


def _rooms(house, rows):
    """방 ID → 층, 이름, m 단위 직사각형, 넓이, 도장 벽·천장 면적(장부 합)."""
    c = house['coords']
    s, ox, oz = c['unitsPerMetre'], c['originX'], c['originZ']
    out = {}
    for r in house['rooms']:
        rects = [((x - ox) / s, (z - oz) / s, (X - ox) / s, (Z - oz) / s) for x, z, X, Z in r['rects']]
        name = r.get('name') or {}
        out[r['id']] = {'level': r['level'], 'name': name.get('ko') or name.get('en') or r['id'], 'rects': rects,
                        'area': sum((q[2] - q[0]) * (q[3] - q[1]) for q in rects),
                        'walls': _sum(rows, c='walls', o=r['id']), 'ceil': _sum(rows, c='ceil', o=r['id'])}
    return out


def _bbox_min(rooms):
    rects = [q for r in rooms.values() for q in r['rects']]
    return min(q[0] for q in rects), min(q[1] for q in rects)


def _overlap(a, b, dx, dz):
    """방 a(후보, dx·dz만큼 옮김)와 방 b(정답) 직사각형 교집합 넓이 합."""
    total = 0.0
    for x, z, X, Z in a:
        x, z, X, Z = x + dx, z + dz, X + dx, Z + dz
        for u, v, U, V in b:
            w, h = min(X, U) - max(x, u), min(Z, V) - max(z, v)
            if w > 0 and h > 0:
                total += w * h
    return total


def _match(cand, ref, dx, dz):
    """같은 층에서 겹침 ÷ 작은 방 넓이 ≥ 0.5인 방끼리 이어 묶는다(여러 방 ↔ 여러 방).

    한쪽이 방을 더 잘게 나눠도(붙박이장, 식당·주방, 린넨장 등) 묶음의 합으로 비교하려는 것이다.
    돌려주는 값: [(후보 ID 목록, 정답 ID 목록, 묶음 안에서 가장 작은 겹침 비율)]. 짝이 없는 방은 빠진다."""
    parent = {}

    def find(k):
        while parent.setdefault(k, k) != k:
            k = parent[k]
        return k

    edges = []
    for cid, c in cand.items():
        for rid, r in ref.items():
            if c['level'] == r['level']:
                ratio = _overlap(c['rects'], r['rects'], dx, dz) / min(c['area'], r['area'])
                if ratio >= MATCH_RATIO:
                    edges.append((cid, rid, ratio))
                    parent[find(('c', cid))] = find(('r', rid))
    groups = {}
    for cid, rid, ratio in edges:
        g = groups.setdefault(find(('r', rid)), [[], [], 1.0])
        if cid not in g[0]:
            g[0].append(cid)
        if rid not in g[1]:
            g[1].append(rid)
        g[2] = min(g[2], ratio)
    order_c, order_r = list(cand), list(ref)
    return [(sorted(c, key=order_c.index), sorted(r, key=order_r.index), ratio) for c, r, ratio in groups.values()]


def _openings(house):
    by_kind, by_level = {}, {}
    for o in house.get('openings') or []:
        by_kind[o['kind']] = by_kind.get(o['kind'], 0) + 1
        lv = by_level.setdefault(o['level'], {})
        lv[o['kind']] = lv.get(o['kind'], 0) + 1
    windows = by_kind.get('window', 0)
    return by_kind, by_level, windows, sum(by_kind.values()) - windows


def compare(cand_path, ref_path, offset=None):
    """보고 dict를 돌려준다. 실패한 기준이 있으면 report['pass']가 False."""
    ch, cm = _load(cand_path)
    rh, rm = _load(ref_path)
    crow, rrow = cm['rows'], rm['rows']
    nc, nr = len(ch['levels']), len(rh['levels'])

    totals = {k: _diff(_sum(crow, c=k), _sum(rrow, c=k)) for k in CATEGORIES}
    totals['ext'] = _diff(_ext(crow), _ext(rrow))
    by_level = [{'level': l, **{k: _diff(_sum(crow, c=k, l=l), _sum(rrow, c=k, l=l)) for k in CATEGORIES}}
                for l in range(max(nc, nr))]
    faces = sorted({r['a'] for r in crow + rrow if r['c'] in EXT_CATS})
    ext_faces = {a: _diff(_ext(crow, a=a), _ext(rrow, a=a)) for a in faces}

    ck, cl, cw, cd = _openings(ch)
    rk, rl, rw, rd = _openings(rh)
    openings = {
        'by_kind': {k: {'candidate': ck.get(k, 0), 'reference': rk.get(k, 0)} for k in sorted(set(ck) | set(rk))},
        'by_level': [{'level': l, **{k: {'candidate': cl.get(l, {}).get(k, 0), 'reference': rl.get(l, {}).get(k, 0)}
                                     for k in sorted(set(cl.get(l, {})) | set(rl.get(l, {})))}}
                     for l in range(max(nc, nr))],
        'windows': {'candidate': cw, 'reference': rw}, 'doors': {'candidate': cd, 'reference': rd},
    }

    croom, rroom = _rooms(ch, crow), _rooms(rh, rrow)
    if offset is None:
        (cx, cz), (rx, rz) = _bbox_min(croom), _bbox_min(rroom)
        offset, source = (rx - cx, rz - cz), 'auto'
    else:
        source = 'given'
    dx, dz = offset
    pairs = []
    for cids, rids, ratio in _match(croom, rroom, dx, dz):
        ref_walls, ref_ceil = sum(rroom[i]['walls'] for i in rids), sum(rroom[i]['ceil'] for i in rids)
        walls = _diff(sum(croom[i]['walls'] for i in cids), ref_walls)
        ceil = _diff(sum(croom[i]['ceil'] for i in cids), ref_ceil)
        basis = 'walls' if ref_walls > 0 else 'ceil'  # 욕실처럼 도장 벽이 0인 정답 방은 천장으로 판정
        # reference·candidate는 묶음의 방 ID를 +로 이은 글자다(방이 하나면 그 ID 그대로).
        pairs.append({'level': rroom[rids[0]]['level'], 'reference': '+'.join(rids), 'candidate': '+'.join(cids),
                      'references': rids, 'candidates': cids, 'name': ' + '.join(rroom[i]['name'] for i in rids),
                      'overlap': round(ratio, 3), 'walls': walls, 'ceil': ceil, 'basis': basis,
                      'ok': _within(walls if basis == 'walls' else ceil, ROOM_TOL)})
    pairs.sort(key=lambda p: (p['level'], list(rroom).index(p['references'][0])))
    matched_c = {i for p in pairs for i in p['candidates']}
    matched_r = {i for p in pairs for i in p['references']}
    rooms = {'pairs': pairs,
             'unmatched_candidate': [{'level': c['level'], 'id': id, 'name': c['name']}
                                     for id, c in croom.items() if id not in matched_c],
             'unmatched_reference': [{'level': r['level'], 'id': id, 'name': r['name']}
                                     for id, r in rroom.items() if id not in matched_r]}

    room_ok = sum(len(p['references']) for p in pairs if p['ok'])  # 맞은 묶음에 든 정답 방 수
    criteria = [
        _crit('walls_total', f'내벽 합계 ±{TOTAL_TOL:g}%', _within(totals['walls'], TOTAL_TOL),
              f'{totals["walls"]["pct"]}%'),
        _crit('ceil_total', f'천장 합계 ±{TOTAL_TOL:g}%', _within(totals['ceil'], TOTAL_TOL),
              f'{totals["ceil"]["pct"]}%'),
        _crit('rooms', f'정답 방의 {ROOM_SHARE:.0%} 이상이 방별 ±{ROOM_TOL:g}%',
              room_ok >= ROOM_SHARE * len(rroom) if rroom else None,
              f'{room_ok}/{len(rroom)} 방 맞음 (묶음 {len(pairs)}개, '
              f'짝 없는 정답 방 {len(rooms["unmatched_reference"])}개는 미달)'),
        _crit('windows', '창 개수 일치', cw == rw, f'후보 {cw}, 정답 {rw}'),
        _crit('doors', '문 개수 일치', cd == rd, f'후보 {cd}, 정답 {rd}'),
        _crit('ext_total', f'외벽(클래딩 + 렌더 + 벽돌) 합계 ±{EXT_TOL:g}%',
              _within(totals['ext'], EXT_TOL) if totals['ext']['reference'] > 0 else None,
              f'{totals["ext"]["pct"]}%' if totals['ext']['reference'] > 0 else '정답에 외벽 면 없음'),
    ]
    return {
        'candidate': str(cand_path), 'reference': str(ref_path),
        'levels': {'candidate': nc, 'reference': nr, 'same': nc == nr},
        'offset': {'dx': round(dx, 4), 'dz': round(dz, 4), 'source': source},
        'totals': totals, 'by_level': by_level, 'ext_faces': ext_faces, 'openings': openings, 'rooms': rooms,
        'criteria': criteria, 'pass': all(c['status'] != 'fail' for c in criteria),
    }


def _crit(key, label, ok, detail):
    """ok가 None이면 건너뜀."""
    return {'key': key, 'label': label, 'status': 'skip' if ok is None else 'pass' if ok else 'fail',
            'detail': detail}


def _fmt(d):
    pct = '비교 불가' if d['pct'] is None else f'{d["pct"]:+.2f}%'
    return f'{d["candidate"]:>9.2f} {d["reference"]:>9.2f} {d["diff"]:>+9.2f}  {pct}'


STATUS = {'pass': '통과', 'fail': '미달', 'skip': '건너뜀'}


def render(rep):
    out = [f'후보: {rep["candidate"]}', f'정답: {rep["reference"]}']
    lv = rep['levels']
    if not lv['same']:
        out.append(f'주의: 층 수가 다릅니다 (후보 {lv["candidate"]}층, 정답 {lv["reference"]}층)')
    o = rep['offset']
    out.append(f'좌표 맞춤: 후보에 dx {o["dx"]:+.3f} m, dz {o["dz"]:+.3f} m 이동 '
               f'({"방 영역 경계 상자 최소 모서리 맞춤" if o["source"] == "auto" else "--offset 값"})')
    head = f'  {"":<10} {"후보":>9} {"정답":>9} {"차이":>9}  %'
    out += ['', '[분류별 합계 m²]', head]
    out += [f'  {k:<10} {_fmt(d)}' for k, d in rep['totals'].items()]
    out += ['', '[층별 분류 합계 m²]']
    for row in rep['by_level']:
        out.append(f' 층 {row["level"]}')
        out += [f'  {k:<10} {_fmt(row[k])}' for k in CATEGORIES if row[k]['candidate'] or row[k]['reference']]
    out += ['', '[외벽 면별 m²] 클래딩 + 렌더 + 벽돌']
    out += [f'  {a or "-":<10} {_fmt(d)}' for a, d in rep['ext_faces'].items()] or ['  없음']
    op = rep['openings']
    out += ['', '[창·문 개수] (후보 / 정답)',
            f'  창 {op["windows"]["candidate"]} / {op["windows"]["reference"]}, '
            f'문(window 외 전부) {op["doors"]["candidate"]} / {op["doors"]["reference"]}',
            '  종류별: ' + ', '.join(f'{k} {v["candidate"]}/{v["reference"]}' for k, v in op['by_kind'].items())]
    for row in op['by_level']:
        out.append(f'  층 {row["level"]}: ' + ', '.join(f'{k} {v["candidate"]}/{v["reference"]}'
                                                     for k, v in row.items() if k != 'level'))
    rooms = rep['rooms']
    out += ['', '[방 묶음 비교] 겹치는 방끼리 묶어 합으로 비교. 도장 벽·천장 % 차이, * 판정에 쓴 값',
            f'  {"층":<2} {"겹침":>5} {"도장벽%":>9} {"천장%":>9}  판정  정답 ← 후보']
    for p in rooms['pairs']:
        w = '비교 불가' if p['walls']['pct'] is None else f'{p["walls"]["pct"]:+.2f}'
        c = '비교 불가' if p['ceil']['pct'] is None else f'{p["ceil"]["pct"]:+.2f}'
        w, c = (w + '*', c) if p['basis'] == 'walls' else (w, c + '*')
        out.append(f'  {p["level"]:<2} {p["overlap"]:>5.2f} {w:>9} {c:>9}  {"맞음" if p["ok"] else "미달"}  '
                   f'{p["reference"]} ← {p["candidate"]}')
    for side, key in (('정답', 'unmatched_reference'), ('후보', 'unmatched_candidate')):
        items = rooms[key]
        out.append(f'  짝 없는 {side} 방: ' + (', '.join(f'{r["id"]}(층 {r["level"]})' for r in items) or '없음'))
    out += ['', '[판정]']
    out += [f'  {STATUS[c["status"]]:<4} {c["label"]}: {c["detail"]}' for c in rep['criteria']]
    out.append(f'최종 판정: {"통과" if rep["pass"] else "기준 미달"}')
    return '\n'.join(out)


class _Parser(argparse.ArgumentParser):
    def error(self, message):  # 사용법 오류는 2(기준 미달)와 섞이지 않게 1
        self.print_usage(sys.stderr)
        print(f'오류: {message}', file=sys.stderr)
        sys.exit(1)


def _offset(text):
    dx, dz = (float(v) for v in text.split(','))
    return dx, dz


def main(argv=None):
    sys.stdout.reconfigure(errors='replace')
    ap = _Parser(prog='compare_house.py', description='후보 집 원본을 정답과 비교해 판정한다.')
    ap.add_argument('--candidate', required=True)
    ap.add_argument('--reference', required=True)
    ap.add_argument('--json', metavar='OUT', help='보고 전체를 JSON 파일로 쓴다')
    ap.add_argument('--offset', type=_offset, metavar='DX,DZ', help='후보 좌표에 더할 이동량(m)')
    args = ap.parse_args(argv)
    try:
        rep = compare(args.candidate, args.reference, args.offset)
        if args.json:
            Path(args.json).write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding='utf-8')
    except Exception as e:  # 파일 없음, JSON·집 원본 오류, 생성 실패
        print(f'오류: {type(e).__name__}: {e}')
        return 1
    print(render(rep))
    return 0 if rep['pass'] else 2


if __name__ == '__main__':
    sys.exit(main())
