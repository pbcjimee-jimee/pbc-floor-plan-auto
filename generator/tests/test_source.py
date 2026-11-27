"""집 원본 읽기·검사."""
import unittest

from fpgen.source import HouseError, load_house, validate
from tests.helpers import BELLARA, minimal_house, two_level_house


class Source(unittest.TestCase):
    def test_bellara_loads(self):
        h = load_house(BELLARA)
        self.assertEqual(len(h['levels']), 3)
        self.assertEqual(sum(o['kind'] == 'window' for o in h['openings']), 26)
        self.assertEqual(sum(o['id'].startswith(('D1-', 'D2-', 'D3-')) for o in h['openings']), 10)
        self.assertEqual({r['id'] for r in h['rooms'] if r.get('wet')}, {'bath1', 'bath2', 'ens'})

    def test_helpers_are_valid(self):
        validate(minimal_house())
        validate(two_level_house())

    def test_overlapping_rooms_rejected(self):   # Review Focus 4
        h = minimal_house()
        h['rooms'].append({**h['rooms'][0], 'id': 'dup'})
        with self.assertRaisesRegex(HouseError, 'dup'):
            validate(h)

    def test_missing_level_rejected(self):
        h = minimal_house()
        h['rooms'][0]['level'] = 5
        with self.assertRaisesRegex(HouseError, 'level'):
            validate(h)

    def test_bad_opening_rejected(self):
        h = minimal_house()
        h['openings'][0]['axis'] = 'y'
        with self.assertRaisesRegex(HouseError, 'D1'):
            validate(h)


if __name__ == '__main__':
    unittest.main()
