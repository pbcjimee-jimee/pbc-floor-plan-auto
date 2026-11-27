"""fp_validate.py 시험. 명령줄로 실행해 종료 코드와 출력을 본다."""
import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOOL = ROOT / 'agent-kit' / 'tools' / 'fp_validate.py'
BELLARA = ROOT / 'houses' / 'bellara' / 'house.json'
SAMPLE = ROOT / 'houses' / 'sample-plan-only' / 'house.json'

sys.path.insert(0, str(ROOT / 'generator'))
from fpgen import generate  # noqa: E402
from fpgen.source import load_house  # noqa: E402


def run(path, *args):
    p = subprocess.run([sys.executable, str(TOOL), str(path), *args], capture_output=True,
                       encoding='utf-8', env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
    return p.returncode, p.stdout + p.stderr


def generator_totals(house):
    t = defaultdict(float)
    for r in generate(house)['rows']:
        t[r['c']] += r['n']
    return t


class ValidateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def write(self, house):
        path = Path(self.tmp.name) / 'house.json'
        path.write_text(json.dumps(house, ensure_ascii=False), encoding='utf-8')
        return path

    def report(self, path, *args):
        code, out = run(path, '--json', *args)
        return code, json.loads(out)

    def test_examples_pass_and_totals_match_generator(self):
        for path in (BELLARA, SAMPLE):
            with self.subTest(path=path.parent.name):
                code, rep = self.report(path)
                self.assertEqual(code, 0)
                self.assertTrue(rep['ok'])
                expected = generator_totals(load_house(path))
                for c, v in rep['totals'].items():
                    self.assertAlmostEqual(v, expected.get(c, 0), places=2)
                self.assertEqual(rep['warnings'], [])

    def test_bellara_known_totals(self):
        _, rep = self.report(BELLARA)
        got = {c: round(rep['totals'][c], 1) for c in ('walls', 'ceil', 'clad', 'eaves')}
        self.assertEqual(got, {'walls': 541.7, 'ceil': 225.6, 'clad': 138.6, 'eaves': 69.9})
        self.assertEqual([len(lv['rooms']) for lv in rep['levels']], [2, 7, 7])
        self.assertEqual(rep['levels'][1]['openings']['window']['count'], 13)

    def test_text_output(self):
        code, out = run(BELLARA)
        self.assertEqual(code, 0)
        for text in ('[층 0:', 'garage', '분류별 합계', 'walls 541.70', '장부 점검: 경고 없음'):
            self.assertIn(text, out)

    def test_overlapping_rooms_fail_with_room_ids(self):
        h = json.loads(SAMPLE.read_text(encoding='utf-8'))
        h['rooms'][1]['rects'] = [[400, 0, 800, 400]]  # bed가 living과 겹침
        path = self.write(h)
        code, out = run(path)
        self.assertEqual(code, 1)
        self.assertIn('living', out)
        self.assertIn('bed', out)
        code, rep = self.report(path)
        self.assertEqual(code, 1)
        self.assertFalse(rep['ok'])
        self.assertIn('bed', rep['error'])

    def test_missing_file_fails(self):
        code, out = run(Path(self.tmp.name) / 'none.json')
        self.assertEqual(code, 1)
        self.assertIn('오류', out)

    def test_wet_removed_is_not_an_error(self):
        h = json.loads(SAMPLE.read_text(encoding='utf-8'))
        del h['rooms'][2]['wet']  # bath
        code, rep = self.report(self.write(h))
        self.assertEqual(code, 0)
        bath = next(r for r in rep['levels'][0]['rooms'] if r['id'] == 'bath')
        self.assertFalse(bath['wet'])
        self.assertGreater(bath['walls'], 0)

    def test_ledger_warning_and_strict(self):
        h = copy.deepcopy(json.loads(SAMPLE.read_text(encoding='utf-8')))
        h['voids'] = {'ceiling': [[[600, 400, 800, 600]]]}  # bath 천장 전체를 개방부로 → 천장 줄 없음
        path = self.write(h)
        code, rep = self.report(path)
        self.assertEqual(code, 0)
        self.assertTrue(any('bath' in w and '천장' in w for w in rep['warnings']), rep['warnings'])
        code, out = run(path)
        self.assertEqual(code, 0)
        self.assertIn('경고', out)
        code, _ = run(path, '--strict')
        self.assertEqual(code, 1)
        code, _ = run(SAMPLE, '--strict')
        self.assertEqual(code, 0)


if __name__ == '__main__':
    unittest.main()
