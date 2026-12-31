// Binder Cover Lab: the parts that don't need a page (picture-to-regions, line finding, numbering,
// page tiling, palettes). The page uses it as window.CoverCalc; node uses it in tools/test_cover.js.
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CoverCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- sizes ---------- */
  // Typical front-cover sizes in inches (width, height). Generic brands vary, so each one can be changed.
  const SIZES = [
    ["p9", "9-pocket binder", 10.5, 12.5],
    ["p9tl", "9-pocket toploader binder", 11.5, 13.5],
    ["p4", "2x2 trade binder", 7, 9.5],
    ["vx9", "Vault X 9-pocket zip", 10.2, 13.8],
    ["vx4", "Vault X 4-pocket zip", 7.1, 9.8],
    ["custom", "Custom size", 0, 0],
  ];
  const PAPERS = { letter: [8.5, 11, "Letter"], a4: [8.27, 11.69, "A4"], legal: [8.5, 14, "Legal"], tabloid: [11, 17, "Tabloid (11 × 17)"], a3: [11.69, 16.54, "A3"] };

  /* ---------- seeded random ---------- */
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  /* ---------- colours ---------- */
  function hexToRgb(h) { h = String(h || "").replace("#", ""); if (h.length === 3) h = h.split("").map(x => x + x).join(""); const n = parseInt(h, 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgbToHex(r, g, b) { return "#" + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join(""); }
  function dist2(a, b) { const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2]; return dr * dr * 0.3 + dg * dg * 0.59 + db * db * 0.11; }
  function toLab(c) {
    const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const r = f(c[0]), g = f(c[1]), b = f(c[2]);
    const x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
    const h = t => t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
    return [116 * h(y) - 16, 500 * (h(x) - h(y)), 200 * (h(y) - h(z))];
  }
  function deltaE(a, b) { const p = toLab(a), q = toLab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
  function luminance(c) { return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255; }
  // A short plain name for a colour, so a paint chart reads "dark red", not only a hex code.
  const NAMES = [["black", 20, 20, 20], ["white", 250, 250, 250], ["grey", 128, 128, 128], ["light grey", 200, 200, 200], ["dark grey", 70, 70, 70],
    ["red", 220, 40, 40], ["dark red", 130, 20, 25], ["pink", 245, 150, 190], ["hot pink", 235, 60, 150], ["orange", 245, 135, 30], ["peach", 250, 195, 150],
    ["yellow", 250, 215, 40], ["pale yellow", 250, 240, 160], ["gold", 215, 165, 40], ["brown", 130, 80, 40], ["tan", 205, 165, 115], ["cream", 245, 235, 210],
    ["lime", 170, 220, 60], ["green", 50, 160, 70], ["dark green", 25, 90, 45], ["mint", 160, 230, 190], ["olive", 120, 125, 45], ["teal", 30, 150, 150],
    ["turquoise", 70, 210, 200], ["sky blue", 120, 190, 240], ["blue", 40, 100, 220], ["navy", 25, 40, 100], ["lavender", 190, 170, 235], ["purple", 120, 60, 180],
    ["violet", 160, 90, 200], ["dark purple", 65, 30, 95], ["magenta", 200, 50, 190], ["beige", 225, 205, 170], ["salmon", 245, 130, 110], ["maroon", 100, 25, 45]];
  function colourName(hex) {
    const c = hexToRgb(hex); let best = NAMES[0], bd = Infinity;
    for (const n of NAMES) { const d = deltaE(c, [n[1], n[2], n[3]]); if (d < bd) { bd = d; best = n; } }
    return best[0];
  }

  // Six colours per palette: background, second background, accent, frame, light, dark.
  const PALETTES = [
    ["pokeball", "Poké Ball", ["#f4f1ea", "#e23b2e", "#2b2b2b", "#e23b2e", "#ffffff", "#1d1d1d"]],
    ["fire", "Fire", ["#ffb347", "#f26b21", "#c62a1b", "#7a1712", "#ffe08a", "#2b1410"]],
    ["water", "Water", ["#8fd3fe", "#3d8fd8", "#1d4f9c", "#0d2a5c", "#e6f6ff", "#0a1a33"]],
    ["grass", "Grass", ["#c9ec8e", "#79c35a", "#3f8a3a", "#1f5129", "#f2fbe0", "#14281a"]],
    ["electric", "Electric", ["#fff27a", "#f7d02c", "#e59a11", "#3a3a3a", "#fffbe0", "#1c1c1c"]],
    ["psychic", "Psychic", ["#ffc1dc", "#f95587", "#b8336a", "#5c1a46", "#fff0f6", "#2a0d21"]],
    ["ice", "Ice", ["#dff7f7", "#96d9d6", "#4fa3c7", "#2b5e8a", "#ffffff", "#10283d"]],
    ["dragon", "Dragon", ["#b9a7f5", "#6f35fc", "#3e1d9e", "#d8a33a", "#efe9ff", "#170b3b"]],
    ["dark", "Dark", ["#8c7b6b", "#4f3f34", "#2a211b", "#c9a227", "#e8e0d6", "#120d0a"]],
    ["fairy", "Fairy", ["#ffe1ef", "#f4a6d0", "#d685ad", "#8a4f7d", "#ffffff", "#3a1e33"]],
    ["ghost", "Ghost", ["#b9a2d9", "#735797", "#4a3366", "#2a1b3d", "#efe6fa", "#120a1c"]],
    ["fighting", "Fighting", ["#f2b38a", "#c22e28", "#7d1d1a", "#3d2a20", "#fde6d6", "#1e1210"]],
    ["steel", "Steel", ["#e4e6ee", "#b7b7ce", "#7f849c", "#4a4f62", "#ffffff", "#1d2029"]],
    ["ground", "Ground", ["#f4dc9b", "#e2bf65", "#a97f35", "#5b4320", "#fff6dc", "#2a1f0f"]],
    ["rock", "Rock", ["#dcd09a", "#b6a136", "#7a6b22", "#4a4130", "#f6f1da", "#221d12"]],
    ["poison", "Poison", ["#d9a6e0", "#a33ea1", "#6b1f6a", "#3d1340", "#f6e4f7", "#1c0a1d"]],
    ["bug", "Bug", ["#dfeb8f", "#a6b91a", "#6b7a10", "#3c4510", "#f7fbdc", "#1c210a"]],
    ["flying", "Flying", ["#d9cffc", "#a98ff3", "#6f5cc4", "#3b3170", "#ffffff", "#17132e"]],
    ["normal", "Normal", ["#e8e4d2", "#a8a77a", "#6f6e4e", "#3d3c2c", "#ffffff", "#1c1b14"]],
    ["gameboy", "Game Boy", ["#c4cfa1", "#8b956d", "#4d533c", "#1f1f1f", "#e3ebc6", "#0f120b"]],
    ["sunset", "Sunset", ["#ffd27a", "#ff8a5b", "#e8416f", "#5a2a82", "#fff1d6", "#1e1033"]],
    ["night", "Night sky", ["#1b2a59", "#2f4b8f", "#7f6bd1", "#f2c94c", "#e8ecff", "#0a0f24"]],
    ["pastel", "Pastel", ["#fbe3e8", "#cdeefd", "#d9f5d0", "#f9dfa7", "#ffffff", "#5b6b7a"]],
    ["mono", "Black & white", ["#ffffff", "#d9d9d9", "#8c8c8c", "#1a1a1a", "#ffffff", "#000000"]],
  ];
  // PokeAPI type numbers to palette ids
  const TYPE_PAL = [null, "normal", "fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel", "fire", "water", "grass", "electric", "psychic", "ice", "dragon", "dark", "fairy"];

  /* ---------- picture to regions ---------- */
  // Blur the colour of an RGBA picture (two passes of a box blur, alpha untouched).
  function blurRGB(px, w, h, r) {
    if (r < 1) return;
    const tmp = new Float32Array(w * h * 3), src = new Float32Array(w * h * 3);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) { src[i * 3] = px[j]; src[i * 3 + 1] = px[j + 1]; src[i * 3 + 2] = px[j + 2]; }
    const pass = (a, b, horiz) => {
      const n = horiz ? w : h, m = horiz ? h : w;
      for (let line = 0; line < m; line++) {
        for (let ch = 0; ch < 3; ch++) {
          let sum = 0; const at = k => ((horiz ? line * w + k : k * w + line) * 3 + ch);
          for (let k = -r; k <= r; k++) sum += a[at(Math.max(0, Math.min(n - 1, k)))];
          for (let k = 0; k < n; k++) {
            b[at(k)] = sum / (2 * r + 1);
            sum += a[at(Math.min(n - 1, k + r + 1))] - a[at(Math.max(0, k - r))];
          }
        }
      }
    };
    for (let it = 0; it < 2; it++) { pass(src, tmp, true); pass(tmp, src, false); }
    for (let i = 0, j = 0; i < w * h; i++, j += 4) { px[j] = src[i * 3]; px[j + 1] = src[i * 3 + 1]; px[j + 2] = src[i * 3 + 2]; }
  }

  // k-means on the opaque pixels. Returns the centres, most used first. Same picture, same answer.
  function kmeans(px, w, h, k, seed) {
    const rand = rng(seed || 7), sample = [];
    const step = Math.max(1, Math.floor((w * h) / 20000));
    for (let i = 0; i < w * h; i += step) { const j = i * 4; if (px[j + 3] > 128) sample.push([px[j], px[j + 1], px[j + 2]]); }
    if (!sample.length) return [];
    k = Math.max(1, Math.min(k, sample.length));
    const cs = [sample[Math.floor(rand() * sample.length)].slice()];
    const d = new Float64Array(sample.length).fill(Infinity);
    while (cs.length < k) { // k-means++ start
      let tot = 0; const last = cs[cs.length - 1];
      for (let i = 0; i < sample.length; i++) { const v = dist2(sample[i], last); if (v < d[i]) d[i] = v; tot += d[i]; }
      if (tot <= 0) break;
      let r = rand() * tot, i = 0; for (; i < sample.length - 1; i++) { r -= d[i]; if (r <= 0) break; }
      cs.push(sample[i].slice());
    }
    const asg = new Int32Array(sample.length);
    for (let it = 0; it < 10; it++) {
      const acc = cs.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < sample.length; i++) {
        let b = 0, bd = Infinity; for (let c = 0; c < cs.length; c++) { const v = dist2(sample[i], cs[c]); if (v < bd) { bd = v; b = c; } }
        asg[i] = b; const a = acc[b]; a[0] += sample[i][0]; a[1] += sample[i][1]; a[2] += sample[i][2]; a[3]++;
      }
      cs.forEach((c, i) => { const a = acc[i]; if (a[3]) { c[0] = a[0] / a[3]; c[1] = a[1] / a[3]; c[2] = a[2] / a[3]; } c[3] = a[3]; });
    }
    return cs.filter(c => c[3] > 0).sort((a, b) => b[3] - a[3]).map(c => [Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), c[3] / sample.length]);
  }

  const CLEAR = 255; // label for see-through pixels
  function assign(px, w, h, centres) {
    const lab = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) {
      if (px[j + 3] <= 128 || !centres.length) { lab[i] = CLEAR; continue; }
      const p = [px[j], px[j + 1], px[j + 2]]; let b = 0, bd = Infinity;
      for (let c = 0; c < centres.length; c++) { const v = dist2(p, centres[c]); if (v < bd) { bd = v; b = c; } }
      lab[i] = b;
    }
    return lab;
  }
  // Each pixel takes the label most of its 3x3 neighbours have: smooths ragged region edges.
  function majority(lab, w, h) {
    const out = new Uint8Array(lab), cnt = new Uint16Array(256);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x; if (lab[i] === CLEAR) continue;
      let best = lab[i], bc = 0; const seen = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const l = lab[i + dy * w + dx]; if (l === CLEAR) continue; if (!cnt[l]) seen.push(l); cnt[l]++; }
      for (const l of seen) { if (cnt[l] > bc) { bc = cnt[l]; best = l; } }
      for (const l of seen) cnt[l] = 0;
      if (bc >= 5) out[i] = best;
    }
    return out;
  }
  // Connected regions of one label (4-neighbour). Returns region id per pixel and each region's size.
  function regions(lab, w, h) {
    const id = new Int32Array(w * h).fill(-1), size = [], label = [], stack = new Int32Array(w * h);
    let n = 0;
    for (let s = 0; s < w * h; s++) {
      if (id[s] !== -1) continue;
      const L = lab[s]; let top = 0, cnt = 0; stack[top++] = s; id[s] = n;
      while (top) {
        const i = stack[--top]; cnt++; const x = i % w;
        if (x > 0 && id[i - 1] === -1 && lab[i - 1] === L) { id[i - 1] = n; stack[top++] = i - 1; }
        if (x < w - 1 && id[i + 1] === -1 && lab[i + 1] === L) { id[i + 1] = n; stack[top++] = i + 1; }
        if (i >= w && id[i - w] === -1 && lab[i - w] === L) { id[i - w] = n; stack[top++] = i - w; }
        if (i < w * h - w && id[i + w] === -1 && lab[i + w] === L) { id[i + w] = n; stack[top++] = i + w; }
      }
      size.push(cnt); label.push(L); n++;
    }
    return { id, size, label, n };
  }
  // Fold regions smaller than minArea into the neighbour they touch most, so the tracing has no specks.
  function dropSpecks(lab, w, h, minArea) {
    for (let pass = 0; pass < 3; pass++) {
      const R = regions(lab, w, h); let changed = 0;
      const small = new Uint8Array(R.n); for (let r = 0; r < R.n; r++) small[r] = R.label[r] !== CLEAR && R.size[r] < minArea ? 1 : 0;
      const votes = new Map();
      for (let i = 0; i < w * h; i++) {
        const r = R.id[i]; if (!small[r]) continue; const x = i % w;
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * h - w ? i + w : -1];
        for (const j of nb) {
          if (j < 0) continue; const rj = R.id[j]; if (rj === r || R.label[rj] === CLEAR) continue;
          let m = votes.get(r); if (!m) votes.set(r, m = new Map());
          const key = R.label[rj]; m.set(key, (m.get(key) || 0) + 1);
        }
      }
      const to = new Int16Array(R.n).fill(-1);
      for (const [r, m] of votes) { let b = -1, bc = 0; for (const [l, c] of m) if (c > bc) { bc = c; b = l; } to[r] = b; }
      for (let i = 0; i < w * h; i++) { const t = to[R.id[i]]; if (t >= 0) { lab[i] = t; changed++; } }
      if (!changed) break;
    }
    return lab;
  }
  // Distance from each pixel to the edge of its own region (chamfer), and each region's widest point.
  function regionDepth(R, w, h) {
    const INF = 1e9, d = new Float32Array(w * h), id = R.id;
    for (let i = 0; i < w * h; i++) {
      const x = i % w, v = id[i];
      d[i] = (x === 0 || x === w - 1 || i < w || i >= w * h - w || id[i - 1] !== v || id[i + 1] !== v || id[i - w] !== v || id[i + w] !== v) ? 0 : INF;
    }
    for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.414, d[i - w + 1] + 1.414); }
    for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; if (d[i]) d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.414, d[i + w - 1] + 1.414); }
    const max = new Float32Array(R.n); for (let i = 0; i < w * h; i++) if (d[i] > max[id[i]]) max[id[i]] = d[i];
    return { d, max };
  }
  // Official art and card art draw their shapes with dark outlines. Traced as regions, each outline
  // would give two lines side by side, so thin dark regions become ink: one line where the outline was,
  // and their pixels join the shape next to them.
  function takeInk(lab, centres, w, h, thin) {
    const ink = new Uint8Array(w * h), R = regions(lab, w, h), D = regionDepth(R, w, h);
    const lum = c => c ? luminance(c) : 1;
    // share of each region that is within `thin` of its edge
    const thinCount = new Float32Array(R.n); for (let i = 0; i < w * h; i++) if (D.d[i] <= thin) thinCount[R.id[i]]++;
    const isInk = new Uint8Array(R.n);
    for (let r = 0; r < R.n; r++) { const L = R.label[r]; if (L === CLEAR) continue; if (lum(centres[L]) < 0.42 && thinCount[r] / R.size[r] > 0.55) isInk[r] = 1; }
    // the soft mid-tone rim a drawn outline leaves beside it is ink too, when it is thin and touches ink
    const touches = new Uint8Array(R.n);
    for (let i = 0; i < w * h; i++) { const r = R.id[i]; if (isInk[r]) continue; const x = i % w; if ((x > 0 && isInk[R.id[i - 1]]) || (x < w - 1 && isInk[R.id[i + 1]]) || (i >= w && isInk[R.id[i - w]]) || (i < w * h - w && isInk[R.id[i + w]])) touches[r] = 1; }
    for (let r = 0; r < R.n; r++) { const L = R.label[r]; if (L === CLEAR || isInk[r] || !touches[r]) continue; if (lum(centres[L]) < 0.62 && D.max[r] <= thin) isInk[r] = 2; }
    let any = 0;
    for (let i = 0; i < w * h; i++) { const k = isInk[R.id[i]]; if (k === 2 || (k === 1 && D.d[i] <= thin)) { ink[i] = 1; any = 1; } }
    if (!any) return null;
    // hand ink pixels to the coloured shape beside them (spreading in from the shapes, not from see-through)
    const q = new Int32Array(w * h); let qh = 0, qt = 0; const done = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) if (!ink[i]) { done[i] = 1; if (lab[i] !== CLEAR) q[qt++] = i; }
    while (qh < qt) {
      const p = q[qh++], x = p % w;
      for (const j of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < w * h - w ? p + w : -1]) {
        if (j < 0 || done[j]) continue; done[j] = 1; lab[j] = lab[p]; q[qt++] = j;
      }
    }
    for (let i = 0; i < w * h; i++) if (!done[i]) lab[i] = CLEAR;
    return ink;
  }

  // The whole picture-to-regions step. px is RGBA (changed in place by the blur).
  // colours: how many paint colours (1 = just the silhouette). smooth: 0 to 5. specks: 0 to 5.
  function toRegions(px, w, h, opts) {
    opts = opts || {};
    const k = Math.max(1, Math.min(16, opts.colours || 6));
    const orig = opts.keepOriginal ? new Uint8ClampedArray(px) : null;
    blurRGB(px, w, h, Math.round((opts.smooth == null ? 2 : opts.smooth) * Math.max(w, h) / 700));
    const centres = kmeans(px, w, h, k, opts.seed);
    let lab = assign(px, w, h, centres);
    for (let i = 0; i < 2; i++) lab = majority(lab, w, h);
    const ink = opts.ink === false || k < 2 ? null : takeInk(lab, centres, w, h, Math.max(1.5, Math.max(w, h) / 260));
    const specks = opts.specks == null ? 2 : opts.specks;
    dropSpecks(lab, w, h, Math.max(4, Math.round(w * h * 0.00012 * specks * specks)));
    return { lab, centres, w, h, orig, ink };
  }

  // Detail lines from a picture (Sobel edges on the grey picture). strength 1 (only strong edges) to 10 (many).
  function detailLines(px, w, h, strength) {
    const g = new Float32Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) g[i] = px[j + 3] > 128 ? 0.299 * px[j] + 0.587 * px[j + 1] + 0.114 * px[j + 2] : 255;
    const out = new Uint8Array(w * h), mag = new Float32Array(w * h);
    let max = 1;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = -g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1] + g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1];
      const gy = -g[i - w - 1] - 2 * g[i - w] - g[i - w + 1] + g[i + w - 1] + 2 * g[i + w] + g[i + w + 1];
      const m = Math.sqrt(gx * gx + gy * gy); mag[i] = m; if (m > max) max = m;
    }
    const t = max * (0.62 - Math.max(1, Math.min(10, strength)) * 0.05);
    for (let i = 0; i < w * h; i++) if (mag[i] > t) out[i] = 1;
    // drop edge bits shorter than a few pixels
    const R = regions(out, w, h), keep = Math.max(6, Math.round(Math.max(w, h) / 80));
    for (let i = 0; i < w * h; i++) if (out[i] && R.size[R.id[i]] < keep) out[i] = 0;
    return out;
  }

  /* ---------- lines from a picture of region ids ---------- */
  // ids: Uint32Array of region ids per pixel (0 means paper). Marks a pixel where its id differs from
  // the pixel right of it or below it, then thickens the line to `width` pixels.
  function boundaries(ids, w, h, width) {
    const m = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, v = ids[i];
      if ((x < w - 1 && ids[i + 1] !== v) || (y < h - 1 && ids[i + w] !== v)) m[i] = 1;
    }
    return thicken(m, w, h, width);
  }
  function thicken(m, w, h, width) {
    const r = Math.max(0, Math.round((width - 1) / 2));
    if (!r) return m;
    const a = new Uint8Array(w * h), b = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let cnt = 0; const row = y * w;
      for (let x = 0; x < Math.min(r, w); x++) cnt += m[row + x];
      for (let x = 0; x < w; x++) {
        if (x + r < w) cnt += m[row + x + r];
        if (x - r - 1 >= 0) cnt -= m[row + x - r - 1];
        if (cnt > 0) a[row + x] = 1;
      }
    }
    for (let x = 0; x < w; x++) {
      let cnt = 0;
      for (let y = 0; y < Math.min(r, h); y++) cnt += a[y * w + x];
      for (let y = 0; y < h; y++) {
        if (y + r < h) cnt += a[(y + r) * w + x];
        if (y - r - 1 >= 0) cnt -= a[(y - r - 1) * w + x];
        if (cnt > 0) b[y * w + x] = 1;
      }
    }
    return b;
  }

  // Where to put paint numbers: one per region big enough to hold one. ids is a small picture of region
  // ids, paintOf(id) gives the paint number or 0. Returns [{x, y, r, n}] in that picture's pixels,
  // where r is how far the spot is from the region's edge.
  function numberSpots(ids, w, h, paintOf, minR) {
    const R = regions(ids, w, h);
    // chamfer distance to the nearest pixel of another region
    const INF = 1e9, d = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const x = i % w, v = R.id[i];
      const edge = x === 0 || x === w - 1 || i < w || i >= w * h - w || R.id[i - 1] !== v || R.id[i + 1] !== v || R.id[i - w] !== v || R.id[i + w] !== v;
      d[i] = edge ? 0 : INF;
    }
    for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; d[i] = Math.min(d[i], d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.414, d[i - w + 1] + 1.414); }
    for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const i = y * w + x; d[i] = Math.min(d[i], d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.414, d[i + w - 1] + 1.414); }
    const best = new Int32Array(R.n).fill(-1);
    for (let i = 0; i < w * h; i++) { const r = R.id[i]; if (best[r] < 0 || d[i] > d[best[r]]) best[r] = i; }
    const out = [];
    for (let r = 0; r < R.n; r++) {
      const i = best[r]; if (i < 0 || d[i] < minR) continue;
      const n = paintOf(ids[i]); if (!n) continue;
      out.push({ x: i % w + 0.5, y: Math.floor(i / w) + 0.5, r: d[i], n });
    }
    return out;
  }

  /* ---------- paint chart ---------- */
  // Merge near-identical colours into one numbered list. Returns { list: [{hex, name}], index(hex) -> number }.
  function paintList(hexes, tol) {
    tol = tol == null ? 7 : tol; const list = [], map = new Map();
    for (const h of hexes) {
      if (!h || map.has(h)) continue; const c = hexToRgb(h);
      let at = list.findIndex(p => deltaE(p.rgb, c) < tol);
      if (at < 0) { list.push({ hex: h, rgb: c, name: colourName(h) }); at = list.length - 1; }
      map.set(h, at + 1);
    }
    return { list, index: h => map.get(h) || 0 };
  }

  /* ---------- printing on ordinary paper ---------- */
  // How to split a W x H cover over sheets of paper. Tries both ways round and picks fewer sheets.
  function tilePlan(W, H, paper, margin, overlap) {
    const p = PAPERS[paper] || PAPERS.letter;
    const split = (len, avail) => {
      if (len <= avail) return { n: 1, step: 0, over: 0, t: len };
      const n = Math.ceil((len - overlap) / (avail - overlap)), t = (len + (n - 1) * overlap) / n;
      return { n, step: t - overlap, over: overlap, t };
    };
    const opts = [[p[0], p[1], "portrait"], [p[1], p[0], "landscape"]].map(([pw, ph, orient]) => {
      const aw = pw - 2 * margin, ah = ph - 2 * margin, X = split(W, aw), Y = split(H, ah);
      return { pw, ph, aw, ah, cols: X.n, rows: Y.n, X, Y, orient, pages: X.n * Y.n };
    });
    const best = opts[0].pages <= opts[1].pages ? opts[0] : opts[1];
    const tiles = [];
    for (let r = 0; r < best.rows; r++) for (let c = 0; c < best.cols; c++) {
      const x = c * best.X.step, y = r * best.Y.step;
      tiles.push({ r, c, x, y, w: best.X.t, h: best.Y.t });
    }
    return Object.assign(best, { tiles, margin, overX: best.X.over, overY: best.Y.over });
  }

  // Region ids drawn as colours spread far apart, so the blended pixels a drawing leaves on every edge
  // are seldom another region's colour. idColour(id) -> 24-bit colour; cleanIds turns any unknown colour
  // into a neighbour's id.
  function idPalette() {
    const toCol = new Map(), toId = new Map();
    return {
      colour(id) { let c = toCol.get(id); if (c != null) return c; c = (Math.imul(id + 1, 0x9E3779B1) >>> 8) & 0xFFFFFF; while (!c || toId.has(c)) c = (c + 0x3C6EF3) & 0xFFFFFF; toCol.set(id, c); toId.set(c, id); return c; },
      css(id) { return "#" + this.colour(id).toString(16).padStart(6, "0"); },
      id(c) { const v = toId.get(c); return v == null ? -1 : v; },
    };
  }
  function cleanIds(ids, w, h) { // -1 means unknown (a blended edge pixel)
    for (let pass = 0; pass < 4; pass++) {
      let left = 0;
      if (pass % 2 === 0) { for (let i = 0; i < w * h; i++) if (ids[i] === -1) { const x = i % w; if (x > 0 && ids[i - 1] !== -1) ids[i] = ids[i - 1]; else if (i >= w && ids[i - w] !== -1) ids[i] = ids[i - w]; else left++; } }
      else { for (let i = w * h - 1; i >= 0; i--) if (ids[i] === -1) { const x = i % w; if (x < w - 1 && ids[i + 1] !== -1) ids[i] = ids[i + 1]; else if (i < w * h - w && ids[i + w] !== -1) ids[i] = ids[i + w]; else left++; } }
      if (!left) break;
    }
    for (let i = 0; i < w * h; i++) if (ids[i] === -1) ids[i] = 0;
    return ids;
  }

  return { SIZES, PAPERS, PALETTES, TYPE_PAL, rng, hexToRgb, rgbToHex, dist2, deltaE, toLab, luminance, idPalette, cleanIds, colourName, blurRGB, kmeans, assign, majority, regions, dropSpecks, toRegions, takeInk, regionDepth, detailLines, boundaries, thicken, numberSpots, paintList, tilePlan, CLEAR };
});
