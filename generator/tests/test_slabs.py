"""바닥·천장 셀 분할."""
import unittest

from fpgen import slabs, walls
from fpgen.core import Builder
from fpgen.source import load_house
from tests.compare import baseline, diff_faces
from tests.helpers import BELLARA, minimal_house


def build_slabs(house):
    b = Builder(house)
    w = walls.derive(b)
    slabs.build(b, w)
    return b


class Slabs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b = build_slabs(load_house(BELLARA))
        cls.ref = baseline()

    def test_ceiling_rows_match_baseline(self):
        self.assertEqual([r for r in self.b.rows if r['c'] == 'ceil'],
                         [r for r in self.ref['rows'] if r['c'] == 'ceil'])

    def test_ceiling_and_slab_faces_match_baseline(self):
        built = {'faces': self.b.faces, 'lines': self.b.lines}
        self.assertEqual(diff_faces(built, self.ref, groups=('ceil', 'slab')), [])

    def test_minimal_ceiling_is_clear_room(self):
        # 4 m × 3 m 방, 외벽 0.24 m → 안쪽 (4 - 0.24) × (3 - 0.24)
        rows = build_slabs(minimal_house()).rows
        self.assertAlmostEqual(sum(r['n'] for r in rows if r['c'] == 'ceil'), 3.76 * 2.76, places=4)


if __name__ == '__main__':
    unittest.main()
