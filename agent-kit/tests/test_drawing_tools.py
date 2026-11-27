"""도면 도구 3종(fp_sheets, fp_extract, fp_render) 시험.

실행: python -m unittest discover -s agent-kit/tests -p "test_drawing_tools.py"
시험용 PDF는 PyMuPDF로 임시 폴더에 만든다. 도구는 에이전트가 쓰는 것처럼 명령줄로 부른다.
실제 도면(Bellara)이 있을 때만 도는 시험은 파일이 없으면 건너뛴다.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest

import fitz

TOOLS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools")
REAL_PDF = r"C:\Users\kjm12\Downloads\4 Bellara Ave NN- CC arch set issue 3.pdf"
W, H = 600, 400  # 시험 PDF 쪽 크기(pt)


def run(tool, *args):
    """도구를 실행하고 (표준 출력, 표준 오류)를 돌려준다. 실패하면 시험 실패."""
    env = dict(os.environ, PYTHONIOENCODING="utf-8")
    p = subprocess.run([sys.executable, os.path.join(TOOLS, tool), *map(str, args)],
                       capture_output=True, text=True, encoding="utf-8", env=env)
    if p.returncode != 0:
        raise AssertionError(f"{tool} 실패({p.returncode}):\n{p.stdout}\n{p.stderr}")
    return p.stdout, p.stderr


def make_pdf(path):
    doc = fitz.open()
    # 1쪽: 평면. 굵은 수평선, 두 토막으로 된 긴 가는 수직선, 짧은 굵은 수직선, 사각형, 사선, 검은 네모.
    p = doc.new_page(width=W, height=H)
    p.draw_line((100, 100), (400, 100), width=0.72)
    p.draw_line((150, 20), (150, 200), width=0.12)
    p.draw_line((150, 200), (150, 330), width=0.12)
    p.draw_line((300, 120), (300, 180), width=0.72)
    p.draw_rect(fitz.Rect(200, 200, 260, 240), width=0.36)
    p.draw_line((50, 50), (80, 90), width=0.24)
    p.draw_rect(fitz.Rect(480, 60, 490, 70), color=None, fill=(0, 0, 0))
    p.insert_text((20, 385), "GF PLAN", fontsize=14)
    p.insert_text((420, 385), "SCALE 1:100", fontsize=7)
    p.insert_text((540, 385), "CC-11", fontsize=7)
    # 2쪽: 입면.
    p = doc.new_page(width=W, height=H)
    p.draw_line((50, 300), (550, 300), width=0.36)
    p.insert_text((20, 385), "NORTH ELEVATION", fontsize=14)
    p.insert_text((420, 385), "SCALE 1:100", fontsize=7)
    p.insert_text((540, 385), "CC-21", fontsize=7)
    # 3쪽: 종류 키워드 없음, 짧은 선분 21000개.
    p = doc.new_page(width=W, height=H)
    sh = p.new_shape()
    for i in range(150):
        for j in range(140):
            x, y = 10 + j * 4, 10 + i * 2
            sh.draw_line((x, y), (x + 1, y))
    sh.finish(width=0.1)
    sh.commit()
    p.insert_text((20, 385), "MISC NOTES", fontsize=14)
    doc.save(path)
    doc.close()


def has(rows, row, tol=0.01):
    return any(len(r) == len(row) and all(abs(a - b) <= tol for a, b in zip(r, row)) for r in rows)


def parse_formula(out):
    last = out.strip().splitlines()[-1]
    m = re.search(r"이미지 (\d+)x(\d+)px.*pt_x = ([-\d.]+) \+ px / ([\d.]+) \| "
                  r"pt_y = ([-\d.]+) \+ py / ([\d.]+)", last)
    assert m, last
    w, h, x0, zx, y0, zy = m.groups()
    return int(w), int(h), float(x0), float(zx), float(y0), float(zy), last


class SyntheticTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.pdf = os.path.join(cls.tmp.name, "sample.pdf")
        make_pdf(cls.pdf)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def path(self, name):
        return os.path.join(self.tmp.name, name)

    def extract(self, *args, page=1):
        out = self.path("e.json")
        _, err = run("fp_extract.py", self.pdf, "--page", page, *args, "--out", out)
        with open(out, encoding="utf-8") as f:
            return json.load(f), err

    # fp_sheets
    def test_sheets(self):
        out = self.path("sheets.json")
        stdout, _ = run("fp_sheets.py", self.pdf, "--json", out)
        with open(out, encoding="utf-8") as f:
            rows = json.load(f)
        self.assertEqual(len(rows), 3)
        self.assertEqual(len(stdout.strip().splitlines()), 4)  # 3쪽 + 저장 안내
        self.assertEqual([r["page"] for r in rows], [1, 2, 3])
        self.assertEqual(rows[0]["kind"], "plan")
        self.assertEqual(rows[1]["kind"], "elevation")
        self.assertEqual(rows[2]["kind"], "other")
        self.assertLess(rows[2]["confidence"], 0.5)
        self.assertGreaterEqual(rows[0]["confidence"], 0.8)
        for s in ("GF PLAN", "CC-11", "1:100"):
            self.assertIn(s, rows[0]["title_text"])
        self.assertEqual((rows[0]["width"], rows[0]["height"]), (W, H))
        self.assertEqual(rows[0]["segments"], 9)  # 선 5개 + 사각형 4변

    # fp_extract
    def test_extract_segments(self):
        d, _ = self.extract()
        s = d["segments"]
        self.assertEqual(d["size"], [W, H])
        self.assertTrue(has(s["H"], [100, 100, 400, 0.72]))
        self.assertTrue(has(s["V"], [150, 20, 200, 0.12]))
        self.assertTrue(has(s["V"], [300, 120, 180, 0.72]))
        for row in ([200, 200, 260, 0.36], [240, 200, 260, 0.36]):
            self.assertTrue(has(s["H"], row), row)
        for row in ([200, 200, 240, 0.36], [260, 200, 240, 0.36]):
            self.assertTrue(has(s["V"], row), row)
        self.assertTrue(has(s["other"], [50, 50, 80, 90, 0.24]))
        self.assertEqual(d["lineweights"]["0.72"], 2)
        texts = " ".join(t["text"] for t in d["texts"])
        self.assertIn("GF PLAN", texts)
        self.assertIn("CC-11", texts)

    def test_extract_min_width(self):
        d, _ = self.extract("--min-width", 0.3)
        s = d["segments"]
        self.assertTrue(has(s["H"], [100, 100, 400, 0.72]))
        self.assertFalse(any(abs(r[0] - 150) < 0.01 for r in s["V"]))  # 0.12 선 빠짐
        self.assertEqual(s["other"], [])                                # 0.24 선 빠짐
        self.assertTrue(all(r[-1] >= 0.3 for k in s for r in s[k]))

    def test_extract_clip(self):
        d, _ = self.extract("--clip", "180,180,280,260")
        s = d["segments"]
        self.assertEqual(len(s["H"]) + len(s["V"]), 4)  # 사각형 네 변만
        self.assertEqual(s["other"], [])
        self.assertTrue(all(180 <= r[0] <= 280 for r in s["V"]))
        self.assertTrue(all(180 <= r[0] <= 260 for r in s["H"]))

    def test_extract_clip_trims(self):
        d, _ = self.extract("--clip", "100,50,200,150")
        self.assertTrue(has(d["segments"]["V"], [150, 50, 150, 0.12]))
        self.assertTrue(has(d["segments"]["H"], [100, 100, 200, 0.72]))

    def test_extract_gridlines(self):
        d, _ = self.extract("--gridlines")
        v = d["gridlines"]["V"]
        self.assertAlmostEqual(v[0][0], 150, places=2)
        self.assertAlmostEqual(v[0][1], 310, places=2)  # 두 토막 180 + 130을 합침
        self.assertEqual([round(c) for c, _ in v].index(300), 1)
        self.assertEqual(v, sorted(v, key=lambda t: -t[1]))
        self.assertAlmostEqual(d["gridlines"]["H"][0][0], 100, places=2)

    def test_extract_limit(self):
        d, err = self.extract("--gridlines", page=3)
        self.assertGreater(d["segment_count"], 20000)
        self.assertIsNone(d["segments"])
        self.assertIn("0.10", d["lineweights"])
        self.assertIn("--clip", err)
        self.assertIn("gridlines", d)
        d, _ = self.extract("--clip", "0,0,100,100", page=3)
        self.assertIsNotNone(d["segments"])
        self.assertGreater(len(d["segments"]["H"]), 0)

    # fp_render
    def test_render_fit(self):
        out = self.path("full.png")
        stdout, _ = run("fp_render.py", self.pdf, "--page", 1, "--zoom", 10, "--grid", 50, "--out", out)
        self.assertTrue(os.path.exists(out))
        w, h, *_ = parse_formula(stdout)
        pix = fitz.Pixmap(out)
        self.assertEqual((pix.width, pix.height), (w, h))
        self.assertLessEqual(max(w, h), 1600)
        self.assertIn("줄였다", stdout)

    def test_render_model_and_rl(self):
        out = self.path("m.png")
        stdout, _ = run("fp_render.py", self.pdf, "--page", 1, "--grid", 1,
                        "--origin", "150,100", "--upm", 28.3465, "--out", out)
        last = parse_formula(stdout)[-1]
        a, b = map(float, re.search(r"x\(m\) = ([-\d.]+) \+ ([-\d.]+) \* pt_x", last).groups())
        self.assertAlmostEqual(a + b * 150, 0, places=4)
        self.assertAlmostEqual(a + b * (150 + 28.3465), 1, places=4)
        a, b = map(float, re.search(r"z\(m\) = ([-\d.]+) \+ ([-\d.]+) \* pt_y", last).groups())
        self.assertAlmostEqual(a + b * 100, 0, places=4)

        stdout, _ = run("fp_render.py", self.pdf, "--page", 2, "--grid", 0.5, "--upm", 28.3465,
                        "--rl-ref", "300,7.5", "--out", out)
        last = parse_formula(stdout)[-1]
        a, b = map(float, re.search(r"RL\(m\) = ([-\d.]+) \+ ([-\d.]+) \* pt_y", last).groups())
        self.assertAlmostEqual(a + b * 300, 7.5, places=4)
        self.assertAlmostEqual(a + b * (300 - 28.3465), 8.5, places=4)  # 위로 1m

    def test_render_formula_inverts_known_point(self):
        # 검은 네모(480~490, 60~70pt)의 픽셀 중심을 변환식으로 되돌리면 (485, 65)가 나와야 한다.
        out = self.path("clip.png")
        stdout, _ = run("fp_render.py", self.pdf, "--page", 1, "--clip", "463.3,41.7,507.9,90.2",
                        "--zoom", 7.3, "--out", out)
        _, _, x0, zx, y0, zy, _ = parse_formula(stdout)
        pix = fitz.Pixmap(out)
        n, sx, sy, cnt = pix.n, 0, 0, 0
        data = pix.samples
        for py in range(pix.height):
            for px in range(pix.width):
                if data[(py * pix.width + px) * n] < 128:
                    sx, sy, cnt = sx + px + 0.5, sy + py + 0.5, cnt + 1
        self.assertGreater(cnt, 0)
        self.assertAlmostEqual(x0 + (sx / cnt) / zx, 485, delta=0.3)
        self.assertAlmostEqual(y0 + (sy / cnt) / zy, 65, delta=0.3)

    def test_render_leaves_pdf_unchanged(self):
        with open(self.pdf, "rb") as f:
            before = f.read()
        run("fp_render.py", self.pdf, "--page", 1, "--grid", 20, "--out", self.path("g.png"))
        with open(self.pdf, "rb") as f:
            self.assertEqual(f.read(), before)


@unittest.skipUnless(os.path.exists(REAL_PDF), "실제 도면 PDF가 없다")
class RealDrawingTests(unittest.TestCase):
    GRID_X = (484.52, 586.52, 664.4, 780.08, 895.76, 1001.24)

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_sheets(self):
        out = os.path.join(self.tmp.name, "sheets.json")
        run("fp_sheets.py", REAL_PDF, "--json", out)
        with open(out, encoding="utf-8") as f:
            rows = json.load(f)
        self.assertEqual(len(rows), 15)
        self.assertEqual(rows[3]["kind"], "plan")

    def test_gridlines_pages_4_5(self):
        for page in (4, 5):
            out = os.path.join(self.tmp.name, f"p{page}.json")
            run("fp_extract.py", REAL_PDF, "--page", page, "--gridlines", "--out", out)
            with open(out, encoding="utf-8") as f:
                v = [c for c, _ in json.load(f)["gridlines"]["V"]]
            for x in self.GRID_X:
                with self.subTest(page=page, x=x):
                    self.assertTrue(any(abs(c - x) <= 0.5 for c in v), v)


if __name__ == "__main__":
    unittest.main()
