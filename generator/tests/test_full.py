"""전체 표시 모델: 기준값 일치, 장부 불변식, meta, 명령줄 도구."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from fpgen import generate
from fpgen.source import load_house
from tests.compare import baseline, diff_models
from tests.helpers import BELLARA, ROOT, minimal_house


class Full(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = generate(load_house(BELLARA))

    def test_full_model_matches_baseline(self):
        self.assertEqual(diff_models(self.model, baseline()), [])

    def test_ledger_invariants(self):
        m = self.model
        wet = {'bath1', 'bath2', 'ens'}
        self.assertFalse([r for r in m['rows'] if r['n'] < 0 or r['d'] < 0])
        self.assertFalse([r for r in m['rows'] if r['o'] in wet and r['c'] == 'walls'])

    def test_bellara_counts(self):
        # legacy model.py 끝의 Bellara 전용 검사를 옮긴 것.
        ops = self.model['opens']
        self.assertEqual(len([i for i in ops if i.startswith('W')]), 26)
        self.assertEqual(len([i for i in ops if i.startswith(('D1-', 'D2-', 'D3-'))]), 10)
        self.assertAlmostEqual(sum(r['n'] for r in self.model['rows'] if r['c'] == 'doors'), 37.464, delta=.001)

    def test_minimal_house_generates(self):
        m = generate(minimal_house())
        # D1은 외벽의 여닫이문이라 실내 면(doors)·바깥 면(doorsExt)과 아키트레이브 양쪽이 생긴다.
        self.assertEqual({r['c'] for r in m['rows']},
                         {'walls', 'render', 'doors', 'ceil', 'doorsExt', 'arch', 'archExt', 'skirt'})

    def test_meta(self):
        m = self.model['meta']
        self.assertEqual(m['gen'], 2)
        self.assertEqual(m['title'], '4 Bellara Avenue')
        self.assertEqual(m['baseRL'], 6.0)
        self.assertEqual([l['en'] for l in m['levels']], ['Garage', 'Ground', 'Upper'])
        self.assertEqual(m['has'], {'exterior': True, 'roof': True, 'site': True})
        tags = {t['id']: t for t in m['roomTags']}
        self.assertEqual(len(tags), 15)                  # st1에는 이름표가 없다
        self.assertEqual(tags['hall2'], {'l': 2, 'id': 'hall2', 'ko': '복도', 'en': 'Hall',
                                         'at': [round((1252 - 799.8) / 46.77165, 4), round(12.30 - 6 + .4, 4),
                                                round((615 - 293) / 46.77165, 4)]})

    def test_minimal_meta(self):
        h = minimal_house()
        self.assertEqual(generate(h)['meta']['roomTags'], [])      # tagAt이 없으면 이름표 없음
        h['rooms'][0]['tagAt'] = [200, 150]
        m = generate(h)['meta']
        self.assertEqual(m['has'], {'exterior': False, 'roof': False, 'site': False})
        self.assertEqual(m['roomTags'], [{'l': 0, 'id': 'room', 'ko': '방', 'en': 'Room', 'at': [2.0, 0.4, 1.5]}])

    def test_name_fallback(self):                   # Review Focus 5
        h = minimal_house()
        h['rooms'][0]['name'] = {'en': 'Room'}
        self.assertEqual(generate(h)['names'][h['rooms'][0]['id']], ['Room', 'Room'])
        h['rooms'][0]['name'] = {}
        self.assertEqual(generate(h)['names']['room'], ['room', 'room'])


def run_cli(*args):
    env = {**os.environ, 'PYTHONIOENCODING': 'utf-8'}
    return subprocess.run([sys.executable, '-m', 'fpgen', *map(str, args)], cwd=ROOT / 'generator',
                          capture_output=True, text=True, encoding='utf-8', env=env)


class Cli(unittest.TestCase):
    def test_cli_writes_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / 'model.json'
            p = run_cli(BELLARA, '-o', out)
            self.assertEqual(p.returncode, 0, p.stderr)
            self.assertEqual(diff_models(json.loads(out.read_text(encoding='utf-8')), baseline()), [])
            self.assertIn('walls', p.stdout)

    def test_cli_reports_error(self):
        h = minimal_house()
        h['rooms'].append({**h['rooms'][0], 'id': 'dup'})
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / 'house.json'
            src.write_text(json.dumps(h, ensure_ascii=False), encoding='utf-8')
            p = run_cli(src, '-o', Path(tmp) / 'model.json')
            self.assertEqual(p.returncode, 1)
            self.assertIn('dup', p.stdout + p.stderr)
            self.assertFalse((Path(tmp) / 'model.json').exists())


if __name__ == '__main__':
    unittest.main()
