"""생성기 서비스: 집 원본(house.json 내용)을 받아 표시 모델을 돌려준다.

POST /api/generate, 헤더 x-fpa-secret: <GENERATOR_SECRET>, 본문 {"house": <집 원본>} (2 MB 이하)
  200 {"ok":true,"model":...}
  422 {"ok":false,"error":{"type":"house","message":...}}   집 원본이 잘못됐거나 생성기가 거부
  401 비밀값 없음·불일치(서비스에 비밀값이 설정돼 있지 않아도 401), 413 본문 초과,
  400 JSON 아님·house 키 없음, 405 POST가 아님,
  500 {"ok":false,"error":{"type":"internal","message":"생성 중 오류가 났습니다"}}  (자세한 내용은 stderr에만)

Vercel 파이썬 함수(class handler)와 로컬 실행을 한 파일에 둔다.
로컬: GENERATOR_SECRET=... python api/generate.py --port 8787   (127.0.0.1에만 바인딩)
표준 라이브러리와 generator/fpgen만 쓴다. fpgen 위치는 FPGEN_PATH, 없으면 이 파일 기준 ../generator.
"""
import argparse
import hmac
import json
import os
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, os.environ.get('FPGEN_PATH') or str(Path(__file__).resolve().parent.parent / 'generator'))

from fpgen import generate  # noqa: E402
from fpgen.source import HouseError, validate  # noqa: E402

MAX_BODY = 2 * 1024 * 1024
DRAIN_LIMIT = 8 * 1024 * 1024  # 거절한 본문을 이만큼까지는 읽어 버려 연결이 끊기지 않게 한다
INTERNAL_MESSAGE = '생성 중 오류가 났습니다'


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def check_ceilings(house):
    """평천장이 바닥보다 낮거나 같은 방을 막는다(생성기는 통과시킨다). 서비스 쪽 추가 검사는 이것 하나."""
    for r in house['rooms']:
        c = r['ceiling']
        if 'followRoof' not in c and _num(c.get('rl')) and c['rl'] <= r['rl']:
            raise HouseError(f'방 {r["id"]}: 천장 높이(ceiling.rl {c["rl"]})가 바닥(rl {r["rl"]})보다 높아야 합니다')


def build_model(house):
    """집 원본 dict → 표시 모델. 집 원본이 잘못됐으면 HouseError."""
    if not isinstance(house, dict):
        raise HouseError('house는 JSON 객체여야 합니다')
    try:
        validate(house)  # load_house가 파일을 읽은 뒤 하는 검사와 같다
    except HouseError:
        raise
    except (TypeError, KeyError, AttributeError, IndexError) as e:
        # 검사 함수가 예상하지 못한 모양(예: coords가 객체가 아님)에서 넘어지는 경우
        raise HouseError('집 원본의 형식이 잘못됐습니다') from e
    check_ceilings(house)
    return generate(house)


class handler(BaseHTTPRequestHandler):
    """Vercel 파이썬 함수 진입점이자 로컬 서버의 요청 처리기."""

    server_version = 'fpa-generator'
    sys_version = ''

    def _send(self, status, payload, headers=()):
        self._discard_body()
        data = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in headers:
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(data)

    def _fail(self, status, type, message, headers=()):
        self._send(status, {'ok': False, 'error': {'type': type, 'message': message}}, headers)

    def _length(self):
        try:
            return max(int(self.headers.get('Content-Length') or 0), 0)
        except ValueError:
            return None

    def _discard_body(self):
        """아직 읽지 않은 본문을 버린다. 안 읽고 닫으면 클라이언트가 응답 대신 연결 끊김을 받는다."""
        n = getattr(self, '_unread', None)
        if n is None:
            n = self._length() or 0
        self._unread = 0
        if n > DRAIN_LIMIT:
            self.close_connection = True
            return
        while n > 0:
            chunk = self.rfile.read(min(n, 65536))
            if not chunk:
                break
            n -= len(chunk)

    def _not_allowed(self):
        self._fail(405, 'method', 'POST만 받습니다', headers=[('Allow', 'POST')])

    do_GET = do_HEAD = do_PUT = do_PATCH = do_DELETE = do_OPTIONS = _not_allowed

    def do_POST(self):
        secret = os.environ.get('GENERATOR_SECRET') or ''
        given = self.headers.get('x-fpa-secret') or ''
        if not secret or not hmac.compare_digest(given.encode('utf-8'), secret.encode('utf-8')):
            return self._fail(401, 'auth', '비밀값이 없거나 맞지 않습니다')
        length = self._length()
        if length is None:
            return self._fail(400, 'request', 'Content-Length가 잘못됐습니다')
        if length > MAX_BODY:
            return self._fail(413, 'too_large', f'본문은 {MAX_BODY // (1024 * 1024)} MB 이하여야 합니다')
        body = self.rfile.read(length)
        self._unread = 0
        try:
            req = json.loads(body.decode('utf-8'))
        except (UnicodeDecodeError, ValueError):
            return self._fail(400, 'request', '본문이 JSON이 아닙니다')
        if not isinstance(req, dict) or 'house' not in req:
            return self._fail(400, 'request', '본문에 house 키가 없습니다')
        try:
            model = build_model(req['house'])
        except HouseError as e:
            return self._fail(422, 'house', str(e))
        except Exception:
            traceback.print_exc(file=sys.stderr)
            return self._fail(500, 'internal', INTERNAL_MESSAGE)
        self._send(200, {'ok': True, 'model': model})

    def log_message(self, format, *args):
        # 요청 줄(메서드·경로)과 상태만 남는다. 본문과 헤더(비밀값)는 찍지 않는다.
        sys.stderr.write(f'{self.address_string()} - {format % args}\n')


def serve(port):
    """127.0.0.1:port에서 서비스를 띄운 서버를 돌려준다(시작은 serve_forever)."""
    return ThreadingHTTPServer(('127.0.0.1', port), handler)


def main(argv=None):
    ap = argparse.ArgumentParser(description='생성기 서비스를 로컬(127.0.0.1)에서 띄운다.')
    ap.add_argument('--port', type=int, default=8787)
    args = ap.parse_args(argv)
    if not os.environ.get('GENERATOR_SECRET'):
        print('GENERATOR_SECRET이 비어 있어 시작하지 않습니다.', file=sys.stderr)
        return 2
    httpd = serve(args.port)
    print(f'생성기 서비스: http://127.0.0.1:{httpd.server_address[1]}/api/generate', file=sys.stderr, flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
