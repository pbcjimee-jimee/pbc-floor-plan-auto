"""도면 분석 세션 실행기의 기본값.

호출 형태는 claude-api 스킬의 Managed Agents 문서(python/managed-agents/README.md,
shared/managed-agents-core.md·environments.md·events.md·outcomes.md)와
공식 문서 https://platform.claude.com/docs/en/managed-agents/environments 를 따른다.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # 프로젝트 폴더

# ── 에이전트 ──────────────────────────────────────────────
MODEL = 'claude-opus-5-5'
# Opus 5.5의 기본 effort는 medium이다. 여러 시간짜리 도면 판독이라 high로 둔다.
EFFORT = 'high'
AGENT_NAME = 'Floor plan analyst'
SYSTEM_PROMPT = (
    'You turn architectural drawing PDFs into a house source file (house.json) for a paint-quantity generator. '
    'Before doing anything else, read /mnt/session/uploads/GUIDE.md and follow it; it lists the inputs, tools, '
    'steps, checks and the files to write to /mnt/session/outputs/. '
    'Never invent a value you could not read from the drawings: use a sensible default and record it in review.json.'
)
# 기본 제공 도구(bash, 파일 읽기·쓰기 등)만 쓴다. 웹은 필요 없으므로 끈다.
# 권한 정책 auto: 서버가 위험하다고 본 호출은 거부하고, 판단이 안 서는 호출은 멈춰 묻는다.
# 무인 실행이므로 실행기는 묻는 호출을 거부(deny)로 답한다(문서 권고).
TOOLS = [
    {
        'type': 'agent_toolset_20260401',
        'default_config': {'enabled': True, 'permission_policy': {'type': 'auto'}},
        'configs': [
            {'name': 'web_fetch', 'enabled': False},
            {'name': 'web_search', 'enabled': False},
        ],
    },
]

# ── 환경(작업공간 컨테이너) ─────────────────────────────────
ENVIRONMENT_NAME = 'floor-plan-analysis'
# PyMuPDF를 미리 설치한다. packages를 쓰려면 limited 네트워크에서 allow_package_managers가 true여야 한다.
# 그 밖의 외부 호스트는 열지 않는다(allowed_hosts 비움).
ENVIRONMENT_CONFIG = {
    'type': 'cloud',
    'packages': {'pip': ['pymupdf']},
    'networking': {'type': 'limited', 'allow_package_managers': True},
}

# ── 세션 ─────────────────────────────────────────────────
DEFAULT_BUDGET_USD = 20.0        # 스펙 7절의 1회 상한 제안값(실측 전)
DEFAULT_MAX_ITERATIONS = 3       # 채점 반복 상한(API 기본 3, 최대 20)
DEFAULT_MAX_MINUTES = 120        # 벽시계 시간 상한. 넘으면 user.interrupt를 보낸다
SESSION_TITLE = 'Floor plan analysis'
OUTCOME_DESCRIPTION = (
    'Read the drawing set at /mnt/session/uploads/drawings/plans.pdf and produce house.json, review.json, '
    'sheets/ and log.md in /mnt/session/outputs/, following /mnt/session/uploads/GUIDE.md.'
)
# Console 세션 화면 주소. API 키가 기본(Default) 작업공간이 아니면 FPA_WORKSPACE 환경변수로 바꾼다.
CONSOLE_URL = 'https://platform.claude.com/workspaces/{workspace}/sessions/{session_id}'
DEFAULT_WORKSPACE = 'default'

# ── 올릴 파일: (프로젝트 기준 경로 또는 glob, 작업공간 mount_path) ──────────
# mount_path는 /mnt/session/uploads/ 아래로 붙는다. 올린 파일은 읽기 전용이다.
PDF_MOUNT = '/drawings/plans.pdf'
KIT_FILES = [
    ('agent-kit/GUIDE.md', '/GUIDE.md'),
    ('docs/house-format.md', '/house-format.md'),
]
TOOLS_GLOB = 'agent-kit/tools/*.py'
TOOLS_MOUNT_DIR = '/tools'
REQUIRED_TOOLS = ['fp_sheets.py', 'fp_extract.py', 'fp_render.py', 'fp_validate.py']
# 작업공간에서 FPGEN_PATH=/mnt/session/uploads/generator 로 두면 fp_validate.py가 fpgen을 찾는다.
GENERATOR_GLOB = 'generator/fpgen/*.py'
GENERATOR_MOUNT_DIR = '/generator/fpgen'
RUBRIC_FILE = 'agent-kit/RUBRIC.md'

# house-format.md에는 정답 집(시험 대상)의 실제 값이 예시로 들어 있다.
# 올리기 전에 이 낱말이 든 예시 열·괄호·문장·절을 지운다(원본 파일은 고치지 않는다).
REDACT_WORDS = ['Bellara']

# ── 실행 상태 ─────────────────────────────────────────────
# 에이전트·환경은 한 번 만들고 다시 쓴다. 실제 실행 때만 이 파일에 ID를 적는다.
STATE_FILE = ROOT / 'runner' / 'state.json'

# ── 비용 추정(Opus 5.5 공개 단가, $/백만 토큰) ─────────────────
# 세션이 알려 주는 list_cost가 있으면 그것을 쓰고, 이 값은 토큰으로 다시 계산한 대조값이다.
PRICE_PER_MTOK = {
    'input_tokens': 4.00,
    'output_tokens': 20.00,
    'cache_read_input_tokens': 0.20,
    'cache_creation_input_tokens': 5.00,  # 추정: 5분 캐시 쓰기 = 입력 단가의 1.25배
}
RUNTIME_USD_PER_HOUR = 0.08
