// 画面に依存しない純粋な処理（viewer.js と tests/check.mjs から使う）
export const LETTERS = /\p{L}{2,}/u;

// pdf.js の Util.transform と同じ行列の積
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

// 先頭ページ群のitem一覧から、OCRが必要か（文字データのあるページが2割未満か）
export const needsOcr = pages => pages.filter(its => its.filter(t => LETTERS.test(t.str)).length >= 3).length < pages.length * .2;

// pdf.jsの文字断片(item)を 行 → 段落 にまとめる。断片ごとに訳すと意味が崩れるため、段落単位で翻訳する
export function blocksFromItems(items, vp) {
  const lines = [], pars = [];
  for (const it of items) {
    if (!it.str) continue;
    const t = mul(vp.transform, it.transform), h = Math.hypot(t[2], t[3]), x = t[4], y = t[5], w = it.width * vp.scale;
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
