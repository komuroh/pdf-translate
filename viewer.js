import * as pdfjs from "./pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "pdf.worker.min.mjs";

const $ = id => document.getElementById(id), st = $("st"), out = $("out"), W = 1000;
$("url").value = new URLSearchParams(location.search).get("src") || "";
$("o").onchange = e => out.classList.toggle("orig", e.target.checked);

const PRICE = /\d[\d ,.]*\s*(K\S|EUR|HUF)/i; // 価格行（OCRの Kč→K& 誤認識も許容）
const models = {}, fns = {}, cache = {};
let det, needClick, ocrMode, docLang = "en";

const mk = (a, b) => models[a + b] ??= Translator.create({ sourceLanguage: a, targetLanguage: b,
  monitor: m => m.addEventListener("downloadprogress", e => st.textContent = `${a}→${b} モデルDL ${Math.round(e.loaded * 100)}%`) });

// 直接 xx→ja が無ければ英語経由
async function getFn(src) {
  if (fns[src]) return fns[src];
  if (src === "en" || await Translator.availability({ sourceLanguage: src, targetLanguage: "ja" }) !== "unavailable") {
    const t = await mk(src, "ja"); return fns[src] = s => t.translate(s);
  }
  const a = await mk(src, "en"), b = await mk("en", "ja");
  return fns[src] = async s => b.translate(await a.translate(s));
}

async function translate(s) {
  if (s in cache) return cache[s];
  try {
    const r = (await det.detect(s))[0];
    const src = r && r.confidence > 0.5 && r.detectedLanguage !== "und" ? r.detectedLanguage : docLang; // 自信が低い短文は文書の主言語とみなす
    if (src === "ja") return cache[s] = null;
    return cache[s] = await (await getFn(src))(s);
  } catch (e) {
    if (e.name === "NotAllowedError") needClick = true;
    return null; // ponytail: 翻訳失敗は原文のまま
  }
}

// 矩形内で最多の色 = 背景色
function bgColor(a) {
  const m = {}; let best, bn = 0;
  for (let i = 0; i < a.length; i += 4) {
    const k = (a[i] >> 3) + "," + (a[i + 1] >> 3) + "," + (a[i + 2] >> 3), n = m[k] = (m[k] || 0) + 1;
    if (n > bn) { bn = n; best = [a[i], a[i + 1], a[i + 2]]; }
  }
  return best;
}

let ocr, ocrLang;
async function getOcr(lang) {
  if (ocrLang !== lang) {
    await ocr?.terminate(); ocrLang = lang;
    ocr = await Tesseract.createWorker(lang, 1, { workerPath: chrome.runtime.getURL("tesseract/worker.min.js"),
      corePath: chrome.runtime.getURL("tesseract"), workerBlobURL: false,
      logger: m => st.textContent = `OCR ${m.status} ${Math.round(m.progress * 100)}%` });
  }
  return ocr;
}

// 矩形の外側3pxの画素列（背景色の推定用。内側は文字が多く背景を誤判定する）
function ring(g, c, x, y, w, bh) {
  const ex = Math.max(0, x - 3), ey = Math.max(0, y - 3), ew = Math.min(c.width, x + w + 3) - ex, eh = Math.min(c.height, y + bh + 3) - ey;
  const a = g.getImageData(ex, ey, ew, eh).data, o = [];
  for (let j = 0; j < eh; j++) for (let i = 0; i < ew; i++)
    if (ex + i < x || ex + i >= x + w || ey + j < y || ey + j >= y + bh) { const k = (j * ew + i) * 4; o.push(a[k], a[k + 1], a[k + 2], 255); }
  return o;
}

// 矩形(x,y,w,bh)を背景色で塗り、日本語を中央に重ねる
function overlay(d, g, c, ja, x, y, w, bh, fs) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(Math.ceil(w) + 2, c.width - x); bh = Math.min(Math.ceil(bh), c.height - y);
  if (w <= 0 || bh <= 0) return;
  const px = g.getImageData(x, y, w, bh).data, bg = bgColor(ring(g, c, x, y, w, bh)), lum = .3 * bg[0] + .59 * bg[1] + .11 * bg[2];
  // 文字色 = 背景から十分離れた画素の平均（無ければ白黒）
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 150) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; n++; }
  const fg = n > 5 ? `rgb(${r / n | 0},${gg / n | 0},${b / n | 0})` : lum > 140 ? "#000" : "#fff";
  const e = document.createElement("div"), sp = document.createElement("span");
  e.className = "ov"; sp.textContent = ja; e.append(sp);
  e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${bh}px;background:rgb(${bg});color:${fg};font-size:${fs}px`;
  d.append(e);
  if (sp.offsetWidth > w * 1.15) e.style.fontSize = Math.max(fs * .65, fs * w * 1.15 / sp.offsetWidth) + "px";
}

async function renderPage(pdf, i) {
  const p = await pdf.getPage(i), vp = p.getViewport({ scale: W / p.getViewport({ scale: 1 }).width });
  const d = document.createElement("div"); d.className = "pg";
  d.style.width = vp.width + "px"; d.style.height = vp.height + "px";
  const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; d.append(c); out.append(d);
  const g = c.getContext("2d", { willReadFrequently: true });
  await p.render({ canvasContext: g, viewport: vp }).promise;

  const items = (await p.getTextContent()).items.filter(t => /\p{L}{2,}/u.test(t.str));
  if (ocrMode) { // 文書全体に文字データ無し → OCR（2倍解像度で認識）。表紙や写真だけのページでは走らせない
    const K = 2, big = document.createElement("canvas");
    big.width = c.width * K; big.height = c.height * K;
    await p.render({ canvasContext: big.getContext("2d"), viewport: p.getViewport({ scale: vp.scale * K }) }).promise;
    const { data } = await (await getOcr($("lang").value)).recognize(big);
    for (const l of data.lines) {
      // 信頼度の低い単語（写真のノイズ等）を除いて行を作り直す。文字サイズは単語高さの中央値から決める
      const ws = l.words.filter(w => w.confidence >= 60 && /\p{L}/u.test(w.text)); if (!ws.length) continue;
      const s = ws.map(w => w.text).join(" "); if (!/\p{L}{2,}/u.test(s) || PRICE.test(s)) continue;
      const x0 = Math.min(...ws.map(w => w.bbox.x0)), x1 = Math.max(...ws.map(w => w.bbox.x1));
      const y0 = Math.min(...ws.map(w => w.bbox.y0)), y1 = Math.max(...ws.map(w => w.bbox.y1));
      const hs = ws.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b), h = hs[hs.length >> 1];
      const ja = await translate(s); if (!ja || ja === s) continue;
      overlay(d, g, c, ja, x0 / K, y0 / K, (x1 - x0) / K, (y1 - y0) / K, h / K * .85);
    }
    return;
  }
  for (const it of items) {
    const s = it.str.trim();
    if (PRICE.test(s)) continue; // 価格行は触らない
    const ja = await translate(s); if (!ja || ja === s) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform), h = Math.hypot(t[2], t[3]);
    overlay(d, g, c, ja, t[4], t[5] - h, it.width * vp.scale, h * 1.3, h * .9);
  }
}

async function run(data) {
  if (!("Translator" in self)) return st.textContent = "Chrome 138以降が必要です";
  out.textContent = ""; needClick = false;
  det ??= await LanguageDetector.create();
  const pdf = await pdfjs.getDocument({ data }).promise;
  // 文字データのあるページが2割未満の文書だけOCR。主言語は先頭の文字データから判定
  let withText = 0, sample = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const it = (await (await pdf.getPage(i)).getTextContent()).items.filter(t => /\p{L}{2,}/u.test(t.str));
    if (it.length >= 3) { withText++; if (sample.length < 2000) sample += it.map(t => t.str).join(" ") + " "; }
  }
  ocrMode = withText < pdf.numPages * .2; docLang = "en";
  if (sample) { const r = (await det.detect(sample))[0]; if (r && r.detectedLanguage !== "und") docLang = r.detectedLanguage; }
  for (let i = 1; i <= pdf.numPages; i++) { st.textContent = `${i}/${pdf.numPages}ページ`; await renderPage(pdf, i); }
  st.textContent = needClick ? "言語モデルのDLにクリックが必要です。もう一度「翻訳」を押してください" : "完了";
}

$("go").onclick = async () => {
  try { st.textContent = "取得中…"; run(await (await fetch($("url").value)).arrayBuffer()); }
  catch (e) { st.textContent = "エラー: " + e.message; }
};
$("f").onchange = async e => { try { run(await e.target.files[0].arrayBuffer()); } catch (x) { st.textContent = "エラー: " + x.message; } };
