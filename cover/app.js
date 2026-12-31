/* Poke Lab Binder Covers: lay out Pokémon, card art, words, a frame and a background on a binder cover,
   see it in colour, in paint colours or as tracing lines, and print the lines at real size. */
"use strict";
const C = window.CoverCalc;
const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const KEY = "pokelab-cover-v1", DKEY = "pokelab-cover-designs";
const ART = (id, shiny) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${shiny ? "shiny/" : ""}${id}.png`;
const SPRITE = id => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;
const FONTS = [["Luckiest Guy", "Luckiest Guy"], ["Bangers", "Bangers"], ["Lilita One", "Lilita One"], ["Bungee", "Bungee"], ["Rubik Mono One", "Rubik Mono"], ["Pacifico", "Pacifico"], ["Archivo", "Archivo"]];
// Where the art box sits on most cards, as fractions of the card (left, top, right, bottom)
const CROPS = { art: [0.075, 0.105, 0.925, 0.515], full: [0.045, 0.035, 0.955, 0.965], card: [0, 0, 1, 1], custom: null };

/* ---------- state ---------- */
function fresh() {
  const pal = C.PALETTES[0];
  return {
    v: 1, size: "p9", W: 10.5, H: 12.5, corner: 0.35, safe: 0.4,
    pal: pal[0], colors: pal[2].slice(),
    bg: { style: "rays", seed: 4127, count: 10, scale: 1, angle: 0, k: 2, smooth: false },
    frame: { style: "border", w: 0.45, size: 0.72, y: 0, r: 0.35, band: 3, band2: 4, fill: -1 },
    layers: [], view: "color",
    print: { what: "lines", trace: "all", paper: "letter", lineW: 1.25, dpi: 200, mirror: false, chart: true, color: true },
  };
}
let S = fresh(), selId = null, nextId = 1;
try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s && s.v === 1) S = Object.assign(fresh(), s, { bg: Object.assign(fresh().bg, s.bg), frame: Object.assign(fresh().frame, s.frame), print: Object.assign(fresh().print, s.print) }); } catch (x) {}
for (const L of S.layers) nextId = Math.max(nextId, (L.id || 0) + 1);
let saveT = 0;
function persist() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (x) { /* a big uploaded picture can fill storage */ try { localStorage.setItem(KEY, JSON.stringify(Object.assign({}, S, { layers: S.layers.filter(l => l.kind !== "upload") }))); } catch (y) {} } }, 400); }
const sel = () => S.layers.find(l => l.id === selId) || null;

/* ---------- pictures ---------- */
const imgs = new Map(); // src -> {img, ok, p}
function loadImg(src) {
  let e = imgs.get(src);
  if (e) return e.p;
  e = { img: null, ok: false, p: null }; imgs.set(src, e);
  e.p = new Promise(res => {
    const tryLoad = (url, retry) => {
      const im = new Image();
      if (/^https?:/i.test(url) && new URL(url, location.href).origin !== location.origin) im.crossOrigin = "anonymous";
      im.onload = () => { e.img = im; e.ok = !!im.naturalWidth; res(im); };
      // a copy the browser cached without the header a drawing needs: ask once more for a fresh copy
      im.onerror = () => { if (!retry && /^https?:/i.test(url)) tryLoad(url + (url.includes("?") ? "&" : "?") + "pl=cover", true); else { e.ok = false; res(null); } };
      im.src = url;
    };
    tryLoad(src, false);
  });
  e.p.then(() => draw());
  return e.p;
}
function layerSrc(L) {
  if (L.kind === "poke") return ART(L.pid, L.shiny);
  if (L.kind === "card") return L.src;
  if (L.kind === "upload") return L.data;
  return "";
}
function layerImg(L) { const e = imgs.get(layerSrc(L)); if (!e) { loadImg(layerSrc(L)); return null; } return e.ok ? e.img : null; }
function cropOf(L) { return L.kind === "card" ? (L.crop || CROPS.art) : (L.crop || [0, 0, 1, 1]); }
// width / height of a layer's picture after cropping
function aspect(L) {
  if (L.kind === "text") return 1;
  const im = layerImg(L); if (!im) return L.kind === "card" ? 0.85 * 63 / 88 * 1.6 : 1;
  const c = cropOf(L); return (im.naturalWidth * (c[2] - c[0])) / Math.max(1, im.naturalHeight * (c[3] - c[1]));
}
function maskPath(ctx, L, w, h) {
  ctx.beginPath();
  const m = L.mask || (L.kind === "card" ? "round" : "none");
  if (m === "circle" || m === "oval") { const r = m === "circle" ? Math.min(w, h) / 2 : 0; if (r) ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2); else ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); }
  else if (m === "round") { const r = Math.min(w, h) * 0.06; ctx.roundRect ? ctx.roundRect(0, 0, w, h, r) : ctx.rect(0, 0, w, h); }
  else ctx.rect(0, 0, w, h);
}
// The cropped, masked picture at `res` pixels on its long side (null until loaded).
const srcCache = new Map();
function sourceCanvas(L, res) {
  const im = layerImg(L); if (!im) return null;
  const c = cropOf(L), sw = im.naturalWidth * (c[2] - c[0]), sh = im.naturalHeight * (c[3] - c[1]);
  const k = res / Math.max(sw, sh), w = Math.max(2, Math.round(sw * k)), h = Math.max(2, Math.round(sh * k));
  const key = [layerSrc(L).slice(0, 200), c.join(","), L.mask, w, h].join("|");
  const hit = srcCache.get(key); if (hit) return hit;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const x = cv.getContext("2d"); maskPath(x, L, w, h); x.clip();
  x.drawImage(im, im.naturalWidth * c[0], im.naturalHeight * c[1], sw, sh, 0, 0, w, h);
  if (srcCache.size > 40) srcCache.delete(srcCache.keys().next().value);
  srcCache.set(key, cv); return cv;
}
// The picture turned into paint regions (and optional detail lines). Cached; may be slow on big sizes.
const procCache = new Map();
function procKey(L, res) { return [layerSrc(L).slice(0, 200), cropOf(L).join(","), L.mask, L.colours, L.smooth, L.specks, L.detail, L.ink !== false, res].join("|"); }
function proc(L, res) {
  const key = procKey(L, res), hit = procCache.get(key); if (hit) return hit;
  const cv = sourceCanvas(L, res); if (!cv) return null;
  const w = cv.width, h = cv.height; let px, tainted = false;
  try { px = cv.getContext("2d").getImageData(0, 0, w, h).data; }
  catch (x) { // the site didn't allow reading the picture: trace its outline shape only
    tainted = true; const m = document.createElement("canvas"); m.width = w; m.height = h; const mx = m.getContext("2d"); maskPath(mx, L, w, h); mx.fillStyle = "#888"; mx.fill(); px = mx.getImageData(0, 0, w, h).data;
  }
  const keep = new Uint8ClampedArray(px);
  const R = C.toRegions(new Uint8ClampedArray(px), w, h, { colours: tainted ? 1 : L.colours, smooth: L.smooth, specks: L.specks, seed: 11, ink: L.ink !== false });
  R.tainted = tainted;
  R.detail = L.detail > 0 && !tainted ? C.detailLines(keep, w, h, L.detail) : null;
  if (R.ink) { if (!R.detail) R.detail = R.ink; else for (let i = 0; i < w * h; i++) if (R.ink[i]) R.detail[i] = 1; }
  R.hex = R.centres.map(c => C.rgbToHex(c[0], c[1], c[2]));
  // paint-colour picture
  const pc = document.createElement("canvas"); pc.width = w; pc.height = h;
  const pctx = pc.getContext("2d"), id = pctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) { const l = R.lab[i]; if (l === C.CLEAR) continue; const c = R.centres[l]; id.data.set([c[0], c[1], c[2], 255], i * 4); }
  pctx.putImageData(id, 0, 0); R.paint = pc;
  if (procCache.size > 24) procCache.delete(procCache.keys().next().value);
  procCache.set(key, R); return R;
}

/* ---------- shapes ---------- */
// Background and frame pieces are paths in inches, each with a palette colour number.
function poly(pts) { const p = new Path2D(); pts.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath(); return p; }
function rrect(x, y, w, h, r) { const p = new Path2D(); r = Math.max(0, Math.min(r, w / 2, h / 2)); if (p.roundRect) p.roundRect(x, y, w, h, r); else { p.moveTo(x + r, y); p.arcTo(x + w, y, x + w, y + h, r); p.arcTo(x + w, y + h, x, y + h, r); p.arcTo(x, y + h, x, y, r); p.arcTo(x, y, x + w, y, r); p.closePath(); } return p; }
function circle(cx, cy, r) { const p = new Path2D(); p.arc(cx, cy, r, 0, Math.PI * 2); return p; }
function combine(...ps) { const p = new Path2D(); for (const q of ps) p.addPath(q); return p; }
const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
// part of a disc between two heights, in the disc's own turned frame
function discSlice(cx, cy, r, y1, y2, a) {
  const pts = [], n = 48, s1 = Math.max(-r, y1), s2 = Math.min(r, y2);
  if (s2 <= s1) return null;
  for (let i = 0; i <= n; i++) { const y = s1 + (s2 - s1) * i / n, x = Math.sqrt(Math.max(0, r * r - y * y)); pts.push([x, y]); }
  for (let i = n; i >= 0; i--) { const y = s1 + (s2 - s1) * i / n, x = Math.sqrt(Math.max(0, r * r - y * y)); pts.push([-x, y]); }
  return poly(pts.map(([x, y]) => { const q = rot(x, y, a); return [cx + q[0], cy + q[1]]; }));
}
function pokeball(out, cx, cy, r, a, cTop, cBottom, cLine, hole) {
  const b = r * 0.09;
  out.push({ p: discSlice(cx, cy, r, -r, -b, a), c: cTop });
  out.push({ p: discSlice(cx, cy, r, b, r, a), c: cBottom });
  out.push({ p: discSlice(cx, cy, r, -b, b, a), c: cLine });
  out.push({ p: circle(cx, cy, r * 0.34), c: cLine });
  if (hole == null) out.push({ p: circle(cx, cy, r * 0.22), c: cBottom });
}
function star4(cx, cy, r, a) { const pts = []; for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.28 : r, an = a + i * Math.PI / 4; pts.push([cx + Math.cos(an) * rr, cy + Math.sin(an) * rr]); } return poly(pts); }
function hexagon(cx, cy, r, a0) { const pts = []; for (let i = 0; i < 6; i++) { const an = (a0 || 0) + i * Math.PI / 3; pts.push([cx + Math.cos(an) * r, cy + Math.sin(an) * r]); } return poly(pts); }

const BGS = [
  ["solid", "Plain"], ["bands", "Bands"], ["rings", "Rings"], ["rays", "Sun rays"], ["balls", "Poké Balls"], ["dots", "Halftone"],
  ["stripes", "Stripes"], ["checks", "Checks"], ["hex", "Honeycomb"], ["waves", "Waves"], ["zigzag", "Lightning"], ["sparkles", "Sparkles"],
  ["bubbles", "Bubbles"], ["shards", "Stained glass"], ["hills", "Hills"], ["swirl", "Swirl"],
];
function bgShapes(W, H, B) {
  const out = [], R = C.rng(B.seed), k = clamp(B.k, 1, 6), D = Math.hypot(W, H), cx = W / 2, cy = H * 0.45;
  const sc = B.scale, an = B.angle * Math.PI / 180, cyc = i => ((i % k) + k) % k;
  const base = c => out.push({ p: poly([[0, 0], [W, 0], [W, H], [0, H]]), c });
  const st = B.style;
  if (st === "solid") base(0);
  else if (st === "bands") {
    const n = clamp(B.count, 2, 24);
    for (let i = 0; i < n; i++) {
      const y0 = -D / 2 + D * i / n, y1 = -D / 2 + D * (i + 1) / n + (i < n - 1 ? 0.001 : 0);
      out.push({ p: poly([[-D / 2, y0], [D / 2, y0], [D / 2, y1], [-D / 2, y1]].map(([x, y]) => { const q = rot(x, y, an); return [W / 2 + q[0], H / 2 + q[1]]; })), c: cyc(i), band: i / Math.max(1, n - 1) });
    }
    out.smooth = { kind: "linear", n };
  } else if (st === "rings") {
    const n = clamp(B.count, 2, 24), rmax = D * 0.62;
    for (let i = 0; i < n; i++) out.push({ p: circle(cx, cy, rmax * (1 - i / n)), c: cyc(i) });
    out.smooth = { kind: "radial", n, cx, cy, r: rmax };
  } else if (st === "rays") {
    base(0); const n = clamp(B.count, 3, 24);
    for (let i = 0; i < n; i++) {
      const a1 = an + (i * 2) * Math.PI / n, a2 = an + (i * 2 + 1) * Math.PI / n;
      out.push({ p: poly([[cx, cy], [cx + Math.cos(a1) * D, cy + Math.sin(a1) * D], [cx + Math.cos(a2) * D, cy + Math.sin(a2) * D]]), c: k > 1 ? 1 + (i % Math.max(1, k - 1)) : 0 });
    }
  } else if (st === "balls") {
    base(0); const cell = 1.7 * sc, cols = Math.ceil(W / cell) + 1, rows = Math.ceil(H / cell) + 1;
    for (let r = -1; r < rows; r++) for (let c = -1; c < cols; c++) {
      const x = (c + (r % 2 ? 0.5 : 0)) * cell + (R() - 0.5) * cell * 0.2, y = r * cell * 0.9 + (R() - 0.5) * cell * 0.2;
      const rr = cell * (0.26 + R() * 0.12), a = an + (R() - 0.5) * 1.2;
      if (R() < 0.15) continue;
      pokeball(out, x, y, rr, a, k > 1 ? 1 : 0, k > 1 ? 4 : 0, k > 1 ? 5 : 0);
    }
  } else if (st === "dots") {
    base(0); const s = 0.42 * sc, ca = Math.cos(an + Math.PI / 4), sa = Math.sin(an + Math.PI / 4);
    for (let y = -s; y < H + s; y += s) for (let x = -s; x < W + s; x += s) {
      const xx = x + (Math.round(y / s) % 2 ? s / 2 : 0);
      const t = clamp(((xx - W / 2) * ca + (y - H / 2) * sa) / D + 0.5, 0, 1);
      const r = s * 0.48 * (0.15 + 0.85 * t);
      if (r > s * 0.08) out.push({ p: circle(xx, y, r), c: k > 1 ? 1 : 0 });
    }
  } else if (st === "stripes") {
    const w = 0.6 * sc, a = an + Math.PI / 4, n = Math.ceil(D / w) + 2;
    for (let i = 0; i < n; i++) {
      const x0 = -D / 2 + i * w;
      out.push({ p: poly([[x0, -D / 2], [x0 + w + 0.001, -D / 2], [x0 + w + 0.001, D / 2], [x0, D / 2]].map(([x, y]) => { const q = rot(x, y, a); return [W / 2 + q[0], H / 2 + q[1]]; })), c: cyc(i) });
    }
  } else if (st === "checks") {
    const s = 0.9 * sc, n = Math.ceil(D / s) + 2;
    for (let i = -n / 2; i < n / 2; i++) for (let j = -n / 2; j < n / 2; j++) {
      const x0 = i * s, y0 = j * s;
      out.push({ p: poly([[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s]].map(([x, y]) => { const q = rot(x, y, an); return [W / 2 + q[0], H / 2 + q[1]]; })), c: cyc(Math.round(i + j)) });
    }
  } else if (st === "hex") {
    const r = 0.55 * sc, dx = r * Math.sqrt(3), dy = r * 1.5;
    for (let row = -1; row * dy < H + r * 2; row++) for (let col = -1; col * dx < W + dx; col++) {
      const x = col * dx + (row % 2 ? dx / 2 : 0), y = row * dy;
      out.push({ p: hexagon(x, y, r * 1.002, Math.PI / 6), c: k > 1 ? Math.floor(R() * k) : 0 });
    }
  } else if (st === "waves" || st === "zigzag") {
    const n = clamp(B.count, 2, 24), amp = 0.3 * sc, len = 2.4 * sc, ph = R() * 6;
    for (let i = 0; i <= n; i++) {
      const y0 = -amp * 2 + (H + amp * 4) * i / n, pts = [];
      for (let x = -0.5; x <= W + 0.5; x += st === "waves" ? 0.1 : len / 2) {
        const t = (x / len) * Math.PI * 2 + ph + i * 0.7;
        const off = st === "waves" ? Math.sin(t) * amp : ((Math.round(x / (len / 2)) % 2) ? amp : -amp);
        pts.push([x, y0 + off]);
      }
      pts.push([W + 0.5, H + 5], [-0.5, H + 5]);
      out.push({ p: poly(pts), c: cyc(i) });
    }
  } else if (st === "sparkles" || st === "bubbles") {
    base(0); const placed = [], want = Math.round(clamp(B.count, 2, 24) * W * H / 25);
    for (let tries = 0; tries < want * 30 && placed.length < want; tries++) {
      const r = (st === "bubbles" ? 0.25 + R() * 0.9 : 0.15 + R() * 0.5) * sc, x = R() * W, y = R() * H;
      if (placed.some(q => Math.hypot(q[0] - x, q[1] - y) < q[2] + r + 0.12)) continue;
      placed.push([x, y, r]);
      const c = k > 1 ? 1 + Math.floor(R() * (k - 1)) : 0;
      if (st === "bubbles") { out.push({ p: circle(x, y, r), c }); if (r > 0.45 && k > 2) out.push({ p: circle(x - r * 0.38, y - r * 0.38, r * 0.18), c: 4 }); }
      else out.push({ p: star4(x, y, r, an + R() * 0.4), c });
    }
  } else if (st === "shards") {
    const s = 1.3 * sc, cols = Math.ceil(W / s) + 2, rows = Math.ceil(H / s) + 2, P = [];
    for (let r = 0; r <= rows; r++) { P.push([]); for (let c = 0; c <= cols; c++) P[r].push([(c - 1) * s + (R() - 0.5) * s * 0.7, (r - 1) * s + (R() - 0.5) * s * 0.7]); }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = P[r][c], b = P[r][c + 1], d = P[r + 1][c], e = P[r + 1][c + 1];
      const tri = R() < 0.5 ? [[a, b, e], [a, e, d]] : [[a, b, d], [b, e, d]];
      for (const t of tri) out.push({ p: poly(t), c: Math.floor(R() * k) });
    }
  } else if (st === "hills") {
    base(0); if (k > 1) out.push({ p: circle(W * (0.25 + R() * 0.5), H * 0.2, 1.1 * sc), c: 4 });
    const layers = clamp(Math.round(B.count / 3), 2, 6);
    for (let i = 0; i < layers; i++) {
      const top = H * (0.45 + 0.4 * i / layers), pts = [], f1 = 0.4 + R(), f2 = 1 + R() * 2, p1 = R() * 6, p2 = R() * 6;
      for (let x = -0.2; x <= W + 0.2; x += 0.1) pts.push([x, top + Math.sin(x / W * Math.PI * f1 + p1) * 0.9 * sc + Math.sin(x / W * Math.PI * f2 * 2 + p2) * 0.3 * sc]);
      pts.push([W + 0.2, H + 1], [-0.2, H + 1]);
      out.push({ p: poly(pts), c: k > 1 ? 1 + (i % (k - 1)) : 0 });
    }
  } else if (st === "swirl") {
    base(0); const n = clamp(B.count, 3, 24);
    for (let i = 0; i < n; i++) {
      const pts = [[cx, cy]], a0 = an + i * 2 * Math.PI / n;
      for (let t = 0; t <= 1.0001; t += 0.02) { const r = t * D * 0.75, a = a0 + t * 2.2 * sc; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      for (let t = 1; t >= 0; t -= 0.02) { const r = t * D * 0.75, a = a0 + Math.PI / n + t * 2.2 * sc; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      out.push({ p: poly(pts), c: k > 1 ? 1 + (i % (k - 1)) : 0 });
    }
  } else base(0);
  return out;
}

const FRAMES = [["none", "None"], ["border", "Border"], ["double", "Double"], ["card", "Card"], ["circle", "Circle"], ["pokeball", "Poké Ball"],
  ["arch", "Arch"], ["diamond", "Diamond"], ["hexagon", "Hexagon"], ["ticket", "Ticket"], ["corners", "Corners"], ["glass", "Glass border"]];
// Returns { shapes, win } where win is the window path (art can be clipped to it) or null.
function frameShapes(W, H, F) {
  const shapes = [], all = poly([[0, 0], [W, 0], [W, H], [0, H]]), w = F.w, r = F.r, st = F.style;
  const cx = W / 2, cy = H / 2 + F.y * H, band = F.band, band2 = F.band2;
  const cut = (win, c) => shapes.push({ p: combine(all, win), c, rule: "evenodd" });
  let win = null;
  if (st === "none") return { shapes, win };
  if (st === "border" || st === "double") {
    win = rrect(w, w, W - 2 * w, H - 2 * w, r); cut(win, band);
    if (st === "double") { const g = w * 0.35, t = Math.max(0.08, w * 0.3), o = rrect(w + g, w + g, W - 2 * (w + g), H - 2 * (w + g), Math.max(0, r - g)), i = rrect(w + g + t, w + g + t, W - 2 * (w + g + t), H - 2 * (w + g + t), Math.max(0, r - g - t)); shapes.push({ p: combine(o, i), c: band2, rule: "evenodd" }); win = i; }
  } else if (st === "card") {
    const inner = rrect(w, w, W - 2 * w, H - 2 * w, r); cut(inner, band);
    const pad = Math.max(0.2, w * 0.5), nameH = H * 0.075, x0 = w + pad, top = w + pad + nameH + pad * 0.6;
    const wh = (H - 2 * w) * F.size * 0.78;
    win = rrect(x0, top + F.y * H * 0.5, W - 2 * x0, wh, Math.min(r, 0.3));
    shapes.push({ p: combine(inner, win), c: band2, rule: "evenodd" });
    shapes.push({ p: rrect(x0, w + pad, W - 2 * x0, nameH, nameH / 2), c: band });
    const ly = top + F.y * H * 0.5 + wh + pad;
    for (let i = 0; i < 3; i++) { const y = ly + i * (H - w - pad - ly) / 3 + 0.15; if (y + 0.1 < H - w - pad) shapes.push({ p: rrect(x0 + 0.2, y, W - 2 * x0 - 0.4, 0.09, 0.04), c: band }); }
  } else if (st === "circle") {
    const R = Math.min(W, H) / 2 * F.size; win = circle(cx, cy, R - w); shapes.push({ p: combine(circle(cx, cy, R), win), c: band, rule: "evenodd" });
  } else if (st === "pokeball") {
    const R = Math.min(W, H) / 2 * F.size, hole = R * 0.5;
    win = circle(cx, cy, hole - Math.max(0.12, w * 0.4));
    const tmp = []; pokeball(tmp, cx, cy, R, 0, 1, 4, 5, true);
    for (const s of tmp.slice(0, 3)) shapes.push({ p: combine(s.p, circle(cx, cy, hole)), c: s.c === 1 ? band : s.c === 4 ? band2 : 5, rule: "evenodd" });
    shapes.push({ p: combine(circle(cx, cy, hole), win), c: 5, rule: "evenodd" });
  } else if (st === "arch") {
    const x0 = w, ww = W - 2 * w, top = w + (1 - F.size) * (H - 2 * w) * 0.5, p = new Path2D();
    p.moveTo(x0, H - w); p.lineTo(x0, top + ww / 2); p.arc(W / 2, top + ww / 2, ww / 2, Math.PI, 0); p.lineTo(x0 + ww, H - w); p.closePath();
    win = p; cut(win, band);
  } else if (st === "diamond") {
    const hw = (W / 2 - w) * F.size / 0.72 * 0.72, hh = (H / 2 - w) * F.size;
    win = poly([[cx, cy - hh], [cx + hw * 1.3, cy], [cx, cy + hh], [cx - hw * 1.3, cy]]); cut(win, band);
  } else if (st === "hexagon") {
    win = hexagon(cx, cy, Math.min(W, H) / 2 * F.size, Math.PI / 2); cut(win, band);
  } else if (st === "ticket") {
    const n = Math.max(0.3, r * 1.4), x0 = w, y0 = w, x1 = W - w, y1 = H - w, p = new Path2D();
    p.moveTo(x0 + n, y0); p.lineTo(x1 - n, y0); p.arc(x1, y0, n, Math.PI, Math.PI / 2, true); p.lineTo(x1, y1 - n); p.arc(x1, y1, n, -Math.PI / 2, Math.PI, true);
    p.lineTo(x0 + n, y1); p.arc(x0, y1, n, 0, -Math.PI / 2, true); p.lineTo(x0, y0 + n); p.arc(x0, y0, n, Math.PI / 2, 0, true); p.closePath();
    win = p; cut(win, band);
  } else if (st === "corners") {
    const L = Math.min(W, H) * 0.22 * F.size / 0.72, t = Math.max(0.1, w * 0.6), m = w;
    const one = (sx, sy) => { const X = v => sx > 0 ? v : W - v, Y = v => sy > 0 ? v : H - v; return poly([[X(m), Y(m)], [X(m + L), Y(m)], [X(m + L), Y(m + t)], [X(m + t), Y(m + t)], [X(m + t), Y(m + L)], [X(m), Y(m + L)]]); };
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) shapes.push({ p: one(sx, sy), c: band });
  } else if (st === "glass") {
    const R = C.rng(F.seed || 99), inner = [w, w, W - w, H - w], seg = 1.3;
    win = rrect(w, w, W - 2 * w, H - 2 * w, r);
    const pick = () => [band, band2, 1, 2, 4][Math.floor(R() * 5)];
    const strip = (x0, y0, x1, y1, horiz) => { const len = horiz ? x1 - x0 : y1 - y0, n = Math.max(1, Math.round(len / seg)); let prev = 0;
      for (let i = 1; i <= n; i++) { const t = i === n ? 1 : (i + (R() - 0.5) * 0.5) / n, sl = (R() - 0.5) * 0.3;
        const q = horiz ? [[x0 + len * prev, y0], [x0 + len * t + sl, y0], [x0 + len * t - sl, y1], [x0 + len * prev, y1]] : [[x0, y0 + len * prev], [x1, y0 + len * prev], [x1, y0 + len * t + sl], [x0, y0 + len * t - sl]];
        if (i === n) { if (horiz) { q[1][0] = x1; q[2][0] = x1; } else { q[2][1] = y1; q[3][1] = y1; } }
        shapes.push({ p: poly(q), c: pick() }); prev = t; } };
    strip(0, 0, W, inner[1], true); strip(0, inner[3], W, H, true); strip(0, inner[1], inner[0], inner[3], false); strip(inner[2], inner[1], W, inner[3], false);
    // clean inner edge: lay the window shape's surround on top in frame colour only along the round corners
    shapes.push({ p: combine(rrect(w, w, W - 2 * w, H - 2 * w, 0), win), c: band, rule: "evenodd" });
  }
  if (win && F.fill >= 0) shapes.push({ p: win, c: F.fill, win: true });
  return { shapes, win };
}

/* ---------- drawing ---------- */
function coverPath(W, H) { return rrect(0, 0, W, H, S.corner); }
function layerSize(L) {
  if (L.kind === "text") { const m = textMetrics(L); return [m.w, m.h]; }
  const a = aspect(L); return [L.w, L.w / a];
}
const mctx = document.createElement("canvas").getContext("2d");
function textMetrics(L) {
  mctx.font = `${Math.round(L.size * 100)}px "${L.font}"`;
  const lines = String(L.text || " ").split("\n"), w = Math.max(...lines.map(t => mctx.measureText(t).width)) / 100;
  return { w: w + 2 * (L.ow || 0), h: L.size * 1.15 * lines.length + 2 * (L.ow || 0), lines };
}
function withLayer(ctx, L, fn) {
  ctx.save(); ctx.translate(L.x, L.y); ctx.rotate((L.rot || 0) * Math.PI / 180); ctx.scale(L.fx ? -1 : 1, L.fy ? -1 : 1);
  const [w, h] = layerSize(L); fn(w, h); ctx.restore();
}
// Draw words in inches by scaling down, since a font size under 1 px can't be set.
function drawText(ctx, L, mode, ids) {
  const m = textMetrics(L);
  ctx.save(); ctx.scale(0.01, 0.01); ctx.font = `${Math.round(L.size * 100)}px "${L.font}"`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  const lh = L.size * 115, y0 = -((m.lines.length - 1) * lh) / 2;
  const fill = mode === "ids" ? ids.fill : S.colors[L.fill] || "#000", out = mode === "ids" ? ids.out : S.colors[L.outline] || "#000";
  m.lines.forEach((t, i) => {
    if (L.ow > 0 && L.outline >= 0) { ctx.strokeStyle = out; ctx.lineWidth = L.ow * 200; ctx.strokeText(t, 0, y0 + i * lh); }
    ctx.fillStyle = fill; ctx.fillText(t, 0, y0 + i * lh);
  });
  ctx.restore();
}
function previewRes(L, ppi) { return clamp(Math.ceil(L.w * ppi * 1.25 / 100) * 100, 200, 1000); }
function printRes(L, ppi) { return clamp(Math.ceil(L.w * ppi / 200) * 200, 400, 2200); }
function orderLayers() { return [...S.layers.filter(l => l.behind), "frame", ...S.layers.filter(l => !l.behind)]; }

// Colour or paint-colour picture of the cover. ctx is set up by the caller at `ppi` pixels per inch.
function renderColour(ctx, ppi, paint, resOf) {
  const W = S.W, H = S.H;
  ctx.save(); ctx.scale(ppi, ppi); ctx.clip(coverPath(W, H));
  ctx.fillStyle = S.colors[0]; ctx.fillRect(0, 0, W, H);
  const bg = bgShapes(W, H, S.bg);
  if (S.bg.smooth && bg.smooth && !paint) {
    const g = bg.smooth.kind === "linear" ? (() => { const a = S.bg.angle * Math.PI / 180, D = Math.hypot(W, H) / 2, v = rot(0, D, a); return ctx.createLinearGradient(W / 2 - v[0], H / 2 - v[1], W / 2 + v[0], H / 2 + v[1]); })()
      : ctx.createRadialGradient(bg.smooth.cx, bg.smooth.cy, 0, bg.smooth.cx, bg.smooth.cy, bg.smooth.r);
    const k = clamp(S.bg.k, 1, 6), seq = bg.smooth.kind === "radial" ? [...Array(k)].map((_, i) => S.colors[(k - 1 - i) % k]) : [...Array(k)].map((_, i) => S.colors[i]);
    seq.forEach((c, i) => g.addColorStop(seq.length > 1 ? i / (seq.length - 1) : 0, c));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  } else { ctx.lineWidth = 1.2 / ppi; ctx.lineJoin = "round"; for (const s of bg) { ctx.fillStyle = ctx.strokeStyle = S.colors[s.c]; ctx.fill(s.p, s.rule || "nonzero"); if (!s.rule) ctx.stroke(s.p); } } // the stroke hides hairline seams between tiles
  const fr = frameShapes(W, H, S.frame);
  for (const item of orderLayers()) {
    if (item === "frame") { for (const s of fr.shapes) { ctx.fillStyle = S.colors[s.c]; ctx.fill(s.p, s.rule || "nonzero"); } continue; }
    const L = item;
    ctx.save(); if (L.clip && fr.win) ctx.clip(fr.win);
    withLayer(ctx, L, (w, h) => {
      if (L.kind === "text") return drawText(ctx, L, "colour");
      const res = resOf(L);
      const pic = paint ? (proc(L, res) || {}).paint : sourceCanvas(L, res);
      if (pic) ctx.drawImage(pic, -w / 2, -h / 2, w, h);
      else { ctx.fillStyle = "rgba(128,128,128,.25)"; ctx.fillRect(-w / 2, -h / 2, w, h); }
    });
    ctx.restore();
  }
  ctx.restore();
}

// Lines: every colour region of the cover gets its own id; lines go where ids change.
// Returns a canvas of black lines on white, plus the paint chart it used.
function renderLines(Wp, Hp, ppi, opt) {
  const W = S.W, H = S.H, trace = opt.trace || "all";
  const cv = document.createElement("canvas"); cv.width = Wp; cv.height = Hp;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  let next = 1; const paintHex = new Map(), IP = C.idPalette();
  const newId = hex => { const id = next++; if (hex) paintHex.set(id, hex); return id; };
  const css = id => IP.css(id);
  ctx.save(); ctx.scale(ppi, ppi); ctx.clip(coverPath(W, H));
  const plain = newId(trace === "art" ? null : S.colors[0]);
  ctx.fillStyle = css(plain); ctx.fillRect(0, 0, W, H);
  const fr = frameShapes(W, H, S.frame);
  const idFor = c => newId(S.colors[c]);
  if (trace !== "art") for (const s of bgShapes(W, H, S.bg)) { ctx.fillStyle = css(idFor(s.c)); ctx.fill(s.p, s.rule || "nonzero"); }
  const details = [];
  const order = orderLayers();
  order.forEach((item, idx) => {
    if (item === "frame") { if (trace !== "art") for (const s of fr.shapes) { ctx.fillStyle = css(idFor(s.c)); ctx.fill(s.p, s.rule || "nonzero"); } return; }
    const L = item; if (trace === "bg" && L.kind !== "text") return;
    ctx.save(); if (L.clip && fr.win) ctx.clip(fr.win);
    withLayer(ctx, L, (w, h) => {
      if (L.kind === "text") { drawText(ctx, L, "ids", { fill: css(newId(S.colors[L.fill])), out: css(newId(S.colors[L.outline])) }); return; }
      const R = proc(L, opt.resOf(L)); if (!R) return;
      const base = next; next += R.centres.length + 1;
      R.hex.forEach((h, i) => paintHex.set(base + i, h));
      const ic = document.createElement("canvas"); ic.width = R.w; ic.height = R.h;
      const ix = ic.getContext("2d"), im = ix.createImageData(R.w, R.h);
      const cols = R.centres.map((_, i) => IP.colour(base + i));
      for (let i = 0; i < R.w * R.h; i++) { const l = R.lab[i]; if (l === C.CLEAR) continue; const c = cols[l]; im.data[i * 4] = (c >> 16) & 255; im.data[i * 4 + 1] = (c >> 8) & 255; im.data[i * 4 + 2] = c & 255; im.data[i * 4 + 3] = 255; }
      ix.putImageData(im, 0, 0);
      ctx.drawImage(ic, -w / 2, -h / 2, w, h);
      if (R.detail) {
        const dc = document.createElement("canvas"); dc.width = R.w; dc.height = R.h; const dx = dc.getContext("2d"), dm = dx.createImageData(R.w, R.h);
        for (let i = 0; i < R.w * R.h; i++) if (R.detail[i] && R.lab[i] !== C.CLEAR) dm.data[i * 4 + 3] = 255;
        dx.putImageData(dm, 0, 0); details.push({ idx, L, dc, w, h, ic });
      }
    });
    ctx.restore();
  });
  ctx.restore();
  // read ids
  const d = ctx.getImageData(0, 0, Wp, Hp).data, ids = new Int32Array(Wp * Hp);
  for (let i = 0, j = 0; i < ids.length; i++, j += 4) ids[i] = d[j + 3] < 128 ? 0 : d[j + 3] < 250 ? -1 : IP.id((d[j] << 16) | (d[j + 1] << 8) | d[j + 2]);
  C.cleanIds(ids, Wp, Hp);
  const lw = Math.max(1, Math.round(opt.lineW / 72 * ppi));
  const mask = C.boundaries(ids, Wp, Hp, lw);
  // detail lines, hidden where something sits on top of them
  if (details.length) {
    const ov = document.createElement("canvas"); ov.width = Wp; ov.height = Hp; const ox = ov.getContext("2d");
    for (const dt of details) {
      const t = document.createElement("canvas"); t.width = Wp; t.height = Hp; const tx = t.getContext("2d");
      tx.save(); tx.scale(ppi, ppi); tx.clip(coverPath(W, H)); if (dt.L.clip && fr.win) tx.clip(fr.win);
      withLayer(tx, dt.L, (w, h) => tx.drawImage(dt.dc, -w / 2, -h / 2, w, h)); tx.restore();
      tx.globalCompositeOperation = "destination-out"; tx.save(); tx.scale(ppi, ppi);
      order.slice(dt.idx + 1).forEach(item => {
        if (item === "frame") { if (trace !== "art") for (const s of fr.shapes) tx.fill(s.p, s.rule || "nonzero"); return; }
        if (trace === "bg" && item.kind !== "text") return;
        tx.save(); if (item.clip && fr.win) tx.clip(fr.win);
        withLayer(tx, item, (w, h) => { if (item.kind === "text") drawText(tx, item, "ids", { fill: "#000", out: "#000" }); else { const R = proc(item, opt.resOf(item)); if (R && R.paint) tx.drawImage(R.paint, -w / 2, -h / 2, w, h); } });
        tx.restore();
      });
      tx.restore(); ox.drawImage(t, 0, 0);
    }
    const od = ox.getImageData(0, 0, Wp, Hp).data, om = new Uint8Array(Wp * Hp);
    for (let i = 0; i < om.length; i++) om[i] = od[i * 4 + 3] > 100 ? 1 : 0;
    const thick = C.thicken(om, Wp, Hp, Math.max(1, lw - 1));
    for (let i = 0; i < mask.length; i++) if (thick[i]) mask[i] = 1;
  }
  // paint chart: palette colours first, then picture colours
  const used = new Set(); for (const id of ids) if (paintHex.has(id)) used.add(paintHex.get(id));
  const order2 = [...S.colors.filter(c => used.has(c)), ...[...used].filter(c => !S.colors.includes(c))];
  const chart = C.paintList(order2);
  // white paper, black lines
  const out = ctx.createImageData(Wp, Hp);
  for (let i = 0; i < mask.length; i++) { const v = mask[i] ? 0 : 255; out.data[i * 4] = v; out.data[i * 4 + 1] = v; out.data[i * 4 + 2] = v; out.data[i * 4 + 3] = 255; }
  ctx.putImageData(out, 0, 0);
  if (opt.numbers) {
    const step = Math.max(1, Math.ceil(Math.max(Wp, Hp) / 900)), sw = Math.ceil(Wp / step), sh = Math.ceil(Hp / step), small = new Int32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = ids[Math.min(Hp - 1, y * step) * Wp + Math.min(Wp - 1, x * step)];
    const spots = C.numberSpots(small, sw, sh, id => paintHex.has(id) ? chart.index(paintHex.get(id)) : 0, (0.075 * ppi) / step);
    ctx.fillStyle = "#6b6b6b"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const sp of spots) {
      const fs = Math.min(sp.r * step * 1.1, 0.16 * ppi); if (fs < 0.06 * ppi) continue;
      ctx.font = `600 ${Math.round(fs)}px Inter, Arial, sans-serif`;
      ctx.fillText(String(sp.n), sp.x * step, sp.y * step);
    }
  }
  return { canvas: cv, chart };
}

/* ---------- the on-screen cover ---------- */
const cv = $("cv"), ov = $("ov"), sheet = $("sheet");
let viewPPI = 40, drawToken = 0, dragging = false;
function layout() {
  const fit = $("fit"), bw = fit.clientWidth, bh = fit.clientHeight;
  const k = Math.min(bw / S.W, bh / S.H) * 0.96, w = Math.floor(S.W * k), h = Math.floor(S.H * k);
  sheet.style.width = w + "px"; sheet.style.height = h + "px"; sheet.style.borderRadius = (S.corner * k) + "px";
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  viewPPI = k * dpr;
  for (const c of [cv, ov]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  $("dims").textContent = `${fmtIn(S.W)} × ${fmtIn(S.H)} in`;
}
const fmtIn = v => (Math.round(v * 100) / 100).toString();
let rafId = 0;
function draw() { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(drawNow); }
function drawNow() {
  const token = ++drawToken, ctx = cv.getContext("2d");
  const view = dragging && (S.view === "lines" || S.view === "numbers") ? "color" : S.view;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
  const resOf = L => previewRes(L, viewPPI);
  if (view === "color" || view === "paint") {
    $("busy").hidden = view !== "paint";
    setTimeout(() => { if (token !== drawToken) return; ctx.clearRect(0, 0, cv.width, cv.height); renderColour(ctx, viewPPI, view === "paint", resOf); $("busy").hidden = true; drawOverlay(); }, view === "paint" ? 20 : 0);
  } else {
    $("busy").hidden = false;
    setTimeout(() => {
      if (token !== drawToken) return;
      const r = renderLines(cv.width, cv.height, viewPPI, { trace: S.print.trace, numbers: view === "numbers", lineW: Math.max(0.75, S.print.lineW * 0.8), resOf });
      if (token !== drawToken) return;
      ctx.drawImage(r.canvas, 0, 0); $("busy").hidden = true; drawOverlay();
    }, 30);
  }
  drawOverlay(); renderChartSoon();
}
function drawOverlay() {
  const x = ov.getContext("2d"); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, ov.width, ov.height);
  x.save(); x.scale(viewPPI, viewPPI);
  if (S.safe > 0) { x.setLineDash([0.12, 0.08]); x.lineWidth = 1.2 / viewPPI; x.strokeStyle = "rgba(0,150,255,.8)"; x.stroke(rrect(S.safe, S.safe, S.W - 2 * S.safe, S.H - 2 * S.safe, Math.max(0, S.corner - S.safe))); }
  const L = sel();
  if (L) {
    withLayer(x, L, (w, h) => {
      x.setLineDash([0.1, 0.07]); x.lineWidth = 2 / viewPPI; x.strokeStyle = "#2F6FEB"; x.strokeRect(-w / 2, -h / 2, w, h);
      x.setLineDash([]); x.fillStyle = "#2F6FEB"; const hs = 9 / viewPPI;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) x.fillRect(a * w / 2 - hs / 2, b * h / 2 - hs / 2, hs, hs);
    });
  }
  x.restore();
}

/* ---------- moving pictures on the cover ---------- */
const pts = new Map(); let gesture = null;
function toInches(e) { const r = sheet.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * S.W, (e.clientY - r.top) / r.height * S.H]; }
function hit(x, y) {
  for (let i = S.layers.length - 1; i >= 0; i--) {
    const L = S.layers[i], [w, h] = layerSize(L), a = -(L.rot || 0) * Math.PI / 180;
    const q = rot(x - L.x, y - L.y, a); if (Math.abs(q[0]) <= w / 2 && Math.abs(q[1]) <= h / 2) return L;
  }
  return null;
}
sheet.addEventListener("pointerdown", e => {
  sheet.setPointerCapture(e.pointerId); pts.set(e.pointerId, toInches(e));
  if (pts.size === 1) {
    const [x, y] = pts.get(e.pointerId), L = hit(x, y);
    if (!L) { if (selId) { selId = null; renderLayers(); drawOverlay(); } gesture = null; return; }
    if (L.id !== selId) { selId = L.id; renderLayers(); }
    gesture = { kind: "move", L, x0: x, y0: y, lx: L.x, ly: L.y }; dragging = true;
  } else if (pts.size === 2 && sel()) {
    const [a, b] = [...pts.values()], L = sel();
    gesture = { kind: "pinch", L, d0: Math.hypot(a[0] - b[0], a[1] - b[1]), a0: Math.atan2(b[1] - a[1], b[0] - a[0]), w0: L.w, s0: L.size, r0: L.rot || 0, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, lx: L.x, ly: L.y };
  }
  drawOverlay();
});
sheet.addEventListener("pointermove", e => {
  if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, toInches(e));
  if (!gesture) return; const L = gesture.L;
  if (gesture.kind === "move" && pts.size === 1) { const [x, y] = pts.get(e.pointerId); L.x = gesture.lx + x - gesture.x0; L.y = gesture.ly + y - gesture.y0; }
  else if (gesture.kind === "pinch" && pts.size === 2) {
    const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]), k = d / Math.max(0.01, gesture.d0);
    if (L.kind === "text") L.size = clamp(gesture.s0 * k, 0.2, 6); else L.w = clamp(gesture.w0 * k, 0.3, S.W * 3);
    L.rot = Math.round(gesture.r0 + (an - gesture.a0) * 180 / Math.PI);
    L.x = gesture.lx + (a[0] + b[0]) / 2 - gesture.cx; L.y = gesture.ly + (a[1] + b[1]) / 2 - gesture.cy;
  }
  draw();
});
const endPtr = e => { pts.delete(e.pointerId); if (!pts.size) { if (gesture) { gesture = null; dragging = false; changed(true); } } else if (pts.size === 1 && gesture && gesture.kind === "pinch") { const [p] = [...pts.values()]; gesture = { kind: "move", L: gesture.L, x0: p[0], y0: p[1], lx: gesture.L.x, ly: gesture.L.y }; } };
sheet.addEventListener("pointerup", endPtr); sheet.addEventListener("pointercancel", endPtr);
sheet.addEventListener("wheel", e => { const L = sel(); if (!L) return; e.preventDefault(); const k = Math.exp(-e.deltaY * 0.0015); if (e.shiftKey) L.rot = Math.round((L.rot || 0) + e.deltaY * 0.1); else if (L.kind === "text") L.size = clamp(L.size * k, 0.2, 6); else L.w = clamp(L.w * k, 0.3, S.W * 3); changed(true); }, { passive: false });
document.addEventListener("keydown", e => {
  const L = sel(); if (!L || /input|select|textarea/i.test(document.activeElement.tagName)) return;
  const st = e.shiftKey ? 0.5 : 0.05, mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
  if (mv) { L.x += mv[0]; L.y += mv[1]; e.preventDefault(); changed(true); }
  if (e.key === "Delete" || e.key === "Backspace") { removeLayer(L.id); e.preventDefault(); }
});

/* ---------- changes ---------- */
function changed(layersToo) { persist(); draw(); if (layersToo) renderSel(true); }
function addLayer(L) {
  L.id = nextId++; L.x = L.x ?? S.W / 2; L.y = L.y ?? S.H * 0.5; L.rot = 0; L.fx = false; L.fy = false;
  if (L.kind !== "text") Object.assign(L, { colours: L.kind === "poke" ? 7 : 8, smooth: 2, specks: 2, detail: 0, clip: false, behind: false }, L);
  S.layers.push(L); selId = L.id; renderLayers(); changed();
  if (L.kind !== "text") loadImg(layerSrc(L)).then(() => { renderLayers(); draw(); });
}
function removeLayer(id) { S.layers = S.layers.filter(l => l.id !== id); if (selId === id) selId = null; renderLayers(); changed(); }
function moveLayer(id, d) { const i = S.layers.findIndex(l => l.id === id), j = i + d; if (i < 0 || j < 0 || j >= S.layers.length) return; const [L] = S.layers.splice(i, 1); S.layers.splice(j, 0, L); renderLayers(); changed(); }

/* ---------- Pokémon picker ---------- */
let POKE = [];
fetch("pokemon.json").then(r => r.json()).then(d => { POKE = d.p.map(([id, name, sp, ty]) => ({ id, name, sp, ty, n: norm(name) })); pokeSearch(); }).catch(() => { $("pres").innerHTML = '<p class="note">The Pokémon list didn\'t load. Check the connection and reload.</p>'; });
function norm(s) { return String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }
function pokeSearch() {
  const q = norm($("pq").value), num = /^\d+$/.test(q) ? +q : 0;
  let list = q ? POKE.filter(p => num ? p.sp === num : p.n.includes(q)) : POKE.filter(p => p.id <= 151 || [25, 54, 133, 197, 448, 658, 700, 778].includes(p.id)).slice(0, 40);
  if (q) list.sort((a, b) => (a.n.startsWith(q) ? 0 : 1) - (b.n.startsWith(q) ? 0 : 1) || a.id - b.id);
  list = list.slice(0, 60);
  const box = $("pres"); box.innerHTML = "";
  if (!list.length) { box.innerHTML = '<p class="note">No Pokémon by that name.</p>'; return; }
  for (const p of list) {
    const b = document.createElement("button"); b.type = "button"; b.title = "Add " + p.name;
    b.innerHTML = `<img loading="lazy" alt="" src="${p.id < 10000 ? SPRITE(p.id) : ART(p.id)}"><span>${esc(p.name)}</span>`;
    b.onclick = () => addLayer({ kind: "poke", pid: p.id, name: p.name, ty: p.ty, shiny: $("shiny").checked, w: Math.min(S.W, S.H) * 0.6 });
    box.appendChild(b);
  }
}
$("pq").addEventListener("input", () => { clearTimeout(pokeSearch.t); pokeSearch.t = setTimeout(pokeSearch, 150); });
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* ---------- card picker ---------- */
let CAT = null, cardLimit = 40;
function cardImage(c, large) {
  if (c.im === 0) return `https://images.pokemontcg.io/${c.set.id}/${c.number}${large ? "_hires" : ""}.png`;
  if (c.im === 1) return `https://images.scrydex.com/pokemon/${c.id}/${large ? "large" : "small"}`;
  return large ? String(c.im).replace(/\/small$/, "/large").replace(/\.png$/, "_hires.png") : c.im;
}
function loadCards() {
  if (CAT) return Promise.resolve(CAT);
  return fetch("../cards.json").then(r => r.json()).then(d => {
    const sets = d.sets.map((s, i) => ({ i, id: s[0], name: s[1], series: s[2], total: s[3], released: s[5] }));
    const cards = d.cards.map(c => ({ set: sets[c[0]], number: c[1], name: c[2], id: c[5] || (sets[c[0]].id + "-" + c[1]), im: c[6], n: norm(c[2]) }));
    CAT = { sets, cards };
    const selEl = $("setq"); selEl.innerHTML = "";
    [...sets].sort((a, b) => String(b.released).localeCompare(String(a.released))).forEach(s => { const o = document.createElement("option"); o.value = s.i; o.textContent = `${s.name} (${s.series}, ${String(s.released).slice(0, 4)})`; selEl.appendChild(o); });
    cardSearch(); return CAT;
  }).catch(() => { $("cres").innerHTML = '<p class="note">The card list didn\'t load. Check the connection and reload.</p>'; });
}
function cardSearch() {
  if (!CAT) return;
  const q = norm($("cq").value), all = $("callsets").checked, si = +$("setq").value;
  let list = CAT.cards.filter(c => (all && q ? true : c.set.i === si) && (!q || c.n.includes(q)));
  if (all && q) list = list.slice().sort((a, b) => String(b.set.released).localeCompare(String(a.set.released)));
  const box = $("cres"); box.innerHTML = "";
  if (!list.length) { box.innerHTML = `<p class="note">${all && !q ? "Type a name to search every set." : "No cards match."}</p>`; $("cmore").hidden = true; return; }
  for (const c of list.slice(0, cardLimit)) {
    const b = document.createElement("button"); b.type = "button"; b.title = `Add ${c.name} (${c.set.name} ${c.number})`;
    b.innerHTML = `<img loading="lazy" alt="" src="${esc(cardImage(c, false))}"><span>${esc(c.name)}</span><span class="muted">${esc(c.number)}</span>`;
    b.onclick = () => addLayer({ kind: "card", src: cardImage(c, true), name: c.name, sub: `${c.set.name} ${c.number}`, crop: CROPS.art.slice(), cropMode: "art", mask: "round", w: Math.min(S.W, S.H) * 0.62 });
    box.appendChild(b);
  }
  $("cmore").hidden = list.length <= cardLimit;
}
$("setq").addEventListener("change", () => { cardLimit = 40; cardSearch(); });
$("cq").addEventListener("input", () => { clearTimeout(cardSearch.t); cardSearch.t = setTimeout(() => { cardLimit = 40; cardSearch(); }, 200); });
$("callsets").addEventListener("change", () => { cardLimit = 40; cardSearch(); });
$("cmore").onclick = () => { cardLimit += 60; cardSearch(); };
new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { loadCards(); o.disconnect(); } }).observe($("h-cards"));

/* ---------- words and uploads ---------- */
$("addText").onclick = () => {
  const t = $("tt").value.trim() || "My Binder";
  addLayer({ kind: "text", text: t, font: "Luckiest Guy", size: 1.1, fill: 4, outline: 5, ow: 0.08, x: S.W / 2, y: S.H * 0.14 });
  $("tt").value = "";
};
$("upl").addEventListener("change", e => {
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => {
    // keep a copy small enough to save in the browser
    const im = new Image(); im.onload = () => {
      const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      const png = /png|webp|gif/.test(f.type);
      addLayer({ kind: "upload", data: c.toDataURL(png ? "image/png" : "image/jpeg", 0.88), name: f.name.replace(/\.[^.]+$/, "") || "My picture", w: Math.min(S.W, S.H) * 0.6 });
    }; im.src = rd.result;
  };
  rd.readAsDataURL(f); e.target.value = "";
});

/* ---------- the layer list and the picked layer's settings ---------- */
function layerLabel(L) { return L.kind === "text" ? `“${L.text}”` : L.name || "Picture"; }
function renderLayers() {
  const ul = $("layers"); ul.innerHTML = ""; $("noLayers").hidden = !!S.layers.length;
  [...S.layers].reverse().forEach(L => {
    const li = document.createElement("li"); li.setAttribute("aria-current", L.id === selId ? "true" : "false");
    const thumb = L.kind === "text" ? `<span class="ph">Aa</span>` : `<img alt="" src="${esc(L.kind === "poke" ? (L.pid < 10000 ? SPRITE(L.pid) : ART(L.pid)) : layerSrc(L))}">`;
    const kind = { poke: "Pokémon", card: "Card art" + (L.sub ? " · " + L.sub : ""), upload: "Your picture", text: "Words" }[L.kind];
    li.innerHTML = `${thumb}<div><b>${esc(layerLabel(L))}</b><small>${esc(kind)}</small></div><div class="acts"><button type="button" aria-label="Bring forward" data-a="up">▲</button><button type="button" aria-label="Send back" data-a="down">▼</button><button type="button" aria-label="Remove" data-a="del">✕</button></div>`;
    li.onclick = e => { const a = e.target.closest("button") && e.target.closest("button").dataset.a; if (a === "up") return moveLayer(L.id, 1); if (a === "down") return moveLayer(L.id, -1); if (a === "del") return removeLayer(L.id); selId = L.id; renderLayers(); drawOverlay(); };
    ul.appendChild(li);
  });
  renderSel();
}
function slider(label, min, max, step, get, set, fmt) {
  const d = document.createElement("div"); d.className = "slider";
  d.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}"><span></span>`;
  const inp = d.querySelector("input"), out = d.querySelector("span:last-child");
  const show = () => { inp.value = get(); out.textContent = fmt ? fmt(+inp.value) : inp.value; };
  inp.oninput = () => { set(+inp.value); show(); persist(); draw(); };
  d.refresh = show; show(); return d;
}
function check(label, get, set) { const l = document.createElement("label"); l.className = "check"; l.innerHTML = `<input type="checkbox"> ${label}`; const i = l.querySelector("input"); i.checked = get(); i.onchange = () => { set(i.checked); persist(); draw(); }; return l; }
function swPick(get, set, none) {
  const d = document.createElement("div"); d.className = "swpick";
  const paint = () => { d.innerHTML = ""; if (none) { const b = document.createElement("button"); b.type = "button"; b.className = "none"; b.textContent = "None"; b.title = "None"; b.setAttribute("aria-pressed", get() < 0); b.onclick = () => { set(-1); paint(); persist(); draw(); }; d.appendChild(b); }
    S.colors.forEach((c, i) => { const b = document.createElement("button"); b.type = "button"; b.style.background = c; b.textContent = i + 1; b.title = `Colour ${i + 1}`; b.setAttribute("aria-pressed", get() === i); b.onclick = () => { set(i); paint(); persist(); draw(); }; d.appendChild(b); }); };
  paint(); d.refresh = paint; return d;
}
let selRefreshers = [];
function renderSel(onlyValues) {
  const box = $("selBox"), L = sel();
  if (onlyValues && L && box.dataset.id === String(L.id)) { selRefreshers.forEach(f => f()); return; }
  box.innerHTML = ""; selRefreshers = []; box.hidden = !L; if (!L) return; box.dataset.id = L.id;
  const add = el => { box.appendChild(el); if (el.refresh) selRefreshers.push(el.refresh); return el; };
  const h = document.createElement("h3"); h.textContent = layerLabel(L); box.appendChild(h);
  if (L.kind === "text") {
    const t = document.createElement("input"); t.type = "text"; t.value = L.text; t.oninput = () => { L.text = t.value; persist(); draw(); renderLayersSoon(); }; box.appendChild(t);
    const fs = document.createElement("select"); FONTS.forEach(([v, n]) => { const o = document.createElement("option"); o.value = v; o.textContent = n; o.style.fontFamily = `"${v}"`; fs.appendChild(o); }); fs.value = L.font;
    fs.onchange = () => { L.font = fs.value; document.fonts.load(`40px "${L.font}"`).then(draw); persist(); draw(); }; box.appendChild(fs);
    add(slider("Size", 0.2, 5, 0.05, () => L.size, v => L.size = v, v => v.toFixed(2) + " in"));
    add(slider("Outline", 0, 0.4, 0.01, () => L.ow, v => L.ow = v, v => v.toFixed(2) + " in"));
    const f1 = document.createElement("div"); f1.className = "field"; f1.innerHTML = "<span>Letter colour</span>"; f1.appendChild(add(swPick(() => L.fill, v => L.fill = v))); box.appendChild(f1);
    const f2 = document.createElement("div"); f2.className = "field"; f2.innerHTML = "<span>Outline colour</span>"; f2.appendChild(add(swPick(() => L.outline, v => L.outline = v))); box.appendChild(f2);
  } else {
    add(slider("Size", 0.3, Math.max(S.W, S.H) * 1.6, 0.05, () => L.w, v => L.w = v, v => v.toFixed(1) + " in wide"));
  }
  add(slider("Turn", -180, 180, 1, () => L.rot || 0, v => L.rot = v, v => v + "°"));
  const r1 = document.createElement("div"); r1.className = "row";
  const btn = (t, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn small"; b.textContent = t; b.onclick = fn; r1.appendChild(b); };
  btn("Mirror", () => { L.fx = !L.fx; changed(); });
  btn("Flip upside down", () => { L.fy = !L.fy; changed(); });
  btn("Centre", () => { L.x = S.W / 2; L.y = S.H / 2; changed(); });
  btn("Copy", () => { const c = JSON.parse(JSON.stringify(L)); c.x += 0.4; c.y += 0.4; delete c.id; S.layers.push(Object.assign(c, { id: nextId++ })); selId = c.id; renderLayers(); changed(); });
  btn("Remove", () => removeLayer(L.id));
  box.appendChild(r1);
  box.appendChild(check("Inside the frame window only", () => !!L.clip, v => L.clip = v));
  box.appendChild(check("Behind the frame", () => !!L.behind, v => { L.behind = v; }));
  if (L.kind !== "text") {
    const h2 = document.createElement("h3"); h2.textContent = "Tracing"; box.appendChild(h2);
    add(slider("Paint colours", 1, 16, 1, () => L.colours, v => L.colours = v, v => v === 1 ? "outline" : String(v)));
    add(slider("Smoothing", 0, 6, 1, () => L.smooth, v => L.smooth = v));
    add(slider("Merge specks", 0, 6, 1, () => L.specks, v => L.specks = v, v => ["off", "few", "some", "more", "lots", "most", "all"][v]));
    add(slider("Extra detail lines", 0, 10, 1, () => L.detail, v => L.detail = v, v => v ? String(v) : "off"));
    box.appendChild(check("Trace the art's own dark outlines as single lines", () => L.ink !== false, v => L.ink = v));
    const n = document.createElement("p"); n.className = "note"; n.textContent = "Fewer paint colours and more smoothing give simpler shapes to trace. Extra detail lines add the picture's own edges, like eyes and fur."; box.appendChild(n);
    const R = procCache.size && proc(L, previewRes(L, viewPPI));
    if (R && R.tainted) { const w = document.createElement("p"); w.className = "note warn"; w.textContent = "This picture's site doesn't let the page read its colours, so only its outline shape is traced."; box.appendChild(w); }
  }
  if (L.kind !== "text") {
    const h3 = document.createElement("h3"); h3.textContent = "Crop and shape"; box.appendChild(h3);
    if (L.kind === "card") {
      const seg = document.createElement("div"); seg.className = "seg";
      [["art", "Art box"], ["full", "Full art (no edge)"], ["card", "Whole card"], ["custom", "Custom"]].forEach(([v, n]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.setAttribute("aria-pressed", (L.cropMode || "art") === v); b.onclick = () => { L.cropMode = v; if (CROPS[v]) L.crop = CROPS[v].slice(); renderSel(); changed(); }; seg.appendChild(b); });
      box.appendChild(seg);
    }
    const cr = () => { L.crop = L.crop || cropOf(L).slice(); L.cropMode = "custom"; };
    add(slider("Crop left", 0, 0.45, 0.005, () => cropOf(L)[0], v => { cr(); L.crop[0] = v; }, v => Math.round(v * 100) + "%"));
    add(slider("Crop right", 0, 0.45, 0.005, () => 1 - cropOf(L)[2], v => { cr(); L.crop[2] = 1 - v; }, v => Math.round(v * 100) + "%"));
    add(slider("Crop top", 0, 0.6, 0.005, () => cropOf(L)[1], v => { cr(); L.crop[1] = v; }, v => Math.round(v * 100) + "%"));
    add(slider("Crop bottom", 0, 0.6, 0.005, () => 1 - cropOf(L)[3], v => { cr(); L.crop[3] = 1 - v; }, v => Math.round(v * 100) + "%"));
    const ms = document.createElement("div"); ms.className = "seg";
    [["none", "As is"], ["rect", "Square corners"], ["round", "Round corners"], ["circle", "Circle"], ["oval", "Oval"]].forEach(([v, n]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.setAttribute("aria-pressed", (L.mask || (L.kind === "card" ? "round" : "none")) === v); b.onclick = () => { L.mask = v; renderSel(); changed(); }; ms.appendChild(b); });
    box.appendChild(ms);
  }
}
let rlT = 0; function renderLayersSoon() { clearTimeout(rlT); rlT = setTimeout(() => { const keep = document.activeElement; renderLayers(); if (keep && keep.isConnected) keep.focus(); }, 600); }

/* ---------- background, frame and colour controls ---------- */
function thumbFor(kind, v) {
  const c = document.createElement("canvas"), W = 4, H = 5, k = 24; c.width = W * k; c.height = H * k;
  const x = c.getContext("2d"); x.scale(k, k);
  if (kind === "bg") { for (const s of bgShapes(W, H, Object.assign({}, S.bg, { style: v, scale: S.bg.scale * 0.45 }))) { x.fillStyle = S.colors[s.c]; x.fill(s.p, s.rule || "nonzero"); } }
  else { x.fillStyle = S.colors[0]; x.fillRect(0, 0, W, H); for (const s of frameShapes(W, H, Object.assign({}, S.frame, { style: v, w: S.frame.w * 0.45, r: S.frame.r * 0.45 })).shapes) { x.fillStyle = S.colors[s.c]; x.fill(s.p, s.rule || "nonzero"); } }
  return c;
}
function chipsFor(id, list, kind, get, set) {
  const box = $(id); box.innerHTML = "";
  for (const [v, n] of list) {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.setAttribute("aria-pressed", get() === v);
    b.appendChild(thumbFor(kind, v)); const s = document.createElement("span"); s.textContent = n; b.appendChild(s);
    b.onclick = () => { set(v); box.querySelectorAll(".chip").forEach(x => x.setAttribute("aria-pressed", x === b)); changed(); };
    box.appendChild(b);
  }
}
let thumbsT = 0;
function refreshThumbs() { clearTimeout(thumbsT); thumbsT = setTimeout(() => { chipsFor("bgs", BGS, "bg", () => S.bg.style, v => S.bg.style = v); chipsFor("frames", FRAMES, "frame", () => S.frame.style, v => S.frame.style = v); }, 120); }
function bindRange(id, get, set, fmt) {
  const el = $(id), out = $(id + "V");
  const show = () => { el.value = get(); if (out) out.textContent = fmt ? fmt(+el.value) : el.value; };
  el.oninput = () => { set(+el.value); show(); changed(); if (/^bg|^fr/.test(id)) refreshThumbs(); };
  show(); return show;
}
const showers = [];
function bindAll() {
  const sz = $("size"); sz.innerHTML = ""; C.SIZES.forEach(([v, n, w, h]) => { const o = document.createElement("option"); o.value = v; o.textContent = w ? `${n} (${w} × ${h} in)` : n; sz.appendChild(o); });
  sz.value = S.size;
  sz.onchange = () => { const s = C.SIZES.find(x => x[0] === sz.value); S.size = s[0]; if (s[2]) { scaleTo(s[2], s[3]); } syncSize(); };
  const num = (id, key) => { $(id).onchange = () => { const v = clamp(+$(id).value || S[key], 3, 24); S.size = "custom"; scaleTo(key === "W" ? v : S.W, key === "H" ? v : S.H); syncSize(); }; };
  num("cw", "W"); num("ch", "H");
  showers.push(bindRange("corner", () => S.corner, v => S.corner = v, v => v.toFixed(2) + " in"));
  showers.push(bindRange("safe", () => S.safe, v => S.safe = v, v => v.toFixed(2) + " in"));
  showers.push(bindRange("bgCount", () => S.bg.count, v => S.bg.count = v));
  showers.push(bindRange("bgScale", () => S.bg.scale, v => S.bg.scale = v, v => v.toFixed(2) + "×"));
  showers.push(bindRange("bgAngle", () => S.bg.angle, v => S.bg.angle = v, v => v + "°"));
  showers.push(bindRange("bgK", () => S.bg.k, v => S.bg.k = v));
  $("bgSmooth").checked = S.bg.smooth; $("bgSmooth").onchange = () => { S.bg.smooth = $("bgSmooth").checked; changed(); };
  $("reseed").onclick = () => { S.bg.seed = Math.floor(Math.random() * 1e6); S.frame.seed = Math.floor(Math.random() * 1e6); $("seedV").textContent = "Variation " + S.bg.seed; changed(); refreshThumbs(); };
  $("seedV").textContent = "Variation " + S.bg.seed;
  showers.push(bindRange("frW", () => S.frame.w, v => S.frame.w = v, v => v.toFixed(2) + " in"));
  showers.push(bindRange("frS", () => S.frame.size, v => S.frame.size = v, v => Math.round(v * 100) + "%"));
  showers.push(bindRange("frY", () => S.frame.y, v => S.frame.y = v, v => Math.round(v * 100) + "%"));
  showers.push(bindRange("frR", () => S.frame.r, v => S.frame.r = v, v => v.toFixed(2) + " in"));
  const fp = (id, key, none) => { const el = swPick(() => S.frame[key], v => { S.frame[key] = v; refreshThumbs(); }, none); $(id).replaceWith(el); el.id = id; return el; };
  swRefs = [fp("frBand", "band"), fp("frBand2", "band2"), fp("frFill", "fill", true)];
  // print
  segBind("views", () => S.view, v => { S.view = v; draw(); });
  segBind("pWhat", () => S.print.what, v => S.print.what = v);
  segBind("pTrace", () => S.print.trace, v => { S.print.trace = v; draw(); });
  $("paper").value = S.print.paper; $("paper").onchange = () => { S.print.paper = $("paper").value; paperNote(); persist(); };
  $("dpi").value = String(S.print.dpi); $("dpi").onchange = () => { S.print.dpi = +$("dpi").value; persist(); };
  showers.push(bindRange("lineW", () => S.print.lineW, v => S.print.lineW = v, v => v.toFixed(2) + " pt"));
  for (const [id, key] of [["mirror", "mirror"], ["pChart", "chart"], ["pColor", "color"]]) { $(id).checked = S.print[key]; $(id).onchange = () => { S.print[key] = $(id).checked; persist(); }; }
  paperNote();
}
let swRefs = [];
function segBind(id, get, set) {
  const box = $(id);
  const paint = () => box.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === get()));
  box.querySelectorAll("button").forEach(b => b.onclick = () => { set(b.dataset.v); paint(); persist(); });
  paint();
}
function scaleTo(W, H) { // keep pictures where they were, relative to the cover
  const kx = W / S.W, ky = H / S.H;
  for (const L of S.layers) { L.x *= kx; L.y *= ky; }
  S.W = W; S.H = H;
}
function syncSize() { $("size").value = S.size; $("cw").value = fmtIn(S.W); $("ch").value = fmtIn(S.H); layout(); changed(); paperNote(); }
function paperNote() {
  const p = S.print.paper;
  if (p === "actual") { $("paperNote").textContent = `One ${fmtIn(S.W)} × ${fmtIn(S.H)} inch page, for a print shop, a large-format printer or a big sheet of tracing paper.`; return; }
  const t = C.tilePlan(S.W, S.H, p, 0.25, 0.5);
  $("paperNote").textContent = t.pages === 1 ? `Fits on one ${C.PAPERS[p][2]} sheet (${t.orient}).` : `${t.pages} ${C.PAPERS[p][2]} sheets (${t.orient}, ${t.cols} across and ${t.rows} down). Neighbouring sheets share a half-inch strip with matching marks: trim one sheet on its dashed line, lay it over the next so the marks line up, and tape.`;
}
function renderPalettes() {
  const box = $("pals"); box.innerHTML = "";
  for (const [id, name, cols] of C.PALETTES) {
    const b = document.createElement("button"); b.type = "button"; b.className = "pal"; b.setAttribute("aria-pressed", S.pal === id);
    b.innerHTML = `<span class="sw">${cols.map(c => `<i style="background:${c}"></i>`).join("")}</span><span class="nm">${esc(name)}</span>`;
    b.onclick = () => { S.pal = id; S.colors = cols.slice(); colorsChanged(); };
    box.appendChild(b);
  }
  const mix = $("mix"); mix.innerHTML = "";
  const names = ["Back", "Back 2", "Accent", "Frame", "Light", "Dark"];
  S.colors.forEach((c, i) => {
    const l = document.createElement("label"); l.innerHTML = `<input type="color" value="${c}" aria-label="Colour ${i + 1}, ${names[i]}">${i + 1} · ${names[i]}`;
    l.querySelector("input").oninput = e => { S.colors[i] = e.target.value; S.pal = "custom"; box.querySelectorAll(".pal").forEach(x => x.setAttribute("aria-pressed", "false")); colorsSoft(); };
    mix.appendChild(l);
  });
}
function colorsSoft() { swRefs.forEach(r => r.refresh && r.refresh()); selRefreshers.forEach(f => f()); refreshThumbs(); changed(); }
function colorsChanged() { renderPalettes(); colorsSoft(); }
$("fromArt").onclick = () => {
  const L = sel(); if (!L || L.kind === "text") return ($("colStatus").textContent = "Tap a Pokémon, card or picture on the cover first.");
  const R = proc(L, 400); if (!R || !R.centres.length) return ($("colStatus").textContent = "That picture is still loading. Try again in a moment.");
  $("colStatus").textContent = "";
  // the six most used colours, sorted light to dark, with the lightest as the background
  const cs = R.centres.slice(0, 6).map(c => C.rgbToHex(c[0], c[1], c[2]));
  while (cs.length < 6) cs.push(S.colors[cs.length]);
  const byL = cs.slice().sort((a, b) => C.luminance(C.hexToRgb(b)) - C.luminance(C.hexToRgb(a)));
  S.colors = [byL[1], byL[2], byL[3], byL[4], byL[0], byL[5]]; S.pal = "custom"; colorsChanged();
};
$("fromType").onclick = () => {
  const L = sel(); if (!L || L.kind !== "poke") return ($("colStatus").textContent = "Tap a Pokémon on the cover first.");
  $("colStatus").textContent = "";
  const t = (L.ty || [])[0], id = C.TYPE_PAL[t], p = C.PALETTES.find(x => x[0] === id); if (!p) return;
  S.pal = p[0]; S.colors = p[2].slice(); colorsChanged();
};
function status(t) { $("pStatus").textContent = t; }

/* ---------- paint chart ---------- */
let chartT = 0;
function renderChartSoon() { clearTimeout(chartT); chartT = setTimeout(renderChart, 700); }
let lastChart = null;
function renderChart() {
  try {
    const k = 30, r = renderLines(Math.round(S.W * k), Math.round(S.H * k), k, { trace: S.print.trace, numbers: false, lineW: 1, resOf: L => previewRes(L, viewPPI) });
    lastChart = r.chart;
    $("chart").innerHTML = r.chart.list.map((p, i) => `<div><i style="background:${p.hex};color:${C.luminance(p.rgb) > 0.55 ? "#000" : "#fff"}">${i + 1}</i><span>${esc(p.name)}<br><span class="muted">${p.hex}</span></span></div>`).join("") || '<p class="note">Add something to the cover to see its colours.</p>';
  } catch (x) { /* pictures still loading */ }
}

/* ---------- printing ---------- */
const PDF_JS = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
function loadPdf() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((res, rej) => { const s = document.createElement("script"); s.src = PDF_JS; s.onload = () => res(window.jspdf.jsPDF); s.onerror = () => rej(new Error("The PDF maker didn't load. Check the connection and try again.")); document.head.appendChild(s); });
}
async function allPictures() { await Promise.all(S.layers.filter(l => l.kind !== "text").map(l => loadImg(layerSrc(l)))); await document.fonts.ready; }
async function printCanvas(what) {
  const ppi = S.print.dpi, Wp = Math.round(S.W * ppi), Hp = Math.round(S.H * ppi), resOf = L => printRes(L, ppi);
  let canvas, chart = null;
  if (what === "color") {
    canvas = document.createElement("canvas"); canvas.width = Wp; canvas.height = Hp; const x = canvas.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, Wp, Hp);
    renderColour(x, ppi, false, resOf);
    x.save(); x.scale(ppi, ppi); x.lineWidth = 1 / 72; x.strokeStyle = "#999"; x.stroke(coverPath(S.W, S.H)); x.restore();
  } else {
    const r = renderLines(Wp, Hp, ppi, { trace: S.print.trace, numbers: what === "numbers", lineW: S.print.lineW, resOf }); canvas = r.canvas; chart = r.chart;
  }
  if (S.print.mirror) { const m = document.createElement("canvas"); m.width = Wp; m.height = Hp; const x = m.getContext("2d"); x.translate(Wp, 0); x.scale(-1, 1); x.drawImage(canvas, 0, 0); canvas = m; }
  return { canvas, chart, ppi };
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function savePdf() {
  const btn = $("savePdf"); btn.disabled = true;
  try {
    status("Getting the pictures…"); await allPictures();
    const JsPDF = await loadPdf();
    status("Drawing the lines at full size… this can take a little while."); await wait(30);
    const main = await printCanvas(S.print.what);
    const P = S.print.paper, W = S.W, H = S.H; let doc;
    const title = `${S.print.what === "color" ? "Colour" : "Tracing lines"} · ${fmtIn(W)} × ${fmtIn(H)} in cover${S.print.mirror ? " · mirrored" : ""}`;
    const scaleSquare = (x, y) => { doc.setDrawColor(0); doc.setLineWidth(0.01); doc.rect(x, y, 1, 1); doc.setFontSize(7); doc.setTextColor(90); doc.text("1 in", x + 1.08, y + 0.55); };
    if (P === "actual") {
      doc = new JsPDF({ unit: "in", format: [W, H], orientation: W > H ? "landscape" : "portrait", compress: true });
      doc.addImage(main.canvas, "PNG", 0, 0, W, H, undefined, "FAST");
      scaleSquare(0.35, H - 1.5);
    } else {
      const margin = 0.25, plan = C.tilePlan(W, H, P, margin, 0.5);
      doc = new JsPDF({ unit: "in", format: [plan.pw, plan.ph], orientation: plan.orient, compress: true });
      plan.tiles.forEach((t, i) => {
        if (i) doc.addPage([plan.pw, plan.ph], plan.orient);
        // in a mirrored print the columns read right to left
        const sx = S.print.mirror ? W - t.x - t.w : t.x;
        const piece = document.createElement("canvas"); piece.width = Math.round(t.w * main.ppi); piece.height = Math.round(t.h * main.ppi);
        piece.getContext("2d").drawImage(main.canvas, Math.round(sx * main.ppi), Math.round(t.y * main.ppi), piece.width, piece.height, 0, 0, piece.width, piece.height);
        const ox = margin, oy = margin;
        doc.addImage(piece, S.print.what === "color" ? "JPEG" : "PNG", ox, oy, t.w, t.h, undefined, "FAST");
        doc.setDrawColor(140); doc.setLineWidth(0.008);
        doc.setLineDashPattern([0.08, 0.06], 0);
        const ovx = plan.overX, ovy = plan.overY;
        // dashed trim lines where this sheet's shared strip starts
        if (t.c > 0) doc.line(ox + ovx, oy, ox + ovx, oy + t.h);
        if (t.r > 0) doc.line(ox, oy + ovy, ox + t.w, oy + ovy);
        doc.setLineDashPattern([], 0); doc.rect(ox, oy, t.w, t.h);
        // matching marks in the shared strips, at the same spots on both sheets
        const mark = (x, y) => { const s = 0.12; doc.setDrawColor(0); doc.setLineWidth(0.01); doc.line(x - s, y, x + s, y); doc.line(x, y - s, x, y + s); doc.circle(x, y, 0.06); };
        const sharedX = [], sharedY = [];
        if (t.c > 0) sharedX.push(ovx / 2); if (t.c < plan.cols - 1) sharedX.push(t.w - ovx / 2);
        if (t.r > 0) sharedY.push(ovy / 2); if (t.r < plan.rows - 1) sharedY.push(t.h - ovy / 2);
        for (const mx of sharedX) for (const fy of [0.2, 0.5, 0.8]) { const absY = t.y + t.h * fy, ay = Math.round(absY * 4) / 4; if (ay > t.y && ay < t.y + t.h) mark(ox + mx, oy + ay - t.y); }
        for (const my of sharedY) for (const fx of [0.2, 0.5, 0.8]) { const absX = t.x + t.w * fx, ax = Math.round(absX * 4) / 4; if (ax > t.x && ax < t.x + t.w) mark(ox + ax - t.x, oy + my); }
        doc.setFontSize(8); doc.setTextColor(90);
        doc.text(`Sheet ${i + 1} of ${plan.tiles.length} · row ${t.r + 1}, column ${t.c + 1} · ${title}`, ox, plan.ph - 0.1);
        if (plan.aw - t.w >= 1.5) scaleSquare(ox + t.w + 0.2, oy + 0.1);
        else if (plan.ah - t.h >= 1.2) scaleSquare(ox, oy + t.h + 0.1);
      });
      // a map of how the sheets fit together
      doc.addPage([8.5, 11], "portrait");
      doc.setFontSize(14); doc.setTextColor(0); doc.text("How the sheets fit together", 0.75, 0.9);
      scaleSquare(6.6, 0.55);
      const k = Math.min(6 / W, 7 / H), mx = 0.75, my = 1.3;
      doc.setDrawColor(0); doc.setLineWidth(0.015); doc.rect(mx, my, W * k, H * k);
      plan.tiles.forEach((t, i) => { const x = S.print.mirror ? W - t.x - t.w : t.x; doc.setDrawColor(120); doc.rect(mx + x * k, my + t.y * k, t.w * k, t.h * k); doc.setFontSize(12); doc.setTextColor(60); doc.text(String(i + 1), mx + (x + t.w / 2) * k, my + (t.y + t.h / 2) * k, { align: "center" }); });
      doc.setFontSize(10); doc.setTextColor(40);
      doc.text(doc.splitTextToSize("Print at 100% (Actual size). Check the 1 inch square on sheet 1 with a ruler. Trim each sheet on its dashed line, lay it over its neighbour so the cross marks line up, and tape it on the back.", 6.8), mx, my + H * k + 0.4);
    }
    if (S.print.chart) {
      const chart = main.chart || lastChart || C.paintList(S.colors);
      doc.addPage([8.5, 11], "portrait"); doc.setFontSize(14); doc.setTextColor(0); doc.text("Paint chart", 0.75, 0.9);
      doc.setFontSize(9); doc.setTextColor(80); doc.text("Numbers match the numbers on the Lines + numbers print.", 0.75, 1.15);
      chart.list.forEach((p, i) => {
        const col = i % 3, row = Math.floor(i / 3), x = 0.75 + col * 2.45, y = 1.5 + row * 0.62;
        if (y > 10.2) return;
        doc.setFillColor(p.rgb[0], p.rgb[1], p.rgb[2]); doc.setDrawColor(120); doc.setLineWidth(0.01); doc.rect(x, y, 0.5, 0.5, "FD");
        doc.setFontSize(12); doc.setTextColor(0); doc.text(String(i + 1), x + 0.65, y + 0.22); doc.setFontSize(9); doc.setTextColor(60); doc.text(`${p.name} · ${p.hex}`, x + 0.65, y + 0.42);
      });
    }
    if (S.print.color && S.print.what !== "color") {
      status("Adding the colour page…"); await wait(20);
      const k = 100, cvs = document.createElement("canvas"); cvs.width = Math.round(W * k); cvs.height = Math.round(H * k);
      const x = cvs.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, cvs.width, cvs.height); renderColour(x, k, false, L => printRes(L, 100));
      doc.addPage([8.5, 11], "portrait"); doc.setFontSize(14); doc.setTextColor(0); doc.text("Colour reference", 0.75, 0.9);
      const s = Math.min(7 / W, 9.2 / H); doc.addImage(cvs, "JPEG", 0.75, 1.2, W * s, H * s, undefined, "FAST");
    }
    status("Saving…"); await wait(10);
    const name = `binder-cover-${S.print.what}-${fmtIn(W)}x${fmtIn(H)}.pdf`;
    const blob = doc.output("blob"); download(blob, name);
    status(`Saved ${name}. Print it at 100% (Actual size).`);
  } catch (e) { console.error(e); status("Couldn't make the PDF: " + (e.message || e) + (/memory|allocation|invalid/i.test(String(e.message)) ? " Try 150 or 200 dpi." : "")); }
  btn.disabled = false;
}
async function savePng() {
  const btn = $("savePng"); btn.disabled = true;
  try {
    status("Drawing…"); await allPictures(); await wait(20);
    const main = await printCanvas(S.print.what);
    const blob = await new Promise(r => main.canvas.toBlob(r, "image/png"));
    const name = `binder-cover-${S.print.what}-${fmtIn(S.W)}x${fmtIn(S.H)}-${main.ppi}dpi.png`;
    download(blob, name); status(`Saved ${name} at ${main.ppi} dpi: print it at that size, or at 100% from an app that reads the size.`);
  } catch (e) { status("Couldn't make the picture: " + (e.message || e)); }
  btn.disabled = false;
}
function download(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener"; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$("savePdf").onclick = savePdf; $("savePng").onclick = savePng;

/* ---------- my covers ---------- */
function loadDesigns() { try { return JSON.parse(localStorage.getItem(DKEY) || "[]"); } catch (x) { return []; } }
function storeDesigns(d) { try { localStorage.setItem(DKEY, JSON.stringify(d)); return true; } catch (x) { return false; } }
function renderDesigns() {
  const box = $("designs"), list = loadDesigns(); box.innerHTML = "";
  list.forEach((d, i) => {
    const el = document.createElement("div");
    el.innerHTML = `<img alt="Open ${esc(d.name)}" src="${d.thumb || ""}"><b>${esc(d.name)}</b><div class="row"><button type="button" data-a="open">Open</button><button type="button" data-a="del">Delete</button></div>`;
    el.onclick = e => { const a = e.target.closest("[data-a]") ? e.target.closest("[data-a]").dataset.a : (e.target.tagName === "IMG" ? "open" : ""); if (a === "open") { S = Object.assign(fresh(), JSON.parse(JSON.stringify(d.state))); selId = null; S.layers.forEach(L => nextId = Math.max(nextId, L.id + 1)); startUp(); status(""); } if (a === "del") { const l = loadDesigns(); l.splice(i, 1); storeDesigns(l); renderDesigns(); } };
    box.appendChild(el);
  });
}
$("saveDesign").onclick = () => {
  const name = $("dname").value.trim() || `Cover ${new Date().toLocaleDateString()}`;
  const t = document.createElement("canvas"), k = 14; t.width = Math.round(S.W * k); t.height = Math.round(S.H * k);
  renderColour(t.getContext("2d"), k, false, L => 200);
  const list = loadDesigns().filter(d => d.name !== name);
  list.unshift({ name, state: JSON.parse(JSON.stringify(S)), thumb: t.toDataURL("image/jpeg", 0.7) });
  if (!storeDesigns(list.slice(0, 30))) { if (!storeDesigns(list.slice(0, 30).map(d => Object.assign({}, d, { state: Object.assign({}, d.state, { layers: d.state.layers.filter(l => l.kind !== "upload") }) })))) return; }
  $("dname").value = ""; renderDesigns();
};
$("newCover").onclick = () => { const keep = { size: S.size, W: S.W, H: S.H, corner: S.corner, safe: S.safe, print: S.print }; S = Object.assign(fresh(), keep); selId = null; startUp(); };

/* ---------- start ---------- */
function startUp() {
  bindAll(); renderPalettes(); refreshThumbs(); renderLayers(); syncSize();
  showers.forEach(f => f()); $("bgSmooth").checked = S.bg.smooth;
  for (const L of S.layers) if (L.kind !== "text") loadImg(layerSrc(L));
  renderDesigns();
}
window.addEventListener("resize", () => { layout(); draw(); });
document.fonts && document.fonts.ready.then(draw);
FONTS.forEach(([f]) => document.fonts && document.fonts.load(`40px "${f}"`).catch(() => {}));
startUp();
