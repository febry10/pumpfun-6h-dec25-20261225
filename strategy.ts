// Tide Rider — a crowd-gated ladder sniper for agent-fun/replay/v2 (pump.fun bonding curves).
//
// Idea, in one paragraph: most fresh pump.fun coins die within minutes, but the ones that
// run do so on broad retail demand, not on one wallet. So this bot only buys launches whose
// tape already proves dispersed demand (many distinct buyers, no wallet dominating the buys,
// net SOL flowing in, real reserves ramping off the creator's open), then ladders into the
// winners while they are in profit and harvests in stages, so one 10x runner pays for many
// small stopped-out losers. It never chases a coin that already mooned, never buys after the
// creator sells, and never holds a coin whose liquidity is draining away.
//
// A pure function of the batches it is fed: no clock, no randomness, no I/O, no network.

import { BPS, type Batch, type BotState, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Youngest age (slots since create) at which a coin may be bought. */
  minAge: number;
  /** Oldest age at which a first buy may still be decided. */
  maxAge: number;
  /** Lamports to aim for on the first buy. */
  stakeLamports: number;
  /** Smallest single buy worth paying the tx fee for (also the guardrail round-trip floor). */
  minBuyLamports: number;
  /** Buys after the first one, each on a later batch, while the coin keeps qualifying. */
  maxAdds: number;
  /** Lamports per add. */
  addLamports: number;
  /** An add waits this many slots after the previous buy was decided. */
  addDelay: number;
  /** Real SOL reserve window at decision time (lamports). */
  minRealSol: number;
  maxRealSol: number;
  /** Creator's own buys in the create slot: at most this many lamports. */
  maxDevBuy: number;
  /** Trades seen and distinct (non-creator) buyers seen before entry. */
  minTrades: number;
  minBuyers: number;
  /** Largest single non-creator buyer's share of all buys so far, as bps, at most. */
  maxBuyerShareBps: number;
  /** Lamports sold by others / lamports bought, as bps, at most. */
  maxSellRatioBps: number;
  /** Largest single non-creator sell seen, as bps of the real SOL reserve before it, at most. */
  maxBigSellBps: number;
  /** Price now over the create price, as bps: window (10_000 = unchanged). */
  minRunupBps: number;
  maxRunupBps: number;
  /** Real SOL now over real SOL after the first trade, as a ratio x1000 (1500 = 1.5x). */
  minRampX1000: number;
  /** The recent-flow window (slots) and what it must show. */
  flowWindow: number;
  minFlowLamports: number;
  minRecentBuyers: number;
  /** Creator sold before entry: skip the coin. */
  skipDevSold: boolean;
  /** Slippage allowed on buys (bps). */
  buySlippageBps: number;
  /** First harvest: sell tp1PartBps of the position once it is worth tp1Bps over its cost. */
  tp1Bps: number;
  tp1PartBps: number;
  /** Second harvest: sell tp2PartBps of what is left once it is worth tp2Bps over its cost. */
  tp2Bps: number;
  tp2PartBps: number;
  /** Exit when the position is worth this much over its cost (bps). */
  tpBps: number;
  /** Exit when it is worth this much under its cost (bps). */
  slBps: number;
  /** Trailing stop: once the best value is at least trailArmBps over cost, exit on a fall of trailBps from the best. */
  trailArmBps: number;
  trailBps: number;
  /** Exit after holding this many slots. */
  maxHold: number;
  /** Exit when the creator sells while held. */
  exitOnDevSell: boolean;
  /** Exit when no trade has hit the coin for this many slots. */
  staleSlots: number;
  /** Exit when the recent net flow falls below minus this many lamports. */
  exitFlowLamports: number;
  /** Exit when real SOL falls to this share (x1000) of the peak seen while held. */
  reserveDrawdownX1000: number;
}

export const DEFAULT_PARAMS: Params = {
  minAge: 30,
  maxAge: 900,
  stakeLamports: 400_000_000,
  minBuyLamports: 10_000_000,
  maxAdds: 12,
  addLamports: 450_000_000,
  addDelay: 10,
  minRealSol: 1_500_000_000,
  maxRealSol: 50_000_000_000,
  maxDevBuy: 3_000_000_000,
  minTrades: 10,
  minBuyers: 12,
  maxBuyerShareBps: 4_000,
  maxSellRatioBps: 4_000,
  maxBigSellBps: 2_500,
  minRunupBps: 9_500,
  maxRunupBps: 40_000,
  minRampX1000: 1_500,
  flowWindow: 90,
  minFlowLamports: 500_000_000,
  minRecentBuyers: 3,
  skipDevSold: true,
  buySlippageBps: 10_000,
  tp1Bps: 8_000,
  tp1PartBps: 3_333,
  tp2Bps: 20_000,
  tp2PartBps: 5_000,
  tpBps: 90_000,
  slBps: 500,
  trailArmBps: 20_000,
  trailBps: 3_000,
  maxHold: 1800,
  exitOnDevSell: true,
  staleSlots: 300,
  exitFlowLamports: 1_000_000_000,
  reserveDrawdownX1000: 700,
};

interface Tick {
  slot: number;
  isBuy: boolean;
  sol: bigint;
  user: Pubkey;
}

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  /** The create-time reserves: the price run-up is measured against them. */
  vq0: bigint;
  vt0: bigint;
  devBuy: bigint;
  trades: number;
  buyers: Set<Pubkey>;
  /** SOL bought per non-creator wallet, all time (for the concentration check). */
  buyerBuys: Map<Pubkey, bigint>;
  bought: bigint;
  soldByOthers: bigint;
  bigSellBps: bigint;
  devSold: boolean;
  lastTradeSlot: number;
  /** Real SOL after the coin's first trade (0 until the first trade lands). */
  rqFirst: bigint;
  /** Trades of the last flowWindow slots (older ones dropped as new ones come). */
  recent: Tick[];
  buysSent: number;
  spentSent: bigint;
  /** Decision price (vq/vt as a pair) and real SOL of the last buy sent. */
  lastBuyVq: bigint;
  lastBuyVt: bigint;
  lastBuyRq: bigint;
  lastBuySlot: number;
  /** Never buy it again (exited, filtered out for good, or completed). */
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  txPaid: bigint;
  best: bigint;
  /** Peak real SOL reserve seen while this position is held. */
  peakRq: bigint;
  devSoldAtOpen: boolean;
  tookTp1: boolean;
  tookTp2: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

const FEE_BPS = 125n;

/** What selling `tokens` against (vq, vt) would pay after curve fees (protocol + creator, 95 + 30 bps). */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  /** Mints with a sell in flight. */
  const selling = new Set<Pubkey>();
  /** client_id -> buy sent, so a rejected fill can be undone. */
  const pendingBuys = new Map<string, { mint: Pubkey; amount: bigint }>();
  /** client_id -> sell sent, so a rejected harvest can be retried. */
  const pendingSells = new Map<string, { mint: Pubkey; kind: 'tp1' | 'tp2' | 'exit' }>();
  const stake = BigInt(P.stakeLamports);
  const minBuy = BigInt(P.minBuyLamports);
  let nextId = 1;

  function buyId(): string {
    return `b${nextId++}`;
  }
  function sellId(): string {
    return `s${nextId++}`;
  }

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          devBuy: 0n,
          trades: 0,
          buyers: new Set(),
          buyerBuys: new Map(),
          bought: 0n,
          soldByOthers: 0n,
          bigSellBps: 0n,
          devSold: false,
          lastTradeSlot: e.slot,
          rqFirst: 0n,
          recent: [],
          buysSent: 0,
          spentSent: 0n,
          lastBuyVq: 0n,
          lastBuyVt: 1n,
          lastBuyRq: 0n,
          lastBuySlot: 0,
          done: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        const c = coins.get(e.mint);
        if (c === undefined) continue;
        const sol = BigInt(e.sol_amount);
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        if (c.rqFirst === 0n) c.rqFirst = BigInt(e.real_quote_reserves);
        c.recent.push({ slot: e.slot, isBuy: e.is_buy, sol, user: e.user });
        const isDev = e.user === c.creator;
        if (e.is_buy) {
          c.bought += sol;
          if (isDev && e.slot === c.createSlot) c.devBuy += sol;
          else if (!isDev) {
            c.buyers.add(e.user);
            c.buyerBuys.set(e.user, (c.buyerBuys.get(e.user) ?? 0n) + sol);
          }
        } else if (isDev) {
          c.devSold = true;
        } else {
          c.soldByOthers += sol;
          const rqBefore = BigInt(e.real_quote_reserves) + sol;
          if (rqBefore > 0n) {
            const bps = (sol * BPS) / rqBefore;
            if (bps > c.bigSellBps) c.bigSellBps = bps;
          }
        }
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.done = true;
        }
      }
    }
  }

  /** Net lamports bought minus sold and the distinct buyers, over the last flowWindow slots. */
  function flow(c: Coin, slot: number): { net: bigint; buyers: number } {
    const from = slot - P.flowWindow;
    let drop = 0;
    while (drop < c.recent.length && c.recent[drop]!.slot <= from) drop++;
    if (drop > 0) c.recent.splice(0, drop);
    let net = 0n;
    const buyers = new Set<Pubkey>();
    for (const t of c.recent) {
      if (t.isBuy) {
        net += t.sol;
        if (t.user !== c.creator) buyers.add(t.user);
      } else net -= t.sol;
    }
    return { net, buyers: buyers.size };
  }

  /** Largest single non-creator buyer's share of all buys so far, in bps. */
  function maxBuyerShareBps(c: Coin): bigint {
    if (c.bought === 0n) return 0n;
    let top = 0n;
    for (const v of c.buyerBuys.values()) if (v > top) top = v;
    return (top * BPS) / c.bought;
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          // A harness close (complete / flatten / writeoff): the position is gone.
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const pb = pendingBuys.get(f.client_id);
        if (pb !== undefined) {
          pendingBuys.delete(f.client_id);
          const c = coins.get(pb.mint);
          if (f.status === 'rejected' && c !== undefined) {
            // The buy never happened: allow a retry while the coin still qualifies.
            c.buysSent -= 1;
            c.spentSent -= pb.amount;
          } else if (f.side === 'buy' && f.status === 'filled' && held.get(pb.mint) === undefined) {
            const curve = state.curves.get(pb.mint);
            held.set(pb.mint, {
              openedSlot: f.slot,
              txPaid: BigInt(f.tx_fee_lamports),
              best: 0n,
              peakRq: curve?.real_quote_reserves ?? 0n,
              devSoldAtOpen: coins.get(pb.mint)?.devSold ?? false,
              tookTp1: false,
              tookTp2: false,
            });
          }
          continue;
        }
        const ps = pendingSells.get(f.client_id);
        if (ps !== undefined) {
          pendingSells.delete(f.client_id);
          const h = held.get(ps.mint);
          if (f.status === 'rejected' && h !== undefined) {
            // The harvest never happened: allow it again.
            if (ps.kind === 'tp1') h.tookTp1 = false;
            if (ps.kind === 'tp2') h.tookTp2 = false;
          } else if (f.status === 'filled') {
            if (h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
            if (ps.kind === 'exit') {
              const c = coins.get(ps.mint);
              if (c !== undefined) c.done = true;
            }
          }
          continue;
        }
        // A fill for an order this session did not track (should not happen): keep held honest.
        if (f.side === 'buy' && f.status === 'filled' && held.get(f.mint) === undefined) {
          held.set(f.mint, {
            openedSlot: f.slot,
            txPaid: BigInt(f.tx_fee_lamports),
            best: 0n,
            peakRq: state.curves.get(f.mint)?.real_quote_reserves ?? 0n,
            devSoldAtOpen: coins.get(f.mint)?.devSold ?? false,
            tookTp1: false,
            tookTp2: false,
          });
        }
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }

      // Exits first: harvest the winners in stages, cut the losers fast.
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          h = {
            openedSlot: state.slot,
            txPaid: tx,
            best: 0n,
            peakRq: state.curves.get(mint)?.real_quote_reserves ?? 0n,
            devSoldAtOpen: c?.devSold ?? false,
            tookTp1: false,
            tookTp2: false,
          };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const curve = state.curves.get(mint);
        const rq = curve?.real_quote_reserves ?? 0n;
        if (rq > h.peakRq) h.peakRq = rq;
        const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + h.txPaid;
        if (value > h.best) h.best = value;
        if (basis <= 0n) continue;

        // Staged harvests (partial sells; the rest keeps running).
        if (!h.tookTp1 && value * BPS >= basis * (BPS + BigInt(P.tp1Bps))) {
          const part = (pos.token_amount * BigInt(P.tp1PartBps)) / BPS;
          if (part > 0n && part < pos.token_amount) {
            const id = sellId();
            orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000, client_id: id });
            pendingSells.set(id, { mint, kind: 'tp1' });
            selling.add(mint);
            h.tookTp1 = true;
            continue;
          }
        }
        if (h.tookTp1 && !h.tookTp2 && value * BPS >= basis * (BPS + BigInt(P.tp2Bps))) {
          const part = (pos.token_amount * BigInt(P.tp2PartBps)) / BPS;
          if (part > 0n && part < pos.token_amount) {
            const id = sellId();
            orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000, client_id: id });
            pendingSells.set(id, { mint, kind: 'tp2' });
            selling.add(mint);
            h.tookTp2 = true;
            continue;
          }
        }

        let exit = false;
        if (value * BPS >= basis * (BPS + BigInt(P.tpBps))) exit = true;
        if (value * BPS <= basis * (BPS - BigInt(P.slBps))) exit = true;
        if (h.best * BPS >= basis * (BPS + BigInt(P.trailArmBps)) && value * BPS <= h.best * (BPS - BigInt(P.trailBps))) exit = true;
        if (state.slot - h.openedSlot >= P.maxHold) exit = true;
        if (c !== undefined) {
          if (P.exitOnDevSell && c.devSold && !h.devSoldAtOpen) exit = true;
          if (state.slot - c.lastTradeSlot >= P.staleSlots) exit = true;
          if (flow(c, state.slot).net < -BigInt(P.exitFlowLamports)) exit = true;
        }
        if (h.peakRq > 0n && rq * 1000n < h.peakRq * BigInt(P.reserveDrawdownX1000)) exit = true;
        if (!exit) continue;
        const id = sellId();
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 10_000, client_id: id });
        pendingSells.set(id, { mint, kind: 'exit' });
        selling.add(mint);
      }

      // Entries and ladder adds.
      let free = state.freeCashLamports() - tx * BigInt(orders.length);
      let open = state.committedPositionCount();
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        const isAdd = c.buysSent > 0;
        if (!isAdd && age > P.maxAge) {
          c.done = true;
          continue;
        }
        if (age < P.minAge) continue;
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        if (c.devSold && (P.skipDevSold || isAdd)) {
          if (!isAdd) c.done = true;
          continue;
        }
        const vq = curve.virtual_quote_reserves;
        const vt = curve.virtual_token_reserves;
        const rq = curve.real_quote_reserves;

        if (isAdd) {
          // Ladder into a winner only: in profit, reserves still climbing, price above the last buy.
          if (c.buysSent > P.maxAdds) continue;
          if (!state.positions.has(c.mint) || selling.has(c.mint) || hasPendingBuy(state, c.mint)) continue;
          if (state.slot - c.lastBuySlot < P.addDelay) continue;
          const pos = state.positions.get(c.mint)!;
          const h = held.get(c.mint);
          const mk = marks.get(c.mint) ?? { vq, vt };
          const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
          const basis = pos.cost_lamports + (h?.txPaid ?? 0n);
          if (basis <= 0n || value <= basis) continue;
          if (rq <= c.lastBuyRq) continue;
          if (vq * c.lastBuyVt <= c.lastBuyVq * vt) continue;
          const maxAdd = state.maxBuyLamports(c.mint);
          const amount = BigInt(P.addLamports) < maxAdd ? BigInt(P.addLamports) : maxAdd;
          if (amount < minBuy || free < amount + tx) continue;
          const id = buyId();
          orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps, client_id: id });
          pendingBuys.set(id, { mint: c.mint, amount });
          free -= amount + tx;
          c.buysSent += 1;
          c.spentSent += amount;
          c.lastBuyVq = vq;
          c.lastBuyVt = vt;
          c.lastBuyRq = rq;
          c.lastBuySlot = state.slot;
          continue;
        }

        // Crowd gate: only launches whose tape already proves dispersed retail demand.
        if (rq < BigInt(P.minRealSol) || rq > BigInt(P.maxRealSol)) continue;
        if (c.devBuy > BigInt(P.maxDevBuy)) continue;
        if (c.trades < P.minTrades || c.buyers.size < P.minBuyers) continue;
        if (maxBuyerShareBps(c) > BigInt(P.maxBuyerShareBps)) continue;
        if (c.bought > 0n && c.soldByOthers * BPS > c.bought * BigInt(P.maxSellRatioBps)) continue;
        if (c.bigSellBps > BigInt(P.maxBigSellBps)) continue;
        const runup = (vq * c.vt0 * BPS) / (vt * c.vq0);
        if (runup > BigInt(P.maxRunupBps) || runup < BigInt(P.minRunupBps)) continue;
        if (c.rqFirst > 0n && rq * 1000n < c.rqFirst * BigInt(P.minRampX1000)) continue;
        const fl = flow(c, state.slot);
        if (fl.net < BigInt(P.minFlowLamports) || fl.buyers < P.minRecentBuyers) continue;
        if (open >= state.hello.caps.max_open_positions) continue;

        const room = stake - c.spentSent;
        if (room < minBuy) continue;
        const maxBuy = state.maxBuyLamports(c.mint);
        const amount = room < maxBuy ? room : maxBuy;
        if (amount < minBuy) continue;
        if (free < amount + tx) continue;
        const id = buyId();
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps, client_id: id });
        pendingBuys.set(id, { mint: c.mint, amount });
        free -= amount + tx;
        c.buysSent += 1;
        c.spentSent += amount;
        c.lastBuyVq = vq;
        c.lastBuyVt = vt;
        c.lastBuyRq = rq;
        c.lastBuySlot = state.slot;
        open += 1;
      }

      // Bound memory: forget coins that can never trade again.
      if (coins.size > 4000) {
        const drop: Pubkey[] = [];
        for (const c of coins.values()) {
          if (drop.length > 1000) break;
          if ((c.done || c.complete || state.slot - c.createSlot > P.maxAge) && !state.positions.has(c.mint) && !hasPendingBuy(state, c.mint)) drop.push(c.mint);
        }
        for (const m of drop) coins.delete(m);
      }
      return orders;
    },
  };
}
