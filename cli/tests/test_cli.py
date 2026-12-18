"""Tests for the scan-shrink CLI, run on the synthetic fixtures in tests/fixtures."""
import json

import numpy as np
import pytest
from conftest import FIXTURES
from PIL import Image

import scan_shrink as ss

DOCUMENTS = ["deed_white.jpg", "certificate_cream.jpg", "stamp_paper.jpg", "pure_white.png",
             "sideways_exif.jpg", "transparent.png"]
EXPECTED = json.loads((FIXTURES / "expected.json").read_text(encoding="utf-8"))


def test_every_fixture_processes_and_documents_get_smaller(scans, capsys):
    assert ss.main([str(scans)]) == 0
    out = scans / "compressed"
    for f in sorted(scans.glob("*.*")):
        results = list(out.glob(f.stem + ".*"))
        assert results, f"no output for {f.name}"
        if f.name in DOCUMENTS:
            assert results[0].suffix == ".png"
            assert results[0].stat().st_size < f.stat().st_size / 2, f.name
    assert "failed: 0" in capsys.readouterr().out


def test_second_run_skips_finished_files(scans, capsys):
    ss.main([str(scans)])
    capsys.readouterr()
    ss.main([str(scans)])
    assert "already in compressed, skipped" in capsys.readouterr().out


def test_pure_white_paper_does_not_crash(tmp_path):
    stats = {}
    ss.palette_compress(FIXTURES / "pure_white.png", tmp_path / "o.png", stats=stats)
    assert 0.01 < stats["ink_fraction"] < 0.1          # the text is found, the paper is not


def test_blank_page(tmp_path):
    stats = {}
    ss.palette_compress(FIXTURES / "blank.jpg", tmp_path / "o.png", stats=stats)
    assert stats["ink_fraction"] == 0
    with Image.open(tmp_path / "o.png") as im:
        assert im.size == (600, 848)


def test_exif_rotation_is_applied(tmp_path):
    with Image.open(FIXTURES / "sideways_exif.jpg") as raw:
        assert raw.width > raw.height                  # stored on its side
    ss.palette_compress(FIXTURES / "sideways_exif.jpg", tmp_path / "o.png")
    with Image.open(tmp_path / "o.png") as im:
        assert (im.width, im.height) == (800, 1131)    # upright portrait page
        top = np.asarray(im.convert("L"))[60:220]
        assert (top < 128).mean() > 0.005              # title and text are at the top


def test_transparency_becomes_white_paper(tmp_path):
    ss.palette_compress(FIXTURES / "transparent.png", tmp_path / "o.png")
    with Image.open(tmp_path / "o.png") as im:
        rgb = np.asarray(im.convert("RGB"))
    assert tuple(rgb[0, 0]) == (255, 255, 255)
    assert (rgb.min(axis=2) < 100).mean() > 0.01      # the ink survived


def test_blue_signature_stays_blue(tmp_path):
    """The core promise: a small blue signature is not swallowed by black text."""
    ss.palette_compress(FIXTURES / "deed_white.jpg", tmp_path / "o.png")
    with Image.open(tmp_path / "o.png") as im:
        rgb = np.asarray(im.convert("RGB")).astype(int)
    sig = rgb[650:760, 600:900].reshape(-1, 3)        # where tools/make_fixtures.py draws it
    inked = sig[sig.sum(1) < 600]
    assert len(inked) > 500
    blueish = (inked[:, 2] > inked[:, 0] + 40) & (inked[:, 2] > inked[:, 1] + 30)
    assert blueish.mean() > 0.6


def test_bw_is_one_bit(tmp_path):
    ss.palette_compress(FIXTURES / "deed_white.jpg", tmp_path / "o.png", mode="bw")
    raw = (tmp_path / "o.png").read_bytes()
    assert raw[24] == 1                                # IHDR bit depth (oxipng may pick grey or palette)
    with Image.open(tmp_path / "o.png") as im:
        assert sorted(c for _, c in im.convert("L").getcolors()) == [0, 255]


def test_gray_has_no_colour(tmp_path):
    ss.palette_compress(FIXTURES / "deed_white.jpg", tmp_path / "o.png", colors=8, mode="gray")
    with Image.open(tmp_path / "o.png") as im:
        pal = np.array(im.getpalette()[:24]).reshape(-1, 3)
    assert (pal.max(1) - pal.min(1)).max() <= 1


def test_multipage_tiff_is_rejected(tmp_path, capsys):
    pages = [Image.new("RGB", (64, 64), c) for c in ("white", "gray")]
    src = tmp_path / "two_pages.tif"
    pages[0].save(src, save_all=True, append_images=pages[1:])
    with pytest.raises(ValueError, match="2 pages"):
        ss.palette_compress(src, tmp_path / "o.png")
    with pytest.raises(ValueError, match="2 pages"):
        ss.resize_only(src, tmp_path / "o.tif", 0.5)
    assert ss.main([str(src)]) == 1                    # reported, not crashed
    assert "NOT compressed" in capsys.readouterr().out
    assert not list((tmp_path / "compressed").glob("*"))


def test_resize_only_keeps_format_and_jpeg_quality(tmp_path):
    src = FIXTURES / "deed_white.jpg"
    ss.resize_only(src, tmp_path / "o.jpg", 0.5)
    with Image.open(src) as a, Image.open(tmp_path / "o.jpg") as b:
        assert b.format == "JPEG"
        assert b.size == (500, 707)
        assert a.quantization == b.quantization
        assert b.info["dpi"] == (60, 60)


@pytest.mark.parametrize("argv,expected", [
    ([], {"action": "compress", "colors": 16, "mode": "color", "scale": 100}),
    (["gray"], {"action": "compress", "colors": 8, "mode": "gray"}),
    (["50%"], {"action": "resize", "scale": 50}),
    (["50%", "colors=16"], {"action": "compress", "scale": 50, "colors": 16}),
    (["70%", "compress"], {"action": "compress", "scale": 70}),
])
def test_option_semantics(argv, expected):
    opts, _ = ss.parse_args(argv)
    for k, v in expected.items():
        assert opts[k] == v


def test_bad_options_exit():
    for bad in (["colors=1"], ["5%"], ["resize"], ["no-such-file.jpg"]):
        with pytest.raises(SystemExit):
            ss.parse_args(bad)


@pytest.mark.parametrize("name", list(EXPECTED["fixtures"]))
def test_reference_json_is_up_to_date(tmp_path, name):
    """expected.json must match the CLI. If this fails, run tools/reference.py."""
    want = EXPECTED["fixtures"][name]["results"]["default"]
    stats = {}
    ss.palette_compress(FIXTURES / name, tmp_path / "o.png", stats=stats)
    assert (stats["width"], stats["height"], stats["palette_size"]) == \
        (want["width"], want["height"], want["palette_size"])
    assert stats["ink_fraction"] == pytest.approx(want["ink_fraction"], abs=1e-6)
    assert stats["coloured_fraction"] == pytest.approx(want["coloured_fraction"], abs=1e-6)
