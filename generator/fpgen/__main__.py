"""python -m fpgen <house.json> -o <model.json>

성공하면 층별 분류 합계(m²)를 출력하고 0으로, 집 원본이 잘못됐으면 이유를 출력하고 1로 끝난다.
"""
import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

from . import generate
from .source import HouseError, load_house


def main(argv=None):
    sys.stdout.reconfigure(errors='replace')
    ap = argparse.ArgumentParser(prog='python -m fpgen', description='집 원본(house.json)에서 표시 모델(model.json)을 만든다.')
    ap.add_argument('house')
    ap.add_argument('-o', '--out', required=True)
    args = ap.parse_args(argv)
    try:
        model = generate(load_house(args.house))
    except (HouseError, OSError, json.JSONDecodeError) as e:
        print(f'오류: {e}')
        return 1
    Path(args.out).write_text(json.dumps(model, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    for l in range(len(model['levels'])):
        totals = defaultdict(float)
        for r in model['rows']:
            if r['l'] == l:
                totals[r['c']] += r['n']
        print(l, {k: round(v, 2) for k, v in totals.items()})
    print('Quads', sum(len(v) // 4 for v in model['faces'].values()), 'groups', len(model['faces']), 'records', len(model['rows']))
    return 0


if __name__ == '__main__':
    sys.exit(main())
