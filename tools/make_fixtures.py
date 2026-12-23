#!/usr/bin/env python3
"""Generate SYNTHETIC scanned-document fixtures for the tests.

Never commit real scans. Everything here is drawn from scratch: made-up text, a
fake signature, fake stamps and seals, simulated paper and scanner noise. The
output is deterministic for a given Pillow/NumPy build.

    python tools/make_fixtures.py          writes tests/fixtures/*.{jpg,png}

The deed, certificate and stamp-paper pages take a scale k: k=1 is the 120 dpi
test page, k=2.5 the same page at 300 dpi (used by tools/make_readme_image.py).

After changing this file, run tools/reference.py to refresh expected.json.
"""
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
DPI = 120                       # A4 at 120 dpi is about 1000 x 1414 px
W, H = 1000, 1414

BLACK = (28, 28, 34)
BLUE = (35, 60, 175)            # ballpoint signature
PURPLE = (110, 48, 150)         # rubber stamp
RED = (190, 32, 42)             # seal

BODY = ("This deed is made on the twelfth day of March between the party of the first "
        "part, hereinafter called the Seller, and the party of the second part, hereinafter "
        "called the Purchaser. The Seller hereby conveys to the Purchaser all right, title and "
        "interest in the land described in the schedule below, free from all encumbrances, for "
        "the consideration stated herein, the receipt of which the Seller acknowledges. The "
        "Purchaser shall hold and enjoy the said land without any interruption by the Seller "
        "or by any person claiming under the Seller. In witness whereof the parties have set "
        "their hands on the day and year first above written.")


def font(px):
    return ImageFont.load_default(size=px)


# --------------------------------------------------------------------------- building blocks
def paper(w, h, rgb, rng, texture=3.0, k=1):
    """Paper colour with a soft, blotchy texture (float32, 0..255)."""
    base = np.ones((h, w, 3), np.float32) * np.array(rgb, np.float32)
    if texture:
        small = rng.normal(0, 1, (max(2, int(h // (40 * k))), max(2, int(w // (40 * k))))).astype(np.float32)
        lo = Image.fromarray(((small + 4) * 32).clip(0, 255).astype(np.uint8))
        blot = np.asarray(lo.resize((w, h), Image.BICUBIC), np.float32) / 32 - 4
        base += blot[..., None] * texture
    return base


def mask(w, h):
    m = Image.new("L", (w, h), 0)
    return m, ImageDraw.Draw(m)


def as_float(m, blur=0.7):
    """Ink mask -> float 0..1, softened like a real scanner's optics."""
    if blur:
        m = m.filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(m, np.float32) / 255


def ink(canvas, m, rgb, coverage=1.0):
    """Multiply-blend ink of colour rgb onto the canvas where mask m is set."""
    m = m * coverage
    canvas *= 1 - m[..., None] * (1 - np.array(rgb, np.float32) / 255)


def blotchy(w, h, rng, lo=0.55, hi=1.0, cell=6):
    """Uneven rubber-stamp coverage."""
    small = rng.uniform(lo, hi, (h // cell + 1, w // cell + 1)).astype(np.float32)
    big = Image.fromarray((small * 255).astype(np.uint8)).resize(((w // cell + 1) * cell, (h // cell + 1) * cell),
                                                                 Image.BILINEAR)
    return np.asarray(big, np.float32)[:h, :w] / 255


def wrap(draw, text, f, width):
    lines, line = [], ""
    for word in text.split():
        trial = (line + " " + word).strip()
        if draw.textlength(trial, font=f) > width and line:
            lines.append(line)
            line = word
        else:
            line = trial
    return lines + [line] if line else lines


def body_text(canvas, rng, x0, y0, width, title="DEED OF SALE", size=19, paragraphs=2):
    h, w = canvas.shape[:2]
    m, d = mask(w, h)
    tf = font(int(size * 1.6))
    d.text((x0 + (width - d.textlength(title, font=tf)) / 2, y0), title, fill=255, font=tf)
    y = y0 + int(size * 3.2)
    f = font(size)
    for _ in range(paragraphs):
        for line in wrap(d, BODY, f, width):
            d.text((x0, y), line, fill=255, font=f)
            y += int(size * 1.45)
        y += size
    ink(canvas, as_float(m), BLACK)
    return y


def small_digits(canvas, x, y, k=1):
    """7-point digits (about 12 px at 120 dpi): the first thing to go when over-compressed."""
    h, w = canvas.shape[:2]
    m, d = mask(w, h)
    d.text((x, y), "Reg. No. 0123456789   Serial 4567-8901   Vol. 23 p. 456", fill=255,
           font=font(round(12 * k)))
    ink(canvas, as_float(m, blur=0.5), BLACK)


def signature(canvas, x0, y0, length=300, colour=BLUE, k=1):
    h, w = canvas.shape[:2]
    m, d = mask(w, h)
    pts = []
    for i in range(500):
        t = i / 499
        x = x0 + (length * t + 14 * math.sin(14 * math.pi * t)) * k
        y = y0 + (26 * math.sin(5 * math.pi * t) * (1 - 0.5 * t) + 11 * math.cos(17 * math.pi * t)) * k
        pts.append((x, y))
    d.line(pts, fill=255, width=round(3 * k), joint="curve")
    d.line([(x0 + 20 * k, y0 + 42 * k), (x0 + length * 0.8 * k, y0 + 36 * k)], fill=255,
           width=round(2 * k))                                                      # underline
    ink(canvas, as_float(m, blur=0.6), colour, 0.95)


def round_stamp(canvas, rng, cx, cy, r=92, colour=PURPLE, k=1):
    h, w = canvas.shape[:2]
    r, gap = r * k, 16 * k
    m, d = mask(w, h)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=255, width=round(6 * k))
    d.ellipse([cx - r + gap, cy - r + gap, cx + r - gap, cy + r - gap], outline=255, width=round(2 * k))
    for text, dy, size in (("ATTESTED", -34, 22), ("TRUE COPY", -4, 20), ("12.03.2026", 26, 17)):
        f = font(round(size * k))
        d.text((cx - d.textlength(text, font=f) / 2, cy + (dy - size / 2) * k), text, fill=255, font=f)
    ink(canvas, as_float(m, blur=0.8), colour, blotchy(w, h, rng, cell=round(6 * k)))


def seal(canvas, cx, cy, r=58, colour=RED, k=1):
    """A red wax/paper seal: a filled disc with embossed-looking rings and a star."""
    h, w = canvas.shape[:2]
    r = r * k
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    dist = np.hypot(xx - cx, yy - cy)
    disc = np.clip(r - dist + 0.5, 0, 1)
    rings = 0.78 + 0.22 * np.sin(dist / (2.6 * k))
    ang = np.arctan2(yy - cy, xx - cx)
    star = (dist < r * 0.45 * (0.65 + 0.35 * np.cos(5 * ang))).astype(np.float32)
    ink(canvas, disc, colour, rings * (1 - 0.35 * star))


def guilloche_band(canvas, y0, y1, colours=((150, 110, 175), (90, 150, 115)), k=1):
    """Fine wavy security lines like the border of stamp paper."""
    h, w = canvas.shape[:2]
    for n, colour in enumerate(colours):
        m, d = mask(w, h)
        for j in range(14):
            phase = j * 0.45 + n * 1.3
            amp = (y1 - y0) * (0.18 + 0.02 * j)
            mid = (y0 + y1) / 2
            pts = [(x, mid + amp * math.sin(x / k / (35 + 6 * n) + phase) * math.cos(x / k / 230 + j * 0.2))
                   for x in range(0, w, 3)]
            d.line(pts, fill=255, width=round(k))
        ink(canvas, as_float(m, blur=0.5), colour, 0.8)


def finish(canvas, rng, noise=2.5):
    """Scanner noise, then 8-bit RGB."""
    if noise:
        canvas = canvas + rng.normal(0, noise, canvas.shape).astype(np.float32)
    return Image.fromarray(np.clip(canvas + 0.5, 0, 255).astype(np.uint8), "RGB")


# --------------------------------------------------------------------------- the documents
def full_document(rng, paper_rgb, title, texture=3.0, k=1):
    def u(v):                                                  # 120 dpi units -> pixels
        return round(v * k)
    c = paper(u(W), u(H), paper_rgb, rng, texture, k)
    y = body_text(c, rng, u(90), u(110), u(W - 180), title=title, size=u(19))
    small_digits(c, u(90), y + u(10), k)
    signature(c, u(600), y + u(120), k=k)
    round_stamp(c, rng, u(230), y + u(150), k=k)
    seal(c, u(800), y + u(300), k=k)
    return c


def deed_white(rng, k=1):
    return finish(full_document(rng, (247, 246, 242), "DEED OF SALE", k=k), rng)


def certificate_cream(rng, k=1):
    return finish(full_document(rng, (240, 229, 203), "CERTIFICATE", texture=5.0, k=k), rng, noise=3.0)


def stamp_paper(rng, k=1):
    def u(v):                                                  # 120 dpi units -> pixels
        return round(v * k)
    c = paper(u(W), u(H), (216, 233, 210), rng, 4.0, k)
    guilloche_band(c, u(30), u(330), k=k)
    m, d = mask(u(W), u(H))
    for text, y, size in (("NON-JUDICIAL", 90, 46), ("ONE HUNDRED", 200, 40)):
        f = font(u(size))
        d.text(((u(W) - d.textlength(text, font=f)) / 2, u(y)), text, fill=255, font=f)
    ink(c, as_float(m), (180, 40, 52), 0.9)
    y = body_text(c, rng, u(90), u(420), u(W - 180), title="AGREEMENT", size=u(19), paragraphs=1)
    small_digits(c, u(90), y + u(10), k)
    signature(c, u(580), y + u(110), k=k)
    round_stamp(c, rng, u(240), y + u(140), k=k)
    return finish(c, rng, noise=3.0)


def pure_white(rng):
    """Paper is exactly 255: once crashed the paper detection (">" instead of ">=")."""
    c = paper(W, H, (255, 255, 255), rng, texture=0)
    y = body_text(c, rng, 90, 110, W - 180, title="BANK STATEMENT", paragraphs=1)
    signature(c, 600, y + 100)
    return finish(c, rng, noise=0)


def sideways(rng):
    """Displayed portrait, stored landscape with EXIF orientation 6 (rotate 90 CW)."""
    w, h = 800, 1131
    c = paper(w, h, (246, 245, 241), rng)
    y = body_text(c, rng, 70, 90, w - 140, title="AFFIDAVIT", size=17, paragraphs=1)
    signature(c, 450, y + 90, length=260)
    upright = finish(c, rng)
    return upright.transpose(Image.Transpose.ROTATE_90)       # 90 degrees counter-clockwise


def tiny(rng):
    c = paper(48, 32, (245, 245, 242), rng, texture=0)
    c[8:12, 4:40] *= np.array(BLACK, np.float32) / 255
    c[18:26, 20:28] *= np.array(BLUE, np.float32) / 255
    return finish(c, rng, noise=1.0)


def blank(rng):
    return finish(paper(600, 848, (244, 243, 239), rng, texture=2.0), rng, noise=1.5)


def transparent(rng):
    """RGBA: ink on a fully transparent background (e.g. a cut-out signature block)."""
    w, h = 600, 400
    rgb = np.zeros((h, w, 3), np.float32)
    alpha = np.zeros((h, w), np.float32)
    layers = []
    m, d = mask(w, h)
    f = font(22)
    for i, line in enumerate(wrap(d, BODY[:260], f, w - 80)):
        d.text((40, 40 + i * 32), line, fill=255, font=f)
    layers.append((as_float(m), BLACK))
    m, d = mask(w, h)
    pts = [(300 + 220 * t + 12 * math.sin(14 * math.pi * t),
            300 + 22 * math.sin(5 * math.pi * t) + 9 * math.cos(17 * math.pi * t))
           for t in (i / 399 for i in range(400))]
    d.line(pts, fill=255, width=3, joint="curve")
    layers.append((as_float(m, blur=0.6), BLUE))
    for m, colour in layers:                                   # straight-alpha "over"
        a_new = m + alpha * (1 - m)
        safe = np.where(a_new > 0, a_new, 1)
        rgb = (np.array(colour, np.float32) * m[..., None] + rgb * (alpha * (1 - m))[..., None]) / safe[..., None]
        alpha = a_new
    out = np.dstack([rgb, alpha * 255])
    return Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8), "RGBA")


FIXTURES = [
    # name, builder, seed, save options
    ("deed_white.jpg", deed_white, 1, {"quality": 88}),
    ("certificate_cream.jpg", certificate_cream, 2, {"quality": 85}),
    ("stamp_paper.jpg", stamp_paper, 3, {"quality": 90}),
    ("pure_white.png", pure_white, 4, {}),
    ("sideways_exif.jpg", sideways, 5, {"quality": 88, "exif": "orientation6"}),
    ("tiny.png", tiny, 6, {}),
    ("blank.jpg", blank, 7, {"quality": 85}),
    ("transparent.png", transparent, 8, {}),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, build, seed, opts in FIXTURES:
        im = build(np.random.default_rng(seed))
        path = OUT / name
        if name.endswith(".jpg"):
            kw = {"quality": opts["quality"], "subsampling": 2, "dpi": (DPI, DPI)}
            if opts.get("exif") == "orientation6":
                exif = Image.Exif()
                exif[0x0112] = 6
                kw["exif"] = exif
            im.save(path, "JPEG", **kw)
        else:
            im.save(path, "PNG", dpi=(DPI, DPI), optimize=True)
        print(f"{name:24} {im.width}x{im.height} {im.mode:4} {path.stat().st_size // 1024:5} KB")


if __name__ == "__main__":
    main()
