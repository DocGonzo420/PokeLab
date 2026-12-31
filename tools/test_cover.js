// Checks for the Binder Covers logic (cover/calc.js): sizes, page tiling, regions, lines, ink, numbers.
// Run: node tools/test_cover.js
"use strict";
const path = require("path"), assert = require("assert");
const C = require(path.join(__dirname, "..", "cover/calc.js"));
let ok = 0; const t = (name, fn) => { try { fn(); ok++; } catch (e) { console.error("FAIL " + name + "\n  " + e.message); process.exitCode = 1; } };

// a test picture: w x h RGBA, see-through, with a filled circle of one colour and a dark ring round it
function picture(w, h, ring) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot(x - w / 2, y - h / 2), j = (y * w + x) * 4;
    if (d < w * 0.3) px.set(x < w / 2 ? [240, 200, 60, 255] : [60, 120, 230, 255], j);
    else if (ring && d < w * 0.3 + 3) px.set([20, 20, 20, 255], j);
  }
  return px;
}

t("sizes include the binders Rob has", () => {
  const ids = C.SIZES.map(s => s[0]);
  for (const id of ["p9", "p9tl", "p4", "custom"]) assert.ok(ids.includes(id), id);
});
t("a 10.5 x 12.5 cover tiles onto two landscape Letter sheets", () => {
  const p = C.tilePlan(10.5, 12.5, "letter", 0.25, 0.5);
  assert.strictEqual(p.pages, 2); assert.strictEqual(p.orient, "landscape");
  const last = p.tiles[p.tiles.length - 1];
  assert.ok(Math.abs(last.y + last.h - 12.5) < 1e-9, "tiles reach the bottom edge");
  assert.ok(Math.abs(p.tiles[1].y - (p.tiles[0].h - 0.5)) < 1e-9, "half-inch shared strip");
  for (const tl of p.tiles) assert.ok(tl.w <= p.aw + 1e-9 && tl.h <= p.ah + 1e-9, "fits the printable area");
});
t("a 2x2 binder cover fits one Letter sheet", () => { assert.strictEqual(C.tilePlan(7, 9.5, "letter", 0.25, 0.5).pages, 1); });
t("tabloid takes a 9-pocket cover on one sheet", () => { assert.strictEqual(C.tilePlan(10.5, 12.5, "tabloid", 0.25, 0.5).pages, 1); });
t("boundaries mark where ids change and thicken to the width asked", () => {
  const w = 20, h = 10, ids = new Int32Array(w * h); for (let i = 0; i < w * h; i++) ids[i] = (i % w) < 10 ? 1 : 2;
  const m1 = C.boundaries(ids, w, h, 1), m3 = C.boundaries(ids, w, h, 3);
  const row = m => Array.from(m.slice(w * 5, w * 6)).join("");
  assert.strictEqual(row(m1), "00000000010000000000");
  assert.strictEqual(row(m3), "00000000111000000000");
});
t("regions: two colours give two shapes and one line between them", () => {
  const w = 80, h = 80, R = C.toRegions(picture(w, h, false), w, h, { colours: 2, smooth: 0, specks: 1 });
  const labels = new Set(R.lab); labels.delete(C.CLEAR);
  assert.strictEqual(labels.size, 2);
  assert.strictEqual(R.lab[0], C.CLEAR, "outside the circle is see-through");
});
t("a dark outline becomes ink, not a region of its own", () => {
  const w = 120, h = 120, R = C.toRegions(picture(w, h, true), w, h, { colours: 3, smooth: 0, specks: 1 });
  assert.ok(R.ink, "ink found");
  const inkCount = R.ink.reduce((a, b) => a + b, 0); assert.ok(inkCount > 100, "the ring is ink");
  // no pixel keeps the dark colour as its paint
  const dark = R.centres.findIndex(c => C.luminance(c) < 0.3);
  if (dark >= 0) assert.ok(!R.lab.includes(dark), "dark ring handed to its neighbours");
});
t("small specks fold into their neighbour", () => {
  const w = 40, h = 40, lab = new Uint8Array(w * h); lab[20 * w + 20] = 1;
  C.dropSpecks(lab, w, h, 5); assert.strictEqual(lab[20 * w + 20], 0);
});
t("number spots land inside big regions only", () => {
  const w = 60, h = 30, ids = new Int32Array(w * h); for (let i = 0; i < w * h; i++) ids[i] = (i % w) < 50 ? 1 : 2;
  const spots = C.numberSpots(ids, w, h, id => id, 6);
  assert.strictEqual(spots.length, 1); assert.strictEqual(spots[0].n, 1); assert.ok(spots[0].x < 50);
});
t("paint chart merges near-identical colours and names them", () => {
  const p = C.paintList(["#ffffff", "#fefefe", "#e23b2e", "#1d1d1d"]);
  assert.strictEqual(p.list.length, 3); assert.strictEqual(p.index("#fefefe"), 1);
  assert.strictEqual(C.colourName("#e23b2e"), "red"); assert.strictEqual(C.colourName("#1d1d1d"), "black");
});
t("id colours are unique and blended edge pixels are cleaned up", () => {
  const P = C.idPalette(), seen = new Set();
  for (let i = 1; i < 2000; i++) { const c = P.colour(i); assert.ok(!seen.has(c)); seen.add(c); assert.strictEqual(P.id(c), i); }
  const ids = Int32Array.from([1, 1, -1, 2, 2]); C.cleanIds(ids, 5, 1); assert.ok(!ids.includes(-1));
});
t("every palette has six colours and type palettes exist", () => {
  for (const p of C.PALETTES) assert.strictEqual(p[2].length, 6, p[0]);
  for (const id of C.TYPE_PAL.slice(1)) assert.ok(C.PALETTES.find(p => p[0] === id), id);
});
console.log(`${ok} checks passed`);
