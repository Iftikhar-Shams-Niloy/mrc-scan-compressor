# MRC Scan Compressor

Make scanned documents much smaller while text, signatures and stamps stay
readable **and in colour**. Built for deeds, certificates, attested copies and ID
scans that are too big to email or upload.

### [Open the app →](https://iftikhar-shams-niloy.github.io/mrc-scan-compressor/)

**Your images never leave your device.** The app is a single web page that runs
on your phone or computer. There is no server, no account and no analytics, and
after the first visit it works offline.

![The same crop of a test page before and after: 277 KB as a JPEG, 10 KB after compressing with 8 colours at 45% resolution. The text, the purple stamp and the blue signature are all still readable; the green paper has turned white and the smallest print is slightly rough at the edges.](docs/images/before-after.png)

<sub>A synthetic test page compressed with 8 colours at 45% resolution; the result is enlarged to the original's size. Made by `tools/make_readme_image.py`.</sub>

Typical results on 200–300 dpi colour scans:

| Scan                              | Original | Compressed | Saving |
| --------------------------------- | -------- | ---------- | ------ |
| Certificate on white paper        | 459 KB   | 145 KB     | 68%    |
| Same, 8 colours                   | 459 KB   | 100 KB     | 78%    |
| Same, 50% resolution, 16 colours  | 459 KB   | 50 KB      | 89%    |
| Stamp paper (coloured background) | 1,010 KB | 388 KB     | 62%    |

Your originals are never changed. The app is in English and বাংলা.

## Install it

You don't have to install anything: the link above works in any modern browser.
Installing adds an icon and lets the app open without the internet.

**Android (Chrome).** Open the app, tap **⋮ → Install app** (or **Add to Home
screen**). After that, **MRC Scan** also appears when you **Share**
pictures from Gallery or Files: share your scans to it and they are compressed
straight away.

**iPhone and iPad (Safari).** Open the app, tap **Share → Add to Home Screen**.
When you save a result, the share sheet opens: choose **Save Image** for Photos
or **Save to Files**. (iOS does not let web apps appear in the share sheet, so
open the app and choose your images there.)

**Windows, macOS, Linux (Chrome or Edge).** Click the **Install app** button in
the app or the install icon in the address bar. On a computer you can also use
**Choose folder**: every scan in it is compressed into a `compressed` folder
inside it.

**Windows, command line.** For big batches there is also `scan-shrink.exe`; see
[Command-line tool](#command-line-tool).

## Use

1. Drop scans on the page, or tap **Choose images**.
2. Each file is compressed in turn. Tap **Compare** to check it at 100%, and tap
   the picture to switch between the result and the original.
3. **Save** one file, or **Save all** (a ZIP on computers and Android, the share
   sheet on iPhone).

**Check results at 100% before deleting an original.**

## Settings

| Setting                    | What it does                                                                                                                                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Resolution**             | 10–100% with the slider, or tap 100, 90, 80, 70, 60 or 50%. Default **100%**. Below 35%, small print and stamps can become hard to read.                                                                                                       |
| **Only reduce resolution** | Shrinks the width and height only: same file type, same JPEG quality, every colour kept. Needs a resolution below 100%; Look and Colours are not used.                                                                                         |
| **Look**                   | **Colour** (default), **Grayscale** or **Black & white**. Black & white is the smallest, but stamps and seals lose their colour.                                                                                                               |
| **Colours**                | 2–64 colours, white paper included. Default **16**. Fewer colours make smaller files, but similar inks merge (at 8, a purple stamp may turn blue) and faint stamp text can turn grey. In Grayscale this becomes **Shades of grey**, default 8. |

Settings are remembered on your device. Results are PNG files, except with
_Only reduce resolution_, which keeps the original type.

## How it works

1. **Finds the paper colour** and turns paper texture, specks and show-through white.
2. **Splits the ink** into neutral (black and grey text) and coloured (blue
   signatures, red and purple stamps) by chroma in the CIELAB colour space.
3. **Picks a palette for each group separately** (k-means), so a small blue
   signature is not swallowed by thousands of black text pixels. Ordinary
   16-colour reducers turn blue ink grey; this one doesn't.
4. **Saves an indexed PNG** and shrinks it further, losslessly, with
   [oxipng](https://github.com/shssoichiro/oxipng).

Phone photos are turned upright using their rotation tag, and transparent
areas become white.

In the browser the work happens in a background thread, one file at a time.
oxipng and MozJPEG run as WebAssembly. The web app and the command-line tool
produce the same results: automated tests compare them on a set of synthetic
test pages.

## Limits

- Coloured stamp paper turns white, and a red seal loses its embossed texture.
  Text, signatures and stamps stay readable, but the paper colour is not kept.
- Not for photographs of people or scenery; it is designed for documents.
- Images only (JPG, PNG, WEBP, BMP, and HEIC in Safari). For TIFF files use the
  command-line tool. For PDFs, Adobe Acrobat Pro's _Optimize scanned PDF_ or
  ABBYY FineReader's MRC compression are good options.
- Very large images (over about 50 megapixels) can run out of memory on a phone.

## Command-line tool

The same compressor as a command, for batch work: `scan-shrink`. It also reads
TIFF files.

- **Windows, no Python:** download `scan-shrink.exe` from the
  [latest release](https://github.com/Iftikhar-Shams-Niloy/mrc-scan-compressor/releases/latest).
  It is not code-signed, so Windows SmartScreen may warn you the first time:
  click **More info → Run anyway**.
- **With Python 3.9+:** `python -m pip install ./cli` in this repository.

Then run `scan-shrink` in a folder of scans. Options and examples are in
[cli/README.md](cli/README.md).

## Contributing

Fork the repository, branch from `dev` and open a pull request into `dev`. Only
the maintainer approves and merges. [CONTRIBUTING.md](CONTRIBUTING.md) has the steps.

| Folder            | What's in it                                                                                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web/`            | The app: Vite and TypeScript, no framework. `web/src/core/` is the algorithm and has no browser dependencies.                                                               |
| `cli/`            | The Python command-line tool. It is the reference implementation of the algorithm.                                                                                          |
| `tests/fixtures/` | Synthetic test pages and `expected.json`, the CLI's results on them.                                                                                                        |
| `tools/`          | Scripts that make the test pages (`make_fixtures.py`), the expected results (`reference.py`), the app icons (`make_icons.py`) and the image above (`make_readme_image.py`). |

Web app (Node 22 or newer):

```
cd web
npm ci
npm run dev        # local server with hot reload
npm test           # unit tests and parity tests against the CLI's results
npm run lint       # ESLint and Prettier
npm run build      # type check and production build into web/dist
```

Command-line tool:

```
python -m pip install ./cli pytest
python -m pytest cli/tests
```

If you change the algorithm in `cli/scan_shrink.py`, run `python tools/reference.py`
and port the change to `web/src/core/` until the parity tests pass.

**Never commit real scans**, not even your own. `.gitignore` blocks images
outside `tests/fixtures/`, `web/public/` and `docs/images/`, and every test image
is generated by `tools/make_fixtures.py`.

Pushing changes in `web/` to `main` deploys the app to GitHub Pages. Pushing a
tag such as `v1.0.0` builds `scan-shrink.exe` and attaches it to a GitHub release.

## Licence

[MIT](LICENSE).

The web app uses [fflate](https://github.com/101arrowz/fflate) (MIT),
[jSquash](https://github.com/jamsinclair/jSquash) (Apache-2.0), which packages
oxipng (MIT) and MozJPEG (IJG and BSD licences), and
[Workbox](https://github.com/GoogleChrome/workbox) (MIT). It is built with
[Vite](https://vite.dev) (MIT) and [vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa) (MIT).
The command-line tool uses [NumPy](https://numpy.org) (BSD), [Pillow](https://python-pillow.org)
(MIT-CMU) and [pyoxipng](https://github.com/nfrasser/pyoxipng) (MIT).
