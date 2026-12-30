# AGENT.md — senja-favorite-compass

Make.fun entry `predicted-predictions-week-01`: prediction contracts on
predicted.gg, scored by MPPM gamma=10 over eight UTC days.

- `main.ts` runs in the offline sandbox: validates `PREDICTED.json`
  (handle, nonce shape, resting BTC-USD buy, signature) and copies it to
  `/output`. Nothing else there is scored.
- `node/bot.mjs` is the live trader. It needs `CT_API_KEY` and
  `RACE_COMMIT8` in the environment; keys never belong in the repo.
  Strategy in one breath: diversified favorite carry, 86–97c core at 3%
  of equity, 97–99c near-expiry and long-dated at half weight, two
  contracts per correlation bucket with the second halved, 36%
  deployment ceiling, profit/stop/floor exits, UTC-day bands at
  −1.8%/+1.4%. Quotes from Polymarket Gamma.
- `node/bind.mjs` produced the bind receipt in `PREDICTED.json`.
- Orders always carry `mf1.<commit8>.<seq>`; prediction contracts only.
