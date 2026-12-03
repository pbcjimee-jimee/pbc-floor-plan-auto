"""평면만 있는 시험 집(houses/sample-plan-only): 지붕·외부·대지 없이 내부만 만든다 (Review Focus 1·2·5).

집 모양 (1 m = 100 단위, 원점 0/0, 바닥 RL 0, 천장 RL 2.7, 외벽 0.24 m, 내벽 0.09 m):

    z=0   +-----------living-----------+-------bed-------+
          |  0..500 × 0..400 (5 × 4 m) | 500..800 × 0..400 (3 × 4 m)
    z=400 +----------------------------+-----+-----------+
                                             | bath (wet)|  600..800 × 400..600 (2 × 2 m)
    z=600                                    +-----------+

방 직사각형은 벽 중심선이다. 벽은 경계선 가운데에 놓이므로 방 안쪽은 외벽 쪽에서 0.12 m,
내벽 쪽에서 0.045 m 줄어든다. 천장은 벽 띠를 뺀 방 안쪽 넓이다.
"""
import unittest

from fpgen import generate
from fpgen.source import load_house
from tests.compare import totals
from tests.helpers import SAMPLE

# 천장(방 안쪽 넓이, m²)
#   living: x 0.12..4.955 (왼쪽 외벽 0.12, 오른쪽 침실 쪽 내벽 0.045) = 4.835
#           z 0.12..3.88  (위·아래 모두 외벽 0.12)                    = 3.76
#           4.835 × 3.76 = 18.1796
#   bed:    x 5.045..7.88 = 2.835, z 0.12..3.955 = 3.835 → 10.872225
#           아래 경계 z=400은 x 5..6이 외벽(0.12), x 6..8이 욕실과의 내벽(0.045)이라
#           x 5.045..6, z 3.88..3.955 띠를 더 뺀다: 0.955 × 0.075 = 0.071625
#           10.872225 − 0.071625 = 10.8006
#   bath:   x 6.12..7.88 = 1.76 (양쪽 외벽), z 4.045..5.88 = 1.835 (위 내벽, 아래 외벽)
#           1.76 × 1.835 = 3.2296
#   합계 18.1796 + 10.8006 + 3.2296 = 32.2098
EXPECTED_CEIL = {'living': 18.1796, 'bed': 10.8006, 'bath': 3.2296}
EXPECTED_CEIL_TOTAL = 32.2098

# 실내 문짝 양면(m²) = 폭 × 높이 × 2
#   D1 0.82 × 2.04 × 2 = 3.3456, D2 0.72 × 2.04 × 2 = 2.9376, 합계 6.2832
EXPECTED_DOORS = 6.2832

# 거실 벽(도장, m²). 높이는 모두 2.7(천장 RL 2.7 − 바닥 0). 벽면 길이는 양 끝의 직각 벽 두께 절반만큼 줄어든다.
#   위(z=0, 외벽 안쪽):    길이 5 − 0.12 − 0.045 = 4.835 → 13.0545, 창 W1 1.8 × 1.2 = 2.16 공제 → 10.8945
#   왼쪽(x=0, 외벽 안쪽):  길이 4 − 0.12 − 0.12 = 3.76   → 10.152
#   아래(z=400, 외벽 안쪽): 길이 4.835                     → 13.0545
#   오른쪽(x=500, 내벽):   길이 3.76 → 10.152, 문 D1 0.82 × 2.04 = 1.6728 공제 → 8.4792
#   합계 10.8945 + 10.152 + 13.0545 + 8.4792 = 42.5802
EXPECTED_LIVING_WALLS = 42.5802


class SamplePlanOnly(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = generate(load_house(SAMPLE))

    def test_generates_interior_only(self):          # Review Focus 2
        m = self.model
        interior = {'walls', 'ceil', 'doors', 'render', 'tile', 'win', 'winExt', 'arch', 'archExt', 'skirt'}
        self.assertEqual({r['c'] for r in m['rows']} - interior, set())     # 지붕·외부 분류(eaves, fascia 등) 없음
        self.assertEqual(m['meta']['has'], {'exterior': False, 'roof': False, 'site': False})
        self.assertFalse([k for k in m['faces'] if k.split('|')[1] in ('roof', 'site', 'foundation')])

    def test_one_level(self):                         # Review Focus 1
        meta = self.model['meta']
        self.assertEqual(len(self.model['levels']), 1)
        self.assertEqual(len(meta['levels']), 1)
        self.assertEqual(len(meta['levelTags']), 1)
        self.assertEqual({r['l'] for r in self.model['rows']}, {0})

    def test_ceiling_areas(self):
        rows = [r for r in self.model['rows'] if r['c'] == 'ceil']
        self.assertEqual({r['o'] for r in rows}, set(EXPECTED_CEIL))
        for r in rows:
            self.assertAlmostEqual(r['n'], EXPECTED_CEIL[r['o']], delta=0.0005, msg=r['o'])
        self.assertAlmostEqual(totals(self.model)['ceil'], EXPECTED_CEIL_TOTAL, delta=0.05)

    def test_doors(self):
        self.assertAlmostEqual(totals(self.model)['doors'], EXPECTED_DOORS, delta=0.0005)

    def test_living_walls(self):
        rows = [r for r in self.model['rows'] if r['o'] == 'living' and r['c'] == 'walls']
        self.assertEqual(len(rows), 4)
        self.assertAlmostEqual(sum(r['n'] for r in rows), EXPECTED_LIVING_WALLS, delta=0.0005)

    def test_bathroom_walls_not_painted(self):
        rows = self.model['rows']
        self.assertFalse([r for r in rows if r['o'] == 'bath' and r['c'] == 'walls'])
        self.assertTrue([r for r in rows if r['o'] == 'bath' and r['c'] == 'tile'])

    def test_one_sided_names(self):                   # Review Focus 5
        m = self.model
        self.assertEqual(m['names']['bed'], ['침실', '침실'])
        self.assertEqual(m['names']['bath'], ['Bathroom', 'Bathroom'])
        tags = {t['id']: t for t in m['meta']['roomTags']}
        self.assertEqual((tags['bed']['ko'], tags['bed']['en']), ('침실', '침실'))      # tag가 없으면 name
        self.assertEqual((tags['bath']['ko'], tags['bath']['en']), ('Bath', 'Bath'))


if __name__ == '__main__':
    unittest.main()
