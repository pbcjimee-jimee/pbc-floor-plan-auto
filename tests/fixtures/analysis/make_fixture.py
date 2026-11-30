"""가짜 분석(lib/analysis/fake.ts)과 분석 시험이 쓰는 고정 자료를 만든다. 고객 도면이 아니다.

    PYTHONIOENCODING=utf-8 python tests/fixtures/analysis/make_fixture.py

만드는 것(이 폴더):
  house.json          houses/sample-plan-only/house.json을 그대로 복사
  house-invalid.json  생성기가 거부하는 집(방이 없는 층을 가리킨다)
  sheets.json         평면 1장(level 0, toHouse 포함). 에이전트의 sheets.json 형식(title_text)
  page-01.png         그 평면을 단순하게 그린 그림(방 직사각형과 방 이름). PyMuPDF로 그린다
review.json은 손으로 쓴 파일이다(이 스크립트가 만들지 않는다).

좌표: 집 원본은 도면 단위(1 m = 100). 쪽 좌표(pt)는 pt = (집 - d) / scale 이다.
sheets.json의 toHouse는 그 반대 방향(x = scale × pt_x + dx, z = scale × pt_y + dz)이고, 그림도 같은 값으로 그린다.
"""
import json
import shutil
from pathlib import Path

import fitz  # PyMuPDF

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SOURCE = ROOT / 'houses' / 'sample-plan-only' / 'house.json'

PAGE_W, PAGE_H = 842, 595          # A4 가로(pt)
TO_HOUSE = {'scale': 1.25, 'dx': -125.0, 'dz': -100.0}
ZOOM = 1.5                          # PNG 해상도(1 pt = 1.5 px)


def to_page(x, z):
    """집 원본 좌표 → 쪽 좌표(pt)."""
    return (x - TO_HOUSE['dx']) / TO_HOUSE['scale'], (z - TO_HOUSE['dz']) / TO_HOUSE['scale']


def room_label(room):
    # 기본 글꼴(Helvetica)은 한글이 없다. 영어 이름이 없으면 방 ID를 쓴다.
    name = room.get('name') or {}
    return name.get('en') or room['id'].upper()


def draw_plan(house, out_png):
    doc = fitz.open()
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    page.insert_text((40, 40), 'A-101  GROUND FLOOR PLAN (test fixture)', fontsize=14)
    for room in house['rooms']:
        if room.get('level', 0) != 0:
            continue
        for x0, z0, x1, z1 in room['rects']:
            p0, p1 = to_page(x0, z0), to_page(x1, z1)
            page.draw_rect(fitz.Rect(*p0, *p1), color=(0, 0, 0), width=1.5)
        tx, tz = room.get('tagAt') or room['rects'][0][:2]
        px, pz = to_page(tx, tz)
        page.insert_text((px - 25, pz), room_label(room), fontsize=11)
    page.get_pixmap(matrix=fitz.Matrix(ZOOM, ZOOM)).save(str(out_png))
    doc.close()


def main():
    shutil.copyfile(SOURCE, HERE / 'house.json')
    house = json.loads(SOURCE.read_text(encoding='utf-8'))

    invalid = json.loads(json.dumps(house))
    invalid['rooms'][0]['level'] = 7  # 집에는 층이 하나뿐이다
    (HERE / 'house-invalid.json').write_text(json.dumps(invalid, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

    sheets = [{
        'page': 1, 'width': PAGE_W, 'height': PAGE_H,
        'title_text': 'A-101 | GROUND FLOOR PLAN', 'kind': 'plan', 'confidence': 0.9, 'segments': 12,
        'level': 0, 'toHouse': TO_HOUSE,
    }]
    (HERE / 'sheets.json').write_text(json.dumps(sheets, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    draw_plan(house, HERE / 'page-01.png')
    print('만듦:', ', '.join(p.name for p in sorted(HERE.iterdir()) if p.suffix in ('.json', '.png')))


if __name__ == '__main__':
    main()
