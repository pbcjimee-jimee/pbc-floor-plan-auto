"""지붕, 이브스, 페이샤·거터, 스카이라이트."""
import unittest

from fpgen import roofs
from fpgen.core import Builder
from fpgen.source import load_house
from tests.compare import baseline, diff_faces
from tests.helpers import BELLARA, minimal_house


class Roofs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.b = Builder(load_house(BELLARA))
        roofs.build(cls.b)
        cls.ref = baseline()

    def test_eaves_rows_match_baseline(self):
        self.assertEqual([r for r in self.b.rows if r['c'] == 'eaves'],
                         [r for r in self.ref['rows'] if r['c'] == 'eaves'])
        self.assertEqual({r['o'] for r in self.b.rows if r['c'] == 'eaves'}, {'eaves', 'balsoff'})
        # 페이샤·거터는 지붕마다 한 줄씩, 대상은 면과 같은 'fascia'.
        self.assertEqual(sorted((r['c'], r['l'], r['o']) for r in self.b.rows if r['c'] != 'eaves'),
                         [('fascia', 1, 'fascia'), ('fascia', 2, 'fascia'), ('gutter', 1, 'fascia'), ('gutter', 2, 'fascia')])

    def test_roof_faces_match_baseline(self):
        # 다운파이프(drain)는 외부 요소라 작업 6에서 만든다.
        ref = {k: {kk: vv for kk, vv in self.ref[k].items() if not kk.endswith('|drain')} for k in ('faces', 'lines')}
        built = {'faces': self.b.faces, 'lines': self.b.lines}
        self.assertEqual(diff_faces(built, ref, groups=('roof',)), [])

    def test_no_roof(self):
        b = Builder(minimal_house())
        roofs.build(b)
        self.assertEqual((b.rows, dict(b.faces)), ([], {}))


if __name__ == '__main__':
    unittest.main()
