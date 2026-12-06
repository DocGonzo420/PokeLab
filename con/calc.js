/* Con Mode math: blends price sources into one value and turns it into con numbers.
   Pure functions only (no page code), so they can be checked outside the browser. */
(function (root) {
  "use strict";

  /* how much each kind of source counts in the blend. Sold prices and the main market
     numbers count most; asking prices and the euro market count less. */
  const WEIGHTS = {
    ebay: 1.5,        // eBay sold, typed in by you
    pc: 1.25,         // PriceCharting, typed in by you
    tcgMarket: 1.25,  // TCGplayer market (recent sales)
    other: 1,         // anything else you type in
    cmTrend: 0.75,    // Cardmarket trend, euros counted in dollars
    cmAvg7: 0.5,      // Cardmarket 7-day average
    ptcgMarket: 0.5,  // TCGplayer market again, through pokemontcg.io (same data, a little older)
    tcgMid: 0.4,      // TCGplayer mid listing
    lab: 0.5          // the price Poke Lab saved for your card
  };

  const COND = { NM: 1, LP: 0.85, MP: 0.7, HP: 0.5, DMG: 0.35 };

  const DEFAULTS = {
    askPct: 100,      // what you ask a player for, % of value
    floorPct: 85,     // the least you'd take from a player
    cashLo: 60, cashHi: 70,     // what vendors usually pay in cash
    creditLo: 75, creditHi: 85, // what vendors usually give in trade credit
    buyPct: 85,       // the most you'd pay when buying
    buyTarget: 75,    // your opening offer when buying
    give: 35,         // how far a counter moves toward their number, %
    cond: { ...COND }
  };

  const num = v => (typeof v === "number" && isFinite(v) && v > 0 ? v : null);

  /* round to a price people say out loud: $1 under $20, $5 under $200, $10 under $1,000, $25 above */
  function roundPrice(v, dir) {
    if (!num(v)) return 0;
    const step = v < 20 ? 1 : v < 200 ? 5 : v < 1000 ? 10 : 25;
    const f = dir === "up" ? Math.ceil : dir === "down" ? Math.floor : Math.round;
    return Math.max(step === 1 ? 1 : step, f(v / step) * step);
  }

  /* sources: [{ key, kind, value, on }] -> blended value and how much the sources agree */
  function blend(sources) {
    const used = (sources || []).filter(s => s && s.on !== false && num(s.value));
    if (!used.length) return null;
    let w = 0, t = 0;
    for (const s of used) { const k = WEIGHTS[s.kind] != null ? WEIGHTS[s.kind] : 1; w += k; t += k * s.value; }
    const value = t / w;
    const vals = used.map(s => s.value).sort((a, b) => a - b);
    const lo = vals[0], hi = vals[vals.length - 1];
    const mid = vals.length % 2 ? vals[(vals.length - 1) / 2] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2;
    const spread = value ? (hi - lo) / value : 0;
    const confidence = used.length === 1 ? "low" : spread <= 0.15 ? "high" : spread <= 0.35 ? "medium" : "low";
    return { value, lo, hi, median: mid, spread, count: used.length, confidence };
  }

  /* momentum from Cardmarket's 1, 7 and 30 day averages: positive = rising */
  function momentum(avg1, avg7, avg30) {
    const a1 = num(avg1), a7 = num(avg7), a30 = num(avg30);
    if (!a30 || (!a7 && !a1)) return null;
    const short = a7 && a1 ? (a7 * 2 + a1) / 3 : (a7 || a1);
    return (short - a30) / a30;
  }

  /* a hype estimate for the next few weeks: today's value moved by the recent trend (capped at
     30% either way) and by your own hype setting. Not a forecast. */
  function speculative(value, mom, hype) {
    if (!num(value)) return null;
    const m = Math.max(-0.3, Math.min(0.3, mom || 0));
    const h = Math.max(-0.5, Math.min(0.5, (hype || 0) / 100));
    const mid = value * (1 + m + h);
    const width = 0.1 + Math.abs(m) * 0.5;
    return { value: mid, lo: mid * (1 - width), hi: mid * (1 + width), move: m + h };
  }

  /* the con ladder for one value */
  function ladder(value, s) {
    s = { ...DEFAULTS, ...(s || {}) };
    if (!num(value)) return null;
    return {
      ask: value * s.askPct / 100,
      floor: value * s.floorPct / 100,
      cash: [value * s.cashLo / 100, value * s.cashHi / 100],
      credit: [value * s.creditLo / 100, value * s.creditHi / 100],
      buyMax: value * s.buyPct / 100,
      buyTarget: value * s.buyTarget / 100
    };
  }

  /* judge an offer and suggest counters.
     mode: "sell" (a player is buying yours), "buy" (you're buying theirs),
           "cash" (vendor buying for cash), "credit" (vendor trade credit) */
  function judge(mode, offer, value, s) {
    s = { ...DEFAULTS, ...(s || {}) };
    const o = num(offer), v = num(value);
    if (!o || !v) return null;
    const pct = o / v * 100;
    const give = s.give / 100;
    let verdict, tone, counter, middle, walk, take = false, note;

    if (mode === "buy") {
      const target = v * s.buyTarget / 100, max = v * s.buyPct / 100;
      walk = max; middle = (o + target) / 2;
      if (o <= target) { verdict = "Good buy"; tone = "good"; take = true; counter = o; note = "At or under your opening number. Take it."; }
      else if (o <= max) { verdict = "Fair"; tone = "ok"; counter = Math.max(target, o - (o - target) * (1 - give)); note = "Inside your limit. Ask for a little off, or take it."; }
      else if (pct <= 100) { verdict = "Pricey"; tone = "warn"; counter = target + (max - target) * give; note = "Over your limit but not over market."; }
      else { verdict = "Over market"; tone = "bad"; counter = target + (max - target) * give; note = "They want more than the card sells for."; }
      return { pct, verdict, tone, take, note, counter: roundPrice(counter, "down"), middle: roundPrice(middle), walk: roundPrice(walk, "down"), mode };
    }

    const rng = mode === "cash" ? [s.cashLo, s.cashHi] : mode === "credit" ? [s.creditLo, s.creditHi] : [s.floorPct, s.askPct];
    const goal = v * rng[1] / 100, floor = v * rng[0] / 100;
    walk = floor; middle = (o + goal) / 2;
    if (o >= goal) { verdict = mode === "sell" ? "Take it" : "Great offer"; tone = "good"; take = true; counter = o; note = mode === "sell" ? "At or over your asking price." : "Above what vendors usually pay."; }
    else if (o >= floor) { verdict = "Fair"; tone = "ok"; counter = o + (goal - o) * (1 - give); note = mode === "sell" ? "Above your walk-away. Counter once, then take it." : "Normal for a vendor. Ask for a bit more."; }
    else if (o >= floor * 0.85) { verdict = "Low"; tone = "warn"; counter = goal - (goal - floor) * give; note = "Under your walk-away. Counter, and be ready to leave."; }
    else { verdict = "Lowball"; tone = "bad"; counter = goal; note = "Far under. Counter at your number or walk."; }
    return { pct, verdict, tone, take, note, counter: roundPrice(counter, "up"), middle: roundPrice(middle, "up"), walk: roundPrice(walk, "up"), mode };
  }

  /* trade totals. items: [{ value, qty }], pct: how each side is counted (100 = market) */
  function trade(mine, theirs, opt) {
    opt = { minePct: 100, theirsPct: 100, theyAdd: 0, iAdd: 0, ...(opt || {}) };
    const sum = (list, p) => (list || []).reduce((t, i) => t + (num(i.value) || 0) * (i.qty || 1), 0) * p / 100;
    const give = sum(mine, opt.minePct) + (num(opt.iAdd) || 0);
    const get = sum(theirs, opt.theirsPct) + (num(opt.theyAdd) || 0);
    const diff = get - give;
    const ratio = give ? get / give * 100 : null;
    let verdict, tone;
    if (!give || !get) { verdict = "Add cards to both sides"; tone = "ok"; }
    else if (ratio >= 105) { verdict = "In your favor"; tone = "good"; }
    else if (ratio >= 95) { verdict = "Even trade"; tone = "good"; }
    else if (ratio >= 85) { verdict = "Slightly against you"; tone = "warn"; }
    else { verdict = "Against you"; tone = "bad"; }
    return { give, get, diff, ratio, verdict, tone, balance: Math.abs(diff) < 0.5 ? 0 : roundPrice(Math.abs(diff), diff < 0 ? "up" : "down"), whoAdds: diff < 0 ? "they" : "you" };
  }

  root.ConCalc = { WEIGHTS, COND, DEFAULTS, roundPrice, blend, momentum, speculative, ladder, judge, trade };
  if (typeof module !== "undefined" && module.exports) module.exports = root.ConCalc;
})(typeof window !== "undefined" ? window : globalThis);
