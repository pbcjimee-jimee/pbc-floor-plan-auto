"""벽 도출, 개구부, 벽면과 장부."""
import unittest

from fpgen import walls
from fpgen.core import Builder
from fpgen.source import HouseError, load_house
from tests.compare import baseline, diff_faces
from tests.helpers import BELLARA, minimal_house, two_level_house

WALL_CATS = {'walls', 'doors', 'clad', 'render', 'tile'}
WALL_MATS = ('render', 'walls', 'cap', 'door', 'reveal', 'metal', 'garageDoor', 'glass', 'frame', 'tile',
             'entryDoor', 'clad', 'ink', 'slat', 'joint', 'cladline', 'grout')


def build_walls(house):
    b = Builder(house)
    w = walls.derive(b)
    walls.place_openings(b, w)
    walls.build(b, w)
    return b


class Walls(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bellara = build_walls(load_house(BELLARA))
        cls.ref = baseline()

    def test_wall_rows_match_baseline(self):
        mine = [r for r in self.bellara.rows if r['c'] in WALL_CATS]
        ref = [r for r in self.ref['rows'] if r['c'] in WALL_CATS]
        self.assertEqual(mine, ref)

    def test_wall_faces_match_baseline(self):
        built = {'faces': self.bellara.faces, 'lines': self.bellara.lines}
        # 난간(frame·metal)은 외부 요소라 작업 6에서 만든다. 계단 줄눈(joint)은 벽 줄눈 묶음 뒤에
        # 붙으므로 여기서는 벽에서 나온 앞부분만 본다.
        outside = {'porch', 'terrace', 'balcony', 'verandah'}
        ref = {k: {kk: vv[:len(built[k].get(kk, []))] if kk.split('|')[2] == 'joint' else vv
                   for kk, vv in self.ref[k].items() if kk.split('|')[3] not in outside}
               for k in ('faces', 'lines')}
        self.assertEqual(diff_faces(built, ref, groups=('body',), mats=WALL_MATS), [])

    def test_two_level_house(self):                 # Review Focus 1
        b = Builder(two_level_house())
        self.assertEqual(len(walls.derive(b)), 2)

    def test_opening_off_wall(self):                # Review Focus 3
        h = minimal_house()
        h['openings'][0]['c'] = 99999
        with self.assertRaisesRegex(HouseError, h['openings'][0]['id']):
            build_walls(h)

    def test_opening_wider_than_wall(self):         # Review Focus 3
        h = minimal_house()
        h['openings'][0]['w'] = 50
        with self.assertRaisesRegex(HouseError, 'span'):
            build_walls(h)


if __name__ == '__main__':
    unittest.main()
