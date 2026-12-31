/**
 * AXIOM — Dukascopy Tick Feed Infrastructure Tests
 * Verifies URL construction (0-indexed months), binary LZMA1 .bi5 decoding,
 * CSV tick parsing, M1/M5 aggregation, and MARKET_FEED provenance.
 */

import assert from 'assert';
import { execFileSync } from 'child_process';
import {
  buildDukascopyBi5Url,
  decodeDukascopyBi5Buffer,
  parseDukascopyTickCsv,
  aggregateDukascopyTicksToBars,
} from '../src/lib/dukascopyFeed.ts';
import { isDatasetQualifiedForRealValidation } from '../src/lib/marketData.ts';

async function main() {
  // 1. Canonical 0-indexed month URL & divisor checks
  const eurSpec = buildDukascopyBi5Url('EURUSD', '2024-02-05', 14);
  assert.strictEqual(
    eurSpec.url,
    'https://datafeed.dukascopy.com/datafeed/EURUSD/2024/01/05/14h_ticks.bi5'
  );
  assert.strictEqual(eurSpec.spec.pointDivisor, 100_000);

  const jpySpec = buildDukascopyBi5Url('USDJPY', '2024-12-10', 8);
  assert.strictEqual(
    jpySpec.url,
    'https://datafeed.dukascopy.com/datafeed/USDJPY/2024/11/10/08h_ticks.bi5'
  );
  assert.strictEqual(jpySpec.spec.pointDivisor, 1_000);
  console.log('PASS [1/4] Canonical 0-indexed month Dukascopy .bi5 URL & point divisor mapping');

  // 2. Binary LZMA1 .bi5 decompression -> timestamp, bid, ask, bidVolume, askVolume
  const pyOut = execFileSync('python3', [
    '-c',
    'import lzma, struct, base64; raw = struct.pack(">IIIff", 1250, 108545, 108540, 2.5, 1.75) + struct.pack(">IIIff", 65500, 108560, 108552, 4.0, 3.25); print(base64.b64encode(lzma.compress(raw, format=lzma.FORMAT_ALONE)).decode())',
  ]);
  const bi5Buf = Buffer.from(pyOut.toString().trim(), 'base64');
  const decoded = await decodeDukascopyBi5Buffer(bi5Buf, 'EURUSD', '2024-02-05T14:00:00Z', 100_000);

  assert.strictEqual(decoded.length, 2);
  assert.strictEqual(decoded[0].timestamp, '2024-02-05T14:00:01.250000Z');
  assert.strictEqual(decoded[0].bid, 1.0854);
  assert.strictEqual(decoded[0].ask, 1.08545);
  assert.strictEqual(decoded[0].bidVolume, 1.75);
  assert.strictEqual(decoded[0].askVolume, 2.5);
  assert(decoded[0].spreadBps > 0);
  console.log('PASS [2/4] LZMA1 .bi5 binary tick decoding (timestamp, bid, ask, bidVolume, askVolume)');

  // 3. CSV parser check
  const csv = [
    'Timestamp,Bid,Ask,BidVolume,AskVolume',
    '2024-02-05T14:00:01.250Z,1.08540,1.08545,1.75,2.50',
    '2024-02-05T14:01:05.500Z,1.08552,1.08560,3.25,4.00',
  ].join('\n');
  const csvTicks = parseDukascopyTickCsv(csv, 'EURUSD');
  assert.strictEqual(csvTicks.length, 2);
  assert.strictEqual(csvTicks[1].bidVolume, 3.25);
  assert.strictEqual(csvTicks[1].askVolume, 4.0);
  console.log('PASS [3/4] Dukascopy tick CSV parser');

  // 4. M1 Bar aggregation & MARKET_FEED provenance
  const agg = aggregateDukascopyTicksToBars(decoded, 1, 'EURUSD');
  assert.strictEqual(agg.bars.length, 2);
  assert.strictEqual(agg.info.dataOrigin, 'MARKET_FEED');
  assert.strictEqual(agg.info.isSynthetic, false);
  assert.strictEqual(isDatasetQualifiedForRealValidation(agg.info), true);
  console.log('PASS [4/5] Tick-to-OHLCV aggregation & verified MARKET_FEED provenance');

  // 5. HTML / non-binary payload rejection (no Unexpected token JSON SyntaxError) & freeserv mapping
  assert.strictEqual(eurSpec.spec.freeservCode, 'EUR/USD');
  let caughtCleanError = false;
  try {
    await decodeDukascopyBi5Buffer(
      Buffer.from('<html><body><h1>503 Service Unavailable</h1></body></html>', 'utf8'),
      'EURUSD',
      '2024-02-05T14:00:00Z'
    );
  } catch (err: any) {
    caughtCleanError =
      typeof err?.message === 'string' &&
      !err.message.includes('Unexpected token') &&
      err.message.includes('HTML/text');
  }
  assert.strictEqual(caughtCleanError, true);
  console.log('PASS [5/5] HTML error payload rejected cleanly without JSON Unexpected token crash');

  console.log('ALL 5/5 DUKASCOPY INFRASTRUCTURE TESTS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
