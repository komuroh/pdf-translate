import * as pdfjs from "./pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "pdf.worker.min.mjs";

const $ = id => document.getElementById(id), st = $("st"), out = $("out"), W = 1000;
const OCR = { auto: "eng", en: "eng", cs: "ces", de: "deu", fr: "fra", es: "spa", ru: "rus", zh: "chi_sim", "zh-Hant": "chi_tra", ko: "kor" };
const PRICE = /\d[\d ,.]*\s*(K\S|EUR|HUF)/i; // 価格行（OCRの Kč→K& 誤認識も許容）
const LETTERS = /\p{L}{2,}/u;
$("url").value = new URLSearchParams(location.search).get("src") || "";
$("o").onchange = e => out.classList.toggle("orig", e.target.checked);

const models = {}, fns = {}, cache = {}, vis = new Set();
let det, needClick, docOcr, pdf, pages = [], ocrMode, tok = 0, busy = false, curUrl = "";

// 失敗(NotAllowedError等)した Promise をキャッシュに残さない。残すと、後でクリックしても二度と翻訳できない
const mk = (a, b) => models[a + b] ??= Translator.create({ sourceLanguage: a, targetLanguage: b,
  monitor: m => m.addEventListener("downloadprogress", e => st.textContent = `${a}→${b} モデルDL ${Math.round(e.loaded * 100)}%`) })
  .catch(e => { delete models[a + b]; throw e; });

// 直接 xx→ja が無ければ英語経由
async function getFn(src) {
  if (fns[src]) return fns[src];
  if (src === "en" || await Translator.availability({ sourceLanguage: src, targetLanguage: "ja" }) !== "unavailable") {
    const t = await mk(src, "ja"); return fns[src] = s => t.translate(s);
  }
  const a = await mk(src, "en"), b = await mk("en", "ja");
  return fns[src] = async s => b.translate(await a.translate(s));
}

// want: 翻訳する言語（"auto" なら文字列ごとに判定）。それ以外の言語の文字列は訳さない
const same = (a, b) => a === b || (a.startsWith("zh") && b.startsWith("zh"));
async function translate(s, want) {
  const key = want + "\n" + s;
  if (key in cache) return cache[key];
  try {
    const rs = await det.detect(s); let src;
    if (want === "auto") {
      const r = rs[0]; if (!r || r.confidence <= .5 || r.detectedLanguage === "und") return cache[key] = null;
      src = r.detectedLanguage;
    } else {
      const r = rs.find(r => same(r.detectedLanguage, want)); if (!r || r.confidence < .3) return cache[key] = null;
      src = want;
    }
    if (src === "ja") return cache[key] = null;
    return cache[key] = await (await getFn(src))(s);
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

// 矩形の外側3pxの画素列（背景色の推定用。内側は文字が多く背景を誤判定する）
function ring(g, c, x, y, w, bh) {
  const ex = Math.max(0, x - 3), ey = Math.max(0, y - 3), ew = Math.min(c.width, x + w + 3) - ex, eh = Math.min(c.height, y + bh + 3) - ey;
  const a = g.getImageData(ex, ey, ew, eh).data, o = [];
  for (let j = 0; j < eh; j++) for (let i = 0; i < ew; i++)
    if (ex + i < x || ex + i >= x + w || ey + j < y || ey + j >= y + bh) { const k = (j * ew + i) * 4; o.push(a[k], a[k + 1], a[k + 2], 255); }
  return o;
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

// ブロック(x,y,w,bh)を背景色で塗り、日本語を折り返して重ねる。文字は元の枠(幅・高さ)に収まるまで縮小
function overlay(d, g, c, ja, x, y, w, bh, fs, n) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.min(Math.ceil(w) + 2, c.width - x); bh = Math.min(Math.ceil(bh), c.height - y);
  if (w <= 0 || bh <= 0) return;
  const px = g.getImageData(x, y, w, bh).data, bg = bgColor(ring(g, c, x, y, w, bh)), lum = .3 * bg[0] + .59 * bg[1] + .11 * bg[2];
  // 文字色 = 背景から十分離れた画素の平均（無ければ白黒）
  let r = 0, gg = 0, b = 0, k = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 150) { r += px[i]; gg += px[i + 1]; b += px[i + 2]; k++; }
  const fg = k > 5 ? `rgb(${r / k | 0},${gg / k | 0},${b / k | 0})` : lum > 140 ? "#000" : "#fff";
  const e = document.createElement("div"), sp = document.createElement("span");
  e.className = "ov"; sp.textContent = ja; sp.style.textAlign = n > 1 ? "left" : "center"; e.append(sp);
  e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${bh}px;background:rgb(${bg});color:${fg};font-size:${fs}px`;
  d.append(e);
  for (let f = fs; sp.offsetHeight > bh + 1 && f > 5;) e.style.fontSize = (f -= .5) + "px";
}

// pdf.jsの文字断片(item)を 行 → 段落 にまとめる。断片ごとに訳すと意味が崩れるため、段落単位で翻訳する
function blocksFromItems(items, vp) {
  const lines = [], pars = [];
  for (const it of items) {
    if (!it.str) continue;
    const t = pdfjs.Util.transform(vp.transform, it.transform), h = Math.hypot(t[2], t[3]), x = t[4], y = t[5], w = it.width * vp.scale;
    if (!(h > 0)) continue;
    const L = lines.slice(-20).reverse().find(l => Math.abs(y - l.y) < .4 * l.h && x - l.x1 > -.5 * l.h && x - l.x1 < 2 * l.h && Math.abs(h - l.h) < .3 * l.h);
    if (L) { L.s += (x - L.x1 > .15 * L.h && !/\s$/.test(L.s) && !/^\s/.test(it.str) ? " " : "") + it.str; L.x1 = x + w; }
    else lines.push({ s: it.str, x0: x, x1: x + w, y, h });
  }
  // 同じ列(左端が近い行)の右端。これに届かない行は段落の最後（見出し・短い行）とみなす
  const right = q => q.R ??= Math.max(...lines.filter(m => Math.abs(m.x0 - q.x0) < 3 * q.h).map(m => m.x1));
  for (const l of lines) {
    if (!l.s.trim()) continue;
    // 直前の行と同じ段落: 行間が詰まっている・同じ大きさ・左揃え(または中央揃え)・前の行が右端近くまで届いている
    const P = pars.slice(-8).reverse().find(p => { const q = p.last, dy = l.y - q.y;
      return dy > .5 * l.h && dy < 1.6 * l.h && Math.abs(l.h - q.h) < .25 * l.h &&
        ((l.x0 > p.x0 - 1.5 * l.h && l.x0 < p.x0 + 3 * l.h && q.x1 > right(q) - 8 * l.h) ||
         Math.abs((l.x0 + l.x1) / 2 - (p.x0 + p.x1) / 2) < 1.5 * l.h); });
    if (P) { P.s += (/\S-$/.test(P.s) ? "" : " ") + l.s.trim(); P.x0 = Math.min(P.x0, l.x0); P.x1 = Math.max(P.x1, l.x1); P.last = l; P.n++; }
    else pars.push({ s: l.s.trim(), x0: l.x0, x1: l.x1, top: l.y - l.h, last: l, fs: l.h, n: 1 });
  }
  return pars.map(p => ({ s: p.s.replace(/\s+/g, " "), x: p.x0, y: p.top, w: p.x1 - p.x0, h: p.last.y - p.top + .3 * p.last.h, fs: p.fs, n: p.n }));
}

// 2倍(K)解像度でページを描画してOCR
async function runOcr(pg, i, lang, K) {
  const { p, vp, c } = pg, big = document.createElement("canvas"); big.width = c.width * K; big.height = c.height * K;
  await p.render({ canvasContext: big.getContext("2d"), viewport: p.getViewport({ scale: vp.scale * K }) }).promise;
  const wk = await getOcr(lang), dpi = Math.round(big.width / (p.getViewport({ scale: 1 }).width / 72));
  await wk.setParameters({ tessedit_pageseg_mode: $("psm").value, preserve_interword_spaces: "1", user_defined_dpi: String(dpi) });
  const { data } = await wk.recognize(big);
  const lc = data.lines.map(l => l.confidence), mean = lc.length ? Math.round(lc.reduce((a, b) => a + b) / lc.length) : 0;
  console.log(`[OCR p${i}] lang=${lang} psm=${$("psm").value} K=${K} dpi=${dpi} lines=${lc.length} meanConf=${mean}\n` + data.text);
  return data;
}

// 英語でOCRした行の言語を判定し、7割以上を占める言語があればそのOCR言語、混在なら英語
async function guessOcr(data) {
  const tally = {}; let tot = 0;
  for (const l of data.lines) {
    const s = l.text.trim(); if (l.confidence < 40 || !LETTERS.test(s)) continue;
    const r = (await det.detect(s))[0], code = r && r.confidence > .5 && OCR[r.detectedLanguage];
    if (code) { tally[code] = (tally[code] || 0) + s.length; tot += s.length; }
  }
  const [top, n] = Object.entries(tally).sort((a, b) => b[1] - a[1])[0] || [];
  return top && n >= tot * .7 ? top : "eng";
}

// 1ページ分: 初回だけ描画し、指定言語の文字列を翻訳してオーバーレイ
async function renderPage(pg, i) {
  const want = $("src").value, d = pg.d;
  d.querySelectorAll(".ov").forEach(e => e.remove());
  if (!pg.c) {
    pg.p = await pg.pdf.getPage(i); pg.vp = pg.p.getViewport({ scale: W / pg.p.getViewport({ scale: 1 }).width });
    const c = pg.c = document.createElement("canvas"); c.width = pg.vp.width; c.height = pg.vp.height;
    d.style.width = pg.vp.width + "px"; d.style.height = pg.vp.height + "px"; d.prepend(c);
    pg.g = c.getContext("2d", { willReadFrequently: true });
    await pg.p.render({ canvasContext: pg.g, viewport: pg.vp }).promise;
  }
  const { p, vp, c, g } = pg;
  if (ocrMode) { // 文書全体に文字データ無し → OCR。OCR言語は「翻訳元の言語」。自動なら最初のページで文書の言語を判定
    const K = +$("k").value; let lang = OCR[want], pre;
    if (want === "auto") {
      if (!docOcr) { pre = await runOcr(pg, i, "eng", K); docOcr = await guessOcr(pre); st.textContent = `OCR言語を判定: ${docOcr}`; }
      lang = docOcr;
    }
    const key = lang + $("psm").value + K;
    if (pg.ocrKey !== key) {
      const data = pre && lang === "eng" ? pre : await runOcr(pg, i, lang, K);
      // 信頼度の低い単語（写真のノイズ等）を除いて段落を作り直す。文字サイズは単語高さの中央値から決める
      pg.blocks = (data.paragraphs ?? data.lines.map(l => ({ lines: [l] }))).map(pa => {
        const ls = pa.lines.map(l => l.words.filter(w => w.confidence >= 40 && /\p{L}/u.test(w.text))).filter(ws => ws.length); if (!ls.length) return;
        const ws = ls.flat(), s = ls.map(l => l.map(w => w.text).join(" ")).join(" "); if (!LETTERS.test(s)) return;
        const x0 = Math.min(...ws.map(w => w.bbox.x0)), x1 = Math.max(...ws.map(w => w.bbox.x1));
        const y0 = Math.min(...ws.map(w => w.bbox.y0)), y1 = Math.max(...ws.map(w => w.bbox.y1));
        const hs = ws.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
        return { s, x: x0 / K, y: y0 / K, w: (x1 - x0) / K, h: (y1 - y0) / K, fs: hs[hs.length >> 1] / K * .9, n: ls.length };
      }).filter(Boolean);
      pg.ocrKey = key;
    }
  }
  for (const b of ocrMode ? pg.blocks : blocksFromItems((await p.getTextContent()).items, vp)) {
    if (!LETTERS.test(b.s) || PRICE.test(b.s)) continue;
    const ja = await translate(b.s, want); if (!ja || ja === b.s) continue;
    overlay(d, g, c, ja, b.x, b.y, b.w, b.h, b.fs, b.n);
  }
  pg.done = want;
}

// 画面に映っているページだけを、手前から順に処理する（スクロールで増えたページも拾う）
async function pump() {
  if (busy) return; busy = true; const my = tok;
  try {
    while (my === tok) {
      const want = $("src").value, i = [...vis].sort((a, b) => a - b).find(i => pages[i].done !== want);
      if (i === undefined) break;
      st.textContent = `${i}/${pages.length - 1}ページを処理中`;
      try { await renderPage(pages[i], i); } catch (e) { pages[i].done = want; st.textContent = "エラー: " + e.message; }
    }
  } finally {
    busy = false;
    if (my !== tok) pump();
    else if (!vis.size || !st.textContent.startsWith("エラー")) st.textContent = needClick ? "言語モデルのDLにクリックが必要です。もう一度「翻訳」を押してください" : "完了";
  }
}

const io = new IntersectionObserver(es => {
  for (const e of es) e.isIntersecting ? vis.add(+e.target.dataset.i) : vis.delete(+e.target.dataset.i);
  pump();
}, { rootMargin: "100px" });

// 訳を消して、映っているページを現在の設定でやり直す
function reset() {
  needClick = false;
  for (const pg of pages) if (pg) { pg.done = null; pg.d.querySelectorAll(".ov").forEach(e => e.remove()); }
  pump();
}
$("src").onchange = reset;

async function load(data, url) {
  if (!("Translator" in self)) return st.textContent = "Chrome 138以降が必要です";
  tok++; docOcr = null; vis.clear(); io.disconnect(); out.textContent = ""; needClick = false; curUrl = url;
  det ??= await LanguageDetector.create();
  pdf = await pdfjs.getDocument({ data }).promise;
  // 先頭8ページに文字データが無い文書だけOCR
  let withText = 0; const n = Math.min(pdf.numPages, 8);
  for (let i = 1; i <= n; i++)
    if ((await (await pdf.getPage(i)).getTextContent()).items.filter(t => LETTERS.test(t.str)).length >= 3) withText++;
  ocrMode = withText < n * .2;
  // 全ページ分の枠だけ先に作る（高さは1ページ目基準。描画時に実寸へ更新）。ponytail: 描画済みcanvasは解放しない
  const v = (await pdf.getPage(1)).getViewport({ scale: 1 }); pages = [null];
  for (let i = 1; i <= pdf.numPages; i++) {
    const d = document.createElement("div"); d.className = "pg"; d.dataset.i = i;
    d.style.width = W + "px"; d.style.height = W * v.height / v.width + "px"; out.append(d);
    pages.push({ d, pdf, done: null }); io.observe(d);
  }
}

$("go").onclick = async () => {
  const url = $("url").value;
  // モデルDLにはクリック直後の操作が要る。PDF取得で時間が空く前に、選択言語のモデルを先に用意する
  if ("Translator" in self) getFn($("src").value === "auto" ? "en" : $("src").value).catch(() => {});
  try {
    if (pdf && url === curUrl) return reset(); // 同じPDFなら再取得せず、訳だけやり直す（モデルDLのクリック用）
    st.textContent = "取得中…"; await load(await (await fetch(url)).arrayBuffer(), url);
  } catch (e) { st.textContent = "エラー: " + e.message; }
};
$("f").onchange = async e => {
  try { const f = e.target.files[0]; await load(await f.arrayBuffer(), "file:" + f.name); }
  catch (x) { st.textContent = "エラー: " + x.message; }
};
