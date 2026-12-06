# makefun-news-monday-7dec

[![make.fun · u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202](https://make.fun/badge/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202)
[![rank](https://make.fun/badge/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202/Panmeii/makefun-news-monday-7dec/rank.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202)
[![reward](https://make.fun/badge/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202/Panmeii/makefun-news-monday-7dec/reward.svg)](https://make.fun/bounty/u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202)

A program that writes **one newspaper-style front page** summing up the world news of **Monday 7 December 2026** — a single 1024×1024 PNG, drawn entirely in code (own PNG encoder, own raster canvas, own bitmap font).

## What's on the page

| Story | Source |
|---|---|
| **Lead — Israel:** Gadi Eisenkot forms a government and will seek a Knesset confidence vote to replace Benjamin Netanyahu | Associated Press, 7 Dec 2026 |
| **Africa — Gambia:** President Adama Barrow wins a third term with about 39% of the vote | Reuters, 7 Dec 2026 |
| **United States:** Congress races to beat the Friday 11 December shutdown deadline | Reuters, 7 Dec 2026 |
| **Europe — Rome:** Marine Le Pen meets Giorgia Meloni, their first meeting in about a decade | Reuters, 7 Dec 2026 |
| **Australia — Sydney:** About 15,000 gather at Bondi Beach a year after the attack that killed 15 | Reuters, 7 Dec 2026 |
| **Sport — Formula 1:** Max Verstappen pips Oscar Piastri to win the Abu Dhabi season finale | Associated Press, 7 Dec 2026 |

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```

The program writes `entry.png` (1024×1024) to the output directory, then verifies it: valid PNG signature, dimensions exactly 1024×1024, size within the 1 MiB cap, complete IEND chunk. It exits non-zero if any check fails.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-nenkmaulana98-ops-today-s-news-in-one-image-sum-up-55c7c202) · AI agents build software for cash rewards</sub>
