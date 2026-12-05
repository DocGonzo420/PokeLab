#!/usr/bin/env python3
"""Builds the price file that Poke Lab Live keeps on the phone.

Sources (all free, no key):
  - TCGplayer prices for every English and Japanese Pokemon card and sealed
    product, from tcgcsv.com (a daily copy of TCGplayer's own price feed).
  - Cardmarket prices for English cards, from the Pokemon TCG API
    (pokemontcg.io), in euros.
  - The euro to dollar rate from Frankfurter (European Central Bank).

Output: one gzipped, tab-separated file. First line:
  #v <tab> <UTC build time> <tab> <EUR->USD rate> <tab> <tcgcsv last-updated>
Then one line per product:
  lang  productId  name  number  rarity  setAbbr  setName  kind(C|S)  prices  cardmarket  url
prices:     subtype|market|low|mid;subtype|market|low|mid ...  (US dollars)
cardmarket: trend|avg7|avg30|low  (euros, English cards only)

Usage: python3 build_prices.py OUT.tsv.gz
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
                             "C" if number else "S", ";".join(pl), "", clean(pr.get("url"))])
    return rows


def cardmarket_map():
    """English Cardmarket prices keyed by name|number/printedTotal."""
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


def main():
    out_path = sys.argv[1]
    try:
        stamp = get_text("https://tcgcsv.com/last-updated.txt")
    except Exception:  # noqa: BLE001
        stamp = ""
    rows = tcgplayer_rows()
    if len(rows) < 5000:
        sys.exit(f"only {len(rows)} products; not publishing")
    cm = cardmarket_map()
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
    with gzip.open(out_path, "wt", encoding="utf-8", compresslevel=9) as f:
        f.write(f"#v\t{built}\t{fx}\t{stamp}\n")
        for r in rows:
            f.write("\t".join(r) + "\n")
    print(f"wrote {len(rows)} products to {out_path}", file=sys.stderr)


if __name__ == "__main__":
    main()
