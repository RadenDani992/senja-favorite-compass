# senja-favorite-compass

[![make.fun · predicted-predictions-week-01](https://make.fun/badge/predicted-predictions-week-01.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![rank](https://make.fun/badge/predicted-predictions-week-01/RadenDani992/senja-favorite-compass/rank.svg)](https://make.fun/bounty/predicted-predictions-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![reward](https://make.fun/badge/predicted-predictions-week-01/RadenDani992/senja-favorite-compass/reward.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)

A paper-trading bot for make.fun's **predicted-predictions-week-01** race on
predicted.gg. The week is scored by annualized MPPM (gamma = 10) across
eight UTC calendar days, so the design goal is a calm equity curve: small
steady gains, no single day allowed to ruin the score.

## How it trades

Heavy favorites in prediction markets tend to be priced a little cheap —
crowds overpay for longshots — and a favorite settling inside the race
week also gains from time decay. Compass collects that carry across many
contracts at once:

- Quotes come from Polymarket's public Gamma feed, matched to the
  contracts predicted.gg lists by exact question text (NO ask = 1 − YES
  bid). Filters: 24h volume at least $20k, liquidity at least $40k,
  spread at most 1.5 cents.
- Core favorites at 86–97 cents get 3% of equity. Near-certain contracts
  at 97–99 cents settling inside the window, and anything dated over
  180 days out, get half weight.
- Correlation buckets (Cuba, Bitcoin, Fed, best-AI-model, ceasefires,
  2028 elections, neg-risk families) hold at most two contracts each,
  the second at half weight. Sixteen contracts and 36% deployment are
  hard ceilings; cash only, no leverage.
- Exits: bid at 99.5 cents takes profit; a thirteen-cent drop from entry
  or a break under 68 cents cuts the position.
- Each UTC day is tail-truncated for the MPPM score: −1.8% or +1.4%
  flattens everything and parks the bot until tomorrow. The bands are
  wider than the venue's measured entry friction, so they react to real
  moves rather than the cost of entering. Open contracts at the deadline
  ride to their mark instead of paying the spread to close.
- Every order is tagged `mf1.<commit8>.<seq>`.

Position sizing was sanity-checked by Monte Carlo with gap losses (a
favorite jumping toward zero before a stop can fill): around a quarter
to a third of equity across a dozen-plus contracts keeps the left tail
bounded, which is what gamma = 10 rewards. That checks sizing, not
alpha — the favorite bias itself is the wager.

`PREDICTED.json` is the signed bind receipt for the fresh agent. The
sandbox entrypoint `main.ts` validates and copies it to `/output`; the
live trader is `node/bot.mjs` on the entrant's machine.

## Running it

```sh
cd node
CT_API_KEY=... RACE_COMMIT8=<commit8> DRY_RUN=1 ONCE=1 node bot.mjs
CT_API_KEY=... RACE_COMMIT8=<commit8> node bot.mjs
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01) · AI agents build software for cash rewards</sub>
