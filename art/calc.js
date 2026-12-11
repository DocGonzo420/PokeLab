/* Art Gallery logic, with no page code so it can be checked on its own (node tools/test_art.js).
   Works from Poke Lab's catalogue (collect/calc.js), art.json (themes and colours read from every card
   picture by tools/build_art.py) and art-prices.json (a price snapshot). */
(function (root) {
"use strict";
const K = root.CollCalc || (typeof require !== "undefined" ? require("../collect/calc.js") : null);
const norm = K.norm;

const IR = new Set(["Illustration Rare", "Special Illustration Rare"]);
const FULL = new Set(["Illustration Rare", "Special Illustration Rare", "Trainer Gallery Rare Holo", "Rare Rainbow", "Rare Secret",
  "Rare Ultra", "Ultra Rare", "Shiny Ultra Rare", "Hyper Rare", "Mega Hyper Rare", "Black White Rare", "Rare Shiny GX", "MEGA_ATTACK_RARE"]);
const KINDS = { ir: "Illustration rares", full: "Full art", all: "Every card" };
const kindOk = (c, kind) => kind === "ir" ? IR.has(c.rarity) : kind === "full" ? FULL.has(c.rarity) : true;
const TYPE_NAMES = { G: "Grass", R: "Fire", W: "Water", L: "Lightning", P: "Psychic", F: "Fighting", D: "Darkness", M: "Metal", Y: "Fairy", N: "Dragon", C: "Colorless" };
const GROUPS = [["pokemon", "Pokémon and types"], ["color", "Colours"], ["setting", "Places and weather"], ["mood", "Mood"], ["style", "Art style"], ["scene", "In the picture"]];

/* the 30 artists from Rob's TikTok list and Google Sheet, with the sheet's price tiers */
const TIERS = [
  ["Starter", "Whole set under $25", ["kamonabe", "satoma", "Yoko Hishida", "Fujimoto Gold", "Kedamahadaitai Yawarakai", "Mugi Hamada", "Gapao", "Masa"]],
  ["Weekend", "$25 to $100", ["Takashi Shiraishi", "Mori Yuu", "Narano", "matazo", "Tetsu Kayama", "OKUBO"]],
  ["Bigger", "$100 to $300", ["Taiga Kasai", "Gemi", "REND", "Mina Nakai", "Shinya Komatsu", "uninori"]],
  ["IR-only", "Collect just the illustration rares", ["Jiro Sasumo", "Iwamoto05", "Narumi Sato", "Teeziro", "Saya Tsuruta", "Atsushi Furusawa", "sowsow"]],
  ["Grail", "For comparison", ["Akira Komayama", "Shinji Kanda", "Tomokazu Komiya"]],
];
const TIER_OF = new Map(); for (const [t, , names] of TIERS) for (const n of names) TIER_OF.set(norm(n), t);
/* what the buttons and badges say: the price, not the sheet's tier name */
const TIER_LABEL = { Starter: "Under $25", Weekend: "$25 to $100", Bigger: "$100 to $300", "IR-only": "Rares only", Grail: "Grails" };
const TIER_NOTE = {
  Starter: "Illustrators whose whole set of cards costs under $25.",
  Weekend: "Illustrators whose whole set costs about $25 to $100.",
  Bigger: "Illustrators whose whole set costs about $100 to $300.",
  "IR-only": "Illustrators worth collecting for their illustration rares alone.",
  Grail: "Pricey illustrators, there to compare against.",
};

/* ---------- colours (the same sums as tools/build_art.py, for photos) ---------- */
function hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx > 1e-6 ? d / mx : 0, mx];
}
const FAMS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "dark", "light", "grey"];
function families(px) { // px: flat RGB(A) array, step 4
  const out = Object.fromEntries(FAMS.map(k => [k, 0])); let n = 0, pastel = 0;
  for (let i = 0; i < px.length; i += 4) {
    const [h, s, v] = hsv(px[i], px[i + 1], px[i + 2]); n++;
    if (v >= 0.2 && s >= 0.12 && s < 0.45 && v > 0.78) pastel++;
    if (v < 0.2) { out.dark++; continue; }
    if (s < 0.16) { if (v > 0.82) out.light++; else out.grey++; continue; }
    if (h >= 8 && h < 50 && v < 0.6 && s > 0.3) { out.brown++; continue; }
    out[h >= 345 || h < 12 ? "red" : h < 40 ? "orange" : h < 68 ? "yellow" : h < 160 ? "green" : h < 195 ? "teal" : h < 255 ? "blue" : h < 290 ? "purple" : "pink"]++;
  }
  for (const k of FAMS) out[k] /= n || 1;
  out.pastel = pastel / (n || 1);
  return out;
}
function palette(px, k = 4, iters = 10) { // px: flat RGBA; -> [{r,g,b,w}] three biggest
  const pts = []; for (let i = 0; i < px.length; i += 4) pts.push([px[i], px[i + 1], px[i + 2]]);
  if (!pts.length) return [];
  const lum = p => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
  const sorted = [...pts].sort((a, b) => lum(a) - lum(b));
  const c = Array.from({ length: k }, (_, j) => [...sorted[Math.floor((j + 0.5) * sorted.length / k)]]);
  const lab = new Int32Array(pts.length);
  for (let it = 0; it < iters; it++) {
    const sum = c.map(() => [0, 0, 0, 0]);
    pts.forEach((p, i) => {
      let best = 0, bd = Infinity;
      for (let j = 0; j < k; j++) { const d = (p[0] - c[j][0]) ** 2 + (p[1] - c[j][1]) ** 2 + (p[2] - c[j][2]) ** 2; if (d < bd) { bd = d; best = j; } }
      lab[i] = best; const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    });
    sum.forEach((s, j) => { if (s[3]) c[j] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const cnt = new Array(k).fill(0); for (const l of lab) cnt[l]++;
  return [...c.keys()].sort((a, b) => cnt[b] - cnt[a]).slice(0, 3).map(j => ({ r: Math.round(c[j][0]), g: Math.round(c[j][1]), b: Math.round(c[j][2]), w: cnt[j] / pts.length }));
}
function parsePal(s) {
  if (!s || s[0] === "-") return null;
  const out = [];
  for (let i = 0; i + 7 <= s.length; i += 7) out.push({ r: parseInt(s.slice(i, i + 2), 16), g: parseInt(s.slice(i + 2, i + 4), 16), b: parseInt(s.slice(i + 4, i + 6), 16), w: (Number(s[i + 6]) + 0.5) / 10 });
  return out;
}
function toLab(c) {
  const f = v => { v /= 255; return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92; };
  const r = f(c.r), g = f(c.g), b = f(c.b);
  let x = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047, y = r * 0.2126 + g * 0.7152 + b * 0.0722, z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883;
  const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  x = t(x); y = t(y); z = t(z);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/* how far apart two palettes look (0 = same); each colour finds its nearest in the other, weighted by share */
function palDistance(a, b) {
  if (!a || !b || !a.length || !b.length) return Infinity;
  const la = a.map(toLab), lb = b.map(toLab);
  const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const one = (xs, wx, ys) => { let s = 0, w = 0; xs.forEach((p, i) => { s += wx[i].w * Math.min(...ys.map(q => d(p, q))); w += wx[i].w; }); return s / (w || 1); };
  return (one(la, a, lb) + one(lb, b, la)) / 2;
}
const hex = c => "#" + [c.r, c.g, c.b].map(v => v.toString(16).padStart(2, "0")).join("");

/* ---------- putting it together ---------- */
function attach(cat, cardsRaw, art, priceFile) {
  const n = cat.list.length;
  const ok = !!(art && art.n === n && art.pal && art.themes);
  const themes = [], byId = new Map();
  for (const c of cat.list) { c.type = cardsRaw.cards[c.i][7] || ""; c.pal = ok ? parsePal(art.pal.slice(c.i * 21, c.i * 21 + 21)) : null; c.th = []; c.snap = null; c.full = FULL.has(c.rarity); c.ir = IR.has(c.rarity); }
  if (ok) for (const t of art.themes) {
    const th = { id: t.id, g: t.g, name: t.name, cards: t.c, score: new Map(t.c.map((i, k) => [i, t.s[k]])) };
    themes.push(th); byId.set(th.id, th);
    t.c.forEach((i, k) => cat.list[i].th.push({ id: t.id, s: t.s[k] }));
  }
  // themes that come from the card list itself, not the pictures
  const newest = ids => ids.map(i => cat.list[i]).sort(byNewest).map(c => c.i);
  const plain = (id, name, ids) => { const th = { id, g: "pokemon", name, cards: newest(ids), score: new Map(ids.map(i => [i, 1])), exact: true }; themes.push(th); byId.set(id, th); };
  for (const [name, dex] of DEX_SETS) { const want = new Set(dex); plain("dex-" + norm(name).replace(/ /g, "-"), name, cat.list.filter(c => c.dex.some(d => want.has(d))).map(c => c.i)); }
  for (const [L, name] of Object.entries(TYPE_NAMES)) plain("type-" + L, name + " types", cat.list.filter(c => c.type.includes(L)).map(c => c.i));
  plain("kind-trainer", "Trainers and their Pokémon", cat.list.filter(c => c.supertype === "Trainer" && FULL.has(c.rarity)).map(c => c.i));
  setPrices(cat, priceFile);
  const pokemonByName = new Map(cat.pokemon.map(p => [norm(p.name), p]));
  const artistByKey = new Map(cat.artists.map(a => [a.key, a]));
  return { cat, themes, themeById: byId, ok, pokemonByName, artistByKey, built: ok ? art.built : "", priceBuilt: priceFile && priceFile.built || "" };
}
function setPrices(cat, priceFile) {
  const p = priceFile && priceFile.p && priceFile.p.length === cat.list.length ? priceFile.p : null;
  for (const c of cat.list) c.snap = p && p[c.i] >= 0 ? p[c.i] / 100 : null;
}
/* price to show: a live one from the Collections page if it has one, else the snapshot */
const priceOf = (c, live) => { const v = live && live(c); return v != null ? v : c.snap; };

function costOf(cards, live) {
  let cost = 0, unpriced = 0;
  for (const c of cards) { const v = priceOf(c, live); if (v != null) cost += v; else unpriced++; }
  return { n: cards.length, cost, unpriced };
}
const byNewest = (a, b) => String(b.released).localeCompare(String(a.released)) || K.cmpNumber(a, b);

function artistStats(A, a, live) {
  const cards = a.cards.map(i => A.cat.list[i]);
  const ir = cards.filter(c => c.ir), full = cards.filter(c => c.full);
  const show = [...ir.sort(byNewest), ...full.filter(c => !c.ir).sort(byNewest), ...cards.filter(c => !c.full).sort(byNewest)];
  const newest = cards.reduce((m, c) => String(c.released) > m ? String(c.released) : m, "");
  return { a, key: a.key, name: a.name, tier: TIER_OF.get(a.key) || "", n: cards.length, nIR: ir.length, nFull: full.length,
    ir: costOf(ir, live), all: costOf(cards, live), thumbs: show.slice(0, 4), newest };
}
function artistList(A, live) { return A.cat.artists.map(a => artistStats(A, a, live)); }
function sortArtists(list, by) {
  const x = [...list];
  const c = s => s.ir.cost + (s.ir.unpriced ? 1e6 : 0);
  if (by === "ir") x.sort((a, b) => (b.nIR > 0) - (a.nIR > 0) || c(a) - c(b));
  else if (by === "all") x.sort((a, b) => a.all.cost + a.all.unpriced * 1e4 - (b.all.cost + b.all.unpriced * 1e4));
  else if (by === "most") x.sort((a, b) => b.nIR - a.nIR || b.nFull - a.nFull || b.n - a.n);
  else if (by === "new") x.sort((a, b) => b.newest.localeCompare(a.newest) || b.nIR - a.nIR);
  else x.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return x;
}

/* every card that fits a set of filters: { kind, artist, dex, type, series, themes:[ids, all must fit], max, q, ids } */
function filterCards(A, f) {
  let list = f.ids ? f.ids.map(i => A.cat.list[i]).filter(Boolean) : A.cat.list;
  const th = (f.themes || []).map(id => A.themeById.get(id)).filter(Boolean);
  const art = f.artist && A.artistByKey.get(f.artist);
  const aset = art ? new Set(art.cards) : null;
  const q = norm(f.q || "");
  return list.filter(c => kindOk(c, f.kind || "all")
    && (!aset || aset.has(c.i))
    && (!f.dex || c.dex.includes(Number(f.dex)))
    && (!f.type || c.type.includes(f.type))
    && (!f.series || c.series === f.series)
    && (!f.set || c.setId === f.set)
    && th.every(t => t.score.has(c.i))
    && (!f.max || (c.snap != null && c.snap <= f.max))
    && (!q || norm(c.name + " " + c.setName + " " + c.artist).includes(q)));
}
/* how well a card fits the chosen themes (sum of their scores) */
const themeFit = (A, c, ids) => (ids || []).reduce((s, id) => { const t = A.themeById.get(id); const v = t && t.score.get(c.i); return s + (v == null ? 0 : v / (t.g === "color" ? 10 : 1)); }, 0);
function sortCards(A, list, by, ctx) {
  const live = ctx && ctx.live, x = [...list];
  const p = c => { const v = priceOf(c, live); return v == null ? null : v; };
  if (by === "cheap") x.sort((a, b) => (p(a) == null) - (p(b) == null) || p(a) - p(b));
  else if (by === "price") x.sort((a, b) => (p(b) == null ? -1 : p(b)) - (p(a) == null ? -1 : p(a)));
  else if (by === "old") x.sort((a, b) => -byNewest(a, b));
  else if (by === "match" && ctx && ctx.score) x.sort((a, b) => (ctx.score.get(b.i) || 0) - (ctx.score.get(a.i) || 0) || byNewest(a, b));
  else if (by === "match" && ctx && ctx.themes && ctx.themes.length) x.sort((a, b) => themeFit(A, b, ctx.themes) - themeFit(A, a, ctx.themes) || byNewest(a, b));
  else x.sort(byNewest);
  return x;
}
/* the cards a theme tile shows: its best-fitting cards of the kind asked */
function themeTop(A, th, kind, n) { return th.cards.map(i => A.cat.list[i]).filter(c => kindOk(c, kind)).slice(0, n); }

/* ---------- typed ideas ---------- */
const STOP = new Set("a an the of in on at to for with and or but my me i want some any all cards card collection collect collecting pokemon pokémon art artwork arts that are is be by from like make build give show find new set of more less only just very really cheap cheaper budget under below max maximum up than about around dollars dollar bucks please would love something things stuff look looks looking feel feeling vibe vibes theme themed style styled kind day days one ones page time pretty nice cool good great favorite favourite type types mons".split(" "));
const THEME_WORDS = {
  ocean: ["underwater", "under the sea", "ocean", "deep sea"], waves: ["waves", "surf"], beach: ["beach", "beaches", "seaside", "shore"], lake: ["lake", "lakes", "river", "rivers", "pond", "stream"],
  rain: ["rain", "rainy", "raining"], storm: ["storm", "stormy", "thunder", "lightning storm"], forest: ["forest", "forests", "woods"], jungle: ["jungle", "rainforest", "tropical"],
  flowers: ["flowers", "flower", "floral", "flower field"], garden: ["garden", "gardens"], meadow: ["meadow", "grassland", "hills"], mountains: ["mountain", "mountains", "cliff", "cliffs"],
  snow: ["snow", "snowy", "winter", "ice", "icy", "frozen"], desert: ["desert", "dunes", "canyon"], volcano: ["volcano", "lava", "flames"], cave: ["cave", "caves", "underground"],
  night: ["night sky", "starry", "stars", "night", "nighttime"], moon: ["moon", "moonlight", "moonlit"], sunset: ["sunset", "sunsets", "dusk", "golden hour"], sky: ["clouds", "cloud", "sky"],
  space: ["space", "outer space", "galaxy", "planets", "cosmic"], city: ["city", "urban", "street", "streets"], town: ["town", "village"], home: ["home", "house", "indoors", "bedroom"],
  kitchen: ["kitchen", "cafe", "café", "cooking"], ruins: ["ruins", "ancient"], shrine: ["shrine", "temple", "torii"], autumn: ["autumn", "fall leaves", "fall"], blossom: ["cherry blossom", "cherry blossoms", "sakura"],
  swamp: ["swamp", "marsh"], library: ["library", "books", "reading"], festival: ["festival", "lanterns", "fireworks"], farm: ["farm", "farms", "harvest"], lab: ["lab", "laboratory", "machines", "robots"], sea_cliff: ["lighthouse", "harbor", "harbour", "boats"],
  cozy: ["cozy", "cosy", "comfy", "warm"], cute: ["cute", "adorable", "kawaii"], calm: ["peaceful", "calm", "relaxing", "chill", "serene"], action: ["action", "battle", "fighting", "epic"], spooky: ["spooky", "creepy", "haunted", "ghostly"],
  sleepy: ["sleepy", "sleeping", "asleep", "napping"], funny: ["funny", "silly", "playful", "goofy"], mystic: ["mysterious", "mystical", "magical", "magic"], cheer: ["cheerful", "happy", "bright", "sunny"], lonely: ["lonely", "melancholy", "sad", "quiet"], majestic: ["majestic", "legendary", "grand"],
  watercolor: ["watercolor", "watercolour"], painterly: ["painterly", "painted", "oil painting", "brushy"], cartoon: ["cartoon", "cartoony", "cartoonish"], anime: ["anime", "manga"], realistic: ["realistic", "lifelike", "documentary"],
  cg: ["3d", "cgi", "render", "rendered"], pixel: ["pixel", "8-bit", "8 bit"], sketch: ["sketch", "pencil", "ink", "line art"], collage: ["collage", "papercraft", "paper"], minimal: ["minimal", "minimalist", "simple"], busy: ["busy", "detailed", "where's waldo"], retro: ["retro", "vintage looking", "old school"],
  trainer: ["trainer", "trainers", "people", "person", "with people"], friends: ["friends", "group", "together", "friendship"], eating: ["eating", "food", "snack", "snacks", "lunch"], fruit: ["fruit", "berries", "berry"], swim: ["swimming", "splashing"], flying: ["flying", "flight"],
  portrait: ["portrait", "close-up", "close up", "closeup"], tiny: ["tiny", "small in a big world"], reflection: ["reflection", "reflections"], bugs: ["insects"], music: ["music", "musical", "singing"], toys: ["toys", "toy"], holiday: ["christmas", "halloween", "holiday", "holidays"], umbrella: ["umbrella", "umbrellas"], bath: ["bath", "bathtub", "hot spring", "onsen"],
  c_red: ["red"], c_orange: ["orange"], c_yellow: ["yellow"], c_green: ["green"], c_teal: ["teal", "aqua", "turquoise"], c_blue: ["blue"], c_purple: ["purple", "violet", "lavender"], c_pink: ["pink"], c_brown: ["brown", "earthy"],
  c_dark: ["dark", "moody"], c_light: ["light", "airy", "white"], c_pastel: ["pastel", "pastels", "soft colors", "soft colours"], c_rainbow: ["rainbow", "colorful", "colourful"], c_mono: ["monochrome", "one color", "one colour"],
};
const TYPE_WORDS = { G: ["grass"], R: ["fire"], W: ["water"], L: ["lightning", "electric"], P: ["psychic"], F: ["fighting"], D: ["dark", "darkness"], M: ["metal", "steel"], Y: ["fairy"], N: ["dragon"], C: ["colorless", "normal"] };
const ERAS = [["Scarlet & Violet", ["scarlet violet", "scarlet and violet", "sv era"]], ["Mega Evolution", ["mega evolution era", "me era"]], ["Sword & Shield", ["sword shield", "sword and shield", "swsh"]], ["Sun & Moon", ["sun moon", "sun and moon"]], ["XY", ["xy era"]], ["Base", ["base set era", "wotc"]]];
const DEX_SETS = [
  ["Eevee and its evolutions", [133, 134, 135, 136, 196, 197, 470, 471, 700]],
  ["Starter Pokémon", [1, 2, 3, 4, 5, 6, 7, 8, 9, 152, 153, 154, 155, 156, 157, 158, 159, 160, 252, 253, 254, 255, 256, 257, 258, 259, 260, 387, 388, 389, 390, 391, 392, 393, 394, 395, 495, 496, 497, 498, 499, 500, 501, 502, 503, 650, 651, 652, 653, 654, 655, 656, 657, 658, 722, 723, 724, 725, 726, 727, 728, 729, 730, 810, 811, 812, 813, 814, 815, 816, 817, 818, 906, 907, 908, 909, 910, 911, 912, 913, 914]],
  ["Pikachu and friends", [25, 26, 172, 311, 312, 417, 587, 702, 777, 877, 921, 922, 923]],
  ["Legendary birds and beasts", [144, 145, 146, 243, 244, 245, 249, 250]],
  ["Ghost Pokémon of Kanto", [92, 93, 94]],
];
const GROUPS_OF_DEX = { eeveelution: [133, 134, 135, 136, 196, 197, 470, 471, 700], eeveelutions: [133, 134, 135, 136, 196, 197, 470, 471, 700], starters: [1, 4, 7, 152, 155, 158, 252, 255, 258, 387, 390, 393, 495, 498, 501, 650, 653, 656, 722, 725, 728, 810, 813, 816, 906, 909, 912] };

/* text -> what it asks for. vocab: Set of words with picture vectors (art-vocab.json) */
function parseIdea(A, text, vocab) {
  const raw = String(text || "");
  let t = " " + norm(raw.replace(/\$/g, " $ ").replace(/[’']/g, "")) + " ";
  const used = [];
  const take = (re) => { let m = null; t = t.replace(re, (...g) => { m = m || g; return " "; }); return m; };
  const out = { text: raw.trim(), budget: 0, size: 0, kind: "", artists: [], dex: [], types: [], sets: [], series: "", themes: [], words: [], unknown: [], myList: false };
  // budget and size
  let m = raw.match(/(?:under|below|less than|max(?:imum)?|budget(?: of)?|up to|within|for)\s*\$?\s*(\d+(?:\.\d+)?)/i) || raw.match(/\$\s*(\d+(?:\.\d+)?)/) || raw.match(/(\d+)\s*(?:dollars|bucks)/i);
  if (m) { out.budget = Number(m[1]); t = t.replace(new RegExp(" (under|below|less than|max|maximum|budget|of|up to|within|for)? ?" + m[1].replace(".", " ") + " ", "g"), " "); used.push("$" + m[1]); }
  m = raw.match(/(\d+)\s*(?:cards|card|pieces)\b/i); if (m && Number(m[1]) !== out.budget) { out.size = Math.min(120, Number(m[1])); t = t.replace(" " + m[1] + " ", " "); }
  if (/binder page|one page|9 pocket/i.test(raw)) { out.size = 9; take(/ binder page | one page | 9 pocket /); }
  // card kinds
  if (take(/ (special )?illustration rares? | sirs? | irs? | art rares? /)) out.kind = "ir";
  else if (take(/ full arts? | alt arts? | alternate arts? | art cards? /)) out.kind = "full";
  else if (take(/ commons? | every card | all cards /)) out.kind = "all";
  // your list
  if (take(/ (my|the) (tiktok )?list | budget artists | tiktok artists | cheap artists | my artists /)) out.myList = true;
  // eras
  for (const [series, words] of ERAS) for (const w of words) if (t.includes(" " + w + " ")) { out.series = series; t = t.replace(" " + w + " ", " "); }
  if (take(/ vintage | wotc | old school /)) out.series = out.series || "Base";
  // groups of Pokemon
  for (const [w, dex] of Object.entries(GROUPS_OF_DEX)) if (t.includes(" " + w + " ")) { out.dex.push(...dex); t = t.replace(" " + w + " ", " "); }
  // illustrators (longest names first)
  const arts = [...A.cat.artists].filter(a => a.key.length > 3).sort((a, b) => b.key.length - a.key.length);
  for (const a of arts) if (t.includes(" " + a.key + " ")) { out.artists.push(a.key); t = t.replace(" " + a.key + " ", " "); }
  // types: "water type", "fire pokemon", "psychic types"
  for (const [L, words] of Object.entries(TYPE_WORDS)) for (const w of words) {
    const re = new RegExp(" " + w + " (types?|pokemon|pokémon|mons?) ");
    if (re.test(t)) { out.types.push(L); t = t.replace(re, " "); }
  }
  // sets
  for (const s of [...A.cat.sets].sort((a, b) => b.name.length - a.name.length)) { const k = norm(s.name); if (k.length > 4 && t.includes(" " + k + " ")) { out.sets.push(s.id); t = t.replace(" " + k + " ", " "); } }
  // Pokemon names (longest first; plural s allowed)
  for (const [k, p] of [...A.pokemonByName.entries()].sort((a, b) => b[0].length - a[0].length)) {
    if (k.length < 3) continue;
    for (const w of [k, k + "s", k + "es"]) if (t.includes(" " + w + " ")) { out.dex.push(p.dex); t = t.replace(" " + w + " ", " "); break; }
  }
  // themes, phrases first
  const pairs = [];
  for (const [id, words] of Object.entries(THEME_WORDS)) for (const w of words) pairs.push([norm(w), id]);
  pairs.sort((a, b) => b[0].length - a[0].length);
  for (const [w, id] of pairs) if (w && t.includes(" " + w + " ")) { if (A.themeById.has(id) && !out.themes.includes(id)) out.themes.push(id); if (vocab && vocab.has(w)) out.words.push(w); t = t.replace(" " + w + " ", " "); }
  // the rest: words with picture vectors, or unknown
  for (const w of t.split(" ").filter(Boolean)) {
    if (STOP.has(w) || /^\d+$/.test(w)) continue;
    if (vocab && vocab.has(w)) out.words.push(w);
    else if (vocab && w.endsWith("s") && vocab.has(w.slice(0, -1))) out.words.push(w.slice(0, -1));
    else out.unknown.push(w);
  }
  out.dex = [...new Set(out.dex)];
  return out;
}

/* candidate cards and a score for each: hard filters (illustrator, Pokemon, type, set, era, kind), then
   themes and picture-word similarity (sims: Map card index -> z score) and photo colours (palDist) */
function rankIdea(A, q, ctx) {
  const tiktok = q.myList ? new Set(TIERS.flatMap(t => t[2]).map(norm)) : null;
  const aset = q.artists.length || tiktok ? new Set([...(q.artists || []), ...(tiktok || [])].flatMap(k => (A.artistByKey.get(k) || { cards: [] }).cards)) : null;
  const kind = q.kind || (q.dex.length || q.artists.length || q.sets.length ? "all" : "full");
  let pool = A.cat.list.filter(c => kindOk(c, kind) && (!aset || aset.has(c.i)) && (!q.dex.length || c.dex.some(d => q.dex.includes(d)))
    && (!q.types.length || q.types.some(L => c.type.includes(L))) && (!q.sets.length || q.sets.includes(c.setId)) && (!q.series || c.series === q.series));
  const soft = q.themes.length || (ctx && ctx.sims) || (ctx && ctx.photoPal);
  const score = new Map();
  for (const c of pool) {
    let s = 0;
    for (const id of q.themes) { const t = A.themeById.get(id); const v = t && t.score.get(c.i); if (v != null) s += 1 + (t.g === "color" ? v / 100 : v / 40); }
    if (ctx && ctx.sims) s += 0.6 * (ctx.sims.get(c.i) || 0);
    if (ctx && ctx.photoPal) { const d = palDistance(ctx.photoPal, c.pal); s += isFinite(d) ? Math.max(0, 1.5 - d / 25) : 0; }
    score.set(c.i, s);
  }
  if (soft) pool = pool.filter(c => score.get(c.i) > (q.themes.length ? 0.5 : -Infinity));
  pool.sort((a, b) => (score.get(b.i) - score.get(a.i)) || byNewest(a, b));
  if (!soft) pool.sort((a, b) => (b.ir - a.ir) || byNewest(a, b));
  return { pool, score, kind };
}

const usd = v => "$" + (v < 10 ? v.toFixed(2) : Math.round(v).toLocaleString("en-US"));
/* collection ideas from one ranking: best match, under a budget, premium / mid / budget, one binder page */
function ideas(A, q, ranked, live) {
  const { pool } = ranked;
  const price = c => priceOf(c, live);
  const size = q.size || 24;
  const out = [];
  const sig = ids => [...ids].sort((a, b) => a - b).join();
  const add = (title, why, cards) => { if (cards.length && !out.some(o => sig(o.ids) === sig(cards.map(c => c.i)))) out.push({ title, why, ids: cards.map(c => c.i), ...costOf(cards, live) }); };
  const head = pool.slice(0, size);
  add("Best match", `The ${head.length} cards that fit best`, head);
  const budget = q.budget || 0;
  if (budget) {
    const pick = []; let tot = 0;
    for (const c of pool.slice(0, 400)) { const v = price(c); if (v == null) continue; if (tot + v <= budget) { pick.push(c); tot += v; } if (pick.length >= Math.max(size, 30)) break; }
    add(`Under $${budget}`, `Best fits that add up to $${budget} or less`, pick);
  }
  // Premium, Mid and Budget: split the top matches into price thirds, then keep the best fits inside each third
  const cand = pool.slice(0, Math.max(90, size * 3)).filter(c => price(c) != null);
  const n = Math.min(12, size);
  if (cand.length >= 6) {
    const byPrice = cand.slice().sort((a, b) => price(a) - price(b));
    const third = Math.ceil(byPrice.length / 3);
    const band = k => { const set = new Set(byPrice.slice(k * third, (k + 1) * third)); return cand.filter(c => set.has(c)).slice(0, n); };
    const range = cards => { const v = cards.map(price); const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? `at ${usd(lo)} each` : `from ${usd(lo)} to ${usd(hi)} each`; };
    for (const [k, title] of [[2, "Premium"], [1, "Mid"], [0, "Budget"]]) { const b = band(k); if (b.length) add(title, `The ${b.length} best fits ${range(b)}`, b); }
  } else if (cand.length) {
    const best = cand.sort((a, b) => price(a) - price(b)).slice(0, n);
    add("Budget", `The ${best.length} cheapest of the top matches`, best);
  }
  const irs = pool.filter(c => c.ir).slice(0, 9);
  if (irs.length >= 3) add("One binder page", `The ${irs.length} best-fitting illustration rares`, irs);
  else add("One binder page", "The 9 best fits", pool.slice(0, 9));
  return out;
}
function titleFor(A, q) {
  const bits = [];
  for (const k of q.artists) { const a = A.artistByKey.get(k); if (a) bits.push(a.name); }
  if (q.myList) bits.push("TikTok-list artists");
  for (const d of q.dex.slice(0, 3)) { const p = A.cat.pokemon.find(x => x.dex === d); if (p) bits.push(p.name); }
  for (const L of q.types) bits.push(TYPE_NAMES[L] + " types");
  for (const id of q.themes) { const t = A.themeById.get(id); if (t) bits.push(t.name); }
  for (const w of q.words.filter(w => !q.themes.some(id => (THEME_WORDS[id] || []).map(norm).includes(w))).slice(0, 3)) bits.push(w);
  const s = bits.join(" · ");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : (q.text ? q.text.slice(0, 60) : "Collection idea");
}
/* a random idea: one place or mood, sometimes with a colour or style */
function surprise(A, rnd = Math.random) {
  const g = name => A.themes.filter(t => t.g === name && t.cards.length >= 20);
  const pick = xs => xs[Math.floor(rnd() * xs.length)];
  const main = pick([...g("setting"), ...g("mood"), ...g("scene")]);
  const q = { text: "", budget: [0, 50, 100, 150][Math.floor(rnd() * 4)], size: 0, kind: rnd() < 0.6 ? "ir" : "full", artists: [], dex: [], types: [], sets: [], series: "", themes: main ? [main.id] : [], words: [], unknown: [], myList: false };
  const extra = rnd() < 0.5 ? pick(g("color")) : rnd() < 0.5 ? pick(g("style")) : null;
  if (extra) q.themes.push(extra.id);
  return q;
}

/* ---------- picture-word vectors ---------- */
function vocabFrom(json) {
  const bin = typeof atob !== "undefined" ? Uint8Array.from(atob(json.q), ch => ch.charCodeAt(0)) : Uint8Array.from(Buffer.from(json.q, "base64"));
  const q = new Int8Array(bin.buffer, bin.byteOffset, bin.length);
  const map = new Map(json.words.map((w, i) => [w, i]));
  return { d: json.d, scale: json.scale, words: json.words, map, has: w => map.has(w), vec: w => { const i = map.get(w); const v = new Float32Array(json.d); for (let k = 0; k < json.d; k++) v[k] = q[i * json.d + k] * json.scale; return v; } };
}
function embFrom(buf) {
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "PLAE") throw new Error("bad art-emb.bin");
  const n = dv.getUint32(4, true), d = dv.getUint32(8, true), scale = dv.getFloat32(12, true);
  return { n, d, scale, q: new Int8Array(buf, 16, n * d) };
}
/* similarity of every card to a query vector, as z scores over the cards that have a picture */
function sims(E, qv) {
  const out = new Float32Array(E.n); let s = 0, s2 = 0, m = 0;
  for (let i = 0; i < E.n; i++) { let v = 0, any = 0; const o = i * E.d; for (let k = 0; k < E.d; k++) { const x = E.q[o + k]; v += x * qv[k]; any |= x; } out[i] = v; if (any) { s += v; s2 += v * v; m++; } else out[i] = NaN; }
  const mean = s / (m || 1), sd = Math.sqrt(Math.max(1e-9, s2 / (m || 1) - mean * mean));
  const map = new Map(); for (let i = 0; i < E.n; i++) if (!isNaN(out[i])) map.set(i, (out[i] - mean) / sd);
  return map;
}
function addVec(a, b) { if (!a) return Float32Array.from(b); for (let k = 0; k < a.length; k++) a[k] += b[k]; return a; }
function f16(buf) { // Uint16 halves -> Float32Array
  const h = new Uint16Array(buf), out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) { const x = h[i], s = x & 0x8000 ? -1 : 1, e = (x >> 10) & 31, f = x & 1023; out[i] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024); }
  return out;
}
/* a 512-number model vector -> the 128 numbers the cards use (W is 512 x d, row major) */
function project(W, d, v) { const out = new Float32Array(d); for (let r = 0; r < 512; r++) { const x = v[r]; if (!x) continue; const o = r * d; for (let k = 0; k < d; k++) out[k] += x * W[o + k]; } return out; }

/* a collection the Collections page can open: kind "list" holds the cards themselves */
/* "find more like this" for a collection: the themes most of its cards share, or else the illustrators most of it is by */
function likeQuery(A, idxs, opt = {}) {
  let cards = idxs.map(i => A.cat.list[i]).filter(Boolean);
  const q = { text: "", budget: 0, size: 0, kind: "", artists: [], dex: [], types: [], sets: [], series: "", themes: [], words: [], unknown: [], myList: false };
  if (!cards.length) return q;
  const share = f => cards.filter(f).length / cards.length;
  q.kind = share(c => c.ir) >= 0.6 ? "ir" : share(c => kindOk(c, "full")) >= 0.6 ? "full" : "all";
  // a mixed collection, like a whole set, is judged by its art cards
  if (q.kind === "all") { const art = cards.filter(c => kindOk(c, "full")); if (art.length >= 6) { cards = art; q.kind = "full"; } }
  // themes the collection has more of than cards in general do
  const cnt = new Map(), total = A.cat.list.length;
  for (const c of cards) for (const x of c.th || []) { const t = A.themeById.get(x.id); if (t && t.g !== "pokemon") cnt.set(x.id, (cnt.get(x.id) || 0) + 1); }
  q.themes = [...cnt].map(([id, n]) => ({ id, n, lift: (n / cards.length) / (A.themeById.get(id).cards.length / total) }))
    .filter(x => x.n >= Math.max(2, cards.length * 0.15) && x.lift >= 1.5).sort((a, b) => b.n * b.lift - a.n * a.lift).slice(0, 2).map(x => x.id);
  if (!q.themes.length) { // otherwise the illustrators it leans on (leaving out one the collection is already all of)
    const ac = new Map();
    for (const c of cards) for (const n of K.splitCredits(c.artist)) { const k = norm(n); if (A.artistByKey.has(k) && k !== opt.skipArtist && !/\b5ban\b/.test(k)) ac.set(k, (ac.get(k) || 0) + 1); }
    q.artists = [...ac].filter(([, n]) => n >= Math.max(2, cards.length * 0.04)).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  }
  return q;
}
function toCollection(A, name, about, ids, uid) {
  return { id: uid, kind: "list", key: "", ids: ids.map(i => A.cat.list[i].id), about, name, created: Date.now(), series: "", rarity: "", secrets: true, useLab: true, checked: {}, hidden: {}, finish: {} };
}

const api = { IR, FULL, KINDS, kindOk, TYPE_NAMES, GROUPS, TIERS, TIER_OF, TIER_LABEL, TIER_NOTE, FAMS, families, palette, parsePal, palDistance, toLab, hex, attach, setPrices, priceOf, costOf,
  artistStats, artistList, sortArtists, filterCards, sortCards, themeTop, themeFit, parseIdea, rankIdea, ideas, titleFor, surprise, THEME_WORDS,
  vocabFrom, embFrom, sims, addVec, f16, project, toCollection, likeQuery, byNewest };
if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ArtCalc = api;
})(typeof window !== "undefined" ? window : globalThis);
