// Senja Favorite Compass — sandbox side of predicted-predictions-week-01.
// The grader runs this offline (program/v1, Node 22, standard library).
// Its only job: check the bind receipt, then hand PREDICTED.json over to
// /output. Trading itself happens live from node/bot.mjs elsewhere.

import fs from 'node:fs';
import path from 'node:path';

const sourceDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const targetDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function fail(message: string): never {
  console.error(`bind check failed: ${message}`);
  process.exit(1);
}

const receipt = JSON.parse(fs.readFileSync(path.join(sourceDir, 'PREDICTED.json'), 'utf8'));
if (!receipt.handle) fail('handle missing');
if (!receipt.order) fail('order missing');
if (!receipt.receipt?.signature) fail('receipt signature missing');
if (!/^mf1:[a-z2-7]{40}$/.test(String(receipt.order.client_order_id ?? ''))) {
  fail('bind nonce is not mf1 plus forty base32 characters');
}
if (receipt.handle !== 'senja-favorite-compass') {
  fail(`receipt belongs to @${receipt.handle}, not @senja-favorite-compass`);
}
if (receipt.order.symbol !== 'BTC-USD' || receipt.order.side !== 'buy') {
  fail('resting bind order is not the expected BTC-USD buy');
}

fs.mkdirSync(targetDir, { recursive: true });
fs.copyFileSync(
  path.join(sourceDir, 'PREDICTED.json'),
  path.join(targetDir, 'PREDICTED.json'),
);
console.log(`bind receipt delivered for @${receipt.handle}`);
