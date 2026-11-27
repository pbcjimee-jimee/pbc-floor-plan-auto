"""도면 PDF 한 쪽에서 선분과 글자를 뽑아 JSON으로 쓴다.

사용법:
    python fp_extract.py <pdf> --page N [--clip x0,y0,x1,y1] [--min-width W]
                         [--layer 이름] [--fills] [--gridlines] --out <json>

출력 JSON:
    page, size:[w,h]
    segments: {H:[[y,x0,x1,w]], V:[[x,y0,y1,w]], other:[[x0,y0,x1,y1,w]]}
        좌표는 PDF pt(왼쪽 위 원점, y는 아래로 증가), 소수 2자리. w는 선 굵기(pt).
        사각형·사변형은 네 변으로, 곡선은 시작점-끝점 현(chord)으로 푼다.
        같은 선분이 겹쳐 그려진 것은 하나로 합친다.
        --clip이 없고 선분이 20000개를 넘으면 null이 되고 note에 안내가 붙는다.
    segment_count: 걸러낸 뒤 선분 개수
    texts: [{bbox:[x0,y0,x1,y1], text}] (글자로 추출되는 줄만. 선으로 그린 글자는 안 나온다)
    lineweights: {굵기: 개수} (--min-width 적용 전, 범위·레이어 적용 후)
    layers: {레이어 이름: 선분 개수} (--min-width 적용 전)
    fill_paths: 채움 전용 경로 개수(대부분 선으로 그린 글자·화살촉·해치 채움)
    gridlines (--gridlines일 때): {V:[[x,총길이]], H:[[y,총길이]]}
        같은 x(또는 y, 허용 0.3pt)에 놓인 수직(수평) 선분 길이를 합쳐 긴 것부터 40개.

기본은 획으로 그린 선(stroke)만 낸다. --fills를 주면 채움 전용 경로의 변도 w=0으로 넣는다.
입력 PDF는 읽기만 한다.
"""
import argparse
import json
import sys

import fitz

LIMIT = 20000      # --clip 없이 낼 수 있는 최대 선분 수
AXIS_TOL = 0.05    # 이 값 이하로 기울면 수평·수직으로 본다(pt)
GRID_TOL = 0.3     # 그리드 후보로 같은 줄로 묶는 거리(pt)
GRID_TOP = 40      # 그리드 후보 개수


def parse_box(s):
    v = [float(t) for t in s.split(",")]
    if len(v) != 4:
        raise argparse.ArgumentTypeError("x0,y0,x1,y1 형식이어야 한다")
    return fitz.Rect(*v)


def clip_segment(x0, y0, x1, y1, r):
    """선분을 사각형 r 안으로 자른다(Liang-Barsky). 밖이면 None."""
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, x0 - r.x0), (dx, r.x1 - x0), (-dy, y0 - r.y0), (dy, r.y1 - y0)):
        if p == 0:
            if q < 0:
                return None
            continue
        t = q / p
        if p < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy


def raw_segments(page, fills, layer):
    """(x0,y0,x1,y1,w,layer) 목록과 채움 전용 경로 수를 돌려준다."""
    out, fill_paths = [], 0
    for d in page.get_cdrawings():
        lay = d.get("layer") or ""
        if layer is not None and layer.lower() not in lay.lower():
            continue
        if d["type"] == "f":
            fill_paths += 1
            if not fills:
                continue
            w = 0.0
        else:
            w = d.get("width") or 0.0
        for it in d["items"]:
            kind = it[0]
            if kind == "l":
                pts = [it[1], it[2]]
            elif kind == "c":
                pts = [it[1], it[4]]
            elif kind == "re":
                x0, y0, x1, y1 = it[1]
                pts = [(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)]
            elif kind == "qu":
                q = it[1]
                pts = [q[0], q[1], q[3], q[2], q[0]]
            else:
                continue
            for a, b in zip(pts, pts[1:]):
                out.append((a[0], a[1], b[0], b[1], w, lay))
    return out, fill_paths


def split_segments(segs):
    """수평·수직·기타로 나누고 반올림·중복 제거한다."""
    H, V, other = set(), set(), set()
    for x0, y0, x1, y1, w, _ in segs:
        w = round(w, 2)
        if abs(x1 - x0) < 0.01 and abs(y1 - y0) < 0.01:
            continue
        if abs(y1 - y0) <= AXIS_TOL:
            a, b = sorted((x0, x1))
            H.add((round((y0 + y1) / 2, 2), round(a, 2), round(b, 2), w))
        elif abs(x1 - x0) <= AXIS_TOL:
            a, b = sorted((y0, y1))
            V.add((round((x0 + x1) / 2, 2), round(a, 2), round(b, 2), w))
        else:
            if (x1, y1) < (x0, y0):
                x0, y0, x1, y1 = x1, y1, x0, y0
            other.add((round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2), w))
    return {k: [list(t) for t in sorted(s)] for k, s in (("H", H), ("V", V), ("other", other))}


def gridline_candidates(lines):
    """[[좌표, 시작, 끝, w]] → 같은 좌표끼리 길이를 합친 [[좌표, 총길이]] 상위 목록."""
    items = sorted((c, b - a) for c, a, b, _ in lines)
    groups = []  # [가중합, 길이합, 마지막 좌표]
    for c, ln in items:
        if groups and c - groups[-1][2] <= GRID_TOL:
            g = groups[-1]
            g[0] += c * ln
            g[1] += ln
            g[2] = c
        else:
            groups.append([c * ln, ln, c])
    cands = [[round(s / n, 2), round(n, 2)] for s, n, _ in groups if n > 0]
    cands.sort(key=lambda t: -t[1])
    return cands[:GRID_TOP]


def page_texts(page, clip):
    out = []
    for b in page.get_text("dict", clip=clip)["blocks"]:
        for ln in b.get("lines", []):
            text = "".join(s["text"] for s in ln["spans"]).strip()
            if text:
                out.append({"bbox": [round(v, 2) for v in ln["bbox"]], "text": text})
    return out


def extract(pdf, page_no, clip=None, min_width=None, gridlines=False, layer=None, fills=False):
    """결과 dict와 표준 오류용 안내문(없으면 None)을 돌려준다."""
    doc = fitz.open(pdf)
    try:
        if not 1 <= page_no <= doc.page_count:
            raise SystemExit(f"쪽 번호는 1~{doc.page_count} 사이여야 한다: {page_no}")
        page = doc[page_no - 1]
        segs, fill_paths = raw_segments(page, fills, layer)
        if clip is not None:
            cut = []
            for x0, y0, x1, y1, w, lay in segs:
                c = clip_segment(x0, y0, x1, y1, clip)
                if c:
                    cut.append((*c, w, lay))
            segs = cut

        lineweights, layers = {}, {}
        for s in segs:
            k = f"{s[4]:.2f}"
            lineweights[k] = lineweights.get(k, 0) + 1
            layers[s[5]] = layers.get(s[5], 0) + 1
        if min_width is not None:
            segs = [s for s in segs if s[4] >= min_width - 1e-6]

        split = split_segments(segs)
        count = sum(len(v) for v in split.values())
        result = {
            "page": page_no,
            "size": [round(page.rect.width, 2), round(page.rect.height, 2)],
            "clip": [round(v, 2) for v in clip] if clip is not None else None,
            "min_width": min_width,
            "layer": layer,
            "segment_count": count,
            "segments": split,
            "texts": page_texts(page, clip),
            "lineweights": dict(sorted(lineweights.items(), key=lambda kv: float(kv[0]))),
            "layers": dict(sorted(layers.items(), key=lambda kv: -kv[1])),
            "fill_paths": fill_paths,
        }
        if gridlines:
            result["gridlines"] = {"V": gridline_candidates(split["V"]),
                                   "H": gridline_candidates(split["H"])}
        note = None
        if clip is None and count > LIMIT:
            result["segments"] = None
            note = (f"선분이 {count}개로 {LIMIT}개를 넘어 segments를 생략했다. "
                    "--clip으로 범위를 좁히거나 --min-width·--layer로 선을 줄여 다시 실행한다. "
                    "lineweights·layers를 보고 정한다.")
            result["note"] = note
        return result, note
    finally:
        doc.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description="도면 PDF 한 쪽의 선분·글자 추출")
    ap.add_argument("pdf")
    ap.add_argument("--page", type=int, required=True, help="쪽 번호(1부터)")
    ap.add_argument("--clip", type=parse_box, help="x0,y0,x1,y1 (pt)")
    ap.add_argument("--min-width", type=float, help="이 굵기(pt) 이상의 선만")
    ap.add_argument("--layer", help="레이어 이름에 이 글자가 든 선만(대소문자 무시)")
    ap.add_argument("--fills", action="store_true", help="채움 전용 경로의 변도 넣는다(w=0)")
    ap.add_argument("--gridlines", action="store_true", help="그리드선 후보를 함께 낸다")
    ap.add_argument("--out", required=True, help="출력 JSON 경로")
    a = ap.parse_args(argv)

    result, note = extract(a.pdf, a.page, a.clip, a.min_width, a.gridlines, a.layer, a.fills)
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))
    if note:
        print(note, file=sys.stderr)

    print(f"쪽 {a.page}: 선분 {result['segment_count']}개, 글자 {len(result['texts'])}줄, "
          f"채움 경로 {result['fill_paths']}개 → {a.out}")
    print("굵기별: " + ", ".join(f"{k}pt {v}" for k, v in result["lineweights"].items()))
    top_layers = list(result["layers"].items())[:8]
    print("레이어(상위): " + ", ".join(f"{k or '(없음)'} {v}" for k, v in top_layers))
    if a.gridlines:
        for axis in ("V", "H"):
            top = result["gridlines"][axis][:12]
            print(f"그리드 후보 {axis}: " + ", ".join(f"{c}({n:.0f})" for c, n in top))


if __name__ == "__main__":
    main()
