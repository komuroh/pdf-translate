[日本語](README.md) | [English](README.en.md)

# PDF翻訳（Chrome拡張）

Chromeで開いているPDFを、**ブラウザ内だけで**日本語に翻訳し、元のレイアウトに重ねて表示する拡張機能。
Chrome標準のページ翻訳がPDFに効かない問題への対処。アップロード・APIキー不要。

## 使い方

1. `chrome://extensions` → デベロッパーモード ON → 「パッケージ化されていない拡張機能を読み込む」でこのフォルダを選ぶ
2. PDFタブで拡張アイコンをクリック → 新規タブでビューアが開く
3. 「翻訳元の言語」を選び、「翻訳」を押す（URL欄の変更・ローカルPDFのファイル選択も可）。画面に映っているページだけを翻訳し、スクロールで映ったページも順に翻訳する
4. 「原文を表示」で訳の重ね表示をOFFにできる
5. 言語が混在するPDFは、「翻訳元の言語」で指定した言語の文字だけを翻訳する。言語を変えると、映っているページをその場でやり直す
6. 文字データの無いPDF（スキャン等）は、「翻訳元の言語」がOCR言語を兼ねる（「自動」の場合は最初のOCRページで言語を判定し、複数言語が混在していれば英語）

## 動作の流れ

```
アイコンclick → background.js → viewer.html?src=<PDFのURL>
viewer.js:
  fetch(url) → pdf.js でページ描画(canvas, 幅1000px)
  ├ テキスト層あり: getTextContent() の各itemを翻訳 → 同位置に重ねる
  └ テキスト層なし(itemが3未満): 2倍解像度で描画 → Tesseract.js OCR → 行単位で翻訳 → 重ねる
重ね方: 矩形の外周から背景色を推定して塗り、日本語を中央寄せ。文字は元の行の幅に必ず収まるよう縮小（最小5px）
処理単位: 映っているページだけ（IntersectionObserver）。翻訳する言語は「翻訳元の言語」で指定、それ以外の言語の文字列は訳さない
翻訳: Chrome内蔵 Translator / LanguageDetector API（端末内処理）。文字列ごとに言語判定
```

## ファイル構成

| ファイル | 役割 |
|---|---|
| `manifest.json` | MV3。`<all_urls>`（PDF取得のCORS回避）、wasm用CSP |
| `background.js` | アイコンclickでviewerを開く（1行） |
| `viewer.html` / `viewer.js` | 本体。描画・翻訳・オーバーレイ・OCR |
| `pdf.min.mjs`, `pdf.worker.min.mjs` | pdf.js 4.x（同梱） |
| `tesseract/` | Tesseract.js 5.x の本体・worker・core(lstm, simd-lstm)。言語データは**同梱せず初回DL** |

## 要件・制約

- Chrome 138以降（Translator / LanguageDetector API）
- 翻訳モデルは言語ごとに初回DLが必要。**DLにはユーザー操作(クリック)が要る**ため、`NotAllowedError` のときは「もう一度『翻訳』を押す」運用（1クリックで1言語ぶん進む）
- `xx→ja` が直接無い場合は英語経由（`getFn` 内）
- OCR言語は「翻訳元の言語」で指定（言語データは tesseract.js が jsdelivr から取得しIndexedDBにキャッシュ）
- 価格行（`数字 + Kč/Eur/HUF`）は翻訳しない（メニューPDF用の暫定ルール。不要なら `viewer.js` の該当行を削除）
- ローカル `file://` のPDFは、拡張の詳細で「ファイルURLへのアクセスを許可」が必要
- 回転した文字は位置がずれる。重複言語併記のPDFは日本語も重複する

## 既知の課題・次にやること

- [ ] OCR経路: `corePath` / `workerBlobURL:false` / CSP が拡張ページで通るか
- [ ] 進捗表示・中断、描画済みcanvasの解放（大きなPDF対策。ページ単位の遅延処理は対応済み）
- [ ] 訳文の保存（HTML/PDF出力）

## テスト

自動（ブラウザ不要）: `node tests/check.mjs`（Node 18以降）。下記4つのPDFを取得し、文字データの有無（OCR要否）と、文字断片→段落のまとめ方を確認する。
翻訳・OCR・重ね表示はChrome内蔵APIとTesseractが必要なので、拡張を読み込んで手動で確認する。

| PDF | 見るところ |
|---|---|
| [minibarrailjet.pdf](https://jidelnivozy.cz/menu/doc/minibarrailjet.pdf)（文字データあり・多言語併記） | 翻訳元の言語に指定した言語だけ訳される。価格行は訳されない |
| [bistrorailjet.pdf](https://jidelnivozy.cz/menu/doc/bistrorailjet.pdf)（文字データなし・多言語併記） | OCRが走る。「自動」は英語OCR（言語が混在）。誤認識行は原文のまま |
| [000236482.pdf](https://www.mofa.go.jp/mofaj/files/000236482.pdf)（スキャン想定・約27p） | OCRが走る。スクロールで映ったページだけ処理される |
| [rrde-3a3.0_manual_en.pdf](https://www.als-japan.com/dlc/manual/rrde_manual/rrde-3a3.0_manual_en.pdf)（英語マニュアル） | 段落単位で自然な訳になる。見出しは本文と別。文字が枠に収まる |

## 変更履歴

### v1.4（2026-12-21）
- 実PDFで確認する `tests/check.mjs` を追加。段落化の処理を `blocks.js` に切り出し（動作は変更なし）

### v1.3（2026-12-21）
- 見出しが次の本文と同じ段落にまとまる問題を修正（同じ列の右端に届かない行を段落の終わりとみなす）

### v1.2（2026-12-21）
- 文字データのあるPDFで、断片ごとではなく「行→段落」にまとめて翻訳（文が崩れる問題の修正）。訳文は段落の枠に折り返し、収まるまで縮小
- OCRも段落単位で翻訳
- 言語モデルの取得に失敗した記録を残さないよう修正（クリック後も訳せなかった問題）。「翻訳」押下直後に選択言語のモデルを先に取得

### v1.1（2026-12-21）
- コンセプト変更: 画面に映っているページだけを翻訳（スクロールで追加）、翻訳元の言語を指定してその言語の文字だけ翻訳、文字は元の行の幅に収める。「OCR言語」は「翻訳元の言語」に統合
- 「自動」はOCR言語も自動判定（最初のOCRページで判定、複数言語が混在していれば英語）
- OCR精度の比較用に、PSM・解像度倍率の選択とコンソールへのデバッグ出力を追加（`OCR精度改善メモ.md` 参照）

### v1.0（2026-12-17）
- 初版を公開（MIT）。日本語・英語のREADMEを用意
- OCRは、文書全体に文字データが無い場合だけ実行（表紙や写真だけのページでは走らせない）
- 言語判定に自信が無い短文は、文書の主言語として翻訳
- OCRの低信頼度の単語（写真のノイズ等）を除いて行を再構成。価格行はOCR結果でも翻訳しない
- オーバーレイの文字色を原文から推定、背景色は矩形の外周から推定、文字サイズは単語高さから決定

## 同梱ライブラリの更新

```bash
npm i pdfjs-dist@4 tesseract.js@5 tesseract.js-core@5
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs .
cp node_modules/tesseract.js/dist/{tesseract.min.js,worker.min.js} tesseract/
cp node_modules/tesseract.js-core/tesseract-core-{,simd-}lstm.wasm.js tesseract/
```

## ライセンス

pdf.js（Apache-2.0）、Tesseract.js / tesseract.js-core（Apache-2.0）を同梱。自作部分は MIT（`LICENSE` 参照）。
