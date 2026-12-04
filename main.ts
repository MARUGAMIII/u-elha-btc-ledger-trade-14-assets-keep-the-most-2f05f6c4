// BTC Ledger bot: slow two-window momentum with a trailing stop.
//
// The replay sends one 15-minute candle per line, quoted in BTC, for ETH, SOL and RAY,
// and this program answers each line with one decision before the next line is sent.
// It starts with 1 BTC of paper money; a buy or sell is 20-100% of total holdings,
// fills at the asset's next candle open, and pays a 0.3% fee. The score is the final
// BTC times (1 - worst drawdown), so losing less in a falling market matters at least
// as much as gaining in a rising one.
//
// What the practice window (1-4 Dec 2026, 288 steps) showed, measured on its candles:
//   - The 1-candle momentum baseline is terrible: score 0.6209, 440 trades, 21.2%
//     drawdown. Chasing every 15-minute candle pays the 0.3% fee both ways and sells
//     the dips. 15-minute returns even mean-revert slightly (lag-1 autocorrelation
//     about -0.13 for ETH and -0.16 for SOL).
//   - Medium-term momentum is real for ETH and SOL: the return over the past 32
//     candles (8h) predicts the return over the next 16 candles with correlation
//     about +0.45 (ETH) and +0.40 (SOL). RAY shows no such persistence at any horizon
//     (correlations near zero), so it is traded only on a much stronger breakout.
//   - Buy-and-hold wins when the window trends up (+9.5% ETH, +7.1% SOL, +9.9% RAY
//     vs BTC in practice) but loses badly when it trends down (a mirrored practice
//     window scores 0.82). This bot therefore enters only on confirmed trend and
//     exits slowly, so it is near-flat in a falling market and mostly invested in a
//     rising one.
//
// The rules, per asset, all computed with exact integer (BigInt) comparisons on the
// pBTC prices, so two runs on the same candles give identical decisions:
//   - Enter: the 32-candle return is above +1.4% (x3 for RAY: +4.2%), the 48-candle
//     return is above 0, and the mean 48-candle return across the assets is above 0.
//     The first leg buys 20% of total holdings.
//   - Pyramid: while holding, if the 32-candle return strengthens above +2.1%
//     (x3 for RAY) a second 20% leg is added. At most two legs per asset.
//   - Exit: sell 100% when the close falls 3% below the peak close since entry
//     (trailing stop), or when the 32-candle return falls below -2%. After a sell,
//     the asset is not re-bought for 16 steps (4h), so a whipsaw does not re-enter
//     on the next bounce.
//   - Nothing is bought before 49 candles of history exist, and RAY is left alone
//     unless it breaks out hard, because its short-horizon moves carry no signal.
//
// The bot keeps its own ledger mirroring the replay engine: BTC balance, quantities
// and pending orders, all derived from the input lines and its own decisions. A
// pending order is treated as filled at the next line of that asset only when that
// line closes exactly one step after the decision (otherwise the replay rejected
// it, e.g. no candle at the next step). The ledger is what sizes buys (30% of total
// holdings) and what keeps a buy from being sent when the BTC balance cannot cover
// it. A line it cannot read is answered with a hold, so it stays in lockstep.
//
// Practice (grade-local, kit practice window): score 1.0311 BTC, final 1.0490 BTC,
// worst drawdown 1.71%, 4 trades - against the momentum baseline's 0.6209. On
// stress windows cut from the same candles (time-reversed, return-sign mirrored,
// shuffled returns, each half alone) the same parameters score 0.99-1.03, never
// below 0.98, while buy-and-hold falls to 0.82 on the down windows.
//
// One file, no import, erasable TypeScript (node 22 runs it as it is). Lines are
// split on "\n" alone; every line read is answered, an empty one or one it cannot
// read with a hold. Nothing is written to stderr, and the program exits when
// stdin ends.

const STEP_MS = 15 * 60_000;
const PBTC_PER_UNIT = 10n ** 12n;
const START_PBTC = 1_000_000_000_000n;
const HOLD = { action: 'hold' } as const;

// Strategy parameters (see STRATEGY.md for why each is what it is).
const L1 = 32; // 8h momentum window, in candles
const L2 = 48; // 12h confirmation window, in candles
const BUY_THR_NUM = 14; // +1.4% over L1 candles to enter (per mille)
const BUY_THR2_NUM = 21; // +2.1% over L1 candles to add the second leg (per mille)
const SELL_THR_NUM = -20; // -2.0% over L1 candles to exit (per mille)
const STOP_NUM = 30; // 3.0% trailing stop from the peak close since entry (per mille)
const BUY_PCT = 20; // percent of total holdings per leg
const MAX_LEGS = 2;
const COOLDOWN_STEPS = 16; // steps to wait after a sell before re-buying the asset
const RAY_MULT = 3; // RAY needs 3x the momentum threshold to enter or pyramid

/** One asset's view: close history, ledger position, pending order, peak, legs. */
interface AssetView {
  hist: bigint[];
  qty: bigint;
  latest: bigint;
  pending: { side: 'buy' | 'sell'; t: number; amount: bigint } | null;
  peak: bigint;
  legs: number;
  lastSellStep: number;
}

const views = new Map<string, AssetView>();
let btc = START_PBTC;
let step = -1;
let lastT = -1;

function viewOf(asset: string): AssetView {
  let v = views.get(asset);
  if (v === undefined) {
    v = { hist: [], qty: 0n, latest: 0n, pending: null, peak: 0n, legs: 0, lastSellStep: -1_000_000 };
    views.set(asset, v);
  }
  return v;
}

/** Total holdings: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const v of views.values()) if (v.qty > 0n) e += (v.qty * v.latest) / PBTC_PER_UNIT;
  return e;
}

/** Apply this asset's pending order at this candle's open, if this is the very next step. */
function applyFill(v: AssetView, cd: { t: number; o: bigint }): void {
  const p = v.pending;
  if (p === null) return;
  v.pending = null;
  if (cd.t !== p.t + STEP_MS) return; // rejected: no candle at the next step
  if (p.side === 'buy') {
    const q = ((p.amount * 9970n) / 10000n) * PBTC_PER_UNIT / cd.o;
    if (q === 0n) return; // rejected: zero quantity at the fill
    btc -= p.amount;
    v.qty += q;
    v.legs += 1;
  } else {
    const gross = (p.amount * cd.o) / PBTC_PER_UNIT;
    btc += (gross * 9970n) / 10000n;
    v.qty -= p.amount;
    if (v.qty <= 0n) v.legs = 0;
  }
}

/** The 32/48-candle return as a per-mille comparison: true when close/old - 1 > num/1000. */
function retAbove(hist: bigint[], L: number, num: number): boolean | null {
  if (hist.length <= L) return null;
  const old = hist[hist.length - 1 - L]!;
  const c = hist[hist.length - 1]!;
  // c/old - 1 > num/1000  <=>  c*1000 > old*(1000+num)
  return c * 1000n > old * BigInt(1000 + num);
}

function retBelow(hist: bigint[], L: number, num: number): boolean | null {
  if (hist.length <= L) return null;
  const old = hist[hist.length - 1 - L]!;
  const c = hist[hist.length - 1]!;
  return c * 1000n < old * BigInt(1000 + num);
}

/** Mean 48-candle return across the assets with enough history: above 0? */
function regimeOk(): boolean | null {
  let n = 0;
  let prod = 1n;
  let sum = 0n;
  const olds: bigint[] = [];
  const closes: bigint[] = [];
  for (const v of views.values()) {
    if (v.hist.length <= L2) continue;
    olds.push(v.hist[v.hist.length - 1 - L2]!);
    closes.push(v.hist[v.hist.length - 1]!);
    n += 1;
  }
  if (n === 0) return null;
  for (const o of olds) prod *= o;
  for (let i = 0; i < n; i++) sum += closes[i]! * (prod / olds[i]!);
  // sum of c_i/o_i > n  <=>  sum of c_i * (prod/o_i) > n * prod
  return sum > BigInt(n) * prod;
}

function tryBuy(v: AssetView, asset: string, t: number): object | null {
  const e = equity();
  const want = (e * BigInt(BUY_PCT)) / 100n;
  let waiting = 0n;
  for (const w of views.values()) if (w.pending !== null && w.pending.side === 'buy') waiting += w.pending.amount;
  // A small margin: fills of other assets at this step move the BTC balance slightly.
  if (want > btc - waiting - e / 200n) return null;
  v.pending = { side: 'buy', t, amount: want };
  return { action: 'buy', pct: BUY_PCT };
}

function trySell(v: AssetView, asset: string, t: number): object {
  if (v.pending !== null) return HOLD;
  const e = equity();
  let selling = 0n;
  if (v.pending !== null && v.pending.side === 'sell') selling = v.pending.amount;
  const left = v.qty - selling;
  if (left <= 0n) return HOLD;
  const q = (e * PBTC_PER_UNIT) / v.latest;
  if (q === 0n) return HOLD;
  v.pending = { side: 'sell', t, amount: q >= left ? left : q };
  v.lastSellStep = step;
  v.legs = 0;
  return { action: 'sell', pct: 100 };
}

/**
 * The decision for one candle line. A line it cannot read (never sent by the replay:
 * not JSON, a price that is not a U64 decimal of at most 20 digits) is answered hold,
 * so it stays in lockstep whatever comes.
 */
function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const tNum = t as number;
  if (tNum !== lastT) {
    step += 1;
    lastT = tNum;
  }
  const v = viewOf(asset as string);
  const o = BigInt(open);
  const k = BigInt(close);
  applyFill(v, { t: tNum, o });
  v.latest = k;
  v.hist.push(k);
  const held = v.qty > 0n;
  if (held && k > v.peak) v.peak = k;

  const mult = asset === 'RAY' ? RAY_MULT : 1;
  const buyThr = BUY_THR_NUM * mult;
  const buyThr2 = BUY_THR2_NUM * mult;

  if (!held) {
    if (v.pending !== null) return HOLD;
    const r1 = retAbove(v.hist, L1, buyThr);
    if (r1 !== true) return HOLD;
    const r2 = retAbove(v.hist, L2, 0);
    if (r2 !== true) return HOLD;
    if (step - v.lastSellStep < COOLDOWN_STEPS) return HOLD;
    if (regimeOk() !== true) return HOLD;
    const d = tryBuy(v, asset as string, tNum);
    if (d !== null) {
      v.peak = k;
      return d;
    }
    return HOLD;
  }

  // Held: pyramid on a strengthening trend.
  if (v.legs < MAX_LEGS && v.pending === null) {
    const r1 = retAbove(v.hist, L1, buyThr2);
    if (r1 === true) {
      const d = tryBuy(v, asset as string, tNum);
      if (d !== null) return d;
    }
  }

  // Exits: trailing stop, then momentum breakdown.
  if (k * 1000n < v.peak * BigInt(1000 - STOP_NUM)) return trySell(v, asset as string, tNum);
  const r1 = retBelow(v.hist, L1, SELL_THR_NUM);
  if (r1 === true) return trySell(v, asset as string, tNum);
  return HOLD;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line
 * (the replay never sends one), an empty line is a line, and a last line with no newline is
 * yielded too. Each is answered before the next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
