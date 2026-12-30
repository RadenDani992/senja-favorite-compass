#!/usr/bin/env node
/*
 * Senja Favorite Compass
 * ----------------------
 * Paper-trading bot for make.fun predicted-predictions-week-01.
 * Venue: predicted.gg. Orders carry client_order_id mf1.<commit8>.<seq>.
 *
 * Thesis. Retail flow overpays for lottery tickets, so heavy favorites in
 * prediction markets tend to be a touch cheap relative to their true hit
 * rate, and a favorite that must settle inside the race week also earns
 * time decay as its price walks toward one dollar. Compass harvests that
 * carry in small, diversified slices instead of betting on any single
 * headline.
 *
 * Portfolio shape. The venue lists roughly four dozen markets and many of
 * them move together, so positions are grouped into correlation buckets
 * (Cuba headlines, Bitcoin thresholds, the Fed, best-AI-model, ceasefires,
 * 2028 elections, neg-risk families, everything else solo). A bucket may
 * hold two contracts, the second at half weight. Core favorites quoted
 * between 86 and 97 cents get three percent of equity; near-certain
 * contracts at 97-99 cents that settle inside the window, and anything
 * dated more than half a year out, get half of that. At most sixteen
 * contracts and thirty-six percent of equity are ever deployed. Cash
 * only, no leverage, every order far below the race cap of 25 percent.
 *
 * Risk exits. A contract is sold when its bid reaches 99.5 cents, when it
 * drops thirteen cents under entry, or when it breaks under 68 cents.
 * Because the score is MPPM with gamma ten across UTC days, each day is
 * tail-truncated: down 1.8 percent or up 1.4 percent flattens the book
 * and parks the bot until the next UTC day. Those bands sit wider than
 * the venue's measured entry friction (fees plus slippage plus mark
 * discount, roughly half a percent of equity at this deployment), so a
 * halt means the market moved, not that we merely showed up.
 *
 * Quotes. predicted.gg publishes no prices, so Compass reads Polymarket's
 * public Gamma feed and matches markets by exact question text. The NO
 * side is derived from the YES book: NO ask equals one minus YES bid.
 *
 * Configuration comes from the environment: CT_API_KEY and RACE_COMMIT8
 * are required; BOT_STATE, POLL_SEC, SCAN_SEC, DRY_RUN and ONCE optional.
 */

import fs from 'node:fs';

const cfg = {
  venue: (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/$/, ''),
  key: (process.env.CT_API_KEY || '').trim(),
  tag: (process.env.RACE_COMMIT8 || '').trim().toLowerCase(),
  stateFile: process.env.BOT_STATE || new URL('./compass-state.json', import.meta.url).pathname,
  pollMs: Math.max(20, Number(process.env.POLL_SEC) || 60) * 1000,
  scanMs: Math.max(120, Number(process.env.SCAN_SEC) || 600) * 1000,
  dry: process.env.DRY_RUN === '1',
  once: process.env.ONCE === '1',
  closesAt: Date.parse('2027-01-02T23:47:00Z'),
};

const RULES = {
  bandLow: 0.86,
  bandHigh: 0.97,
  ceiling: 0.99,
  spreadCap: 0.015,
  volumeFloor: 20000,
  liquidityFloor: 40000,
  maxContracts: 16,
  coreWeight: 0.03,
  deploymentCap: 0.36,
  profitBid: 0.995,
  dropLimit: 0.13,
  floorBid: 0.68,
  dayStop: -0.018,
  dayLock: 0.014,
};

if (!cfg.key) throw new Error('CT_API_KEY is required');
if (!/^[0-9a-f]{8}$/.test(cfg.tag)) throw new Error('RACE_COMMIT8 must be eight hex digits');

const say = (...parts) => console.log(new Date().toISOString(), ...parts);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let orderSeq = Math.floor(Date.now() / 1000);

const book = {
  day: '',
  dayOpenEquity: 0,
  parkedDay: '',
  entries: {},
};
try {
  Object.assign(book, JSON.parse(fs.readFileSync(cfg.stateFile, 'utf8')));
} catch {
  say('starting with a fresh state file');
}
function persist() {
  try {
    fs.writeFileSync(cfg.stateFile, JSON.stringify(book, null, 2));
  } catch (err) {
    say('could not persist state:', err.message);
  }
}

async function venue(pathname, options = {}) {
  const response = await fetch(cfg.venue + pathname, {
    ...options,
    signal: AbortSignal.timeout(30000),
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${cfg.key}`,
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${pathname} -> HTTP ${response.status} ${text.slice(0, 240)}`);
  return JSON.parse(text);
}

async function gammaQuestions() {
  const found = new Map();
  for (let offset = 0; offset < 600; offset += 100) {
    const url = 'https://gamma-api.polymarket.com/markets'
      + `?active=true&closed=false&order=volume24hr&ascending=false&limit=100&offset=${offset}`;
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`gamma -> HTTP ${response.status}`);
    const page = await response.json();
    for (const market of page) {
      if (market.question) found.set(market.question, market);
    }
    if (page.length < 100) break;
  }
  return found;
}

async function listedContracts() {
  const contracts = [];
  let cursor = '';
  for (;;) {
    const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
    const page = await venue(`/v1/instruments?asset_class=prediction&resolution_status=open&limit=500${suffix}`);
    contracts.push(...(page.items || []));
    if (!page.has_more || !page.next_cursor) return contracts;
    cursor = page.next_cursor;
  }
}

function bucketFor(question, negRiskGroup) {
  const q = question.toLowerCase();
  if (q.includes('cuba') || q.includes('canel')) return 'cuba';
  if (q.includes('bitcoin')) return 'bitcoin';
  if (q.includes('fed ') || q.includes('interest rates')) return 'fed';
  if (q.includes('best ai model')) return 'ai-model';
  if (q.includes('ceasefire')) {
    if (q.includes('iran')) return 'ceasefire-iran';
    if (q.includes('ukraine')) return 'ceasefire-ukraine';
    return 'ceasefire-other';
  }
  if (q.includes('presidential') || q.includes('nomination')) return 'election-2028';
  if (negRiskGroup) return `negrisk-${String(negRiskGroup).slice(0, 10)}`;
  return `solo-${q.slice(0, 40)}`;
}

function sideQuote(market, side) {
  if (typeof market?.bestBid !== 'number' || typeof market?.bestAsk !== 'number') return null;
  if (side === 'yes') return { bid: market.bestBid, ask: market.bestAsk };
  return { bid: 1 - market.bestAsk, ask: 1 - market.bestBid };
}

async function sendOrder(fields) {
  orderSeq += 1;
  const clientOrderId = `mf1.${cfg.tag}.${orderSeq}`;
  if (cfg.dry) {
    say('dry-run order', clientOrderId, JSON.stringify(fields));
    return null;
  }
  const reply = await venue('/v1/orders', {
    method: 'POST',
    body: JSON.stringify({
      client_order_id: clientOrderId,
      asset_class: 'prediction',
      time_in_force: 'gtc',
      ...fields,
    }),
  });
  say('order', clientOrderId, fields.side, fields.symbol,
    fields.notional ? `notional ${fields.notional}` : `qty ${fields.qty}`,
    reply.order?.status || 'accepted');
  return reply;
}

let marketView = new Map();
let scannedAt = 0;

async function refreshMarketView() {
  const [contracts, gamma] = await Promise.all([listedContracts(), gammaQuestions()]);
  const view = new Map();
  for (const contract of contracts) {
    if (!contract.tradable || contract.close_only) continue;
    const market = gamma.get(contract.name);
    if (!market) continue;
    const priced = sideQuote(market, contract.outcome_side);
    if (!priced) continue;
    view.set(contract.symbol, {
      ...priced,
      question: contract.name,
      bucket: bucketFor(contract.name, contract.neg_risk_group_id),
      settlesAt: Date.parse(market.endDate),
      volume24h: Number(market.volume24hr) || 0,
      liquidity: Number(market.liquidity) || 0,
    });
  }
  marketView = view;
  scannedAt = Date.now();
  say(`scan complete: ${contracts.length} listed, ${view.size} quoted`);
}

function rankCandidates(held, bucketUse) {
  const now = Date.now();
  const ranked = [];
  for (const [symbol, info] of marketView) {
    if (held.has(symbol)) continue;
    if ((bucketUse.get(info.bucket) || 0) >= 2) continue;
    const nearCertain = info.ask > RULES.bandHigh;
    if (info.ask < RULES.bandLow || info.ask > RULES.ceiling) continue;
    if (nearCertain && info.settlesAt > cfg.closesAt + 2 * 86400000) continue;
    if (info.ask - info.bid > RULES.spreadCap) continue;
    if (info.volume24h < RULES.volumeFloor) continue;
    if (info.liquidity < RULES.liquidityFloor) continue;
    if (info.settlesAt <= now + 12 * 3600000) continue;
    const daysOut = (info.settlesAt - now) / 86400000;
    const appeal = Math.log10(info.volume24h) * 2
      - (info.ask - info.bid) * 40
      - Math.abs(info.ask - 0.925) * 6
      - Math.max(0, daysOut - 4) * 0.04
      - (nearCertain ? 0.5 : 0);
    const weight = RULES.coreWeight * (nearCertain || daysOut > 180 ? 0.5 : 1);
    ranked.push({ symbol, ...info, appeal, weight });
  }
  ranked.sort((a, b) => b.appeal - a.appeal);
  return ranked;
}

async function cycle() {
  const [account, positionReply] = await Promise.all([
    venue('/v1/account'),
    venue('/v1/positions'),
  ]);
  const equity = Number(account.equity || 0);
  if (!(equity > 0)) throw new Error('account equity missing');
  const positions = (positionReply.items || []).filter((p) => Number(p.qty) > 0);

  const today = new Date().toISOString().slice(0, 10);
  if (book.day !== today) {
    book.day = today;
    book.dayOpenEquity = equity;
    if (book.parkedDay !== today) book.parkedDay = '';
    persist();
  }
  const dayReturn = book.dayOpenEquity > 0 ? equity / book.dayOpenEquity - 1 : 0;

  if (Date.now() - scannedAt >= cfg.scanMs) {
    try {
      await refreshMarketView();
    } catch (err) {
      say('market scan failed:', err.message);
    }
  }

  const held = new Set(positions.map((p) => p.symbol));
  const bucketUse = new Map();
  for (const symbol of held) {
    const bucket = marketView.get(symbol)?.bucket || book.entries[symbol]?.bucket;
    if (bucket) bucketUse.set(bucket, (bucketUse.get(bucket) || 0) + 1);
  }
  let deployedValue = 0;
  for (const position of positions) {
    const mark = marketView.get(position.symbol)?.bid
      ?? book.entries[position.symbol]?.entryAsk
      ?? 0;
    deployedValue += Number(position.qty) * mark;
  }
  say(`tick equity=${equity.toFixed(2)} day=${(dayReturn * 100).toFixed(3)}%`
    + ` contracts=${positions.length}`
    + ` deployed=${(deployedValue / equity * 100).toFixed(1)}%`
    + ` parked=${book.parkedDay === today}`);

  if (Date.now() > cfg.closesAt) {
    say('race window closed; positions ride to their final mark');
    return;
  }

  const parked = book.parkedDay === today;
  if (!parked && positions.length > 0
      && (dayReturn <= RULES.dayStop || dayReturn >= RULES.dayLock)) {
    say(`day band hit at ${(dayReturn * 100).toFixed(3)}%; flattening ${positions.length} contracts`);
    for (const position of positions) {
      try {
        await sendOrder({ symbol: position.symbol, side: 'sell', type: 'market', qty: String(position.qty) });
      } catch (err) {
        say('flatten refused for', position.symbol, err.message);
      }
    }
    book.parkedDay = today;
    persist();
    return;
  }
  if (parked) return;

  for (const position of positions) {
    const info = marketView.get(position.symbol);
    if (!info) continue;
    const entryAsk = book.entries[position.symbol]?.entryAsk
      ?? Number(position.avg_cost || position.average_cost || 0);
    let reason = null;
    if (info.bid >= RULES.profitBid) reason = 'profit-taken';
    else if (info.bid < RULES.floorBid) reason = 'floor-broken';
    else if (entryAsk > 0 && info.bid <= entryAsk - RULES.dropLimit) reason = 'thesis-dropped';
    if (!reason) continue;
    say(`exit ${reason} ${position.symbol} bid=${info.bid.toFixed(3)} entry=${entryAsk ? entryAsk.toFixed(3) : 'unknown'}`);
    try {
      await sendOrder({ symbol: position.symbol, side: 'sell', type: 'market', qty: String(position.qty) });
      held.delete(position.symbol);
      bucketUse.set(info.bucket, Math.max(0, (bucketUse.get(info.bucket) || 1) - 1));
      deployedValue -= Number(position.qty) * info.bid;
    } catch (err) {
      say('exit refused for', position.symbol, err.message);
    }
  }

  if (Date.now() > cfg.closesAt - 30 * 60000) return;
  let openCount = positions.filter((p) => held.has(p.symbol)).length;
  for (const candidate of rankCandidates(held, bucketUse)) {
    if (openCount >= RULES.maxContracts) break;
    if (held.has(candidate.symbol)) continue;
    const inBucket = bucketUse.get(candidate.bucket) || 0;
    if (inBucket >= 2) continue;
    const notional = equity * candidate.weight * (inBucket === 1 ? 0.5 : 1);
    if (deployedValue + notional > equity * RULES.deploymentCap) break;
    if (Number(account.cash || 0) < notional) break;
    say(`candidate ${candidate.symbol} ask=${candidate.ask.toFixed(3)} bid=${candidate.bid.toFixed(3)}`
      + ` volume=${Math.round(candidate.volume24h)} settles=${new Date(candidate.settlesAt).toISOString().slice(0, 10)}`
      + ` bucket=${candidate.bucket} :: ${candidate.question}`);
    try {
      await sendOrder({
        symbol: candidate.symbol,
        side: 'buy',
        type: 'market',
        notional: notional.toFixed(2),
      });
      book.entries[candidate.symbol] = {
        entryAsk: candidate.ask,
        bucket: candidate.bucket,
        question: candidate.question,
        at: new Date().toISOString(),
      };
      persist();
      held.add(candidate.symbol);
      bucketUse.set(candidate.bucket, inBucket + 1);
      deployedValue += notional;
      openCount += 1;
    } catch (err) {
      say('buy refused for', candidate.symbol, err.message);
    }
  }
}

say(`Senja Favorite Compass awake tag=${cfg.tag} dry=${cfg.dry} poll=${cfg.pollMs / 1000}s`);
for (;;) {
  try {
    await cycle();
  } catch (err) {
    say('cycle error:', err.message);
  }
  if (cfg.once) break;
  await sleep(cfg.pollMs);
}
