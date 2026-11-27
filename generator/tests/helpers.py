"""여러 시험이 함께 쓰는 경로와 작은 시험 집."""
import copy
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BELLARA = ROOT / 'houses' / 'bellara' / 'house.json'
SAMPLE = ROOT / 'houses' / 'sample-plan-only' / 'house.json'


def _level(en, ko):
    return {'name': {'ko': ko, 'en': en}, 'extWall': 0.24, 'intWall': 0.09, 'extFinish': 'render',
            'extBase': {'drop': 0}, 'extTop': None, 'planCut': 1.2}


_MINIMAL = {
    'format': 1,
    'meta': {'id': 'minimal', 'title': 'Minimal'},
    'coords': {'unitsPerMetre': 100, 'originX': 0, 'originZ': 0, 'baseRL': 0},
    'levels': [_level('Ground', '1층')],
    'rooms': [{'level': 0, 'id': 'room', 'name': {'ko': '방', 'en': 'Room'}, 'rl': 0,
               'rects': [[0, 0, 400, 300]], 'ceiling': {'rl': 2.7}}],
    'openings': [{'level': 0, 'id': 'D1', 'axis': 'x', 'p': 300, 'c': 200, 'w': 0.9, 'h': 2.1,
                  'sill': 0, 'panes': 1, 'style': 'door', 'kind': 'door'}],
}


def minimal_house():
    """1층, 방 하나(4 m × 3 m), 문 하나."""
    return copy.deepcopy(_MINIMAL)


def two_level_house():
    """2층, 층마다 방 하나."""
    h = minimal_house()
    h['levels'].append(_level('Upper', '2층'))
    h['rooms'].append({'level': 1, 'id': 'upper', 'name': {'ko': '위층 방', 'en': 'Upper room'}, 'rl': 3,
                       'rects': [[0, 0, 400, 300]], 'ceiling': {'rl': 5.7}})
    return h
