#!/usr/bin/env python3
"""Build the data behind the Art Gallery (art/): what each card's artwork looks like, and a price snapshot.

For every English catalogue card the picture is downloaded and:
  * its colours are measured: the share of red, orange, yellow, green, teal, blue, purple, pink, brown,
    dark, light and grey pixels in the artwork, and its three main colours (for matching a photo);
  * it is shown to CLIP (openai/clip-vit-base-patch32), a free picture-and-words model, which scores how
    well the artwork fits each theme in THEMES below (night sky, beach, cozy, watercolour...).
Full-art cards (illustration rares and the like) are read whole; other cards only through their artwork
window. Theme scores are a computer's guess at what a picture shows, so they are approximate.

Writes:
  art.json         themes with their cards (best fit first) and every card's three main colours
  art-emb.bin      every card's CLIP picture vector, shrunk to 128 numbers, for the idea generator
  art-vocab.json   about a thousand everyday words as CLIP vectors in the same 128 numbers, so typed
                   ideas can be matched to pictures on the phone without downloading the model
  art-model.json   the 512 -> 128 shrink, for the optional on-phone model (photo and any-word ideas)
  art-prices.json  each card's TCGplayer market price (usual finish) in cents, -1 when none
  tools/art-report.md  what was built, and the top cards of each theme by name, to sanity check

Run by .github/workflows/art.yml (needs the internet, torch and transformers):
  python3 tools/build_art.py --cards cards.json --extra collect.json --cache .art-cache
  python3 tools/build_art.py --cards cards.json --extra collect.json --prices-only
"""
import argparse, base64, hashlib, io, json, math, os, sys, time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image

MODEL = "openai/clip-vit-base-patch32"
DIM = 128                      # shrunk vector size shipped to the phone
ART = (0.08, 0.10, 0.92, 0.55)  # artwork window of a regular card: left, top, right, bottom
FULL = (0.05, 0.04, 0.95, 0.96)  # a full-art card, inside its border
FULL_ART = {"Illustration Rare", "Special Illustration Rare", "Trainer Gallery Rare Holo", "Rare Rainbow", "Rare Secret",
            "Rare Ultra", "Ultra Rare", "Shiny Ultra Rare", "Hyper Rare", "Mega Hyper Rare", "Black White Rare",
            "Rare Shiny GX", "MEGA_ATTACK_RARE"}

# ---- themes the pictures are scored against. id, group, name, how CLIP is asked about it ----
THEMES = [
    # settings
    ("ocean", "setting", "Under the sea", ["underwater in the ocean", "fish and bubbles deep under the sea"]),
    ("waves", "setting", "Ocean waves", ["big ocean waves", "the open sea from the water's surface"]),
    ("beach", "setting", "Beach days", ["a sandy beach by the sea", "seashells on the beach"]),
    ("lake", "setting", "Rivers and lakes", ["a calm lake", "a river flowing through the countryside"]),
    ("rain", "setting", "Rainy days", ["rain falling with puddles", "a rainy day with raindrops"]),
    ("storm", "setting", "Thunderstorms", ["a thunderstorm with lightning", "dark storm clouds"]),
    ("forest", "setting", "Deep forest", ["a forest of tall trees", "sunlight through the trees in a forest"]),
    ("jungle", "setting", "Jungle", ["a lush tropical jungle", "big green leaves in a rainforest"]),
    ("flowers", "setting", "Flower fields", ["a field full of flowers", "colorful blooming flowers"]),
    ("garden", "setting", "Gardens", ["a garden with plants and a fence", "a vegetable garden"]),
    ("meadow", "setting", "Grassy meadows", ["a grassy meadow under a blue sky", "rolling green hills"]),
    ("mountains", "setting", "Mountains and cliffs", ["mountains and rocky cliffs", "a mountain peak"]),
    ("snow", "setting", "Snow and ice", ["a snowy winter landscape", "ice and falling snow"]),
    ("desert", "setting", "Desert", ["a sandy desert with dunes", "a dry desert canyon"]),
    ("volcano", "setting", "Fire and lava", ["a volcano with flowing lava", "roaring flames and fire"]),
    ("cave", "setting", "Caves", ["a dark cave", "crystals inside a cave"]),
    ("night", "setting", "Starry night sky", ["a starry night sky", "stars twinkling at night"]),
    ("moon", "setting", "Moonlight", ["a full moon at night", "moonlight"]),
    ("sunset", "setting", "Sunsets", ["a sunset with an orange sky", "golden hour at dusk"]),
    ("sky", "setting", "Up in the clouds", ["flying high among the clouds", "a bright blue sky with clouds"]),
    ("space", "setting", "Outer space", ["outer space with planets and stars", "a galaxy in space"]),
    ("city", "setting", "City streets", ["a city street with buildings", "skyscrapers in a big city"]),
    ("town", "setting", "Small towns", ["a cozy small town street", "little houses in a village"]),
    ("home", "setting", "At home", ["inside a cozy house", "a bedroom with furniture"]),
    ("kitchen", "setting", "Kitchens and cafes", ["a kitchen with cooking", "a cafe with cakes and drinks"]),
    ("ruins", "setting", "Ancient ruins", ["ancient stone ruins", "an old temple in ruins"]),
    ("shrine", "setting", "Shrines and temples", ["a Japanese shrine with a torii gate", "a traditional Japanese temple"]),
    ("autumn", "setting", "Autumn leaves", ["autumn leaves in orange and red", "a fall forest"]),
    ("blossom", "setting", "Cherry blossoms", ["cherry blossom trees in bloom", "pink sakura petals"]),
    ("swamp", "setting", "Swamps and marshes", ["a murky swamp", "a marsh with reeds"]),
    ("library", "setting", "Books and libraries", ["a library full of books", "a stack of books"]),
    ("festival", "setting", "Festivals and lights", ["a festival with lanterns and lights", "fireworks in the sky"]),
    ("farm", "setting", "Farms and fields", ["a farm with crops", "a wheat field"]),
    ("lab", "setting", "Labs and machines", ["a science laboratory with machines", "computers and electronics"]),
    ("sea_cliff", "setting", "Lighthouses and harbors", ["a lighthouse by the sea", "boats in a harbor"]),
    # mood
    ("cozy", "mood", "Cozy", ["a cozy warm scene", "a snug comfortable moment"]),
    ("cute", "mood", "Cute", ["something very cute and adorable", "a cute little creature"]),
    ("calm", "mood", "Peaceful", ["a peaceful calm scene", "a quiet relaxing moment"]),
    ("action", "mood", "Action and battle", ["an intense battle with energy blasts", "a dramatic action pose"]),
    ("spooky", "mood", "Spooky", ["a spooky haunted scene", "ghosts in the dark"]),
    ("sleepy", "mood", "Sleepy", ["sleeping peacefully", "a sleepy creature napping"]),
    ("funny", "mood", "Funny and playful", ["a funny silly moment", "playing and having fun"]),
    ("mystic", "mood", "Mysterious", ["a mysterious magical scene", "glowing mystical light"]),
    ("cheer", "mood", "Bright and cheerful", ["a bright cheerful sunny scene", "a happy joyful moment"]),
    ("lonely", "mood", "Quiet and lonely", ["a lonely figure in a vast landscape", "a melancholy scene"]),
    ("majestic", "mood", "Majestic", ["a majestic powerful legendary creature", "an awe-inspiring epic view"]),
    # style
    ("watercolor", "style", "Watercolour", ["a watercolor painting", "soft watercolor washes"]),
    ("painterly", "style", "Painterly", ["an oil painting with brush strokes", "a painterly illustration"]),
    ("cartoon", "style", "Cartoon", ["a flat cartoon drawing", "a simple cartoon illustration"]),
    ("anime", "style", "Anime", ["anime style art", "a manga style drawing"]),
    ("realistic", "style", "Realistic", ["a realistic detailed painting", "a photorealistic wildlife scene"]),
    ("cg", "style", "3D render", ["a 3D computer graphics render", "a glossy 3D CGI model"]),
    ("pixel", "style", "Pixel art", ["pixel art", "retro 8-bit video game graphics"]),
    ("sketch", "style", "Pencil and ink", ["a pencil sketch", "ink line art drawing"]),
    ("collage", "style", "Paper and collage", ["a papercraft collage", "cut paper art"]),
    ("minimal", "style", "Minimal", ["a minimalist simple illustration with a plain background", "simple shapes and empty space"]),
    ("busy", "style", "Busy and detailed", ["a very detailed busy scene full of things", "a crowded scene with lots of small details"]),
    ("retro", "style", "Retro", ["a retro vintage illustration", "an old fashioned poster"]),
    # what's in the picture
    ("trainer", "scene", "With people", ["a person with their Pokemon", "a trainer and a Pokemon together"]),
    ("friends", "scene", "Pokémon together", ["a group of different Pokemon together", "several creatures playing together"]),
    ("eating", "scene", "Snack time", ["eating food", "a creature eating a snack"]),
    ("fruit", "scene", "Berries and fruit", ["berries and fruit", "apples and berries"]),
    ("swim", "scene", "Swimming", ["swimming in water", "splashing in the water"]),
    ("flying", "scene", "Flying", ["flying through the air", "wings spread in flight"]),
    ("portrait", "scene", "Close-up portraits", ["a close-up portrait of a face", "a big face looking at the viewer"]),
    ("tiny", "scene", "Tiny in a big world", ["a tiny creature in a huge landscape", "a small figure in a wide scene"]),
    ("reflection", "scene", "Reflections", ["a reflection in water", "a mirror reflection"]),
    ("bugs", "scene", "Bugs and insects", ["insects and bugs", "a beetle on a leaf"]),
    ("music", "scene", "Music", ["playing music", "musical instruments"]),
    ("toys", "scene", "Toys and games", ["toys and dolls", "playing a game"]),
    ("holiday", "scene", "Holidays", ["Christmas decorations and presents", "a Halloween pumpkin"]),
    ("umbrella", "scene", "Umbrellas", ["holding an umbrella", "an umbrella in the rain"]),
    ("bath", "scene", "Bath time", ["taking a bath with bubbles", "a hot spring bath"]),
]
TEMPLATES = ["an illustration of {}.", "a Pokemon card illustration showing {}.", "artwork of {}."]
GROUP_RULES = {"setting": (1.6, 2), "mood": (1.5, 2), "style": (1.5, 1), "scene": (1.6, 3)}  # z at least, within the card's top N of the group
KEEP = 600        # regular cards kept per theme
KEEP_FULL = 0.12  # share of full art cards kept per theme (themes are judged within each pool)

# colour families measured on the artwork's pixels
FAMS = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "brown", "dark", "light", "grey"]
COLOR_THEMES = [  # id, name, how it's scored, at least
    ("c_red", "Red", "red", .28), ("c_orange", "Orange", "orange", .28), ("c_yellow", "Yellow", "yellow", .28),
    ("c_green", "Green", "green", .32), ("c_teal", "Teal and aqua", "teal", .25), ("c_blue", "Blue", "blue", .32),
    ("c_purple", "Purple", "purple", .25), ("c_pink", "Pink", "pink", .25), ("c_brown", "Earthy browns", "brown", .3),
    ("c_dark", "Dark and moody", "dark", .4), ("c_light", "Light and airy", "light", .35), ("c_pastel", "Pastel", "pastel", .35),
    ("c_rainbow", "Rainbow", "rainbow", .55), ("c_mono", "One colour", "mono", .82),
]
COLOR_KEEP = 1200

# words people type for ideas; each becomes a CLIP vector so typed ideas work without the model
VOCAB = """
ocean sea underwater water waves beach sand shell seashell island lake pond river stream waterfall rain raindrops puddle storm
thunder lightning cloud clouds sky sunny sun sunshine sunrise sunset dusk dawn evening twilight night stars starry moon moonlight
galaxy space planet comet meteor aurora rainbow fog mist wind breeze snow snowy snowflake ice icy frozen winter blizzard spring
summer autumn fall leaves leaf tree trees forest woods jungle rainforest grass meadow field hills valley mountain mountains cliff
rocks rock stone boulder cave crystal crystals gem gems desert dunes canyon volcano lava fire flame flames smoke ash swamp marsh
bog mud flower flowers blossom blossoms petals rose roses tulip sunflower daisy lily lotus bloom garden vines mushroom mushrooms
moss cactus bamboo cherry sakura maple pine palm fern berries berry fruit apple apples orange peach grapes pumpkin vegetables
farm wheat barn fence village town city street buildings skyscraper rooftop bridge road train station shop market cafe bakery
restaurant kitchen food cake cakes cookie cookies candy dessert sweets bread pizza noodles ramen rice sushi tea coffee picnic
lunch breakfast dinner snack eating cooking house home room bedroom bed pillow blanket couch window door library books book
reading school classroom museum castle tower temple shrine ruins ancient pyramid statue lighthouse harbor boat ship pier dock
port factory machine machines robot lab laboratory computer electric electricity neon lights lantern lanterns candle candles
festival fireworks party balloon balloons gift present christmas halloween ghost ghosts haunted spooky graveyard skull dark
shadow shadows mysterious magic magical mystic glowing glow sparkle sparkles shiny treasure gold golden silver diamond jewel
cozy warm cute adorable sleepy sleeping asleep nap dreaming dream happy joyful cheerful smiling smile laughing funny silly
playful playing play games toys toy doll ball kite bubbles bath bathing hotspring swimming splash diving surfing fishing
flying flight wings feathers bird birds butterfly butterflies bug bugs insect insects bee bees beetle spider web caterpillar
snail fish whale dolphin jellyfish coral seaweed turtle frog cat cats dog dogs puppy kitten fox bunny rabbit bear deer horse
dragon dragons dinosaur monster creature creatures baby babies family friends friendship together group crowd alone lonely
quiet calm peaceful relaxing gentle soft tender sad melancholy angry fierce battle fighting fight attack energy power powerful
strong epic majestic legendary heroic brave dramatic action speed running jumping dancing dance music singing song guitar drum
piano band concert stage art painting paint brush drawing sketch pencil ink watercolor painterly cartoon anime manga realistic
detailed simple minimal minimalist retro vintage pixel collage paper origami stained glass mosaic pastel colorful vivid bright
red orange yellow green teal turquoise aqua blue navy purple violet lavender pink magenta brown black white grey gray
cream beige monochrome trainer person people girl boy child kids grandma professor scientist chef farmer sailor pilot
umbrella hat scarf glasses backpack bicycle car bus airplane balloon rocket telescope camera map compass sword shield crown
throne armor knight wizard witch princess king queen ninja samurai kimono yukata cherry_blossom hot_spring
night_sky shooting_star full_moon hot_air_balloon tea_party flower_field rainy_day snowy_night summer_festival
""".split()


# ---- catalogue ----
def load_cards(path, extra_path):
    d = json.load(open(path, encoding="utf-8"))
    ex = json.load(open(extra_path, encoding="utf-8")) if extra_path else None
    sets = d["sets"]
    out = []
    for i, r in enumerate(d["cards"]):
        s = sets[r[0]]
        cid = r[5] or f"{s[0]}-{r[1]}"
        im = r[6]
        url = f"https://images.pokemontcg.io/{s[0]}/{r[1]}.png" if im == 0 else f"https://images.scrydex.com/pokemon/{cid}/small" if im == 1 else str(im)
        tdx = ""
        if ex:
            t = ex.get("t") or {}
            tt = t.get(str(i)) if isinstance(t, dict) else (t[i] if i < len(t) else "")
            ts = ex["ts"][r[0]] if r[0] < len(ex["ts"]) else 0
            if tt:
                tdx = tt
            elif ts:
                num = r[1]
                tdx = ts[0] + "-" + (num.zfill(ts[1]) if ts[1] and num.isdigit() else num)
        out.append({"i": i, "id": cid, "name": r[2], "set": s[1], "setId": s[0], "series": s[2], "number": r[1],
                    "rarity": d["rarities"][r[3]] if r[3] < len(d["rarities"]) else "", "url": url, "tdx": tdx,
                    "supertype": d["supertypes"][r[4]] if r[4] < len(d["supertypes"]) else ""})
    return d, out


def fetch(url, tries=4, timeout=30, as_json=False):
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "PokeLab-art/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                b = r.read()
                return json.loads(b) if as_json else b
        except Exception as e:  # noqa: BLE001
            code = getattr(e, "code", 0)
            if code == 404:
                return None
            time.sleep((8 if code == 429 else 1.5) * (t + 1))
    return None


# ---- colours ----
def crop(img, box):
    w, h = img.size
    return img.crop((int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)))


def rgb_to_hsv(a):
    a = a.astype(np.float32) / 255.0
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1)
    d = mx - mn
    h = np.zeros_like(mx)
    m = d > 1e-6
    rr = m & (mx == r); gg = m & (mx == g) & ~rr; bb = m & ~rr & ~gg
    h[rr] = ((g - b)[rr] / d[rr]) % 6
    h[gg] = (b - r)[gg] / d[gg] + 2
    h[bb] = (r - g)[bb] / d[bb] + 4
    h = h * 60
    s = np.where(mx > 1e-6, d / np.maximum(mx, 1e-6), 0)
    return h, s, mx


def families(px):
    """px: N x 3 uint8 -> dict of shares (FAMS + pastel, rainbow, mono). art/calc.js mirrors this for photos."""
    h, s, v = rgb_to_hsv(px)
    n = len(px)
    out = {k: 0.0 for k in FAMS}
    dark = v < 0.2
    grey = ~dark & (s < 0.16)
    light = grey & (v > 0.82)
    grey = grey & ~light
    col = ~dark & ~grey & ~light
    brown = col & (h >= 8) & (h < 50) & (v < 0.6) & (s > 0.3)
    hue = col & ~brown
    bins = [("red", (h >= 345) | (h < 12)), ("orange", (h >= 12) & (h < 40)), ("yellow", (h >= 40) & (h < 68)),
            ("green", (h >= 68) & (h < 160)), ("teal", (h >= 160) & (h < 195)), ("blue", (h >= 195) & (h < 255)),
            ("purple", (h >= 255) & (h < 290)), ("pink", (h >= 290) & (h < 345))]
    for k, m in bins:
        out[k] = float((hue & m).sum()) / n
    out["brown"] = float(brown.sum()) / n
    out["dark"] = float(dark.sum()) / n
    out["light"] = float(light.sum()) / n
    out["grey"] = float(grey.sum()) / n
    out["pastel"] = float((~dark & (s >= 0.12) & (s < 0.45) & (v > 0.78)).sum()) / n
    hues = [out[k] for k, _ in bins] + [out["brown"]]
    colored = sum(hues)
    out["rainbow"] = sum(1 for x in hues if x >= 0.06) / 6.0 if colored > 0.45 else 0.0
    out["mono"] = (max(hues) / colored) if colored > 0.5 else 0.0
    return out


def palette(px, k=4, iters=10):
    """three main colours with their shares, as 'rrggbbW' x 3 (W = share 0-9)"""
    x = px.astype(np.float32)
    lum = x @ np.array([0.299, 0.587, 0.114], np.float32)
    order = np.argsort(lum)
    c = np.stack([x[order[int((j + 0.5) * len(x) / k)]] for j in range(k)])
    for _ in range(iters):
        lab = ((x[:, None, :] - c[None]) ** 2).sum(-1).argmin(1)
        for j in range(k):
            m = lab == j
            if m.any():
                c[j] = x[m].mean(0)
    cnt = np.bincount(lab, minlength=k).astype(np.float32) / len(x)
    top = np.argsort(-cnt)[:3]
    s = ""
    for j in top:
        r, g, b = [int(round(v)) for v in c[j]]
        s += f"{r:02x}{g:02x}{b:02x}{min(9, int(cnt[j] * 10)):d}"
    return s


# ---- CLIP ----
MEAN = np.array([0.48145466, 0.4578275, 0.40821073], np.float32)
STD = np.array([0.26862954, 0.26130258, 0.27577711], np.float32)


class Clip:
    def __init__(self, fake=False):
        self.fake = fake
        if fake:
            return
        import torch
        from transformers import CLIPModel, CLIPTokenizer
        torch.set_num_threads(max(1, os.cpu_count() or 1))
        self.torch = torch
        self.model = CLIPModel.from_pretrained(MODEL).eval()
        self.tok = CLIPTokenizer.from_pretrained(MODEL)

    def images(self, arrs):
        """arrs: list of 224x224x3 uint8 -> n x 512 unit vectors"""
        if self.fake:
            v = np.stack([np.resize(a.astype(np.float32).mean((0, 1)), 512) + np.arange(512) % 7 for a in arrs])
            return v / np.linalg.norm(v, axis=1, keepdims=True)
        x = (np.stack(arrs).astype(np.float32) / 255.0 - MEAN) / STD
        with self.torch.no_grad():
            f = self.model.get_image_features(pixel_values=self.torch.from_numpy(x.transpose(0, 3, 1, 2)))
        f = f.numpy()
        return f / np.linalg.norm(f, axis=1, keepdims=True)

    def texts(self, strs):
        if self.fake:
            v = np.stack([np.resize(np.frombuffer(hashlib.sha256(s.encode()).digest(), np.uint8).astype(np.float32), 512) for s in strs])
            v -= v.mean(1, keepdims=True)
            return v / np.linalg.norm(v, axis=1, keepdims=True)
        out = []
        for i in range(0, len(strs), 256):
            t = self.tok(strs[i:i + 256], padding=True, truncation=True, return_tensors="pt")
            with self.torch.no_grad():
                f = self.model.get_text_features(**t).numpy()
            out.append(f / np.linalg.norm(f, axis=1, keepdims=True))
        return np.concatenate(out)

    def concept(self, phrases):
        v = self.texts([t.format(p) for p in phrases for t in TEMPLATES]).mean(0)
        return v / np.linalg.norm(v)


def features(data, rarity):
    """picture bytes -> (224x224x3 uint8 for CLIP, palette string, family shares)"""
    img = Image.open(io.BytesIO(data))
    img.load()
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
        img = Image.alpha_composite(bg, img)
    img = img.convert("RGB")
    a = crop(img, FULL if rarity in FULL_ART else ART)
    small = np.asarray(a.resize((48, 64) if rarity in FULL_ART else (64, 40), Image.BILINEAR)).reshape(-1, 3)
    clip = np.asarray(a.resize((224, 224), Image.BICUBIC), dtype=np.uint8)
    return clip, palette(small), families(small)


# ---- prices ----
FIN_ORDER = ["normal", "holofoil", "reverseHolofoil", "1stEditionNormal", "1stEditionHolofoil", "unlimitedHolofoil"]


def canon(k):
    s = "".join(ch for ch in str(k).lower() if ch.isalnum())
    if "reverse" in s: return "reverseHolofoil"
    if "1stedition" in s or "firstedition" in s: return "1stEditionHolofoil" if "holo" in s else "1stEditionNormal"
    if "unlimited" in s: return "unlimitedHolofoil" if "holo" in s else "normal"
    if "holo" in s: return "holofoil"
    return "normal" if s == "normal" else k


def pick(u, eur, fx):
    for k in FIN_ORDER + list(u):
        v = u.get(k)
        if isinstance(v, (int, float)) and v > 0:
            return v
    if eur and fx:
        return eur * fx
    return None


def build_prices(cards):
    fx = None
    for u in ("https://api.frankfurter.dev/v1/latest?base=EUR&symbols=USD", "https://api.frankfurter.app/latest?from=EUR&to=USD"):
        j = fetch(u, as_json=True)
        if j and j.get("rates", {}).get("USD"):
            fx = j["rates"]["USD"]; break
    usd, eur = {}, {}
    sets = sorted({c["setId"] for c in cards})
    for sid in sets:
        page = 1
        while True:
            j = fetch(f"https://api.pokemontcg.io/v2/cards?q=set.id:{sid}&page={page}&pageSize=250&select=id,tcgplayer,cardmarket", as_json=True, timeout=60)
            if not j or not j.get("data"):
                break
            for d in j["data"]:
                u = {}
                for k, v in ((d.get("tcgplayer") or {}).get("prices") or {}).items():
                    if isinstance(v, dict) and v.get("market"):
                        u[canon(k)] = v["market"]
                if u: usd[d["id"]] = u
                cm = (d.get("cardmarket") or {}).get("prices") or {}
                e = cm.get("trendPrice") or cm.get("avg30")
                if e: eur[d["id"]] = e
            if page * 250 >= j.get("totalCount", 0):
                break
            page += 1
            time.sleep(0.4)
        time.sleep(0.4)
    print(f"pokemontcg.io: {len(usd)} cards with TCGplayer prices", flush=True)
    todo = [c for c in cards if c["id"] not in usd and c["tdx"]]

    def tcgdex(c):
        d = fetch("https://api.tcgdex.net/v2/en/cards/" + urllib.request.quote(c["tdx"]), tries=2, as_json=True)
        if not d or not isinstance(d, dict):
            return c, None, None
        pr = d.get("pricing") or {}
        u = {}
        for k, v in (pr.get("tcgplayer") or {}).items():
            if isinstance(v, dict) and v.get("marketPrice"):
                u[canon(k)] = v["marketPrice"]
        cm = pr.get("cardmarket") or {}
        return c, u, cm.get("trend") or cm.get("avg30")

    with ThreadPoolExecutor(8) as ex:
        for c, u, e in ex.map(tcgdex, todo):
            if u: usd[c["id"]] = u
            if e and c["id"] not in eur: eur[c["id"]] = e
    out = []
    for c in cards:
        v = pick(usd.get(c["id"], {}), eur.get(c["id"]), fx)
        out.append(int(round(v * 100)) if v else -1)
    print(f"prices: {sum(1 for x in out if x >= 0)} of {len(out)} cards", flush=True)
    return out, fx


def write_prices(path, cat, prices, fx):
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"v": cat["v"], "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "fx": fx,
                   "src": "TCGplayer market prices via the Pokemon TCG API and TCGdex; Cardmarket trend in dollars where TCGplayer has none",
                   "p": prices}, f, separators=(",", ":"))


# ---- main ----
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cards", default="cards.json")
    ap.add_argument("--extra", default="collect.json")
    ap.add_argument("--cache", default=".art-cache")
    ap.add_argument("--out", default=".")
    ap.add_argument("--report", default="tools/art-report.md")
    ap.add_argument("--workers", type=int, default=16)
    ap.add_argument("--limit", type=int, default=0, help="only the first N cards (testing)")
    ap.add_argument("--images", default="", help="read pictures from this folder (<id>.png) instead of downloading (testing)")
    ap.add_argument("--fake-model", action="store_true", help="stand-in vectors, no CLIP (testing the plumbing)")
    ap.add_argument("--prices-only", action="store_true")
    ap.add_argument("--no-prices", action="store_true")
    a = ap.parse_args()
    cat, cards = load_cards(a.cards, a.extra)
    if a.limit:
        cards = cards[:a.limit]
    os.makedirs(a.out, exist_ok=True)
    if a.prices_only:
        prices, fx = build_prices(cards)
        write_prices(os.path.join(a.out, "art-prices.json"), cat, prices, fx)
        return

    n = len(cards)
    clip = Clip(a.fake_model)
    os.makedirs(a.cache, exist_ok=True)
    tag = hashlib.sha1((MODEL + str(ART) + str(FULL) + ("fake" if a.fake_model else "") + "v1").encode()).hexdigest()[:10]
    cpath = os.path.join(a.cache, f"feat-{tag}.npz")
    have = {}
    if os.path.exists(cpath):
        z = np.load(cpath, allow_pickle=False)
        for cid, e, p, f in zip(z["ids"], z["emb"], z["pal"], z["fam"]):
            have[str(cid)] = (e, str(p), f)
    emb = np.zeros((n, 512), np.float32)
    pal = [""] * n
    fam = np.zeros((n, len(FAMS) + 3), np.float32)
    ok = np.zeros(n, bool)
    todo = []
    for k, c in enumerate(cards):
        h = have.get(c["id"])
        if h is not None:
            emb[k], pal[k], fam[k], ok[k] = h[0].astype(np.float32), h[1], h[2], True
        else:
            todo.append(k)
    print(f"{n} cards, {n - len(todo)} cached, {len(todo)} to read", flush=True)

    def work(k):
        c = cards[k]
        if a.images:
            p = os.path.join(a.images, c["id"] + ".png")
            data = open(p, "rb").read() if os.path.exists(p) else None
        else:
            data = fetch(c["url"])
        if not data:
            return k, None
        try:
            return k, features(data, c["rarity"])
        except Exception as e:  # noqa: BLE001
            print("bad picture", c["id"], e, flush=True)
            return k, None

    keys = FAMS + ["pastel", "rainbow", "mono"]
    t0 = time.time()
    missing = []
    with ThreadPoolExecutor(a.workers) as ex:
        for start in range(0, len(todo), 256):
            chunk = todo[start:start + 256]
            got = [r for r in ex.map(work, chunk)]
            batch = [(k, f) for k, f in got if f is not None]
            missing += [cards[k]["id"] for k, f in got if f is None]
            for b in range(0, len(batch), 64):
                part = batch[b:b + 64]
                v = clip.images([f[0] for _, f in part])
                for (k, f), e in zip(part, v):
                    emb[k], pal[k], ok[k] = e, f[1], True
                    fam[k] = [f[2][x] for x in keys]
            done = start + len(chunk)
            if done % 2048 < 256 or done == len(todo):
                print(f"  {done}/{len(todo)} read, {time.time() - t0:.0f}s", flush=True)
                np.savez(cpath, ids=np.array([c["id"] for c, o in zip(cards, ok) if o]), emb=emb[ok].astype(np.float16),
                         pal=np.array([p for p, o in zip(pal, ok) if o]), fam=fam[ok])
    np.savez(cpath, ids=np.array([c["id"] for c, o in zip(cards, ok) if o]), emb=emb[ok].astype(np.float16),
             pal=np.array([p for p, o in zip(pal, ok) if o]), fam=fam[ok])
    print(f"{int(ok.sum())} pictures read, {n - int(ok.sum())} missing", flush=True)

    # ---- themes from CLIP ----
    # Full art cards and regular cards are judged apart (a full art picture reads differently from the small
    # art box of a regular card), so every theme has its share of illustration rares. Energy cards are left out.
    idx = np.where(ok)[0]
    E = emb[idx]
    T = np.stack([clip.concept(p) for _, _, _, p in THEMES])
    S = E @ T.T
    full = np.array([cards[i]["rarity"] in FULL_ART for i in idx])
    energy = np.array([cards[i]["supertype"] == "Energy" for i in idx])
    pools = [(full & ~energy, lambda m: max(40, int(m * KEEP_FULL))), (~full & ~energy, lambda m: KEEP)]
    picks = {}  # theme id -> [(score, card index)]
    for pool, keep in pools:
        pi = np.where(pool)[0]
        if len(pi) < 20:
            continue
        Sp = S[pi]
        Z = (Sp - Sp.mean(0)) / (Sp.std(0) + 1e-6)
        for g, (zmin, top) in GROUP_RULES.items():
            cols = [j for j, t in enumerate(THEMES) if t[1] == g]
            Zg = Z[:, cols]
            rank = (-Zg).argsort(1).argsort(1)
            for jj, j in enumerate(cols):
                sel = np.where((Zg[:, jj] >= zmin) & (rank[:, jj] < top))[0]
                sel = sel[np.argsort(-Zg[sel, jj])][:keep(len(pi))]
                picks.setdefault(THEMES[j][0], []).extend((float(Zg[s, jj]), int(idx[pi[s]])) for s in sel)
    themes = []
    for tid, grp, name, _ in THEMES:
        xs = sorted(picks.get(tid, []), key=lambda x: -x[0])
        themes.append({"id": tid, "g": grp, "name": name, "c": [i for _, i in xs], "s": [int(round(z * 10)) for z, _ in xs]})
    # ---- colour themes ----
    isfull = np.array([c["rarity"] in FULL_ART for c in cards])
    noen = np.array([c["supertype"] != "Energy" for c in cards])
    for tid, name, key, at in COLOR_THEMES:
        col = fam[:, keys.index(key)]
        sel = []
        for pool, keep in ((ok & noen & isfull, max(40, int((ok & noen & isfull).sum() * KEEP_FULL))), (ok & noen & ~isfull, COLOR_KEEP)):
            s_ = np.where(pool & (col >= at))[0]
            sel += list(s_[np.argsort(-col[s_])][:keep])
        sel = sorted(sel, key=lambda s_: -col[s_])
        themes.append({"id": tid, "g": "color", "name": name, "c": [int(s) for s in sel], "s": [int(round(float(col[s]) * 100)) for s in sel]})
    # ---- shrink vectors for the phone (128 numbers) ----
    mu = E.mean(0)
    X = E - mu
    _, _, vt = np.linalg.svd(X, full_matrices=False)
    W = vt[:DIM].T.astype(np.float32)                 # 512 x 128
    codes = np.zeros((n, DIM), np.float32)
    codes[idx] = X @ W
    scale = float(np.abs(codes).max()) / 127 or 1.0
    q = np.clip(np.round(codes / scale), -127, 127).astype(np.int8)
    with open(os.path.join(a.out, "art-emb.bin"), "wb") as f:
        f.write(b"PLAE")
        f.write(np.array([n, DIM], "<u4").tobytes())
        f.write(np.array([scale], "<f4").tobytes())
        f.write(q.tobytes())
    # how much the shrink changes text searches: overlap of the top 200 for each theme, full vs shrunk
    overlaps = []
    for j in range(len(THEMES)):
        full = set(np.argsort(-S[:, j])[:200])
        small = set(np.argsort(-(q[idx].astype(np.float32) @ (W.T @ T[j])))[:200])
        overlaps.append(len(full & small) / 200)
    words = []
    for w in VOCAB:
        w = w.replace("_", " ")
        if w not in words:
            words.append(w)
    V = clip.texts([f"an illustration of {w}." for w in words]) @ W
    vscale = float(np.abs(V).max()) / 127 or 1.0
    vq = np.clip(np.round(V / vscale), -127, 127).astype(np.int8)
    json.dump({"d": DIM, "scale": vscale, "words": words, "q": base64.b64encode(vq.tobytes()).decode()},
              open(os.path.join(a.out, "art-vocab.json"), "w"), separators=(",", ":"))
    json.dump({"model": "Xenova/clip-vit-base-patch32", "from": MODEL, "d": DIM,
               "w": base64.b64encode(W.astype(np.float16).tobytes()).decode()},
              open(os.path.join(a.out, "art-model.json"), "w"), separators=(",", ":"))
    art = {"v": cat["v"], "built": time.strftime("%Y-%m-%d", time.gmtime()), "model": MODEL if not a.fake_model else "fake",
           "n": n, "pal": "".join(p if p else "-" * 21 for p in pal), "themes": themes}
    json.dump(art, open(os.path.join(a.out, "art.json"), "w"), separators=(",", ":"))

    # ---- prices ----
    if not a.no_prices:
        prices, fx = build_prices(cards)
        write_prices(os.path.join(a.out, "art-prices.json"), cat, prices, fx)

    # ---- report ----
    lines = ["# Art Gallery data", "",
             f"Built from {int(ok.sum())} of {n} catalogue pictures ({len(missing)} couldn't be read) with {MODEL if not a.fake_model else 'a stand-in model'}.",
             f"Typed-idea search uses vectors shrunk from 512 to {DIM} numbers; the top 200 cards for each theme match the full vectors' top 200 by {100 * np.mean(overlaps):.0f}% on average (lowest {100 * min(overlaps):.0f}%).",
             "", "Theme | group | cards | full art | top full art cards | top regular cards", "---|---|---|---|---|---"]
    for t in themes:
        fa = [i for i in t["c"] if cards[i]["rarity"] in FULL_ART]
        rg = [i for i in t["c"] if cards[i]["rarity"] not in FULL_ART]
        name = lambda i: f"{cards[i]['name']} ({cards[i]['set']})"
        lines.append(f"{t['name']} | {t['g']} | {len(t['c'])} | {len(fa)} | {', '.join(map(name, fa[:6]))} | {', '.join(map(name, rg[:6]))}")
    if missing:
        lines += ["", "Pictures that couldn't be read: " + ", ".join(missing[:60]) + (" ..." if len(missing) > 60 else "")]
    os.makedirs(os.path.dirname(a.report) or ".", exist_ok=True)
    open(a.report, "w", encoding="utf-8").write("\n".join(lines) + "\n")
    print("done", flush=True)


if __name__ == "__main__":
    main()
