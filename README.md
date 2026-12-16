# PDF翻訳（Chrome拡張）

Chromeで開いているPDFを、**ブラウザ内だけで**日本語に翻訳し、元のレイアウトに重ねて表示する拡張機能。
Chrome標準のページ翻訳がPDFに効かない問題への対処。アップロード・APIキー不要。

> 状態: v3。構文チェックのみ実施で、**実機のChromeでは未検証**。まず動作確認から始めること。

## 使い方

1. `chrome://extensions` → デベロッパーモード ON → 「パッケージ化されていない拡張機能を読み込む」でこのフォルダを選ぶ
2. PDFタブで拡張アイコンをクリック → 新規タブでビューアが開く
3. 「翻訳」を押す（URL欄の変更・ローカルPDFのファイル選択も可）
4. 「原文を表示」で訳の重ね表示をOFFにできる
5. 文字データの無いPDF（スキャン等）は、「OCR言語」を合わせてから「翻訳」

## 動作の流れ

```
アイコンclick → background.js → viewer.html?src=<PDFのURL>
viewer.js:
  fetch(url) → pdf.js でページ描画(canvas, 幅1000px)
  ├ テキスト層あり: getTextContent() の各itemを翻訳 → 同位置に重ねる
  └ テキスト層なし(itemが3未満): 2倍解像度で描画 → Tesseract.js OCR → 行単位で翻訳 → 重ねる
重ね方: 元の矩形を最頻色(背景色)で塗り、日本語を中央寄せ。幅超過時は文字を縮小(最小65%)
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
- OCR言語は自動判定せずドロップダウンで指定（言語データは tesseract.js が jsdelivr から取得しIndexedDBにキャッシュ）
- 価格行（`数字 + Kč/Eur/HUF`）は翻訳しない（メニューPDF用の暫定ルール。不要なら `viewer.js` の該当行を削除）
- ローカル `file://` のPDFは、拡張の詳細で「ファイルURLへのアクセスを許可」が必要
- 回転した文字は位置がずれる。重複言語併記のPDFは日本語も重複する

## 既知の課題・次にやること

- [ ] 実機での動作確認（特に下記2つのPDF）
  - 文字データあり・多言語併記: https://jidelnivozy.cz/menu/doc/minibarrailjet.pdf
  - 文字データなし(スキャン想定、言語不明、約27p): https://www.mofa.go.jp/mofaj/files/000236482.pdf
- [ ] OCR経路: `corePath` / `workerBlobURL:false` / CSP が拡張ページで通るか
- [ ] 重複言語併記（cs/en/de）の行を1つに間引く
- [ ] OCR言語の自動判定（OSD）または複数言語指定
- [ ] 長文向けに行を段落へまとめて翻訳（現状は行/item単位で文が切れる）
- [ ] 進捗表示・中断、ページ単位の遅延レンダリング（大きなPDF対策）
- [ ] 訳文の保存（HTML/PDF出力）

## 同梱ライブラリの更新

```bash
npm i pdfjs-dist@4 tesseract.js@5 tesseract.js-core@5
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs .
cp node_modules/tesseract.js/dist/{tesseract.min.js,worker.min.js} tesseract/
cp node_modules/tesseract.js-core/tesseract-core-{,simd-}lstm.wasm.js tesseract/
```

## ライセンス

pdf.js（Apache-2.0）、Tesseract.js / tesseract.js-core（Apache-2.0）を同梱。自作部分は MIT（`LICENSE` 参照）。

## Claude Code向けメモ

- 変更は最小限に。抽象化・ビルド工程は入れない（素のJSのまま）
- `viewer.js` が本体（約110行）。`overlay()` が描画の共通処理、`translate()` が言語判定＋翻訳、`getFn()` が英語経由のフォールバック
- 同梱ライブラリ(`pdf*.mjs`, `tesseract/`)は編集しない。GitHubに置く場合はサイズ(約10MB)に注意（必要なら `.gitignore` して上記コマンドで取得する形にしてもよい）
