# scan-shrink

Make scanned document images much smaller while keeping text, signatures and
stamps legible **and in colour**. Built for legal and official papers: deeds,
certificates, attested copies, ID scans.

Typical results on 200–300 dpi colour scans:

| Scan | Original | scan-shrink | Saving |
|---|---|---|---|
| Certificate on white paper | 459 KB | 145 KB | 68% |
| Same, `colors=8` | 459 KB | 100 KB | 78% |
| Same, `50% colors=16` | 459 KB | 50 KB | 89% |
| Stamp paper (coloured background) | 1,010 KB | 388 KB | 62% |

Originals are never changed. Results go into a `compressed` folder next to them.

## Install (Windows)

1. Install **Python 3.9 or newer** from <https://www.python.org/downloads/>.
   During setup tick **"Add python.exe to PATH"**.
2. Download this repository (green **Code** button → **Download ZIP**) and unzip it.
3. Double-click **`install_windows.bat`**.

   Or, in a terminal inside the unzipped folder: `py -m pip install .`

macOS / Linux: `python3 -m pip install .`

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

## How it works

1. **Finds the paper colour** and turns paper texture, specks and show-through white.
2. **Splits the ink** into neutral (black/grey text) and coloured (blue signatures,
   red and purple stamps) by chroma in CIELAB colour space.
3. **Picks a palette for each group separately** (k-means), so a small blue
   signature is not swallowed by thousands of black text pixels. Standard
   16-colour reducers turn blue ink grey; this one doesn't.
4. **Saves an indexed PNG** and shrinks it losslessly with
   [oxipng](https://github.com/shssoichiro/oxipng).

Also: phone photos are turned upright using their rotation tag, transparent areas
become white, and multi-page TIFFs are skipped (so no page is ever lost).

## Limits

- Coloured stamp paper turns white and a red seal loses its embossed texture.
  Text, signatures and stamps stay legible, but the paper colour is not kept.
- Not for photographs of people or scenery; it is designed for documents.
- Images only. For PDFs, Adobe Acrobat Pro's *Optimize scanned PDF* or ABBYY
  FineReader's MRC compression are good options.

## Licence

MIT. Dependencies: NumPy (BSD), Pillow (MIT-CMU), pyoxipng (MIT).
