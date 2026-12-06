/* Con Mode: price a card from several sources, judge offers, balance trades.
   Everything is kept in this browser (localStorage), so it keeps working on bad con wifi. */
{
"use strict";
const C = window.ConCalc;
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const num = v => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);
const usd = v => v == null || !isFinite(v) ? "—" : "$" + (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(2));
const usd0 = v => v == null || !isFinite(v) ? "—" : "$" + Math.round(v).toLocaleString("en-US");
const pctS = v => v == null || !isFinite(v) ? "—" : Math.round(v) + "%";
const norm = s => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const normNum = s => String(s || "").toUpperCase().replace(/^0+(?=\d)/, "");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayOf(at) {
  if (!at) return "";
  let d;
  if (typeof at === "number") d = new Date(at);
  else { const m = String(at).match(/^(\d{4})[-/](\d{2})[-/](\d{2})/); d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(at); }
  return isNaN(d) ? "" : MONTHS[d.getMonth()] + " " + d.getDate();
}
const ageDays = at => { if (!at) return null; const m = typeof at === "string" && at.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/); const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date(at); return isNaN(d) ? null : (Date.now() - d) / 864e5; };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/* ---------- saved state ---------- */
const KEY = "pokelab-con-v1";
const GRADES = [["raw", "Raw"], ["psa8", "PSA 8"], ["psa9", "PSA 9"], ["psa10", "PSA 10"], ["graded", "Other slab"]];
const CONDS = ["NM", "LP", "MP", "HP", "DMG"];
const MODES = [["sell", "Player buying mine"], ["buy", "I'm buying"], ["cash", "Vendor cash"], ["credit", "Vendor trade credit"]];
let S;
function fresh() { return { v: 1, settings: { ...C.DEFAULTS, cond: { ...C.COND } }, cards: {}, current: "", mode: "sell", offer: "", trade: { mine: [], theirs: [], minePct: 100, theirsPct: 100, theyAdd: "", iAdd: "" }, fx: { rate: null, at: 0 }, seeded: false }; }
try { S = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { S = null; }
if (!S || S.v !== 1) S = fresh();
S.settings = { ...C.DEFAULTS, ...S.settings, cond: { ...C.COND, ...(S.settings && S.settings.cond) } };
let saveT = 0;
function save() { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast("Couldn't save on this phone (storage full?)"); } }, 150); }

function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }

/* ---------- network ---------- */
async function getJSON(url, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status }); return await r.json(); }
  finally { clearTimeout(t); }
}
function netBadge() { const n = $("#net"); const on = navigator.onLine !== false; n.textContent = on ? "Online" : "Offline, saved prices"; n.classList.toggle("off", !on); }
addEventListener("online", netBadge); addEventListener("offline", netBadge);

async function loadFX() {
  if (S.fx.rate && Date.now() - S.fx.at < 864e5) return;
  for (const u of ["https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD", "https://api.frankfurter.app/latest?from=EUR&to=USD"]) {
    try { const j = await getJSON(u, 8000); const r = j && j.rates && j.rates.USD; if (r > 0) { S.fx = { rate: r, at: Date.now() }; save(); return; } } catch (e) {}
  }
  if (!S.fx.rate) { try { const o = JSON.parse(localStorage.getItem("pokelab-fx") || "null"); if (o && o.rate > 0) S.fx = { rate: o.rate, at: o.at || 0 }; } catch (e) {} }
}
const eurToUsd = e => num(e) && S.fx.rate ? e * S.fx.rate : null;

/* ---------- catalogue (Poke Lab's English card list) ---------- */
const Cat = { list: null, sets: null, loading: null };
function loadCat() {
  if (Cat.loading) return Cat.loading;
  Cat.loading = fetch("../cards.json").then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(d => {
    Cat.sets = d.sets; Cat.rar = d.rarities;
    Cat.list = d.cards.map(r => {
      const set = d.sets[r[0]]; const id = r[5] || `${set[0]}-${r[1]}`;
      return { id, setId: set[0], setName: set[1], printedTotal: set[3], released: set[5], number: r[1], name: r[2], rarity: d.rarities[r[3]] || "", im: r[6], n: norm(r[2]), nn: normNum(r[1]) };
    });
    return Cat.list;
  }).catch(e => { Cat.loading = null; throw e; });
  return Cat.loading;
}
function catImage(c, large) {
  if (c.im === 0) return `https://images.pokemontcg.io/${c.setId}/${c.number}${large ? "_hires" : ""}.png`;
  if (c.im === 1) return `https://images.scrydex.com/pokemon/${c.id}/${large ? "large" : "small"}`;
  return large ? String(c.im).replace(/\/small$/, "/large").replace(/\.png$/, "_hires.png") : String(c.im || "");
}
function search(q) {
  const words = [], nums = [];
  for (const t of norm(q.replace(/\//g, " / ")).split(" ")) { if (!t) continue; if (/^\d+[a-z]?$/.test(t) || /^[a-z]{1,4}\d+$/.test(t)) nums.push(normNum(t)); else words.push(t); }
  if (!words.length && !nums.length) return [];
  const out = [];
  for (const c of Cat.list) {
    if (words.length && !words.every(w => c.n.includes(w) || norm(c.setName).includes(w))) continue;
    if (nums.length && !nums.some(n => c.nn === n || String(c.printedTotal) === n.replace(/^0+/, ""))) continue;
    if (nums.length && !nums.some(n => c.nn === n)) continue;
    out.push(c); if (out.length > 200) break;
  }
  out.sort((a, b) => String(b.released).localeCompare(String(a.released)));
  return out.slice(0, 40);
}

/* ---------- live prices ---------- */
const TDX = "https://api.tcgdex.net/v2/";
async function tdxEnglish(c) {
  const sameNum = d => normNum(d && d.localId) === normNum(c.number);
  try { const d = await getJSON(TDX + "en/cards/" + encodeURIComponent(c.cardId)); if (d && norm(d.name) === norm(c.name) && sameNum(d)) return d; } catch (e) { if (!e || !e.status) throw e; }
  const list = await getJSON(TDX + "en/cards?name=" + encodeURIComponent(c.name));
  if (!Array.isArray(list)) return null;
  const hits = list.filter(b => sameNum(b) && norm(b.name) === norm(c.name) && !/^[AB]\d/.test(b.id));
  const want = norm(c.setName), total = Number(c.printedTotal) || 0;
  for (const b of hits.slice(0, 4)) {
    const d = await getJSON(TDX + "en/cards/" + encodeURIComponent(b.id));
    if (d && d.set && (norm(d.set.name) === want || (total && d.set.cardCount && d.set.cardCount.official === total))) return d;
  }
  return null;
}
async function tdxAsia(c) {
  const tid = String(c.cardId).replace(/^[a-z]{2}(-[a-z]{2})?:/, "");
  const get = async l => { try { return await getJSON(TDX + l + "/cards/" + encodeURIComponent(tid)); } catch (e) { if (!e || !e.status) throw e; return null; } };
  let d = c.lang === "ja" ? await get("ja") : await get(c.lang);
  if (!(d && d.pricing && d.pricing.cardmarket) && c.lang !== "ja") { const j = await get("ja"); if (j) { d = j; d._ref = true; } }
  return d;
}
async function fetchAuto(c) {
  const out = { at: Date.now(), tcg: null, cm: null, ptcg: null, ref: false, reached: false };
  if (c.manualCard || c.lang === "zh-cn") return out;
  try {
    const d = c.lang ? await tdxAsia(c) : await tdxEnglish(c);
    out.reached = true;
    if (d && d.pricing) { out.tcg = d.pricing.tcgplayer || null; out.cm = d.pricing.cardmarket || null; out.ref = !!d._ref; }
  } catch (e) { if (e && e.status) out.reached = true; }
  if (!c.lang) {
    try {
      const j = await getJSON(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(`id:"${c.cardId}"`)}&select=id,tcgplayer,cardmarket&pageSize=5`);
      out.reached = true;
      const d = j && j.data && j.data[0];
      if (d) out.ptcg = { tcgplayer: d.tcgplayer || null, cardmarket: d.cardmarket || null };
    } catch (e) {}
  }
  return out;
}
async function refreshCard(c, quiet) {
  if (navigator.onLine === false) { if (!quiet) toast("Offline. Using saved prices."); return false; }
  c.busy = true; if (!quiet) render();
  const a = await fetchAuto(c);
  c.busy = false;
  if (a.reached) { c.auto = a; c.autoAt = a.at; save(); }
  else if (!quiet) toast("Couldn't reach the price sites. Using saved prices.");
  if (!quiet) render();
  return a.reached;
}

/* ---------- finishes ---------- */
function canonFinish(k) {
  const s = String(k || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (s.includes("reverse")) return "reverseHolofoil";
  if (s.includes("1stedition")) return s.includes("holo") ? "1stEditionHolofoil" : "1stEditionNormal";
  if (s.includes("unlimited")) return s.includes("holo") ? "unlimitedHolofoil" : "normal";
  if (s.includes("holo")) return "holofoil";
  if (s === "normal") return "normal";
  return k;
}
const FIN_LABEL = { normal: "Normal", holofoil: "Holofoil", reverseHolofoil: "Reverse holo", "1stEditionHolofoil": "1st Ed. holo", "1stEditionNormal": "1st Edition" };
const finLabel = k => FIN_LABEL[k] || String(k || "").replace(/([A-Z])/g, " $1");
function tcgFinishes(c) {
  const m = new Map(); const a = c.auto || {};
  if (a.tcg) for (const [k, v] of Object.entries(a.tcg)) if (v && typeof v === "object") m.set(canonFinish(k), { market: v.marketPrice ?? null, mid: v.midPrice ?? null, low: v.lowPrice ?? null });
  const p = a.ptcg && a.ptcg.tcgplayer && a.ptcg.tcgplayer.prices;
  if (p) for (const [k, v] of Object.entries(p)) { const f = canonFinish(k); if (!m.has(f)) m.set(f, { market: null, mid: null, low: null }); }
  return m;
}
function pick(map, finish) {
  for (const k of [finish, "holofoil", "normal", "reverseHolofoil", ...map.keys()]) if (k && map.get(k)) return [k, map.get(k)];
  return [null, null];
}

/* ---------- sources for one card ---------- */
function manualFor(c, g) { c.manual = c.manual || {}; return (c.manual[g] = c.manual[g] || {}); }
function sourcesFor(c) {
  const g = c.grade || "raw", list = [];
  const add = (key, kind, label, value, at, note, counted = true) => { if (num(value)) list.push({ key, kind: counted ? kind : "info", label, value, at, note, on: counted && !(c.off && c.off[g + ":" + key]), counted, auto: true }); };
  const a = c.auto;
  if (g === "raw" && a) {
    const fins = tcgFinishes(c); const [fk, f] = pick(fins, c.finish);
    const tcgAt = a.tcg && a.tcg.updated;
    if (f) {
      add("tcgMarket", "tcgMarket", "TCGplayer market", f.market, tcgAt, finLabel(fk) + ", recent sales");
      add("tcgMid", "tcgMid", "TCGplayer mid", f.mid, tcgAt, "middle of current listings");
      add("tcgLow", "info", "TCGplayer lowest listing", f.low, tcgAt, "shown, not counted", false);
    }
    const cm = a.cm; const rev = (fk || c.finish) === "reverseHolofoil";
    if (cm) {
      const g2 = k => rev && num(cm[k + "-holo"]) ? cm[k + "-holo"] : cm[k];
      const who = a.ref ? "Cardmarket, Japanese printing" : "Cardmarket";
      add("cmTrend", "cmTrend", who + " trend", eurToUsd(g2("trend")), cm.updated, num(g2("trend")) ? `€${g2("trend").toFixed(2)} in dollars` : "");
      add("cmAvg7", "cmAvg7", who + " 7-day average", eurToUsd(g2("avg7")), cm.updated, num(g2("avg7")) ? `€${g2("avg7").toFixed(2)}` : "");
    }
    const pt = a.ptcg && a.ptcg.tcgplayer;
    if (pt && pt.prices) {
      const pm = new Map(Object.entries(pt.prices).map(([k, v]) => [canonFinish(k), v]));
      const [, v] = pick(pm, fk || c.finish);
      if (v && num(v.market) && !(f && f.market && Math.abs(v.market - f.market) < 0.01)) add("ptcgMarket", "ptcgMarket", "TCGplayer market (pokemontcg.io)", v.market, pt.updatedAt, "same market, read on another day");
    }
  }
  if (g === "raw" && c.lab && num(c.lab.value)) add("lab", "lab", "Poke Lab saved price", c.lab.value, c.lab.at, c.lab.note || "");
  const m = manualFor(c, g);
  const gl = (GRADES.find(x => x[0] === g) || [g, g])[1];
  for (const [key, kind, label, note] of [["pc", "pc", "PriceCharting", g === "raw" ? "ungraded" : gl], ["ebay", "ebay", "eBay sold", g === "raw" ? "average of recent raw sales" : "recent " + gl + " sales"], ["other", "other", "Other", "a vendor sticker, Collectr, a friend's app"]]) {
    const e = m[key] || {};
    list.push({ key, kind, label, value: num(e.v) ? e.v : null, at: e.at || "", note: e.note || note, on: num(e.v) ? !(c.off && c.off[g + ":" + key]) : false, counted: true, manual: true });
  }
  return list;
}
function valueOf(c) {
  const srcs = sourcesFor(c);
  const b = C.blend(srcs.filter(s => s.counted && s.on));
  if (!b) return { srcs, b: null, value: null };
  const mult = (c.grade || "raw") === "raw" ? (S.settings.cond[c.cond || "NM"] || 1) : 1;
  return { srcs, b, mult, value: b.value * mult, lo: b.lo * mult, hi: b.hi * mult };
}
function momentumOf(c) {
  const cm = c.auto && c.auto.cm; if (!cm) return null;
  const rev = c.finish === "reverseHolofoil" && num(cm["avg30-holo"]);
  const k = s => rev ? cm[s + "-holo"] : cm[s];
  const m = C.momentum(k("avg1"), k("avg7"), k("avg30"));
  return m == null ? null : { m, a7: k("avg7"), a30: k("avg30") };
}

/* ---------- cards ---------- */
function cardFromCat(x) {
  return { key: "en:" + x.id, cardId: x.id, name: x.name, number: x.number, setName: x.setName, setId: x.setId, printedTotal: x.printedTotal, released: x.released, rarity: x.rarity, img: catImage(x, false), imgL: catImage(x, true), finish: "", cond: "NM", grade: "raw", qty: 1, hype: 0, manual: {}, off: {}, stack: false, seen: Date.now() };
}
function openCard(c, fetchNow = true) {
  if (!S.cards[c.key]) S.cards[c.key] = c; else c = S.cards[c.key];
  c.seen = Date.now(); S.current = c.key; save();
  go("price"); render();
  const stale = !c.autoAt || Date.now() - c.autoAt > 6 * 36e5;
  if (fetchNow && stale && !c.manualCard) refreshCard(c);
  requestAnimationFrame(() => { const p = $("#cardPane"); if (p && innerWidth < 900) p.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); });
}
const cur = () => S.cards[S.current] || null;
function subLine(c) { return [c.setName, c.number ? (c.printedTotal ? `${c.number}/${String(c.printedTotal).padStart(3, "0")}` : "#" + c.number) : "", c.rarity].filter(Boolean).join(" · "); }
function gradeLabel(c) { const g = (GRADES.find(x => x[0] === (c.grade || "raw")) || ["", ""])[1]; return c.grade === "raw" || !c.grade ? (c.cond || "NM") : g; }
const q1 = c => [c.name, c.number ? (c.printedTotal ? c.number + "/" + c.printedTotal : c.number) : "", c.setName].filter(Boolean).join(" ");
function links(c) {
  const g = c.grade || "raw"; const slab = g === "raw" ? "" : " " + (GRADES.find(x => x[0] === g) || ["", ""])[1].replace("Other slab", "graded");
  const q = q1(c) + slab;
  return [
    ["PriceCharting", `https://www.pricecharting.com/search-products?q=${encodeURIComponent(c.name + " " + (c.number || "") + " " + (c.setName || ""))}&type=prices`],
    ["eBay sold", `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1`],
    ["TCGplayer", `https://www.tcgplayer.com/search/pokemon/product?q=${encodeURIComponent(c.name + " " + (c.number || ""))}`],
    ["Cardmarket", `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${encodeURIComponent(c.name)}`]
  ];
}

/* ---------- views ---------- */
let view = "price";
function go(v) { if (location.hash !== "#" + v) history.replaceState(null, "", "#" + v); view = v; render(); }
addEventListener("hashchange", () => { const v = location.hash.slice(1); if (["price", "trade", "stack", "settings"].includes(v)) { view = v; render(); scrollTo(0, 0); } });

function render() {
  for (const v of ["price", "trade", "stack", "settings"]) $("#v-" + v).hidden = v !== view;
  document.querySelectorAll(".tabs a").forEach(a => a.setAttribute("aria-current", a.dataset.v === view ? "page" : "false"));
  if (view === "price") renderPrice();
  else if (view === "trade") renderTrade();
  else if (view === "stack") renderStack();
  else renderSettings();
}

function itemHTML(c, extra = "") {
  const v = valueOf(c).value;
  return `<button class="item" type="button" data-open="${esc(c.key)}">${c.img ? `<img class="thumb" loading="lazy" alt="" src="${esc(c.img)}">` : `<span class="thumb"></span>`}<span class="t"><b>${esc(c.name)}</b><span>${esc(subLine(c))}</span><span>${esc(gradeLabel(c))}${c.qty > 1 ? " · ×" + c.qty : ""}${extra}</span></span><span class="v">${usd(v)}<small>${v ? "ask " + usd0(C.roundPrice(v * S.settings.askPct / 100, "up")) : "no price yet"}</small></span></button>`;
}

function renderRecent() {
  const box = $("#recent"); if ($("#q").value.trim()) { box.innerHTML = ""; return; }
  const list = Object.values(S.cards).sort((a, b) => (b.seen || 0) - (a.seen || 0)).slice(0, 6);
  box.innerHTML = list.length ? `<h3 class="small muted" style="margin:12px 0 6px;font:600 13px var(--f-b)">Recently priced</h3><div style="display:grid;gap:6px">${list.map(c => itemHTML(c)).join("")}</div>` : "";
}

function renderPrice() {
  renderRecent();
  const c = cur(); const pane = $("#cardPane");
  $("#v-price").classList.toggle("has-card", !!c);
  if (!c) { pane.innerHTML = ""; return; }
  const V = valueOf(c); const g = c.grade || "raw";
  const fins = tcgFinishes(c);
  const mom = momentumOf(c);
  const spec = V.value ? C.speculative(V.value, mom && mom.m, c.hype || 0) : null;
  const L = V.value ? C.ladder(V.value, S.settings) : null;
  const qty = Math.max(1, c.qty || 1);
  const conf = V.b ? { high: ["Sources agree", "good"], medium: ["Sources differ a bit", "ok"], low: [V.b.count === 1 ? "Only one source" : "Sources disagree", "warn"] }[V.b.confidence] : null;
  const pend = S.target ? `<div class="banner"><span class="grow">Pricing a card for ${S.target === "theirs" ? "their" : "your"} side of the trade.</span><button class="btn small" type="button" data-addtrade="${S.target}" ${V.value ? "" : "disabled"}>Add to ${S.target === "theirs" ? "their" : "my"} side</button><button class="btn small" type="button" data-canceltarget>Cancel</button></div>` : "";
  const rows = V.srcs.map(s => {
    const id = g + ":" + s.key;
    const old = ageDays(s.at); const stale = old != null && old > 4;
    if (s.manual) {
      const e = manualFor(c, g)[s.key] || {};
      return `<tr class="${s.on || !num(e.v) ? "" : "offrow"}"><td><input class="toggle" type="checkbox" data-src="${esc(id)}" ${s.on ? "checked" : ""} ${num(e.v) ? "" : "disabled"} aria-label="Count ${esc(s.label)}"></td><td><span class="src-name">${esc(s.label)}<span>${esc(s.note)}${e.at ? " · " + esc(dayOf(e.at)) : ""}</span></span></td><td class="n"><input type="number" inputmode="decimal" step="0.01" min="0" placeholder="$" value="${num(e.v) ? e.v : ""}" data-man="${esc(s.key)}" aria-label="${esc(s.label)} price"></td></tr>`;
    }
    return `<tr class="${s.on ? "" : "offrow"}"><td>${s.counted ? `<input class="toggle" type="checkbox" data-src="${esc(id)}" ${s.on ? "checked" : ""} aria-label="Count ${esc(s.label)}">` : ""}</td><td><span class="src-name">${esc(s.label)}<span>${esc(s.note)}${s.at ? ` · <b class="${stale ? "tone-warn" : ""}" style="font-weight:500">${esc(dayOf(s.at))}</b>` : ""}</span></span></td><td class="n">${usd(s.value)}</td></tr>`;
  }).join("");
  const autoNote = c.manualCard ? "Typed-in card: enter prices yourself." : c.busy ? "Checking live prices…" : c.autoAt ? `Live prices checked ${dayOf(c.autoAt)} ${new Date(c.autoAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${c.auto && !c.auto.tcg && !c.auto.cm ? ". No live source lists this card yet; use PriceCharting or eBay below." : ""}` : "No live prices yet.";
  const momLine = mom ? `<p class="note">Cardmarket's 7-day average is <b class="${mom.m > 0.03 ? "tone-good" : mom.m < -0.03 ? "tone-bad" : ""}">${mom.m >= 0 ? "+" : ""}${Math.round(mom.m * 100)}%</b> against its 30-day average${g !== "raw" ? " (raw card trend, used for the slab too)" : ""}. ${mom.m > 0.05 ? "Rising: hold firm near the top of the range." : mom.m < -0.05 ? "Falling: selling today beats selling next month." : "Steady."}</p>` : `<p class="note">No trend data for this card. Set the hype slider from what you see at the con.</p>`;
  const ageNote = c.released && ageDays(c.released) != null && ageDays(c.released) < 200 ? `<p class="note">Released ${esc(dayOf(c.released))} ${esc(String(c.released).slice(0, 4))}: new-set prices usually slide as more boxes get opened.</p>` : "";
  const mode = S.mode || "sell";
  const offer = Number(S.offer) || 0;
  const unit = V.value ? V.value * qty : null;
  const J = unit && offer ? C.judge(mode, offer, unit, S.settings) : null;
  const laddRows = L ? [["Ask a player", L.ask * qty, S.settings.askPct], ["Walk-away", L.floor * qty, S.settings.floorPct], ["Vendor credit", L.credit[1] * qty, S.settings.creditHi, L.credit[0] * qty], ["Vendor cash", L.cash[1] * qty, S.settings.cashHi, L.cash[0] * qty], ["Max to pay", L.buyMax * qty, S.settings.buyPct]].map(([n, v, p, lo]) => `<div class="rung"><span>${n}</span><span class="bar"><i style="width:${Math.min(100, p)}%"></i></span><b>${lo ? usd0(lo) + "–" : ""}${usd0(v)}</b></div>`).join("") : "";
  pane.innerHTML = `${pend}
  <div class="panel">
    <div class="card-head">${c.imgL || c.img ? `<img alt="${esc(c.name)}" src="${esc(c.imgL || c.img)}" onerror="this.onerror=null;this.src='${esc(c.img || "")}'">` : ""}
      <div class="grow">
        <h2>${esc(c.name)}</h2>
        <div class="muted small">${esc(subLine(c))}</div>
        <div class="big" aria-live="polite">${V.value ? usd(unit) : "No price"}</div>
        <div class="small muted">${V.value ? `${qty > 1 ? usd(V.value) + " each · " : ""}range ${usd0(V.lo * qty)}–${usd0(V.hi * qty)}` : "Enter a price below"}</div>
        ${conf ? `<div style="margin-top:6px"><span class="chip tone-${conf[1]}">${conf[0]}</span> <span class="small muted">${V.b.count} source${V.b.count > 1 ? "s" : ""}${V.b.count > 1 ? ", " + Math.round(V.b.spread * 100) + "% apart" : ""}</span></div>` : ""}
      </div>
    </div>
    <h3>Version</h3>
    <div class="seg" role="group" aria-label="Graded or raw">${GRADES.map(([k, l]) => `<button type="button" data-grade="${k}" aria-pressed="${g === k}">${l}</button>`).join("")}</div>
    ${g === "raw" ? `<div class="seg" role="group" aria-label="Condition" style="margin-top:6px">${CONDS.map(k => `<button type="button" data-cond="${k}" aria-pressed="${(c.cond || "NM") === k}">${k}${k !== "NM" ? " " + Math.round((S.settings.cond[k] || 1) * 100) + "%" : ""}</button>`).join("")}</div>` : ""}
    <div class="grid2" style="margin-top:8px">
      ${g === "raw" && fins.size > 1 ? `<div class="field"><label for="fin">Finish</label><select id="fin">${[...fins.keys()].map(k => `<option value="${esc(k)}" ${pick(fins, c.finish)[0] === k ? "selected" : ""}>${esc(finLabel(k))}</option>`).join("")}</select></div>` : ""}
      <div class="field"><label for="qty">Copies</label><input type="number" id="qty" min="1" step="1" inputmode="numeric" value="${qty}"></div>
    </div>
  </div>

  <div class="panel">
    <h2>Offer and counter</h2>
    <div class="seg" role="group" aria-label="Who's offering">${MODES.map(([k, l]) => `<button type="button" data-mode="${k}" aria-pressed="${mode === k}">${l}</button>`).join("")}</div>
    <div class="field" style="margin-top:10px"><label for="offer">${mode === "buy" ? "Their asking price" : "Their offer"}${qty > 1 ? " for all " + qty : ""}</label><input type="number" id="offer" inputmode="decimal" step="1" min="0" placeholder="$" value="${S.offer || ""}"></div>
    ${J ? `<div class="verdict"><span class="pct tone-${J.tone}">${pctS(J.pct)}</span><span>of value</span><span class="chip tone-${J.tone}">${esc(J.verdict)}</span></div><p class="note" style="margin-top:0">${esc(J.note)}</p>
      <div class="counters"><div><span>${J.take ? "Take" : "Counter"}</span><b>${usd0(J.counter)}</b></div><div><span>Meet halfway</span><b>${usd0(J.middle)}</b></div><div><span>${mode === "buy" ? "Your max" : "Walk away under"}</span><b>${usd0(J.walk)}</b></div></div>` : `<p class="note">${V.value ? "Type their number to see it as a % of value and what to counter with." : "Needs a price first."}</p>`}
    ${L ? `<h3>Con prices${qty > 1 ? " for " + qty : ""}</h3><div class="ladder">${laddRows}</div>` : ""}
  </div>

  <div class="panel">
    <h2>Hype check</h2>
    ${spec ? `<div class="row" style="align-items:baseline"><span class="big" style="font-size:36px">${usd0(spec.value * qty)}</span><span class="muted small">likely ${usd0(spec.lo * qty)}–${usd0(spec.hi * qty)} over the next few weeks</span></div>` : ""}
    ${momLine}${ageNote}
    <div class="field" style="margin-top:8px"><label for="hype">Your read on the hype: <b id="hypeV">${(c.hype || 0) > 0 ? "+" : ""}${c.hype || 0}%</b></label><input type="range" id="hype" min="-30" max="30" step="5" value="${c.hype || 0}" style="width:100%;min-height:36px;accent-color:var(--accent)"></div>
    <p class="note">An estimate from the trend and your slider, not a forecast. Use it to decide whether to hold firm or take the money now.</p>
  </div>

  <div class="panel">
    <h2>Price sources</h2>
    <p class="note" style="margin:-4px 0 8px">${esc(autoNote)}</p>
    <div style="overflow-x:auto"><table><thead><tr><th style="width:30px"><span class="hide-sm">Use</span></th><th>Source</th><th class="n">${g === "raw" ? "Price (NM)" : "Price"}</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${g === "raw" && (c.cond || "NM") !== "NM" ? `<p class="note">Sources are near-mint prices; ${esc(c.cond)} counts at ${Math.round((S.settings.cond[c.cond] || 1) * 100)}%.</p>` : ""}
    <p class="note">Sold prices and TCGplayer market count most, listings and Cardmarket less. Untick a source that looks wrong.</p>
    <div class="links" style="margin-top:8px">${links(c).map(([n, u]) => `<a class="btn small" href="${esc(u)}" target="_blank" rel="noopener">${n}</a>`).join("")}</div>
    <div class="row" style="margin-top:10px">
      ${c.manualCard ? "" : `<button class="btn small" type="button" data-refresh ${c.busy ? "disabled" : ""}>${c.busy ? "Checking…" : "Check live prices again"}</button>`}
    </div>
  </div>

  <div class="panel row">
    <button class="btn ${c.stack ? "" : "primary"} grow" type="button" data-stack>${c.stack ? "In my stack ✓" : "Add to my stack"}</button>
    <button class="btn grow" type="button" data-addtrade="mine" ${V.value ? "" : "disabled"}>Trade: my side</button>
    <button class="btn grow" type="button" data-addtrade="theirs" ${V.value ? "" : "disabled"}>Trade: their side</button>
  </div>`;
}

/* ---------- trade ---------- */
function tradeItem(c) { const V = valueOf(c); return { id: uid(), key: c.key, name: c.name, sub: [subLine(c), gradeLabel(c)].filter(Boolean).join(" · "), img: c.img || "", value: V.value ? Math.round(V.value * 100) / 100 : 0, qty: Math.max(1, c.qty || 1) }; }
function addToTrade(side, c) {
  const it = tradeItem(c); if (!it.value) { toast("Needs a price first"); return; }
  S.trade[side].push(it); S.target = ""; save(); toast(`Added to ${side === "mine" ? "your" : "their"} side`); go("trade");
}
function renderTrade() {
  const T = S.trade;
  const R = C.trade(T.mine, T.theirs, { minePct: Number(T.minePct) || 100, theirsPct: Number(T.theirsPct) || 100, theyAdd: Number(T.theyAdd) || 0, iAdd: Number(T.iAdd) || 0 });
  const side = (k, title) => `<div class="panel"><div class="row" style="justify-content:space-between"><h2 style="margin:0">${title}</h2><b style="font:800 20px var(--f-d)">${usd(T[k].reduce((t, i) => t + (i.value || 0) * (i.qty || 1), 0))}</b></div>
    <div style="display:grid;gap:6px;margin-top:10px">${T[k].length ? T[k].map(i => `<div class="item" style="cursor:default">${i.img ? `<img class="thumb" alt="" loading="lazy" src="${esc(i.img)}">` : `<span class="thumb"></span>`}<span class="t"><b>${esc(i.name)}</b><span>${esc(i.sub)}${i.qty > 1 ? " · ×" + i.qty : ""}</span></span><span class="v"><input type="number" inputmode="decimal" step="0.01" min="0" value="${i.value || ""}" data-tval="${esc(k)}:${esc(i.id)}" aria-label="Value of ${esc(i.name)}" style="width:90px;min-height:38px;padding:6px 8px;text-align:right"><button class="btn small" type="button" data-tdel="${esc(k)}:${esc(i.id)}" aria-label="Remove ${esc(i.name)}" style="margin-top:4px;min-height:32px">Remove</button></span></div>`).join("") : `<div class="empty">No cards yet</div>`}</div>
    <div class="row" style="margin-top:10px"><button class="btn small" type="button" data-tadd="${k}">Find a card</button>${k === "mine" ? `<button class="btn small" type="button" data-fromstack>From my stack</button>` : ""}<button class="btn small" type="button" data-tquick="${k}">Quick add</button></div>
    <div class="field" style="margin-top:10px"><label for="pct-${k}">Count ${k === "mine" ? "my" : "their"} cards at % of value</label><input type="number" id="pct-${k}" inputmode="numeric" min="1" max="200" value="${esc(k === "mine" ? T.minePct : T.theirsPct)}"></div>
    <div class="field" style="margin-top:8px"><label for="cash-${k}">${k === "mine" ? "Cash I add" : "Cash they add"}</label><input type="number" id="cash-${k}" inputmode="decimal" min="0" placeholder="$0" value="${esc(k === "mine" ? T.iAdd : T.theyAdd)}"></div>
  </div>`;
  $("#v-trade").innerHTML = `
  <div class="panel">
    <h2>Trade check</h2>
    <div class="tsum"><div><b>${usd0(R.give)}</b><span>I give</span></div><div><b>${usd0(R.get)}</b><span>I get</span></div><div><b class="tone-${R.tone}">${R.ratio ? pctS(R.ratio) : "—"}</b><span>back on my side</span></div></div>
    <p style="margin:10px 0 0;text-align:center"><span class="chip tone-${R.tone}">${esc(R.verdict)}</span> ${R.give && R.get && R.balance ? `<span class="small">To even it up, <b>${R.whoAdds === "they" ? "they add" : "you could add"} ${usd0(R.balance)}</b></span>` : ""}</p>
    <div class="seg" style="margin-top:12px;justify-content:center" role="group" aria-label="Trade presets"><button type="button" data-tpreset="player">Player trade 100/100</button><button type="button" data-tpreset="vendor">Vendor trade-in ${S.settings.creditHi}% / 100</button></div>
    <p class="note" style="text-align:center">Vendors count your cards at their trade-credit rate and theirs at full price.</p>
  </div>
  <div class="sides">${side("mine", "My side")}${side("theirs", "Their side")}</div>
  <div class="row"><button class="btn" type="button" data-tclear>Clear trade</button></div>`;
}
function quickAdd(side) {
  sheet(`<h2 style="margin:0 0 10px;font:800 20px var(--f-d)">Quick add to ${side === "mine" ? "my" : "their"} side</h2>
  <form id="qaForm" class="grid2"><div class="field" style="grid-column:1/-1"><label for="qaName">Card</label><input type="text" id="qaName" required placeholder="Name"></div>
  <div class="field"><label for="qaVal">Value each</label><input type="number" id="qaVal" required inputmode="decimal" step="0.01" min="0.01" placeholder="$"></div>
  <div class="field"><label for="qaQty">Copies</label><input type="number" id="qaQty" value="1" min="1" inputmode="numeric"></div>
  <button class="btn primary" type="submit" style="grid-column:1/-1">Add</button></form>`);
  $("#qaName").focus();
  $("#qaForm").addEventListener("submit", e => {
    e.preventDefault();
    S.trade[side].push({ id: uid(), name: $("#qaName").value.trim(), sub: "typed in", img: "", value: Number($("#qaVal").value) || 0, qty: Math.max(1, Number($("#qaQty").value) || 1) });
    save(); closeSheet(); renderTrade();
  });
}
function fromStack() {
  const list = Object.values(S.cards).filter(c => c.stack).sort((a, b) => (valueOf(b).value || 0) - (valueOf(a).value || 0));
  sheet(`<h2 style="margin:0 0 10px;font:800 20px var(--f-d)">Add from my stack</h2>${list.length ? `<div style="display:grid;gap:6px">${list.map(c => itemHTML(c).replace("data-open=", "data-pickstack=")).join("")}</div>` : `<div class="empty">Your stack is empty. Add cards from Price or import from Poke Lab.</div>`}`);
}

/* ---------- my stack ---------- */
function renderStack() {
  const list = Object.values(S.cards).filter(c => c.stack).map(c => ({ c, v: valueOf(c).value })).sort((a, b) => (b.v || 0) - (a.v || 0));
  const tot = list.reduce((t, x) => t + (x.v || 0) * Math.max(1, x.c.qty || 1), 0);
  const L = C.ladder(tot || 0, S.settings);
  $("#v-stack").innerHTML = `
  <div class="panel">
    <h2>My stack</h2>
    <p class="muted small" style="margin:-4px 0 8px">The cards you're bringing. Prices are saved on this phone, so they still show with no signal.</p>
    <div class="tsum"><div><b>${list.length}</b><span>cards</span></div><div><b>${usd0(tot)}</b><span>value</span></div><div><b>${L ? usd0(L.cash[0]) + "–" + usd0(L.cash[1]) : "—"}</b><span>vendor cash, all</span></div></div>
    <div class="row" style="margin-top:12px"><button class="btn primary" type="button" data-refreshall ${list.length ? "" : "disabled"}>Refresh all prices</button><button class="btn" type="button" data-import>Import from Poke Lab</button></div>
    <p class="note" id="refNote"></p>
  </div>
  <div style="display:grid;gap:6px">${list.length ? list.map(x => itemHTML(x.c, x.c.autoAt ? " · " + dayOf(x.c.autoAt) : "")).join("") : `<div class="empty">Nothing here yet. Price a card and tap Add to my stack, or import your Poke Lab collection.</div>`}</div>`;
}
async function refreshAll() {
  const list = Object.values(S.cards).filter(c => c.stack && !c.manualCard);
  const note = $("#refNote"); let i = 0, ok = 0;
  const btn = document.querySelector("[data-refreshall]"); if (btn) btn.disabled = true;
  const worker = async () => { while (i < list.length) { const c = list[i++]; if (await refreshCard(c, true)) ok++; if (note) note.textContent = `Checked ${Math.min(i, list.length)} of ${list.length}…`; } };
  await Promise.all([worker(), worker(), worker()]);
  renderStack(); const n2 = $("#refNote"); if (n2) n2.textContent = ok ? `Updated ${ok} of ${list.length} cards.` : "Couldn't reach the price sites. Saved prices are still here.";
}

/* Poke Lab keeps its collection in this browser's IndexedDB ("poke-lab"); read it, never write */
async function readPokeLab() {
  if (indexedDB.databases) { try { const dbs = await indexedDB.databases(); if (!dbs.some(d => d.name === "poke-lab")) return null; } catch (e) {} }
  const db = await new Promise((res, rej) => { const r = indexedDB.open("poke-lab"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onupgradeneeded = () => { r.transaction.abort(); }; });
  try {
    if (!db.objectStoreNames.contains("cards")) return null;
    const all = st => new Promise((res, rej) => { if (!db.objectStoreNames.contains(st)) return res([]); const q = db.transaction(st).objectStore(st).getAll(); q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error); });
    return { cards: await all("cards"), colls: await all("colls") };
  } finally { db.close(); }
}
function labPrice(r) {
  const p = r.price; if (!p || p.ref) return null;
  if (p.own) { const v = p.usd && Object.values(p.usd)[0]; return v && num(v.market) ? v.market : null; }
  if (p.usd) { for (const k of [r.finish, "holofoil", "normal", "reverseHolofoil", ...Object.keys(p.usd)]) { const v = k && p.usd[k]; if (v && num(v.market)) return v.market; } }
  if (r.lang && p.eur) { const e = [p.eur.trend, p.eur.avg30, p.eur.avg].find(num); if (e) return eurToUsd(e); }
  return null;
}
const condFromGrade = g => { g = Number(g); return !g ? "NM" : g >= 8 ? "NM" : g >= 6 ? "LP" : g >= 4 ? "MP" : "HP"; };
async function importLab() {
  let data = null;
  try { data = await readPokeLab(); } catch (e) {}
  if (!data || !data.cards.length) { sheet(`<h2 style="margin:0 0 8px;font:800 20px var(--f-d)">No Poke Lab cards on this browser</h2><p>Con Mode reads the collection Poke Lab saved in this same browser. Open <a href="../">Poke Lab</a> here once (or restore your backup file there), then come back. On iPhone, the home-screen app and Safari keep separate collections.</p><button class="btn" type="button" data-close>Close</button>`); return; }
  const colls = new Map(data.colls.map(b => [b.id, b.name]));
  const rows = data.cards.map(r => ({ r, v: labPrice(r) })).sort((a, b) => (b.v || 0) - (a.v || 0));
  sheet(`<h2 style="margin:0 0 6px;font:800 20px var(--f-d)">Import from Poke Lab</h2><p class="small muted" style="margin:0 0 10px">${rows.length} cards. Cards worth $5 or more are ticked.</p>
  <div class="row" style="margin-bottom:8px"><button class="btn small" type="button" data-imall>Tick all</button><button class="btn small" type="button" data-imnone>Untick all</button></div>
  <div style="display:grid;gap:4px;max-height:52vh;overflow:auto">${rows.map((x, i) => `<label class="item" style="cursor:pointer"><input type="checkbox" class="toggle" data-im="${i}" ${x.v >= 5 ? "checked" : ""}><span class="t"><b>${esc(x.r.name)}</b><span>${esc([x.r.setName, x.r.number, colls.get(x.r.coll)].filter(Boolean).join(" · "))}${(x.r.qty || 1) > 1 ? " · ×" + x.r.qty : ""}</span></span><span class="v">${usd(x.v)}</span></label>`).join("")}</div>
  <button class="btn primary" type="button" id="imGo" style="width:100%;margin-top:10px">Add ticked cards to my stack</button>`);
  $("#imGo").addEventListener("click", () => {
    let n = 0;
    document.querySelectorAll("[data-im]").forEach(b => {
      if (!b.checked) return; const { r, v } = rows[Number(b.dataset.im)];
      const key = (r.lang || "en") + ":" + (r.cardId || r.id) + (r.finish && r.finish !== "normal" ? ":" + r.finish : "");
      const ex = S.cards[key] || {};
      S.cards[key] = { ...ex, key, cardId: r.cardId, name: r.name, number: r.number, setName: r.setName, setId: r.setId, printedTotal: r.printedTotal, released: r.released || "", rarity: r.rarity || "", img: r.img || "", imgL: r.imgL || "", lang: r.lang || "", manualCard: !!r.manual || !r.cardId, finish: r.finish || "", cond: ex.cond || condFromGrade(r.condition && r.condition.grade), grade: ex.grade || "raw", qty: Math.max(1, r.qty || 1), hype: ex.hype || 0, manual: ex.manual || {}, off: ex.off || {}, auto: ex.auto, autoAt: ex.autoAt, lab: v ? { value: v, at: r.price && r.price.updated ? String(r.price.updated).slice(0, 10) : (r.price && r.price.fetchedAt) || "", note: r.price && r.price.source ? r.price.source.replace(/ \(.*/, "") : "" } : null, stack: true, seen: ex.seen || 0 };
      if (!S.cards[key].img && !r.lang && Cat.list) { const m = Cat.list.find(x => x.id === r.cardId); if (m) { S.cards[key].img = catImage(m, false); S.cards[key].imgL = catImage(m, true); } }
      n++;
    });
    save(); closeSheet(); toast(`Added ${n} card${n === 1 ? "" : "s"}`); renderStack();
  });
}

/* ---------- settings ---------- */
function renderSettings() {
  const s = S.settings;
  const f = (k, label) => `<div class="field"><label for="set-${k}">${label}</label><input type="number" id="set-${k}" data-set="${k}" inputmode="numeric" min="0" max="200" value="${esc(s[k])}"></div>`;
  $("#v-settings").innerHTML = `
  <div class="panel"><h2>Your numbers</h2><p class="note" style="margin:-4px 0 10px">Percent of a card's value. Change them to how you want to deal.</p>
    <div class="grid2">${f("askPct", "Ask a player, %")}${f("floorPct", "Walk-away, %")}${f("cashLo", "Vendor cash, low %")}${f("cashHi", "Vendor cash, high %")}${f("creditLo", "Trade credit, low %")}${f("creditHi", "Trade credit, high %")}${f("buyTarget", "Opening offer when buying, %")}${f("buyPct", "Most I'll pay, %")}${f("give", "How far a counter gives, %")}</div>
  </div>
  <div class="panel"><h2>Condition</h2><p class="note" style="margin:-4px 0 10px">How much of the near-mint price each condition is worth.</p>
    <div class="grid2">${CONDS.map(k => `<div class="field"><label for="cond-${k}">${k}, %</label><input type="number" id="cond-${k}" data-condset="${k}" inputmode="numeric" min="0" max="100" value="${Math.round((s.cond[k] || 1) * 100)}" ${k === "NM" ? "disabled" : ""}></div>`).join("")}</div>
  </div>
  <div class="panel"><h2>How the numbers work</h2>
    <p class="small">Value is a weighted average of the sources you leave ticked: eBay sold 1.5, PriceCharting and TCGplayer market 1.25, other 1, Cardmarket trend 0.75, Cardmarket 7-day, Poke Lab's saved price and the pokemontcg.io copy 0.5, TCGplayer mid 0.4. Then condition. The range is the lowest to highest source. Vendor cash and credit are what dealers usually pay at shows; your own numbers above set them. A counter moves from your target toward their number by the "gives" %, rounded to a price you'd say out loud. The hype check moves today's value by Cardmarket's 7-day vs 30-day change (capped at 30%) plus your slider.</p>
    <p class="small muted">Euro prices count in dollars at ${S.fx.rate ? S.fx.rate.toFixed(4) : "an unknown rate"}${S.fx.at ? " (" + dayOf(S.fx.at) + ")" : ""} from the European Central Bank via Frankfurter.</p>
    <div class="row"><button class="btn" type="button" data-resetset>Reset my numbers</button><button class="btn" type="button" data-wipe>Clear all Con Mode data</button></div>
  </div>`;
}

/* ---------- sheet ---------- */
function sheet(html) { const s = $("#sheet"); s.innerHTML = `<div class="sheet" data-close><div role="dialog" aria-modal="true">${html}</div></div>`; const d = s.querySelector("[role=dialog]"); d.addEventListener("click", e => e.stopPropagation()); d.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeSheet)); const f = d.querySelector("input,button"); if (f) f.focus(); }
function closeSheet() { $("#sheet").innerHTML = ""; }
addEventListener("keydown", e => { if (e.key === "Escape" && $("#sheet").innerHTML) closeSheet(); });

/* ---------- events ---------- */
let qT = 0;
$("#q").addEventListener("input", () => {
  clearTimeout(qT); qT = setTimeout(async () => {
    const q = $("#q").value.trim(); const ul = $("#res"); renderRecent();
    if (!q) { ul.innerHTML = ""; return; }
    try { await loadCat(); } catch (e) { ul.innerHTML = `<li class="empty">The card list didn't load. ${navigator.onLine === false ? "You're offline; open Con Mode once with signal so it's saved." : "Try again."}</li>`; return; }
    const hits = search(q);
    ul.innerHTML = hits.length ? hits.map(x => `<li><button type="button" class="item" data-cat="${esc(x.id)}"><img class="thumb" loading="lazy" alt="" src="${esc(catImage(x, false))}"><span class="t"><b>${esc(x.name)}</b><span>${esc(x.setName)} · ${x.printedTotal ? esc(x.number) + "/" + esc(String(x.printedTotal).padStart(3, "0")) : "#" + esc(x.number)}</span><span>${esc(x.rarity)}</span></span></button></li>`).join("") : `<li class="empty">No match. Try fewer words, or add it by hand below.</li>`;
  }, 160);
});
$("#q").addEventListener("focus", () => { loadCat().catch(() => {}); }, { once: true });
$("#manualForm").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("#mfName").value.trim(); if (!name) return;
  const c = { key: "man:" + uid(), cardId: "", name, number: $("#mfNum").value.trim(), setName: $("#mfSet").value.trim(), printedTotal: "", rarity: "", img: "", finish: "", cond: "NM", grade: "raw", qty: 1, hype: 0, manual: {}, off: {}, stack: false, manualCard: true, seen: Date.now() };
  e.target.reset(); openCard(c, false);
});

document.addEventListener("click", e => {
  const t = e.target.closest("button,[data-close],a"); if (!t) return;
  const d = t.dataset; const c = cur();
  if (d.cat) { const x = Cat.list.find(y => y.id === d.cat); if (x) openCard(S.cards["en:" + x.id] || cardFromCat(x)); return; }
  if (d.open) { const k = S.cards[d.open]; if (k) openCard(k); return; }
  if (d.pickstack) { const k = S.cards[d.pickstack]; closeSheet(); if (k) { const it = tradeItem(k); if (it.value) { S.trade.mine.push(it); save(); } else toast("That card has no price yet"); } renderTrade(); return; }
  if (d.close !== undefined && t.classList.contains("sheet")) { closeSheet(); return; }
  if (d.grade && c) { c.grade = d.grade; save(); renderPrice(); return; }
  if (d.cond && c) { c.cond = d.cond; save(); renderPrice(); return; }
  if (d.mode) { S.mode = d.mode; save(); renderPrice(); return; }
  if (d.refresh !== undefined && c) { refreshCard(c); return; }
  if (d.stack !== undefined && c) { c.stack = !c.stack; save(); toast(c.stack ? "Added to my stack" : "Removed from my stack"); renderPrice(); return; }
  if (d.addtrade && c) { addToTrade(d.addtrade, c); return; }
  if (d.canceltarget !== undefined) { S.target = ""; save(); renderPrice(); return; }
  if (d.tadd) { S.target = d.tadd; save(); go("price"); setTimeout(() => $("#q").focus(), 50); return; }
  if (d.tquick) { quickAdd(d.tquick); return; }
  if (d.fromstack !== undefined) { fromStack(); return; }
  if (d.tdel) { const [k, id] = d.tdel.split(":"); S.trade[k] = S.trade[k].filter(i => i.id !== id); save(); renderTrade(); return; }
  if (d.tclear !== undefined) { S.trade = { mine: [], theirs: [], minePct: 100, theirsPct: 100, theyAdd: "", iAdd: "" }; save(); renderTrade(); return; }
  if (d.tpreset) { S.trade.minePct = d.tpreset === "vendor" ? S.settings.creditHi : 100; S.trade.theirsPct = 100; save(); renderTrade(); return; }
  if (d.refreshall !== undefined) { refreshAll(); return; }
  if (d.import !== undefined) { importLab(); return; }
  if (d.imall !== undefined || d.imnone !== undefined) { document.querySelectorAll("[data-im]").forEach(b => { b.checked = d.imall !== undefined; }); return; }
  if (d.resetset !== undefined) { S.settings = { ...C.DEFAULTS, cond: { ...C.COND } }; save(); renderSettings(); toast("Numbers reset"); return; }
  if (d.wipe !== undefined) {
    if (t.dataset.armed) { S = fresh(); S.seeded = true; save(); toast("Cleared"); go("price"); }
    else { t.dataset.armed = "1"; t.textContent = "Tap again to clear everything"; t.classList.add("primary"); }
    return;
  }
});
document.addEventListener("change", e => {
  const t = e.target; const d = t.dataset; const c = cur();
  if (d.src && c) { c.off = c.off || {}; if (t.checked) delete c.off[d.src]; else c.off[d.src] = true; save(); renderPrice(); return; }
  if (d.man && c) {
    const m = manualFor(c, c.grade || "raw"); const v = Number(t.value);
    if (v > 0) { m[d.man] = { v: Math.round(v * 100) / 100, at: todayStr() }; if (c.off) delete c.off[(c.grade || "raw") + ":" + d.man]; } else delete m[d.man];
    save(); renderPrice(); return;
  }
  if (t.id === "fin" && c) { c.finish = t.value; save(); renderPrice(); return; }
  if (t.id === "qty" && c) { c.qty = Math.max(1, Math.round(Number(t.value) || 1)); save(); renderPrice(); return; }
  if (t.id === "hype" && c) { c.hype = Number(t.value) || 0; save(); renderPrice(); return; }
  if (d.tval) { const [k, id] = d.tval.split(":"); const it = S.trade[k].find(i => i.id === id); if (it) { it.value = Number(t.value) || 0; save(); renderTrade(); } return; }
  if (t.id === "pct-mine" || t.id === "pct-theirs") { S.trade[t.id === "pct-mine" ? "minePct" : "theirsPct"] = Math.max(1, Number(t.value) || 100); save(); renderTrade(); return; }
  if (t.id === "cash-mine" || t.id === "cash-theirs") { S.trade[t.id === "cash-mine" ? "iAdd" : "theyAdd"] = t.value; save(); renderTrade(); return; }
  if (d.set) { const v = Number(t.value); if (v >= 0) { S.settings[d.set] = v; save(); } return; }
  if (d.condset) { const v = Number(t.value); if (v >= 0 && v <= 100) { S.settings.cond[d.condset] = v / 100; save(); } return; }
});
/* the offer box and hype slider update as you type, keeping focus */
document.addEventListener("input", e => {
  const t = e.target;
  if (t.id === "offer") { S.offer = t.value; save(); const pos = t.selectionStart; renderPrice(); const o = $("#offer"); if (o) { o.focus(); try { o.setSelectionRange(pos, pos); } catch (x) {} } }
  if (t.id === "hype") { const v = $("#hypeV"); if (v) v.textContent = (t.value > 0 ? "+" : "") + t.value + "%"; }
});

/* ---------- first run: your Mega Darkrai ex, with the PriceCharting numbers read Dec 5, 2026 ---------- */
async function seed() {
  if (S.seeded) return;
  S.seeded = true; save();
  try {
    await loadCat();
    const x = Cat.list.find(y => y.id === "me5-120");
    if (!x) return;
    const c = cardFromCat(x);
    c.stack = true; c.finish = "holofoil";
    c.manual = {
      raw: { pc: { v: 122.44, at: "2026-12-05", note: "ungraded, read Dec 5" }, ebay: { v: 128.75, at: "2026-12-04", note: "two raw sales Dec 3–4: $130, $127.50" } },
      psa9: { pc: { v: 400, at: "2026-12-05", note: "PSA 9, read Dec 5" }, ebay: { v: 333, at: "2026-12-04", note: "PSA 9 sales Dec 3–4: $336, $330" } },
      psa10: { pc: { v: 2962, at: "2026-12-05", note: "PSA 10, read Dec 5" }, ebay: { v: 2700, at: "2026-12-03", note: "PSA 10 sales Dec 2–3: $2,400 to $3,200" } },
      psa8: { pc: { v: 157.01, at: "2026-12-05", note: "Grade 8, read Dec 5" } }
    };
    S.cards[c.key] = { ...c, ...(S.cards[c.key] || {}), manual: c.manual, stack: true };
    if (!S.current) S.current = c.key;
    save(); render();
    refreshCard(S.cards[c.key], true).then(render);
  } catch (e) {}
}

/* ---------- start ---------- */
netBadge();
{ const v = location.hash.slice(1); view = ["price", "trade", "stack", "settings"].includes(v) ? v : "price"; }
render();
loadFX().then(() => { if (view === "price") renderPrice(); });
seed();
if (cur() && navigator.onLine !== false) { const c = cur(); if (!c.manualCard && (!c.autoAt || Date.now() - c.autoAt > 6 * 36e5)) refreshCard(c); }
}
