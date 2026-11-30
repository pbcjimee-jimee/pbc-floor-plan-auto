"""runner/config.py가 agent-kit/agent.json(앱 lib/analysis/config.ts와 같은 파일)에서 값을 읽는지 본다.

    PYTHONIOENCODING=utf-8 python -m unittest discover -s runner/tests

앱 쪽 대조는 tests/analysis-config.test.ts가 이 실행기를 불러 한다.
"""
import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import config  # noqa: E402
import run_analysis as ra  # noqa: E402

KIT = json.loads((config.ROOT / 'agent-kit' / 'agent.json').read_text(encoding='utf-8'))


class ConfigFromAgentJson(unittest.TestCase):
    def test_agent_and_environment(self):
        self.assertEqual(ra.agent_params(), {
            'name': KIT['agent']['name'],
            'model': {'id': KIT['agent']['model'], 'effort': KIT['agent']['effort']},
            'system': KIT['agent']['system'],
            'tools': KIT['agent']['tools'],
        })
        self.assertEqual(ra.environment_params(), {'name': KIT['environment']['name'], 'config': KIT['environment']['config']})

    def test_values_unchanged_from_stage2(self):
        # 2단계 실행기에 있던 값 그대로다(옮기면서 바뀌지 않았다)
        self.assertEqual(config.MODEL, 'claude-opus-5-5')
        self.assertEqual(config.EFFORT, 'high')
        self.assertEqual(config.DEFAULT_BUDGET_USD, 20.0)
        self.assertEqual(config.DEFAULT_MAX_ITERATIONS, 3)
        self.assertEqual(config.DEFAULT_MAX_MINUTES, 120)
        self.assertEqual(config.PDF_MOUNT, '/drawings/plans.pdf')
        self.assertEqual(config.KIT_FILES, [('agent-kit/GUIDE.md', '/GUIDE.md'), ('docs/house-format.md', '/house-format.md')])
        self.assertEqual(config.REQUIRED_TOOLS, ['fp_sheets.py', 'fp_extract.py', 'fp_render.py', 'fp_validate.py'])
        self.assertEqual(config.RUBRIC_FILE, 'agent-kit/RUBRIC.md')
        self.assertEqual(config.REDACT_WORDS, ['Bellara'])
        self.assertEqual(config.TOOLS[0]['type'], 'agent_toolset_20260401')
        self.assertEqual(config.ENVIRONMENT_CONFIG['packages'], {'pip': ['pymupdf']})


if __name__ == '__main__':
    unittest.main()
