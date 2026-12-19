# Poke Lab Live

An Android app that sits on top of a live stream (like a Whatnot auction) and shows the market value of the Pokemon card, graded slab or sealed product on screen, a moment after it appears.

## Install

Open https://github.com/DocGonzo420/PokeLab/releases/tag/live-app on your Android phone, tap **PokeLabLive.apk**, and allow your browser to install apps when Android asks. Each new build installs over the old one.

## How it works

1. **Reading the screen.** Android's screen capture (MediaProjection) copies the screen a few times a second. Only the part inside the scan box is used. You choose where the box sits.
2. **Reading the words.** Google's ML Kit text recognizer runs on the phone (no internet, usually 50 to 200 ms) and reads the words in the box: a card's collector number (`120/084`, `TG12/TG30`, Japanese `010/187`), a slab label (`PSA`, `GEM MT 10`, `#120`, the card name) or a box's name (`Elite Trainer Box`, `Booster Bundle`).
3. **Matching.** The number is looked up in the price file; when several cards share a number, the name and set on screen decide. A slab label is matched by its `#number` and name. Sealed product is matched by set name and product type. If only a name is readable, the card shows the price range across that card's printings.
4. **Card language.** Pick it in the app or with the language button on the price card. *Auto* reads English and Japanese cards. *Korean* cards print the Japanese set code and number, so they match the Japanese printing and show its price as a reference. *Chinese* reads Simplified Chinese cards (set codes like `CSV8C`, names with ML Kit's Chinese reader) and shows the English printing's price as a reference. Reference prices are grey and get no max bid.
5. **Prices.** A GitHub Action (`.github/workflows/live-app.yml`) builds `pokeprices-v2.tsv.gz` (and `pokeprices.tsv.gz` for the first app version) twice a day and publishes it to the `price-data` release. The app downloads it once a day and keeps it in memory, so a lookup is instant and needs no internet during an auction.

## Card show mode (camera)

Tap **Open the card show camera** in the app. The same text reader and the same saved prices read cards through the phone's camera instead of the screen, so it works on a show floor with no signal.

- Hold a card inside the card-shaped frame, filling it, so the collector number is sharp. For a slab, put its label in the frame; for sealed, the product name. The frame flashes green and the phone ticks on a new read.
- Only the frame is read (plus a small margin), so cards beside it on a table aren't picked up. Tap the picture to focus; **Light** turns on the flash.
- The panel shows the value, its sources, and Con Mode's numbers: your opening **offer** and the most you'd **pay** (75% and 85% by default, set on the setup screen), and what vendors usually pay in **cash** (60 to 70%) and **trade credit** (75 to 85%).
- **NM** sets a raw card's condition (LP 85%, MP 70%, HP 50%, DMG 35% of near mint, like Con Mode).
- **Hold** keeps the card on screen while you talk; **Scan** reads the next one. **Other matches** picks another printing, and the pick stays while that card is in view.
- **Add to stack** keeps a running list with the market total, offer and max for the whole pile. It's saved on the phone until you clear it.
- The language button works as on the overlay (Auto, EN, JP, KR, CN).
- **Korean cards**: tap the language button until it says **KR**, or pick the set from the **Korean** list in the set picker. A Korean card is matched to its Japanese printing by set code and number (Korean sets use the same codes and numbers), and valued from that printing's price, since there's no Korean price source. It gets offer numbers (marked "from the Japanese price") and counts in stack totals. The setup screen has a "Korean cards, value as a % of the Japanese price" setting (100% by default) to lower that. With a Japanese set picked, the language button switches between JP and KR.
- Chinese reference prices (the English printing's) get no offer numbers and are left out of stack totals.

## Picking the set by hand

When you know which set the cards are from (a seller opening one set, a binder of one set, a number that's hard to read), pick it:

- Camera: tap the set button at the top (it says **Any set**). Overlay: tap **Set** on the price card. Or use **Pick a set** on the setup screen.
- Search by name or set code, or filter by English, Japanese, Korean or Chinese. Newest sets come first. The Korean list shows the Japanese sets (Korean releases share their codes and numbers); picking from it reads Korean cards.
- While a set is picked, only cards from that set match, in both the camera and the overlay. The card number on its own is enough, so a misread set total still finds the card, and a full number that fits one card in the set shows at once. A number with no name still waits for a second read.
- Picking a set while a card is shown moves it to the same card in that set (same number and name, then same name, then same number), so you can fix the printing in one step.
- The language follows the set (a Japanese set reads Japanese cards; Korean mode stays Korean). Pick **Any set** to go back to matching everything.

## Price sources

| Source | What | How |
| --- | --- | --- |
| TCGplayer | Market, low and mid for every English and Japanese card and sealed product, per printing | [tcgcsv.com](https://tcgcsv.com), a free daily copy of TCGplayer's price feed |
| Cardmarket | Trend and 30-day average for English cards, in euros, shown in dollars | [Pokemon TCG API](https://pokemontcg.io) and the ECB rate from [Frankfurter](https://frankfurter.dev) |
| Simplified Chinese cards | Names, set codes and numbers, each linked to its English printing, whose prices it carries for reference | [zsjy947/PTCG-card-data](https://github.com/zsjy947/PTCG-card-data) (CC0), printed set totals from [TCGdex](https://tcgdex.dev) |
| PriceCharting (optional) | Graded prices (PSA, BGS, CGC, SGC, TAG) for slabs | PriceCharting's official API, with your own token (paid plan), looked up live once per slab |

No free source publishes eBay sold prices or graded prices. So the app shows **CGC 9 and CGC 10 estimates** under each card's price, worked out from the raw near-mint price and the set's release year (`Graded.kt`; the multipliers and the real CGC sales they were checked against are in its comments). Without a PriceCharting token, a CGC 9 or CGC 10 slab uses its estimate as the value and max bid, and other slabs show the raw card's price. Estimates aren't shown for Korean or Chinese cards or sealed product, and can be turned off in settings. No free source prices Korean or Simplified Chinese cards.

## Build it yourself

`gradle -p overlay assembleRelease` with JDK 17 and the Android SDK (platform 35). The APK is signed with `overlay/signing/pokelablive.jks`, a key made only so each build installs over the last; it isn't for the Play Store.

`python3 overlay/tools/build_prices.py pokeprices.tsv.gz pokeprices-v2.tsv.gz` builds the price files.

Not affiliated with The Pokemon Company, Nintendo, TCGplayer, Cardmarket, PriceCharting or Whatnot.
