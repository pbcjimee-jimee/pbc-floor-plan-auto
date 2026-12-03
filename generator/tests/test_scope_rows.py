"""도장 범위용 새 분류 줄(현관문·문·창·아키트레이브·걸레받이·외벽 재료·페이샤·거터·다운파이프)."""
import math
import unittest
from collections import defaultdict

from fpgen import generate, walls
from fpgen.core import Builder
from fpgen.source import HouseError, load_house
from tests.compare import LEGACY_CATS, NEW_MATS, baseline, diff_models
from tests.helpers import BELLARA

LENGTH_CATS = {'arch', 'archExt', 'skirt', 'fascia', 'gutter', 'downpipe'}


def rows_of(model, cat):
    return [r for r in model['rows'] if r['c'] == cat]


def total(model, cat):
    return sum(r['n'] for r in rows_of(model, cat))


class BellaraScopeRows(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.house = load_house(BELLARA)
        cls.model = generate(cls.house)

    def test_entry_door_one_face_each_side(self):
        for cat in ('entry', 'entryExt'):
            rows = rows_of(self.model, cat)
            self.assertEqual([r['o'] for r in rows], ['D4'], cat)
            self.assertAlmostEqual(rows[0]['n'], 1.21 * 2.70, delta=1e-4)
            self.assertAlmostEqual(rows[0]['n'], 3.267, delta=1e-4)

    def test_windows(self):
        for cat in ('win', 'winExt'):
            rows = rows_of(self.model, cat)
            self.assertEqual(len(rows), 26, cat)
            self.assertEqual(len({r['o'] for r in rows}), 26, cat)

    def test_no_external_doors(self):
        self.assertEqual(rows_of(self.model, 'doorsExt'), [])

    def test_architraves(self):
        ops = {o['id']: o for o in self.house['openings']}
        arch = rows_of(self.model, 'arch')
        self.assertEqual(len(arch), 37)
        self.assertEqual(len({r['o'] for r in arch}), 37)
        self.assertNotIn('D5', {r['o'] for r in arch})          # 가라지 문은 적지 않는다
        for r in arch:
            o = ops[r['o']]
            if o['kind'] == 'window':
                want = 2 * (o['w'] + o['h'])
            elif o['kind'] == 'door':
                want = (2 * o['h'] + o['w']) * 2                # 실내 문: 양쪽을 합친다
            else:
                want = 2 * o['h'] + o['w']
            self.assertAlmostEqual(r['n'], want, delta=1e-4, msg=r['o'])
        ext = rows_of(self.model, 'archExt')
        self.assertEqual(len(ext), 27)
        self.assertEqual({ops[r['o']]['kind'] for r in ext}, {'window', 'entryDoor'})

    def test_length_rows_have_unit(self):
        rows = self.model['rows']
        for r in rows:
            if r['c'] in LENGTH_CATS:
                self.assertEqual(r.get('u'), 'm', r)
            else:
                self.assertNotIn('u', r, r)

    def test_downpipes(self):
        rows = rows_of(self.model, 'downpipe')
        self.assertEqual(len(rows), 4)
        self.assertTrue(all(r['n'] > 0 and r['o'] == 'drain' for r in rows))

    def test_fascia_and_gutter_per_roof(self):
        for cat in ('fascia', 'gutter'):
            rows = rows_of(self.model, cat)
            self.assertEqual(sorted(r['l'] for r in rows), [1, 2], cat)
            self.assertTrue(all(r['o'] == 'fascia' and r['n'] > 0 for r in rows), cat)
        # 바깥 가장자리만 센다. 1층 지붕(lower)이 위층 방 master·wir·ens 벽에서 끝나는 19.90 m는 빠진다
        # (예전 값: 페이샤 49.33 / 55.33, 거터 13.56 / 13.56).
        got = {(r['c'], r['l']): round(r['n'], 2) for r in self.model['rows'] if r['c'] in ('fascia', 'gutter')}
        self.assertEqual(got, {('fascia', 1): 29.43, ('fascia', 2): 55.33, ('gutter', 1): 13.56, ('gutter', 2): 13.56})

    def test_skirting(self):
        # 계획에 적힌 220.99 m는 기준 모델의 'joint' 선 전부(벽 아래 선 + 계단 디딤판 줄눈, 계단의 대상도
        # 방 ID다)의 3D 길이였다. 걸레받이는 벽 아래 선만이므로 벽만 그린 선의 벽 방향 길이와 비교한다.
        rows = rows_of(self.model, 'skirt')
        self.assertAlmostEqual(sum(r['n'] for r in rows), 174.11, delta=0.01)
        b = Builder(self.house)
        ws = walls.derive(b)
        walls.place_openings(b, ws)
        walls.build(b, ws)
        rooms = {r['id'] for r in self.house['rooms']}
        drawn = 0.0
        for k, pts in b.lines.items():
            _, _, mat, obj = k.split('|')
            if mat == 'joint' and obj in rooms:
                drawn += sum(math.hypot(p[0] - q[0], p[2] - q[2]) for p, q in zip(pts[::2], pts[1::2]))
        self.assertAlmostEqual(sum(r['n'] for r in rows), drawn, delta=0.01)
        self.assertFalse({'bath1', 'bath2', 'ens'} & {r['o'] for r in rows})

    def test_meta_gen(self):
        self.assertEqual(self.model['meta']['gen'], 2)

    def test_skirting_bands(self):
        # 걸레받이 띠 면: 층|body|skirt|방ID, 사각형 높이 0.085 m, 벽 방향 길이 합 = skirt 줄의 합.
        bands = {k: v for k, v in self.model['faces'].items() if k.split('|')[2] == 'skirt'}
        self.assertTrue(bands)
        self.assertTrue(all(k.split('|')[1] == 'body' for k in bands))
        rooms = {r['id'] for r in self.house['rooms']}
        objs = {k.split('|')[3] for k in bands}
        self.assertLessEqual(objs, rooms)
        self.assertFalse({'bath1', 'bath2', 'ens'} & objs)
        self.assertEqual(objs, {r['o'] for r in rows_of(self.model, 'skirt')})
        length = 0.0
        for pts in bands.values():
            self.assertEqual(len(pts) % 4, 0)
            for i in range(0, len(pts), 4):
                a, b, c, d = pts[i:i + 4]          # 아래 시작, 아래 끝, 위 끝, 위 시작
                self.assertAlmostEqual(d[1] - a[1], .085, delta=2e-4)
                self.assertAlmostEqual(c[1] - b[1], .085, delta=2e-4)
                length += math.hypot(b[0] - a[0], b[2] - a[2])
        self.assertAlmostEqual(length, total(self.model, 'skirt'), delta=0.01)
        self.assertAlmostEqual(length, 174.11, delta=0.01)

    def test_matches_baseline_except_new(self):
        ref = baseline()
        self.assertEqual(diff_models(self.model, ref), [])
        mine = [r for r in self.model['rows'] if r['c'] in LEGACY_CATS]
        self.assertEqual(mine, ref['rows'])
        for kind in ('faces', 'lines'):
            extra = set(self.model[kind]) - set(ref[kind])
            self.assertEqual({k.split('|')[2] for k in extra} - set(NEW_MATS), set(), kind)
        self.assertEqual(NEW_MATS, ('skirt',))


def small_house(**level):
    """방 하나(4 × 3 m, 천장 2.4 m), 북쪽(z = 0) 외벽에 여닫이문 0.82 × 2.04."""
    lv = {'name': {'ko': '1층', 'en': 'Ground'}, 'extWall': 0.24, 'intWall': 0.09, 'extFinish': 'clad',
          'extBase': {'drop': 0}, 'extTop': None, 'planCut': 1.2, **level}
    return {
        'format': 1, 'meta': {'id': 'small', 'title': 'Small'},
        'coords': {'unitsPerMetre': 100, 'originX': 0, 'originZ': 0, 'baseRL': 0},
        'levels': [lv],
        'rooms': [{'level': 0, 'id': 'room', 'name': {'ko': '방', 'en': 'Room'}, 'rl': 0,
                   'rects': [[0, 0, 400, 300]], 'ceiling': {'rl': 2.4}}],
        'openings': [{'level': 0, 'id': 'D1', 'axis': 'x', 'p': 0, 'c': 200, 'w': 0.82, 'h': 2.04,
                      'sill': 0, 'panes': 1, 'style': 'door', 'kind': 'door'}],
    }


def stacked_house():
    """아래층 방 4 × 3 m 위에 지붕(-0.5..4.5 × -0.5..3.5 m, 기울기 0.1, +x로 낮아짐),
    그 지붕 한쪽(x 0..2 m, z 0..3 m)에 위층 방이 얹힌 집. 위층 방 둘레(2 + 3 + 2 + 3 = 10 m)는
    지붕이 위층 벽과 맞닿는 곳이라 페이샤·거터가 아니다."""
    h = small_house()
    h['openings'] = []
    # 지붕 칸은 그 층 방의 경계선으로 나뉘므로, 위층 방의 x = 2 m 벽이 칸 경계가 되게 아래층을 둘로 나눈다.
    h['rooms'][0]['rects'] = [[0, 0, 200, 300]]
    h['rooms'].append({'level': 0, 'id': 'room2', 'rl': 0, 'rects': [[200, 0, 400, 300]], 'ceiling': {'rl': 2.4}})
    h['levels'].append({**h['levels'][0], 'name': {'ko': '2층', 'en': 'Upper'}})
    h['rooms'].append({'level': 1, 'id': 'upper', 'rl': 2.7, 'rects': [[0, 0, 200, 300]], 'ceiling': {'rl': 5.4}})
    h['roofs'] = [{'id': 'low', 'level': 0, 'rects': [[-50, -50, 450, 350]], 'rlAt': [0, 2.9], 'slope': 0.1, 'fall': '+x'}]
    return h


class SmallHouse(unittest.TestCase):
    def test_fascia_gutter_skip_upper_walls(self):
        # 지붕 rects가 위층 방 아래까지 덮는 모양과, rects가 위층 벽에서 끝나는 모양(Bellara lower) 둘 다.
        cut = [[-50, -50, 450, 0], [-50, 300, 450, 350], [-50, 0, 0, 300], [200, 0, 450, 300]]
        for rects in (None, cut):
            with self.subTest(rects=rects):
                h = stacked_house()
                if rects:
                    h['roofs'][0]['rects'] = rects
                self.check_stacked(generate(h))

    def check_stacked(self, m):
        # 바깥 가장자리만: x 방향(기우는 방향) 5 m × 2는 경사 길이, z 방향 4 m × 2.
        self.assertAlmostEqual(total(m, 'fascia'), 10 * math.sqrt(1 + 0.1 ** 2) + 8, delta=1e-4)
        # 거터는 낮은 쪽(x = 4.5 m) 가장자리 4 m만. 위층 방의 x = 0 벽은 지붕이 그 벽 쪽으로 낮아지지만 세지 않는다.
        self.assertAlmostEqual(total(m, 'gutter'), 4, delta=1e-4)
        # 면은 그대로: 위층 벽과 맞닿는 곳에도 페이샤 면이 있다(기준 모델과 같은 그림).
        fascia_faces = sum(len(v) // 4 for k, v in m['faces'].items() if k.split('|')[2] == 'fascia')
        self.assertGreater(fascia_faces, 4)

    def test_external_door_split(self):             # Review Focus 4
        m = generate(small_house())
        doors, ext = rows_of(m, 'doors'), rows_of(m, 'doorsExt')
        self.assertEqual(len(doors), 1)
        self.assertAlmostEqual(doors[0]['n'], 1.6728, delta=1e-5)
        self.assertEqual(doors[0]['dim'], '0.82 × 2.04 × 1')
        self.assertEqual(len(ext), 1)
        self.assertAlmostEqual(ext[0]['n'], 1.6728, delta=1e-5)
        self.assertAlmostEqual(total(m, 'arch'), 2 * 2.04 + 0.82, delta=1e-5)
        self.assertAlmostEqual(total(m, 'archExt'), 2 * 2.04 + 0.82, delta=1e-5)

    def test_skirt_skips_door(self):
        m = generate(small_house())
        # 안쪽 둘레 (3.76 + 2.76) × 2 = 13.04에서 문 폭 0.82를 뺀다.
        self.assertAlmostEqual(total(m, 'skirt'), 13.04 - 0.82, delta=1e-4)
        self.assertEqual({r['o'] for r in rows_of(m, 'skirt')}, {'room'})

    def ext_cats(self, m):
        """방위 → 그 방위 외벽 줄의 분류."""
        out = defaultdict(set)
        for r in m['rows']:
            if r['o'].startswith('fac'):
                out[r['a']].add(r['c'])
        return out

    def test_ext_finish_brick(self):
        m = generate(small_house(extFinish='brick'))
        cats = self.ext_cats(m)
        self.assertEqual(set(cats), {'N', 'S', 'E', 'W'})
        self.assertTrue(all(c == {'brick'} for c in cats.values()), cats)
        self.assertTrue([k for k in m['faces'] if k.split('|')[2] == 'brick'])

    def test_ext_finish_by_direction(self):
        m = generate(small_house(extFinish='brick', extFinishBy={'N': 'render'}))
        cats = self.ext_cats(m)
        self.assertEqual(cats['N'], {'render'})
        self.assertEqual(cats['S'] | cats['E'] | cats['W'], {'brick'})

    def test_ext_finish_other(self):
        m = generate(small_house(extFinish='other'))
        self.assertEqual(set().union(*self.ext_cats(m).values()), {'other'})

    def test_unknown_ext_finish(self):
        with self.assertRaisesRegex(HouseError, 'extFinish'):
            generate(small_house(extFinish='stone'))
        with self.assertRaisesRegex(HouseError, 'extFinishBy'):
            generate(small_house(extFinishBy={'N': 'paint'}))
        with self.assertRaisesRegex(HouseError, 'extFinishBy'):
            generate(small_house(extFinishBy={'up': 'clad'}))

    def test_ext_paint_does_not_change_quantities(self):
        # extPaint는 도면의 도장 표기(참고 값)다. 장부 줄과 면은 값이 있든 없든 같다.
        base = generate(small_house())
        for paint in (True, False):
            with self.subTest(extPaint=paint):
                m = generate(small_house(extPaint=paint))
                self.assertEqual(m['rows'], base['rows'])
                self.assertEqual(m['faces'], base['faces'])
                self.assertEqual(m['lines'], base['lines'])

    def test_ext_paint_must_be_boolean(self):
        for bad in ('yes', 1, 0, None):
            with self.subTest(extPaint=bad):
                with self.assertRaisesRegex(HouseError, r'levels\[0\]\.extPaint'):
                    generate(small_house(extPaint=bad))
        with self.assertRaisesRegex(HouseError, "'yes'"):
            generate(small_house(extPaint='yes'))

    def test_interior_window_two_faces(self):
        h = small_house()
        h['rooms'][0]['rects'] = [[0, 0, 200, 300]]
        h['rooms'].append({'level': 0, 'id': 'room2', 'rl': 0, 'rects': [[200, 0, 400, 300]], 'ceiling': {'rl': 2.4}})
        h['openings'] = [{'level': 0, 'id': 'W1', 'axis': 'z', 'p': 200, 'c': 150, 'w': 1, 'h': 1, 'sill': 1,
                          'panes': 1, 'style': 'fixed', 'kind': 'window'}]
        m = generate(h)
        self.assertAlmostEqual(total(m, 'win'), 2, delta=1e-5)
        self.assertEqual(rows_of(m, 'winExt'), [])
        self.assertAlmostEqual(total(m, 'arch'), 2 * 2 * (1 + 1), delta=1e-5)
        self.assertEqual(rows_of(m, 'archExt'), [])


if __name__ == '__main__':
    unittest.main()
