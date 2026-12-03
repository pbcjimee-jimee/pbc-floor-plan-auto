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
                for c, v in {**rep['totals'], **rep['lengths']}.items():
                    self.assertAlmostEqual(v, expected.get(c, 0), delta=0.0051)  # 보고는 소수 둘째 자리 반올림
                self.assertEqual(rep['warnings'], [])

    def test_bellara_known_totals(self):
        _, rep = self.report(BELLARA)
        got = {c: round(rep['totals'][c], 1) for c in ('walls', 'ceil', 'clad', 'eaves')}
        self.assertEqual(got, {'walls': 541.7, 'ceil': 225.6, 'clad': 138.6, 'eaves': 69.9})
        self.assertEqual([len(lv['rooms']) for lv in rep['levels']], [2, 7, 7])
        self.assertEqual(rep['levels'][1]['openings']['window']['count'], 13)

    def test_bellara_lengths(self):
        _, rep = self.report(BELLARA)
        self.assertEqual(set(rep['lengths']), {'arch', 'archExt', 'skirt', 'fascia', 'gutter', 'downpipe'})
        self.assertTrue(all(v > 0 for v in rep['lengths'].values()), rep['lengths'])
        self.assertAlmostEqual(rep['totals']['entry'], 3.27, places=2)

    def test_ext_finish_materials(self):
        h = json.loads(SAMPLE.read_text(encoding='utf-8'))
        for finish in ('clad', 'render', 'brick', 'other'):
            with self.subTest(finish=finish):
                h['levels'][0]['extFinish'] = finish
                code, rep = self.report(self.write(h))
                self.assertEqual(code, 0, rep)
                self.assertGreater(rep['totals'][finish], 0)
        h['levels'][0]['extFinish'] = 'brick'
        h['levels'][0]['extFinishBy'] = {'N': 'clad'}
        code, rep = self.report(self.write(h))
        self.assertEqual(code, 0, rep)
        self.assertGreater(rep['totals']['clad'], 0)
        self.assertGreater(rep['totals']['brick'], 0)

    def test_level_finish_and_paint_note(self):
        # 층별 외벽 재료와 도면의 도장 표기(extPaint: true 도장, false 칠하지 않음, 없음 표기 없음)를 보인다.
        h = json.loads(SAMPLE.read_text(encoding='utf-8'))
        for paint, word in ((True, '도장'), (False, '칠하지 않음'), (None, '표기 없음')):
            with self.subTest(extPaint=paint):
                if paint is None:
                    h['levels'][0].pop('extPaint', None)
                else:
                    h['levels'][0]['extPaint'] = paint
                path = self.write(h)
                code, rep = self.report(path)
                self.assertEqual(code, 0, rep)
                lv = rep['levels'][0]
                self.assertEqual((lv['extFinish'], lv['extFinishBy'], lv['extPaint']), ('render', {}, paint))
                code, out = run(path)
                self.assertEqual(code, 0)
                self.assertIn(f'외벽 재료: render · 도면의 도장 표기: {word}', out)
        h['levels'][0]['extFinishBy'] = {'N': 'brick'}
        code, out = run(self.write(h))
        self.assertIn('외벽 재료: render (N brick)', out)

    def test_ext_paint_not_boolean_fails(self):
        h = json.loads(SAMPLE.read_text(encoding='utf-8'))
        h['levels'][0]['extPaint'] = 'yes'
        code, out = run(self.write(h))
        self.assertEqual(code, 1)
        self.assertIn('extPaint', out)

    def test_unknown_ext_finish_fails(self):
        # 모르는 외벽 재료는 생성기가 거절한다(장부 분류가 될 수 없다). 허용 값을 함께 보여 준다.
        for change in ({'extFinish': 'stone'}, {'extFinishBy': {'N': 'paint'}}):
            with self.subTest(change=change):
                h = json.loads(SAMPLE.read_text(encoding='utf-8'))
                h['levels'][0].update(change)
                code, out = run(self.write(h))
                self.assertEqual(code, 1)
                self.assertIn(next(iter(change)), out)
                self.assertIn('clad, render, brick, other', out)

    def test_text_output(self):
        code, out = run(BELLARA)
        self.assertEqual(code, 0)
        for text in ('[층 0:', 'garage', '분류별 합계', 'walls 541.70', '길이 합계 (m)', 'skirt 174.11', '장부 점검: 경고 없음'):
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



def plan(page, level, scale=1, dx=0, dz=0, width=1191, height=842):
    return {'page': page, 'width': width, 'height': height, 'title_text': f'A-{page:03d} | PLAN', 'kind': 'plan',
            'level': level, 'toHouse': {'scale': scale, 'dx': dx, 'dz': dz}}


class SheetsTest(unittest.TestCase):
    """--sheets: 평면 장의 level·toHouse 점검."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def sheets(self, items, name='sheets.json'):
        path = Path(self.tmp.name) / name
        path.write_text(json.dumps(items, ensure_ascii=False), encoding='utf-8')
        return path

    def report(self, house, items, *args):
        code, out = run(house, '--json', '--sheets', str(self.sheets(items)), *args)
        return code, json.loads(out)

    def test_sample_passes(self):
        items = [{'page': 1, 'width': 1191, 'height': 842, 'kind': 'cover', 'title_text': 'COVER'}, plan(2, 0)]
        code, rep = self.report(SAMPLE, items)
        self.assertEqual(code, 0, rep)
        self.assertTrue(rep['ok'])
        sh = rep['sheets']
        self.assertEqual((sh['ok'], sh['errors'], sh['warnings']), (True, [], []))
        self.assertEqual(sh['levels'][0]['page'], 2)
        self.assertEqual(sh['levels'][0]['bbox'], [0, 0, 800, 600])
        code, out = run(SAMPLE, '--sheets', str(self.sheets(items)))
        self.assertEqual(code, 0)
        self.assertIn('도면 장 점검: 통과', out)
        self.assertIn('[층 0] 쪽 2', out)

    def test_shifted_transform_passes(self):
        # 집 좌표 = 쪽 좌표 × 1 + (100, 50): 쪽 위에서는 방이 (-100, -50)만큼 옮겨져 있다 → 쪽 안
        code, rep = self.report(SAMPLE, [plan(1, 0, dx=-100, dz=-50)])
        self.assertEqual(code, 0, rep)
        self.assertEqual(rep['sheets']['levels'][0]['bbox'], [100, 50, 900, 650])

    def test_wrong_transform_fails_with_level(self):
        path = self.sheets([plan(1, 0, dx=2000)])
        code, out = run(SAMPLE, '--sheets', str(path))
        self.assertEqual(code, 1)
        self.assertIn('층 0', out)
        self.assertIn('밖으로', out)
        code, rep = self.report(SAMPLE, [plan(1, 0, dx=2000)])
        self.assertEqual(code, 1)
        self.assertTrue(rep['ok'])  # 집 원본 자체는 통과
        self.assertFalse(rep['sheets']['ok'])
        self.assertTrue(any('층 0' in e for e in rep['sheets']['errors']))

    def test_missing_level_sheet_fails(self):
        items = [{'page': 1, 'width': 1191, 'height': 842, 'kind': 'plan', 'title_text': 'PLAN'}]
        code, rep = self.report(SAMPLE, items)
        self.assertEqual(code, 1)
        self.assertTrue(any('층 0' in e and '평면 장이 없다' in e for e in rep['sheets']['errors']))

    def test_bad_transform_values_fail(self):
        for t in ({'scale': 0, 'dx': 0, 'dz': 0}, {'scale': '1', 'dx': 0, 'dz': 0}, {'scale': 1, 'dx': 0}, [1, 0, 0]):
            with self.subTest(t=t):
                item = plan(1, 0)
                item['toHouse'] = t
                code, rep = self.report(SAMPLE, [item])
                self.assertEqual(code, 1)
                self.assertTrue(any('toHouse' in e for e in rep['sheets']['errors']))

    def test_warnings(self):
        # 같은 층 평면 장 둘 → 경고(둘 다 맞으면 통과), --strict면 1
        code, rep = self.report(SAMPLE, [plan(1, 0), plan(2, 0)])
        self.assertEqual(code, 0)
        self.assertTrue(any('2개' in w for w in rep['sheets']['warnings']))
        code, _ = self.report(SAMPLE, [plan(1, 0), plan(2, 0)], '--strict')
        self.assertEqual(code, 1)
        # scale이 너무 크면(축척이 틀렸을 때) 쪽 위의 방이 아주 작다: 넓이 0.5% 미만 → 경고
        code, rep = self.report(SAMPLE, [plan(1, 0, scale=20)])
        self.assertEqual(code, 0)
        self.assertTrue(any('축척' in w for w in rep['sheets']['warnings']), rep['sheets'])
        # toHouse를 적지 못한 장(level만) → 경고
        item = plan(1, 0)
        del item['toHouse']
        code, rep = self.report(SAMPLE, [item])
        self.assertEqual(code, 0)
        self.assertTrue(any('review.json' in w for w in rep['sheets']['warnings']))

    def test_unreadable_sheets_fails(self):
        path = Path(self.tmp.name) / 'broken.json'
        path.write_text('{not json', encoding='utf-8')
        code, rep = (lambda c, o: (c, json.loads(o)))(*run(SAMPLE, '--json', '--sheets', str(path)))
        self.assertEqual(code, 1)
        self.assertFalse(rep['sheets']['ok'])
        code, rep = self.report(SAMPLE, {'sheets': []})
        self.assertEqual(code, 1)

    def test_without_sheets_output_unchanged(self):
        for args in ((), ('--json',)):
            with self.subTest(args=args):
                _, before = run(SAMPLE, *args)
                self.assertNotIn('도면 장', before)
                self.assertNotIn('"sheets"', before)
        code, rep = (lambda c, o: (c, json.loads(o)))(*run(SAMPLE, '--json'))
        self.assertEqual(code, 0)
        self.assertNotIn('sheets', rep)

    def test_bellara_three_levels(self):
        """Bellara 원본 좌표는 1191×842 쪽보다 크다(x 최대 약 1650). 항등 변환이면 세 층 모두 쪽 밖,
        배율 2(쪽 좌표 × 2 = 집 좌표)면 세 층 모두 쪽 안이다."""
        code, rep = self.report(BELLARA, [plan(3, 0), plan(4, 1), plan(5, 2)])
        self.assertEqual(code, 1)
        errs = rep['sheets']['errors']
        for l in range(3):
            self.assertTrue(any(e.startswith(f'층 {l},') and '밖으로' in e for e in errs), errs)
        code, rep = self.report(BELLARA, [plan(3, 0, scale=2), plan(4, 1, scale=2), plan(5, 2, scale=2)])
        self.assertEqual(code, 0, rep['sheets'])
        self.assertEqual([e['level'] for e in rep['sheets']['levels']], [0, 1, 2])


if __name__ == '__main__':
    unittest.main()
