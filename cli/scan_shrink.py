"""scan-shrink: make scanned document images much smaller while keeping text,
signatures and stamps legible and in colour.

Run it inside a folder of scans (or give folders/files). Results go into a
"compressed" subfolder next to the originals; originals are never changed.

    scan-shrink                      compress every image in the current folder
    scan-shrink colors=8             keep only 8 colours (smaller, inks may merge)
    scan-shrink gray | bw            grayscale / pure black and white
    scan-shrink 70%                  ONLY reduce resolution to 70% (same format)
    scan-shrink 70% colors=16        reduce resolution AND compress
    scan-shrink D:\\Scans\\Car        work on another folder (or on single files)

How the compression works (palette mode):
  1. Find the paper colour and turn paper (texture, specks, show-through) white.
  2. Split the ink into neutral (black/grey text) and coloured (blue signatures,
     red/purple stamps) by chroma in CIELAB colour space.
  3. Pick a palette for each group separately (k-means), so a small blue
     signature is not swallowed by thousands of black text pixels.
  4. Save an indexed PNG and optimise it losslessly with oxipng.
"""
import io
import os
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

try:
    import oxipng
except ImportError:          # still works without it, files are just a bit larger
    oxipng = None

__version__ = "1.0.0"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".tif", ".tiff", ".bmp", ".webp"}
OUT_DIR = "compressed"
Image.MAX_IMAGE_PIXELS = 400_000_000      # big scans are fine, decompression bombs are not


# --------------------------------------------------------------------------- colour maths
_M = np.array([[0.4124564, 0.3575761, 0.1804375],
               [0.2126729, 0.7151522, 0.0721750],
               [0.0193339, 0.1191920, 0.9503041]])
_WHITE = np.array([0.95047, 1.0, 1.08883])
_D = 6 / 29


def rgb_to_lab(rgb):
    """sRGB in 0..1, shape (n, 3) -> CIELAB (D65)."""
    lin = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    t = (lin @ _M.T) / _WHITE
    f = np.where(t > _D ** 3, np.cbrt(t), t / (3 * _D * _D) + 4 / 29)
    return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], axis=1)


def lab_to_rgb8(lab):
    """CIELAB (n, 3) -> sRGB uint8 (n, 3)."""
    fy = (lab[:, 0] + 16) / 116
    f = np.stack([fy + lab[:, 1] / 500, fy, fy - lab[:, 2] / 200], axis=1)
    t = np.where(f > _D, f ** 3, 3 * _D * _D * (f - 4 / 29)) * _WHITE
    lin = np.clip(t @ np.linalg.inv(_M).T, 0, 1)
    rgb = np.where(lin <= 0.0031308, 12.92 * lin, 1.055 * lin ** (1 / 2.4) - 0.055)
    return np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8)


# --------------------------------------------------------------------------- k-means
def _nearest(x, cents, chunk=200_000):
    """Index of the nearest centre for every row of x (memory-friendly)."""
    out = np.empty(len(x), dtype=np.int32)
    cc = (cents ** 2).sum(1)
    for a in range(0, len(x), chunk):
        xs = x[a:a + chunk]
        out[a:a + chunk] = (cc[None, :] - 2 * xs @ cents.T).argmin(1)
    return out


def kmeans(x, k, seed=0, sample=60_000, iters=30):
    """k-means++ on a sample of x; returns (centres, label of every row of x)."""
    rng = np.random.default_rng(seed)
    x = x.astype(np.float32)
    s = x[rng.choice(len(x), min(len(x), sample), replace=False)]
    k = max(1, min(k, len(np.unique(s, axis=0))))
    cents = [s[rng.integers(len(s))]]
    d2 = ((s - cents[0]) ** 2).sum(1)
    for _ in range(1, k):                                   # k-means++ seeding
        p = d2 / d2.sum() if d2.sum() > 0 else None
        cents.append(s[rng.choice(len(s), p=p)])
        d2 = np.minimum(d2, ((s - cents[-1]) ** 2).sum(1))
    cents = np.array(cents, dtype=np.float32)
    for _ in range(iters):                                  # Lloyd iterations
        lab = _nearest(s, cents)
        new = cents.copy()
        for j in range(k):
            members = s[lab == j]
            if len(members):
                new[j] = members.mean(0)
        if np.allclose(new, cents, atol=1e-3):
            cents = new
            break
        cents = new
    return cents, _nearest(x, cents)


# --------------------------------------------------------------------------- image helpers
def open_image(path):
    im = Image.open(path)
    if getattr(im, "n_frames", 1) > 1:
        raise ValueError(f"has {im.n_frames} pages; only single-page images are supported")
    info = dict(im.info)
    im = ImageOps.exif_transpose(im)          # phone photos: apply the rotation flag
    return im, info


def scaled(im, scale):
    if scale == 1:
        return im
    size = (max(1, round(im.width * scale)), max(1, round(im.height * scale)))
    if im.mode == "1":
        out = im.convert("L").resize(size, Image.LANCZOS)
        return out.point(lambda v: 255 if v >= 128 else 0).convert("1")
    if im.mode == "P":
        im = im.convert("RGBA" if "transparency" in im.info else "RGB")
    elif im.mode not in ("L", "LA", "RGB", "RGBA", "CMYK"):
        im = im.convert("RGB")
    return im.resize(size, Image.LANCZOS)


def save_png(img, dst, dpi):
    """Save PNG, then shrink it losslessly with oxipng when available."""
    kw = {"dpi": dpi} if dpi else {}
    if oxipng is None:
        img.save(dst, format="PNG", optimize=True, **kw)
        return
    buf = io.BytesIO()
    img.save(buf, format="PNG", **kw)
    Path(dst).write_bytes(oxipng.optimize_from_memory(buf.getvalue(), level=6))


# --------------------------------------------------------------------------- palette mode
def prepare(src, scale=1.0):
    """Open, turn upright, put transparency on white and resize: (RGB image, dpi)."""
    im, info = open_image(src)
    dpi = info.get("dpi")
    if im.mode in ("RGBA", "LA", "P", "PA"):        # transparent areas -> white paper
        im = im.convert("RGBA")
        bg = Image.new("RGB", im.size, "white")
        bg.paste(im, mask=im.getchannel("A"))
        im = bg
    img = scaled(im.convert("RGB"), scale)
    if dpi and scale != 1:
        dpi = tuple(d * scale for d in dpi)
    return img, dpi


def palette_compress(src, dst, colors=16, mode="color", scale=1.0, stats=None):
    """Paper -> white, ink -> a small colour-preserving palette, saved as PNG.

    If a dict is passed as stats, it is filled with numbers about the image
    (used by tools/reference.py to check the web app against this reference)."""
    img, dpi = prepare(src, scale)
    out, info = quantise(img, colors, mode)
    if stats is not None:
        stats.update(info)
    save_png(out, dst, dpi)
    return "black and white" if mode == "bw" else f"{info['palette_size']} colours"


def quantise(img, colors=16, mode="color"):
    """The algorithm itself: RGB image -> (palette or 1-bit image, stats)."""
    rgb = np.asarray(img, dtype=np.float32) / 255.0
    hsv = np.asarray(img.convert("HSV"), dtype=np.float32) / 255.0
    v, s = hsv[..., 2], hsv[..., 1]
    paper = v >= np.percentile(v, 50)                 # >= so pure-white paper still counts
    paper_v, paper_s = np.median(v[paper]), np.median(s[paper])
    ink = ((paper_v - v) > 0.16) | ((s - paper_s) > 0.22)
    stats = {"width": img.width, "height": img.height, "ink_fraction": float(ink.mean())}

    if mode == "bw":                                  # 1 bit per pixel
        stats.update(palette_size=2, coloured_fraction=0.0)
        return Image.fromarray(np.where(ink, 0, 255).astype(np.uint8)).convert("1"), stats
    if not ink.any():
        ink[0, 0] = True                              # blank page: keep the maths happy

    lab = rgb_to_lab(rgb[ink])
    coloured = (np.hypot(lab[:, 1], lab[:, 2]) >= 14) if mode == "color" else np.zeros(len(lab), bool)
    stats["coloured_fraction"] = float(coloured.mean())  # share of the ink that is coloured
    n_ink = colors - 1                                # one entry is the white paper
    if not coloured.any():
        n_grey, n_col = n_ink, 0
    elif coloured.all():
        n_grey, n_col = 0, n_ink
    else:
        n_grey = max(1, round(n_ink * 7 / 15))
        n_col = max(1, n_ink - n_grey)
        if n_grey + n_col > n_ink:                    # colors=2: everything goes to grey
            n_grey, n_col, coloured = n_ink, 0, np.zeros(len(lab), bool)

    labels = np.zeros(len(lab), dtype=np.int32)
    palette = [np.array([[255, 255, 255]], dtype=np.uint8)]
    nxt = 1
    if n_grey:
        idx = np.where(~coloured)[0]
        c, l = kmeans(lab[idx][:, :1], n_grey)        # grey levels by lightness only
        labels[idx] = l + nxt
        nxt += len(c)
        palette.append(lab_to_rgb8(np.hstack([c, np.zeros((len(c), 2))])))
    if n_col:
        idx = np.where(coloured)[0]
        c, l = kmeans(lab[idx], n_col)                # coloured inks in full Lab
        labels[idx] = l + nxt
        palette.append(lab_to_rgb8(c))
    palette = np.vstack(palette)

    out_idx = np.zeros(ink.shape, dtype=np.uint8)
    out_idx[ink] = labels
    out = Image.fromarray(out_idx, "P")
    out.putpalette(palette.flatten().tolist())
    stats["palette_size"] = len(palette)
    return out, stats


# --------------------------------------------------------------------------- resize-only mode
def resize_only(src, dst, scale):
    """Only lower the resolution; keep format, colours and (for JPEG) the original quality."""
    src_im = Image.open(src)
    fmt = src_im.format
    if getattr(src_im, "n_frames", 1) > 1:
        raise ValueError(f"has {src_im.n_frames} pages; only single-page images are supported")
    info = dict(src_im.info)
    out = scaled(ImageOps.exif_transpose(src_im), scale)
    kw = {}
    if info.get("dpi"):
        kw["dpi"] = tuple(d * scale for d in info["dpi"])
    if info.get("icc_profile"):
        kw["icc_profile"] = info["icc_profile"]
    if fmt == "JPEG":
        if out.mode not in ("L", "RGB", "CMYK"):
            out = out.convert("RGB")
        kw["optimize"] = True
        if getattr(src_im, "quantization", None):     # same JPEG quality as the original
            from PIL import JpegImagePlugin
            kw["qtables"] = src_im.quantization
            sampling = JpegImagePlugin.get_sampling(src_im)
            if sampling >= 0:
                kw["subsampling"] = sampling
        else:
            kw["quality"] = 85
    elif fmt == "PNG":
        kw["optimize"] = True
    elif fmt == "TIFF":
        kw["compression"] = "tiff_lzw"
    elif fmt == "WEBP":
        kw["quality"] = 85
    out.save(dst, format=fmt, **kw)
    return f"{src_im.width}x{src_im.height} -> {out.width}x{out.height} px"


# --------------------------------------------------------------------------- command line
USAGE = """usage: scan-shrink [folder or files...] [options]

options (any order):
  colors=N      colours to keep, 2-256, white paper included
                (default 16; 8 shades with gray)
  color | gray | bw
                keep colour (default) / grayscale / pure black and white
  NN%           resolution, 10%-100%. On its own it ONLY resizes (same format,
                same quality); with another option it resizes and compresses
  resize | compress
                choose that explicitly
  -h, --help    this help
"""


def parse_args(argv):
    opts = {"colors": None, "mode": "color", "scale": 100, "action": None}
    targets, has_pct, has_other = [], False, False
    for a in argv:
        low = a.lower()
        if low in ("-h", "--help", "/?"):
            print(USAGE)
            sys.exit(0)
        if low in ("-v", "--version"):
            print("scan-shrink", __version__)
            sys.exit(0)
        if low.endswith("%") and low[:-1].isdigit():
            opts["scale"] = int(low[:-1])
            if not 10 <= opts["scale"] <= 100:
                sys.exit(f"ERROR: resolution must be 10%-100% (you typed {a})")
            has_pct = True
        elif low.startswith(("colors=", "colours=")):
            val = low.split("=", 1)[1]
            if not val.isdigit() or not 2 <= int(val) <= 256:
                sys.exit(f"ERROR: colors must be a number from 2 to 256 (you typed {a})")
            opts["colors"] = int(val)
            has_other = True
        elif low in ("color", "colour", "gray", "grey", "bw"):
            opts["mode"] = {"colour": "color", "grey": "gray"}.get(low, low)
            has_other = True
        elif low in ("resize", "compress"):
            opts["action"] = low
        elif Path(a).exists():
            targets.append(Path(a))
        else:
            sys.exit(f"ERROR: '{a}' is not an option or an existing file/folder.\n\n{USAGE}")
    if opts["colors"] is None:                        # default: 16 colours, 8 shades for gray
        opts["colors"] = 8 if opts["mode"] == "gray" else 16
    if opts["action"] is None:
        opts["action"] = "resize" if has_pct and not has_other else "compress"
    if opts["action"] == "resize" and opts["scale"] == 100:
        sys.exit("ERROR: resize needs a percentage below 100%, e.g. 50%")
    return opts, targets or [Path.cwd()]


def collect(targets):
    """(image file, its output folder) pairs; never re-processes our own output folder."""
    jobs = []
    for t in targets:
        files = sorted(p for p in t.iterdir() if p.is_file()) if t.is_dir() else [t]
        for f in files:
            if f.suffix.lower() in IMAGE_EXTS and f.parent.name != OUT_DIR:
                jobs.append(f)
    return jobs


def kb(n):
    return f"{(n + 512) // 1024:,} KB"


def main(argv=None):
    try:
        sys.stdout.reconfigure(errors="replace")      # Bengali file names on any console
    except Exception:
        pass
    opts, targets = parse_args(sys.argv[1:] if argv is None else argv)
    scale = opts["scale"] / 100
    if opts["action"] == "resize":
        print(f"Settings: resolution only, reduced to {opts['scale']}% (format and colours unchanged)")
    else:
        desc = {"color": f"colour, {opts['colors']} colours", "gray": f"grayscale, {opts['colors']} shades",
                "bw": "black and white"}[opts["mode"]]
        print(f"Settings: {desc}"
              + (f", resolution {opts['scale']}%" if opts["scale"] != 100 else ""))
    if scale < 0.5:
        print("NOTE: below 50% small print and stamps can become hard to read - check the results.")

    jobs = collect(targets)
    if not jobs:
        print("No images found (jpg, jpeg, png, tif, tiff, bmp, webp).")
        return 0
    done = kept = skipped = failed = 0
    total_in = total_out = 0
    failures, used = [], set()
    for f in jobs:
        out_dir = f.parent / OUT_DIR
        out_dir.mkdir(exist_ok=True)
        if opts["action"] == "resize":
            out = out_dir / f.name
        else:
            out = out_dir / (f.stem + ".png")
            if out.name.lower() in used:              # scan.jpg and scan.png side by side
                out = out_dir / f"{f.stem}_{f.suffix[1:].lower()}.png"
        used.add(out.name.lower())
        if out.exists() or (out_dir / f.name).exists():
            print(f"-- {f.name}: already in {OUT_DIR}, skipped")
            skipped += 1
            continue
        part = out.with_name(out.name + ".part")
        try:
            if opts["action"] == "resize":
                note = resize_only(f, part, scale)
            else:
                note = palette_compress(f, part, opts["colors"], opts["mode"], scale)
        except Exception as e:                        # one bad file must not stop the rest
            part.unlink(missing_ok=True)
            print(f"!! {f.name}: NOT compressed ({e})")
            failures.append(f.name)
            failed += 1
            continue
        before, after = f.stat().st_size, part.stat().st_size
        if after < before:
            os.replace(part, out)
            print(f"-> {f.name}: {kb(before)} -> {kb(after)} "
                  f"({round((before - after) * 100 / before)}% smaller, {note})")
            done += 1
        else:
            part.unlink()
            shutil.copy2(f, out_dir / f.name)
            after = before
            print(f"-- {f.name}: could not be made smaller, original copied as it is")
            kept += 1
        total_in += before
        total_out += after

    print()
    print(f"Compressed: {done}   copied unchanged: {kept}   already done: {skipped}   failed: {failed}")
    if total_in:
        print(f"Size: {kb(total_in)} -> {kb(total_out)} ({round((total_in - total_out) * 100 / total_in)}% smaller)")
    for name in failures:
        print(f"  not compressed: {name}")
    print(f"Results are in the '{OUT_DIR}' folder. Check them at 100% zoom before deleting any original.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
