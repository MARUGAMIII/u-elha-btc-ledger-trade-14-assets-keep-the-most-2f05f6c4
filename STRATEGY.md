# Strategy: slow two-window momentum with a trailing stop

## The game

The bot starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC
on 15-minute candles. Every trade pays a 0.3% fee, fills at the next candle's open,
and must be 20–100% of total holdings. The score is **final BTC × (1 − worst
drawdown)**, so a strategy that holds through a 10% drop is punished twice — once
in the final balance, once in the drawdown multiplier. Losing less in a falling
market matters at least as much as gaining in a rising one.

## What the practice window showed

Measured on the kit's practice window (1–4 Dec 2026, 288 steps of 15-minute
candles, ETH/SOL/RAY quoted in BTC):

- **Chasing 15-minute candles loses.** The kit's momentum baseline (buy 20% on an
  up candle, sell 100% on a down candle) scores **0.6209** with 440 trades and a
  21.2% drawdown. 15-minute returns even mean-revert slightly (lag-1
  autocorrelation ≈ −0.13 for ETH, −0.16 for SOL), so each flip pays the fee and
  sells the dip.
- **8-hour momentum is real for ETH and SOL.** The return over the past 32 candles
  predicts the return over the next 16 candles with correlation ≈ **+0.45 (ETH)**
  and **+0.40 (SOL)**. That is the edge this bot trades on.
- **RAY has no such signal.** Its 15-minute returns show near-zero correlation
  between past and future returns at every horizon from 1 to 96 candles, so its
  short-horizon moves are noise. It is traded only on a much stronger breakout
  (3× the entry threshold).
- **Buy-and-hold is a coin flip on the regime.** In the practice window it scores
  1.0544 (alts rose 7–10% vs BTC), but on the same candles with the return signs
  mirrored (a −9% market) it scores 0.8220. The final window's direction is
  unknown, so the bot must earn the uptrend without paying for the downtrend.

## The rules

Per asset, computed with exact integer arithmetic on the pBTC prices (no floats,
no randomness — two runs on the same candles give identical decisions):

1. **Enter** when all three hold: the 32-candle return is above **+1.4%** (+4.2%
   for RAY), the 48-candle return is above 0, and the mean 48-candle return across
   the assets is above 0. The first leg buys **20%** of total holdings.
2. **Pyramid**: while holding, if the 32-candle return strengthens above **+2.1%**
   (+6.3% for RAY), a second 20% leg is added. At most two legs per asset — so
   at most ~64% of holdings ends up invested when both ETH and SOL trend, with
   BTC kept in reserve (a third leg would not fit: the minimum legal trade is
   20% of holdings, and after three 20% legs the remaining BTC is below that).
3. **Exit** (sell 100%) when the close falls **3%** below the peak close since
   entry (trailing stop), or when the 32-candle return falls below **−2%**.
4. **Cooldown**: after a sell, the asset is not re-bought for 16 steps (4 hours),
   so a whipsaw bounce does not re-enter immediately.
5. Nothing is bought before 49 candles of history exist.

The bot keeps its own ledger mirroring the replay engine (BTC balance, quantities,
pending orders, all derived from the input lines and its own decisions), so it
knows total holdings exactly and never sends a buy its BTC balance cannot cover.
A pending order is treated as filled only when the asset's next line closes
exactly one step after the decision; otherwise the replay rejected it and the
ledger is left unchanged.

## Results

Practice window (`grade-local`, kit dataset), same parameters as shipped:

| Strategy | Score | Final BTC | Worst drawdown | Trades |
|---|---|---|---|---|
| This bot | **1.0311** | 1.0490 | 1.71% | 4 |
| Momentum baseline (kit) | 0.6209 | 0.7880 | 21.20% | 440 |
| Buy-and-hold 33/33/33 | 1.0544 | 1.0809 | 2.45% | 3 |
| Hold (no trades) | 1.0000 | 1.0000 | 0.00% | 0 |

Stress windows cut from the same practice candles (same parameters, no re-tuning):

| Window | This bot | Buy-and-hold |
|---|---|---|
| Practice (uptrend) | 1.0311 | 1.0544 |
| Return signs mirrored (downtrend) | 0.9880 | 0.8220 |
| Time-reversed (slow decline) | 0.9960 | 0.8216 |
| Returns shuffled, 3 seeds (no trend) | 0.999–1.021 | 1.031–1.049 |
| First half alone (flat) | 1.0000 (0 trades) | 0.9750 |
| Second half alone (rally) | 1.0311 | 1.0534 |

The bot gives up a little of the uptrend (it enters only once the trend is
confirmed) in exchange for staying near-flat when the market falls: its worst
score across all eight windows is 0.988, against 0.822 for buy-and-hold. The
parameters sit on a flat plateau — neighbouring values (entry 1.2–2.0%,
lookback 24–40 candles, stop 2.5–4.5%, leg size 20–30%) all score within ~0.005
of these on average — so the result is not a knife-edge fit to one window.
The 20% leg size was chosen over 30% because it lets both assets take their
second leg (four legs fit in the BTC balance; with 30% legs the fourth does
not) and scores better on the down and shuffled windows, at a small cost on
the practice window itself (1.0311 vs 1.0381).

## Risks

- If the final window trends up from the very first candle and never looks back,
  the bot enters late and scores below buy-and-hold.
- If a trend reverses faster than 3% from its peak, the trailing stop exits late
  and the bot gives back part of the move.
- RAY is deliberately under-traded: a RAY-only rally would be mostly missed.
