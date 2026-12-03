"""compare_house.py 시험. 정답을 조금씩 고친 후보로 판정을 확인한다."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'eval' / 'compare_house.py'
BELLARA = ROOT / 'houses' / 'bellara' / 'house.json'
SAMPLE = ROOT / 'houses' / 'sample-plan-only' / 'house.json'

sys.path.insert(0, str(ROOT / 'eval'))
import compare_house  # noqa: E402


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def status(rep):
    return {c['key']: c['status'] for c in rep['criteria']}


class CompareTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)

    def write(self, house, name='candidate.json'):
        path = Path(self.tmp.name) / name
        path.write_text(json.dumps(house, ensure_ascii=False), encoding='utf-8')
        return path

    def cli(self, cand, ref, *args):
        p = subprocess.run([sys.executable, str(SCRIPT), '--candidate', str(cand), '--reference', str(ref), *args],
                           capture_output=True, encoding='utf-8', env={**os.environ, 'PYTHONIOENCODING': 'utf-8'})
        return p.returncode, p.stdout + p.stderr

    def test_self_compare_bellara(self):
        out = Path(self.tmp.name) / 'report.json'
        code, text = self.cli(BELLARA, BELLARA, '--json', str(out))
        self.assertEqual(code, 0, text)
        self.assertIn('최종 판정: 통과', text)
        rep = json.loads(out.read_text(encoding='utf-8'))
        self.assertTrue(rep['pass'])
        for d in list(rep['totals'].values()) + list(rep['ext_faces'].values()):
            self.assertEqual(d['pct'], 0)
        for row in rep['by_level']:
            for k in compare_house.CATEGORIES:
                self.assertEqual(row[k]['diff'], 0)
        self.assertEqual(len(rep['rooms']['pairs']), 16)
        self.assertTrue(all(p['candidate'] == p['reference'] and p['ok'] for p in rep['rooms']['pairs']))
        self.assertEqual(rep['rooms']['unmatched_candidate'], [])
        self.assertEqual(rep['rooms']['unmatched_reference'], [])
        self.assertEqual((rep['offset']['dx'], rep['offset']['dz']), (0, 0))
        self.assertEqual(set(status(rep).values()), {'pass'})

    def test_shrunk_room_fails_room_criterion(self):
        h = load(BELLARA)
        st0 = next(r for r in h['rooms'] if r['id'] == 'st0')
        x, z, X, Z = st0['rects'][0]
        st0['rects'][0] = [x, z, X, Z - 0.3 * (Z - z)]  # 깊이를 30% 줄임
        rep = compare_house.compare(self.write(h), BELLARA)
        pair = next(p for p in rep['rooms']['pairs'] if p['reference'] == 'st0')
        self.assertEqual(pair['candidate'], 'st0')
        self.assertFalse(pair['ok'])
        self.assertLess(pair['walls']['pct'], -8)
        self.assertTrue(all(p['ok'] for p in rep['rooms']['pairs'] if p['reference'] != 'st0'))

    def test_missing_window_fails_count(self):
        h = load(BELLARA)
        h['openings'] = [o for o in h['openings'] if o['id'] != 'W101']
        path = self.write(h)
        rep = compare_house.compare(path, BELLARA)
        self.assertEqual(rep['openings']['windows'], {'candidate': 25, 'reference': 26})
        self.assertEqual(status(rep)['windows'], 'fail')
        self.assertEqual(status(rep)['doors'], 'pass')
        self.assertFalse(rep['pass'])
        code, text = self.cli(path, BELLARA)
        self.assertEqual(code, 2)
        self.assertIn('기준 미달', text)

    def test_shifted_origin_is_aligned(self):
        dx, dz = 137, -42  # 도면 단위. coords.originX/originZ는 그대로 둔다.
        h = load(SAMPLE)
        for r in h['rooms']:
            r['rects'] = [[x + dx, z + dz, X + dx, Z + dz] for x, z, X, Z in r['rects']]
            if 'tagAt' in r:
                r['tagAt'] = [r['tagAt'][0] + dx, r['tagAt'][1] + dz]
        for o in h['openings']:
            # axis x: z = p인 벽, c는 x 방향 / axis z: x = p인 벽, c는 z 방향
            o['p'], o['c'] = (o['p'] + dz, o['c'] + dx) if o['axis'] == 'x' else (o['p'] + dx, o['c'] + dz)
        path = self.write(h)
        rep = compare_house.compare(path, SAMPLE)
        s = load(SAMPLE)['coords']['unitsPerMetre']
        self.assertAlmostEqual(rep['offset']['dx'], -dx / s)
        self.assertAlmostEqual(rep['offset']['dz'], -dz / s)
        self.assertEqual(rep['offset']['source'], 'auto')
        self.assertEqual(len(rep['rooms']['pairs']), 3)
        self.assertTrue(all(p['overlap'] == 1 and p['ok'] for p in rep['rooms']['pairs']))
        self.assertTrue(rep['pass'])
        self.assertEqual(self.cli(path, SAMPLE)[0], 0)
        # --offset을 주면 그 값을 쓴다. 0이면 bed·bath가 짝을 잃어 방별 기준이 미달된다.
        code, text = self.cli(path, SAMPLE, '--offset', '0,0')
        self.assertEqual(code, 2, text)
        self.assertIn('--offset 값', text)

    def split_living(self, open_pair):
        h = load(SAMPLE)
        living = h['rooms'][0]
        living['rects'] = [[0, 100, 500, 400]]
        h['rooms'].insert(1, {**living, 'id': 'living_a', 'rects': [[0, 0, 500, 100]]})
        del h['rooms'][1]['tagAt']
        if open_pair:
            h['openPairs'] = [['living', 'living_a']]
        return compare_house.compare(self.write(h), SAMPLE)

    def test_split_room_is_grouped_with_its_other_half(self):
        rep = self.split_living(open_pair=False)
        self.assertEqual(rep['rooms']['unmatched_candidate'], [])
        self.assertEqual(rep['rooms']['unmatched_reference'], [])
        pair = next(p for p in rep['rooms']['pairs'] if p['reference'] == 'living')
        self.assertEqual((pair['candidate'], pair['candidates']), ('living+living_a', ['living', 'living_a']))
        self.assertGreater(pair['walls']['pct'], 0)  # 둘 사이에 생긴 벽만큼 늘어난다
        self.assertLess(abs(pair['ceil']['pct']), 5)  # 사이 벽 두께만큼만 준다
        # 합계 기준은 짝짓기와 상관없이 합계 차이로 판정된다.
        for key, cat in (('walls_total', 'walls'), ('ceil_total', 'ceil')):
            pct = rep['totals'][cat]['pct']
            self.assertNotEqual(pct, 0)
            self.assertEqual(status(rep)[key], 'pass' if abs(pct) <= 3 else 'fail')

    def test_split_room_with_open_pair_matches_the_whole_room(self):
        # 트인 방 쌍으로 나눈 후보(벽 없음)는 묶음 합이 정답 방과 같아 방별 기준을 통과한다.
        rep = self.split_living(open_pair=True)
        pair = next(p for p in rep['rooms']['pairs'] if p['reference'] == 'living')
        self.assertTrue(pair['ok'])
        self.assertLess(abs(pair['walls']['pct']), 0.01)
        self.assertEqual(status(rep)['rooms'], 'pass')
        self.assertIn('3/3 방 맞음', next(c['detail'] for c in rep['criteria'] if c['key'] == 'rooms'))

    def test_reference_is_bellara_with_ground_floor_render_painted(self):
        # 평가용 정답 = Bellara 집 원본에서 1층 외벽만 도장(clad)으로 바꾼 것 (docs/reconciliation.md 7번 결정)
        ref, house = load(ROOT / 'eval' / 'reference' / 'bellara-house.json'), load(BELLARA)
        self.assertEqual((ref['levels'][1]['extFinish'], house['levels'][1]['extFinish']), ('clad', 'render'))
        ref['levels'][1]['extFinish'] = 'render'
        self.assertEqual(ref, house)

    def test_ext_total_ignores_material(self):
        # 외벽 합계는 재료를 합쳐 본다: 렌더 → 클래딩·벽돌로 바꿔도 통과(재료는 정답 파일에 없다).
        for finish in ('clad', 'brick'):
            with self.subTest(finish=finish):
                h = load(BELLARA)
                for lv in h['levels']:
                    lv['extFinish'] = finish
                rep = compare_house.compare(self.write(h), BELLARA)
                self.assertEqual(rep['totals']['ext']['pct'], 0)
                self.assertEqual(status(rep)['ext_total'], 'pass')
        # 렌더 외벽인 시험 집도 외벽 합계를 비교한다.
        self.assertEqual(status(compare_house.compare(SAMPLE, SAMPLE))['ext_total'], 'pass')

    def test_ext_total_skipped_without_painted_wall_reference(self):
        h = load(SAMPLE)
        h['levels'][0]['extFinish'] = 'other'      # 칠하지 않는 마감만 있는 정답
        path = self.write(h)
        code, text = self.cli(path, path)
        self.assertEqual(code, 0, text)
        rep = compare_house.compare(path, path)
        st = status(rep)
        self.assertEqual(st.pop('ext_total'), 'skip')
        self.assertEqual(set(st.values()), {'pass'})
        self.assertTrue(rep['pass'])
        self.assertIn('건너뜀', text)

    def test_level_count_difference_reported_first(self):
        code, text = self.cli(SAMPLE, BELLARA)
        self.assertEqual(code, 2)
        self.assertIn('층 수가 다릅니다', text.splitlines()[2])

    def test_missing_file_is_error(self):
        missing = Path(self.tmp.name) / 'none.json'
        self.assertEqual(self.cli(missing, BELLARA)[0], 1)
        self.assertEqual(self.cli(BELLARA, missing)[0], 1)
        self.assertEqual(self.cli(BELLARA, BELLARA, '--offset', 'abc')[0], 1)


if __name__ == '__main__':
    unittest.main()
