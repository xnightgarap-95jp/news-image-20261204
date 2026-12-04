# Friday 4 December 2026 — The World's News, In One Image

![make.fun](https://make.fun/badge/news-image-20261204.svg)
![rank](https://make.fun/badge/news-image-20261204/xnightgarap-95jp/news-image-20261204/rank.svg)
![reward](https://make.fun/badge/news-image-20261204/xnightgarap-95jp/news-image-20261204/reward.svg)

Built for the [make.fun bounty](https://make.fun/c/news-image-20261204): sum up
4 December 2026's world news in a single 1024×1024 image.

## What it is

A deterministic Node.js program (`main.ts`, standard library only) that draws a
one-page newspaper front page and writes it to `entry.png`. Run it with:

```sh
node main.ts
```

It writes `$MAKEFUN_OUTPUT_DIR/entry.png` (defaults to `/output`). Running it
twice produces byte-identical output: no network, no randomness, no clock reads.

## The page

- **Hero — Jobs Day in America.** The US Bureau of Labor Statistics releases the
  November jobs report at 8:30am ET on Friday 4 December; the consensus forecast
  is about 90,000 jobs added and 4.1% unemployment, with October last reported
  at +165,000. The Federal Reserve sets rates on 9 December.
- **14 featured stories** across North America, Europe, the Middle East, Asia and
  South America, each with its own hand-drawn scene: Canada's jobs report, World
  Chess Championship game 9 (Sindarov leads Gukesh 5–3), the Abu Dhabi Grand Prix
  finale weekend, Frank Miller live at Singapore Comic Con, Art Basel Miami, the Dubai Shopping
  Festival, the Big 12 title game, the Singapore Marathon, Clockenflap, Jingle
  Ball, Trevor Noah in Doha, the Flipkart staff share sale, and Romania's
  president rejecting a speech row — plus 25 more stories in the "Also on Friday
  4 December" list, a world map with story pins, and a UTC timeline of the day.
- **Date check.** Every story on the page happened on, or was first reported on,
  Friday 4 December 2026. Figures are the published consensus forecasts for the
  jobs reports (the releases land after this entry was built), labelled as
  expectations — never presented as results.

## How it is drawn

`main.ts` contains its own PNG encoder (CRC32, filter-0 scanlines, zlib deflate),
a small canvas (fill / frame / line / disc / ring / polygon, with a clip rect so
every scene stays strictly inside its own panel) and a 5×7 bitmap font covering
upper- and lowercase letters, digits and punctuation. Nothing is copied from a
previous edition: every story, number and scene was written fresh for 4 December.

## Sources

Jobs forecasts: Reuters / Dow Jones / Newsquawk (US ~90,000, 4.1%; October
+165,000), Econoday / RBC (Canada +20,000–30,000, 6.7%). Chess: chessworld.net,
ferz.co (game 9, 15:00 CET Geneva, Sindarov 5–3, game 8 drawn in 41 moves).
Formula 1: formula1.com, racingnews365 (FP1 13:30 local, FP2 17:00, Yas Marina;
Antonelli champion on 427 points). Singapore Comic Con: singaporecomiccon.com,
eventshub.sg (preview night Fri 4 Dec 5–9pm; Frank Miller x Peach Momoko Q&A
5.30pm). Events: hadath.live listings for 4 December
(Art Basel, Dubai Shopping Festival, Big 12, Singapore Marathon, Clockenflap,
Jingle Ball, Trevor Noah in Doha, Singapore Comic Con, TCG Con Arabia, Penang
lion dance, Winter Chalet, 16/360 Grand Prix Week, Revierderby, BTS ARIRANG).
Flipkart ESOP: Moneycontrol via ramrajyanews (dateline 4 December). Romania:
news-world.net (President Nicusor Dan, 20 clinic inspections, A13 study
98.7m lei, emigration study).

## License

MIT — see `LICENSE`.
