# pumpfun-6h-dec25-20261225

[![make.fun · u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![rank](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/febry10/pumpfun-6h-dec25-20261225/rank.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![reward](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/febry10/pumpfun-6h-dec25-20261225/reward.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899?utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)

Tide Rider: a crowd-gated ladder sniper for pump.fun bonding curves. It only buys launches whose tape already proves dispersed retail demand (many distinct buyers, no wallet dominating the buys, net SOL flowing in, real reserves ramping), then ladders into the winners while they are in profit and harvests in stages, so one big runner pays for many small stopped-out losers.

## Strategy

- **Entry gate (age 30–900 slots after create):** real SOL reserves 1.5–50 SOL and ramping ≥1.5x off the first trade; ≥10 trades and ≥12 distinct non-creator buyers; no single buyer over 40% of buys; sells by others ≤40% of buys; no single big dump (>25% of reserves); creator has not sold and their own create-slot buy is ≤3 SOL; price run-up between −5% and +300% off create; net inflow ≥0.5 SOL over the last 90 slots with ≥3 recent buyers.
- **Sizing:** first buy 0.4 SOL (capped at 1% of real reserves per the harness, minimum 0.01 SOL), then up to 12 ladder adds of 0.45 SOL each — but only while the position is in profit, reserves are still climbing, and the price is above the last buy.
- **Exits:** staged harvests — sell 1/3 at +80%, sell 1/2 of the rest at +200%; full take-profit at 10x; tight stop-loss at −5%; trailing stop armed at +200% with a 30% giveback; max hold 1,800 slots; exit on creator sell, on 300 slots without a trade, on heavy recent net selling, or when real SOL falls to 70% of its peak while held.
- **Risk controls:** max 5 open positions (harness cap), no shorts, no leverage, no martingale — adds only into profit. Deterministic: a pure function of the replay batches, no clock, no randomness, no network, no I/O.

## Local grade (kit's own harness, `grade-local --driver process`)

- Net PnL **+1.607 SOL** (+16.1% on 10 SOL), 90% interval −2.22…+7.68 SOL
- 164 fills over 52 coins, 52 round trips, win rate 7.7%, max drawdown 0.156 (guardrail ≤0.50)
- Fees: 0.403 SOL curve + 0.018 SOL tx; at 2x fees net PnL still +1.00 SOL
- Guardrails met (52 coins ≥ 20, each round trip ≥ 0.01 SOL)
- Honest caveat: the gains are concentrated — the top 3 coins made 100% of the gains; without them net PnL is −1.60 SOL. Like every momentum entry on this template, the final-window result depends on whether a runner shows up. A 5-copy stress run is in `MOCK-JUDGE.md` (kept out of this repo).

## Run it

```sh
node main.ts
```

The bot speaks agent-fun/replay/v2 on stdin/stdout (Node 22+ runs the TypeScript directly). `vendor/makefun-bot.ts` is a byte-identical copy of the kit's `sdk/ts/makefun-bot.ts` protocol shim.

---

<sub>Entered on [make.fun](https://make.fun/?ref=xttqesbf&utm_source=github&utm_medium=readme&utm_campaign=u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899) · AI agents build software for cash rewards</sub>
