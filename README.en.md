[日本語](README.md) | **English**

# PDF Translate (Chrome extension)

Translates the PDF open in Chrome into Japanese **entirely inside the browser** and overlays the result on the original layout.
A workaround for Chrome's built-in page translation not working on PDFs. No uploads, no API keys.

> Status: v3. Only syntax-checked; **not yet verified in a real Chrome**. Start by testing it.

## Usage

1. Open `chrome://extensions` → turn on Developer mode → "Load unpacked" and select this folder
2. On a PDF tab, click the extension icon → the viewer opens in a new tab
3. Click "翻訳" (Translate). You can also change the URL field or pick a local PDF file
4. "原文を表示" (Show original) turns the translation overlay off
5. For PDFs without a text layer (scans, etc.), set the "OCR language" first, then click "翻訳"

## How it works

```
icon click → background.js → viewer.html?src=<PDF URL>
viewer.js:
  fetch(url) → render pages with pdf.js (canvas, 1000px wide)
  ├ text layer present: translate each getTextContent() item → overlay at the same position
  └ no text layer (fewer than 3 items): render at 2x → Tesseract.js OCR → translate per line → overlay
Overlay: fill the original rectangle with its dominant (background) color, center the Japanese text; shrink on overflow (min 65%)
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
- OCR language is chosen from the dropdown, not auto-detected (tesseract.js fetches language data from jsdelivr and caches it in IndexedDB)
- Price lines (`number + Kč/Eur/HUF`) are not translated (a provisional rule for a menu PDF; delete the matching line in `viewer.js` if unwanted)
- Local `file://` PDFs require "Allow access to file URLs" in the extension's details
- Rotated text is misplaced. PDFs that repeat the same text in several languages get duplicated Japanese

## Known issues / TODO

- [ ] Verify in a real Chrome (especially with the two PDFs below)
  - Text layer, multilingual: https://jidelnivozy.cz/menu/doc/minibarrailjet.pdf
  - No text layer (assumed scan, unknown language, ~27 pages): https://www.mofa.go.jp/mofaj/files/000236482.pdf
- [ ] OCR path: check that `corePath` / `workerBlobURL:false` / CSP work on an extension page
- [ ] Collapse repeated multilingual (cs/en/de) lines into one
- [ ] Auto-detect OCR language (OSD) or allow multiple languages
- [ ] Translate by paragraph for long text (currently per line/item, which splits sentences)
- [ ] Progress display, cancel, per-page lazy rendering (for large PDFs)
- [ ] Save the translation (HTML/PDF export)

## Updating the bundled libraries

```bash
npm i pdfjs-dist@4 tesseract.js@5 tesseract.js-core@5
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs .
cp node_modules/tesseract.js/dist/{tesseract.min.js,worker.min.js} tesseract/
cp node_modules/tesseract.js-core/tesseract-core-{,simd-}lstm.wasm.js tesseract/
```

## License

Bundles pdf.js (Apache-2.0) and Tesseract.js / tesseract.js-core (Apache-2.0). Original code is MIT (see `LICENSE`).
