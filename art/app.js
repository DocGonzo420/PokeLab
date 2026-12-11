/* Art Gallery: browse card art by illustrator, colour, place, mood and style; see each card's price and
   what a whole collection costs; turn any theme or idea into a checklist on the Collections page. */
{
"use strict";
const K = window.CollCalc, A_ = window.ArtCalc;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const money = K.money, norm = K.norm;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayOf = s => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? MONTHS[+m[2] - 1] + " " + +m[3] : ""; };
const cost = t => t.n && t.unpriced >= t.n ? "—" : money(t.cost);
const plural = (n, a, b) => n + " " + (n === 1 ? a : (b || a + "s"));

/* ---------- saved state ---------- */
const AKEY = "pokelab-art-v1", CKEY = "pokelab-collect-v1", PKEY = "pokelab-collect-prices-v1";
let ST; try { ST = JSON.parse(localStorage.getItem(AKEY) || "null"); } catch (e) { ST = null; }
if (!ST || ST.v !== 1) ST = { v: 1, picks: [], kind: "ir", aSort: "ir", aTier: "", aIR: true, f: { kind: "ir", sort: "new" }, idea: "" };
const saveST = () => { try { localStorage.setItem(AKEY, JSON.stringify(ST)); } catch (e) {} };
let LIVE = {}; try { LIVE = JSON.parse(localStorage.getItem(PKEY) || "null") || {}; } catch (e) {}
let FX = 0; try { const o = JSON.parse(localStorage.getItem("pokelab-fx") || "null"); FX = (o && o.rate) || 0; const s = JSON.parse(localStorage.getItem(CKEY) || "null"); if (!FX && s && s.fx) FX = s.fx.rate || 0; } catch (e) {}
/* a live price the Collections page fetched in the last 3 days beats the weekly snapshot */
const live = c => { const p = LIVE[c.id]; if (!p || p.none || Date.now() - (p.at || 0) > 3 * 864e5) return null; const r = K.pickPrice(p, "", FX); return r ? r.v : null; };
const price = c => A_.priceOf(c, live);

/* the cards you have: logged in Poke Lab on this browser, or ticked in any of your collections */
let LAB = null, HAVE = new Map();
const readColls = () => { try { const s = JSON.parse(localStorage.getItem(CKEY) || "null"); return s && s.v === 1 ? s : null; } catch (e) { return null; } };
const writeColls = S => { try { localStorage.setItem(CKEY, JSON.stringify(S)); return true; } catch (e) { toast("Couldn't save on this phone (storage full?)"); return false; } };
function computeHave() { const S = readColls(); HAVE = K.haveMap(LAB, S ? S.colls : []); }
const labReady = K.readLab().then(list => {
  LAB = new Map();
  for (const r of list || []) { if (r.lang || !r.cardId) continue; const ex = LAB.get(r.cardId) || { qty: 0 }; ex.qty += Math.max(1, r.qty || 1); LAB.set(r.cardId, ex); }
}).catch(() => {});
const haveIt = id => HAVE.has(id);

function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
function sheet(html) { $("#sheet").innerHTML = `<div class="sheet" data-close-bg><div role="dialog" aria-modal="true">${html}</div></div>`; const f = $("#sheet [role=dialog] button, #sheet [role=dialog] a"); if (f) f.focus(); }
function closeSheet() { $("#sheet").innerHTML = ""; }
$("#sheet").addEventListener("click", e => { if (e.target.matches("[data-close-bg]") || e.target.closest("[data-close]")) closeSheet(); });
addEventListener("keydown", e => { if (e.key === "Escape") closeSheet(); });

/* ---------- data ---------- */
let A = null, err = null, RAW = null;
const getJSON = (u, opt) => fetch(u, opt).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });
const ready = Promise.all([getJSON("../cards.json"), getJSON("../collect.json"), getJSON("../art.json").catch(() => null), getJSON("../art-prices.json").catch(() => null)])
  .then(([cards, extra, art, prices]) => { RAW = cards; A = A_.attach(K.buildCatalog(cards, extra), cards, art, prices); })
  .catch(e => { err = e; });
/* the weekly price refresh lives on its own branch so it doesn't need a new pull request each week */
const fresher = ready.then(() => getJSON("https://raw.githubusercontent.com/DocGonzo420/PokeLab/art-prices/art-prices.json", { cache: "no-cache" }))
  .then(p => { if (A && p && p.p && p.built > A.priceBuilt) { A_.setPrices(A.cat, p); A.priceBuilt = p.built; artistCache = null; return true; } }).catch(() => {});

function img(c, large) {
  if (c.im === 0) return `https://images.pokemontcg.io/${c.setId}/${c.number}${large ? "_hires" : ""}.png`;
  if (c.im === 1) return `https://images.scrydex.com/pokemon/${c.id}/${large ? "large" : "small"}`;
  return large ? String(c.im).replace(/\/small$/, "/large").replace(/\.png$/, "_hires.png") : String(c.im || "");
}
const num = c => `${c.number}${c.printedTotal && /^\d+$/.test(c.number) ? "/" + c.printedTotal : ""}`;
const tcgSearch = c => `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(`${c.name} ${num(c)} ${c.setName}`)}`;
const ebaySold = c => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(`${c.name} ${num(c)} ${c.setName}`)}&LH_Sold=1&LH_Complete=1`;
const priceNote = () => A.priceBuilt ? `Prices are TCGplayer market prices from ${dayOf(A.priceBuilt)}, refreshed weekly. A collection you start gets today's prices.` : "No price snapshot yet. A collection you start gets today's prices.";
const kindName = k => ({ ir: "illustration rares", full: "full art cards", all: "cards" })[k];

/* ---------- picks: cards gathered by hand ---------- */
const picked = id => ST.picks.includes(id);
function togglePick(id) { const i = ST.picks.indexOf(id); if (i >= 0) ST.picks.splice(i, 1); else ST.picks.push(id); saveST(); drawTray(); }
function drawTray() {
  const n = ST.picks.length, el = $("#tray");
  document.body.classList.toggle("has-tray", n > 0 && view.name !== "picks");
  if (!n || view.name === "picks" || !A) { el.innerHTML = ""; return; }
  const cards = ST.picks.map(id => A.cat.byId.get(id)).filter(Boolean), t = A_.costOf(cards, live);
  el.innerHTML = `<div class="tray" role="region" aria-label="Cards you picked"><span class="t"><b>${plural(n, "card")}</b> picked · ${cost(t)}${t.unpriced ? `, ${t.unpriced} unpriced` : ""}</span><a class="btn primary" href="#picks">Review</a></div>`;
}

/* ---------- start a collection on the Collections page ---------- */
function startCollection(name, about, cards, then) {
  let S; try { S = JSON.parse(localStorage.getItem(CKEY) || "null"); } catch (e) { S = null; }
  if (!S || S.v !== 1) S = { v: 1, colls: [], fx: { rate: null, at: 0 } };
  const c = A_.toCollection(A, name, about, cards.map(x => x.i), uid());
  S.colls.unshift(c);
  try { localStorage.setItem(CKEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save on this phone (storage full?)"); return; }
  location.href = "../collect/#" + (then === "shop" ? "s=" : "c=") + c.id;
}
function startArtist(a, kind, then) {
  if (kind === "all") { // a plain illustrator collection, which picks up their new cards later
    let S; try { S = JSON.parse(localStorage.getItem(CKEY) || "null"); } catch (e) { S = null; }
    if (!S || S.v !== 1) S = { v: 1, colls: [], fx: { rate: null, at: 0 } };
    const c = { id: uid(), kind: "artist", key: a.key, name: a.name, created: Date.now(), series: "", rarity: "", secrets: true, useLab: true, checked: {}, hidden: {}, finish: {} };
    S.colls.unshift(c); try { localStorage.setItem(CKEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save on this phone (storage full?)"); return; }
    location.href = "../collect/#" + (then === "shop" ? "s=" : "c=") + c.id; return;
  }
  const cards = a.cards.map(i => A.cat.list[i]).filter(c => A_.kindOk(c, kind)).sort(A_.byNewest);
  startCollection(`${a.name} ${kind === "ir" ? "illustration rares" : "full art"}`, `Every ${kindName(kind).replace(/s$/, "")} ${a.name} drew`, cards, then);
}

/* ---------- views ---------- */
let view = { name: "artists" };
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  const [k, v] = h.includes("=") ? [h.slice(0, h.indexOf("=")), h.slice(h.indexOf("=") + 1)] : [h, ""];
  if (k === "like") { view = { name: "ideas" }; render(); scrollTo(0, 0); likeIdeas(v); return; }
  if (k === "a") view = { name: "artist", key: v };
  else if (k === "t") view = { name: "theme", id: v };
  else if (k === "i") view = { name: "idea", n: Number(v) };
  else if (["themes", "browse", "ideas", "picks"].includes(k)) view = { name: k };
  else view = { name: "artists" };
  render(); scrollTo(0, 0);
}
addEventListener("hashchange", () => { closeSheet(); route(); });

function tabs() {
  const t = [["artists", "#", "Illustrators"], ["themes", "#themes", "Themes"], ["ideas", "#ideas", "Collection Lab"], ["browse", "#browse", "All cards"]];
  const cur = { artist: "artists", theme: "themes", idea: "ideas" }[view.name] || view.name;
  return `<nav class="tabs" aria-label="Gallery">${t.map(([k, h, l]) => `<a href="${h}" ${k === cur ? 'aria-current="page"' : ""}>${l}</a>`).join("")}</nav>`;
}
function render() {
  const app = $("#app");
  if (!A) {
    app.innerHTML = err ? `<div class="panel"><h2>The card list didn't load</h2><p>Check your connection and reload. Once it has loaded with signal, this page works offline.</p><button class="btn" type="button" onclick="location.reload()">Reload</button></div>` : `<div class="panel muted">Loading the gallery…</div>`;
    return;
  }
  const fn = { artists: renderArtists, artist: renderArtist, themes: renderThemes, theme: renderTheme, browse: renderBrowse, ideas: renderIdeas, idea: renderIdea, picks: renderPicks }[view.name];
  fn(app); drawTray();
}
const tileHTML = c => `<button type="button" class="tile${picked(c.id) ? " picked" : ""}${haveIt(c.id) ? " own" : ""}" data-card="${esc(c.id)}" aria-label="${esc(c.name)}, ${esc(c.setName)} ${esc(c.number)}${haveIt(c.id) ? ", you have it" : ""}"><img src="${esc(img(c))}" alt="" loading="lazy">${haveIt(c.id) ? `<i class="own" aria-hidden="true">✓</i>` : ""}<span class="p">${money(price(c))}</span><b>${esc(c.name)}</b><span>${esc(c.setName)}</span></button>`;
function wireTiles(root) { root.querySelectorAll("[data-card]").forEach(b => b.addEventListener("click", () => cardSheet(b.dataset.card))); }
const thumbs = (cards, n) => Array.from({ length: n }, (_, k) => cards[k] ? `<img src="${esc(img(cards[k]))}" alt="" loading="lazy">` : `<span class="ph"></span>`).join("");
const kindSeg = (cur, id) => `<div class="seg" role="group" aria-label="Which cards" id="${id}">${Object.entries(A_.KINDS).map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${cur === k}">${l}</button>`).join("")}</div>`;
const approxNote = `<p class="note">A computer read each card's picture to sort it into themes, so a few cards won't fit. After you start a collection you can hide any card from its details.</p>`;

/* ----- Illustrators ----- */
let artistCache = null, aShown = 40, aQ = "";
function artists() { if (!artistCache) artistCache = A_.artistList(A, live); return artistCache; }
function renderArtists(app) {
  if (ST.aTier === "list") ST.aTier = ""; // the old "My TikTok list" filter
  const tiers = [["", "Everyone"], ...A_.TIERS.map(t => [t[0], A_.TIER_LABEL[t[0]] || t[0]])];
  let list = artists();
  const q = norm(aQ);
  if (q) list = list.filter(s => s.key.includes(q) || q.split(" ").every(w => s.key.includes(w)));
  if (ST.aTier) list = list.filter(s => s.tier === ST.aTier);
  if (ST.aIR && !ST.aTier) list = list.filter(s => s.nIR > 0);
  list = A_.sortArtists(list, ST.aSort);
  const tierInfo = A_.TIERS.find(t => t[0] === ST.aTier);
  app.innerHTML = `${tabs()}
  <div class="panel">
    <h2>Pick an illustrator</h2>
    <p style="margin:0 0 10px">Every illustrator with their cards and what a full set of their illustration rares costs. Tap one to see all their art.</p>
    <input type="search" id="aq" placeholder="Search illustrators, like Masa or Narano" value="${esc(aQ)}" autocomplete="off" enterkeyhint="search" aria-label="Search illustrators">
    <div class="seg" role="group" aria-label="Which illustrators" id="aTier" style="margin-top:10px">${tiers.map(([k, l]) => `<button type="button" data-t="${k}" aria-pressed="${ST.aTier === k}">${l}</button>`).join("")}</div>
    ${tierInfo ? `<p class="note">${esc(A_.TIER_NOTE[tierInfo[0]] || tierInfo[1])} Grouped from your illustrator sheet, so today's prices can differ.</p>` : ""}
    <div class="grid3" style="margin-top:10px">
      <div class="field"><label for="aSort">Sort</label><select id="aSort"><option value="ir">Cheapest illustration rare set</option><option value="most">Most illustration rares</option><option value="all">Cheapest set of every card</option><option value="new">Newest cards</option><option value="name">A to Z</option></select></div>
    </div>
    ${!ST.aTier ? `<label class="check"><input type="checkbox" id="aIR" ${ST.aIR ? "checked" : ""}> Only illustrators with illustration rares</label>` : ""}
  </div>
  <p class="small muted" style="margin:0 2px">${plural(list.length, "illustrator")}. ${esc(priceNote())}</p>
  <div class="list" style="gap:10px" id="alist">${list.slice(0, aShown).map(artistRow).join("") || `<div class="empty">No illustrator matches that.</div>`}</div>
  ${list.length > aShown ? `<button class="btn" type="button" id="amore">Show more</button>` : ""}`;
  const aq = $("#aq"); aq.addEventListener("input", () => { aQ = aq.value; aShown = 40; const y = aq.selectionStart; renderArtists(app); const n = $("#aq"); n.focus(); n.setSelectionRange(y, y); });
  $("#aSort").value = ST.aSort; $("#aSort").addEventListener("change", e => { ST.aSort = e.target.value; saveST(); renderArtists(app); });
  const ir = $("#aIR"); if (ir) ir.addEventListener("change", e => { ST.aIR = e.target.checked; saveST(); renderArtists(app); });
  $("#aTier").addEventListener("click", e => { const b = e.target.closest("[data-t]"); if (!b) return; ST.aTier = b.dataset.t; aShown = 40; saveST(); renderArtists(app); });
  const m = $("#amore"); if (m) m.addEventListener("click", () => { aShown += 60; const y = scrollY; renderArtists(app); scrollTo(0, y); });
}
function artistRow(s) {
  return `<a class="art" href="#a=${encodeURIComponent(s.key)}">
    <span class="strip">${thumbs(s.thumbs, 4)}</span>
    <span class="hd"><b>${esc(s.name)}</b>${s.tier ? `<span class="badge">${esc(A_.TIER_LABEL[s.tier] || s.tier)}</span>` : ""}<span class="m">${plural(s.n, "card")}${s.newest ? " · newest " + esc(String(s.newest).slice(0, 4)) : ""}</span></span>
    <span class="cost">${s.nIR ? `<span><b>${cost(s.ir)}</b><br>${plural(s.nIR, "illustration rare")}${s.ir.unpriced ? `, ${s.ir.unpriced} unpriced` : ""}</span>` : ""}<span><b>${cost(s.all)}</b><br>all ${plural(s.n, "card")}${s.all.unpriced ? `, ${s.all.unpriced} unpriced` : ""}</span></span>
  </a>`;
}
function renderArtist(app) {
  const a = A.artistByKey.get(view.key); if (!a) { location.hash = ""; return; }
  const s = A_.artistStats(A, a, live);
  const kind = s.nIR ? ST.kind : (ST.kind === "ir" ? (s.nFull ? "full" : "all") : ST.kind);
  const cards = a.cards.map(i => A.cat.list[i]).filter(c => A_.kindOk(c, kind)).sort(A_.byNewest);
  const t = A_.costOf(cards, live);
  app.innerHTML = `${tabs()}
  <div class="panel sum">
    <div class="kind">Illustrator${s.tier ? " · " + esc(A_.TIER_LABEL[s.tier] || s.tier) : ""}</div>
    <h2>${esc(a.name)}</h2>
    <div class="nums">
      <div class="big"><span>Cost to collect</span><b>${cost(t)}</b></div>
      <div><span>Cards</span><b>${t.n}</b></div>
      <div><span>Unpriced</span><b>${t.unpriced}</b></div>
    </div>
    <div style="margin-top:10px">${kindSeg(kind, "kseg")}</div>
    <div class="row" style="margin-top:10px">${t.n ? `<button class="btn primary" type="button" id="start">Start this collection</button><button class="btn" type="button" id="shop">Shopping list</button>` : ""}</div>
    <p class="note">${s.nIR} illustration rares, ${s.nFull} full art cards, ${s.n} cards in all. ${esc(priceNote())}</p>
  </div>
  <div class="grid" id="grid">${cards.map(tileHTML).join("") || `<div class="empty">No ${kindName(kind)} by ${esc(a.name)}.</div>`}</div>`;
  wireTiles(app);
  $("#kseg").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (!b) return; ST.kind = b.dataset.k; saveST(); renderArtist(app); });
  const st = $("#start"); if (st) { st.addEventListener("click", () => startArtist(a, kind, "")); $("#shop").addEventListener("click", () => startArtist(a, kind, "shop")); }
}

/* ----- Themes ----- */
function themeCards(th, kind, f) {
  let cards = A_.themeTop(A, th, kind, Infinity);
  if (f && f.series) cards = cards.filter(c => c.series === f.series);
  if (f && f.type) cards = cards.filter(c => c.type.includes(f.type));
  if (f && f.max) cards = cards.filter(c => { const v = price(c); return v != null && v <= f.max; });
  return cards;
}
function renderThemes(app) {
  const kind = ST.kind;
  const by = new Map(A_.GROUPS.map(([g]) => [g, []]));
  for (const th of A.themes) { const cards = themeCards(th, kind); if (cards.length >= 3) by.get(th.g).push({ th, cards }); }
  app.innerHTML = `${tabs()}
  <div class="panel">
    <h2>Collect a theme</h2>
    <p style="margin:0 0 10px">Each theme is a whole collection you can start: blue art, night skies, cozy scenes, watercolour styles and more. Tap one to see every card in it and what it costs.</p>
    ${kindSeg(kind, "kseg")}
    ${A.ok ? approxNote : `<p class="warn" style="margin-top:10px">The colour, place, mood and style themes aren't ready yet. They come from reading every card picture, which runs online. Pokémon and type themes work now.</p>`}
  </div>
  ${A_.GROUPS.map(([g, label]) => { const xs = by.get(g); if (!xs.length) return ""; xs.sort((a, b) => g === "pokemon" ? 0 : b.cards.length - a.cards.length);
    return `<section><h2 style="font:800 20px/1.2 var(--f-d);font-stretch:85%;margin:6px 2px 8px">${esc(label)}</h2><div class="themes">${xs.map(({ th, cards }) => {
      const t = A_.costOf(cards, live);
      return `<a class="theme" href="#t=${encodeURIComponent(th.id)}"><span class="strip">${thumbs(cards, 3)}</span><b>${esc(th.name)}</b><span>${plural(cards.length, "card")} · ${cost(t)}</span></a>`;
    }).join("")}</div></section>`; }).join("")}`;
  $("#kseg").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (!b) return; ST.kind = b.dataset.k; saveST(); renderThemes(app); });
}
let tf = { series: "", type: "", max: 0, size: 0 };
function renderTheme(app) {
  const th = A.themeById.get(view.id); if (!th) { location.hash = "themes"; return; }
  if (tf.id !== th.id) tf = { id: th.id, series: "", type: "", max: 0, size: 0 };
  const kind = ST.kind;
  const all = themeCards(th, kind, tf);
  const cards = tf.size ? all.slice(0, tf.size) : all;
  const t = A_.costOf(cards, live);
  const eras = [...new Set(themeCards(th, kind).map(c => c.series))];
  app.innerHTML = `${tabs()}
  <div class="panel sum">
    <div class="kind">Theme · ${esc((A_.GROUPS.find(g => g[0] === th.g) || ["", ""])[1])}</div>
    <h2>${esc(th.name)}</h2>
    <div class="nums">
      <div class="big"><span>Cost to collect</span><b>${cost(t)}</b></div>
      <div><span>Cards</span><b>${t.n}</b></div>
      <div><span>Unpriced</span><b>${t.unpriced}</b></div>
    </div>
    <div style="margin-top:10px">${kindSeg(kind, "kseg")}</div>
    <div class="row" style="margin-top:10px">${t.n ? `<button class="btn primary" type="button" id="start">Start this collection</button><button class="btn" type="button" id="shop">Shopping list</button>` : ""}</div>
  </div>
  <div class="panel">
    <div class="grid3">
      <div class="field"><label for="tSize">How many</label><select id="tSize"><option value="0">All ${all.length}</option>${[9, 18, 27, 36, 54].filter(n => n < all.length).map(n => `<option value="${n}">Best ${n}</option>`).join("")}</select></div>
      ${eras.length > 1 ? `<div class="field"><label for="tEra">Era</label><select id="tEra"><option value="">All eras</option>${eras.map(s => `<option>${esc(s)}</option>`).join("")}</select></div>` : ""}
      ${th.g !== "pokemon" || !th.id.startsWith("type-") ? `<div class="field"><label for="tType">Type</label><select id="tType"><option value="">Any type</option>${Object.entries(A_.TYPE_NAMES).map(([L, n]) => `<option value="${L}">${n}</option>`).join("")}</select></div>` : ""}
      <div class="field"><label for="tMax">Max per card</label><select id="tMax"><option value="0">Any price</option>${[2, 5, 10, 20, 50, 100].map(n => `<option value="${n}">$${n}</option>`).join("")}</select></div>
    </div>
    ${th.exact ? "" : approxNote}
  </div>
  <div class="grid" id="grid">${cards.map(tileHTML).join("") || `<div class="empty">No ${kindName(kind)} fit. Try Full art or Every card above.</div>`}</div>`;
  wireTiles(app);
  for (const [id, key] of [["tSize", "size"], ["tEra", "series"], ["tType", "type"], ["tMax", "max"]]) {
    const el = $("#" + id); if (!el) continue; el.value = String(tf[key] || (key === "series" || key === "type" ? "" : 0));
    el.addEventListener("change", e => { tf[key] = key === "series" || key === "type" ? e.target.value : Number(e.target.value); renderTheme(app); });
  }
  $("#kseg").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (!b) return; ST.kind = b.dataset.k; tf.size = 0; saveST(); renderTheme(app); });
  const name = `${th.name}${kind === "all" ? "" : " · " + (kind === "ir" ? "illustration rares" : "full art")}`;
  const about = [tf.size ? `The ${tf.size} best fits` : "", tf.series, tf.type ? A_.TYPE_NAMES[tf.type] + " types" : "", tf.max ? `$${tf.max} or less each` : ""].filter(Boolean).join(" · ") || "From the Art Gallery";
  const st = $("#start"); if (st) { st.addEventListener("click", () => startCollection(name, about, cards, "")); $("#shop").addEventListener("click", () => startCollection(name, about, cards, "shop")); }
}

/* ----- All cards, with every filter ----- */
let bShown = 60;
function renderBrowse(app) {
  const f = ST.f;
  const list = A_.sortCards(A, A_.filterCards(A, f), f.sort, { live, themes: f.themes });
  const t = A_.costOf(list, live);
  const themeOpts = g => A.themes.filter(x => x.g === g);
  const sel = (id, label, g) => { const xs = themeOpts(g); if (!xs.length) return ""; const cur = (f.themes || []).find(x => xs.some(y => y.id === x)) || "";
    return `<div class="field"><label for="${id}">${label}</label><select id="${id}" data-g="${g}"><option value="">Any</option>${xs.map(x => `<option value="${esc(x.id)}" ${x.id === cur ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>`; };
  const artist = f.artist && A.artistByKey.get(f.artist);
  const poke = f.dex && A.cat.pokemon.find(p => p.dex === Number(f.dex));
  app.innerHTML = `${tabs()}
  <div class="panel">
    <h2>All cards</h2>
    ${kindSeg(f.kind || "all", "kseg")}
    <input type="search" id="bq" style="margin-top:10px" placeholder="Search a card, set or illustrator" value="${esc(f.q || "")}" autocomplete="off" enterkeyhint="search" aria-label="Search cards">
    <div class="grid3" style="margin-top:10px">
      <div class="field"><label for="bArtist">Illustrator</label><input type="text" id="bArtist" list="artistsDL" value="${esc(artist ? artist.name : "")}" placeholder="Anyone" autocomplete="off"></div>
      <div class="field"><label for="bPoke">Pokémon</label><input type="text" id="bPoke" list="pokeDL" value="${esc(poke ? poke.name : "")}" placeholder="Any" autocomplete="off"></div>
      <div class="field"><label for="bType">Type</label><select id="bType"><option value="">Any</option>${Object.entries(A_.TYPE_NAMES).map(([L, n]) => `<option value="${L}" ${f.type === L ? "selected" : ""}>${n}</option>`).join("")}</select></div>
      ${sel("bColor", "Colour", "color")}${sel("bSetting", "Place or weather", "setting")}${sel("bMood", "Mood", "mood")}${sel("bStyle", "Art style", "style")}${sel("bScene", "In the picture", "scene")}
      <div class="field"><label for="bEra">Era</label><select id="bEra"><option value="">Any</option>${[...new Set(A.cat.sets.map(s => s.series))].reverse().map(s => `<option ${f.series === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
      <div class="field"><label for="bMax">Max per card</label><select id="bMax"><option value="0">Any price</option>${[1, 2, 5, 10, 20, 50, 100, 250].map(n => `<option value="${n}" ${f.max === n ? "selected" : ""}>$${n}</option>`).join("")}</select></div>
      <div class="field"><label for="bSort">Sort</label><select id="bSort"><option value="new">Newest</option><option value="old">Oldest</option><option value="cheap">Cheapest</option><option value="price">Priciest</option>${(f.themes || []).length ? `<option value="match">Best fit</option>` : ""}</select></div>
    </div>
    <datalist id="artistsDL">${A.cat.artists.filter(a => a.cards.length > 2).map(a => `<option value="${esc(a.name)}">`).join("")}</datalist>
    <datalist id="pokeDL">${A.cat.pokemon.map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>
    <div class="row" style="margin-top:10px">
      ${list.length ? `<button class="btn primary" type="button" id="start">Start a collection of these ${list.length}</button>` : ""}
      <button class="btn ghost" type="button" id="clear">Clear filters</button>
    </div>
    <p class="note">${plural(list.length, "card")} · ${cost(t)} for all of them${t.unpriced ? `, ${t.unpriced} unpriced` : ""}. ${(f.themes || []).length ? "Colour, place, mood and style are a computer's reading of each picture, so expect a few misses." : ""}</p>
  </div>
  <div class="grid" id="grid">${list.slice(0, bShown).map(tileHTML).join("") || `<div class="empty">Nothing fits all of those. Try clearing one.</div>`}</div>
  ${list.length > bShown ? `<button class="btn" type="button" id="bmore">Show more</button>` : ""}`;
  wireTiles(app);
  $("#bSort").value = f.sort || "new";
  const set = (k, v) => { if (v === "" || v === 0 || v == null) delete f[k]; else f[k] = v; bShown = 60; saveST(); const y = scrollY; renderBrowse(app); scrollTo(0, y); };
  $("#kseg").addEventListener("click", e => { const b = e.target.closest("[data-k]"); if (b) set("kind", b.dataset.k); });
  let qt = 0; $("#bq").addEventListener("input", e => { clearTimeout(qt); qt = setTimeout(() => { f.q = e.target.value; saveST(); bShown = 60; const el = $("#grid"); const list2 = A_.sortCards(A, A_.filterCards(A, f), f.sort, { live, themes: f.themes }); el.innerHTML = list2.slice(0, bShown).map(tileHTML).join("") || `<div class="empty">Nothing fits all of those.</div>`; wireTiles(el); }, 250); });
  $("#bArtist").addEventListener("change", e => { const n = norm(e.target.value); const a = A.artistByKey.get(n) || A.cat.artists.find(x => x.key.startsWith(n)); set("artist", n && a ? a.key : ""); });
  $("#bPoke").addEventListener("change", e => { const n = norm(e.target.value); const p = A.pokemonByName.get(n) || A.cat.pokemon.find(x => norm(x.name).startsWith(n)); set("dex", n && p ? p.dex : ""); });
  $("#bType").addEventListener("change", e => set("type", e.target.value));
  $("#bEra").addEventListener("change", e => set("series", e.target.value));
  $("#bMax").addEventListener("change", e => set("max", Number(e.target.value)));
  $("#bSort").addEventListener("change", e => set("sort", e.target.value));
  app.querySelectorAll("select[data-g]").forEach(s => s.addEventListener("change", e => {
    const g = e.target.dataset.g; f.themes = (f.themes || []).filter(id => (A.themeById.get(id) || {}).g !== g);
    if (e.target.value) { f.themes.push(e.target.value); f.sort = "match"; }
    set("themes", f.themes.length ? f.themes : "");
  }));
  $("#clear").addEventListener("click", () => { ST.f = { kind: f.kind || "ir", sort: "new" }; saveST(); renderBrowse(app); });
  const st = $("#start"); if (st) st.addEventListener("click", () => {
    if (list.length > 300) { toast("That's a lot of cards. Narrow it to 300 or fewer first."); return; }
    const bits = [artist && artist.name, poke && poke.name, f.type && A_.TYPE_NAMES[f.type] + " types", ...(f.themes || []).map(id => (A.themeById.get(id) || {}).name), f.series].filter(Boolean);
    startCollection(bits.join(" · ") || "Picked from the gallery", f.max ? `$${f.max} or less each` : "From the Art Gallery", list, "");
  });
  const m = $("#bmore"); if (m) m.addEventListener("click", () => { bShown += 90; const y = scrollY; renderBrowse(app); scrollTo(0, y); });
}

/* ----- Collection Lab (was the Idea maker, then the Collection Lab) ----- */
let VOCAB = null, EMB = null, MODEL = null, lastIdeas = null, photo = null;
async function loadVectors() {
  if (EMB && VOCAB) return true;
  try {
    const [v, b] = await Promise.all([getJSON("../art-vocab.json"), fetch("../art-emb.bin").then(r => { if (!r.ok) throw new Error("emb " + r.status); return r.arrayBuffer(); })]);
    VOCAB = A_.vocabFrom(v); EMB = A_.embFrom(b);
    return EMB.n === A.cat.list.length;
  } catch (e) { VOCAB = null; EMB = null; return false; }
}
const EXAMPLES = ["Cozy rainy day cards under $60", "Sleepy Pokémon, watercolor style", "Night sky illustration rares", "Eeveelutions in flowers", "Spooky ghost types", "Masa cards", "Pastel cards, one binder page"];
function renderIdeas(app) {
  app.innerHTML = `${tabs()}
  <div class="panel">
    <h2>Collection Lab</h2>
    <p style="margin:0 0 10px">Describe what you'd like to collect, or start from a photo. You get ideas at a few price levels with their cost, ready to start as a checklist and shopping list.</p>
    <label class="field" for="iq"><span>Describe it</span></label>
    <textarea id="iq" placeholder="Like: cozy autumn cards with Pokémon eating, under $80" enterkeyhint="go">${esc(ST.idea || "")}</textarea>
    <div class="chips" style="margin-top:8px">${EXAMPLES.map(x => `<button type="button" data-ex="${esc(x)}">${esc(x)}</button>`).join("")}</div>
    <div class="row" style="margin-top:12px">
      <button class="btn primary" type="button" id="go">Make ideas</button>
      <label class="btn" for="photo" style="cursor:pointer">From a photo</label><input type="file" id="photo" accept="image/*" hidden>
      <button class="btn" type="button" id="surprise">Surprise me</button>
    </div>
    ${photo ? `<div class="row" style="margin-top:10px"><img src="${photo.url}" alt="Your photo" style="width:72px;height:72px;object-fit:cover;border-radius:8px"><span class="small muted" style="flex:1">Matching ${photo.clip ? "what's in the photo and its colours" : "the photo's colours"}${ST.idea ? " and your words" : ""}.<span class="pal" style="margin-top:4px">${photo.pal.map(c => `<i style="background:${A_.hex(c)};width:${Math.round(c.w * 90)}px"></i>`).join("")}</span></span><button class="btn small ghost" type="button" id="nophoto">Remove</button></div>
      ${photo.clip ? "" : `<p class="note">The photo is matched by colour. To match what's in it too (like a beach or a cat), the page can download a picture-reading model to this phone, about 90 MB, once. <button class="btn small" type="button" id="clip">Download and match</button></p>`}` : ""}
    ${A.ok ? "" : `<p class="warn" style="margin-top:10px">Colour, place, mood and style matching isn't ready yet, so ideas use illustrators, Pokémon, types and sets for now.</p>`}
  </div>
  <div id="out" class="list" style="gap:12px"></div>`;
  const iq = $("#iq");
  iq.addEventListener("input", () => { ST.idea = iq.value; saveST(); });
  iq.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); make(); } });
  app.querySelectorAll("[data-ex]").forEach(b => b.addEventListener("click", () => { iq.value = b.dataset.ex; ST.idea = iq.value; saveST(); make(); }));
  $("#go").addEventListener("click", () => make());
  $("#surprise").addEventListener("click", () => make(A_.surprise(A)));
  $("#photo").addEventListener("change", e => { const f = e.target.files && e.target.files[0]; if (f) readPhoto(f).then(() => { renderIdeas(app); make(); }); });
  const np = $("#nophoto"); if (np) np.addEventListener("click", () => { photo = null; renderIdeas(app); });
  const cl = $("#clip"); if (cl) cl.addEventListener("click", () => clipPhoto(cl).then(ok => { if (ok) { renderIdeas(app); make(); } }));
  if (lastIdeas) drawIdeas(lastIdeas);
}
async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const s = 96 / Math.max(im.width, im.height), w = Math.max(1, Math.round(im.width * s)), h = Math.max(1, Math.round(im.height * s));
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const cx = cv.getContext("2d"); cx.drawImage(im, 0, 0, w, h);
  const px = cx.getImageData(0, 0, w, h).data;
  photo = { url, file, pal: A_.palette(px), fam: A_.families(px), clip: null };
}
/* optional: read the photo with the same picture model the cards were read with, on this phone */
async function clipPhoto(btn) {
  if (!photo) return false;
  btn.disabled = true; btn.textContent = "Downloading… this can take a minute";
  try {
    if (!(await loadVectors())) throw new Error("vectors");
    if (!MODEL) {
      const T = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.1.2");
      const meta = await getJSON("../art-model.json");
      const W = A_.f16(Uint8Array.from(atob(meta.w), ch => ch.charCodeAt(0)).buffer);
      MODEL = { T, W, d: meta.d, proc: await T.AutoProcessor.from_pretrained(meta.model), vis: await T.CLIPVisionModelWithProjection.from_pretrained(meta.model, { dtype: "q8" }) };
    }
    const image = await MODEL.T.RawImage.fromBlob(photo.file);
    const out = await MODEL.vis(await MODEL.proc(image));
    const v = Float32Array.from(out.image_embeds.data); const n = Math.hypot(...v) || 1; for (let k = 0; k < v.length; k++) v[k] /= n;
    photo.clip = A_.sims(EMB, A_.project(MODEL.W, MODEL.d, v));
    return true;
  } catch (e) { btn.disabled = false; btn.textContent = "Download and match"; toast("Couldn't load the picture model on this phone. Colour matching still works."); return false; }
}
/* Find more like this, from a collection on the Collections page: ideas from the themes it shares, leaving out its own cards */
function likeIdeas(collId) {
  const S = readColls(), c = S && S.colls.find(x => x.id === collId);
  const out = $("#out"); if (!out) return;
  if (!c) { out.innerHTML = `<div class="empty">That collection isn't on this browser any more.</div>`; return; }
  const own = K.scoped(A.cat, c).map(x => x.i).filter(i => i != null);
  const q = A_.likeQuery(A, own, { skipArtist: c.kind === "artist" ? c.key : "" });
  if (!q.themes.length && !q.artists.length) { lastIdeas = null; out.innerHTML = `<div class="empty">${esc(c.name)} is too mixed to find a pattern in. Try describing what you like about it above.</div>`; return; }
  make(q, { exclude: new Set(own), title: "More like " + c.name, about: "More like your collection “" + c.name + "”" });
}
async function make(q, opt = {}) {
  const out = $("#out"); if (!out) return;
  out.innerHTML = `<div class="panel muted">Thinking up ideas…</div>`;
  const text = q ? "" : ($("#iq").value || "").trim();
  if (!q && !text && !photo) { out.innerHTML = `<div class="empty">Type an idea, pick an example, or add a photo.</div>`; return; }
  const haveVec = await loadVectors();
  q = q || A_.parseIdea(A, text, haveVec ? VOCAB : null);
  const asked = q.artists.length || q.dex.length || q.types.length || q.sets.length || q.series || q.themes.length || q.words.length || q.myList || q.kind || q.budget;
  if (!asked && !photo) { lastIdeas = null; out.innerHTML = `<div class="empty">I couldn't match ${q.unknown.length ? "“" + esc(q.unknown.join(" ")) + "”" : "that"} to anything yet. Try an illustrator, a Pokémon, a colour, a place or a mood, like the examples above.</div>`; return; }
  let sims = null;
  if (haveVec && q.words.length) { let v = null; for (const w of q.words) v = A_.addVec(v, VOCAB.vec(w)); sims = A_.sims(EMB, v); }
  if (photo && photo.clip) { if (!sims) sims = photo.clip; else { const m = new Map(); for (const [i, z] of sims) m.set(i, (z + (photo.clip.get(i) || 0)) / 1.4); sims = m; } }
  const ranked = A_.rankIdea(A, q, { sims, photoPal: photo ? photo.pal : null });
  if (opt.exclude) ranked.pool = ranked.pool.filter(c => !opt.exclude.has(c.i));
  const list = A_.ideas(A, q, ranked, live);
  lastIdeas = { q, list, about: opt.about || "", title: opt.title || (A_.titleFor(A, q) + (photo ? (q.text || q.themes.length ? " · from your photo" : "From your photo") : "")) };
  drawIdeas(lastIdeas);
}
function understood(q) {
  const bits = [];
  for (const k of q.artists) { const a = A.artistByKey.get(k); if (a) bits.push(`<a href="#a=${encodeURIComponent(k)}">${esc(a.name)}</a>`); }
  if (q.myList) bits.push(`<span class="c">Your TikTok list</span>`);
  for (const d of q.dex.slice(0, 6)) { const p = A.cat.pokemon.find(x => x.dex === d); if (p) bits.push(`<span class="c">${esc(p.name)}</span>`); }
  if (q.dex.length > 6) bits.push(`<span class="c">+${q.dex.length - 6} Pokémon</span>`);
  for (const L of q.types) bits.push(`<span class="c">${A_.TYPE_NAMES[L]} types</span>`);
  for (const s of q.sets) { const x = A.cat.sets.find(y => y.id === s); if (x) bits.push(`<span class="c">${esc(x.name)}</span>`); }
  if (q.series) bits.push(`<span class="c">${esc(q.series)}</span>`);
  for (const id of q.themes) { const t = A.themeById.get(id); if (t) bits.push(`<a href="#t=${encodeURIComponent(id)}">${esc(t.name)}</a>`); }
  for (const w of q.words) if (!q.themes.some(id => (A_.THEME_WORDS[id] || []).map(norm).includes(w))) bits.push(`<span class="c">“${esc(w)}”</span>`);
  if (q.kind) bits.push(`<span class="c">${A_.KINDS[q.kind]}</span>`);
  if (q.budget) bits.push(`<span class="c">$${q.budget} budget</span>`);
  if (q.size) bits.push(`<span class="c">${q.size} cards</span>`);
  return bits;
}
function drawIdeas(I) {
  const out = $("#out"); if (!out) return;
  const bits = understood(I.q);
  out.innerHTML = `${I.about ? `<h2 style="margin:4px 0 8px">${esc(I.title)}</h2><p class="small muted" style="margin:-4px 0 10px">Cards that share its look, leaving out the ones already in it.</p>` : ""}${bits.length || I.q.unknown.length ? `<div class="panel" style="padding:10px 12px"><div class="small muted" style="margin-bottom:6px">What I matched</div><div class="chips">${bits.join("")}${I.q.unknown.map(w => `<span class="c off" title="Not something the gallery can match yet">${esc(w)}?</span>`).join("")}</div>
    ${I.q.unknown.length ? `<p class="note">Words with a question mark aren't ones the gallery can match yet${MODEL ? "" : ", so they were left out"}.</p>` : ""}</div>` : ""}
  ${I.list.length ? I.list.map((x, n) => {
    const cards = x.ids.map(i => A.cat.list[i]);
    return `<div class="idea"><div><h3>${esc(x.title)}</h3><div class="small muted">${esc(x.why)}</div></div>
      <a class="mosaic" href="#i=${n}" aria-label="See all ${x.n} cards">${cards.slice(0, 10).map(c => `<img src="${esc(img(c))}" alt="" loading="lazy">`).join("")}</a>
      <div class="cost row" style="gap:16px"><span><b style="font:800 22px var(--f-d)">${cost(x)}</b> <span class="small muted">for ${plural(x.n, "card")}${x.unpriced ? `, ${x.unpriced} unpriced` : ""}</span></span></div>
      <div class="row"><button class="btn primary" type="button" data-start="${n}">Start collection</button><button class="btn" type="button" data-shop="${n}">Shopping list</button><a class="btn ghost" href="#i=${n}">See all</a></div></div>`;
  }).join("") : `<div class="empty">Nothing matched all of that. Try fewer words, or drop the budget.</div>`}
  ${I.list.length && (I.q.themes.length || I.q.words.length || photo) ? approxNote : ""}`;
  const go = (n, then) => { const x = I.list[n]; startCollection(I.title + (I.list.length > 1 ? " · " + x.title.toLowerCase() : ""), I.q.text ? `Idea: “${I.q.text}”` : I.about || "From the Collection Lab", x.ids.map(i => A.cat.list[i]), then); };
  out.querySelectorAll("[data-start]").forEach(b => b.addEventListener("click", () => go(Number(b.dataset.start), "")));
  out.querySelectorAll("[data-shop]").forEach(b => b.addEventListener("click", () => go(Number(b.dataset.shop), "shop")));
}
function renderIdea(app) {
  const I = lastIdeas, x = I && I.list[view.n]; if (!x) { location.hash = "ideas"; return; }
  const cards = x.ids.map(i => A.cat.list[i]).filter(c => !(x.drop || {})[c.id]);
  const t = A_.costOf(cards, live);
  app.innerHTML = `${tabs()}
  <div class="panel sum">
    <div class="kind">Collection Lab · ${esc(x.title)}</div>
    <h2>${esc(I.title)}</h2>
    <div class="nums"><div class="big"><span>Cost to collect</span><b>${cost(t)}</b></div><div><span>Cards</span><b>${t.n}</b></div><div><span>Unpriced</span><b>${t.unpriced}</b></div></div>
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="start">Start this collection</button><button class="btn" type="button" id="shop">Shopping list</button><a class="btn ghost" href="#ideas">Back to ideas</a></div>
    <p class="note">Tap a card to look closer or leave it out.</p>
  </div>
  <div class="grid">${cards.map(tileHTML).join("")}</div>`;
  wireTiles(app);
  const go = then => startCollection(I.title + " · " + x.title.toLowerCase(), I.q.text ? `Idea: “${I.q.text}”` : I.about || "From the Collection Lab", cards, then);
  $("#start").addEventListener("click", () => go("")); $("#shop").addEventListener("click", () => go("shop"));
}

/* ----- picks ----- */
function renderPicks(app) {
  const cards = ST.picks.map(id => A.cat.byId.get(id)).filter(Boolean);
  const t = A_.costOf(cards, live);
  app.innerHTML = `${tabs()}
  <div class="panel sum">
    <div class="kind">Cards you picked</div>
    <h2>My picks</h2>
    <div class="nums"><div class="big"><span>Cost</span><b>${cost(t)}</b></div><div><span>Cards</span><b>${t.n}</b></div><div><span>Unpriced</span><b>${t.unpriced}</b></div></div>
    ${cards.length ? `<div class="field" style="margin-top:10px"><label for="pName">Collection name</label><input type="text" id="pName" value="My picks"></div>
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="start">Start this collection</button><button class="btn" type="button" id="shop">Shopping list</button><button class="btn" type="button" id="pAdd">Add to a collection</button><button class="btn ghost" type="button" id="clear">Clear picks</button></div>` : ""}
    <p class="note">Add any card from its details with Add to my picks.</p>
  </div>
  <div class="grid">${cards.map(tileHTML).join("") || `<div class="empty">No picks yet. Open any card and press Add to my picks.</div>`}</div>`;
  wireTiles(app);
  if (!cards.length) return;
  const go = then => { const n = ($("#pName").value || "").trim() || "My picks"; const ids = ST.picks.slice(); ST.picks = []; saveST(); startCollection(n, "Picked by hand in the Art Gallery", ids.map(id => A.cat.byId.get(id)).filter(Boolean), then); };
  $("#start").addEventListener("click", () => go("")); $("#shop").addEventListener("click", () => go("shop"));
  $("#pAdd").addEventListener("click", () => collSheet(ST.picks.slice(), () => { ST.picks = []; saveST(); renderPicks(app); }));
  $("#clear").addEventListener("click", () => { const before = ST.picks.slice(); ST.picks = []; saveST(); renderPicks(app); undoToast("Cleared your picks", () => { ST.picks = before; saveST(); renderPicks(app); }); });
}
function undoToast(msg, undo) {
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status");
  t.innerHTML = `${esc(msg)} <button type="button" style="margin-left:10px;background:none;border:0;color:inherit;text-decoration:underline;font-weight:700;cursor:pointer;min-height:32px">Undo</button>`;
  t.querySelector("button").addEventListener("click", () => { t.remove(); undo(); });
  document.body.appendChild(t); setTimeout(() => t.remove(), 7000);
}

/* ----- one card ----- */
function cardSheet(id) {
  const c = A.cat.byId.get(id); if (!c) return;
  const v = price(c), isLive = live(c) != null;
  const ths = c.th.map(x => A.themeById.get(x.id)).filter(Boolean).filter(t => t.g !== "pokemon");
  const arts = K.splitCredits(c.artist).map(n => A.artistByKey.get(norm(n))).filter(Boolean);
  const inIdea = view.name === "idea" && lastIdeas && lastIdeas.list[view.n];
  const S = readColls(), own = HAVE.get(id);
  const inColls = S ? S.colls.filter(x => K.scoped(A.cat, x).some(y => y.id === id)) : [];
  sheet(`<div class="detail"><img src="${esc(img(c, true))}" alt="${esc(c.name)}">
    <div><h2>${esc(c.name)}</h2>
      <div class="small muted">${esc(c.setName)} · ${esc(num(c))}<br>${esc(c.rarity || "")}${c.series ? "<br>" + esc(c.series) + " · " + esc(String(c.released).slice(0, 4)) : ""}</div>
      ${arts.length ? `<div class="small" style="margin-top:4px">Illus. ${arts.map(a => `<a href="#a=${encodeURIComponent(a.key)}" data-close>${esc(a.name)}</a>`).join(", ")}</div>` : ""}
      ${own ? `<div class="small" style="margin-top:6px"><span class="chip">✓ You have it${own.lab ? " in Poke Lab" + (own.qty > 1 ? " ×" + own.qty : "") : " (ticked in " + esc(own.coll) + ")"}</span></div>` : ""}
      <div style="font:800 32px/1.1 var(--f-d);margin-top:8px" id="cPrice">${money(v)}</div>
      <div class="small muted" id="cPriceNote">${v == null ? "No price yet" : isLive ? "TCGplayer market, checked in the last few days" : "TCGplayer market on " + esc(dayOf(A.priceBuilt))}</div>
      ${c.pal ? `<div class="pal" style="margin-top:8px" title="Main colours">${c.pal.map(p => `<i style="background:${A_.hex(p)};width:${Math.max(10, Math.round(p.w * 120))}px"></i>`).join("")}</div>` : ""}
    </div></div>
    ${ths.length ? `<div style="margin-top:12px"><div class="small muted" style="margin-bottom:6px">Themes this card is in</div><div class="chips">${ths.map(t => `<a href="#t=${encodeURIComponent(t.id)}" data-close>${esc(t.name)}</a>`).join("")}</div></div>` : ""}
    ${inColls.length ? `<div style="margin-top:12px"><div class="small muted" style="margin-bottom:6px">In your collections</div><div class="chips">${inColls.map(x => `<a href="../collect/#${K.isBinder(x) ? "b=" : "c="}${encodeURIComponent(x.id)}">${esc(x.name)}</a>`).join("")}</div></div>` : ""}
    <div class="row" style="margin-top:12px">
      <button class="btn small" type="button" id="cColl">Add to a collection</button>
      <button class="btn small${picked(id) ? "" : " primary"}" type="button" id="cPick">${picked(id) ? "Remove from my picks" : "Add to my picks"}</button>
      ${inIdea ? `<button class="btn small" type="button" id="cDrop">Leave out of this idea</button>` : ""}
      <a class="btn small" href="${esc(tcgSearch(c))}" target="_blank" rel="noopener">TCGplayer</a>
      <a class="btn small" href="${esc(ebaySold(c))}" target="_blank" rel="noopener">eBay sold</a>
      <button class="btn small" type="button" data-close>Close</button>
    </div>`);
  $("#cPick").addEventListener("click", () => { togglePick(id); closeSheet(); toast(picked(id) ? "Added to your picks" : "Removed from your picks"); const y = scrollY; render(); scrollTo(0, y); });
  $("#cColl").addEventListener("click", () => collSheet([id]));
  const d = $("#cDrop"); if (d) d.addEventListener("click", () => { inIdea.drop = inIdea.drop || {}; inIdea.drop[id] = 1; closeSheet(); const y = scrollY; render(); scrollTo(0, y); });
  if (!isLive && c.tdx) livePrice(c);
}
/* put cards straight into one of your picked-cards collections or binders on the Collections page */
function collSheet(ids, done) {
  const S = readColls() || { v: 1, colls: [], fx: { rate: null, at: 0 } };
  const targets = S.colls.filter(x => x.kind === "list");
  const one = ids.length === 1 && A.cat.byId.get(ids[0]);
  const what = one ? one.name : plural(ids.length, "card");
  sheet(`<h2>Add ${esc(what)} to a collection</h2>
    ${targets.length ? `<div class="list" style="gap:8px">${targets.map(x => `<button type="button" class="btn" data-to="${esc(x.id)}" style="justify-content:space-between;width:100%"><span>${esc(x.name)}</span><span class="small muted">${K.isBinder(x) ? "Binder · " : ""}${plural((x.ids || []).filter(Boolean).length, "card")}</span></button>`).join("")}</div>`
      : `<p class="small muted">You have no picked-cards collections or binders yet.</p>`}
    <p class="note">Collections made from a set, a Pokémon or an illustrator fill themselves, so only picked-cards collections and binders are listed.</p>
    <div class="field" style="margin-top:10px"><label for="nName">Or start a new one</label><input type="text" id="nName" value="${esc(one ? one.name + " cards" : "My picks")}"></div>
    <div class="row" style="margin-top:10px"><button class="btn primary" type="button" id="nGo">Start it</button><button class="btn" type="button" data-close>Cancel</button></div>`);
  $("#sheet").querySelectorAll("[data-to]").forEach(b => b.addEventListener("click", () => {
    const S2 = readColls() || S, c = S2.colls.find(x => x.id === b.dataset.to); if (!c) return;
    const before = JSON.stringify(c), n = K.addToList(c, ids);
    if (!writeColls(S2)) return;
    closeSheet(); computeHave(); if (done) done(); else { const y = scrollY; render(); scrollTo(0, y); }
    if (!n) { toast(`${one ? "It's" : "They're"} already in ${c.name}`); return; }
    undoToast(`Added ${n === 1 && one ? one.name : plural(n, "card")} to ${c.name}`, () => { const S3 = readColls(); if (!S3) return; const k = S3.colls.findIndex(x => x.id === c.id); if (k >= 0) { S3.colls[k] = JSON.parse(before); writeColls(S3); } });
  }));
  $("#nGo").addEventListener("click", () => { const n = ($("#nName").value || "").trim() || "My picks"; if (done) done(); startCollection(n, "Picked in the Art Gallery", ids.map(i => A.cat.byId.get(i)).filter(Boolean), ""); });
}
/* one card's price from TCGdex when its details open, saved where the Collections page keeps prices */
async function livePrice(c) {
  try {
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 8000);
    const r = await fetch("https://api.tcgdex.net/v2/en/cards/" + encodeURIComponent(c.tdx), { signal: ctl.signal }); if (!r.ok) return;
    const d = await r.json(), pr = d && d.pricing && d.pricing.tcgplayer; if (!pr) return;
    const u = {};
    for (const [k, v] of Object.entries(pr)) if (v && typeof v === "object" && v.marketPrice > 0) { const s = k.toLowerCase(); u[s.includes("reverse") ? "reverseHolofoil" : s.includes("holo") ? "holofoil" : s === "normal" ? "normal" : k] = { m: v.marketPrice, l: v.lowPrice || null, mid: v.midPrice || null, h: v.highPrice || null }; }
    if (!Object.keys(u).length) return;
    let P = {}; try { P = JSON.parse(localStorage.getItem(PKEY) || "null") || {}; } catch (e) {}
    P[c.id] = { u, e: null, up: pr.updated || "", src: "TCGdex", at: Date.now() };
    try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) {}
    LIVE = P; artistCache = null;
    const el = $("#cPrice"); if (el) { el.textContent = money(live(c)); $("#cPriceNote").textContent = "TCGplayer market today"; }
  } catch (e) {}
}

/* ---------- start ---------- */
render();
Promise.all([ready, labReady]).then(() => { computeHave(); route(); fresher.then(changed => { if (changed && !$("#sheet").innerHTML) { const y = scrollY; render(); scrollTo(0, y); } }); });
addEventListener("pageshow", () => { try { LIVE = JSON.parse(localStorage.getItem(PKEY) || "null") || {}; } catch (e) {} if (A) { computeHave(); if (!$("#sheet").innerHTML) { const y = scrollY; render(); scrollTo(0, y); } } });
}
