"""기준값 고정과 legacy 재현 확인."""
import unittest

from tests.compare import baseline, diff_models, run_legacy, totals


class Baseline(unittest.TestCase):
    def test_pinned_totals(self):
        t = totals(baseline())
        self.assertAlmostEqual(t['walls'], 541.7, delta=0.05)
        self.assertAlmostEqual(t['ceil'], 225.6, delta=0.05)
        self.assertAlmostEqual(t['doors'], 37.464, delta=0.001)
        self.assertAlmostEqual(t['clad'], 138.6, delta=0.05)
        self.assertAlmostEqual(t['eaves'], 69.9, delta=0.05)

    def test_legacy_reproduces_baseline(self):
        self.assertEqual(diff_models(run_legacy(), baseline()), [])

    def test_diff_detects_change(self):
        m = baseline()
        m['rows'][0]['n'] += 0.01
        self.assertTrue(diff_models(m, baseline()))


if __name__ == '__main__':
    unittest.main()
