"""집 원본(house.json) 검증과 장부 요약.

python fp_validate.py <house.json> [--json] [--strict]

- 생성기(fpgen)로 검사·생성한다. 생성기는 FPGEN_PATH 환경변수가 가리키는 폴더, 없으면 이 파일 기준
  ../../generator에서 찾는다.
- 종료 코드: 0 통과, 1 오류(집 원본이 잘못됐거나 생성 실패). --strict면 장부 점검 경고도 1.
- 면적은 다시 계산하지 않는다. 숫자는 전부 생성기 장부(rows)를 걸러 더한 값이다.
"""
import argparse
import json
import os
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, os.environ.get('FPGEN_PATH') or str(Path(__file__).resolve().parents[2] / 'generator'))
from fpgen import generate  # noqa: E402
from fpgen.source import HouseError, load_house  # noqa: E402

CATEGORIES = ('walls', 'ceil', 'doors', 'clad', 'eaves', 'render', 'tile')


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
                       'openings': {k: {'count': len(v), 'ids': v} for k, v in openings.items()}})
    totals = {c: round(_sum(rows, c=c), 2) for c in CATEGORIES}
    return {'ok': True, 'levels': levels, 'totals': totals, 'warnings': _check(house, rows)}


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


def render(report, path):
    lines = [f'집 원본: {path}', '결과: 통과 (집 원본 오류 없음)', '']
    for lv in report['levels']:
        lines.append(f'[층 {lv["level"]}: {lv["name"]}]')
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
    ap.add_argument('--strict', action='store_true', help='장부 점검 경고가 있으면 종료 코드 1')
    args = ap.parse_args(argv)
    try:
        house = load_house(args.house)
        report = summarize(house, generate(house))
    except Exception as e:  # HouseError, 파일·JSON 오류, 생성기 예외 모두 메시지를 그대로 보여 준다.
        msg = str(e) if isinstance(e, HouseError) else f'{type(e).__name__}: {e}'
        print(json.dumps({'ok': False, 'error': msg}, ensure_ascii=False) if args.json else f'오류: {msg}')
        return 1
    print(json.dumps(report, ensure_ascii=False, indent=1) if args.json else render(report, args.house))
    return 1 if args.strict and report['warnings'] else 0


if __name__ == '__main__':
    sys.exit(main())
