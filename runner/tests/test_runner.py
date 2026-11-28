"""세션 실행기 시험. API를 부르지 않는다(가짜 클라이언트). anthropic SDK 없이 돈다.

    PYTHONIOENCODING=utf-8 python -m unittest discover -s runner/tests
"""
import contextlib
import io
import os
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as NS

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE.parent))
import config  # noqa: E402
import run_analysis as ra  # noqa: E402


def make_root(tmp, tools=config.REQUIRED_TOOLS):
    """시험용 프로젝트 폴더: 실제 안내서·루브릭·형식 문서와 가짜 도구·생성기."""
    root = Path(tmp) / 'proj'
    for rel in ('agent-kit/GUIDE.md', 'agent-kit/RUBRIC.md', 'docs/house-format.md'):
        (root / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(ROOT / rel, root / rel)
    (root / 'agent-kit/tools').mkdir(parents=True)
    for name in tools:
        (root / 'agent-kit/tools' / name).write_text('# tool\n', encoding='utf-8')
    (root / 'generator/fpgen').mkdir(parents=True)
    for name in ('__init__.py', 'core.py'):
        (root / 'generator/fpgen' / name).write_text('# fpgen\n', encoding='utf-8')
    pdf = Path(tmp) / 'drawing.pdf'
    pdf.write_bytes(b'%PDF-1.4 fake')
    return root, pdf


def ev(type, **kw):
    return NS(type=type, **kw)


_n = [0]


def evid():
    _n[0] += 1
    return f'sevt_{_n[0]}'


def idle(reason):
    return ev('session.status_idle', id=evid(), stop_reason=NS(type=reason))


def evaluation(i, result):
    return ev('span.outcome_evaluation_end', id=evid(), iteration=i, result=result, explanation=f'반복 {i}: {result}',
              usage={'input_tokens': 1000, 'output_tokens': 100})


def tool(name, permission='allow'):
    return ev('agent.tool_use', id=evid(), name=name, evaluated_permission=permission)


def model_end(i=10000, o=2000):
    return ev('span.model_request_end', id=evid(), model_usage={'input_tokens': i, 'output_tokens': o,
                                                                'cache_read_input_tokens': 50000})


class FakeStream:
    def __init__(self, events):
        self.events = events

    def __enter__(self):
        return iter(self.events)

    def __exit__(self, *a):
        return False


class FakeDownload:
    def __init__(self, data):
        self.data = data

    def write_to_file(self, path):
        Path(path).write_bytes(self.data)


class FakeClient:
    """client.beta.{files,agents,environments,sessions} 중 실행기가 쓰는 부분만 흉내 낸다."""

    def __init__(self, events, outputs=None, list_cost='1234'):
        self.calls = {'upload': [], 'agents': [], 'environments': [], 'sessions': [], 'send': [], 'list': []}
        self.past = []       # events.list가 돌려줄 지난 이벤트
        self.inputs = []     # 세션 범위 목록에 섞여 나오는 입력 사본(내려받을 수 없음)
        self.outputs = outputs or {'house.json': b'{"format": 1}', 'review.json': b'{"items": []}',
                                   'log.md': '# 기록'.encode('utf-8'), 'sheets/page-01.png': b'png'}
        c = self.calls
        files = NS(
            upload=lambda file: c['upload'].append(file) or NS(id=f'file_{len(c["upload"])}'),
            list=lambda **kw: c['list'].append(kw) or NS(data=[
                NS(id=f'in_{k}', filename=k, size_bytes=1, downloadable=False) for k in self.inputs] + [
                NS(id=f'out_{k}', filename=k, size_bytes=len(v), downloadable=True)
                for k, v in self.outputs.items()]),
            download=lambda fid: FakeDownload(self.outputs[fid[4:]]),
        )
        sessions = NS(
            create=lambda **kw: c['sessions'].append(kw) or NS(id='sesn_test1'),
            retrieve=lambda session_id: NS(id=session_id, usage={
                'input_tokens': 11000, 'output_tokens': 2100, 'list_cost': {'amount': list_cost, 'currency': 'USD'},
                'active_seconds': 600}),
            events=NS(
                stream=lambda session_id: FakeStream(events),
                send=lambda session_id, events: c['send'].append(events),
                list=lambda session_id, **kw: NS(data=self.past),
            ),
        )
        self.beta = NS(
            files=files,
            agents=NS(create=lambda **kw: c['agents'].append(kw) or NS(id='agent_1', version=1)),
            environments=NS(create=lambda **kw: c['environments'].append(kw) or NS(id='env_1')),
            sessions=sessions,
        )

    def sent_types(self):
        return [e['type'] for batch in self.calls['send'] for e in batch]


def run_main(argv, **kw):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        code = ra.main(argv, **kw)
    return code, buf.getvalue()


class DryRunTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.root, self.pdf = make_root(self.tmp)

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_dry_run_prints_plan_without_sdk(self):
        had = 'anthropic' in sys.modules
        code, out = run_main(['--pdf', str(self.pdf), '--out', str(Path(self.tmp) / 'o'), '--dry-run',
                              '--budget-usd', '12.5'], root=self.root)
        self.assertEqual(code, 0, out)
        for s in ('/drawings/plans.pdf', '/GUIDE.md', '/house-format.md', '/tools/fp_validate.py',
                  '/generator/fpgen/core.py', config.MODEL, '$12.50', '"1250"', 'user.define_outcome'):
            self.assertIn(s, out)
        first = next(l for l in (ROOT / 'agent-kit/RUBRIC.md').read_text(encoding='utf-8').splitlines()
                     if l.startswith('1.'))
        self.assertIn(first, out)
        self.assertIn('정답 집 예시', out)  # house-format.md의 예시를 지웠다는 표시
        if not had:
            self.assertNotIn('anthropic', sys.modules)
        self.assertFalse((Path(self.tmp) / 'o').exists())

    def test_dry_run_reports_missing_tool(self):
        root, pdf = make_root(Path(self.tmp) / 'b', tools=['fp_sheets.py'])
        code, out = run_main(['--pdf', str(pdf), '--out', 'x', '--dry-run'], root=root)
        self.assertEqual(code, 2)
        self.assertIn('없음: agent-kit', out)
        self.assertIn('fp_validate.py', out)

    def test_missing_pdf(self):
        for extra in (['--dry-run'], []):
            code, out = run_main(['--pdf', str(Path(self.tmp) / 'nope.pdf'), '--out', 'x'] + extra, root=self.root)
            self.assertNotEqual(code, 0)
            self.assertIn('PDF 파일을 찾을 수 없습니다', out)

    def test_cli_dry_run_on_project(self):
        """실제 프로젝트에서 명령으로 돌린다. 다른 작업의 도구가 아직 없으면 2와 빠진 목록."""
        r = subprocess.run([sys.executable, str(ROOT / 'runner/run_analysis.py'), '--pdf', str(self.pdf),
                            '--out', str(Path(self.tmp) / 'o'), '--dry-run'],
                           capture_output=True, text=True, encoding='utf-8', env={'PYTHONIOENCODING': 'utf-8',
                                                                                 'SYSTEMROOT': 'C:\\Windows'})
        self.assertIn(r.returncode, (0, 2), r.stdout + r.stderr)
        self.assertIn(config.MODEL, r.stdout)
        if r.returncode == 2:
            self.assertIn('빠진 파일', r.stdout)


class FlowTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.root, self.pdf = make_root(self.tmp)
        self.out = Path(self.tmp) / 'out'
        self.state = Path(self.tmp) / 'state.json'

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def go(self, events, extra=(), **kw):
        client = FakeClient(events, **kw)
        code, out = run_main(['--pdf', str(self.pdf), '--out', str(self.out), '--budget-usd', '20',
                              '--max-iterations', '4', *extra],
                             root=self.root, client=client, state_file=self.state, sleep=lambda s: None)
        usage = json.loads((self.out / 'usage.json').read_text(encoding='utf-8'))
        return code, out, client, usage

    def test_full_flow_satisfied(self):
        events = [ev('session.status_running', id=evid()), tool('bash'), model_end(), tool('read'),
                  tool('bash', permission='ask'), model_end(),
                  ev('span.outcome_evaluation_start', id=evid(), iteration=0), evaluation(0, 'satisfied'),
                  idle('end_turn')]
        code, out, client, usage = self.go(events)
        self.assertEqual(code, 0, out)
        items, _ = ra.collect_uploads(self.root, self.pdf)
        self.assertEqual(len(client.calls['upload']), len(items))
        self.assertEqual(len(items), 1 + 2 + 4 + 2)  # PDF, 안내서·형식, 도구 4, 생성기 2
        name, data, mime = client.calls['upload'][0]
        self.assertEqual((name, mime), ('plans.pdf', 'application/pdf'))
        fmt = next(f for f in client.calls['upload'] if f[0] == 'house-format.md')
        self.assertNotIn(b'Bellara', fmt[1])
        # 세션 생성 인자: 마운트, 예산
        s = client.calls['sessions'][0]
        mounts = {r['mount_path'] for r in s['resources']}
        self.assertIn('/drawings/plans.pdf', mounts)
        self.assertIn('/tools/fp_validate.py', mounts)
        self.assertIn('/generator/fpgen/core.py', mounts)
        self.assertTrue(all(r['type'] == 'file' and r['file_id'] for r in s['resources']))
        self.assertEqual(s['budget'], {'type': 'limit', 'max_list_cost': {'amount': '2000', 'currency': 'USD'}})
        self.assertEqual(s['agent'], {'type': 'agent', 'id': 'agent_1', 'version': 1})
        self.assertEqual(s['environment_id'], 'env_1')
        # 에이전트·환경
        a = client.calls['agents'][0]
        self.assertEqual(a['model']['id'], 'claude-opus-5-5')
        self.assertIn('GUIDE.md', a['system'])
        self.assertIn('pymupdf', client.calls['environments'][0]['config']['packages']['pip'])
        # outcome으로 시작, 확인 요청은 거부
        outcome = client.calls['send'][0][0]
        self.assertEqual(outcome['type'], 'user.define_outcome')
        self.assertEqual(outcome['max_iterations'], 4)
        self.assertEqual(outcome['rubric']['content'], (self.root / 'agent-kit/RUBRIC.md').read_text(encoding='utf-8'))
        self.assertNotIn('user.message', client.sent_types())
        self.assertIn('user.tool_confirmation', client.sent_types())
        conf = next(e for b in client.calls['send'] for e in b if e['type'] == 'user.tool_confirmation')
        self.assertEqual(conf['result'], 'deny')
        # 산출물과 usage.json
        self.assertEqual(client.calls['list'][0], {'scope_id': 'sesn_test1', 'betas': ['managed-agents-2026-04-01']})
        for f in ('house.json', 'review.json', 'log.md', 'sheets/page-01.png'):
            self.assertTrue((self.out / f).is_file(), f)
        self.assertEqual(usage['status'], 'satisfied')
        self.assertEqual(usage['session_id'], 'sesn_test1')
        self.assertEqual(usage['tool_calls'], 3)
        self.assertEqual(usage['tokens']['agent']['input_tokens'], 20000)
        self.assertEqual(usage['tokens']['grader']['output_tokens'], 100)
        self.assertAlmostEqual(usage['list_cost_usd'], 12.34)
        self.assertGreater(usage['estimated_cost_usd'], 0)
        self.assertIn('elapsed_seconds', usage)
        self.assertEqual(usage['outcome']['final_result'], 'satisfied')
        self.assertIn('sesn_test1', out)
        self.assertIn('platform.claude.com', out)
        # 에이전트·환경 ID를 상태 파일에 남기고 다음 실행에서 다시 쓴다
        self.assertEqual(json.loads(self.state.read_text())['agent']['id'], 'agent_1')
        _, _, client2, _ = self.go([evaluation(0, 'satisfied'), idle('end_turn')])
        self.assertEqual(client2.calls['agents'], [])
        self.assertEqual(client2.calls['environments'], [])

    def test_budget_reached(self):
        events = [tool('bash'), model_end(), evaluation(0, 'needs_revision'), tool('bash'),
                  ev('session.thread_status_idle', id=evid(), stop_reason=NS(type='budget_reached')),
                  ev('session.usage', id=evid()), idle('budget_reached')]
        code, out, client, usage = self.go(events)
        self.assertEqual(code, 3)
        self.assertEqual(usage['status'], 'budget_reached')
        self.assertIn('금액 상한', out)
        self.assertTrue((self.out / 'house.json').is_file())  # 멈춰도 그때까지의 산출물을 받는다

    def test_never_satisfied(self):
        events = [tool('bash'), evaluation(0, 'needs_revision'), tool('bash'), evaluation(1, 'needs_revision'),
                  tool('bash'), evaluation(2, 'max_iterations_reached'), tool('write'), idle('end_turn')]
        code, out, client, usage = self.go(events)
        self.assertEqual(code, 4)
        self.assertEqual(usage['status'], 'not_satisfied')
        self.assertEqual(usage['outcome']['final_result'], 'max_iterations_reached')
        self.assertEqual(len(usage['outcome']['evaluations']), 3)
        self.assertIn('통과하지 못했습니다', out)

    def test_timeout_interrupts(self):
        code, out, client, usage = self.go([tool('bash')], extra=['--max-minutes', '0'])
        self.assertEqual(code, 5)
        self.assertEqual(usage['status'], 'timeout')
        self.assertIn('user.interrupt', client.sent_types())

    def test_requires_action_idle_keeps_waiting(self):
        events = [tool('bash', permission='ask'), idle('requires_action'), evaluation(0, 'satisfied'), idle('end_turn')]
        code, out, client, usage = self.go(events)
        self.assertEqual(code, 0, out)

    def test_bad_output_name_is_skipped(self):
        outputs = {'house.json': b'{}', '../evil.txt': b'x'}
        code, out, client, usage = self.go([evaluation(0, 'satisfied'), idle('end_turn')], outputs=outputs)
        self.assertFalse((Path(self.tmp) / 'evil.txt').exists())
        self.assertEqual([f['name'] for f in usage['files']], ['house.json'])

    def test_no_sdk_or_key_stops_clearly(self):
        """클라이언트를 주지 않으면 SDK·키를 확인하고, 없으면 알기 쉬운 말로 멈춘다(API를 부르지 않음)."""
        try:
            import anthropic  # noqa: F401
            self.skipTest('anthropic SDK가 설치돼 있다')
        except ImportError:
            pass
        code, out = run_main(['--pdf', str(self.pdf), '--out', str(self.out)], root=self.root)
        self.assertEqual(code, 2)
        self.assertIn('anthropic SDK가 설치돼 있지 않습니다', out)


class KitTest(unittest.TestCase):
    FORBIDDEN = ['Bellara', 'Narrabeen', 'WIR', '13.35', '12.30', '46.77', 'hall2', '799.8']

    def test_guide_and_rubric_have_no_reference_house_values(self):
        for rel in ('agent-kit/GUIDE.md', 'agent-kit/RUBRIC.md'):
            text = (ROOT / rel).read_text(encoding='utf-8')
            for word in self.FORBIDDEN:
                self.assertNotIn(word, text, f'{rel}에 {word}')

    def test_rubric_has_6_to_10_criteria(self):
        text = (ROOT / 'agent-kit/RUBRIC.md').read_text(encoding='utf-8')
        n = len(re.findall(r'^\d+\. ', text, re.M))
        self.assertTrue(6 <= n <= 10, n)

    def test_redact_house_format(self):
        text = (ROOT / 'docs/house-format.md').read_text(encoding='utf-8')
        out, n = ra.redact(text, ['Bellara'])
        self.assertGreater(n, 0)
        for word in ('ellara', '46.77165', '13.35', 'hall2', '799.8'):
            self.assertNotIn(word, out)
        for keep in ('unitsPerMetre', '## openings', '`extBase`', '| `rules` |'):
            self.assertIn(keep, out)

    def test_redact_rules(self):
        src = ('# T\n예시는 X(4 Foo Ave)이다.\n| a | b | Foo |\n|---|---|---|\n| k | v | 1.2 |\n\n'
               '- 기본 1. Foo 는 2.\nFoo 예: 3\n## Foo 절\n지움\n## 다음\n남김\n')
        out, n = ra.redact(src, ['Foo'])
        self.assertEqual(out, '# T\n예시는 X이다.\n| a | b |\n|---|---|\n| k | v |\n\n- 기본 1.\n## 다음\n남김\n')


class RecoverTest(unittest.TestCase):
    """--session-id: 이미 돈 세션을 다시 돌리지 않고 기록과 산출물만 받는다."""

    def test_session_id_downloads_outputs_without_starting_anything(self):
        tmp = tempfile.mkdtemp()
        try:
            client = FakeClient([])
            client.inputs = ['plans.pdf', 'GUIDE.md']
            client.past = [
                tool('bash'), tool('bash', 'ask'), model_end(),
                ev('span.outcome_evaluation_end', id=evid(), iteration=0, result='satisfied', explanation='ok',
                   usage={'input_tokens': 100, 'output_tokens': 10}),
                ev('session.status_idle', id=evid(), stop_reason=NS(type='end_turn')),
            ]
            out_dir = Path(tmp) / 'o'
            code, out = run_main(['--session-id', 'sesn_old', '--out', str(out_dir)], client=client,
                                 root=ROOT, state_file=Path(tmp) / 'state.json', sleep=lambda s: None)
            self.assertEqual(code, 0, out)
            c = client.calls
            self.assertEqual((c['upload'], c['agents'], c['environments'], c['sessions'], c['send']), ([], [], [], [], []))
            self.assertTrue((out_dir / 'house.json').is_file())
            self.assertFalse((out_dir / 'plans.pdf').exists())
            report = json.loads((out_dir / 'usage.json').read_text(encoding='utf-8'))
            self.assertTrue(report['recovered_from_session'])
            self.assertEqual((report['session_id'], report['status'], report['tool_calls'], report['denied_tool_calls']),
                             ('sesn_old', 'satisfied', 2, 1))
            self.assertEqual(report['list_cost_usd'], 12.34)
            self.assertNotIn('plans.pdf', [f['name'] for f in report['files']])
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class EnvFileTest(unittest.TestCase):
    def test_env_file_sets_variables_without_printing_values(self):
        tmp = tempfile.mkdtemp()
        try:
            f = Path(tmp) / '.env'
            f.write_text('# 주석\nFPA_TEST_A = abc123\nexport FPA_TEST_B="q r"\n', encoding='utf-8')
            buf = io.StringIO()
            with contextlib.redirect_stdout(buf):
                names = ra.load_env_file(f)
            self.assertEqual(names, ['FPA_TEST_A', 'FPA_TEST_B'])
            self.assertEqual((os.environ.pop('FPA_TEST_A'), os.environ.pop('FPA_TEST_B')), ('abc123', 'q r'))
            self.assertEqual(buf.getvalue(), '')
            with self.assertRaises(ra.RunError):
                ra.load_env_file(Path(tmp) / 'none.env')
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
