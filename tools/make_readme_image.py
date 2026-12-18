"""Draw docs/images/before-after.png for the README: the same crop of a synthetic
stamp-paper page before and after compression, at 100 % (no scaling).

    python tools/make_readme_image.py

Uses only tests/fixtures (made by tools/make_fixtures.py), never a real scan.
"""
import sys
import tempfile
from pathlib import Path

import oxipng
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "cli"))
import scan_shrink as ss  # noqa: E402

SOURCE = ROOT / "tests" / "fixtures" / "stamp_paper.jpg"
OUT = ROOT / "docs" / "images" / "before-after.png"
CROP = (70, 614, 910, 930)          # last lines, small print, stamp, signature
LABEL_H = 34


def kb(n):
    return f"{(n + 512) // 1024:,} KB"


def panel(img, text):
    w, h = img.size
    out = Image.new("RGB", (w, h + LABEL_H), (255, 255, 255))
    d = ImageDraw.Draw(out)
    d.rectangle((0, 0, w, LABEL_H), fill=(28, 35, 48))
    d.text((12, 7), text, fill=(255, 255, 255), font=ImageFont.load_default(size=18))
    out.paste(img, (0, LABEL_H))
    return out


def main():
    with tempfile.TemporaryDirectory() as tmp:
        result = Path(tmp) / "after.png"
        ss.palette_compress(SOURCE, result)
        before = ss.prepare(SOURCE, 1.0)[0].crop(CROP)
        after = Image.open(result).convert("RGB").crop(CROP)
        sizes = SOURCE.stat().st_size, result.stat().st_size
    top = panel(before, f"Before: JPEG scan, {kb(sizes[0])} for the whole page")
    bottom = panel(after, f"After: 16-colour PNG, {kb(sizes[1])} "
                          f"({round((sizes[0] - sizes[1]) * 100 / sizes[0])}% smaller)")
    sheet = Image.new("RGB", (top.width, top.height + bottom.height + 8), (214, 210, 198))
    sheet.paste(top, (0, 0))
    sheet.paste(bottom, (0, top.height + 8))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(OUT, optimize=True)
    oxipng.optimize(OUT, level=4)
    print(f"{OUT.relative_to(ROOT)}  {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
