# scan-shrink (command line)

Make scanned document images much smaller while keeping text, signatures and
stamps legible **and in colour**. Built for legal and official papers: deeds,
certificates, attested copies, ID scans.

This is the command-line version, for batch work and power users. Most people
should use the [web app](../README.md) instead: it does the same thing in the
browser, with nothing to install.

Originals are never changed. Results go into a `compressed` folder next to them.

## Install

### Windows, no Python needed

Download `scan-shrink.exe` from the
[latest release](https://github.com/Iftikhar-Shams-Niloy/mrc-scan-compressor/releases/latest),
put it in a folder of scans (or anywhere on your `PATH`) and run it.

The exe is not code-signed, so Windows SmartScreen may warn you the first time.
Click **More info → Run anyway**.

### Windows, with Python

1. Install **Python 3.9 or newer** from <https://www.python.org/downloads/>.
   During setup tick **"Add python.exe to PATH"**.
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Open the `cli` folder and double-click **`install_windows.bat`**.

   Or, in a terminal in the repository folder: `py -m pip install ./cli`

### macOS / Linux

```
python3 -m pip install ./cli
```

## Use

1. Open the folder with your scans in File Explorer.
2. Click the address bar, type `cmd`, press **Enter**.
3. Type:

```
scan-shrink
```

Every JPG, PNG, TIF, BMP and WEBP in the folder is compressed into
`compressed\<name>.png`. Run it again after adding files; finished files are skipped.

If Windows says `'scan-shrink' is not recognized`, use `py -m scan_shrink` instead.

### Options (any order)

| Option | What it does |
|---|---|
| `colors=N` | Colours to keep, 2–256, white paper included. Default **16**. Fewer = smaller, but similar inks merge (at 8, a purple stamp may turn blue). |
| `gray` | Grayscale (default 8 shades). |
| `bw` | Pure black and white, the smallest. Stamps and seals lose their colour. |
| `70%` **on its own** | **Resize only**: width and height to 70%, same format, same JPEG quality, colours untouched. |
| `70%` with another option | Resize **and** compress, e.g. `scan-shrink 70% colors=16`. |
| `resize` / `compress` | Choose the mode explicitly. |
| a folder or file path | Work there instead of the current folder, e.g. `scan-shrink "D:\Scans\Car"`. |

Examples:

```
scan-shrink colors=8
scan-shrink 50%
scan-shrink 60% colors=24
scan-shrink bw
```

Below about 50% resolution, small print and stamps can become hard to read.
**Always check results at 100% zoom before deleting an original.**

## Development

```
pip install ./cli pytest
pytest cli/tests
```

The CLI is the reference implementation of the algorithm. The web app's tests
compare its output against `tests/fixtures/expected.json`, which
`tools/reference.py` produces from this code. If you change the algorithm here,
regenerate it:

```
python tools/make_fixtures.py     # only if the fixture generator changed
python tools/reference.py
```

## Licence

MIT. Dependencies: NumPy (BSD), Pillow (MIT-CMU), pyoxipng (MIT).
