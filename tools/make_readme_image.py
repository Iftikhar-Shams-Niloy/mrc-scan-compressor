"""Make the README's example and measure its results table.

Draws synthetic A4 pages at 300 dpi with the page builders in make_fixtures.py
(never a real scan), compresses them with the command-line tool's code, then

  - writes docs/images/example-original.jpg and example-compressed.png,
  - draws docs/images/before-after.png: the same part of both, at the same size,
  - prints the rows of the README's results table.

    python tools/make_readme_image.py
"""
import sys
import tempfile
from pathlib import Path

import numpy as np
import oxipng
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "cli"))
import make_fixtures as mf  # noqa: E402
import scan_shrink as ss  # noqa: E402

IMAGES = ROOT / "docs" / "images"
ORIGINAL = IMAGES / "example-original.jpg"
COMPRESSED = IMAGES / "example-compressed.png"
SHEET = IMAGES / "before-after.png"

DPI = 300
K = DPI / mf.DPI
COLORS, SCALE = 8, 0.40             # the example's settings
CROP = (70, 617, 910, 930)          # at 120 dpi: last lines, small print, stamp, signature
ZOOM = 1.5                          # size of the crop in the sheet, relative to 120 dpi
LABEL_H = 48

# name, builder, seed, JPEG quality, [(colours, mode, scale), ...]
PAGES = [
    ("Stamp paper, coloured background (the example above)", mf.stamp_paper, 3, 93,
     [(COLORS, "color", SCALE)]),
    ("Deed on white paper", mf.deed_white, 1, 93,
     [(8, "color", 0.40)]),
    ("Certificate on cream paper", mf.certificate_cream, 2, 95,
     [(16, "color", 1.0), (16, "color", 0.50), (8, "color", 0.50), (8, "color", 0.40), (2, "bw", 0.40)]),
]


def draw_page(build, seed, quality, dst):
    page = build(np.random.default_rng(seed), k=K)
    page.save(dst, "JPEG", quality=quality, subsampling=2, dpi=(DPI, DPI))


def saving(before, after):
    return f"{(before - after) * 100 / before:.0f}%"


def panel(img, text):
    out = Image.new("RGB", (img.width, img.height + LABEL_H), (28, 35, 48))
    ImageDraw.Draw(out).text((18, 10), text, fill=(255, 255, 255), font=ImageFont.load_default(size=26))
    out.paste(img, (0, LABEL_H))
    return out


def crop(img):
    """The CROP area of a page of any resolution, at the sheet's size."""
    f = img.width / mf.W
    size = round((CROP[2] - CROP[0]) * ZOOM), round((CROP[3] - CROP[1]) * ZOOM)
    return img.crop(tuple(round(v * f) for v in CROP)).resize(size, Image.Resampling.LANCZOS)


def draw_sheet():
    before, after = (Image.open(p).convert("RGB") for p in (ORIGINAL, COMPRESSED))
    n0, n1 = ORIGINAL.stat().st_size, COMPRESSED.stat().st_size
    top = panel(crop(before), f"Before: {DPI} dpi JPEG scan, {before.width}x{before.height} px, {ss.kb(n0)}")
    bottom = panel(crop(after), f"After: {COLORS} colours, {SCALE:.0%} resolution "
                                f"({after.width}x{after.height} px), {ss.kb(n1)}, {saving(n0, n1)} smaller")
    sheet = Image.new("RGB", (top.width, top.height + bottom.height + 12), (214, 210, 198))
    sheet.paste(top, (0, 0))
    sheet.paste(bottom, (0, top.height + 12))
    sheet.save(SHEET, optimize=True)
    oxipng.optimize(SHEET, level=4)


def main():
    IMAGES.mkdir(parents=True, exist_ok=True)
    draw_page(*PAGES[0][1:4], ORIGINAL)
    ss.palette_compress(ORIGINAL, COMPRESSED, colors=COLORS, scale=SCALE)
    draw_sheet()
    for p in (ORIGINAL, COMPRESSED, SHEET):
        print(f"{p.relative_to(ROOT)}  {p.stat().st_size:,} bytes")

    with tempfile.TemporaryDirectory() as tmp:
        src, dst = Path(tmp) / "page.jpg", Path(tmp) / "page.png"
        for name, build, seed, quality, settings in PAGES:
            draw_page(build, seed, quality, src)
            n0 = src.stat().st_size
            for colors, mode, scale in settings:
                ss.palette_compress(src, dst, colors=colors, mode=mode, scale=scale)
                n1 = dst.stat().st_size
                look = "black & white" if mode == "bw" else f"{colors} colours"
                print(f"| {name} | {look}, {scale:.0%} | {ss.kb(n0)} | {ss.kb(n1)} | {saving(n0, n1)} |")


if __name__ == "__main__":
    main()
