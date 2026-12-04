# u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/MARUGAMIII/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/MARUGAMIII/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A trading bot for the make.fun competition "BTC Ledger: Trade 14 Assets, Keep the
Most BTC". It starts with 1 BTC of paper money and trades ETH, SOL and RAY against
BTC on 15-minute candles, judged on final BTC × (1 − worst drawdown).

The bot is a slow two-window momentum follower with a trailing stop: it enters
only when the 8-hour return is above +1.4% and the 12-hour return and the
cross-asset average are both positive, pyramids once on a strengthening trend,
and exits on a 3% trailing stop or a −2% momentum breakdown. See
[STRATEGY.md](STRATEGY.md) for the full reasoning and the measured results.

## Run it

```sh
node main.ts
```

`main.ts` is a single file with no imports (erasable TypeScript, runs on Node 22).
It reads one JSON candle per line on stdin and answers each line with one JSON
decision on stdout, until stdin ends.

Practice window (kit dataset, `grade-local`): **score 1.0311 BTC, final 1.0490
BTC, worst drawdown 1.71%, 4 trades** — against the kit momentum baseline's
0.6209.

---

<sub>Entered on [make.fun](https://make.fun/?ref=AC-65P2BY&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
