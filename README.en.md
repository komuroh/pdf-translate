[日本語](README.md) | **English**

# PDF Translate (Chrome extension)

Translates the PDF open in Chrome into Japanese **entirely inside the browser** and overlays the result on the original layout.
A workaround for Chrome's built-in page translation not working on PDFs. No uploads, no API keys.

## Usage

1. Open `chrome://extensions` → turn on Developer mode → "Load unpacked" and select this folder
2. On a PDF tab, click the extension icon → the viewer opens in a new tab
3. Choose the "翻訳元の言語" (source language) and click "翻訳" (Translate). You can also change the URL field or pick a local PDF file. Only the pages on screen are translated; pages that scroll into view are translated in turn
4. "原文を表示" (Show original) turns the translation overlay off
5. For PDFs mixing several languages, only text in the chosen source language is translated. Changing it redoes the visible pages
6. For PDFs without a text layer (scans, etc.), the source language also sets the OCR language ("auto" detects the language from the first OCR page; English if several languages are mixed)

## How it works

```
icon click → background.js → viewer.html?src=<PDF URL>
viewer.js:
  fetch(url) → render pages with pdf.js (canvas, 1000px wide)
  ├ text layer present: translate each getTextContent() item → overlay at the same position
  └ no text layer (fewer than 3 items): render at 2x → Tesseract.js OCR → translate per line → overlay
Overlay: fill the rectangle with a background color sampled from its surroundings, center the Japanese text; always shrink it to fit the original line width (min 5px)
Scope: only pages currently on screen (IntersectionObserver); strings in other languages than the chosen source are left alone
Translation: Chrome built-in Translator / LanguageDetector APIs (on-device). Language is detected per string
```

## Files

| File | Role |
|---|---|
| `manifest.json` | MV3. `<all_urls>` (bypasses CORS when fetching PDFs), CSP for wasm |
| `background.js` | Opens the viewer on icon click (one line) |
| `viewer.html` / `viewer.js` | Main code: rendering, translation, overlay, OCR |
| `pdf.min.mjs`, `pdf.worker.min.mjs` | pdf.js 4.x (bundled) |
| `tesseract/` | Tesseract.js 5.x main, worker and core (lstm, simd-lstm). Language data is **not bundled**; downloaded on first use |

## Requirements and limitations

- Chrome 138 or later (Translator / LanguageDetector APIs)
- Each language's translation model must be downloaded on first use. **The download needs a user gesture (click)**, so on `NotAllowedError` just click "翻訳" again (each click advances one language)
- If there is no direct `xx→ja` model, it pivots through English (see `getFn`)
- OCR language follows the source-language dropdown (not auto-detected; tesseract.js fetches language data from jsdelivr and caches it in IndexedDB)
- Price lines (`number + Kč/Eur/HUF`) are not translated (a provisional rule for a menu PDF; delete the matching line in `viewer.js` if unwanted)
- Local `file://` PDFs require "Allow access to file URLs" in the extension's details
- Rotated text is misplaced. PDFs that repeat the same text in several languages get duplicated Japanese

## Known issues / TODO

- [ ] OCR path: check that `corePath` / `workerBlobURL:false` / CSP work on an extension page
- [ ] Progress display, cancel, freeing rendered canvases (for large PDFs; per-page lazy processing is done)
- [ ] Save the translation (HTML/PDF export)

## Tests

Automatic (no browser): `node tests/check.mjs` (Node 18+). Fetches the four PDFs below and checks whether each has a text layer (needs OCR or not) and how text fragments are grouped into paragraphs.
Translation, OCR and the overlay need Chrome's built-in APIs and Tesseract, so check those by hand with the extension loaded.

| PDF | What to check |
|---|---|
| [minibarrailjet.pdf](https://jidelnivozy.cz/menu/doc/minibarrailjet.pdf) (text layer, multilingual) | Only the chosen source language is translated; price lines are not |
| [bistrorailjet.pdf](https://jidelnivozy.cz/menu/doc/bistrorailjet.pdf) (no text layer, multilingual) | OCR runs; "auto" OCRs as English (mixed languages); misread lines stay as the original |
| [000236482.pdf](https://www.mofa.go.jp/mofaj/files/000236482.pdf) (assumed scan, ~27 pages) | OCR runs; only pages scrolled into view are processed |
| [rrde-3a3.0_manual_en.pdf](https://www.als-japan.com/dlc/manual/rrde_manual/rrde-3a3.0_manual_en.pdf) (English manual) | Natural paragraph-level translation; headings stay separate; text fits its box |

## Changelog

### v1.4 (2026-12-21)
- Added `tests/check.mjs`, which checks real PDFs. Moved the paragraph-grouping code into `blocks.js` (no behavior change)

### v1.3 (2026-12-21)
- Fixed headings being merged into the following paragraph (a line that does not reach the column's right edge now ends the paragraph)

### v1.2 (2026-12-21)
- For PDFs with a text layer, translate by paragraph (fragments -> lines -> paragraphs) instead of per fragment, fixing garbled translations. The translation wraps inside the paragraph box and shrinks until it fits
- OCR text is also translated per paragraph
- Fixed failed translation-model downloads being cached (translation never recovered after clicking). The selected language's model is now requested right when "翻訳" is clicked

### v1.1 (2026-12-21)
- Concept change: translate only pages on screen (more as you scroll), translate only the chosen source language, fit text to the original line width. The "OCR language" selector is merged into "source language"
- "Auto" also detects the OCR language (from the first OCR page; English if several languages are mixed)
- Added PSM and resolution-scale selectors plus debug output to the console, for comparing OCR accuracy (see `OCR精度改善メモ.md`)

### v1.0 (2026-12-17)
- Initial public release (MIT). Japanese and English READMEs
- OCR now runs only when the whole document has no text layer (not on cover or photo-only pages)
- Low-confidence short strings are translated as the document's main language
- OCR drops low-confidence words (e.g. photo noise) and rebuilds lines from the rest; price lines are never translated, even from OCR
- Overlay: text color estimated from the original, background color sampled from the rectangle's surroundings, font size derived from word height

## Updating the bundled libraries

```bash
npm i pdfjs-dist@4 tesseract.js@5 tesseract.js-core@5
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs .
cp node_modules/tesseract.js/dist/{tesseract.min.js,worker.min.js} tesseract/
cp node_modules/tesseract.js-core/tesseract-core-{,simd-}lstm.wasm.js tesseract/
```

## License

Bundles pdf.js (Apache-2.0) and Tesseract.js / tesseract.js-core (Apache-2.0). Original code is MIT (see `LICENSE`).
