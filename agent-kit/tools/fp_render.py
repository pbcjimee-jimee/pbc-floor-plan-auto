"""도면 PDF 한 쪽(또는 일부)을 좌표 격자를 겹친 PNG로 저장한다.

사용법:
    python fp_render.py <pdf> --page N [--clip x0,y0,x1,y1] [--zoom Z] [--max-px 1600]
                        [--grid STEP] [--origin ox,oy --upm K] [--rl-ref y,rl] --out <png>

    --clip      그릴 범위(pt). 없으면 쪽 전체.
    --zoom      배율(1pt = Z px). 없으면 긴 변이 --max-px가 되게 맞춘다.
                주어도 긴 변이 --max-px(기본 1600)를 넘으면 줄이고 실제 배율을 알린다.
    --grid      격자 간격. 라벨 단위와 같다: pt, 또는 --upm을 준 축은 m.
                격자가 10px보다 촘촘하면 1·2·5 단위로 넓힌다. 라벨은 약 80px 이상 떨어진
                굵은 격자에만 네 가장자리에 찍는다.
    --origin ox,oy --upm K
                라벨을 모델 좌표(m)로: x = (pt_x - ox) / K, z = (pt_y - oy) / K.
                K는 1m당 pt(1:100이면 28.3465).
    --rl-ref y,rl
                입면·단면용. pt 높이 y가 RL rl(m)이다. 세로 라벨을 RL = rl + (y - pt_y) / K로
                표시한다(위로 갈수록 커짐). --upm이 필요하다. --origin이 없으면 가로는 pt.

마지막 줄에 이미지 크기와 픽셀 ↔ 좌표 변환식을 한 줄로 출력한다:
    pt_x = X0 + px / Z, pt_y = Y0 + py / Z (px, py는 이미지 왼쪽 위 기준 픽셀)
입력 PDF는 고치지 않는다(격자는 메모리에 연 사본에만 그리고 저장하지 않는다).
"""
import argparse
import math

import fitz

LABEL_PX = 11       # 라벨 글자 크기(px)
MIN_GRID_PX = 10    # 이보다 촘촘한 격자는 넓힌다
MIN_LABEL_PX = 80   # 라벨 사이 최소 간격(px)
MINOR = (0.0, 0.55, 1.0)
MAJOR = (0.85, 0.0, 0.85)  # 도면에 흔한 빨강과 구분되는 자홍


def floats(n):
    def parse(s):
        v = [float(t) for t in s.split(",")]
        if len(v) != n:
            raise argparse.ArgumentTypeError(f"쉼표로 나눈 숫자 {n}개여야 한다")
        return v
    return parse


def nice_steps(step):
    """step, 2step, 5step, 10step, ... 를 차례로 낸다."""
    m = 1
    while True:
        for f in (1, 2, 5):
            yield step * f * m
        m *= 10


def fmt(v):
    s = f"{v:.3f}".rstrip("0").rstrip(".")
    return "0" if s in ("-0", "") else s


class Axis:
    """pt 좌표 ↔ 라벨 값. 라벨 값 = a + b * pt."""

    def __init__(self, a, b, unit):
        self.a, self.b, self.unit = a, b, unit

    def label(self, pt):
        return self.a + self.b * pt

    def pt(self, u):
        return (u - self.a) / self.b

    def lines(self, lo, hi, step, zoom):
        """[lo,hi] pt 범위의 (pt, 라벨값, 굵은선인가)와 실제 간격·라벨 간격."""
        gen = nice_steps(step)
        s = next(gen)
        while s / abs(self.b) * zoom < MIN_GRID_PX:
            s = next(gen)
        kgen = nice_steps(1)  # 라벨은 1·2·5·10…번째 격자마다
        k = round(next(kgen))
        while k * s / abs(self.b) * zoom < MIN_LABEL_PX:
            k = round(next(kgen))
        u0, u1 = sorted((self.label(lo), self.label(hi)))
        out = []
        for i in range(math.ceil(u0 / s - 1e-9), math.floor(u1 / s + 1e-9) + 1):
            out.append((self.pt(i * s), i * s, i % k == 0))
        return out, s, k * s


def make_axes(a):
    if (a.origin or a.rl_ref) and not a.upm:
        raise SystemExit("--origin·--rl-ref에는 --upm이 필요하다")
    if a.origin:
        ox, oy = a.origin
        ax = Axis(-ox / a.upm, 1 / a.upm, "x(m)")
        ay = Axis(-oy / a.upm, 1 / a.upm, "z(m)")
    else:
        ax, ay = Axis(0, 1, "pt_x"), Axis(0, 1, "pt_y")
    if a.rl_ref:
        y, rl = a.rl_ref
        ay = Axis(rl + y / a.upm, -1 / a.upm, "RL(m)")
    return ax, ay


def draw_label(page, text, x, y, fs, align="left"):
    """(x, y)는 글자 기준선 왼쪽(또는 오른쪽) 끝. 흰 바탕 상자를 깐다."""
    w = fitz.get_text_length(text, "helv", fs)
    if align == "right":
        x -= w
    pad = fs * 0.15
    page.draw_rect(fitz.Rect(x - pad, y - fs * 0.85, x + w + pad, y + fs * 0.2),
                   color=None, fill=(1, 1, 1), fill_opacity=0.85, overlay=True)
    page.insert_text((x, y), text, fontsize=fs, fontname="helv", color=MAJOR, overlay=True)


def draw_grid(page, clip, ax, ay, step, zoom):
    px = 1 / zoom  # 1픽셀의 pt 길이
    fs = LABEL_PX * px
    xs, sx, lx = ax.lines(clip.x0, clip.x1, step, zoom)
    ys, sy, ly = ay.lines(clip.y0, clip.y1, step, zoom)
    for major in (False, True):
        sh = page.new_shape()
        for x, _, m in xs:
            if m == major:
                sh.draw_line((x, clip.y0), (x, clip.y1))
        for y, _, m in ys:
            if m == major:
                sh.draw_line((clip.x0, y), (clip.x1, y))
        sh.finish(color=MAJOR if major else MINOR, width=px * (1.2 if major else 0.8),
                  stroke_opacity=0.6 if major else 0.35)
        sh.commit(overlay=True)
    for x, u, m in xs:
        if m:
            draw_label(page, fmt(u), x + 2 * px, clip.y0 + fs + px, fs)
            draw_label(page, fmt(u), x + 2 * px, clip.y1 - 3 * px, fs)
    for y, u, m in ys:
        if m:
            draw_label(page, fmt(u), clip.x0 + 2 * px, y - 2 * px, fs)
            draw_label(page, fmt(u), clip.x1 - 2 * px, y - 2 * px, fs, align="right")
    return (sx, lx), (sy, ly)


def render(a):
    doc = fitz.open(a.pdf)
    try:
        if not 1 <= a.page <= doc.page_count:
            raise SystemExit(f"쪽 번호는 1~{doc.page_count} 사이여야 한다: {a.page}")
        page = doc[a.page - 1]
        clip = fitz.Rect(*a.clip) if a.clip else page.rect
        clip &= page.rect
        if clip.is_empty:
            raise SystemExit("--clip이 쪽 밖이다")
        longest = max(clip.width, clip.height)
        # 픽셀 경계 반올림으로 1px 늘 수 있어 1px 여유를 둔다.
        fit = (a.max_px - 1) / longest
        zoom = a.zoom or fit
        notes = []
        if zoom > fit:
            notes.append(f"긴 변이 {a.max_px}px를 넘지 않게 배율을 {a.zoom:g} → {fit:.4f}로 줄였다")
            zoom = fit
        ax, ay = make_axes(a)
        if a.grid:
            (sx, lx), (sy, ly) = draw_grid(page, clip, ax, ay, a.grid, zoom)
            notes.append(f"격자: 가로 {fmt(sx)} {ax.unit} 간격(라벨 {fmt(lx)}), "
                         f"세로 {fmt(sy)} {ay.unit} 간격(라벨 {fmt(ly)})")
        pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=clip, alpha=False)
        pix.save(a.out)
        x0, y0 = pix.x / zoom, pix.y / zoom
        formula = (f"이미지 {pix.width}x{pix.height}px → {a.out} | "
                   f"pt_x = {x0:.4f} + px / {zoom:.6f} | pt_y = {y0:.4f} + py / {zoom:.6f}")
        if ax.unit != "pt_x":
            formula += f" | x(m) = {ax.a:.6f} + {ax.b:.8f} * pt_x"
        if ay.unit != "pt_y":
            formula += f" | {ay.unit} = {ay.a:.6f} + {ay.b:.8f} * pt_y"
        return notes, formula
    finally:
        doc.close()  # 저장하지 않으므로 격자는 원본에 남지 않는다


def main(argv=None):
    ap = argparse.ArgumentParser(description="좌표 격자를 겹친 도면 확대 이미지")
    ap.add_argument("pdf")
    ap.add_argument("--page", type=int, required=True, help="쪽 번호(1부터)")
    ap.add_argument("--clip", type=floats(4), help="x0,y0,x1,y1 (pt)")
    ap.add_argument("--zoom", type=float, help="배율(1pt당 px)")
    ap.add_argument("--max-px", type=int, default=1600, help="긴 변 최대 픽셀(기본 1600)")
    ap.add_argument("--grid", type=float, help="격자 간격(라벨 단위)")
    ap.add_argument("--origin", type=floats(2), help="모델 원점 ox,oy (pt)")
    ap.add_argument("--upm", type=float, help="1m당 pt")
    ap.add_argument("--rl-ref", type=floats(2), help="y,rl: pt 높이 y가 RL rl(m)")
    ap.add_argument("--out", required=True, help="출력 PNG 경로")
    a = ap.parse_args(argv)
    if a.grid is not None and a.grid <= 0:
        ap.error("--grid는 0보다 커야 한다")
    notes, formula = render(a)
    for n in notes:
        print(n)
    print(formula)


if __name__ == "__main__":
    main()
