"""도면 분석 세션 실행기: 파일 올리기 → Managed Agents 세션 → 산출물 내려받기.

    python runner/run_analysis.py --pdf <pdf> --out <dir> [--budget-usd N] [--max-iterations N]
                                  [--max-minutes N] [--env-file FILE] [--dry-run]

--dry-run은 API를 부르지 않고 올릴 파일, 에이전트·환경·세션 설정, 루브릭, 예산을 출력한다.
실제 실행은 유료다. anthropic SDK와 API 키(SDK 기본 방식: ANTHROPIC_API_KEY 등)가 필요하다.
세션과 올린 파일은 지우지 않는다(Console에서 확인·삭제는 사용자가 정한다).

호출 형태의 근거는 config.py 머리말에 적었다.

종료 코드: 0 채점 통과, 2 입력·설정 문제, 3 예산 상한에 걸려 멈춤, 4 채점 미통과,
          5 시간 상한 초과, 6 세션 오류.
"""
import argparse
import hashlib
import json
import os
import queue
import re
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import config  # noqa: E402

EXIT = {'satisfied': 0, 'input': 2, 'budget_reached': 3, 'not_satisfied': 4, 'timeout': 5, 'error': 6}
MA_BETA = 'managed-agents-2026-04-01'


class RunError(Exception):
    """실행 전에 멈춰야 하는 문제(입력 없음, SDK·키 없음). 메시지는 사용자에게 그대로 보여 준다."""


def g(obj, name, default=None):
    """SDK 객체(속성)와 dict(키)를 같은 방식으로 읽는다."""
    if obj is None:
        return default
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def as_dict(obj):
    if obj is None or isinstance(obj, (dict, list, str, int, float, bool)):
        return obj
    if hasattr(obj, 'model_dump'):
        return obj.model_dump()
    return {k: as_dict(v) for k, v in vars(obj).items()}


def items_of(page):
    """목록 응답의 항목 전체. SDK 페이지 객체는 반복하면 다음 쪽까지 읽는다."""
    return list(page) if hasattr(page, '__iter__') else list(g(page, 'data', []))


def load_env_file(path):
    """KEY=VALUE 파일을 읽어 환경변수로 넣는다. 값은 출력하지 않는다. 돌려주는 값: 넣은 변수 이름 목록."""
    path = Path(path)
    if not path.is_file():
        raise RunError(f'환경변수 파일을 찾을 수 없습니다: {path}')
    names = []
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        m = re.match(r'\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*?)\s*$', line)
        if not m or line.lstrip().startswith('#'):
            continue
        value = m.group(2)
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        os.environ[m.group(1)] = value
        names.append(m.group(1))
    return names


# ── 올릴 파일 ────────────────────────────────────────────────

def redact(text, words):
    """정답 집의 실제 값이 든 예시를 지운다: 괄호, 표의 예시 열, 그 낱말이 제목인 절, 그 낱말이 든 문장.

    돌려주는 값: (지운 글, 지운 곳 수)."""
    pat = re.compile('|'.join(re.escape(w) for w in words), re.I)
    out, n, skip_level, drop_col, in_table = [], 0, None, None, False
    for line in text.splitlines():
        head = re.match(r'(#+)\s', line)
        if head:
            level = len(head.group(1))
            if skip_level is not None and level <= skip_level:
                skip_level = None
            if skip_level is None and pat.search(line):
                skip_level, n = level, n + 1
                continue
        if skip_level is not None:
            continue
        if line.startswith('|'):
            cells = line.strip().strip('|').split('|')
            if not in_table and pat.search(cells[-1]):  # 표 머리줄의 마지막 열이 예시 열
                drop_col, n = len(cells) - 1, n + 1
            in_table = True
            if drop_col is not None and len(cells) > drop_col:
                line = '|' + '|'.join(cells[:drop_col]) + '|'
        else:
            drop_col, in_table = None, False
        line, k = re.subn(r'\s*\([^()]*(?:%s)[^()]*\)' % pat.pattern, '', line, flags=re.I)
        n += k
        m = pat.search(line)
        if m:
            n += 1
            before = line[:m.start()]
            cut = max(before.rfind('. '), before.rfind('다. '))
            if cut < 0:
                continue  # 문장 전체가 예시다
            line = before[:cut + 1].rstrip()
        out.append(line)
    return '\n'.join(out) + '\n', n


def collect_uploads(root, pdf):
    """올릴 파일 목록과 빠진 파일 목록. 항목: {name, mount, size, src, data}. data가 있으면 그 내용을 올린다."""
    root = Path(root)
    items, missing = [], []

    def add(src, mount, data=None, note=''):
        size = len(data) if data is not None else src.stat().st_size
        items.append(dict(name=Path(mount).name, mount=mount, size=size, src=src, data=data, note=note))

    pdf = Path(pdf)
    if pdf.is_file():
        add(pdf, config.PDF_MOUNT)
    else:
        missing.append(f'PDF {pdf}')
    for rel, mount in config.KIT_FILES:
        src = root / rel
        if not src.is_file():
            missing.append(rel)
        elif rel.endswith('house-format.md') and config.REDACT_WORDS:
            text, n = redact(src.read_text(encoding='utf-8'), config.REDACT_WORDS)
            add(src, mount, text.encode('utf-8'), f'정답 집 예시 {n}곳 지움')
        else:
            add(src, mount)
    tools = sorted(root.glob(config.TOOLS_GLOB))
    for name in config.REQUIRED_TOOLS:
        if not (root / Path(config.TOOLS_GLOB).parent / name).is_file():
            missing.append(str(Path(config.TOOLS_GLOB).parent / name))
    for src in tools:
        add(src, f'{config.TOOLS_MOUNT_DIR}/{src.name}')
    gen = sorted(root.glob(config.GENERATOR_GLOB))
    if not gen:
        missing.append(config.GENERATOR_GLOB)
    for src in gen:
        add(src, f'{config.GENERATOR_MOUNT_DIR}/{src.name}')
    if not (root / config.RUBRIC_FILE).is_file():
        missing.append(config.RUBRIC_FILE)
    return items, missing


# ── API에 보낼 설정 ─────────────────────────────────────────────

def agent_params():
    return dict(name=config.AGENT_NAME, model={'id': config.MODEL, 'effort': config.EFFORT},
                system=config.SYSTEM_PROMPT, tools=config.TOOLS)


def environment_params():
    return dict(name=config.ENVIRONMENT_NAME, config=config.ENVIRONMENT_CONFIG)


def budget_param(usd):
    # 최소 단위(센트)의 정수 문자열. "2000" = $20.00
    return {'type': 'limit', 'max_list_cost': {'amount': str(int(round(usd * 100))), 'currency': 'USD'}}


def session_params(agent_ref, env_id, resources, budget_usd):
    return dict(agent=agent_ref, environment_id=env_id, title=config.SESSION_TITLE,
                resources=resources, budget=budget_param(budget_usd))


def outcome_event(rubric, max_iterations):
    return {'type': 'user.define_outcome', 'description': config.OUTCOME_DESCRIPTION,
            'rubric': {'type': 'text', 'content': rubric}, 'max_iterations': max_iterations}


def console_url(session_id):
    ws = os.environ.get('FPA_WORKSPACE') or config.DEFAULT_WORKSPACE
    return config.CONSOLE_URL.format(workspace=ws, session_id=session_id)


def _hash(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


# ── dry-run ────────────────────────────────────────────────

def dry_run(args, root, out=print):
    items, missing = collect_uploads(root, args.pdf)
    out('== 올릴 파일 (작업공간 /mnt/session/uploads 아래) ==')
    for it in items:
        note = f'  ({it["note"]})' if it['note'] else ''
        out(f'  {it["mount"]:<34} {it["size"]:>10,} B  <- {it["src"]}{note}')
    out(f'  합계 {len(items)}개, {sum(i["size"] for i in items):,} B')
    out('\n== 에이전트 (agents.create) ==')
    out(json.dumps(agent_params(), ensure_ascii=False, indent=2))
    out('\n== 환경 (environments.create) ==')
    out(json.dumps(environment_params(), ensure_ascii=False, indent=2))
    resources = [{'type': 'file', 'file_id': '<file_id>', 'mount_path': it['mount']} for it in items]
    sp = session_params({'type': 'agent', 'id': '<agent_id>', 'version': '<version>'}, '<environment_id>',
                        resources[:2] + ([{'...': f'외 {len(resources) - 2}개'}] if len(resources) > 2 else []),
                        args.budget_usd)
    out('\n== 세션 (sessions.create) ==')
    out(json.dumps(sp, ensure_ascii=False, indent=2))
    out(f'\n== 예산과 상한 ==\n  세션 금액 상한 ${args.budget_usd:.2f} (budget.max_list_cost {sp["budget"]["max_list_cost"]["amount"]} 센트)'
        f'\n  채점 반복 상한 {args.max_iterations}회\n  벽시계 시간 상한 {args.max_minutes}분')
    rubric_path = Path(root) / config.RUBRIC_FILE
    rubric = rubric_path.read_text(encoding='utf-8') if rubric_path.is_file() else ''
    ev = outcome_event('<아래 루브릭>', args.max_iterations)
    out('\n== 시작 이벤트 (events.send) ==')
    out(json.dumps(ev, ensure_ascii=False, indent=2))
    out(f'\n== 루브릭 ({config.RUBRIC_FILE}) ==\n{rubric}')
    if missing:
        out('== 빠진 파일 ==')
        for m in missing:
            out(f'  없음: {m}')
        return EXIT['input']
    out('API는 부르지 않았습니다(--dry-run).')
    return 0


# ── 실제 실행 ──────────────────────────────────────────────────

def has_credentials():
    """SDK가 찾는 자격 증명(환경변수 또는 `ant auth login` 프로필)이 있어 보이는지."""
    env = ('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE', 'ANTHROPIC_FEDERATION_RULE_ID')
    if any(os.environ.get(k) for k in env):
        return True
    cfg = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config') / 'anthropic'
    return cfg.is_dir() and any(cfg.iterdir())


def make_client():
    try:
        import anthropic  # 실제 실행에서만 필요하다
    except ImportError:
        raise RunError('anthropic SDK가 설치돼 있지 않습니다. 유료 실행을 승인한 뒤 `pip install anthropic`으로 설치하세요.')
    if not has_credentials():
        raise RunError('API 키가 없습니다. ANTHROPIC_API_KEY 환경변수를 설정하거나 `ant auth login`으로 로그인한 뒤 다시 실행하세요.')
    return anthropic.Anthropic()


def upload_all(client, items, out=print):
    resources = []
    for it in items:
        data = it['data'] if it['data'] is not None else it['src'].read_bytes()
        mime = 'application/pdf' if it['name'].lower().endswith('.pdf') else 'text/plain'
        f = client.beta.files.upload(file=(it['name'], data, mime))
        resources.append({'type': 'file', 'file_id': g(f, 'id'), 'mount_path': it['mount']})
        out(f'  올림 {it["mount"]} -> {g(f, "id")}')
    return resources


def ensure_agent_env(client, state_file, out=print):
    """에이전트·환경은 한 번 만들어 다시 쓴다. 설정이 바뀌면 새로 만들고 상태 파일을 고친다."""
    state_file = Path(state_file)
    state = json.loads(state_file.read_text(encoding='utf-8')) if state_file.is_file() else {}
    ap, ep = agent_params(), environment_params()
    a = state.get('agent') or {}
    if a.get('hash') != _hash(ap):
        agent = client.beta.agents.create(**ap)
        a = {'id': g(agent, 'id'), 'version': g(agent, 'version'), 'hash': _hash(ap)}
        out(f'  에이전트를 만들었습니다: {a["id"]} (version {a["version"]})')
    e = state.get('environment') or {}
    if e.get('hash') != _hash(ep):
        env = client.beta.environments.create(**ep)
        e = {'id': g(env, 'id'), 'hash': _hash(ep)}
        out(f'  환경을 만들었습니다: {e["id"]}')
    state.update(agent=a, environment=e)
    state_file.parent.mkdir(parents=True, exist_ok=True)
    state_file.write_text(json.dumps(state, indent=2), encoding='utf-8')
    return {'type': 'agent', 'id': a['id'], 'version': a['version']}, e['id']


class _ReaderFailed:
    def __init__(self, error):
        self.error = error


def _reader(client, sid, q, opened, stop, retries=5):
    """이벤트 스트림을 읽어 큐에 넣는다. 끊기면 다시 연결하고 지난 이벤트 목록으로 빈 곳을 메운다(ID로 중복 제거)."""
    seen, first, failures = set(), True, 0

    def put(ev):
        eid = g(ev, 'id')
        if eid and eid in seen:
            return
        if eid:
            seen.add(eid)
        q.put(ev)

    while not stop.is_set():
        try:
            with client.beta.sessions.events.stream(session_id=sid) as stream:
                opened.set()
                if not first:
                    for ev in items_of(client.beta.sessions.events.list(session_id=sid)):
                        put(ev)
                first = False
                for ev in stream:
                    if stop.is_set():
                        return
                    failures = 0  # 연결이 살아 있다. 몇 시간짜리 실행에서 끊김 횟수가 쌓여 포기하지 않게 한다
                    put(ev)
        except Exception as e:  # 연결 문제는 다시 시도하고, 계속 실패하면 주 루프에 알린다
            failures += 1
            if failures > retries:
                q.put(_ReaderFailed(e))
                return
        stop.wait(min(30, 2 ** failures))


def open_stream(client, sid):
    """이벤트 스트림을 연다. 스트림을 먼저 연 뒤에 시작 이벤트를 보내야 앞쪽 이벤트를 놓치지 않는다."""
    q, opened, stop = queue.Queue(), threading.Event(), threading.Event()
    threading.Thread(target=_reader, args=(client, sid, q, opened, stop), daemon=True).start()
    opened.wait(30)
    return q, stop


def watch(client, sid, q, stop, deadline, now=time.monotonic, out=print, live=True):
    """세션이 끝날 때까지 이벤트를 보며 한 줄씩 출력한다. 결과 dict를 돌려준다.

    live=False는 지난 이벤트를 다시 읽는 경우다: 세션에 아무것도 보내지 않는다."""
    start = now()
    res = dict(status=None, stop_reason=None, tool_calls=0, evaluations=[], errors=[], denied=0,
               tokens={'agent': {}, 'grader': {}})

    def stamp():
        s = int(now() - start)
        return f'[{s // 60:02d}:{s % 60:02d}]'

    def add_tokens(kind, usage):
        for k, v in (as_dict(usage) or {}).items():
            if isinstance(v, (int, float)):
                res['tokens'][kind][k] = res['tokens'][kind].get(k, 0) + v

    try:
        while True:
            left = deadline - now()
            if left <= 0:
                if live:
                    out(f'{stamp()} 시간 상한을 넘었습니다. 에이전트를 멈춥니다(user.interrupt).')
                    client.beta.sessions.events.send(session_id=sid, events=[{'type': 'user.interrupt'}])
                res['status'] = 'timeout'
                break
            try:
                ev = q.get(timeout=min(left, 5) if live else 0.01)
            except queue.Empty:
                if live:
                    continue
                res['status'] = 'timeout'  # 지난 이벤트에 끝이 없다: 세션이 아직 돌고 있다
                break
            if isinstance(ev, _ReaderFailed):
                res['errors'].append(f'이벤트 스트림 연결 실패: {ev.error}')
                res['status'] = 'error'
                break
            t = g(ev, 'type')
            if t in ('agent.tool_use', 'agent.mcp_tool_use', 'agent.custom_tool_use'):
                res['tool_calls'] += 1
                out(f'{stamp()} 도구 #{res["tool_calls"]} {g(ev, "name", "")}')
                if g(ev, 'evaluated_permission') == 'ask':
                    res['denied'] += 1
                    if not live:
                        continue
                    # 무인 실행: 판단이 필요한 호출은 거부한다(문서 권고)
                    client.beta.sessions.events.send(session_id=sid, events=[{
                        'type': 'user.tool_confirmation', 'tool_use_id': g(ev, 'id'), 'result': 'deny',
                        'deny_message': 'Unattended run: calls that need approval are denied. Use another way.'}])
                    out(f'{stamp()}   확인이 필요한 호출이라 거부했습니다')
            elif t == 'span.model_request_end':
                add_tokens('agent', g(ev, 'model_usage'))
            elif t == 'span.outcome_evaluation_start':
                out(f'{stamp()} 채점 시작 (반복 {g(ev, "iteration", 0) + 1})')
            elif t == 'span.outcome_evaluation_end':
                add_tokens('grader', g(ev, 'usage'))
                e = {'iteration': g(ev, 'iteration'), 'result': g(ev, 'result'), 'explanation': g(ev, 'explanation')}
                res['evaluations'].append(e)
                out(f'{stamp()} 채점 결과 (반복 {(e["iteration"] or 0) + 1}): {e["result"]} - {(e["explanation"] or "")[:200]}')
            elif t == 'session.error':
                msg = str(as_dict(g(ev, 'error')) or ev)
                res['errors'].append(msg)
                out(f'{stamp()} 세션 오류: {msg[:300]}')
            elif t == 'session.status_terminated':
                res['status'] = 'terminated'
                out(f'{stamp()} 세션이 종료됐습니다(terminated)')
                break
            elif t == 'session.status_idle':
                reason = g(g(ev, 'stop_reason'), 'type')
                if reason == 'requires_action':
                    continue  # 확인 요청은 위에서 답했다
                res['stop_reason'] = reason
                out(f'{stamp()} 세션 대기(idle): {reason}')
                res['status'] = 'idle'
                break
    finally:
        stop.set()
    res['elapsed_seconds'] = round(now() - start, 1)
    return res


def classify(res):
    """세션 결과 → 'satisfied' | 'not_satisfied' | 'budget_reached' | 'timeout' | 'error'."""
    last = res['evaluations'][-1]['result'] if res['evaluations'] else None
    if res['status'] == 'timeout':
        return 'timeout'
    if res['stop_reason'] == 'budget_reached':
        return 'budget_reached'
    if last == 'satisfied':
        return 'satisfied'
    if res['status'] == 'idle' and res['stop_reason'] == 'end_turn':
        return 'not_satisfied'
    return 'error'


def download_outputs(client, sid, out_dir, sleep=time.sleep, out=print):
    """/mnt/session/outputs/ 의 파일을 out_dir로 내려받는다. 목록 반영이 1~3초 늦을 수 있어 몇 번 다시 본다."""
    out_dir = Path(out_dir).resolve()
    files = []
    for _ in range(4):
        sleep(2)
        page = client.beta.files.list(scope_id=sid, betas=[MA_BETA])
        files = items_of(page)
        if files:
            break
    saved = []
    # 세션 범위 목록에는 올린 입력의 사본도 들어 있다(downloadable=False). 에이전트가 쓴 파일만 받는다.
    # 파일 이름은 폴더 없이 온다(sheets/page-01.png → page-01.png).
    outputs = [f for f in files if g(f, 'downloadable') is not False]
    for f in outputs:
        name = str(g(f, 'filename', '')).replace('\\', '/').lstrip('/')
        name = re.sub(r'^mnt/session/outputs/', '', name)
        dest = (out_dir / name).resolve()
        if not name or out_dir not in dest.parents:
            out(f'  건너뜀(이상한 파일 이름): {name!r}')
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        try:
            client.beta.files.download(g(f, 'id')).write_to_file(str(dest))
        except Exception as e:  # 파일 하나가 안 받아져도 나머지와 usage.json은 남긴다
            out(f'  못 받음 {name}: {type(e).__name__} {str(e)[:200]}')
            continue
        saved.append({'name': name, 'file_id': g(f, 'id'), 'size': g(f, 'size_bytes')})
        out(f'  받음 {name}')
    out(f'  받은 파일 {len(saved)}개 (입력 사본 {len(files) - len(outputs)}개는 건너뜀)')
    return saved


def estimate_cost(tokens, seconds):
    usd = 0.0
    for kind in ('agent', 'grader'):
        for k, price in config.PRICE_PER_MTOK.items():
            usd += tokens[kind].get(k, 0) / 1e6 * price
    return round(usd + seconds / 3600 * config.RUNTIME_USD_PER_HOUR, 4)


def run(client, args, root, state_file, now=time.monotonic, sleep=time.sleep, out=print):
    t0 = now()
    if args.session_id:
        # 이미 돈 세션: 다시 돌리지 않는다(과금 없음). 지난 이벤트로 기록을 다시 만들고 산출물만 받는다.
        sid, agent_ref, env_id, resources, started = args.session_id, None, None, [], None
        out(f'== 세션 {sid} (이미 돈 세션의 기록과 산출물만 받습니다) ==\n  Console: {console_url(sid)}')
        q, stop = queue.Queue(), threading.Event()
        for ev in items_of(client.beta.sessions.events.list(session_id=sid, order='asc')):
            q.put(ev)
        res = watch(client, sid, q, stop, now() + 3600, now, out=lambda *_: None, live=False)
    else:
        items, missing = collect_uploads(root, args.pdf)
        if missing:
            raise RunError('필요한 파일이 없습니다: ' + ', '.join(missing))
        rubric = (Path(root) / config.RUBRIC_FILE).read_text(encoding='utf-8')
        started = datetime.now(timezone.utc).isoformat(timespec='seconds')
        out('== 에이전트·환경 ==')
        agent_ref, env_id = ensure_agent_env(client, state_file, out)
        out(f'== 파일 올리기 ({len(items)}개) ==')
        resources = upload_all(client, items, out)
        session = client.beta.sessions.create(**session_params(agent_ref, env_id, resources, args.budget_usd))
        sid = g(session, 'id')
        out(f'== 세션 {sid} ==\n  Console: {console_url(sid)}\n  (세션과 올린 파일은 지우지 않습니다)')
        q, stop = open_stream(client, sid)
        client.beta.sessions.events.send(session_id=sid, events=[outcome_event(rubric, args.max_iterations)])
        out(f'  시작: user.define_outcome (반복 상한 {args.max_iterations}, 예산 ${args.budget_usd:.2f})')
        res = watch(client, sid, q, stop, now() + args.max_minutes * 60, now, out)
    status = classify(res)
    final = client.beta.sessions.retrieve(session_id=sid)
    usage = as_dict(g(final, 'usage')) or {}
    stats = as_dict(g(final, 'stats')) or {}
    cost = g(usage, 'list_cost') or {}
    list_cost = int(cost['amount']) / 100 if g(cost, 'amount') not in (None, '') else None
    out('== 산출물 내려받기 ==')
    Path(args.out).mkdir(parents=True, exist_ok=True)
    saved = download_outputs(client, sid, args.out, sleep, out)
    # 이어 받기에서는 실행기가 잰 시간이 없으므로 세션이 알려 주는 시간을 쓴다
    elapsed = round(g(stats, 'duration_seconds') or 0, 1) if args.session_id else round(now() - t0, 1)
    report = dict(
        recovered_from_session=bool(args.session_id), session_stats=stats,
        session_id=sid, console_url=console_url(sid), agent=agent_ref, environment_id=env_id, model=config.MODEL,
        status=status, stop_reason=res['stop_reason'], session_status=res['status'],
        outcome={'final_result': res['evaluations'][-1]['result'] if res['evaluations'] else None,
                 'evaluations': res['evaluations']},
        tool_calls=res['tool_calls'], denied_tool_calls=res['denied'], errors=res['errors'],
        elapsed_seconds=elapsed, started_at=started,
        tokens=res['tokens'], session_usage=usage,
        list_cost_usd=list_cost,
        estimated_cost_usd=estimate_cost(res['tokens'], g(usage, 'active_seconds') or elapsed),
        budget_usd=args.budget_usd, max_iterations=args.max_iterations, max_minutes=args.max_minutes,
        uploaded=[{'mount': r['mount_path'], 'file_id': r['file_id']} for r in resources],
        files=saved)
    Path(args.out, 'usage.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    msg = {
        'satisfied': '채점을 통과했습니다.',
        'not_satisfied': '채점을 끝내 통과하지 못했습니다(반복 상한 도달 또는 실패). 채점 설명을 usage.json에서 보세요.',
        'budget_reached': '세션 금액 상한에 걸려 멈췄습니다. 세션은 지우지 않았고, Console에서 예산을 올리면 이어서 할 수 있습니다.',
        'timeout': '시간 상한을 넘어 멈췄습니다. 그때까지의 산출물을 받았습니다.',
        'error': '세션이 오류로 끝났습니다. Console 기록을 보세요.',
    }[status]
    cost_txt = f'${list_cost:.2f}' if list_cost is not None else '알 수 없음'
    out(f'== 끝: {status} ==\n  {msg}\n  걸린 시간 {elapsed / 60:.1f}분, 도구 호출 {res["tool_calls"]}회, '
        f'비용(list_cost) {cost_txt}, 토큰 추정 ${report["estimated_cost_usd"]:.2f}\n  기록: {Path(args.out, "usage.json")}')
    return EXIT[status]


def parse_args(argv):
    ap = argparse.ArgumentParser(description='도면 PDF를 Managed Agents 세션에서 분석해 house.json 등을 받는다.')
    ap.add_argument('--pdf', help='도면 PDF 경로 (--session-id를 주면 필요 없다)')
    ap.add_argument('--session-id', help='이미 돈 세션 ID. 다시 돌리지 않고 기록(usage.json)과 산출물만 받는다')
    ap.add_argument('--out', required=True, help='산출물을 받을 폴더')
    ap.add_argument('--budget-usd', type=float, default=config.DEFAULT_BUDGET_USD, help='세션 금액 상한(USD)')
    ap.add_argument('--max-iterations', type=int, default=config.DEFAULT_MAX_ITERATIONS, help='채점 반복 상한(1~20)')
    ap.add_argument('--max-minutes', type=float, default=config.DEFAULT_MAX_MINUTES, help='벽시계 시간 상한(분)')
    ap.add_argument('--env-file', help='API 키가 든 KEY=VALUE 파일(.env). 값은 출력하지 않는다')
    ap.add_argument('--dry-run', action='store_true', help='API를 부르지 않고 설정만 출력')
    args = ap.parse_args(argv)
    if not args.pdf and not args.session_id:
        ap.error('--pdf 또는 --session-id가 필요합니다')
    if args.budget_usd <= 0:
        ap.error('--budget-usd는 0보다 커야 합니다')
    if not 1 <= args.max_iterations <= 20:
        ap.error('--max-iterations는 1~20이어야 합니다')
    return args


def main(argv=None, root=None, client=None, state_file=None, now=time.monotonic, sleep=time.sleep):
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(errors='replace')
    args = parse_args(argv)
    root = Path(root or config.ROOT)
    if not args.session_id and not Path(args.pdf).is_file():
        print(f'PDF 파일을 찾을 수 없습니다: {args.pdf}')
        return EXIT['input']
    if args.dry_run:
        return dry_run(args, root)
    try:
        if args.env_file:
            print('환경변수를 읽었습니다: ' + ', '.join(load_env_file(args.env_file)))
        if client is None:
            client = make_client()
        return run(client, args, root, state_file or config.STATE_FILE, now, sleep)
    except RunError as e:
        print(f'멈춤: {e}')
        return EXIT['input']
    except Exception as e:
        if type(e).__name__ == 'AuthenticationError':
            print('멈춤: API 키가 거부됐습니다. 키가 맞는지, Console에서 사용할 수 있는지 확인하세요.')
            return EXIT['input']
        raise


if __name__ == '__main__':
    sys.exit(main())
