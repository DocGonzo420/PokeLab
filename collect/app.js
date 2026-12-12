/* Collection Builder: checklists for a Pokemon, a set or an illustrator, with each card's market price,
   ticks for what you have and what it costs to finish. Kept in this browser (localStorage).
   Reads Poke Lab's collection in the same browser to tick cards you already logged; never writes to it. */
{
"use strict";
const K = window.CollCalc;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const money = K.money;
const norm = K.norm;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = at => { if (!at) return ""; const m = typeof at === "string" && at.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/); const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(at); return isNaN(d) ? "" : MONTHS[d.getMonth()] + " " + d.getDate(); };
const KIND = { pokemon: "Pokémon", set: "Set", artist: "Illustrator", list: "Picked cards" };
const kindOf = c => K.isBinder(c) ? "Binder" : KIND[c.kind];
const plural = (n, a, b) => n + " " + (n === 1 ? a : (b || a + "s"));

/* ---------- saved state ---------- */
const KEY = "pokelab-collect-v1", PKEY = "pokelab-collect-prices-v1";
let S; try { S = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { S = null; }
if (!S || S.v !== 1) S = { v: 1, colls: [], fx: { rate: null, at: 0 } };
let P; try { P = JSON.parse(localStorage.getItem(PKEY) || "null") || {}; } catch (e) { P = {}; }
let saveT = 0, savePT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save on this phone (storage full?)"); } }, 120); }
function saveP() {
  clearTimeout(savePT);
  savePT = setTimeout(() => {
    const ids = Object.keys(P);
    if (ids.length > 6000) { ids.sort((a, b) => (P[a].at || 0) - (P[b].at || 0)); for (const id of ids.slice(0, ids.length - 5000)) delete P[id]; }
    try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) {}
  }, 400);
}
const coll = id => S.colls.find(c => c.id === id);
/* the Art Gallery adds collections to the same saved list; pick them up when this page comes back into view */
function reloadState() { try { const o = JSON.parse(localStorage.getItem(KEY) || "null"); if (o && o.v === 1) S = o; } catch (e) {} }
addEventListener("storage", e => { if (e.key === KEY) { reloadState(); if (CAT) route(); } });

function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
function sheet(html) { $("#sheet").innerHTML = `<div class="sheet" data-close-bg><div role="dialog" aria-modal="true">${html}</div></div>`; const f = $("#sheet [role=dialog] button, #sheet [role=dialog] input, #sheet [role=dialog] select"); if (f) f.focus(); }
function closeSheet() { $("#sheet").innerHTML = ""; }
$("#sheet").addEventListener("click", e => { if (e.target.matches("[data-close-bg]") || e.target.closest("[data-close]")) closeSheet(); });
addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

/* ---------- catalogue ---------- */
let CAT = null, catErr = null;
const catReady = Promise.all([fetch("../cards.json").then(r => { if (!r.ok) throw new Error("cards " + r.status); return r.json(); }),
  fetch("../collect.json").then(r => { if (!r.ok) throw new Error("collect " + r.status); return r.json(); })])
  .then(([a, b]) => { CAT = K.buildCatalog(a, b); }).catch(e => { catErr = e; });
function catImage(c, large) {
  if (c.im === 0) return `https://images.pokemontcg.io/${c.setId}/${c.number}${large ? "_hires" : ""}.png`;
  if (c.im === 1) return `https://images.scrydex.com/pokemon/${c.id}/${large ? "large" : "small"}`;
  return large ? String(c.im).replace(/\/small$/, "/large").replace(/\.png$/, "_hires.png") : String(c.im || "");
}

/* ---------- Poke Lab's collection (read only) ---------- */
let OWNED = new Map(), labCount = 0;
function labValue(r) {
  const p = r.price; if (!p || p.ref || !p.usd) return null;
  for (const k of [r.finish, "holofoil", "normal", "reverseHolofoil", ...Object.keys(p.usd)]) { const v = k && p.usd[k]; if (v && v.market > 0) return v.market; }
  return null;
}
const labReady = K.readLab().then(list => {
  if (!list) return;
  for (const r of list) {
    if (r.lang || !r.cardId) continue; // English catalogue cards only
    const ex = OWNED.get(r.cardId) || { qty: 0, finishes: [], value: null };
    ex.qty += Math.max(1, r.qty || 1); if (r.finish) ex.finishes.push(r.finish);
    ex.value = ex.value || labValue(r);
    OWNED.set(r.cardId, ex); labCount++;
  }
}).catch(() => {});

/* ---------- prices ---------- */
async function getJSON(url, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
}
async function loadFX() {
  if (S.fx.rate && Date.now() - S.fx.at < 864e5) return;
  try { const o = JSON.parse(localStorage.getItem("pokelab-fx") || "null"); if (o && o.rate > 0 && Date.now() - (o.at || 0) < 864e5) { S.fx = { rate: o.rate, at: o.at }; save(); return; } } catch (e) {}
  for (const u of ["https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD", "https://api.frankfurter.app/latest?from=EUR&to=USD"]) {
    try { const j = await getJSON(u, 8000); const r = j && j.rates && j.rates.USD; if (r > 0) { S.fx = { rate: r, at: Date.now() }; save(); return; } } catch (e) {}
  }
}
function canonFinish(k) {
  const s = String(k || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (s.includes("reverse")) return "reverseHolofoil";
  if (s.includes("1stedition") || s.includes("firstedition")) return s.includes("holo") ? "1stEditionHolofoil" : "1stEditionNormal";
  if (s.includes("unlimited")) return s.includes("holo") ? "unlimitedHolofoil" : "normal";
  if (s.includes("holo")) return "holofoil";
  return s === "normal" ? "normal" : k;
}
const n0 = v => typeof v === "number" && isFinite(v) && v > 0 ? v : null;
function fromTCGdex(d) {
  const pr = d && d.pricing; if (!pr) return null;
  const u = {};
  if (pr.tcgplayer) for (const [k, v] of Object.entries(pr.tcgplayer)) { if (v && typeof v === "object") u[canonFinish(k)] = { m: n0(v.marketPrice), l: n0(v.lowPrice), mid: n0(v.midPrice), h: n0(v.highPrice) }; }
  const cm = pr.cardmarket;
  const e = cm ? { t: n0(cm.trend), a30: n0(cm.avg30) } : null;
  if (!Object.keys(u).length && !(e && (e.t || e.a30))) return null;
  return { u, e, up: (pr.tcgplayer && pr.tcgplayer.updated) || (cm && cm.updated) || "", src: "TCGdex", at: Date.now() };
}
function fromPTCG(c) {
  const u = {}; const tp = c.tcgplayer;
  if (tp && tp.prices) for (const [k, v] of Object.entries(tp.prices)) u[canonFinish(k)] = { m: n0(v.market), l: n0(v.low), mid: n0(v.mid), h: n0(v.high) };
  const cm = c.cardmarket && c.cardmarket.prices;
  const e = cm ? { t: n0(cm.trendPrice), a30: n0(cm.avg30) } : null;
  if (!Object.keys(u).length && !(e && (e.t || e.a30))) return null;
  return { u, e, up: (tp && tp.updatedAt) || (c.cardmarket && c.cardmarket.updatedAt) || "", src: "pokemontcg.io", at: Date.now() };
}
const hasUsd = p => p && p.u && Object.values(p.u).some(v => v && v.m);
const sameCard = (d, c) => { const a = norm(d && d.name), b = norm(c.name); return a && (a === b || a.split(" ")[0] === b.split(" ")[0]); };
const STALE = 12 * 3600e3;
let fetching = null;
/* TCGdex first (updated daily, one call per card by its id), then pokemontcg.io in batches for the rest */
async function fetchPrices(cards, force, onStep) {
  const todo = cards.filter(c => force || !P[c.id] || Date.now() - (P[c.id].at || 0) > STALE || (P[c.id].none && Date.now() - P[c.id].at > 3600e3));
  if (!todo.length) return { n: 0, reached: true };
  let next = 0, done = 0, reached = false, missed = false; const rest = [];
  const worker = async () => {
    while (next < todo.length) {
      const c = todo[next++];
      let p = null;
      if (c.tdx) { try { const d = await getJSON("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(c.tdx)); reached = true; if (sameCard(d, c)) p = fromTCGdex(d); } catch (e) { if (e && e.status) reached = true; } }
      if (p) P[c.id] = p;
      if (!hasUsd(p)) rest.push(c);
      done++; if (onStep && done % 8 === 0) onStep(done, todo.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, worker));
  for (let i = 0; i < rest.length; i += 25) {
    const chunk = rest.slice(i, i + 25);
    const q = "(" + chunk.map(c => `id:"${c.id}"`).join(" OR ") + ")";
    try {
      const j = await getJSON(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(q)}&select=id,tcgplayer,cardmarket&pageSize=250`, 20000);
      reached = true;
      const got = new Set();
      for (const d of (j.data || [])) {
        const p = fromPTCG(d); if (!p) continue; got.add(d.id);
        const have = P[d.id];
        if (!have || have.none || (!hasUsd(have) && hasUsd(p)) || have.at < Date.now() - STALE) P[d.id] = have && !have.none && !hasUsd(have) && hasUsd(p) ? { ...p, e: have.e || p.e, src: "TCGdex and pokemontcg.io" } : p;
      }
      for (const c of chunk) if (!got.has(c.id) && !P[c.id]) P[c.id] = { none: true, at: Date.now() };
    } catch (e) { missed = true; /* keep what TCGdex gave; retry on the next visit */ }
    if (onStep) onStep(done, todo.length);
  }
  saveP();
  return { n: todo.length, reached, missed };
}

/* ---------- views ---------- */
let view = { name: "home" }, SHARED = null;
let ui = { show: "all", sort: "number", newKind: "pokemon", q: "", look: "" };
try { ui.look = localStorage.getItem("pokelab-collect-look") || "list"; } catch (e) { ui.look = "list"; }
function route() {
  const h = location.hash.slice(1);
  if (!coll(h.slice(2))) reloadState();
  if (h.startsWith("c=") && coll(h.slice(2))) view = { name: "coll", id: h.slice(2) };
  else if (h.startsWith("s=") && coll(h.slice(2))) view = { name: "shop", id: h.slice(2) };
  else if (h.startsWith("b=") && K.isBinder(coll(h.slice(2)))) view = { name: "binder", id: h.slice(2) };
  else if (h.startsWith("share=")) { const t = h.slice(6); if (!SHARED || SHARED.t !== t) { SHARED = { t, wait: true }; K.decodeShare(t).then(o => { if (!SHARED || SHARED.t !== t) return; const u = K.unpackShare(o, uid()); SHARED = u ? { t, ...u } : { t, bad: true }; if (view.name === "shared") render(); if (u) loadPrices(u.coll, false); }); } view = { name: "shared" }; }
  else if (h === "new") view = { name: "new" };
  else view = { name: "home" };
  render();
}
addEventListener("hashchange", () => { closeSheet(); route(); });

function render() {
  const app = $("#app");
  if (!CAT) {
    app.innerHTML = catErr ? `<div class="panel"><h2>The card list didn't load</h2><p>Check your connection and reload. Once it has loaded with signal, this page works offline.</p><button class="btn" type="button" onclick="location.reload()">Reload</button></div>` : `<div class="panel muted">Loading the card list…</div>`;
    return;
  }
  if (view.name === "new") return renderNew(app);
  if (view.name === "coll") return renderColl(app);
  if (view.name === "shop") return renderShop(app);
  if (view.name === "binder") return renderBinder(app);
  if (view.name === "shared") return renderShared(app);
  renderHome(app);
}

function collRows(c) { return K.rows(CAT, c, { prices: P, owned: OWNED, fx: S.fx.rate, also: K.isBinder(c) ? K.tickedElsewhere(S.colls, c) : null }); }
/* would this card count as had without a tick of its own here? (Poke Lab, or a tick in another collection for a binder) */
function baseHave(c, id) { return K.has({ ...c, checked: {} }, OWNED, { id }, K.isBinder(c) ? K.tickedElsewhere(S.colls, c) : null); }
function setTick(c, id, on) {
  c.checked = c.checked || {};
  if (baseHave(c, id) === on) delete c.checked[id]; else c.checked[id] = on ? 1 : 0; // a tick that matches needs no override
  save();
}
const starBtn = c => `<button type="button" class="star" id="star" aria-pressed="${!!c.star}">${c.star ? "★ Bookmarked" : "☆ Bookmark"}</button>`;
function wireStar(c, redraw) { const b = $("#star"); if (b) b.addEventListener("click", () => { c.star = !c.star; save(); redraw(); toast(c.star ? "Bookmarked. It's at the top of Collections." : "Bookmark removed"); }); }
function cover(c, list) {
  const pick = list.filter(r => r.value != null).sort((a, b) => b.value - a.value)[0] || list[0];
  return pick ? catImage(pick.c, false) : "";
}
function homeRow({ c, list, t }) {
  const img = cover(c, list), bind = K.isBinder(c);
  const pages = bind ? K.binderLayout(c).pages : 0;
  return `<a class="coll" href="#${bind ? "b" : "c"}=${esc(c.id)}">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<span class="ph"></span>`}
      <span><b>${c.star ? `<span class="starmark" aria-label="Bookmarked">★</span> ` : ""}${esc(c.name)}</b><span class="m">${kindOf(c)} · ${t.have} of ${t.total}${bind ? " · " + plural(pages, "page") : " · " + t.pct + "%"}</span><span class="bar"><i style="width:${t.pct}%"></i></span></span>
      <span class="v">${t.need ? money(t.cost) : "Done"}<small>${t.need ? "to finish" + (t.missingUnpriced ? ", " + t.missingUnpriced + " unpriced" : "") : "all " + t.total + " cards"}</small></span></a>`;
}
function renderHome(app) {
  const items = S.colls.map(c => { const list = collRows(c); return { c, list, t: K.totals(list) }; });
  const starred = items.filter(x => x.c.star), binders = items.filter(x => !x.c.star && K.isBinder(x.c)), rest = items.filter(x => !x.c.star && !K.isBinder(x.c));
  const section = (title, list, note) => list.length ? `<section class="list" style="gap:8px">${title ? `<h3 class="sec">${title}</h3>` : ""}${note ? `<p class="small muted" style="margin:-4px 2px 2px">${note}</p>` : ""}${list.map(homeRow).join("")}</section>` : "";
  const headed = starred.length || binders.length;
  app.innerHTML = `
  <div class="panel">
    <h2>Build a collection</h2>
    <p style="margin:0 0 10px">Pick a Pokémon, a set or an illustrator. You get every card that fits with its market price, a box to tick as you get each one, and what it would cost to finish.</p>
    <div class="row"><a class="btn primary" href="#new">New collection</a><a class="btn" href="../art/">Find one in the Art Gallery</a></div>
    ${labCount ? `<p class="note">Cards in your Poke Lab binder on this browser (${labCount}) are ticked for you.</p>` : `<p class="note">Cards you've logged in <a href="../">Poke Lab</a> on this same browser are ticked for you.</p>`}
  </div>
  ${section("Bookmarked", starred)}
  ${section("Binders", binders, "Cards you picked from your collections, laid out page by page.")}
  ${section(headed ? "Collections" : "", rest)}
  ${items.length && !S.colls.some(K.isBinder) ? `<p class="small muted" style="margin:0 2px">To make a binder, open a collection and press Add to a binder.</p>` : ""}`;
}

function renderNew(app) {
  const kinds = [["pokemon", "Pokémon"], ["set", "Set"], ["artist", "Illustrator"]];
  const ph = { pokemon: "Name or Pokédex #, like Pikachu or 25", set: "Set name or code, like Pitch Black", artist: "Illustrator, like Mitsuhiro Arita" }[ui.newKind];
  app.innerHTML = `<div class="panel">
    <h2>New collection</h2>
    <div class="seg" role="group" aria-label="Collect by">${kinds.map(([k, l]) => `<button type="button" data-kind="${k}" aria-pressed="${ui.newKind === k}">${l}</button>`).join("")}</div>
    <input type="search" id="nq" style="margin-top:10px" placeholder="${esc(ph)}" value="${esc(ui.q)}" autocomplete="off" enterkeyhint="search" aria-label="${esc(ph)}">
    <ul class="results" id="nres"></ul>
    <p class="note">English cards through ${esc(CAT.sets[CAT.sets.length - 1].name)}. ${ui.newKind === "artist" ? "Illustrator credits come from the Pokémon TCG API and TCGdex; a few cards have none." : ui.newKind === "pokemon" ? "Every card that shows that Pokémon, tag teams included." : ""}</p>
    <a class="btn ghost" href="#">Cancel</a>
  </div>`;
  const q = $("#nq");
  const draw = () => {
    ui.q = q.value;
    let html = "";
    if (ui.newKind === "pokemon") html = K.searchPokemon(CAT, q.value).map(p => `<li><button type="button" data-pick="${p.dex}"><b>${esc(p.name)}</b><span>#${p.dex} · ${p.cards.length} cards</span></button></li>`).join("");
    else if (ui.newKind === "set") html = K.searchSets(CAT, q.value).map(s => `<li><button type="button" data-pick="${esc(s.id)}"><b>${esc(s.name)}</b><span>${esc(s.series)} · ${esc(String(s.released).slice(0, 4))} · ${CAT.list.filter(c => c.setId === s.id).length} cards</span></button></li>`).join("");
    else html = K.searchArtists(CAT, q.value).map(a => `<li><button type="button" data-pick="${esc(a.key)}"><b>${esc(a.name)}</b><span>${a.cards.length} cards</span></button></li>`).join("");
    $("#nres").innerHTML = html || (q.value ? `<li class="empty">Nothing matches that.</li>` : "");
  };
  q.addEventListener("input", draw); draw(); q.focus();
  app.querySelectorAll("[data-kind]").forEach(b => b.addEventListener("click", () => { ui.newKind = b.dataset.kind; ui.q = ""; renderNew(app); }));
  $("#nres").addEventListener("click", e => {
    const b = e.target.closest("[data-pick]"); if (!b) return;
    const key = b.dataset.pick;
    let name = "";
    if (ui.newKind === "pokemon") { const p = CAT.pokemon.find(x => String(x.dex) === key); name = p.name + " collection"; }
    else if (ui.newKind === "set") name = CAT.sets.find(s => s.id === key).name;
    else name = CAT.artists.find(a => a.key === key).name;
    const c = { id: uid(), kind: ui.newKind, key: ui.newKind === "pokemon" ? Number(key) : key, name, created: Date.now(), series: "", rarity: "", secrets: true, useLab: true, checked: {}, hidden: {}, finish: {} };
    S.colls.unshift(c); save(); ui.q = ""; ui.show = "all"; ui.sort = "number";
    location.hash = "c=" + c.id;
  });
}

function sortRows(list) {
  const by = ui.sort;
  const v = r => r.value != null ? r.value : (r.labValue != null ? r.labValue : -1);
  const out = [...list];
  if (by === "high") out.sort((a, b) => v(b) - v(a));
  else if (by === "low") out.sort((a, b) => (v(a) < 0) - (v(b) < 0) || v(a) - v(b));
  else if (by === "new") out.sort((a, b) => String(b.c.released).localeCompare(String(a.c.released)) || K.cmpNumber(a.c, b.c));
  else if (by === "name") out.sort((a, b) => a.c.name.localeCompare(b.c.name) || K.cmpNumber(a.c, b.c));
  return out; // "number": already in set and number order, oldest set first
}
let refreshNote = "";
function renderColl(app) {
  const c = coll(view.id); if (!c) { location.hash = ""; return; }
  const list = collRows(c), t = K.totals(list);
  const all = K.members(CAT, c);
  const isList = c.kind === "list";
  const seriesList = isList ? [] : [...new Set(all.map(x => x.series))];
  const rarList = isList ? [] : [...new Set(all.map(x => x.rarity).filter(Boolean))].sort();
  const hiddenN = Object.keys(c.hidden || {}).filter(id => c.hidden[id]).length;
  const secretN = isList ? 0 : all.filter(K.isSecret).length;
  const shown = sortRows(list.filter(r => ui.show === "all" || (ui.show === "need" ? !r.have : r.have)));
  const newest = list.reduce((m, r) => { const p = P[r.c.id]; return p && p.up && String(p.up) > m ? String(p.up) : m; }, "");
  app.innerHTML = `
  <div class="panel sum">
    <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div class="kind">${kindOf(c)}${c.series ? " · " + esc(c.series) : ""}${c.rarity ? " · " + esc(c.rarity) : ""}</div>${starBtn(c)}</div>
    <h2>${esc(c.name)}</h2>
    ${c.about ? `<p class="small muted" style="margin:-2px 0 8px">${esc(c.about)}</p>` : ""}
    <div class="nums">
      <div class="big"><span>${t.need ? "Cost to finish" : "Finished"}</span><b>${t.need ? money(t.cost) : "✓"}</b></div>
      <div><span>Have</span><b>${t.have}/${t.total}</b></div>
      <div><span>Worth now</span><b>${money(t.haveValue)}</b></div>
    </div>
    <div class="bar" role="img" aria-label="${t.pct}% complete"><i style="width:${t.pct}%"></i></div>
    <div class="row" style="margin-top:10px">${K.isBinder(c) ? `<a class="btn" href="#b=${esc(c.id)}">Binder pages</a>` : ""}${t.need ? `<a class="btn primary" href="#s=${esc(c.id)}">Shopping list · ${t.need} card${t.need === 1 ? "" : "s"}</a>` : ""}${shown.length ? `<button class="btn" type="button" id="toBinder">Add to a binder</button>` : ""}</div>
    <div class="row" style="margin-top:8px">${c.kind === "artist" ? `<a class="btn small" href="../art/#a=${encodeURIComponent(c.key)}">See their art in the gallery</a>` : ""}${list.length ? `<a class="btn small" href="../art/#like=${encodeURIComponent(c.id)}">Find more like this</a>` : ""}</div>
    <p class="note">${t.pct}% complete.${t.missingUnpriced ? ` ${t.missingUnpriced} card${t.missingUnpriced === 1 ? " has" : "s have"} no price yet and ${t.missingUnpriced === 1 ? "isn't" : "aren't"} in the cost.` : ""} All ${t.total} at market: ${money(t.full)}.</p>
  </div>
  <div class="panel">
    <div class="grid3">
      <div class="field"><label for="fShow">Show</label><select id="fShow"><option value="all">All cards</option><option value="need">Cards I need</option><option value="have">Cards I have</option></select></div>
      <div class="field"><label for="fSort">Sort</label><select id="fSort"><option value="number">${c.kind === "list" ? "As picked" : "Set and number"}</option><option value="new">Newest first</option><option value="high">Highest price</option><option value="low">Lowest price</option><option value="name">Name</option></select></div>
      <div class="field"><span>&nbsp;</span><button class="btn" type="button" id="more">More</button></div>
    </div>
    <div class="seg" role="group" aria-label="Show cards as" style="margin-top:8px"><button type="button" data-look="list" aria-pressed="${ui.look !== "pics"}">List</button><button type="button" data-look="pics" aria-pressed="${ui.look === "pics"}">Pictures</button></div>
    <details style="margin-top:8px" ${c.series || c.rarity || c.secrets === false || hiddenN ? "open" : ""}><summary class="small" style="cursor:pointer;min-height:32px;font-weight:600">Narrow this collection</summary>
      <div class="grid3" style="margin-top:6px">
        ${seriesList.length > 1 ? `<div class="field"><label for="fSeries">Era</label><select id="fSeries"><option value="">All eras</option>${seriesList.map(s => `<option ${s === c.series ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>` : ""}
        ${rarList.length ? `<div class="field"><label for="fRar">Rarity</label><select id="fRar"><option value="">All rarities</option>${rarList.map(s => `<option ${s === c.rarity ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>` : ""}
      </div>
      ${secretN ? `<label class="check"><input type="checkbox" id="fSecret" ${c.secrets !== false ? "checked" : ""}> Include cards numbered past the set size, like secret rares (${secretN})</label>` : ""}
      <label class="check"><input type="checkbox" id="fLab" ${c.useLab !== false ? "checked" : ""}> Tick cards I have in Poke Lab on this browser</label>
      ${hiddenN ? `<button class="btn small" type="button" id="unhide">Bring back ${hiddenN} hidden card${hiddenN === 1 ? "" : "s"}</button>` : ""}
      <p class="note">These change the cost to finish. ${K.isBinder(c) ? "Take a card out from its details. To add cards, open any collection and press Add to a binder." : `Hide a single card from its details.${isList ? ` To add cards, use the <a href="../art/">Art Gallery</a>.` : ""}`}</p>
    </details>
  </div>
  <div class="row" style="justify-content:space-between"><span class="small muted" id="pnote">${esc(refreshNote || (newest ? "Prices from TCGplayer via TCGdex, updated " + dayOf(newest) + "." : ""))}</span><button class="btn small" type="button" id="refresh">Refresh prices</button></div>
  <div class="${ui.look === "pics" && shown.length ? "pics" : "list"}" id="cards">${shown.length ? shown.map(ui.look === "pics" ? picHTML : rowHTML).join("") : `<div class="empty">${ui.show === "need" ? "Nothing left to get. Nice." : ui.show === "have" ? "No cards ticked yet." : "No cards fit. Try widening the filters above."}</div>`}</div>`;
  $("#fShow").value = ui.show; $("#fSort").value = ui.sort;
  $("#fShow").addEventListener("change", e => { ui.show = e.target.value; renderColl(app); });
  app.querySelectorAll("[data-look]").forEach(b => b.addEventListener("click", () => { ui.look = b.dataset.look; try { localStorage.setItem("pokelab-collect-look", ui.look); } catch (e) {} const y = scrollY; renderColl(app); scrollTo(0, y); }));
  $("#fSort").addEventListener("change", e => { ui.sort = e.target.value; renderColl(app); });
  const fs = $("#fSeries"); if (fs) fs.addEventListener("change", e => { c.series = e.target.value; save(); renderColl(app); });
  const fr = $("#fRar"); if (fr) fr.addEventListener("change", e => { c.rarity = e.target.value; save(); renderColl(app); });
  const sec = $("#fSecret"); if (sec) sec.addEventListener("change", e => { c.secrets = e.target.checked; save(); renderColl(app); });
  $("#fLab").addEventListener("change", e => { c.useLab = e.target.checked; save(); renderColl(app); });
  const uh = $("#unhide"); if (uh) uh.addEventListener("click", () => { c.hidden = {}; save(); renderColl(app); });
  $("#refresh").addEventListener("click", () => loadPrices(c, true));
  $("#more").addEventListener("click", () => moreSheet(c));
  wireStar(c, () => renderColl(app));
  const tb = $("#toBinder"); if (tb) tb.addEventListener("click", () => binderSheet(shown.map(r => r.c.id), c));
  $("#cards").addEventListener("change", e => {
    const b = e.target.closest("[data-tick]"); if (!b) return;
    setTick(c, b.dataset.tick, b.checked);
    const keepY = scrollY; renderColl(app); scrollTo(0, keepY);
  });
  $("#cards").addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) cardSheet(c, b.dataset.open); });
}
/* the picture view: the card art large, faded with its price until you have it */
function picHTML(r) {
  const c = r.c, v = r.value != null ? r.value : r.labValue;
  return `<button type="button" class="pic${r.have ? " have" : " miss"}" data-open="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName)} ${esc(c.number)}${r.have ? ", have it" : ", still needed, " + money(v)}"><img src="${esc(catImage(c, false))}" alt="" loading="lazy">${r.have ? `<span class="ok" aria-hidden="true">✓</span>` : `<span class="pp">${money(v)}</span>`}</button>`;
}
function rowHTML(r) {
  const c = r.c, v = r.value != null ? r.value : r.labValue;
  const sub = [`${c.setName} ${c.number}${c.printedTotal && /^\d+$/.test(c.number) ? "/" + c.printedTotal : ""}`, c.rarity].filter(Boolean).join(" · ");
  const fin = r.price ? (r.price.finish !== "normal" ? K.finLabel(r.price.finish) : "") : (r.labValue != null ? "Poke Lab price" : (P[c.id] || !fetching ? "No price" : "…"));
  return `<div class="card${r.have ? " have" : ""}">
    <label class="tick"><input type="checkbox" data-tick="${esc(c.id)}" ${r.have ? "checked" : ""} aria-label="Have ${esc(c.name)}, ${esc(c.setName)} ${esc(c.number)}"></label>
    <button type="button" data-open="${esc(c.id)}" aria-label="Details for ${esc(c.name)}" style="border:0;padding:0;background:none"><img src="${esc(catImage(c, false))}" alt="" loading="lazy"></button>
    <span class="t" data-open="${esc(c.id)}"><b>${esc(c.name)}</b><span>${esc(sub)}</span>${r.fromLab && r.have ? `<span><span class="chip">In Poke Lab${r.own && r.own.qty > 1 ? " ×" + r.own.qty : ""}</span></span>` : r.elsewhere && r.have ? `<span><span class="chip">Ticked in another collection</span></span>` : ""}</span>
    <span class="v" data-open="${esc(c.id)}">${money(v)}${fin ? `<small>${esc(fin)}</small>` : ""}</span>
  </div>`;
}
const tcgSearch = q => `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(q)}`;
const ebaySold = q => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`;
function cardSheet(coll, id) {
  const c = CAT.byId.get(id); if (!c) return;
  const p = P[id], own = OWNED.get(id);
  const u = (p && p.u) || {};
  const fins = Object.keys(u).filter(k => u[k] && (u[k].m || u[k].mid || u[k].l));
  const cur = (coll.finish || {})[id] || "";
  const r = K.rows(CAT, { ...coll, hidden: {} }, { prices: P, owned: OWNED, fx: S.fx.rate }).find(x => x.c.id === id);
  const q = `${c.name} ${c.number}${c.printedTotal && /^\d+$/.test(c.number) ? "/" + c.printedTotal : ""} ${c.setName}`;
  sheet(`<div class="detail"><img src="${esc(catImage(c, true))}" alt="${esc(c.name)}">
    <div><h2>${esc(c.name)}</h2>
      <div class="small muted">${esc(c.setName)} · ${esc(c.number)}${c.printedTotal ? "/" + c.printedTotal : ""}<br>${esc(c.rarity || "")}${c.artist ? "<br>Illus. " + esc(c.artist) : ""}${own ? `<br><span class="chip">In Poke Lab ×${own.qty}</span>` : ""}</div>
      <div style="font:800 32px/1.1 var(--f-d);margin-top:8px">${money(r && (r.value != null ? r.value : r.labValue))}</div>
      <div class="small muted">${r && r.price ? esc(K.finLabel(r.price.finish)) : ""}${p && p.up ? " · " + esc(dayOf(p.up)) : ""}${p && p.src ? " · " + esc(p.src) : ""}</div>
    </div></div>
    ${fins.length ? `<table style="margin-top:12px"><thead><tr><th>TCGplayer</th><th class="n">Market</th><th class="n">Low</th><th class="n">High</th></tr></thead><tbody>${fins.map(k => `<tr><td>${esc(K.finLabel(k))}</td><td class="n">${money(u[k].m)}</td><td class="n">${money(u[k].l)}</td><td class="n">${money(u[k].h)}</td></tr>`).join("")}</tbody></table>` : ""}
    ${p && p.e && (p.e.t || p.e.a30) ? `<p class="note">Cardmarket trend €${(p.e.t || p.e.a30).toFixed(2)}${S.fx.rate ? " (about " + money((p.e.t || p.e.a30) * S.fx.rate) + ")" : ""}.</p>` : ""}
    ${fins.length > 1 ? `<div class="field" style="margin-top:10px"><label for="cFin">Count this card as</label><select id="cFin"><option value="">Cheapest usual finish</option>${fins.map(k => `<option value="${k}" ${k === cur ? "selected" : ""}>${esc(K.finLabel(k))}</option>`).join("")}</select></div>` : ""}
    <div class="row" style="margin-top:12px">
      <a class="btn small" href="${esc(tcgSearch(q))}" target="_blank" rel="noopener">TCGplayer</a>
      <a class="btn small" href="${esc(ebaySold(q))}" target="_blank" rel="noopener">eBay sold</a>
      <button class="btn small" type="button" id="cBinder">Add to a binder</button>
      ${K.isBinder(coll) ? `<button class="btn small" type="button" id="cOut">Take out of this binder</button>` : `<button class="btn small" type="button" id="cHide">${(coll.hidden || {})[id] ? "Bring back" : "Hide from this collection"}</button>`}
      <button class="btn small" type="button" data-close>Close</button>
    </div>`);
  const f = $("#cFin"); if (f) f.addEventListener("change", e => { coll.finish = coll.finish || {}; if (e.target.value) coll.finish[id] = e.target.value; else delete coll.finish[id]; save(); render(); });
  $("#cBinder").addEventListener("click", () => binderSheet([id], coll, true));
  const out = $("#cOut"); if (out) out.addEventListener("click", () => takeOut(coll, id));
  const hide = $("#cHide"); if (hide) hide.addEventListener("click", () => { coll.hidden = coll.hidden || {}; if (coll.hidden[id]) delete coll.hidden[id]; else coll.hidden[id] = 1; save(); closeSheet(); render(); toast(coll.hidden[id] ? "Hidden. Bring it back under Narrow this collection." : "Back in the collection"); });
}
/* a link that opens this collection or binder on anyone's phone; everything is packed into the link */
function linkSheet(c) {
  const what = K.isBinder(c) ? "binder" : "collection";
  sheet(`<h2>Share a link to ${esc(c.name)}</h2>
    <p class="small">Anyone who opens the link sees this ${what} with its cards${K.isBinder(c) ? " in your page layout" : ""}, and can save their own copy. Use it to move a ${what} to another phone or browser too.</p>
    <label class="row small" style="gap:8px;margin-top:8px;flex-wrap:nowrap"><input type="checkbox" id="lHave" checked style="width:20px;height:20px"> <span>Show which cards I have</span></label>
    <p class="note">The link is a snapshot. Changes you make later aren't in it, so share a new link after big changes. Your prices and your Poke Lab cards stay on this phone.</p>
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="lGo">Share link</button><button class="btn" type="button" data-close>Cancel</button></div>`);
  $("#lGo").addEventListener("click", async () => {
    const have = $("#lHave").checked ? collRows(c).filter(r => r.have).map(r => r.c.id) : null;
    let url;
    try { url = location.href.split("#")[0] + "#share=" + await K.encodeShare(K.packShare(c, have)); } catch (e) { toast("Couldn't make the link on this browser"); return; }
    const title = `${c.name} (Poke Lab ${what})`;
    try { if (navigator.share) { await navigator.share({ title, url }); closeSheet(); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(url); closeSheet(); toast("Copied the link"); }
    catch (e) { sheet(`<h2>Link to ${esc(c.name)}</h2><textarea style="width:100%;min-height:30vh" readonly>${esc(url)}</textarea><button class="btn" type="button" data-close>Close</button>`); }
  });
}
/* someone's shared link: a look at the collection, then save a copy */
function renderShared(app) {
  if (!SHARED || SHARED.wait) { app.innerHTML = `<div class="panel muted">Opening the shared collection…</div>`; return; }
  if (SHARED.bad) { app.innerHTML = `<div class="panel"><h2>This link didn't open</h2><p>It may be cut short or come from a newer Poke Lab. Ask for the link again, and copy all of it.</p><a class="btn" href="#">Go to your collections</a></div>`; return; }
  const c = SHARED.coll, theirs = new Set(SHARED.have);
  const list = K.rows(CAT, c, { prices: P, owned: null, fx: S.fx.rate }).map(r => ({ ...r, have: theirs.has(r.c.id) }));
  const t = K.totals(list), bind = K.isBinder(c), L = bind ? K.binderLayout(c) : null;
  const known = list.filter(r => r.value != null), full = known.reduce((m, r) => m + r.value, 0);
  app.innerHTML = `
  <div class="panel sum">
    <div class="kind">${bind ? "Shared binder" : "Shared collection · " + kindOf(c)}${c.series ? " · " + esc(c.series) : ""}${c.rarity ? " · " + esc(c.rarity) : ""}</div>
    <h2>${esc(c.name)}</h2>
    ${c.about ? `<p class="small muted" style="margin:-2px 0 8px">${esc(c.about)}</p>` : ""}
    <div class="nums">
      <div class="big"><span>All at market</span><b>${known.length ? money(full) : "—"}</b></div>
      <div><span>Cards</span><b>${list.length}</b></div>
      <div><span>${bind ? "Pages" : "They have"}</span><b>${bind ? L.pages : SHARED.have.length ? t.have : "—"}</b></div>
    </div>
    ${list.length ? "" : `<p class="note">None of these cards are in this phone's card list yet. Reload Poke Lab to get the newest list.</p>`}
    ${SHARED.have.length ? `<p class="note">Cards with a check are ones the sender has${bind ? ` (${t.have} of ${t.total})` : ""}.</p>` : ""}
    ${known.length < list.length ? `<p class="note" id="pnote">${esc(refreshNote || `${list.length - known.length} card${list.length - known.length === 1 ? " has" : "s have"} no price yet.`)}</p>` : ""}
    ${SHARED.have.length ? `<label class="row small" style="gap:8px;margin-top:8px;flex-wrap:nowrap"><input type="checkbox" id="shTick" style="width:20px;height:20px"> <span>Also tick the cards they have (for moving your own collection)</span></label>` : ""}
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="shSave">Save to my collections</button><a class="btn" href="#">Not now</a></div>
  </div>
  ${list.length ? `<div class="pics" id="cards">${list.map(picHTML).join("")}</div>` : ""}`;
  $("#cards") && $("#cards").addEventListener("click", e => { const b = e.target.closest("[data-open]"); const r = b && list.find(x => x.c.id === b.dataset.open); if (r) sheet(`<div class="detail"><img src="${esc(catImage(r.c, true))}" alt="${esc(r.c.name)}"><div><h2>${esc(r.c.name)}</h2><div class="small muted">${esc(r.c.setName)} · ${esc(r.c.number)}${r.c.rarity ? "<br>" + esc(r.c.rarity) : ""}</div><div style="font:800 28px/1.1 var(--f-d);margin-top:8px">${money(r.value)}</div></div></div><button class="btn" type="button" data-close style="margin-top:12px">Close</button>`); });
  $("#shSave").addEventListener("click", () => {
    reloadState();
    const copy = JSON.parse(JSON.stringify(c)); copy.id = uid(); copy.created = Date.now();
    if ($("#shTick") && $("#shTick").checked) for (const id of SHARED.have) copy.checked[id] = 1;
    S.colls.unshift(copy); save(); SHARED = null;
    toast(`Saved ${copy.name} to your collections`);
    location.hash = (bind ? "b=" : "c=") + copy.id;
  });
}
function moreSheet(c) {
  sheet(`<h2>${esc(c.name)}</h2>
    <div class="field"><label for="mName">Name</label><input type="text" id="mName" value="${esc(c.name)}"></div>
    <div class="list" style="margin-top:12px">
      <a class="btn" href="#s=${esc(c.id)}">Shopping list</a>
      <button class="btn" type="button" id="mLink">Share a link to this ${K.isBinder(c) ? "binder" : "collection"}</button>
      <button class="btn" type="button" id="mShare">Share what I still need</button>
      <button class="btn" type="button" id="mTickAll">Tick every card shown</button>
      <button class="btn" type="button" id="mClear">Clear my ticks</button>
      <button class="btn" type="button" id="mDel" style="color:var(--accent)">Delete this ${K.isBinder(c) ? "binder" : "collection"}</button>
      <button class="btn ghost" type="button" data-close>Done</button>
    </div>
    <p class="note">Ticks you make here stay in this collection. They don't add cards to your Poke Lab binder.</p>`);
  $("#mName").addEventListener("change", e => { const v = e.target.value.trim(); if (v) { c.name = v; save(); render(); } });
  $("#mLink").addEventListener("click", () => linkSheet(c));
  $("#mShare").addEventListener("click", async () => {
    const text = K.wantList(c, collRows(c));
    try { if (navigator.share) { await navigator.share({ title: c.name, text }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Copied the list"); } catch (e) { sheet(`<h2>What I still need</h2><textarea style="width:100%;min-height:50vh" readonly>${esc(text)}</textarea><button class="btn" type="button" data-close>Close</button>`); }
  });
  $("#mTickAll").addEventListener("click", () => {
    const list = collRows(c).filter(r => ui.show === "all" || (ui.show === "need" ? !r.have : r.have));
    const before = JSON.stringify(c.checked || {});
    c.checked = c.checked || {}; for (const r of list) c.checked[r.c.id] = 1;
    save(); closeSheet(); render(); undoToast(`Ticked ${list.length} cards`, () => { c.checked = JSON.parse(before); save(); render(); });
  });
  $("#mClear").addEventListener("click", () => {
    const before = JSON.stringify(c.checked || {});
    c.checked = {}; save(); closeSheet(); render(); undoToast("Cleared your ticks", () => { c.checked = JSON.parse(before); save(); render(); });
  });
  $("#mDel").addEventListener("click", () => {
    const i = S.colls.indexOf(c); S.colls.splice(i, 1); save(); closeSheet(); location.hash = "";
    undoToast(`Deleted ${c.name}`, () => { S.colls.splice(i, 0, c); save(); location.hash = (K.isBinder(c) ? "b=" : "c=") + c.id; });
  });
}
/* ---------- shopping list: the cards still needed, grouped by set, with a cart tick and a "got it" button ---------- */
function shopText(c, groups, t) {
  const lines = [`${c.name}: shopping list, ${t.need} card${t.need === 1 ? "" : "s"}, about ${money(t.cost)}${t.missingUnpriced ? ` (${t.missingUnpriced} without a price)` : ""}`];
  for (const g of groups) { lines.push("", `${g.name} (${g.rows.length})`); for (const r of g.rows) lines.push(`${(c.cart || {})[r.c.id] ? "[x]" : "[ ]"} ${r.c.name} ${r.c.number}${r.c.printedTotal && /^\d+$/.test(r.c.number) ? "/" + r.c.printedTotal : ""}${r.c.rarity ? " · " + r.c.rarity : ""} · ${money(r.value != null ? r.value : r.labValue)}`); }
  return lines.join("\n");
}
function renderShop(app) {
  const c = coll(view.id); if (!c) { location.hash = ""; return; }
  const list = collRows(c), t = K.totals(list);
  const need = list.filter(r => !r.have);
  const cart = c.cart || {};
  const v = r => r.value != null ? r.value : r.labValue;
  const map = new Map();
  for (const r of need) { const k = r.c.setId; if (!map.has(k)) map.set(k, { name: r.c.setName, released: r.c.released, rows: [] }); map.get(k).rows.push(r); }
  const groups = [...map.values()].sort((a, b) => b.rows.length - a.rows.length || String(b.released).localeCompare(String(a.released)));
  for (const g of groups) g.rows.sort((a, b) => K.cmpNumber(a.c, b.c));
  const inCart = need.filter(r => cart[r.c.id]);
  const cartCost = inCart.reduce((s, r) => s + (v(r) || 0), 0);
  const q = x => `${x.name} ${x.number}${x.printedTotal && /^\d+$/.test(x.number) ? "/" + x.printedTotal : ""} ${x.setName}`;
  app.innerHTML = `
  <div class="panel sum">
    <div class="kind">Shopping list</div>
    <h2>${esc(c.name)}</h2>
    <div class="nums">
      <div class="big"><span>Still to buy</span><b>${money(t.cost)}</b></div>
      <div><span>Cards</span><b>${t.need}</b></div>
      <div><span>In my cart</span><b>${inCart.length ? money(cartCost) : "0"}</b></div>
    </div>
    <p class="note">${t.missingUnpriced ? `${t.missingUnpriced} card${t.missingUnpriced === 1 ? " has" : "s have"} no price and ${t.missingUnpriced === 1 ? "isn't" : "aren't"} in the total. ` : ""}Tick a card when it's in a cart or on order. Press Got it when it arrives, and it's ticked off the checklist.</p>
    <div class="row"><a class="btn" href="#c=${esc(c.id)}">Checklist</a><button class="btn" type="button" id="shShare">Share or copy</button><button class="btn" type="button" id="shPrint">Print</button></div>
  </div>
  ${groups.length > 1 ? `<p class="small muted" style="margin:0 2px">Sets with the most cards you need come first, so a seller with one set can fill several at once.</p>` : ""}
  <div id="shopList" class="list" style="gap:12px">${groups.length ? groups.map(g => `<div class="panel" style="padding:12px 12px 6px">
    <h3 style="margin:0 0 6px;font:700 16px/1.25 var(--f-d)">${esc(g.name)} <span class="small muted">· ${g.rows.length} card${g.rows.length === 1 ? "" : "s"} · ${money(g.rows.reduce((s, r) => s + (v(r) || 0), 0))}</span></h3>
    <div class="list">${g.rows.map(r => `<div class="card${cart[r.c.id] ? " have" : ""}">
      <label class="tick"><input type="checkbox" data-cart="${esc(r.c.id)}" ${cart[r.c.id] ? "checked" : ""} aria-label="In my cart: ${esc(r.c.name)} ${esc(r.c.number)}"></label>
      <img src="${esc(catImage(r.c, false))}" alt="" loading="lazy">
      <span class="t shop"><b>${esc(r.c.name)}</b><span>${esc(r.c.number)}${r.c.printedTotal && /^\d+$/.test(r.c.number) ? "/" + r.c.printedTotal : ""}${r.c.rarity ? " · " + esc(r.c.rarity) : ""}</span>
        <span class="row" style="gap:6px;margin-top:4px"><a class="lk" href="${esc(tcgSearch(q(r.c)))}" target="_blank" rel="noopener">TCGplayer</a><a class="lk" href="${esc(ebaySold(q(r.c)))}" target="_blank" rel="noopener">eBay sold</a><button class="lk got" type="button" data-got="${esc(r.c.id)}">Got it</button></span></span>
      <span class="v">${money(v(r))}</span>
    </div>`).join("")}</div></div>`).join("") : `<div class="panel empty">Nothing left to buy. This collection is done.</div>`}</div>`;
  $("#shShare").addEventListener("click", async () => {
    const text = shopText(c, groups, t);
    try { if (navigator.share) { await navigator.share({ title: c.name + " shopping list", text }); return; } } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(text); toast("Copied the shopping list"); } catch (e) { sheet(`<h2>Shopping list</h2><textarea style="width:100%;min-height:50vh" readonly>${esc(text)}</textarea><button class="btn" type="button" data-close>Close</button>`); }
  });
  $("#shPrint").addEventListener("click", () => print());
  $("#shopList").addEventListener("change", e => {
    const b = e.target.closest("[data-cart]"); if (!b) return;
    c.cart = c.cart || {}; if (b.checked) c.cart[b.dataset.cart] = 1; else delete c.cart[b.dataset.cart];
    save(); const y = scrollY; renderShop(app); scrollTo(0, y);
  });
  app.querySelectorAll("[data-got]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.got; c.checked = c.checked || {}; c.checked[id] = 1; if (c.cart) delete c.cart[id];
    save(); const y = scrollY; renderShop(app); scrollTo(0, y);
    const card = CAT.byId.get(id);
    undoToast(`Ticked off ${card ? card.name : "the card"}`, () => { delete c.checked[id]; save(); render(); });
  }));
}
/* ---------- binders ---------- */
function takeOut(b, id) {
  const before = (b.ids || []).slice();
  if (K.emptySlot(b, id) < 0) return;
  save(); closeSheet(); const y = scrollY; render(); scrollTo(0, y);
  const card = CAT.byId.get(id);
  undoToast(`Took ${card ? card.name : "the card"} out of ${b.name}`, () => { b.ids = before; save(); render(); });
}
/* add cards to a binder you pick, or to a new one; from: the collection they came from */
function binderSheet(ids, from, single) {
  const binders = S.colls.filter(x => K.isBinder(x) && x !== from);
  const card = single ? CAT.byId.get(ids[0]) : null;
  const def = from ? (K.isBinder(from) ? from.name + " (copy)" : from.name + " binder") : "My binder";
  sheet(`<h2>Add to a binder</h2>
    <p class="small" style="margin:0 0 10px">${single ? `Puts ${esc(card ? card.name : "this card")} after the last card in the binder.` : `Adds the ${plural(ids.length, "card")} shown now, in this order. Cards already in the binder aren't added twice.`}</p>
    ${binders.length ? `<ul class="results" style="margin:0 0 12px">${binders.map(b => `<li><button type="button" data-bin="${esc(b.id)}"><b>${esc(b.name)}</b><span>${plural((b.ids || []).length, "card")}</span></button></li>`).join("")}</ul>` : ""}
    <div class="field"><label for="bName">${binders.length ? "Or make a new binder" : "Name your new binder"}</label><input type="text" id="bName" value="${esc(def)}" maxlength="80"></div>
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="bNew">Make new binder</button><button class="btn ghost" type="button" data-close>Cancel</button></div>`);
  const carry = b => { if (from && from.finish) { b.finish = b.finish || {}; for (const id of ids) if (from.finish[id] && !b.finish[id]) b.finish[id] = from.finish[id]; } };
  $("#sheet").querySelectorAll("[data-bin]").forEach(btn => btn.addEventListener("click", () => {
    const b = coll(btn.dataset.bin); if (!b) return;
    const before = (b.ids || []).slice(); const n = K.addToBinder(b, ids); carry(b);
    closeSheet();
    if (!n) { toast(single ? `Already in ${b.name}` : `All of these are already in ${b.name}`); return; }
    save(); render();
    undoToast(single ? `Added to ${b.name}` : `Added ${plural(n, "card")} to ${b.name}`, () => { b.ids = before; save(); render(); });
    if (!single) location.hash = "b=" + b.id;
  }));
  $("#bNew").addEventListener("click", () => {
    const name = ($("#bName").value || "").trim() || "My binder";
    const b = K.newBinder(name, ids, from ? from.name : ""); carry(b);
    S.colls.unshift(b); save(); closeSheet();
    if (single) { render(); undoToast(`Made ${name}`, () => { S.colls.splice(S.colls.indexOf(b), 1); save(); render(); }); }
    else location.hash = "b=" + b.id;
  });
}
const gridName = (c, r) => `${c}×${r}`;
function renderBinder(app) {
  const b = coll(view.id); if (!K.isBinder(b)) { location.hash = ""; return; }
  const list = collRows(b), t = K.totals(list);
  const byId = new Map(list.map(r => [r.c.id, r]));
  const L = K.binderLayout(b), gaps = K.gapCount(b);
  const lastUsed = L.slots.reduce((m, id, i) => id && byId.has(id) ? i : m, -1);
  const lastPageEmpty = L.pages > 1 && lastUsed < (L.pages - 1) * L.per;
  const pocketHTML = (id, i) => {
    const r = id && byId.get(id);
    if (!r) return `<span class="pocket empty" data-slot="${i}" aria-label="Empty pocket ${i % L.per + 1}"></span>`;
    const v = r.value != null ? r.value : r.labValue;
    return `<button type="button" class="pocket${r.have ? " have" : " miss"}" data-slot="${i}" aria-label="${esc(r.c.name)}, ${esc(r.c.setName)} ${esc(r.c.number)}${r.have ? ", have it" : ", still needed, " + money(v)}"><img src="${esc(catImage(r.c, false))}" alt="" loading="lazy" draggable="false">${r.have ? `<span class="ok" aria-hidden="true">✓</span>` : `<span class="pp">${money(v)}</span>`}</button>`;
  };
  const opts = (cur) => [1, 2, 3, 4, 5, 6].map(n => `<option ${n === cur ? "selected" : ""}>${n}</option>`).join("");
  const preset = K.GRID_PRESETS.some(([c, r]) => c === L.cols && r === L.rows);
  app.innerHTML = `
  <div class="panel sum">
    <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div class="kind">Binder</div>${starBtn(b)}</div>
    <h2>${esc(b.name)}</h2>
    ${b.about ? `<p class="small muted" style="margin:-2px 0 8px">${esc(b.about)}</p>` : ""}
    <div class="nums">
      <div class="big"><span>${t.need ? "Cost to fill" : "Full"}</span><b>${t.need ? (t.missingUnpriced >= t.need ? "—" : money(t.cost)) : "✓"}</b></div>
      <div><span>Have</span><b>${t.have}/${t.total}</b></div>
      <div><span>Pages</span><b>${L.pages}</b></div>
    </div>
    <div class="bar" role="img" aria-label="${t.pct}% complete"><i style="width:${t.pct}%"></i></div>
    <div class="row" style="margin-top:10px"><a class="btn" href="#c=${esc(b.id)}">Checklist</a>${t.need ? `<a class="btn primary" href="#s=${esc(b.id)}">Shopping list · ${t.need}</a>` : ""}<button class="btn" type="button" id="more">More</button></div>
  </div>
  <div class="panel">
    <div class="field"><span>Pockets on each page, across by down</span>
      <div class="seg" role="group" aria-label="Page size">${K.GRID_PRESETS.map(([c, r]) => `<button type="button" data-grid="${c}x${r}" aria-pressed="${c === L.cols && r === L.rows}">${gridName(c, r)}</button>`).join("")}<button type="button" id="gOther" aria-pressed="${!preset}">Other</button></div>
    </div>
    <div class="row" id="gCustom" style="margin-top:8px" ${preset ? "hidden" : ""}>
      <label class="small muted" for="gCols">Across</label><select id="gCols" style="width:76px">${opts(L.cols)}</select>
      <label class="small muted" for="gRows">Down</label><select id="gRows" style="width:76px">${opts(L.rows)}</select>
    </div>
    <div class="row" style="margin-top:10px"><button class="btn small" type="button" id="addPage">Add a blank page</button>${lastPageEmpty ? `<button class="btn small" type="button" id="dropPage">Remove the empty last page</button>` : ""}${gaps ? `<button class="btn small" type="button" id="closeGaps">Close ${plural(gaps, "empty pocket")}</button>` : ""}</div>
    <p class="note">Press and hold a card, then drag it to another pocket. Dropping it on a card swaps the two, and dropping it on an empty pocket moves it there. Tap a card to tick it, move it or take it out.</p>
    ${refreshNote ? `<p class="note" id="pnote">${esc(refreshNote)}</p>` : ""}
  </div>
  ${list.length ? `<div class="bpages" id="bpages">${Array.from({ length: L.pages }, (_, k) => `<section class="bpage" aria-label="Page ${k + 1}"><h3>Page ${k + 1}</h3><div class="pockets" style="grid-template-columns:repeat(${L.cols},minmax(0,1fr))">${L.slots.slice(k * L.per, (k + 1) * L.per).map((id, j) => pocketHTML(id, k * L.per + j)).join("")}</div></section>`).join("")}</div>`
  : `<div class="panel empty">This binder is empty. Open any collection and press Add to a binder.</div>`}`;
  const redraw = () => { const y = scrollY; renderBinder(app); scrollTo(0, y); };
  $("#more").addEventListener("click", () => moreSheet(b));
  wireStar(b, () => renderBinder(app));
  app.querySelectorAll("[data-grid]").forEach(x => x.addEventListener("click", () => { const [c, r] = x.dataset.grid.split("x").map(Number); b.cols = c; b.rows = r; delete b.pocket; save(); redraw(); }));
  $("#gOther").addEventListener("click", () => { $("#gCustom").hidden = false; $("#gOther").setAttribute("aria-pressed", "true"); $("#gCols").focus(); });
  const custom = () => { b.cols = Number($("#gCols").value); b.rows = Number($("#gRows").value); delete b.pocket; save(); redraw(); };
  $("#gCols").addEventListener("change", custom); $("#gRows").addEventListener("change", custom);
  $("#addPage").addEventListener("click", () => { b.minPages = L.pages + 1; save(); redraw(); toast(`Added page ${L.pages + 1}`); });
  const dp = $("#dropPage"); if (dp) dp.addEventListener("click", () => { b.minPages = Math.max(1, Math.ceil((lastUsed + 1) / L.per)); save(); redraw(); });
  const cg = $("#closeGaps"); if (cg) cg.addEventListener("click", () => { const before = b.ids.slice(); K.closeGaps(b); save(); redraw(); undoToast(`Closed ${plural(gaps, "empty pocket")}`, () => { b.ids = before; save(); redraw(); }); });
  const root = $("#bpages"); if (!root) return;
  root.addEventListener("click", e => { if (Date.now() - dragEnded < 350) return; const x = e.target.closest("button.pocket[data-slot]"); if (x) pocketSheet(b, Number(x.dataset.slot)); });
  root.addEventListener("contextmenu", e => { if (e.target.closest(".pocket")) e.preventDefault(); });
  wireDrag(root, (from, to) => { if (K.swapSlots(b, from, to)) { save(); redraw(); } });
}
/* drag a pocket onto another: hold about a quarter second on a touch screen (so a swipe still scrolls), or just drag with a mouse */
let dragEnded = 0, d = null, dragWired = false;
function wireDrag(root, drop) {
  const at = (x, y) => { const el = document.elementFromPoint(x, y); return el && el.closest ? el.closest(".pocket[data-slot]") : null; };
  const begin = () => {
    if (!d || d.on) return;
    d.on = true;
    const r = d.el.getBoundingClientRect();
    const g = d.ghost = document.createElement("div"); g.className = "ghost";
    g.style.width = r.width + "px"; g.style.height = r.height + "px";
    const im = d.el.querySelector("img"); if (im) g.appendChild(im.cloneNode());
    document.body.appendChild(g); d.el.classList.add("lifted"); document.body.classList.add("dragging");
    d.ox = r.width / 2; d.oy = r.height / 2; place(d.x, d.y);
    if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
    const tick = () => { if (!d || !d.on) return; const edge = 70, h = innerHeight; if (d.y < edge) scrollBy(0, -Math.ceil((edge - d.y) / 4)); else if (d.y > h - edge) scrollBy(0, Math.ceil((d.y - (h - edge)) / 4)); hover(); d.raf = requestAnimationFrame(tick); };
    d.raf = requestAnimationFrame(tick);
  };
  const place = (x, y) => { if (d && d.ghost) d.ghost.style.transform = `translate(${x - d.ox}px, ${y - d.oy}px) scale(1.06)`; };
  const hover = () => { const t = at(d.x, d.y); if (t !== d.over) { if (d.over) d.over.classList.remove("over"); d.over = t && t !== d.el ? t : null; if (d.over) d.over.classList.add("over"); } };
  const end = commit => {
    if (!d) return; const s = d; d = null;
    clearTimeout(s.timer); cancelAnimationFrame(s.raf);
    if (s.ghost) s.ghost.remove(); s.el.classList.remove("lifted"); if (s.over) s.over.classList.remove("over"); document.body.classList.remove("dragging");
    if (s.on) { dragEnded = Date.now(); if (commit && s.over) s.drop(Number(s.el.dataset.slot), Number(s.over.dataset.slot)); }
  };
  root.addEventListener("pointerdown", e => {
    const el = e.target.closest("button.pocket[data-slot]"); if (!el || (e.pointerType === "mouse" && e.button !== 0)) return;
    end(false);
    d = { el, drop, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, mouse: e.pointerType === "mouse", on: false };
    if (!d.mouse) d.timer = setTimeout(begin, 260);
  });
  // once a card is lifted, a finger moving must drag it, not scroll the page
  root.addEventListener("touchmove", e => { if (d && d.on && e.cancelable) e.preventDefault(); }, { passive: false });
  if (dragWired) return; dragWired = true; // the page-wide listeners go on once; the binder view redraws often
  addEventListener("pointermove", e => {
    if (!d || e.pointerId !== d.id) return;
    d.x = e.clientX; d.y = e.clientY;
    const far = Math.hypot(d.x - d.x0, d.y - d.y0);
    if (!d.on) { if (d.mouse && far > 6) begin(); else if (!d.mouse && far > 10) end(false); return; } // a touch that moves first is a scroll
    place(d.x, d.y); hover();
  });
  addEventListener("pointerup", e => { if (d && e.pointerId === d.id) end(true); });
  addEventListener("pointercancel", e => { if (d && e.pointerId === d.id) end(false); });
  addEventListener("keydown", e => { if (e.key === "Escape") end(false); });
  addEventListener("hashchange", () => end(false));
}
function pocketSheet(b, i) {
  const id = (b.ids || [])[i]; const r = id && collRows(b).find(x => x.c.id === id); if (!r) return;
  const c = r.c, L = K.binderLayout(b), n = L.slots.length;
  const v = r.value != null ? r.value : r.labValue;
  const redraw = j => { const y = scrollY; renderBinder($("#app")); scrollTo(0, y); pocketSheet(b, j); };
  sheet(`<div class="detail"><img src="${esc(catImage(c, true))}" alt="${esc(c.name)}">
    <div><h2>${esc(c.name)}</h2>
      <div class="small muted">${esc(c.setName)} · ${esc(c.number)}${c.printedTotal ? "/" + c.printedTotal : ""}${c.rarity ? "<br>" + esc(c.rarity) : ""}</div>
      <div style="font:800 28px/1.1 var(--f-d);margin-top:8px">${money(v)}</div>
      <div class="small muted">Page ${Math.floor(i / L.per) + 1}, pocket ${i % L.per + 1}</div>
    </div></div>
    <label class="check" style="margin-top:8px"><input type="checkbox" id="pHave" ${r.have ? "checked" : ""}> I have this card</label>
    <div class="row" style="margin-top:6px"><button class="btn small" type="button" id="pPrev" ${i === 0 ? "disabled" : ""}>Move back a pocket</button><button class="btn small" type="button" id="pNext" ${i >= n - 1 ? "disabled" : ""}>Move on a pocket</button></div>
    <div class="row" style="margin-top:8px;flex-wrap:nowrap"><label for="pPage" class="small muted" style="white-space:nowrap">Page</label><input type="number" id="pPage" min="1" max="${L.pages}" value="${Math.floor(i / L.per) + 1}" inputmode="numeric" class="num"><label for="pSlot" class="small muted" style="white-space:nowrap">pocket</label><input type="number" id="pSlot" min="1" max="${L.per}" value="${i % L.per + 1}" inputmode="numeric" class="num"><button class="btn small" type="button" id="pGo">Move</button></div>
    <p class="note">Moving onto a card swaps the two.</p>
    <div class="row" style="margin-top:12px">
      <button class="btn small" type="button" id="pInfo">Prices and links</button>
      <button class="btn small" type="button" id="pOut">Take out of this binder</button>
      <button class="btn small" type="button" data-close>Close</button>
    </div>`);
  $("#pHave").addEventListener("change", e => { setTick(b, c.id, e.target.checked); const y = scrollY; renderBinder($("#app")); scrollTo(0, y); });
  $("#pPrev").addEventListener("click", () => { if (K.swapSlots(b, i, i - 1)) { save(); redraw(i - 1); } });
  $("#pNext").addEventListener("click", () => { if (K.swapSlots(b, i, i + 1)) { save(); redraw(i + 1); } });
  $("#pGo").addEventListener("click", () => {
    const pg = Math.round(Number($("#pPage").value)), sl = Math.round(Number($("#pSlot").value));
    if (!(pg >= 1 && sl >= 1 && sl <= L.per)) { toast(`Pick a page, and a pocket from 1 to ${L.per}`); return; }
    const j = (pg - 1) * L.per + sl - 1;
    if (pg > L.pages) b.minPages = pg;
    if (K.swapSlots(b, i, j)) { save(); redraw(j); }
  });
  $("#pInfo").addEventListener("click", () => cardSheet(b, c.id));
  $("#pOut").addEventListener("click", () => takeOut(b, c.id));
}
function undoToast(msg, undo) {
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status");
  t.innerHTML = `${esc(msg)} <button type="button" style="margin-left:10px;background:none;border:0;color:inherit;text-decoration:underline;font-weight:700;cursor:pointer;min-height:32px">Undo</button>`;
  t.querySelector("button").addEventListener("click", () => { t.remove(); undo(); });
  document.body.appendChild(t); setTimeout(() => t.remove(), 7000);
}

async function loadPrices(c, force) {
  if (fetching) return;
  const cards = K.scoped(CAT, { ...c, hidden: {} });
  const btn = $("#refresh"); if (btn) btn.disabled = true;
  let lastDraw = 0;
  fetching = fetchPrices(cards, force, (d, n) => {
    refreshNote = `Getting prices… ${d} of ${n}`;
    const el = $("#pnote"); if (el) el.textContent = refreshNote;
    if (Date.now() - lastDraw > 1500 && (view.name === "coll" || view.name === "shop" || view.name === "binder" || view.name === "shared")) { lastDraw = Date.now(); const y = scrollY; render(); scrollTo(0, y); }
  });
  const res = await fetching; fetching = null;
  refreshNote = res.n && !res.reached ? "Couldn't reach the price sites. Saved prices are shown." : res.missed ? "One price site didn't answer, so some cards have no price. Try Refresh prices later." : "";
  if (["coll", "home", "shop", "binder", "shared"].includes(view.name)) { const y = scrollY; render(); scrollTo(0, y); }
}

/* ---------- start ---------- */
render();
Promise.all([catReady, labReady, loadFX()]).then(() => {
  route();
  if (["coll", "shop", "binder"].includes(view.name)) loadPrices(coll(view.id), false);
});
addEventListener("hashchange", () => { if (CAT && ["coll", "shop", "binder"].includes(view.name)) loadPrices(coll(view.id), false); });
}
