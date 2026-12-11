// Checks for the Art Gallery logic (art/calc.js) and the hand-picked list collections it makes.
// Run: node tools/test_art.js   (uses the real cards.json and collect.json, and a made-up art.json)
"use strict";
const fs = require("fs"), path = require("path"), assert = require("assert");
const root = path.join(__dirname, "..");
const K = require(path.join(root, "collect/calc.js"));
const AC = require(path.join(root, "art/calc.js"));
const cards = JSON.parse(fs.readFileSync(path.join(root, "cards.json"), "utf8"));
const extra = JSON.parse(fs.readFileSync(path.join(root, "collect.json"), "utf8"));
let ok = 0; const t = (name, fn) => { try { fn(); ok++; } catch (e) { console.error("FAIL " + name + "\n  " + e.message); process.exitCode = 1; } };

const cat = K.buildCatalog(cards, extra);
const n = cat.list.length;
// a made-up art.json: every 7th card is "blue", night themes on full art cards with a Water type, palettes for all
const blue = cat.list.filter(c => c.i % 7 === 0).map(c => c.i);
const night = cat.list.filter(c => AC.FULL.has(c.rarity) && (cards.cards[c.i][7] || "").includes("W")).map(c => c.i);
const pal = cat.list.map(c => c.i % 7 === 0 ? "2040c06" + "10205a2" + "e0e0f01" : "c0302006" + "f0c0402").map(s => s.slice(0, 21).padEnd(21, "0")).join("");
const art = { v: cards.v, built: "2026-12-10", n, pal, themes: [
  { id: "c_blue", g: "color", name: "Blue art", c: blue, s: blue.map(() => 400) },
  { id: "night", g: "setting", name: "Night sky", c: night, s: night.map((_, k) => 30 - k * 0.01) },
] };
const prices = { built: "2026-12-10T00:00:00Z", p: cat.list.map(c => c.i % 5 === 0 ? -1 : 100 + (c.i % 50) * 10) };
const A = AC.attach(cat, cards, art, prices);

t("attach reads themes, palettes and prices", () => {
  assert.ok(A.ok);
  assert.strictEqual(A.themeById.get("c_blue").cards.length, blue.length);
  const c0 = cat.list[0]; assert.ok(c0.pal && c0.pal.length === 3);
  assert.strictEqual(cat.list[0].snap, null); // -1 means no price
  assert.strictEqual(cat.list[1].snap, 1.1);
  assert.ok(A.themeById.get("type-W").cards.length > 100, "water types");
  assert.ok(A.themeById.get("dex-eevee-and-its-evolutions").cards.length > 20, "eeveelutions");
});
t("a wrong-sized art.json is ignored, not misread", () => {
  const cat2 = K.buildCatalog(cards, extra);
  const A2 = AC.attach(cat2, cards, { ...art, n: n - 1 }, prices);
  assert.ok(!A2.ok); assert.strictEqual(A2.themes.filter(x => x.g !== "pokemon").length, 0);
});
t("illustrators from the TikTok list get their tier", () => {
  const list = AC.artistList(A, null);
  const masa = list.find(s => s.key === "masa"); assert.ok(masa, "Masa"); assert.strictEqual(masa.tier, "Starter");
  assert.strictEqual(list.filter(s => s.tier).length, 30, "all 30 listed artists found");
  const byIR = AC.sortArtists(list, "ir"); assert.ok(byIR[0].nIR > 0);
  for (let k = 1; k < 20; k++) if (!byIR[k].ir.unpriced && !byIR[k - 1].ir.unpriced && byIR[k].nIR) assert.ok(byIR[k - 1].ir.cost <= byIR[k].ir.cost);
});
t("filters combine", () => {
  const f = AC.filterCards(A, { kind: "full", themes: ["c_blue"], type: "W" });
  assert.ok(f.length > 0);
  for (const c of f) { assert.ok(AC.FULL.has(c.rarity)); assert.ok(c.i % 7 === 0); assert.ok(c.type.includes("W")); }
  const m = AC.filterCards(A, { max: 1.5 }); for (const c of m) assert.ok(c.snap != null && c.snap <= 1.5);
  const sorted = AC.sortCards(A, m, "cheap", {}); for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k - 1].snap <= sorted[k].snap);
});
t("typed ideas: budget, artist, Pokemon, type, theme words", () => {
  let q = AC.parseIdea(A, "Night sky cards by Masa under $60", null);
  assert.strictEqual(q.budget, 60); assert.deepStrictEqual(q.artists, ["masa"]); assert.ok(q.themes.includes("night"));
  q = AC.parseIdea(A, "Blue Pikachu illustration rares", null);
  assert.ok(q.dex.includes(25)); assert.strictEqual(q.kind, "ir"); assert.ok(q.themes.includes("c_blue"));
  q = AC.parseIdea(A, "water type eeveelutions for $40", null);
  assert.deepStrictEqual(q.types, ["W"]); assert.ok(q.dex.includes(134)); assert.strictEqual(q.budget, 40);
  q = AC.parseIdea(A, "cards from my tiktok list, one binder page", null);
  assert.ok(q.myList); assert.strictEqual(q.size, 9);
  q = AC.parseIdea(A, "zorbleflap cards", null); assert.deepStrictEqual(q.unknown, ["zorbleflap"]);
});
t("ideas fit the budget and the filters", () => {
  const q = AC.parseIdea(A, "night sky under $25", null);
  const r = AC.rankIdea(A, q, {});
  assert.ok(r.pool.length > 0); for (const c of r.pool) assert.ok(A.themeById.get("night").score.has(c.i));
  const ideas = AC.ideas(A, q, r, null);
  const under = ideas.find(x => x.title.startsWith("Under")); assert.ok(under, "an under-budget idea");
  assert.ok(under.cost <= 25 + 1e-9, "under $25: " + under.cost);
  const q2 = AC.parseIdea(A, "Masa", null); const r2 = AC.rankIdea(A, q2, {});
  const masa = new Set(A.artistByKey.get("masa").cards); for (const c of r2.pool) assert.ok(masa.has(c.i));
  const s = AC.surprise(A, () => 0.3); assert.ok(s.themes.length >= 1);
});
t("premium, mid and budget ideas sit in price order", () => {
  const q = AC.parseIdea(A, "night sky", null); const r = AC.rankIdea(A, q, {});
  const ideas = AC.ideas(A, q, r, null);
  const get = t => ideas.find(x => x.title === t);
  assert.ok(get("Premium") && get("Mid") && get("Budget"), "three price ideas: " + ideas.map(x => x.title).join(", "));
  assert.ok(!ideas.some(x => /Cheapest/.test(x.title)));
  const prices = x => x.ids.map(i => AC.priceOf(A.cat.list[i], null)).filter(v => v != null);
  assert.ok(Math.min(...prices(get("Premium"))) >= Math.max(...prices(get("Mid"))) - 1e-9);
  assert.ok(Math.min(...prices(get("Mid"))) >= Math.max(...prices(get("Budget"))) - 1e-9);
  assert.ok(get("Premium").cost > get("Mid").cost && get("Mid").cost > get("Budget").cost);
});
t("photo colours: blue photo prefers blue cards", () => {
  const px = []; for (let k = 0; k < 400; k++) px.push(32, 64, 192, 255);
  const p = AC.palette(px); assert.ok(p.length >= 1 && p[0].b > 150);
  const fam = AC.families(px); assert.ok(fam.blue > 0.9);
  const r = AC.rankIdea(A, AC.parseIdea(A, "", null), { photoPal: p });
  const top = r.pool.slice(0, 50); assert.ok(top.filter(c => c.i % 7 === 0).length > 40, "blue cards first");
});
t("picture vectors round-trip", () => {
  const d = 4, N = 3, buf = new ArrayBuffer(16 + N * d), dv = new DataView(buf);
  "PLAE".split("").forEach((ch, k) => dv.setUint8(k, ch.charCodeAt(0))); dv.setUint32(4, N, true); dv.setUint32(8, d, true); dv.setFloat32(12, 0.5, true);
  new Int8Array(buf, 16).set([10, 0, 0, 0, 0, 10, 0, 0, 9, 1, 0, 0]);
  const E = AC.embFrom(buf); const s = AC.sims(E, Float32Array.from([1, 0, 0, 0]));
  assert.ok(s.get(0) > s.get(1) && s.get(2) > s.get(1));
  const v = AC.vocabFrom({ d, scale: 0.1, words: ["sea"], q: Buffer.from(Int8Array.from([5, -5, 0, 1]).buffer).toString("base64") });
  assert.ok(v.has("sea")); assert.ok(Math.abs(v.vec("sea")[1] + 0.5) < 1e-6);
  assert.ok(Math.abs(AC.f16(Uint16Array.from([0x3c00, 0xc000]).buffer)[1] + 2) < 1e-6);
});
t("a picked list becomes a Collections checklist", () => {
  const ids = [cat.list[10].i, cat.list[3].i, cat.list[99].i];
  const coll = AC.toCollection(A, "Test", "about", ids, "x1");
  assert.strictEqual(coll.kind, "list");
  const m = K.scoped(cat, coll); assert.deepStrictEqual(m.map(c => c.i), ids, "keeps the picked order");
  const hidden = K.scoped(cat, { ...coll, hidden: { [cat.list[3].id]: 1 } }); assert.strictEqual(hidden.length, 2);
  const rows = K.rows(cat, { ...coll, checked: { [cat.list[10].id]: 1 } }, {}); assert.strictEqual(K.totals(rows).have, 1);
});
t("find more like this: shared themes, then illustrators", () => {
  const q = AC.likeQuery(A, night.slice(0, 12));
  assert.ok(q.themes.includes("night"), "night sky cards point to the night theme");
  assert.ok(!q.themes.some(id => A.themeById.get(id).g === "pokemon"), "no Pokémon themes");
  assert.strictEqual(AC.likeQuery(A, []).themes.length, 0);
  const a = A.cat.artists.find(x => (x.cards || []).length >= 6) || { cards: [], key: "" };
  const mixed = a.cards.slice(0, 6).filter(i => !blue.includes(i) && !night.includes(i));
  if (mixed.length >= 3) { const q2 = AC.likeQuery(A, mixed); assert.ok(q2.themes.length || q2.artists.includes(a.key)); }
  const r = AC.rankIdea(A, q, {}); assert.ok(r.pool.length > 0);
});
console.log(process.exitCode ? "art: some checks failed" : `art: all ${ok} checks passed`);
