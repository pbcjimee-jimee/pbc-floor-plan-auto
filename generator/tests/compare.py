"""표시 모델 비교 도우미. 기준값(Surface Ledger model.json)과 생성 결과를 맞춰 본다."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASELINE = ROOT / 'houses' / 'bellara' / 'baseline-model.json'
LEGACY = ROOT / 'generator' / 'legacy' / 'model.py'
# 기준 모델(legacy)에 있는 분류. 기준 모델에는 도장 범위용 새 분류 줄(entry, arch, skirt, fascia 등)이
# 없으므로 줄은 이 분류만 비교한다. 새 분류 줄은 test_scope_rows.py가 따로 본다.
LEGACY_CATS = ('walls', 'tile', 'ceil', 'doors', 'clad', 'render', 'eaves')
# 기준 모델에 없는 새 면 재질. 걸레받이 띠(skirt)는 뷰어가 계단 줄눈과 가려 칠하려고 새로 내는 면이라
# 기준 모델에 없다. 면·선 비교에서 이 재질의 묶음만 뺀다(줄을 LEGACY_CATS로 거르는 것과 같은 이유).
# 그 밖의 묶음은 하나라도 다르면 차이로 보고한다.
NEW_MATS = ('skirt',)


def _legacy(groups):
    """면·선 묶음에서 NEW_MATS 재질을 뺀다. 키는 층|묶음|재질|대상."""
    return {k: v for k, v in groups.items() if k.split('|')[2] not in NEW_MATS}


def baseline():
    return json.loads(BASELINE.read_text(encoding='utf-8'))


def totals(model):
    """분류(c)별 순면적 합."""
    t = defaultdict(float)
    for r in model['rows']:
        t[r['c']] += r['n']
    return dict(t)


def run_legacy():
    """legacy/model.py를 임시 폴더에 복사해 실행하고, 그 폴더에 생긴 model.json을 돌려준다."""
    with tempfile.TemporaryDirectory() as tmp:
        script = Path(tmp) / 'model.py'
        shutil.copyfile(LEGACY, script)
        subprocess.run([sys.executable, str(script)], cwd=tmp, check=True,
                       capture_output=True, env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
        return json.loads((Path(tmp) / 'model.json').read_text(encoding='utf-8'))


def _diff_vertices(kind, a, b, tol, out):
    ka, kb = set(a), set(b)
    for k in sorted(ka - kb):
        out.append(f'{kind}: 기준값에 없는 묶음 {k}')
    for k in sorted(kb - ka):
        out.append(f'{kind}: 빠진 묶음 {k}')
    for k in sorted(ka & kb):
        va, vb = a[k], b[k]
        if len(va) != len(vb):
            out.append(f'{kind}[{k}]: 점 개수 {len(va)} != {len(vb)}')
            continue
        for i, (p, q) in enumerate(zip(va, vb)):
            if len(p) != len(q) or any(abs(x - y) > tol for x, y in zip(p, q)):
                out.append(f'{kind}[{k}][{i}]: {p} != {q}')
                break


def diff_models(a, b, tol=1e-4, ignore=('meta',)):
    """두 표시 모델의 차이 설명 목록. 같으면 빈 목록."""
    out = []
    for key in sorted((set(a) | set(b)) - set(ignore)):
        if key not in a or key not in b:
            out.append(f'최상위 키 {key}가 한쪽에만 있음')
    ra, rb = ([r for r in m.get('rows', []) if r['c'] in LEGACY_CATS] for m in (a, b))
    if len(ra) != len(rb):
        out.append(f'rows: 줄 수 {len(ra)} != {len(rb)}')
    for i, (p, q) in enumerate(zip(ra, rb)):
        if p != q:
            out.append(f'rows[{i}]: {p} != {q}')
    for kind in ('faces', 'lines'):
        if kind not in ignore:
            _diff_vertices(kind, _legacy(a.get(kind, {})), _legacy(b.get(kind, {})), tol, out)
    for key in ('names', 'opens', 'levels'):
        if key not in ignore and a.get(key) != b.get(key):
            out.append(f'{key}: 다름')
    return out


def _pick(groups, mats):
    def keep(k):
        _, grp, mat, _ = k.split('|')
        return (groups is None or grp in groups) and (mats is None or mat in mats)
    return keep


def diff_faces(a, b, groups=None, mats=None, tol=1e-4):
    """묶음(grp)·재질(mat)을 골라 faces와 lines만 비교한다."""
    keep = _pick(groups, mats)
    out = []
    for kind in ('faces', 'lines'):
        _diff_vertices(kind, {k: v for k, v in _legacy(a[kind]).items() if keep(k)},
                       {k: v for k, v in _legacy(b[kind]).items() if keep(k)}, tol, out)
    return out
