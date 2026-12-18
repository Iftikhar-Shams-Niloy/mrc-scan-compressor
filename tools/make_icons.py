"""Draw the app icons: a page with text lines, a blue signature and a red stamp.

    python tools/make_icons.py

Writes web/public/favicon.svg, favicon.ico and web/public/icons/*.png. The
drawing matches the inline logo in web/index.html (same 64-unit coordinates).
"""
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "web" / "public"
ICONS = PUBLIC / "icons"

NAVY = (33, 49, 89)
BLUE = (61, 96, 152)
FOLD_BLUE = (197, 209, 230)
INK = (28, 35, 48)
RED = (192, 57, 43)
WHITE = (255, 255, 255)

# The page and its folded corner, clockwise, as (x, y, corner radius).
PAGE = [(17, 9, 5), (38, 9, 2.5), (49, 20, 2.5), (49, 55, 5), (17, 55, 5)]
FOLD = [(38, 9, 0), (49, 20, 0), (38, 20, 3)]  # clipped to the page


def unit(dx, dy):
    length = math.hypot(dx, dy)
    return dx / length, dy / length


def corners(poly):
    """Each corner of a clockwise convex polygon as (start, end, centre, radius)
    of the arc that rounds it; radius 0 keeps the corner sharp."""
    out = []
    for i, (x, y, r) in enumerate(poly):
        if not r:
            out.append(((x, y), (x, y), None, 0))
            continue
        (px, py, _), (nx, ny, _) = poly[i - 1], poly[(i + 1) % len(poly)]
        u, v = unit(px - x, py - y), unit(nx - x, ny - y)
        half = math.acos(u[0] * v[0] + u[1] * v[1]) / 2
        t, h = r / math.tan(half), r / math.sin(half)
        b = unit(u[0] + v[0], u[1] + v[1])
        out.append(((x + u[0] * t, y + u[1] * t), (x + v[0] * t, y + v[1] * t),
                    (x + b[0] * h, y + b[1] * h), r))
    return out


def outline(poly, steps=16):
    """The rounded polygon as points, for Pillow."""
    pts = []
    for a, b, c, r in corners(poly):
        if not r:
            pts.append(a)
            continue
        start = math.atan2(a[1] - c[1], a[0] - c[0])
        turn = (math.atan2(b[1] - c[1], b[0] - c[0]) - start + math.pi) % (2 * math.pi) - math.pi
        pts += [(c[0] + r * math.cos(start + turn * k / steps),
                 c[1] + r * math.sin(start + turn * k / steps)) for k in range(steps + 1)]
    return pts


def svg_path(poly):
    """The rounded polygon as SVG path data."""
    def n(v):
        return f"{v:.2f}".rstrip("0").rstrip(".")
    d = ""
    for a, b, _, r in corners(poly):
        d += ("L" if d else "M") + f"{n(a[0])} {n(a[1])}"
        if r:
            d += f"A{n(r)} {n(r)} 0 0 1 {n(b[0])} {n(b[1])}"
    return d + "Z"


def svg():
    page = svg_path(PAGE)
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#213159"/>
  <clipPath id="logo-page"><path d="{page}"/></clipPath>
  <path d="{page}" fill="#fff"/>
  <path d="{svg_path(FOLD)}" fill="#c5d1e6" clip-path="url(#logo-page)"/>
  <path d="M23 25h15M23 32h20M23 39h12" stroke="#1c2330" stroke-width="3.2" stroke-linecap="round"/>
  <path d="M22 48c2.5-3.5 4.5-3.5 5 0s3-3.5 5.5-1.5" fill="none" stroke="#3d6098" stroke-width="2.6" stroke-linecap="round"/>
  <circle cx="41" cy="47" r="4.6" fill="none" stroke="#c0392b" stroke-width="2.4"/>
</svg>
"""

SUPER = 4  # draw big, then shrink: smooth edges without an SVG renderer


def bezier(p0, p1, p2, p3, steps=24):
    pts = []
    for i in range(steps + 1):
        t = i / steps
        u = 1 - t
        pts.append(tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * d
                         for a, b, c, d in zip(p0, p1, p2, p3)))
    return pts


def stroke(draw, pts, width, colour):
    draw.line(pts, fill=colour, width=round(width))
    r = width / 2
    for x, y in pts:                                    # round caps and joints
        draw.ellipse((x - r, y - r, x + r, y + r), fill=colour)


def render(size, *, full_bleed, content_scale=1.0):
    """The icon at `size` px. full_bleed: square background (maskable, Apple);
    otherwise rounded corners on transparent. content_scale shrinks the page
    towards the centre (maskable icons must keep it inside the safe zone)."""
    big = size * SUPER
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    unit = big / 64
    if full_bleed:
        d.rectangle((0, 0, big, big), fill=NAVY)
    else:
        d.rounded_rectangle((0, 0, big - 1, big - 1), radius=14 * unit, fill=NAVY)

    def p(x, y):
        c = 32
        return ((c + (x - c) * content_scale) * unit, (c + (y - c) * content_scale) * unit)

    w = unit * content_scale
    page = Image.new("L", img.size, 0)
    ImageDraw.Draw(page).polygon([p(x, y) for x, y in outline(PAGE)], fill=255)
    fold = Image.new("L", img.size, 0)
    ImageDraw.Draw(fold).polygon([p(x, y) for x, y in outline(FOLD)], fill=255)
    img.paste((*WHITE, 255), mask=page)
    img.paste((*FOLD_BLUE, 255), mask=ImageChops.multiply(fold, page))
    for (x0, y0, x1, y1) in ((23, 25, 38, 25), (23, 32, 43, 32), (23, 39, 35, 39)):
        stroke(d, [p(x0, y0), p(x1, y1)], 3.2 * w, INK)
    sig = bezier((22, 48), (24.5, 44.5), (26.5, 44.5), (27, 48)) + \
        bezier((27, 48), (27.5, 51.5), (30, 44.5), (32.5, 46.5))[1:]
    stroke(d, [p(x, y) for x, y in sig], 2.6 * w, BLUE)
    cx, cy = p(41, 47)
    r_out, r_in = (4.6 + 1.2) * w, (4.6 - 1.2) * w
    d.ellipse((cx - r_out, cy - r_out, cx + r_out, cy + r_out), fill=RED)
    d.ellipse((cx - r_in, cy - r_in, cx + r_in, cy + r_in), fill=WHITE)
    return img.resize((size, size), Image.Resampling.LANCZOS)


def main():
    ICONS.mkdir(parents=True, exist_ok=True)
    (PUBLIC / "favicon.svg").write_text(svg(), encoding="utf-8", newline="\n")
    render(192, full_bleed=False).save(ICONS / "icon-192.png", optimize=True)
    render(512, full_bleed=False).save(ICONS / "icon-512.png", optimize=True)
    # Maskable: launchers cut any shape out of it; keep the page in the central 80 %.
    render(512, full_bleed=True, content_scale=0.72).save(ICONS / "icon-512-maskable.png", optimize=True)
    # iOS ignores transparency (it would turn black) and rounds the corners itself.
    render(180, full_bleed=True, content_scale=0.86).convert("RGB").save(
        ICONS / "apple-touch-icon.png", optimize=True)
    render(256, full_bleed=False).save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    for f in sorted([*ICONS.iterdir(), PUBLIC / "favicon.ico", PUBLIC / "favicon.svg"]):
        print(f"{f.relative_to(ROOT)}  {f.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
