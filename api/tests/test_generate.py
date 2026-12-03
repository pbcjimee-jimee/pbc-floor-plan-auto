"""생성기 서비스 시험. 빈 로컬 포트에 실제로 서비스를 띄우고 urllib로 요청한다.

실행: PYTHONIOENCODING=utf-8 python -m unittest discover -s api/tests
"""
import contextlib
import copy
import importlib.util
import io
import json
import os
import socket
import subprocess
import sys
import threading
import unittest
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
SERVICE = ROOT / 'api' / 'generate.py'
BELLARA = ROOT / 'houses' / 'bellara' / 'house.json'
SAMPLE = ROOT / 'houses' / 'sample-plan-only' / 'house.json'
BASELINE = ROOT / 'houses' / 'bellara' / 'baseline-model.json'
SECRET = 'test-secret-0123456789'
CATS = ('walls', 'ceil', 'doors', 'clad', 'eaves')
# 기준 모델에 있는 분류(generator/tests/compare.py의 LEGACY_CATS와 같다). 새 분류 줄은 기준 모델에 없다.
LEGACY_CATS = ('walls', 'tile', 'ceil', 'doors', 'clad', 'render', 'eaves')
# 기준 모델에 없는 새 면 재질(generator/tests/compare.py의 NEW_MATS와 같다). 면·선 비교에서 이 묶음만 뺀다.
NEW_MATS = ('skirt',)

_spec = importlib.util.spec_from_file_location('fpa_generate_service', SERVICE)
svc = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(svc)


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def vertex_diffs(got, want, tol=1e-4):
    """faces·lines 묶음의 차이(NEW_MATS 재질 묶음은 뺀다). 같으면 빈 목록."""
    out = []
    for kind in ('faces', 'lines'):
        a, b = ({k: v for k, v in m[kind].items() if k.split('|')[2] not in NEW_MATS} for m in (got, want))
        out += [f'{kind}: 한쪽에만 있는 묶음 {k}' for k in sorted(set(a) ^ set(b))]
        for k in sorted(set(a) & set(b)):
            if len(a[k]) != len(b[k]) or any(abs(x - y) > tol for p, q in zip(a[k], b[k]) for x, y in zip(p, q)):
                out.append(f'{kind}[{k}]: 다름')
    return out


def totals(model):
    """분류(c)별 순면적 합(generator/tests/compare.py의 totals와 같은 규칙)."""
    t = defaultdict(float)
    for r in model['rows']:
        t[r['c']] += r['n']
    return t


class ServiceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.env = mock.patch.dict(os.environ, {'GENERATOR_SECRET': SECRET})
        cls.env.start()
        cls.quiet = contextlib.redirect_stderr(io.StringIO())  # 접근 로그·500 traceback을 시험 출력에서 숨긴다
        cls.log = cls.quiet.__enter__()
        cls.httpd = svc.serve(0)
        cls.url = f'http://127.0.0.1:{cls.httpd.server_address[1]}/api/generate'
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.quiet.__exit__(None, None, None)
        cls.env.stop()

    def call(self, body=None, secret=SECRET, method='POST', raw=None):
        data = raw if raw is not None else (None if body is None else json.dumps(body).encode('utf-8'))
        headers = {'Content-Type': 'application/json'}
        if secret is not None:
            headers['x-fpa-secret'] = secret
        req = urllib.request.Request(self.url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=60) as res:
                status, text, ctype = res.status, res.read().decode('utf-8'), res.headers['Content-Type']
        except urllib.error.HTTPError as e:
            status, text, ctype = e.code, e.read().decode('utf-8'), e.headers['Content-Type']
        self.assertEqual(ctype, 'application/json; charset=utf-8')
        return status, (json.loads(text) if text else None), text

    def assert_house_error(self, house, room_id):
        status, res, _ = self.call({'house': house})
        self.assertEqual(status, 422, res)
        self.assertEqual(res['ok'], False)
        self.assertEqual(res['error']['type'], 'house')
        self.assertIn(room_id, res['error']['message'])

    def test_bellara_matches_baseline(self):
        status, res, _ = self.call({'house': load(BELLARA)})
        self.assertEqual(status, 200)
        self.assertIs(res['ok'], True)
        got, want = totals(res['model']), totals(load(BASELINE))
        for c in CATS:
            self.assertEqual(round(got[c], 6), round(want[c], 6), c)
        # 기존 분류 줄은 내용도 순서도 기준 모델과 같고, 새 분류 줄은 더해지기만 한다.
        self.assertEqual([r for r in res['model']['rows'] if r['c'] in LEGACY_CATS], load(BASELINE)['rows'])
        self.assertEqual(res['model']['meta']['gen'], 2)
        self.assertEqual(vertex_diffs(res['model'], load(BASELINE)), [])
        self.assertTrue([k for k in res['model']['faces'] if k.split('|')[2] == 'skirt'])
        self.assertTrue([r for r in res['model']['rows'] if r['c'] == 'skirt'])

    def test_sample_house(self):
        status, res, _ = self.call({'house': load(SAMPLE)})
        self.assertEqual(status, 200)
        self.assertTrue(res['model']['rows'])

    def test_secret_missing_or_wrong(self):
        self.assertEqual(self.call({'house': load(SAMPLE)}, secret=None)[0], 401)
        self.assertEqual(self.call({'house': load(SAMPLE)}, secret='wrong')[0], 401)
        self.assertEqual(self.call({'house': load(SAMPLE)}, secret='')[0], 401)

    def test_service_without_secret_rejects_everything(self):
        for value in ('', None):
            env = {k: v for k, v in os.environ.items() if k != 'GENERATOR_SECRET'}
            if value is not None:
                env['GENERATOR_SECRET'] = value
            with mock.patch.dict(os.environ, env, clear=True):
                self.assertEqual(self.call({'house': load(SAMPLE)}, secret='')[0], 401)
                self.assertEqual(self.call({'house': load(SAMPLE)}, secret=SECRET)[0], 401)

    def test_overlapping_rooms(self):
        house = load(SAMPLE)
        house['rooms'][1]['rects'] = copy.deepcopy(house['rooms'][0]['rects'])
        self.assert_house_error(house, house['rooms'][1]['id'])

    def test_flat_ceiling_not_above_floor(self):
        for delta in (-0.1, 0):
            with self.subTest(delta=delta):
                house = load(BELLARA)
                room = next(r for r in house['rooms'] if r['id'] == 'living')
                room['ceiling']['rl'] = room['rl'] + delta
                self.assert_house_error(house, 'living')

    def test_not_a_house_object(self):
        status, res, _ = self.call({'house': [1, 2]})
        self.assertEqual(status, 422)
        house = load(SAMPLE)
        house['coords'] = 'x'
        self.assertEqual(self.call({'house': house})[0], 422)

    def test_body_too_large(self):
        raw = b'{"house":"' + b'a' * svc.MAX_BODY + b'"}'
        status, res, _ = self.call(raw=raw)
        self.assertEqual(status, 413)
        self.assertEqual(res['error']['type'], 'too_large')

    def test_not_json(self):
        self.assertEqual(self.call(raw=b'not json')[0], 400)
        self.assertEqual(self.call(raw=b'\xff\xfe')[0], 400)

    def test_missing_house_key(self):
        self.assertEqual(self.call({'model': {}})[0], 400)
        self.assertEqual(self.call([1])[0], 400)

    def test_get_not_allowed(self):
        status, res, _ = self.call(method='GET')
        self.assertEqual(status, 405)
        self.assertEqual(res['error']['type'], 'method')

    def test_internal_error_hides_details(self):
        boom = RuntimeError('secret-detail-XYZ')
        with mock.patch.object(svc, 'generate', side_effect=boom):
            status, res, text = self.call({'house': load(SAMPLE)})
        self.assertEqual(status, 500)
        self.assertEqual(res, {'ok': False, 'error': {'type': 'internal', 'message': svc.INTERNAL_MESSAGE}})
        for word in ('Traceback', 'RuntimeError', 'XYZ', 'File "'):
            self.assertNotIn(word, text)
        self.assertIn('secret-detail-XYZ', self.log.getvalue())  # 자세한 내용은 서버 로그(stderr)에만

    def test_log_has_no_secret_or_body(self):
        self.call({'house': load(SAMPLE)})
        log = self.log.getvalue()
        self.assertIn('POST /api/generate', log)
        self.assertNotIn(SECRET, log)
        self.assertNotIn('rooms', log)


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class LocalRunTest(unittest.TestCase):
    """python api/generate.py --port N 로 직접 띄우는 경로."""

    def run_env(self, secret):
        env = {k: v for k, v in os.environ.items() if k != 'GENERATOR_SECRET'}
        env['PYTHONIOENCODING'] = 'utf-8'
        if secret is not None:
            env['GENERATOR_SECRET'] = secret
        return env

    def test_refuses_to_start_without_secret(self):
        for secret in (None, ''):
            p = subprocess.run([sys.executable, str(SERVICE), '--port', str(free_port())],
                               env=self.run_env(secret), capture_output=True, timeout=30)
            self.assertNotEqual(p.returncode, 0)
            self.assertIn('GENERATOR_SECRET', p.stderr.decode('utf-8'))

    def test_serves_on_localhost(self):
        port = free_port()
        p = subprocess.Popen([sys.executable, str(SERVICE), '--port', str(port)],
                             env=self.run_env(SECRET), stderr=subprocess.PIPE)
        try:
            self.assertIn(f'127.0.0.1:{port}', p.stderr.readline().decode('utf-8'))
            threading.Thread(target=p.stderr.read, daemon=True).start()  # 접근 로그로 파이프가 막히지 않게
            req = urllib.request.Request(f'http://127.0.0.1:{port}/api/generate', method='POST',
                                         data=json.dumps({'house': load(SAMPLE)}).encode('utf-8'),
                                         headers={'x-fpa-secret': SECRET})
            with urllib.request.urlopen(req, timeout=60) as res:
                self.assertEqual(res.status, 200)
                self.assertIs(json.loads(res.read())['ok'], True)
        finally:
            p.terminate()
            p.wait(timeout=30)
            p.stderr.close()


if __name__ == '__main__':
    unittest.main()
