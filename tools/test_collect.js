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
// grid page sizes, swaps, gaps
assert.deepStrictEqual([K.binderGrid({ pocket: 12 }).cols, K.binderGrid({ pocket: 12 }).rows], [4, 3], "older 12-pocket binders read as 4 by 3");
assert.strictEqual(K.binderGrid({ cols: 4, rows: 4 }).per, 16);
assert.strictEqual(K.binderGrid({ cols: 9, rows: 2 }).per, 9, "out of range falls back to 3 by 3");
const gb = K.newBinder("g", ["a", "b", "c", "d", "e"]); gb.cols = 2; gb.rows = 2;
let L = K.binderLayout(gb); assert.strictEqual(L.pages, 2); assert.strictEqual(L.slots.length, 8); assert.strictEqual(L.slots[5], null);
assert(K.swapSlots(gb, 0, 6)); assert.deepStrictEqual(gb.ids, [null, "b", "c", "d", "e", null, "a"], "a card onto an empty pocket moves there");
assert(K.swapSlots(gb, 1, 4)); assert.deepStrictEqual(gb.ids.slice(0, 5), [null, "e", "c", "d", "b"], "two cards swap");
assert(!K.swapSlots(gb, 5, 7), "two empty pockets: nothing to do");
assert.strictEqual(gb.ids.length, 7, "trailing empties trimmed");
assert.strictEqual(K.gapCount(gb), 2);
assert.strictEqual(K.addToBinder(gb, ["f"]), 1); assert.strictEqual(gb.ids[7], "f", "new cards go after the last card");
assert.strictEqual(K.emptySlot(gb, "c"), 2); assert.strictEqual(gb.ids[2], null);
assert.deepStrictEqual(K.rows(cat, { kind: "list", ids: ["me5-1", null, "me5-2"] }, {}).map(x => x.c.id), ["me5-1", "me5-2"], "empty pockets aren't cards");
assert.strictEqual(K.closeGaps(gb), 3); assert.deepStrictEqual(gb.ids, ["e", "d", "b", "a", "f"]);
gb.minPages = 3; assert.strictEqual(K.binderLayout(gb).pages, 3, "blank pages you added stay");
// the Art Gallery's links: what you have, and adding cards to a list or binder
const hv = K.haveMap(new Map([["me5-1", { qty: 2 }]]), [{ name: "Set A", checked: { "me5-1": 1, "me5-2": 1, "me5-3": 0 } }]);
assert.deepStrictEqual(hv.get("me5-1"), { lab: true, qty: 2 }, "Poke Lab count wins");
assert.deepStrictEqual(hv.get("me5-2"), { coll: "Set A" }); assert(!hv.has("me5-3"), "an untick isn't having it");
assert.strictEqual(K.haveMap(null, []).size, 0);
const pl = { kind: "list", ids: ["me5-1"], hidden: { "me5-2": 1 } };
assert.strictEqual(K.addToList(pl, ["me5-1", "me5-2", "me5-3"]), 2); assert.deepStrictEqual(pl.ids, ["me5-1", "me5-2", "me5-3"]);
assert(!pl.hidden["me5-2"], "a hidden card you add again shows again");
const gb2 = K.newBinder("b", []); gb2.ids = ["x", null, "y", null]; assert.strictEqual(K.addToList(gb2, ["z", "x"]), 1); assert.deepStrictEqual(gb2.ids, ["x", null, "y", "z"], "binders keep their gaps");
// share links: pack, squeeze into a link, unpack; nothing odd gets through
(async () => {
  const sb = K.newBinder("Blue <b>", []); sb.ids = ["me5-1", null, "me5-2"]; sb.cols = 4; sb.rows = 3; sb.minPages = 2; sb.star = true; sb.checked = { "me5-1": 1 }; sb.hidden = { "me5-9": 1 }; sb.finish = { "me5-2": "holofoil", "bad id!": "holofoil", "me5-1": "gold" };
  const packed = K.packShare(sb, ["me5-1"]);
  for (const t of [await K.encodeShare(packed), "j" + Buffer.from(JSON.stringify(packed)).toString("base64url")]) {
    assert(/^[zj][A-Za-z0-9_-]+$/.test(t), "link-safe");
    const u = K.unpackShare(await K.decodeShare(t), "new1");
    assert.deepStrictEqual(u.coll.ids, ["me5-1", null, "me5-2"], "keeps empty pockets");
    assert.deepStrictEqual([u.coll.binder, u.coll.cols, u.coll.rows, u.coll.minPages], [true, 4, 3, 2]);
    assert.deepStrictEqual(u.coll.finish, { "me5-2": "holofoil" }, "only real finishes on real ids");
    assert.deepStrictEqual(u.coll.checked, {}, "your ticks don't become theirs"); assert(!u.coll.star);
    assert.deepStrictEqual(u.have, ["me5-1"]); assert.strictEqual(u.coll.id, "new1"); assert.strictEqual(u.coll.name, "Blue <b>");
  }
  assert((await K.encodeShare(packed)).startsWith("z"), "squeezed where the browser can");
  const setLink = K.unpackShare(K.packShare({ kind: "set", key: "me5", name: "Pitch Black", secrets: false, series: "Mega Evolution" }), "s1");
  assert.deepStrictEqual([setLink.coll.kind, setLink.coll.key, setLink.coll.secrets, setLink.coll.series, setLink.coll.ids], ["set", "me5", false, "Mega Evolution", undefined]);
  assert.strictEqual(K.unpackShare({ v: 1, k: "set", n: "x" }, "a"), null, "a set needs its key");
  assert.strictEqual(K.unpackShare({ v: 2, k: "list" }, "a"), null);
  assert.strictEqual(K.unpackShare({ v: 1, k: "evil" }, "a"), null);
  const odd = K.unpackShare({ v: 1, k: "list", n: "  \u0007Hi  ", i: ["ok-1", "../x", 5, 0, "ok-2"] }, "a");
  assert.deepStrictEqual(odd.coll.ids, ["ok-1", "ok-2"], "bad ids dropped, no gaps outside binders"); assert.strictEqual(odd.coll.name, "Hi");
  assert.strictEqual(await K.decodeShare("zNOTVALID%%"), null); assert.strictEqual(await K.decodeShare("q123"), null); assert.strictEqual(await K.decodeShare(""), null);
  const big = K.newBinder("Big", []); big.ids = Array.from({ length: 300 }, (_, i) => "sv3pt5-" + (i + 1));
  const bt = await K.encodeShare(K.packShare(big, big.ids.slice(0, 150)));
  assert(bt.length < 2500, "a 300-card binder fits in a short link (" + bt.length + ")");
  console.log("collect: all checks passed");
})().catch(e => { console.error(e); process.exitCode = 1; });

