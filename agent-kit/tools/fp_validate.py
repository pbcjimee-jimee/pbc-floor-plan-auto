"""집 원본(house.json) 검증과 장부 요약.

python fp_validate.py <house.json> [--sheets <sheets.json>] [--json] [--strict]

- 생성기(fpgen)로 검사·생성한다. 생성기는 FPGEN_PATH 환경변수가 가리키는 폴더, 없으면 이 파일 기준
  ../../generator에서 찾는다.
- 종료 코드: 0 통과, 1 오류(집 원본이 잘못됐거나 생성 실패). --strict면 장부 점검 경고도 1.
- 면적은 다시 계산하지 않는다. 숫자는 전부 생성기 장부(rows)를 걸러 더한 값이다.
- --sheets: 장 목록의 평면 장(level·toHouse)이 집 원본과 맞는지 본다(check_sheets). 오류가 있으면 종료 코드 1,
  --strict면 경고도 1. 결과는 보고의 `sheets`에 있다(`ok`는 집 원본 결과 그대로).
"""
import argparse
import json
import math
import os
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, os.environ.get('FPGEN_PATH') or str(Path(__file__).resolve().parents[2] / 'generator'))
from fpgen import generate  # noqa: E402
from fpgen.source import HouseError, load_house  # noqa: E402

# 면적 분류(m²). 외벽은 재료(clad·render·brick·other)가 분류다.
CATEGORIES = ('walls', 'ceil', 'doors', 'clad', 'eaves', 'render', 'tile', 'brick', 'other',
              'entry', 'entryExt', 'doorsExt', 'win', 'winExt')
# 길이 분류(m). 장부 줄에 u: 'm'이 있다. 면적과 섞어 더하지 않는다.
LENGTHS = ('arch', 'archExt', 'skirt', 'fascia', 'gutter', 'downpipe')
# levels[].extPaint(도면의 도장 표기, 참고 값). 칠할지는 앱의 도장 범위가 정한다.
PAINT_NOTE = {True: '도장', False: '칠하지 않음', None: '표기 없음'}


def _name(label, fallback):
    label = label or {}
    return label.get('ko') or label.get('en') or fallback


def _sum(rows, **match):
    """match의 키·값이 모두 같은 줄의 순면적(n) 합."""
    return sum(r['n'] for r in rows if all(r.get(k) == v for k, v in match.items()))


def summarize(house, model):
    """생성 결과를 층별 방·개구부, 분류별 합계, 장부 점검 경고로 요약한다."""
    rows = model['rows']
    levels = []
    for l, lv in enumerate(house['levels']):
        rooms = [{'id': r['id'], 'name': _name(r.get('name'), r['id']), 'rl': r['rl'],
                  'ceil': round(_sum(rows, c='ceil', o=r['id']), 2),
                  'walls': round(_sum(rows, c='walls', o=r['id']), 2),
                  'wet': bool(r.get('wet'))}
                 for r in house['rooms'] if r['level'] == l]
        openings = defaultdict(list)
        for o in house.get('openings') or []:
            if o['level'] == l:
                openings[o['kind']].append(o['id'])
        levels.append({'level': l, 'name': _name(lv.get('name'), str(l)), 'rooms': rooms,
                       'extFinish': lv['extFinish'], 'extFinishBy': lv.get('extFinishBy') or {},
                       'extPaint': lv.get('extPaint'),
                       'openings': {k: {'count': len(v), 'ids': v} for k, v in openings.items()}})
    totals = {c: round(_sum(rows, c=c), 2) for c in CATEGORIES}
    lengths = {c: round(_sum(rows, c=c), 2) for c in LENGTHS}
    return {'ok': True, 'levels': levels, 'totals': totals, 'lengths': lengths, 'warnings': _check(house, rows)}


def _check(house, rows):
    """장부 점검. 어긋난 것을 경고 문장 목록으로 돌려준다."""
    out = []
    for i, r in enumerate(rows):
        if any(r.get(k, 0) < 0 for k in ('n', 'g', 'd')):
            out.append(f'음수 면적: rows[{i}] {r["c"]} {r["o"]} n={r["n"]} g={r["g"]} d={r["d"]}')
    for room in house['rooms']:
        id = room['id']
        if room.get('wet') and _sum(rows, c='walls', o=id) > 0:
            out.append(f'욕실 {id}가 도장 벽(walls)에 있음')
        if not any(r['c'] == 'ceil' and r['o'] == id for r in rows):
            out.append(f'방 {id}에 천장 줄이 없음')
        if _sum(rows, c='walls', o=id) + _sum(rows, c='tile', o=id) <= 0:
            out.append(f'방 {id}의 벽 면적이 0 (walls·tile 둘 다 없음)')
    return out


COVER_MIN = 0.005   # 방 넓이 합이 쪽 넓이의 이 비율보다 작으면 축척을 의심한다
EDGE_TOL = 0.5      # 쪽 경계 허용 오차(pt)


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def check_sheets(house, sheets):
    """방이 있는 층마다 평면 장(kind plan, level)과 toHouse를 점검한다.

    toHouse는 쪽 좌표(pt) → 집 원본 좌표: x = scale × pt_x + dx, z = scale × pt_y + dz.
    방 직사각형을 거꾸로 쪽 좌표로 바꿔 쪽 안에 드는지 본다."""
    errors, warnings, levels = [], [], []
    if not isinstance(sheets, list):
        return {'ok': False, 'errors': ['sheets.json이 장 목록(배열)이 아니다'], 'warnings': [], 'levels': []}
    plans = []
    for i, sh in enumerate(sheets):
        if not isinstance(sh, dict):
            errors.append(f'sheets[{i}]가 객체가 아니다')
            continue
        if 'level' not in sh and 'toHouse' not in sh:
            continue
        where = f'쪽 {sh.get("page", f"sheets[{i}]")}'
        if sh.get('kind') != 'plan':
            warnings.append(f'{where}: level·toHouse는 평면 장(kind "plan")에만 적는다. 이 장은 kind {sh.get("kind")!r}이라 보지 않는다')
            continue
        lv = sh.get('level')
        if not (isinstance(lv, int) and not isinstance(lv, bool) and 0 <= lv < len(house['levels'])):
            errors.append(f'{where}: level {lv!r}은 집 원본의 층 번호(0~{len(house["levels"]) - 1})가 아니다')
            continue
        if not (isinstance(sh.get('page'), int) and _num(sh.get('width')) and _num(sh.get('height'))
                and sh['width'] > 0 and sh['height'] > 0):
            errors.append(f'{where}: page(정수)·width·height(양수)가 필요하다')
            continue
        plans.append(sh)

    for l in range(len(house['levels'])):
        rects = [(r['id'], q) for r in house['rooms'] if r['level'] == l for q in r['rects']]
        if not rects:
            continue
        own = [sh for sh in plans if sh['level'] == l]
        if not own:
            errors.append(f'층 {l}: 이 층을 그린 평면 장이 없다(sheets.json의 평면 장에 "level": {l}을 적는다)')
            continue
        if len(own) > 1:
            warnings.append(f'층 {l}: level {l}인 평면 장이 {len(own)}개다(쪽 {", ".join(str(sh["page"]) for sh in own)}). '
                            f'그 층 전체를 그린 장 하나에만 적는다')
        for sh in own:
            page, w, h = sh['page'], sh['width'], sh['height']
            t = sh.get('toHouse')
            entry = {'level': l, 'page': page, 'width': w, 'height': h, 'toHouse': t}
            levels.append(entry)
            if t is None:
                warnings.append(f'층 {l}, 쪽 {page}: toHouse가 없다. 이 식으로 적을 수 없는 장이면 review.json에 이유가 있어야 한다')
                continue
            if not (isinstance(t, dict) and all(_num(t.get(k)) for k in ('scale', 'dx', 'dz')) and t['scale'] > 0):
                errors.append(f'층 {l}, 쪽 {page}: toHouse는 숫자 {{scale, dx, dz}}이고 scale > 0이어야 한다: {t!r}')
                continue
            s, dx, dz = t['scale'], t['dx'], t['dz']
            onpage = [(id, ((x - dx) / s, (z - dz) / s, (X - dx) / s, (Z - dz) / s)) for id, (x, z, X, Z) in rects]
            box = [min(q[0] for _, q in onpage), min(q[1] for _, q in onpage),
                   max(q[2] for _, q in onpage), max(q[3] for _, q in onpage)]
            area = sum((q[2] - q[0]) * (q[3] - q[1]) for _, q in onpage)
            entry['bbox'] = [round(v, 2) for v in box]
            entry['coverage'] = round(area / (w * h), 4)
            out = sorted({id for id, q in onpage
                          if q[0] < -EDGE_TOL or q[1] < -EDGE_TOL or q[2] > w + EDGE_TOL or q[3] > h + EDGE_TOL})
            if out:
                errors.append(f'층 {l}, 쪽 {page}: 방 {", ".join(out)}이 쪽({w:g}×{h:g} pt) 밖으로 나간다 '
                              f'(쪽 좌표 범위 x {box[0]:.1f}~{box[2]:.1f}, y {box[1]:.1f}~{box[3]:.1f}). toHouse가 틀렸다')
            elif entry['coverage'] < COVER_MIN:
                warnings.append(f'층 {l}, 쪽 {page}: 방 넓이가 쪽 넓이의 {entry["coverage"] * 100:.2f}%뿐이다. '
                                f'toHouse의 scale(축척)이 틀렸을 수 있다')
    return {'ok': not errors, 'errors': errors, 'warnings': warnings, 'levels': levels}


def render_sheets(rep):
    lines = ['', f'도면 장 점검: {"통과" if rep["ok"] else "오류"} (오류 {len(rep["errors"])}개, 경고 {len(rep["warnings"])}개)']
    for e in rep['levels']:
        t = e['toHouse']
        line = f'  [층 {e["level"]}] 쪽 {e["page"]} ({e["width"]:g}×{e["height"]:g} pt)'
        if isinstance(t, dict) and 'bbox' in e:
            b = e['bbox']
            line += (f' toHouse scale {t["scale"]:g} dx {t["dx"]:g} dz {t["dz"]:g} → 방 범위 x {b[0]:g}~{b[2]:g}, '
                     f'y {b[1]:g}~{b[3]:g}, 쪽 넓이의 {e["coverage"] * 100:.1f}%')
        else:
            line += f' toHouse {t!r}'
        lines.append(line)
    lines += [f'  오류: {m}' for m in rep['errors']]
    lines += [f'  경고: {m}' for m in rep['warnings']]
    return '\n'.join(lines)


def render(report, path):
    lines = [f'집 원본: {path}', '결과: 통과 (집 원본 오류 없음)', '']
    for lv in report['levels']:
        lines.append(f'[층 {lv["level"]}: {lv["name"]}]')
        by = ', '.join(f'{d} {v}' for d, v in lv['extFinishBy'].items())
        paint = PAINT_NOTE[lv['extPaint']]
        lines.append(f'  외벽 재료: {lv["extFinish"]}{f" ({by})" if by else ""} · 도면의 도장 표기: {paint}')
        # 한글은 글자 폭이 달라 줄이 어긋나므로 이름을 맨 뒤에 둔다.
        lines.append(f'  {"방 ID":<10} {"바닥RL":>7} {"천장m²":>8} {"도장벽m²":>9} {"욕실":<3} 이름')
        for r in lv['rooms']:
            lines.append(f'  {r["id"]:<10} {r["rl"]:>7.2f} {r["ceil"]:>8.2f} {r["walls"]:>9.2f} '
                         f'{"예" if r["wet"] else "-":<4} {r["name"]}')
        ops = lv['openings']
        if ops:
            lines.append('  개구부: ' + ', '.join(f'{k} {v["count"]}' for k, v in ops.items()))
            for k, v in ops.items():
                lines.append(f'    {k}: {" ".join(v["ids"])}')
        else:
            lines.append('  개구부: 없음')
        lines.append('')
    lines.append('분류별 합계 (m²): ' + ', '.join(f'{c} {v:.2f}' for c, v in report['totals'].items()))
    lines.append('길이 합계 (m): ' + ', '.join(f'{c} {v:.2f}' for c, v in report['lengths'].items()))
    lines.append('')
    if report['warnings']:
        lines.append(f'장부 점검: 경고 {len(report["warnings"])}개')
        lines += [f'  경고: {w}' for w in report['warnings']]
    else:
        lines.append('장부 점검: 경고 없음')
    return '\n'.join(lines)


class _Parser(argparse.ArgumentParser):
    def error(self, message):  # 사용법 오류도 종료 코드 1
        self.print_usage(sys.stderr)
        print(f'오류: {message}', file=sys.stderr)
        sys.exit(1)


def main(argv=None):
    sys.stdout.reconfigure(errors='replace')
    ap = _Parser(prog='fp_validate.py', description='집 원본을 생성기로 검사하고 장부를 요약한다.')
    ap.add_argument('house')
    ap.add_argument('--json', action='store_true', help='보고를 JSON 한 덩어리로 출력')
    ap.add_argument('--strict', action='store_true', help='장부·도면 장 점검 경고가 있으면 종료 코드 1')
    ap.add_argument('--sheets', help='장 목록(sheets.json). 평면 장의 level·toHouse를 집 원본과 대조한다')
    args = ap.parse_args(argv)
    try:
        house = load_house(args.house)
        report = summarize(house, generate(house))
    except Exception as e:  # HouseError, 파일·JSON 오류, 생성기 예외 모두 메시지를 그대로 보여 준다.
        msg = str(e) if isinstance(e, HouseError) else f'{type(e).__name__}: {e}'
        print(json.dumps({'ok': False, 'error': msg}, ensure_ascii=False) if args.json else f'오류: {msg}')
        return 1
    warned = bool(report['warnings'])
    if args.sheets:
        try:
            sheets = json.loads(Path(args.sheets).read_text(encoding='utf-8'))
        except (OSError, ValueError) as e:
            rep = {'ok': False, 'errors': [f'sheets.json을 읽지 못했다: {type(e).__name__}: {e}'], 'warnings': [], 'levels': []}
        else:
            rep = check_sheets(house, sheets)
        report['sheets'] = rep
        warned = warned or bool(rep['warnings'])
    text = render(report, args.house) + (render_sheets(report['sheets']) if args.sheets else '')
    print(json.dumps(report, ensure_ascii=False, indent=1) if args.json else text)
    if args.sheets and not report['sheets']['ok']:
        return 1
    return 1 if args.strict and warned else 0


if __name__ == '__main__':
    sys.exit(main())
