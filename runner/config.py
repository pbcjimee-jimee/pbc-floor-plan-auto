"""도면 분석 세션 실행기의 기본값.

호출 형태는 claude-api 스킬의 Managed Agents 문서(python/managed-agents/README.md,
shared/managed-agents-core.md·environments.md·events.md·outcomes.md)와
공식 문서 https://platform.claude.com/docs/en/managed-agents/environments 를 따른다.
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # 프로젝트 폴더

# 에이전트·환경·세션 기본값과 올릴 파일 목록은 agent-kit/agent.json 한 곳에 둔다(앱 lib/analysis/config.ts도 읽는다).
AGENT_JSON = ROOT / 'agent-kit' / 'agent.json'
_KIT = json.loads(AGENT_JSON.read_text(encoding='utf-8'))

# ── 에이전트 ──────────────────────────────────────────────
MODEL = _KIT['agent']['model']
# Opus 5.5의 기본 effort는 medium이다. 여러 시간짜리 도면 판독이라 high로 둔다.
EFFORT = _KIT['agent']['effort']
AGENT_NAME = _KIT['agent']['name']
SYSTEM_PROMPT = _KIT['agent']['system']
# 기본 제공 도구(bash, 파일 읽기·쓰기 등)만 쓴다. 웹은 필요 없으므로 끈다.
# 권한 정책 auto: 서버가 위험하다고 본 호출은 거부하고, 판단이 안 서는 호출은 멈춰 묻는다.
# 무인 실행이므로 실행기는 묻는 호출을 거부(deny)로 답한다(문서 권고).
TOOLS = _KIT['agent']['tools']

# ── 환경(작업공간 컨테이너) ─────────────────────────────────
ENVIRONMENT_NAME = _KIT['environment']['name']
# PyMuPDF를 미리 설치한다. packages를 쓰려면 limited 네트워크에서 allow_package_managers가 true여야 한다.
# 그 밖의 외부 호스트는 열지 않는다(allowed_hosts 비움).
ENVIRONMENT_CONFIG = _KIT['environment']['config']

# ── 세션 ─────────────────────────────────────────────────
DEFAULT_BUDGET_USD = float(_KIT['session']['budgetUsd'])        # 스펙 7절의 1회 상한 제안값(실측 전)
DEFAULT_MAX_ITERATIONS = int(_KIT['session']['maxIterations'])  # 채점 반복 상한(API 기본 3, 최대 20)
DEFAULT_MAX_MINUTES = float(_KIT['session']['maxMinutes'])      # 벽시계 시간 상한. 넘으면 user.interrupt를 보낸다
SESSION_TITLE = _KIT['session']['title']
OUTCOME_DESCRIPTION = _KIT['session']['outcomeDescription']
# Console 세션 화면 주소. API 키가 기본(Default) 작업공간이 아니면 FPA_WORKSPACE 환경변수로 바꾼다.
CONSOLE_URL = 'https://platform.claude.com/workspaces/{workspace}/sessions/{session_id}'
DEFAULT_WORKSPACE = 'default'

# ── 올릴 파일: (프로젝트 기준 경로 또는 glob, 작업공간 mount_path) ──────────
# mount_path는 /mnt/session/uploads/ 아래로 붙는다. 올린 파일은 읽기 전용이다.
_UP = _KIT['uploads']
PDF_MOUNT = _UP['pdfMount']
KIT_FILES = [(f['src'], f['mount']) for f in _UP['kitFiles']]
TOOLS_GLOB = _UP['toolsGlob']
TOOLS_MOUNT_DIR = _UP['toolsMountDir']
REQUIRED_TOOLS = list(_UP['requiredTools'])
# 작업공간에서 FPGEN_PATH=/mnt/session/uploads/generator 로 두면 fp_validate.py가 fpgen을 찾는다.
GENERATOR_GLOB = _UP['generatorGlob']
GENERATOR_MOUNT_DIR = _UP['generatorMountDir']
RUBRIC_FILE = _UP['rubricFile']

# house-format.md에는 정답 집(시험 대상)의 실제 값이 예시로 들어 있다.
# 올리기 전에 이 낱말이 든 예시 열·괄호·문장·절을 지운다(원본 파일은 고치지 않는다).
REDACT_WORDS = list(_KIT['redactWords'])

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
