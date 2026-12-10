# Artwork matching accuracy

Built from 20724 of 20776 catalogue pictures (52 couldn't be downloaded).
Each test card was damaged the way a phone camera might (off corners, blur, tint, glare, JPEG) and matched against all 20724 cards by picture alone, without the name or number.

| Fingerprint | slight: top 1 / top 5 | medium: top 1 / top 5 | heavy: top 1 / top 5 | medium, no outline: top 1 / top 5 |
|---|---|---|---|---|
| card8+art8 | 99.7% / 100.0% | 98.8% / 100.0% | 92.0% / 97.3% | 51.4% / 68.3% |
| art8 only | 99.7% / 100.0% | 96.6% / 99.8% | 79.9% / 88.3% | 29.6% / 45.1% |
| card8+art11 | 99.7% / 100.0% | 99.3% / 100.0% | 95.3% / 98.5% | 54.3% / 69.2% |
| card11+art11 (ships) | 99.7% / 100.0% | 99.3% / 100.0% | 97.8% / 99.5% | 56.6% / 69.3% |
| card12+art12 | 100.0% / 100.0% | 99.3% / 100.0% | 98.2% / 99.3% | 57.3% / 70.2% |

Tested on 597 cards.

Bits apart (of 240) for the shipped fingerprint, 10th / 50th / 90th percentile:

| Damage | right card | closest wrong card |
|---|---|---|
| slight | 10 / 16 / 24 | 64 / 74 / 82 |
| medium | 20 / 32 / 42 | 66 / 74 / 82 |
| heavy | 34 / 48 / 64 | 70 / 78 / 84 |
| medium, no outline | 54 / 76 / 96 | 72 / 80 / 86 |

Upside-down card read upright, bits from the right card: 112 / 120 / 126

Confident calls (shipped fingerprint) at a given cut-off: share of test reads called, and share of those that were wrong.

| best within | lead over next | called | wrong |
|---|---|---|---|
| 44 | 12 | 58.8% | 0.07% |
| 44 | 18 | 58.1% | 0.00% |
| 44 | 24 | 57.5% | 0.00% |
| 52 | 12 | 67.7% | 0.12% |
| 52 | 18 | 66.8% | 0.00% |
| 52 | 24 | 64.8% | 0.00% |
| 60 | 12 | 74.7% | 0.34% |
| 60 | 18 | 72.2% | 0.17% |
| 60 | 24 | 67.5% | 0.19% |
| 68 | 12 | 79.1% | 0.37% |
| 68 | 18 | 73.9% | 0.23% |
| 68 | 24 | 67.8% | 0.19% |
