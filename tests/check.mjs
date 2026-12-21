// 実PDFを使った検証（ブラウザ不要）: node tests/check.mjs
// 文字データの有無(OCR要否)と、文字断片→段落のまとめ方を確認する。
// 翻訳・OCR・重ね表示はChrome内蔵APIとTesseractが必要なので、README「テスト」の手動確認で見る。
import * as pdfjs from "../pdf.min.mjs";
import { blocksFromItems, needsOcr } from "../blocks.js";
pdfjs.GlobalWorkerOptions.workerSrc = new URL("../pdf.worker.min.mjs", import.meta.url).href;

const CASES = [
  { url: "https://jidelnivozy.cz/menu/doc/minibarrailjet.pdf", ocr: false, note: "文字データあり・多言語併記" },
  { url: "https://jidelnivozy.cz/menu/doc/bistrorailjet.pdf", ocr: true, note: "文字データなし(画像)・多言語併記" },
  { url: "https://www.mofa.go.jp/mofaj/files/000236482.pdf", ocr: true, note: "文字データなし(スキャン想定)" },
  { url: "https://www.als-japan.com/dlc/manual/rrde_manual/rrde-3a3.0_manual_en.pdf", ocr: false, note: "文字データあり・英語マニュアル", page: 4,
    // 本文は1つの段落にまとまり、見出しは本文と別になること
    check: (blocks, fail) => {
      const body = blocks.find(b => b.s.startsWith("RRDE-3A is a miniature"));
      if (!body) return fail("冒頭の本文段落が見つからない");
      if (body.n < 3) fail(`本文が3行以上にまとまっていない (n=${body.n})`);
      if (/^1-1/.test(body.s)) fail("見出し 1-1 が本文に混ざっている");
      if (!blocks.some(b => /^1-1 Introduction$/.test(b.s))) fail("見出し 1-1 Introduction が単独の段落になっていない");
    } },
];

let bad = 0;
for (const c of CASES) {
  const fails = [], fail = m => fails.push(m);
  try {
    const res = await fetch(c.url); if (!res.ok) throw new Error("HTTP " + res.status);
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()), useSystemFonts: true }).promise;
    const n = Math.min(pdf.numPages, 8), first = [];
    for (let i = 1; i <= n; i++) first.push((await (await pdf.getPage(i)).getTextContent()).items);
    const ocr = needsOcr(first);
    if (ocr !== c.ocr) fail(`OCR要否が想定と違う (実際=${ocr}, 想定=${c.ocr})`);
    let blocks = [];
    if (!ocr) {
      // 指定ページ(既定1)で段落化を確認（幅1000pxに合わせた表示行列。先頭8ページ内）
      const pn = c.page ?? 1, p = await pdf.getPage(pn), s = 1000 / p.getViewport({ scale: 1 }).width, vp = p.getViewport({ scale: s });
      blocks = blocksFromItems(first[pn - 1], vp);
      if (!blocks.length) fail(`${pn}ページ目から段落が取れない`);
      for (const b of blocks) {
        if (!(b.w > 0 && b.h > 0 && b.fs > 0)) fail(`不正な枠: ${JSON.stringify(b)}`);
        if (b.x < -1 || b.y < -1 || b.x + b.w > vp.width + 2 || b.y + b.h > vp.height + 2) fail(`ページ外にはみ出す枠: ${b.s.slice(0, 30)}`);
      }
    }
    c.check?.(blocks, fail);
    console.log(`${fails.length ? "NG" : "OK"}  ${c.note}  pages=${pdf.numPages} ocr=${ocr} blocks=${blocks.length}\n    ${c.url}`);
    for (const f of fails) console.log("    - " + f);
  } catch (e) { fail("実行エラー: " + e.message); console.log(`NG  ${c.note}\n    ${c.url}\n    - ${fails.at(-1)}`); }
  bad += fails.length;
}
console.log(bad ? `\n失敗 ${bad} 件` : "\nすべてOK");
process.exit(bad ? 1 : 0);
