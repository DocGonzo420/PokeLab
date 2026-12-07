# Artwork matching accuracy

Built from 20724 of 20776 catalogue pictures (52 couldn't be downloaded).
Each test card was damaged the way a phone camera might (off corners, blur, tint, glare, JPEG) and matched against all 20724 cards by picture alone, without the name or number.

| Fingerprint | slight: top 1 / top 5 | medium: top 1 / top 5 | heavy: top 1 / top 5 | medium, no outline: top 1 / top 5 |
|---|---|---|---|---|
| card8+art8 (ships) | 97.5% / 99.8% | 96.6% / 100.0% | 90.1% / 97.3% | 49.9% / 68.0% |
| art8 only | 97.3% / 100.0% | 94.8% / 99.7% | 78.7% / 87.9% | 28.8% / 44.7% |
| card8 only | 95.0% / 99.5% | 76.9% / 92.0% | 46.2% / 68.2% | 19.1% / 35.5% |
| card8+art11 | 98.2% / 100.0% | 96.1% / 100.0% | 92.8% / 98.3% | 52.6% / 68.5% |
| card11+art11 | 98.0% / 100.0% | 96.8% / 100.0% | 95.1% / 99.3% | 55.1% / 69.2% |

Tested on 597 cards.

Bits apart (of 126) for the shipped fingerprint, 10th / 50th / 90th percentile:

| Damage | right card | closest wrong card |
|---|---|---|
| slight | 4 / 8 / 12 | 24 / 32 / 36 |
| medium | 10 / 16 / 22 | 26 / 32 / 38 |
| heavy | 16 / 24 / 32 | 28 / 34 / 38 |
| medium, no outline | 24 / 34 / 44 | 30 / 34 / 38 |

Upside-down card read upright, bits from the right card: 58 / 64 / 70

Confident calls (shipped fingerprint) at a given cut-off: share of test reads called, and share of those that were wrong.

| best within | lead over next | called | wrong |
|---|---|---|---|
| 24 | 6 | 61.8% | 0.20% |
| 24 | 10 | 57.6% | 0.07% |
| 28 | 6 | 69.3% | 0.91% |
| 28 | 10 | 60.7% | 0.55% |
| 32 | 6 | 73.7% | 3.29% |
| 32 | 10 | 61.9% | 1.89% |
| 36 | 6 | 76.4% | 6.41% |
| 36 | 10 | 63.1% | 3.78% |
