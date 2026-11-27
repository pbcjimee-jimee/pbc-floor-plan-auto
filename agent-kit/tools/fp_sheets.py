"""도면 PDF의 장(페이지) 목록과 종류를 추정한다.

사용법:
    python fp_sheets.py <pdf> [--json <out>]

페이지마다 한 줄 요약을 출력하고, --json이면 목록을 파일로도 쓴다. 항목:
    page(1부터), width, height(pt), title_text, kind, confidence(0~1), segments
    kind: plan | elevation | section | schedule | site | roof | cover | other

표제란 찾기: 페이지 아래쪽 15% 또는 오른쪽 15% 띠에 있는 글자를 본다.
    - 도면 번호: CC-11, A101 같은 꼴. 여럿이면 오른쪽 아래에 가까운 것.
    - 축척: 1:100, NTS.
    - 제목: 종류 키워드가 든 가장 큰 글자. 없으면 여러 장에 똑같이 반복되는 글자(주소 등)를
      뺀 가장 큰 글자.
종류는 제목의 키워드로 정한다(confidence 0.9, 여러 종류가 섞이면 0.7). 제목에 없으면
페이지 전체 글자의 키워드 빈도로 정한다(0.4). 근거가 없으면 other(0.1).
segments는 획으로 그린 선분 개수다(사각형은 네 변, 채움 전용 경로는 제외).
입력 PDF는 읽기만 한다.
"""
import argparse
import json
import re

import fitz

BAND = 0.15  # 표제란으로 보는 아래·오른쪽 띠의 비율
# 앞에 있는 것이 우선한다("ROOF PLAN"은 roof, "SITE PLAN & WALL SCHEDULE"은 site).
KINDS = [
    ("cover", ("COVER", "TITLE SHEET", "DRAWING LIST", "DRAWING REGISTER")),
    ("site", ("SITE PLAN", "SITE", "LOCATION PLAN")),
    ("roof", ("ROOF PLAN", "ROOF")),
    ("elevation", ("ELEVATION",)),
    ("section", ("SECTION",)),
    ("schedule", ("SCHEDULE",)),
    ("plan", ("PLAN", "FLOOR", "LAYOUT", "BASEMENT", "GROUND", "LEVEL")),
]
NUMBER_RE = re.compile(r"^[A-Z]{1,3}[-. ]?\d{1,4}[A-Z]?$")
SCALE_RE = re.compile(r"\b1\s*:\s*\d+(?:\.\d+)?\b|\bN\.?T\.?S\.?\b")
DATE_RE = re.compile(r"\d{1,2}[/.]\d{1,2}[/.]\d{2,4}")


def kinds_in(text):
    """글자에 나오는 종류 목록(우선순위 순). 앞 종류에 쓰인 낱말은 지워 "ROOF PLAN"이 plan으로 또 잡히지 않게 한다."""
    t, found = text.upper(), []
    for k, words in KINDS:
        for w in words:
            pat = r"\b" + re.escape(w) + r"\b"
            if re.search(pat, t):
                if k not in found:
                    found.append(k)
                t = re.sub(pat, " ", t)
    return found


def spans(page):
    out = []
    for b in page.get_text("dict")["blocks"]:
        for ln in b.get("lines", []):
            for s in ln["spans"]:
                t = s["text"].strip()
                if t:
                    out.append((t, s["size"], fitz.Rect(s["bbox"])))
    return out


def in_band(r, page):
    w, h = page.rect.width, page.rect.height
    return r.y0 >= h * (1 - BAND) or r.x0 >= w * (1 - BAND)


def count_segments(page):
    n = 0
    for d in page.get_cdrawings():
        if d["type"] == "f":
            continue
        for it in d["items"]:
            n += 4 if it[0] in ("re", "qu") else 1
    return n


def find_title(band_spans, template):
    """표제란 글자에서 (번호, 제목, 축척)을 찾는다."""
    number = scale = title = None
    nums = [(t, r) for t, _, r in band_spans if NUMBER_RE.match(t)]
    if nums:
        number = max(nums, key=lambda tr: tr[1].x1 + tr[1].y1)[0]
    for t, _, _ in band_spans:
        m = SCALE_RE.search(t.upper())
        if m:
            scale = m.group(0).replace(" ", "")
            break
    rest = [(t, s) for t, s, _ in band_spans
            if t != number and not SCALE_RE.fullmatch(t.upper().replace("SCALE", "").strip(": "))
            and not DATE_RE.search(t) and len(t) > 2]
    keyed = [(t, s) for t, s in rest if kinds_in(t)]
    pool = keyed or [(t, s) for t, s in rest if t not in template]
    if pool:
        title = max(pool, key=lambda ts: ts[1])[0]
    return number, title, scale


def classify(title, page_text):
    if title:
        ks = kinds_in(title)
        if ks:
            return ks[0], (0.9 if len(ks) == 1 else 0.7)
    t = page_text.upper()
    best, hits = None, 0
    for k, words in KINDS:
        n = sum(len(re.findall(r"\b" + re.escape(w) + r"\b", t)) for w in words)
        if n > hits:
            best, hits = k, n
    if best:
        return best, 0.4
    return "other", 0.1


def sheets(pdf):
    doc = fitz.open(pdf)
    try:
        pages = []
        for page in doc:
            sp = spans(page)
            pages.append((page, sp, [x for x in sp if in_band(x[2], page)]))
        # 여러 장에 반복되는 표제란 글자(주소, 회사명 등)는 제목 후보에서 뺀다.
        seen = {}
        for _, _, band in pages:
            for t in {t for t, _, _ in band}:
                seen[t] = seen.get(t, 0) + 1
        limit = max(2, len(pages) / 2)
        template = {t for t, n in seen.items() if n > limit}

        out = []
        for page, sp, band in pages:
            number, title, scale = find_title(band, template)
            kind, conf = classify(title, " ".join(t for t, _, _ in sp))
            parts = [p for p in (number, title, f"SCALE {scale}" if scale else None) if p]
            out.append({
                "page": page.number + 1,
                "width": round(page.rect.width, 2),
                "height": round(page.rect.height, 2),
                "title_text": " | ".join(parts),
                "kind": kind,
                "confidence": conf,
                "segments": count_segments(page),
            })
        return out
    finally:
        doc.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description="도면 PDF 장 목록과 종류 추정")
    ap.add_argument("pdf")
    ap.add_argument("--json", help="결과를 쓸 JSON 경로")
    a = ap.parse_args(argv)
    rows = sheets(a.pdf)
    for r in rows:
        print(f"{r['page']:>3}  {r['kind']:<9} {r['confidence']:.1f}  "
              f"{r['width']:.0f}x{r['height']:.0f}pt  선분 {r['segments']:>6}  {r['title_text']}")
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, indent=1)
        print(f"→ {a.json}")


if __name__ == "__main__":
    main()
