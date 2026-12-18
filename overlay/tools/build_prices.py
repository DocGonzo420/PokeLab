#!/usr/bin/env python3
"""Builds the price file that Poke Lab Live keeps on the phone.

Sources (all free, no key):
  - TCGplayer prices for every English and Japanese Pokemon card and sealed
    product, from tcgcsv.com (a daily copy of TCGplayer's own price feed).
  - Cardmarket prices for English cards, from the Pokemon TCG API
    (pokemontcg.io), in euros.
  - The euro to dollar rate from Frankfurter (European Central Bank).
  - Simplified Chinese cards from a free weekly community list (CC0,
    github.com/zsjy947/PTCG-card-data), which names each card's English
    printing. No free source prices Chinese cards, so a Chinese row carries
    its English printing's prices, for reference. Printed set totals come
    from TCGdex.

Output: gzipped, tab-separated files. OUT gets English and Japanese only
(what the first app version reads); OUT2, when given, also gets the
Simplified Chinese rows. First line:
  #v <tab> <UTC build time> <tab> <EUR->USD rate> <tab> <tcgcsv last-updated>
Then one line per product:
  lang  productId  name  number  rarity  setAbbr  setName  kind(C|S)  prices  cardmarket  url  [ref]
lang:       EN, JP or CN (CN only in OUT2; its productId is 0)
ref:        CN rows only: the English printing as name|set|number, empty when unknown
prices:     subtype|market|low|mid;subtype|market|low|mid ...  (US dollars)
cardmarket: trend|avg7|avg30|low  (euros, English cards only)

Usage: python3 build_prices.py OUT.tsv.gz [OUT2.tsv.gz]
"""
import gzip, json, re, sys, time, urllib.parse, urllib.request
from datetime import datetime, timezone

UA = "PokeLabLive/1.0 (+https://github.com/DocGonzo420/PokeLab)"
TCGCSV = "https://tcgcsv.com/tcgplayer"


def get_json(url, tries=4, pause=0.12, timeout=60):
    last = None
    for i in range(tries):  # noqa: B007
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                data = json.load(r)
            time.sleep(pause)
            return data
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(2 + 3 * i)
    raise RuntimeError(f"{url}: {last}")


def get_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace").strip()


def clean(s):
    return re.sub(r"[\t\r\n]+", " ", str(s or "")).strip()


def money(v):
    if v is None:
        return ""
    try:
        return f"{float(v):.2f}".rstrip("0").rstrip(".")
    except (TypeError, ValueError):
        return ""


def norm_name(name):
    name = name.lower()
    name = re.sub(r"\s*\(.*?\)", "", name)          # TCGplayer adds "(Secret)" etc.
    name = re.sub(r"\s*-\s*\d+/\d+.*$", "", name)   # "Pikachu - 025/165"
    return re.sub(r"[^a-z0-9]+", "", name)


def num_key(number):
    parts = number.upper().replace(" ", "").split("/")
    out = []
    for p in parts:
        m = re.match(r"^([A-Z]*)(\d+)([A-Z]*)$", p)
        out.append(f"{m.group(1)}{int(m.group(2))}{m.group(3)}" if m else p)
    return "/".join(out)


def tcgplayer_rows():
    cats = get_json(f"{TCGCSV}/categories")["results"]
    wanted = {}
    for c in cats:
        n = (c.get("name") or "").strip().lower()
        if n == "pokemon":
            wanted[c["categoryId"]] = "EN"
        elif n in ("pokemon japan", "pokemon japanese"):
            wanted[c["categoryId"]] = "JP"
    if not wanted:
        wanted = {3: "EN", 85: "JP"}
    print("categories:", wanted, file=sys.stderr)
    rows = []
    for cat, lang in wanted.items():
        groups = get_json(f"{TCGCSV}/{cat}/groups")["results"]
        print(f"{lang}: {len(groups)} sets", file=sys.stderr)
        for g in groups:
            gid = g["groupId"]
            # Release year, for the app's graded estimates (older sets grade very differently).
            m = re.match(r"(\d{4})", str(g.get("publishedOn") or ""))
            year = m.group(1) if m else ""
            try:
                products = get_json(f"{TCGCSV}/{cat}/{gid}/products")["results"]
                prices = get_json(f"{TCGCSV}/{cat}/{gid}/prices")["results"]
            except Exception as e:  # noqa: BLE001
                print("skip set", g.get("name"), e, file=sys.stderr)
                continue
            by_pid = {}
            for p in prices:
                if p.get("marketPrice") is None and p.get("midPrice") is None and p.get("lowPrice") is None:
                    continue
                by_pid.setdefault(p["productId"], []).append(
                    f"{clean(p.get('subTypeName') or 'Normal')}|{money(p.get('marketPrice'))}|{money(p.get('lowPrice'))}|{money(p.get('midPrice'))}")
            for pr in products:
                ext = {e.get("name"): e.get("value") for e in pr.get("extendedData") or []}
                number = clean(ext.get("Number"))
                name = clean(pr.get("name"))
                if "code card" in name.lower():
                    continue
                pl = by_pid.get(pr["productId"])
                if not pl:
                    continue
                rows.append([lang, str(pr["productId"]), name, number, clean(ext.get("Rarity")),
                             clean(g.get("abbreviation")), clean(g.get("name")),
                             "C" if number else "S", ";".join(pl), "", clean(pr.get("url")), gid, year])
    return rows


def cardmarket_map(ptcgo):
    """English Cardmarket prices keyed by name|number/printedTotal.
    Also fills ptcgo: the set code printed on English cards (BLK, SVI ...) to the set's name."""
    out = {}
    page = 1
    total = None
    fails = 0
    base = "https://api.pokemontcg.io/v2/cards"
    while total is None or (page - 1) * 250 < total:
        q = urllib.parse.urlencode({"page": page, "pageSize": 250,
                                    "select": "name,number,set,cardmarket"})
        try:
            data = get_json(f"{base}?{q}", tries=5, pause=0.5, timeout=120)
            fails = 0
        except Exception as e:  # noqa: BLE001
            # This API is often slow; skip a page rather than lose the rest.
            print("cardmarket skipped page", page, e, file=sys.stderr)
            fails += 1
            if fails >= 4 or total is None:
                break
            page += 1
            continue
        total = data.get("totalCount") or 0
        for c in data.get("data") or []:
            st = c.get("set") or {}
            if st.get("ptcgoCode") and st.get("name"):
                ptcgo.setdefault(str(st["ptcgoCode"]).upper(), st["name"])
            cm = (c.get("cardmarket") or {}).get("prices") or {}
            if not cm:
                continue
            printed = (c.get("set") or {}).get("printedTotal")
            if not printed:
                continue
            key = norm_name(c.get("name", "")) + "|" + num_key(f"{c.get('number')}/{printed}")
            out[key] = "|".join(money(cm.get(k)) for k in ("trendPrice", "avg7", "avg30", "lowPrice"))
        page += 1
    print(f"cardmarket: {len(out)} cards", file=sys.stderr)
    return out


CN_BASE = "https://cdn.jsdelivr.net/gh/zsjy947/PTCG-card-data@master/data/"


def set_words(name):
    name = re.sub(r"^[A-Za-z]{1,6}\d*[a-z]?(\.\d+)?\s*:\s*", "", name or "")  # "SV10: Destined Rivals"
    return re.sub(r"[^a-z0-9]+", "", name.lower())


def chinese_rows(rows, ptcgo):
    """Simplified Chinese cards, each with its English printing's prices."""
    try:
        sets = get_json(CN_BASE + "sets_index.json", tries=3)
    except Exception as e:  # noqa: BLE001
        print("chinese list unavailable:", e, file=sys.stderr)
        return []
    printed = {}
    try:
        for s in get_json("https://api.tcgdex.net/v2/zh-cn/sets", tries=3) or []:
            off = ((s or {}).get("cardCount") or {}).get("official")
            if s.get("id") and off:
                printed[str(s["id"]).upper()] = int(off)
    except Exception as e:  # noqa: BLE001
        print("tcgdex zh-cn sets unavailable:", e, file=sys.stderr)
    # English cards by name and number, to find each Chinese card's English printing.
    en = {}
    for r in rows:
        if r[0] != "EN" or r[7] != "C" or not r[3]:
            continue
        local = num_key(r[3]).split("/")[0]
        en.setdefault(norm_name(r[2]) + "|" + local, []).append(r)
    out, seen, linked = [], set(), 0
    for s in sets or []:
        sid = str((s or {}).get("id") or "")
        if not sid or sid in seen or not re.match(r"^[A-Za-z0-9.\-]+$", sid) or not s.get("count"):
            continue
        seen.add(sid)
        code = clean(s.get("code") or sid)
        try:
            cards = get_json(CN_BASE + "cards/" + urllib.parse.quote(sid) + ".json", tries=3, pause=0.05)
        except Exception as e:  # noqa: BLE001
            print("skip chinese set", sid, e, file=sys.stderr)
            continue
        total = printed.get(code.upper())
        for c in cards or []:
            idx, name = clean(c.get("cardIndex")), clean(c.get("cardName"))
            if not idx or not name:
                continue
            number = f"{idx}/{total:03d}" if total and re.match(r"^\d+$", idx) else idx
            twin = None
            name_en, code_en, num_en = clean(c.get("nameEn")), clean(c.get("setCodeEn")).upper(), clean(c.get("cardIndexEn"))
            if name_en and num_en:
                cands = en.get(norm_name(name_en) + "|" + num_key(num_en + "/1").split("/")[0], [])
                want = set_words(ptcgo.get(code_en, ""))
                same_set = [r for r in cands if r[5].upper() == code_en or
                            (want and (want in set_words(r[6]) or set_words(r[6]) in want))]
                if same_set:
                    cands = same_set
                elif want:
                    cands = []  # the English set is known and none of these cards are in it
                # The plain printing over a variant like "(Master Ball Pattern)", then the newest set.
                cands = sorted(cands, key=lambda r: ("(" in r[2], -int(r[11])))
                twin = cands[0] if cands else None
            if twin:
                linked += 1
                out.append(["CN", "0", name, number, clean(c.get("rarity")), code, clean(s.get("name")), "C",
                            twin[8], twin[9], twin[10], f"{twin[2]}|{twin[6]}|{twin[3]}", twin[12]])
            else:
                ref = f"{name_en}||{code_en} {num_en}".strip() if name_en else ""
                out.append(["CN", "0", name, number, clean(c.get("rarity")), code, clean(s.get("name")), "C",
                            "", "", "", ref])
    print(f"chinese: {len(out)} cards in {len(seen)} sets, {linked} linked to an English price", file=sys.stderr)
    return out


def write(path, header, rows):
    with gzip.open(path, "wt", encoding="utf-8", compresslevel=9) as f:
        f.write(header)
        for r in rows:
            f.write("\t".join(r) + "\n")
    print(f"wrote {len(rows)} products to {path}", file=sys.stderr)


def main():
    out_path = sys.argv[1]
    out2 = sys.argv[2] if len(sys.argv) > 2 else None
    try:
        stamp = get_text("https://tcgcsv.com/last-updated.txt")
    except Exception:  # noqa: BLE001
        stamp = ""
    rows = tcgplayer_rows()
    if len(rows) < 5000:
        sys.exit(f"only {len(rows)} products; not publishing")
    print(f"release year known for {sum(1 for r in rows if r[12])} of {len(rows)} products", file=sys.stderr)
    ptcgo = {}
    cm = cardmarket_map(ptcgo)
    hits = 0
    for r in rows:
        if r[0] == "EN" and r[7] == "C":
            v = cm.get(norm_name(r[2]) + "|" + num_key(r[3]))
            if v:
                r[9] = v
                hits += 1
    print(f"cardmarket matched {hits}", file=sys.stderr)
    try:
        fx = get_json("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD")["rates"]["USD"]
    except Exception:  # noqa: BLE001
        fx = 1.08
    built = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    header = f"#v\t{built}\t{fx}\t{stamp}\n"
    cn = chinese_rows(rows, ptcgo) if out2 else []
    base = [r[:11] for r in rows]
    write(out_path, header, base)
    if out2:
        # Version 2 adds column 12, the ref for Chinese cards, and column 13, the set's release year.
        write(out2, header, [r[:11] + ["", r[12]] for r in rows] + cn)


if __name__ == "__main__":
    main()
