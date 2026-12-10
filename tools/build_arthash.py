#!/usr/bin/env python3
"""Build arthash.bin: a small picture fingerprint of every English card, so the camera scanner can
recognise a card from its artwork when it can't read the collector number.

For each catalogue card the picture is shrunk to two 32 x 32 grey squares (the whole card, and the
artwork window near the top), each is turned into its lowest frequencies with a cosine transform, and
every frequency is kept as one bit: above or below the middle value. Pictures that look alike get
fingerprints that differ in few bits. index.html does exactly the same sums on the camera picture.

Run by .github/workflows/arthash.yml, which caches the fingerprints between runs so only new cards
are downloaded. With --test N it also bends, blurs, tints and squashes N cards the way a phone camera
would and reports how often the right card comes out on top (tools/arthash-report.md).

  python3 tools/build_arthash.py --cards cards.json --out arthash.bin --cache .arthash-cache --test 800
"""
import argparse, hashlib, io, json, os, random, struct, sys, time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# ---- the picture sums (index.html's artDescriptor does the same) ----
ART = (0.08, 0.10, 0.92, 0.55)    # artwork window: left, top, right, bottom, as fractions of the card
N = 32                            # grey square size before the cosine transform
K = 12                            # lowest K x K frequencies are kept (the hash uses fewer of them)


def area_weights(n_src, lo, hi, n_out):
    """matrix (n_out x n_src) that averages source pixels lo..hi (fractional) into n_out equal cells"""
    m = np.zeros((n_out, n_src))
    step = (hi - lo) / n_out
    for i in range(n_out):
        a, b = lo + i * step, lo + (i + 1) * step
        j0, j1 = int(np.floor(a)), int(np.ceil(b))
        for j in range(max(0, j0), min(n_src, j1)):
            ov = min(b, j + 1) - max(a, j)
            if ov > 0:
                m[i, j] = ov
        s = m[i].sum()
        if s > 0:
            m[i] /= s
    return m


def grey(rgb):
    rgb = rgb.astype(np.float64)
    return 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]


def square(g, box):
    """average the box (fractions of the picture) of grey picture g into an N x N square"""
    h, w = g.shape
    wy = area_weights(h, box[1] * h, box[3] * h, N)
    wx = area_weights(w, box[0] * w, box[2] * w, N)
    return wy @ g @ wx.T


_D = np.array([[np.cos((2 * x + 1) * u * np.pi / (2 * N)) for x in range(N)] for u in range(K)])


def low_freq(sq):
    return _D @ sq @ _D.T          # K x K, [vertical freq][horizontal freq]


def coefs(rgb):
    """the two K x K frequency blocks of one card picture (float32, shape 2 x K x K)"""
    g = grey(rgb)
    return np.stack([low_freq(square(g, (0, 0, 1, 1))), low_freq(square(g, ART))]).astype(np.float32)


def bits_of(block, k):
    """k x k lowest frequencies minus the constant one, each above or below their median"""
    v = block[:k, :k].reshape(-1)[1:]
    return (v > np.median(v)).astype(np.uint8)


def pack(bits):
    """bits -> little-endian uint32 words, bit i in word i // 32 at position i % 32"""
    words = []
    for w in range(0, len(bits), 32):
        x = 0
        for i, b in enumerate(bits[w:w + 32]):
            if b:
                x |= 1 << i
        words.append(x)
    return words


# The hash that ships: whole card 11x11 (120 bits) + artwork 11x11 (120 bits), each padded to 4 words.
SHIP_K = 11
WORDS = 8


def ship_words(c):
    a = list(bits_of(c[0], SHIP_K)) + [0] * 8
    b = list(bits_of(c[1], SHIP_K)) + [0] * 8
    return pack(a) + pack(b)


def fnv1a(s):
    h = 0x811C9DC5
    for ch in s.encode("utf-8"):
        h ^= ch
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


# ---- catalogue ----
def load_cards(path):
    d = json.load(open(path, encoding="utf-8"))
    sets = d["sets"]
    out = []
    for r in d["cards"]:
        s = sets[r[0]]
        cid = r[5] or f"{s[0]}-{r[1]}"
        im = r[6]
        if im == 0:
            url = f"https://images.pokemontcg.io/{s[0]}/{r[1]}.png"
        elif im == 1:
            url = f"https://images.scrydex.com/pokemon/{cid}/small"
        else:
            url = str(im)
        out.append({"id": cid, "name": r[2], "set": s[1], "url": url})
    return out


def fetch(url, tries=4):
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "PokeLab-arthash/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            if getattr(e, "code", 0) == 404:
                return None
            time.sleep(1.5 * (t + 1))
    return None


def to_rgb(data):
    im = Image.open(io.BytesIO(data))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    return im.convert("RGB")


# ---- camera-like damage, for the accuracy report ----
BACKS = [(40, 30, 25), (200, 200, 195), (20, 20, 22), (120, 80, 50), (235, 235, 240)]


def damage(im, rnd, level, loose=False):
    """what the scanner might hand over: a flattened card that's a little off, blurred, tinted, glary"""
    W, H = 630, 880
    jit = {"mild": 0.012, "medium": 0.025, "hard": 0.04}[level]
    src = im.resize((W, H), Image.BILINEAR)
    if loose:
        # no outline found: the plain frame takes in some table round the card
        pad = rnd.uniform(0.03, 0.08)
        canvas = Image.new("RGB", (int(W * (1 + 2 * pad)), int(H * (1 + 2 * pad))), rnd.choice(BACKS))
        canvas.paste(src, (int(W * pad), int(H * pad)))
        src = canvas.resize((W, H), Image.BILINEAR)
    # corners found a bit wrong -> the flattened card is slightly skewed/shifted/scaled
    q = []
    for (x, y) in [(0, 0), (W, 0), (W, H), (0, H)]:
        q += [x + rnd.uniform(-jit, jit) * W, y + rnd.uniform(-jit, jit) * H]
    # PIL's QUAD maps the output rectangle to the source quad (upper-left, lower-left, lower-right, upper-right)
    out = src.transform((W, H), Image.QUAD, (q[0], q[1], q[6], q[7], q[4], q[5], q[2], q[3]), Image.BILINEAR, fillcolor=rnd.choice(BACKS))
    a = np.asarray(out).astype(np.float64)
    strength = {"mild": 0.5, "medium": 1.0, "hard": 1.6}[level]
    # light: brightness, contrast, colour cast, a soft shadow from one side
    a = (a - 128) * rnd.uniform(1 - 0.2 * strength, 1 + 0.12 * strength) + 128 + rnd.uniform(-25, 25) * strength
    a *= np.array([rnd.uniform(1 - 0.08 * strength, 1 + 0.08 * strength) for _ in range(3)])
    yy, xx = np.mgrid[0:H, 0:W]
    ang = rnd.uniform(0, 2 * np.pi)
    ramp = ((xx / W - 0.5) * np.cos(ang) + (yy / H - 0.5) * np.sin(ang))
    a *= (1 + ramp[..., None] * 0.35 * strength)
    # glare on the sleeve or foil
    if level != "mild" or rnd.random() < 0.3:
        cx, cy, r = rnd.uniform(0.2, 0.8) * W, rnd.uniform(0.15, 0.85) * H, rnd.uniform(0.08, 0.25) * W
        g = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r)))
        a = a * (1 - g[..., None] * 0.55 * strength / 1.6) + 255 * g[..., None] * 0.55 * strength / 1.6
    a = np.clip(a, 0, 255)
    a += np.asarray(np.random.default_rng(rnd.randrange(1 << 30)).normal(0, 2 + 3 * strength, a.shape))
    out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    out = out.filter(ImageFilter.GaussianBlur(rnd.uniform(0.3, 1.2) * (1 + strength)))
    buf = io.BytesIO()
    out.save(buf, "JPEG", quality=rnd.randint(55, 85))
    return to_rgb(buf.getvalue())


def popcount_rows(x):
    return np.bitwise_count(x).sum(axis=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cards", default="cards.json")
    ap.add_argument("--out", default="arthash.bin")
    ap.add_argument("--cache", default=".arthash-cache")
    ap.add_argument("--test", type=int, default=0)
    ap.add_argument("--report", default="tools/arthash-report.md")
    ap.add_argument("--workers", type=int, default=32)
    a = ap.parse_args()

    cards = load_cards(a.cards)
    os.makedirs(os.path.join(a.cache, "sample"), exist_ok=True)
    cpath = os.path.join(a.cache, "coefs.npz")
    have = {}
    if os.path.exists(cpath):
        z = np.load(cpath, allow_pickle=False)
        zk, zc = z["keys"], z["coefs"]      # read each array once (every z[...] reads the file again)
        for i, k in enumerate(zk):
            have[str(k)] = zc[i]
    rnd = random.Random(7)
    sample_ids = set(c["id"] for c in rnd.sample(cards, min(a.test, len(cards)))) if a.test else set()

    def samp_path(cid):
        return os.path.join(a.cache, "sample", hashlib.sha1(cid.encode()).hexdigest() + ".img")

    todo = [c for c in cards if c["url"] + "|" + c["id"] not in have or (c["id"] in sample_ids and not os.path.exists(samp_path(c["id"])))]
    print(f"{len(cards)} cards, {len(have)} cached, {len(todo)} to download", flush=True)
    failed = []

    def work(c):
        data = fetch(c["url"])
        if data is None:
            return c, None
        try:
            rgb = np.asarray(to_rgb(data))
        except Exception:  # noqa: BLE001
            return c, None
        if c["id"] in sample_ids:
            with open(samp_path(c["id"]), "wb") as f:
                f.write(data)
        return c, coefs(rgb)

    t0 = time.time()
    with ThreadPoolExecutor(a.workers) as ex:
        for n, (c, co) in enumerate(ex.map(work, todo), 1):
            if co is None:
                failed.append(c)
            else:
                have[c["url"] + "|" + c["id"]] = co
            if n % 1000 == 0:
                print(f"  {n}/{len(todo)} in {time.time() - t0:.0f}s", flush=True)
    keys = [c["url"] + "|" + c["id"] for c in cards if c["url"] + "|" + c["id"] in have]
    np.savez(cpath, keys=np.array(keys), coefs=np.stack([have[k] for k in keys]) if keys else np.zeros((0, 2, K, K), np.float32))
    print(f"failed: {len(failed)}", [c['url'] for c in failed[:10]], flush=True)

    # ---- write arthash.bin ----
    blob = bytearray(b"PLAH" + struct.pack("<BBHI", 1, WORDS, 0, len(cards)))
    missing = 0
    for c in cards:
        co = have.get(c["url"] + "|" + c["id"])
        w = ship_words(co) if co is not None else [0] * WORDS
        if co is None:
            missing += 1
        blob += struct.pack("<I", fnv1a(c["id"])) + struct.pack(f"<{WORDS}I", *w)
    open(a.out, "wb").write(blob)
    print(f"wrote {a.out}: {len(blob)} bytes, {missing} cards without a picture", flush=True)

    if a.test:
        report(a, cards, have, sample_ids, samp_path, missing)


def report(a, cards, have, sample_ids, samp_path, missing):
    idx = [i for i, c in enumerate(cards) if c["url"] + "|" + c["id"] in have]
    C = np.stack([have[cards[i]["url"] + "|" + cards[i]["id"]] for i in idx])     # n x 2 x K x K
    pos = {cards[i]["id"]: j for j, i in enumerate(idx)}

    def variant_bits(co, kf, ka):
        parts = []
        if kf:
            parts.append(bits_of(co[0], kf))
        if ka:
            parts.append(bits_of(co[1], ka))
        return np.packbits(np.concatenate(parts))

    VARIANTS = {"card8+art8": (8, 8), "art8 only": (0, 8), "card8+art11": (8, 11), "card11+art11 (ships)": (11, 11), "card12+art12": (12, 12)}
    tables = {v: np.stack([variant_bits(co, *kk) for co in C]) for v, kk in VARIANTS.items()}
    # the same picture in two sets (reprints) counts as right: same art, same exact fingerprint
    ship = tables["card11+art11 (ships)"]
    names_of = np.array([cards[i]["name"] for i in idx])
    rnd = random.Random(11)
    scen = [("mild", False), ("medium", False), ("hard", False), ("medium", True)]
    res = {v: {s: [] for s in scen} for v in VARIANTS}
    true_d, imp_d, gap = {s: [] for s in scen}, {s: [] for s in scen}, {s: [] for s in scen}
    flipped = []
    ids = sorted(sample_ids)
    for cid in ids:
        if cid not in pos or not os.path.exists(samp_path(cid)):
            continue
        j = pos[cid]
        # the same picture: identical fingerprint, or a reprint of it (same name, scanned a little differently)
        clean = popcount_rows(np.bitwise_xor(ship, ship[j]))
        same = (clean == 0) | ((names_of == names_of[j]) & (clean <= 24))
        im = to_rgb(open(samp_path(cid), "rb").read())
        for s in scen:
            d = damage(im, rnd, s[0], s[1])
            co = coefs(np.asarray(d))
            for v, kk in VARIANTS.items():
                q = variant_bits(co, *kk)
                dist = popcount_rows(np.bitwise_xor(tables[v], q))
                order = np.argsort(dist, kind="stable")
                rank = next(r for r, o in enumerate(order) if same[o])
                res[v][s].append(rank)
                if v == "card11+art11 (ships)":
                    td = dist[same].min()
                    oth = dist[~same]
                    true_d[s].append(int(td))
                    imp_d[s].append(int(oth.min()))
            # upside down card, read upright: should look far from the right card
        d = im.rotate(180)
        q = variant_bits(coefs(np.asarray(d)), 11, 11)
        flipped.append(int(popcount_rows(np.bitwise_xor(ship[j:j + 1], q))[0]))

    def pct(xs, p):
        return int(np.percentile(xs, p)) if xs else -1

    names = {("mild", False): "slight", ("medium", False): "medium", ("hard", False): "heavy", ("medium", True): "medium, no outline"}
    L = ["# Artwork matching accuracy", "",
         f"Built from {len(idx)} of {len(cards)} catalogue pictures ({missing} couldn't be downloaded).",
         f"Each test card was damaged the way a phone camera might (off corners, blur, tint, glare, JPEG) and matched against all {len(idx)} cards by picture alone, without the name or number.",
         "", "| Fingerprint | " + " | ".join(f"{names[s]}: top 1 / top 5" for s in scen) + " |",
         "|---|" + "---|" * len(scen)]
    for v in VARIANTS:
        row = []
        for s in scen:
            r = np.array(res[v][s])
            row.append(f"{(r == 0).mean() * 100:.1f}% / {(r < 5).mean() * 100:.1f}%" if len(r) else "-")
        L.append(f"| {v} | " + " | ".join(row) + " |")
    L += ["", f"Tested on {len(res['art8 only'][scen[0]])} cards.", "",
          "Bits apart (of 240) for the shipped fingerprint, 10th / 50th / 90th percentile:", "",
          "| Damage | right card | closest wrong card |", "|---|---|---|"]
    for s in scen:
        L.append(f"| {names[s]} | {pct(true_d[s], 10)} / {pct(true_d[s], 50)} / {pct(true_d[s], 90)} | {pct(imp_d[s], 10)} / {pct(imp_d[s], 50)} / {pct(imp_d[s], 90)} |")
    L += ["", f"Upside-down card read upright, bits from the right card: {pct(flipped, 10)} / {pct(flipped, 50)} / {pct(flipped, 90)}", ""]
    # thresholds the app uses: how often a confident call is wrong
    L += ["Confident calls (shipped fingerprint) at a given cut-off: share of test reads called, and share of those that were wrong.", "",
          "| best within | lead over next | called | wrong |", "|---|---|---|---|"]
    allt = [(t, i) for s in scen for t, i in zip(true_d[s], imp_d[s])]
    for cut in (44, 52, 60, 68):
        for lead in (12, 18, 24):
            called = wrong = 0
            for t, i in allt:
                best, second = min(t, i), max(t, i)
                if best <= cut and second - best >= lead:
                    called += 1
                    wrong += i < t
            L.append(f"| {cut} | {lead} | {called / max(1, len(allt)) * 100:.1f}% | {wrong / max(1, called) * 100:.2f}% |")
    os.makedirs(os.path.dirname(a.report) or ".", exist_ok=True)
    open(a.report, "w").write("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    sys.exit(main())
