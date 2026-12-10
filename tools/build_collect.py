"""Build collect.json for the Collection Builder (collect/).

Adds what cards.json doesn't carry, in the same card order:
  a     illustrator credit per card (index into "artists", -1 if no source names one)
  t     TCGdex card id per card where it differs from the set's own rule (for prices)
  ts    per set: [TCGdex set id, zero-pad width of its card numbers] or 0 if TCGdex has no such set
  dex   every National Pokedex number for cards that show more than one Pokemon (tag teams)
  names Pokedex number -> plain Pokemon name, for picking a Pokemon

Usage: python3 tools/build_collect.py <pokemon-tcg-data> <tcgdex cards-database> cards.json collect.json
Illustrators come from pokemon-tcg-data first, then TCGdex's cards-database for cards it leaves blank
(most Scarlet & Violet and Mega Evolution sets)."""
import collections, glob, json, os, re, sys, unicodedata

ptcg, tdx, cards_path, out = sys.argv[1:5]
cat = json.load(open(cards_path))
S, C = cat["sets"], cat["cards"]

def norm(s):
    s = unicodedata.normalize("NFKD", s or "")
    return re.sub(r"[^a-z0-9]+", " ", "".join(ch for ch in s if not unicodedata.combining(ch)).lower()).strip()
def clean_artist(a):
    return re.sub(r"\s+", " ", a or "").strip()

# pokemon-tcg-data
P = {}
for f in glob.glob(os.path.join(ptcg, "cards", "en", "*.json")):
    for c in json.load(open(f)):
        P[c["id"]] = c

# TCGdex cards-database: English sets and their cards
T = {}  # tcgdex set id -> {"name", "abbr", "total", "cards": {localId: illustrator}}
for setfile in glob.glob(os.path.join(tdx, "data", "*", "*.ts")):
    src = open(setfile, encoding="utf-8").read()
    m = re.search(r'\bid:\s*"([^"]+)"', src); n = re.search(r'name:\s*\{[^}]*?\ben:\s*"([^"]+)"', src, re.S)
    if not m or not n: continue
    folder = setfile[:-3]
    if not os.path.isdir(folder): continue
    ab = re.search(r'official:\s*"([^"]+)"', src); tot = re.search(r'official:\s*(\d+)', src)
    cards = {}
    for cf in glob.glob(os.path.join(folder, "*.ts")):
        cs = open(cf, encoding="utf-8").read()
        if not re.search(r'name:\s*\{[^}]*?\ben:', cs, re.S): continue  # no English print
        il = re.search(r'illustrator:\s*"([^"]*)"', cs)
        cards[os.path.basename(cf)[:-3]] = clean_artist(il.group(1)) if il else ""
    T[m.group(1)] = {"name": n.group(1), "abbr": ab.group(1) if ab else "", "total": int(tot.group(1)) if tot else 0, "cards": cards}

by_name = collections.defaultdict(list)
for k, v in T.items(): by_name[norm(v["name"])].append(k)

# checked by hand: same cards and numbers under another name, or a set TCGdex numbers differently
ALIAS = {"svp": "svp"}
SKIP = {"me55c", "sve"}  # Classic Collection keeps the old card numbers; TCGdex numbers it 1 to 30

def find_tdx_set(s):
    sid, name, series, total, code = s[0], s[1], s[2], s[3], s[4]
    if sid in SKIP: return None
    if sid in ALIAS and ALIAS[sid] in T: return ALIAS[sid]
    cands = by_name.get(norm(name), [])
    if len(cands) > 1:
        better = [k for k in cands if code and T[k]["abbr"] == code] or [k for k in cands if total and T[k]["total"] == total]
        cands = better or cands
    if not cands:  # names differ a little (Base vs Base Set, SVP Black Star Promos): same code and size
        cands = [k for k, v in T.items() if code and v["abbr"] == code and total and v["total"] == total]
    if not cands:
        cands = [k for k, v in T.items() if norm(name) and (norm(name) in norm(v["name"]) or norm(v["name"]) in norm(name)) and norm(v["name"])
                 and (not total or not v["total"] or v["total"] == total)]
    return cands[0] if len(cands) == 1 else None

def strip0(x): return re.sub(r"^0+(?=\d)", "", x)
ts, set_map = [], []
for s in S:
    k = find_tdx_set(s)
    if not k: ts.append(0); set_map.append(None); continue
    ids = [i for i in T[k]["cards"] if i.isdigit()]
    width = max((len(i) for i in ids), default=0) if ids and all(len(i) == len(ids[0]) for i in ids) else 0
    ts.append([k, width]); set_map.append(k)

artists, a_idx = [], {}
A, TID = [], {}
filled = linked = 0
for i, r in enumerate(C):
    s = S[r[0]]; num = r[1]
    cid = r[5] or f"{s[0]}-{num}"
    art = clean_artist((P.get(cid) or {}).get("artist"))
    k = set_map[r[0]]
    local = None
    if k:
        tc = T[k]["cards"]
        if num in tc: local = num
        else:
            hits = [x for x in tc if strip0(x).upper() == strip0(num).upper()]
            local = hits[0] if hits else None
    if local is not None:
        linked += 1
        width = ts[r[0]][1]
        rule = num.zfill(width) if width and num.isdigit() else num
        if local != rule: TID[i] = f"{k}-{local}"
        if not art and T[k]["cards"].get(local):
            art = T[k]["cards"][local]; filled += 1
    if art:
        if art not in a_idx: a_idx[art] = len(artists); artists.append(art)
        A.append(a_idx[art])
    else: A.append(-1)

# Pokedex: all numbers per card, and a plain name per number (shortest single-Pokemon card name)
DEX, best = {}, {}
for i, r in enumerate(C):
    s = S[r[0]]; cid = r[5] or f"{s[0]}-{r[1]}"
    nums = (P.get(cid) or {}).get("nationalPokedexNumbers") or []
    if len(nums) > 1: DEX[i] = nums
    if len(nums) == 1:
        nm = r[2]
        if nums[0] not in best or len(nm) < len(best[nums[0]]) or (len(nm) == len(best[nums[0]]) and nm < best[nums[0]]): best[nums[0]] = nm

res = {"v": cat["v"], "artists": artists, "a": A, "ts": ts, "t": TID, "dex": DEX, "names": best}
json.dump(res, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
none = sum(1 for x in A if x < 0)
print(f"{len(C)} cards, {len(artists)} illustrator credits, {none} cards with no illustrator, {filled} filled from TCGdex")
print(f"TCGdex: {sum(1 for x in ts if x)} of {len(S)} sets linked, {linked} cards linked, {len(TID)} need their own id")
print("sets not on TCGdex:", [s[1] for s, x in zip(S, ts) if not x])
