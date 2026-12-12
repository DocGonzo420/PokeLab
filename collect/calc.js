/* Collection Builder math, with no page code so it can be checked on its own (node tools/test_collect.js).
   A collection is a Pokemon (by National Pokedex number), a set, or an illustrator. */
(function (root) {
"use strict";
const norm = s => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const FIN_ORDER = ["normal", "holofoil", "reverseHolofoil", "1stEditionNormal", "1stEditionHolofoil", "unlimitedHolofoil"];
const FIN_LABEL = { normal: "Normal", holofoil: "Holofoil", reverseHolofoil: "Reverse holo", "1stEditionNormal": "1st Edition", "1stEditionHolofoil": "1st Edition holo", unlimitedHolofoil: "Unlimited holo", cardmarket: "Cardmarket, from euros" };
const finLabel = k => FIN_LABEL[k] || (k ? String(k).replace(/([A-Z])/g, " $1").replace(/^./, x => x.toUpperCase()) : "");

/* "Ryuta Kusumi, CR CG gangs" and "A & B" credit two illustrators */
function splitCredits(s) {
  return String(s || "").split(/\s*(?:,|&|\band\b|\/)\s*/i).map(x => x.replace(/\s+/g, " ").trim()).filter(x => x.length > 1);
}

/* cards.json + collect.json -> one list the page works from */
function buildCatalog(cards, extra) {
  const sets = cards.sets.map((s, i) => ({ i, id: s[0], name: s[1], series: s[2], printedTotal: s[3] || 0, code: s[4], released: s[5], tdx: extra && extra.ts[i] || 0 }));
  const list = cards.cards.map((r, i) => {
    const set = sets[r[0]];
    const id = r[5] || `${set.id}-${r[1]}`;
    const dex = (extra && extra.dex[i]) || (r[8] ? [r[8]] : []);
    const a = extra ? extra.a[i] : -1;
    let tdx = "";
    if (extra && extra.t[i]) tdx = extra.t[i];
    else if (set.tdx) tdx = set.tdx[0] + "-" + (set.tdx[1] && /^\d+$/.test(r[1]) ? r[1].padStart(set.tdx[1], "0") : r[1]);
    return { i, id, set, setId: set.id, setName: set.name, series: set.series, printedTotal: set.printedTotal, released: set.released, number: r[1], name: r[2],
      rarity: cards.rarities[r[3]] || "", supertype: cards.supertypes[r[4]] || "", im: r[6], dex, artist: a >= 0 ? extra.artists[a] : "", tdx };
  });
  // illustrators: one entry per person, case and spacing ignored
  const amap = new Map();
  for (const c of list) for (const name of splitCredits(c.artist)) {
    const k = norm(name); if (!k) continue;
    let e = amap.get(k); if (!e) { e = { key: k, name, cards: [], names: new Map() }; amap.set(k, e); }
    e.cards.push(c.i); e.names.set(name, (e.names.get(name) || 0) + 1);
  }
  const artists = [...amap.values()].map(e => ({ key: e.key, name: [...e.names.entries()].sort((a, b) => b[1] - a[1])[0][0], cards: e.cards }));
  // Pokemon: every card that shows that Pokedex number (tag teams count for each)
  const pmap = new Map();
  for (const c of list) for (const d of c.dex) { if (!pmap.has(d)) pmap.set(d, []); pmap.get(d).push(c.i); }
  const names = (extra && extra.names) || {};
  const pokemon = [...pmap.entries()].map(([dex, ids]) => ({ dex, name: names[dex] || ("#" + dex), cards: ids })).sort((a, b) => a.dex - b.dex);
  return { sets, list, artists, pokemon, byId: new Map(list.map(c => [c.id, c])) };
}

function searchPokemon(cat, q) {
  const n = norm(q).replace(/^#/, ""); if (!n) return [];
  if (/^\d+$/.test(n)) return cat.pokemon.filter(p => String(p.dex) === n);
  const out = cat.pokemon.filter(p => norm(p.name).includes(n));
  out.sort((a, b) => (norm(b.name).startsWith(n) - norm(a.name).startsWith(n)) || b.cards.length - a.cards.length);
  return out.slice(0, 30);
}
function searchSets(cat, q) {
  const n = norm(q);
  const out = cat.sets.filter(s => !n || norm(s.name).includes(n) || norm(s.code) === n || norm(s.series).includes(n) || norm(s.id) === n);
  return out.sort((a, b) => String(b.released).localeCompare(String(a.released))).slice(0, 40);
}
function searchArtists(cat, q) {
  const n = norm(q); if (!n) return [...cat.artists].sort((a, b) => b.cards.length - a.cards.length).slice(0, 30);
  const out = cat.artists.filter(a => a.key.includes(n) || n.split(" ").every(w => a.key.includes(w)));
  out.sort((a, b) => (b.key.startsWith(n) - a.key.startsWith(n)) || b.cards.length - a.cards.length);
  return out.slice(0, 30);
}

/* every card the collection could hold, before its own filters */
function members(cat, coll) {
  if (coll.kind === "set") return cat.list.filter(c => c.setId === coll.key);
  if (coll.kind === "pokemon") { const p = cat.pokemon.find(x => x.dex === Number(coll.key)); return p ? p.cards.map(i => cat.list[i]) : []; }
  if (coll.kind === "artist") { const a = cat.artists.find(x => x.key === coll.key); return a ? a.cards.map(i => cat.list[i]) : []; }
  if (coll.kind === "list") return (coll.ids || []).map(id => cat.byId.get(id)).filter(Boolean); // a hand-picked list, from the Art Gallery
  return [];
}
const numParts = n => { const m = String(n).match(/^(\D*)(\d+)(.*)$/); return m ? [m[1], Number(m[2]), m[3]] : [String(n), 0, ""]; };
const isSecret = c => { const [pre, n, post] = numParts(c.number); return !!pre || !!post || (c.printedTotal > 0 && n > c.printedTotal); };
function cmpNumber(a, b) {
  if (a.set !== b.set) return String(a.released).localeCompare(String(b.released)) || a.set.i - b.set.i;
  const x = numParts(a.number), y = numParts(b.number);
  return x[0].localeCompare(y[0]) || x[1] - y[1] || x[2].localeCompare(y[2]);
}
/* the collection's own scope: era, rarity, secret rares, cards hidden by hand */
function scoped(cat, coll) {
  const hidden = coll.hidden || {};
  const list = members(cat, coll);
  if (coll.kind === "list") return list.filter(c => !hidden[c.id]); // keeps its own order
  return list.filter(c => !hidden[c.id] && (!coll.series || c.series === coll.series) && (!coll.rarity || c.rarity === coll.rarity) && (coll.secrets !== false || !isSecret(c))).sort(cmpNumber);
}

/* price object: { u: { finish: { m, l, mid, h } }, e: { t, a30 }, up, src, at } */
function pickPrice(pr, finish, fx) {
  if (!pr) return null;
  const u = pr.u || {};
  const ok = k => u[k] && typeof u[k].m === "number" && u[k].m > 0;
  if (finish && finish !== "cardmarket" && ok(finish)) return { v: u[finish].m, finish, src: "tcg" };
  for (const k of [...FIN_ORDER, ...Object.keys(u)]) if (ok(k) && (!finish || finish === "cardmarket" || !u[finish])) return { v: u[k].m, finish: k, src: "tcg" };
  const e = pr.e && [pr.e.t, pr.e.a30].find(x => typeof x === "number" && x > 0);
  if (e && fx > 0) return { v: e * fx, finish: "cardmarket", src: "cm" };
  return null;
}
/* checked: 1 ticked, 0 unticked by hand (beats Poke Lab), missing -> Poke Lab decides */
/* also: cards ticked in your other collections, which count in a binder (see tickedElsewhere) */
function has(coll, owned, c, also) {
  const m = (coll.checked || {})[c.id];
  if (m === 1) return true; if (m === 0) return false;
  if (also && also.has(c.id)) return true;
  return coll.useLab !== false && !!(owned && owned.has(c.id));
}
function rows(cat, coll, ctx) {
  const prices = (ctx && ctx.prices) || {}, owned = ctx && ctx.owned, fx = ctx && ctx.fx, also = ctx && ctx.also;
  return scoped(cat, coll).map(c => {
    const own = owned && owned.get(c.id);
    const fin = (coll.finish || {})[c.id] || "";
    const p = pickPrice(prices[c.id], fin, fx);
    const lab = own && own.value ? own.value : null;
    const mine = (coll.checked || {})[c.id];
    return { c, have: has(coll, owned, c, also), fromLab: !!own && mine === undefined && !(also && also.has(c.id)) && coll.useLab !== false, elsewhere: mine === undefined && !!(also && also.has(c.id)), own, price: p, value: p ? p.v : null, labValue: lab };
  });
}

/* ---------- binders: a hand-ordered list of cards shown as binder pages ---------- */
const isBinder = c => !!(c && c.binder);
/* ids ticked by hand in every collection but this one, so a card you got for one collection shows as had in a binder */
function tickedElsewhere(colls, except) {
  const out = new Set();
  for (const c of colls) if (c !== except) for (const [id, v] of Object.entries(c.checked || {})) if (v === 1) out.add(id);
  return out;
}
/* a binder's ids are its pockets in order; null is an empty pocket you left on purpose */
const trimEnd = ids => { while (ids.length && ids[ids.length - 1] == null) ids.pop(); return ids; };
/* add ids after the last card, skipping ones already in it; returns how many went in */
function addToBinder(b, ids) {
  b.ids = trimEnd(b.ids || []); const have = new Set(b.ids.filter(Boolean)); let n = 0;
  for (const id of ids) if (id && !have.has(id)) { b.ids.push(id); have.add(id); n++; }
  if (b.hidden) for (const id of ids) delete b.hidden[id];
  return n;
}
function newBinder(name, ids, from) {
  const b = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), kind: "list", binder: true, ids: [], name, created: Date.now(), about: from ? "From " + from : "", series: "", rarity: "", secrets: true, useLab: true, checked: {}, hidden: {}, finish: {}, cols: 3, rows: 3 };
  addToBinder(b, ids || []);
  return b;
}
/* pocket grid: columns across by rows down, 1 to 6 each; older binders saved a pocket count */
const GRID_PRESETS = [[2, 2], [3, 3], [4, 3], [4, 4]];
function binderGrid(b) {
  const ok = n => Number.isInteger(n) && n >= 1 && n <= 6;
  if (b && ok(b.cols) && ok(b.rows)) return { cols: b.cols, rows: b.rows, per: b.cols * b.rows };
  const old = { 4: [2, 2], 12: [4, 3], 16: [4, 4] }[b && b.pocket] || [3, 3];
  return { cols: old[0], rows: old[1], per: old[0] * old[1] };
}
/* every pocket, page by page: ids padded with null to whole pages; minPages keeps blank pages you added */
function binderLayout(b) {
  const g = binderGrid(b), ids = b.ids || [];
  let last = ids.length; while (last && ids[last - 1] == null) last--;
  const pages = Math.max(1, Math.ceil(last / g.per), b.minPages || 0);
  const slots = Array.from({ length: pages * g.per }, (_, i) => ids[i] || null);
  return { ...g, pages, slots };
}
/* swap pockets i and j (a card onto an empty pocket just moves there) */
function swapSlots(b, i, j) {
  const ids = b.ids = b.ids || [];
  if (i === j || i < 0 || j < 0 || !Number.isInteger(i) || !Number.isInteger(j)) return false;
  while (ids.length <= Math.max(i, j)) ids.push(null);
  if (!ids[i] && !ids[j]) { trimEnd(ids); return false; }
  [ids[i], ids[j]] = [ids[j] || null, ids[i] || null];
  trimEnd(ids); return true;
}
/* take a card out, leaving its pocket empty */
function emptySlot(b, id) { const i = (b.ids || []).indexOf(id); if (i < 0) return -1; b.ids[i] = null; trimEnd(b.ids); return i; }
/* close up the empty pockets, keeping the cards in order */
function closeGaps(b) { const before = (b.ids || []).length; b.ids = (b.ids || []).filter(Boolean); return before - b.ids.length; }
const gapCount = b => { const ids = trimEnd((b.ids || []).slice()); return ids.filter(x => !x).length; };
/* move the card at index i to index j (0-based), shifting the rest; clamped */
function moveInBinder(b, i, j) {
  const ids = b.ids || []; if (i < 0 || i >= ids.length) return false;
  j = Math.max(0, Math.min(ids.length - 1, j)); if (i === j) return false;
  const [id] = ids.splice(i, 1); ids.splice(j, 0, id); return true;
}
function totals(list) {
  let have = 0, cost = 0, haveValue = 0, unpriced = 0, missingUnpriced = 0, full = 0;
  for (const r of list) {
    const v = r.value != null ? r.value : r.labValue;
    if (v != null) full += v; else unpriced++;
    if (r.have) { have++; if (v != null) haveValue += v; }
    else if (v != null) cost += v; else missingUnpriced++;
  }
  const total = list.length;
  return { total, have, need: total - have, pct: total ? Math.round(have / total * 1000) / 10 : 0, cost, haveValue, full, unpriced, missingUnpriced };
}
const money = v => v == null || !isFinite(v) ? "—" : "$" + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2));
function wantList(coll, list) {
  const need = list.filter(r => !r.have);
  const t = totals(list);
  const lines = need.map(r => `${r.c.name} · ${r.c.setName} ${r.c.number}${r.c.printedTotal ? "/" + r.c.printedTotal : ""}${r.value != null ? " · " + money(r.value) : ""}`);
  return `${coll.name}: need ${need.length} of ${t.total}, about ${money(t.cost)} to finish${t.missingUnpriced ? ` (${t.missingUnpriced} without a price)` : ""}\n` + lines.join("\n");
}

/* Poke Lab's own logged cards (IndexedDB "poke-lab", read only), shared by Collections and the Art Gallery */
async function readLab() {
  if (typeof indexedDB === "undefined" || !indexedDB) return null;
  if (indexedDB.databases) { try { const dbs = await indexedDB.databases(); if (!dbs.some(d => d.name === "poke-lab")) return null; } catch (e) {} }
  const db = await new Promise((res, rej) => { const r = indexedDB.open("poke-lab"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onupgradeneeded = () => { r.transaction.abort(); }; });
  try {
    if (!db.objectStoreNames.contains("cards")) return null;
    return await new Promise((res, rej) => { const q = db.transaction("cards").objectStore("cards").getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); });
  } finally { db.close(); }
}
/* the cards you have anywhere: Poke Lab first, then a tick in any collection. id -> where */
function haveMap(owned, colls) {
  const m = new Map();
  if (owned) for (const id of owned.keys()) m.set(id, { lab: true, qty: owned.get(id).qty || 1 });
  for (const c of colls || []) for (const [id, v] of Object.entries(c.checked || {})) if (v === 1 && !m.has(id)) m.set(id, { coll: c.name });
  return m;
}
/* put cards into a picked-cards collection or a binder; returns how many were new */
function addToList(c, ids) {
  if (isBinder(c)) return addToBinder(c, ids);
  c.ids = c.ids || []; const have = new Set(c.ids); let n = 0;
  for (const id of ids) { if (c.hidden) delete c.hidden[id]; if (!have.has(id)) { c.ids.push(id); have.add(id); n++; } }
  return n;
}
/* ---------- share links: a whole collection or binder packed into the link itself (there's no server) ---------- */
const ID_RE = /^[A-Za-z0-9._-]{1,40}$/;
const KINDS = ["pokemon", "set", "artist", "list"];
const str = (v, n) => typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "";
function packShare(c, haveIds) {
  const o = { v: 1, k: c.kind, n: c.name };
  if (c.key) o.y = c.key;
  if (c.about) o.a = c.about;
  if (c.series) o.s = c.series;
  if (c.rarity) o.r = c.rarity;
  if (c.secrets === false) o.x = 0;
  if (c.kind === "list") o.i = (c.ids || []).map(id => id || 0);
  if (isBinder(c)) { const g = binderGrid(c); o.b = 1; o.g = [g.cols, g.rows, c.minPages || 0]; }
  const hid = Object.keys(c.hidden || {}).filter(id => c.hidden[id]); if (hid.length) o.h = hid;
  const fin = c.finish || {}; if (Object.keys(fin).length) o.f = fin;
  if (haveIds && haveIds.length) o.o = haveIds;
  return o;
}
/* checks everything in a link before it becomes a collection; returns null if it isn't one */
function unpackShare(o, id) {
  if (!o || typeof o !== "object" || o.v !== 1 || !KINDS.includes(o.k)) return null;
  const ids = (a, gaps) => Array.isArray(a) ? a.slice(0, 5000).map(x => typeof x === "string" && ID_RE.test(x) ? x : gaps && (x === 0 || x === null) ? null : undefined).filter(x => x !== undefined) : [];
  const c = { id, kind: o.k, key: str(o.y, 80), name: str(o.n, 80) || "Shared collection", about: str(o.a, 200), created: Date.now(), series: str(o.s, 60), rarity: str(o.r, 60), secrets: o.x !== 0, useLab: true, checked: {}, hidden: {}, finish: {} };
  if (c.kind !== "list" && !c.key) return null;
  if (c.kind === "list") c.ids = ids(o.i, !!o.b);
  if (o.b === 1 && c.kind === "list") {
    c.binder = true; trimEnd(c.ids);
    const g = Array.isArray(o.g) ? o.g : [], n = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
    c.cols = n(g[0], 1, 6, 3); c.rows = n(g[1], 1, 6, 3); const mp = n(g[2], 0, 500, 0); if (mp) c.minPages = mp;
  } else if (c.ids) c.ids = c.ids.filter(Boolean);
  for (const h of ids(o.h)) c.hidden[h] = 1;
  if (o.f && typeof o.f === "object" && !Array.isArray(o.f)) for (const [k, v] of Object.entries(o.f).slice(0, 5000)) if (ID_RE.test(k) && FIN_ORDER.includes(v)) c.finish[k] = v;
  return { coll: c, have: ids(o.o) };
}
const b64u = bytes => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const unb64u = t => { const s = atob(t.replace(/-/g, "+").replace(/_/g, "/")); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
/* "z" + squeezed JSON where the browser can squeeze it, otherwise "j" + plain JSON; both in link-safe base64 */
async function encodeShare(o) {
  const raw = new TextEncoder().encode(JSON.stringify(o));
  if (typeof CompressionStream === "function") { try { return "z" + b64u(await pipe(raw, new CompressionStream("deflate-raw"))); } catch (e) {} }
  return "j" + b64u(raw);
}
async function decodeShare(t) {
  try {
    t = decodeURIComponent(String(t || "")).trim(); if (t.length > 200000) return null;
    let bytes = unb64u(t.slice(1));
    if (t[0] === "z") { if (typeof DecompressionStream !== "function") return null; bytes = await pipe(bytes, new DecompressionStream("deflate-raw")); }
    else if (t[0] !== "j") return null;
    if (bytes.length > 2e6) return null;
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) { return null; }
}
const api = { norm, readLab, packShare, unpackShare, encodeShare, decodeShare, haveMap, addToList, splitCredits, buildCatalog, searchPokemon, searchSets, searchArtists, members, scoped, isSecret, cmpNumber, pickPrice, has, rows, totals, money, wantList, finLabel, FIN_ORDER, isBinder, tickedElsewhere, addToBinder, newBinder, moveInBinder, GRID_PRESETS, binderGrid, binderLayout, swapSlots, emptySlot, closeGaps, gapCount };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.CollCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
