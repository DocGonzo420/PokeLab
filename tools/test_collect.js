// Checks for the Collection Builder math: node tools/test_collect.js
const assert = require("assert");
const K = require("../collect/calc.js");
const cat = K.buildCatalog(require("../cards.json"), require("../collect.json"));

// a Pokemon: every card with that Pokedex number, tag teams included
const pika = K.searchPokemon(cat, "pikachu")[0];
assert.strictEqual(pika.dex, 25);
const pk = K.members(cat, { kind: "pokemon", key: 25 });
assert(pk.length > 150 && pk.every(c => c.dex.includes(25)));
assert(pk.some(c => c.dex.length > 1), "tag team cards count");
assert.strictEqual(K.searchPokemon(cat, "#6")[0].name, "Charizard");

// a set, with and without cards past the set size
const pb = K.members(cat, { kind: "set", key: "me5" });
const noSecret = K.scoped(cat, { kind: "set", key: "me5", secrets: false });
assert(noSecret.length < pb.length && noSecret.every(c => Number(c.number) <= 84));
const sorted = K.scoped(cat, { kind: "set", key: "me5" });
assert.deepStrictEqual(sorted.slice(0, 3).map(c => c.number), ["1", "2", "3"]);

// an illustrator, credits split, and newer sets filled from TCGdex
const arita = K.searchArtists(cat, "arita")[0];
assert.strictEqual(arita.name, "Mitsuhiro Arita");
assert(arita.cards.some(i => cat.list[i].setId === "sv8"), "Surging Sparks credits come from TCGdex");
assert.deepStrictEqual(K.splitCredits("Ryuta Kusumi, CR CG gangs"), ["Ryuta Kusumi", "CR CG gangs"]);

// TCGdex ids for prices
assert.strictEqual(cat.byId.get("sv8-1").tdx, "sv08-001");
assert.strictEqual(cat.byId.get("base1-4").tdx, "base1-4");

// prices, ticks and totals
const coll = { kind: "set", key: "me5", secrets: false, checked: { "me5-2": 1, "me5-3": 0 }, hidden: { "me5-4": 1 }, finish: { "me5-5": "reverseHolofoil" } };
const prices = { "me5-1": { u: { normal: { m: 0.1 }, reverseHolofoil: { m: 0.4 } } }, "me5-2": { u: { holofoil: { m: 2 } } }, "me5-3": { e: { t: 10 } }, "me5-5": { u: { normal: { m: 0.1 }, reverseHolofoil: { m: 0.5 } } } };
const owned = new Map([["me5-1", { qty: 1 }], ["me5-3", { qty: 1 }]]);
const rows = K.rows(cat, coll, { prices, owned, fx: 1.1 });
const r = id => rows.find(x => x.c.id === id);
assert(!r("me5-4"), "hidden card left out");
assert(r("me5-1").have && r("me5-1").fromLab, "Poke Lab card ticked");
assert(r("me5-2").have, "ticked by hand");
assert(!r("me5-3").have, "unticked by hand beats Poke Lab");
assert.strictEqual(r("me5-1").value, 0.1);
assert.strictEqual(r("me5-5").value, 0.5, "chosen finish");
assert(Math.abs(r("me5-3").value - 11) < 1e-9, "Cardmarket euros to dollars");
const t = K.totals(rows);
assert.strictEqual(t.total, 83); assert.strictEqual(t.have, 2);
assert(Math.abs(t.cost - 11.5) < 1e-9); assert(Math.abs(t.haveValue - 2.1) < 1e-9);
assert.strictEqual(t.missingUnpriced, 79);
const lab = K.rows(cat, { ...coll, useLab: false }, { prices, owned, fx: 1.1 });
assert(!lab.find(x => x.c.id === "me5-1").have, "Poke Lab ticks can be turned off");
assert(/need 81 of 83/.test(K.wantList({ name: "Pitch Black" }, rows)));

// binders: an ordered list from a collection, no repeats, moves, pages, and ticks from other collections count
const src = { id: "s1", kind: "set", key: "me5", checked: { "me5-6": 1, "me5-7": 0 } };
const bnd = K.newBinder("Pitch Black binder", ["me5-6", "me5-7", "me5-8"], "Pitch Black");
assert(K.isBinder(bnd) && bnd.kind === "list" && bnd.about === "From Pitch Black");
assert.strictEqual(K.addToBinder(bnd, ["me5-8", "me5-9"]), 1, "no repeats");
assert.deepStrictEqual(bnd.ids, ["me5-6", "me5-7", "me5-8", "me5-9"]);
assert(K.moveInBinder(bnd, 3, 0)); assert.deepStrictEqual(bnd.ids, ["me5-9", "me5-6", "me5-7", "me5-8"]);
assert(!K.moveInBinder(bnd, 0, -5), "already first");
assert(K.moveInBinder(bnd, 0, 99)); assert.strictEqual(bnd.ids[3], "me5-9");
const also = K.tickedElsewhere([src, bnd], bnd);
assert(also.has("me5-6") && !also.has("me5-7"), "only ticks, not unticks, carry over");
const br = K.rows(cat, bnd, { prices: {}, owned: new Map(), also });
assert.deepStrictEqual(br.map(x => x.c.id), bnd.ids, "binder keeps its order");
assert(br[0].have && br[0].elsewhere, "ticked in the set collection counts in the binder");
bnd.checked["me5-6"] = 0;
assert(!K.rows(cat, bnd, { prices: {}, owned: new Map(), also })[0].have, "an untick in the binder wins");
const pg = K.binderPages(Array.from({ length: 20 }), 9);
assert.deepStrictEqual(pg.pages.map(x => x.length), [9, 9, 2]);
assert.strictEqual(K.binderPages([], 7).pocket, 9, "odd pocket counts fall back to 9");
assert.strictEqual(K.binderPages([], 4).pages.length, 1);
console.log("collect: all checks passed");
