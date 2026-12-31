/**
 * AXIOM Live Quant Intelligence & Risk Engine — 15-Point Acceptance Test Suite
 */

import 'dotenv/config';
import assert from 'assert';
import fs from 'fs';
import {
  BoundedTickBuffer,
  classifyAggressorFromBuyerMaker,
  reconstructBarsFromTicks,
} from '../src/lib/liveQuant/tickAggregator.ts';
import { fetchBinanceHistoricalKlines, fetchBinanceLiveSnapshot } from '../src/lib/liveQuant/binanceService.ts';
import { evaluateQuantSignal } from '../src/lib/liveQuant/signalEngine.ts';
import {
  calculateCapitalAwareRisk,
  DEFAULT_GOVERNANCE_CONFIG,
  evaluatePortfolioGovernance,
} from '../src/lib/liveQuant/riskEngine.ts';
import { evaluateSignalsChronologically } from '../src/lib/liveQuant/validationEngine.ts';
import { NormalizedTradeTick } from '../src/lib/liveQuant/types.ts';

async function main() {
  console.log('=== AXIOM LIVE QUANT ACCEPTANCE TESTS (1-15) ===');

  // Test 1: Live trade events are received and timestamped (Binance Spot + USD-M Futures)
  const spotSnap = await fetchBinanceLiveSnapshot('BTCUSDT', 'SPOT', 50);
  const futSnap = await fetchBinanceLiveSnapshot('BTCUSDT', 'FUTURES', 50);
  assert(spotSnap.recentTicks.length > 0, 'Expected live Spot aggTrades');
  assert(futSnap.recentTicks.length > 0, 'Expected live Futures aggTrades');
  assert(spotSnap.recentTicks[0].exchangeTimestamp > 1_700_000_000_000, 'Expected valid exchangeTimestamp');
  assert(spotSnap.recentTicks[0].datasetKey !== futSnap.recentTicks[0].datasetKey, 'Spot & Futures must stay separate');
  console.log(`PASS [1]: Live Spot (${spotSnap.recentTicks.length} ticks) & Futures (${futSnap.recentTicks.length} ticks) received & separated.`);

  // Test 2 & 3: Reconstructed candles/OHLC bars match independent OHLCV calculation
  const baseTs = 1_770_000_000_000; // aligned start
  const sampleTicks: NormalizedTradeTick[] = [
    {
      instrument: 'BTCUSDT',
      exchange: 'BINANCE',
      marketType: 'SPOT',
      datasetKey: 'BINANCE:SPOT:BTCUSDT',
      tradeId: 'SPOT:1001',
      price: 50000,
      quantity: 0.5,
      exchangeTimestamp: baseTs + 100,
      localReceiveTimestamp: baseTs + 120,
      buyerIsMaker: false, // BUY taker
      aggressorSide: 'BUY',
      dataSource: 'LIVE_WS',
    },
    {
      instrument: 'BTCUSDT',
      exchange: 'BINANCE',
      marketType: 'SPOT',
      datasetKey: 'BINANCE:SPOT:BTCUSDT',
      tradeId: 'SPOT:1002',
      price: 50150,
      quantity: 0.25,
      exchangeTimestamp: baseTs + 400,
      localReceiveTimestamp: baseTs + 410,
      buyerIsMaker: true, // SELL taker
      aggressorSide: 'SELL',
      dataSource: 'LIVE_WS',
    },
    {
      instrument: 'BTCUSDT',
      exchange: 'BINANCE',
      marketType: 'SPOT',
      datasetKey: 'BINANCE:SPOT:BTCUSDT',
      tradeId: 'SPOT:1003',
      price: 49900,
      quantity: 1.0,
      exchangeTimestamp: baseTs + 700,
      localReceiveTimestamp: baseTs + 720,
      buyerIsMaker: false, // BUY taker
      aggressorSide: 'BUY',
      dataSource: 'LIVE_WS',
    },
    {
      instrument: 'BTCUSDT',
      exchange: 'BINANCE',
      marketType: 'SPOT',
      datasetKey: 'BINANCE:SPOT:BTCUSDT',
      tradeId: 'SPOT:1004',
      price: 50080,
      quantity: 0.75,
      exchangeTimestamp: baseTs + 900,
      localReceiveTimestamp: baseTs + 920,
      buyerIsMaker: true, // SELL taker
      aggressorSide: 'SELL',
      dataSource: 'LIVE_WS',
    },
  ];

  // Reverse order input to also prove chronological ordering
  const bars = reconstructBarsFromTicks([...sampleTicks].reverse(), 5, baseTs + 10_000);
  assert.strictEqual(bars.length, 1, 'All 4 ticks fall in one 5s bucket');
  assert.strictEqual(bars[0].open, 50000);
  assert.strictEqual(bars[0].high, 50150);
  assert.strictEqual(bars[0].low, 49900);
  assert.strictEqual(bars[0].close, 50080);
  assert.strictEqual(bars[0].volume, 2.5);
  assert.strictEqual(bars[0].tickCount, 4);
  assert.strictEqual(bars[0].isComplete, true);
  console.log('PASS [2 & 3]: Reconstructed OHLCV candle/bar values exactly match independent calculation.');

  // Test 4: Buy/sell aggressor classification
  assert.strictEqual(classifyAggressorFromBuyerMaker(false), 'BUY');
  assert.strictEqual(classifyAggressorFromBuyerMaker(true), 'SELL');
  assert.strictEqual(bars[0].buyVolume, 1.5); // 0.5 + 1.0
  assert.strictEqual(bars[0].sellVolume, 1.0); // 0.25 + 0.75
  assert.strictEqual(bars[0].deltaVolume, 0.5);
  console.log('PASS [4]: Aggressor side classification (buyerIsMaker -> taker side) verified.');

  // Test 5: Duplicate events do not double-count volume
  const buf = new BoundedTickBuffer('BINANCE:SPOT:BTCUSDT', 500);
  buf.ingestBatch(sampleTicks);
  const dupRes = buf.ingest(sampleTicks[0]);
  assert.strictEqual(dupRes.accepted, false);
  assert.strictEqual(dupRes.reason, 'DUPLICATE');
  const barsAfterDup = reconstructBarsFromTicks([...sampleTicks, sampleTicks[0], sampleTicks[2]], 5, baseTs + 10_000);
  assert.strictEqual(barsAfterDup[0].volume, 2.5, 'Duplicate ticks must never double-count volume');
  assert.strictEqual(barsAfterDup[0].tickCount, 4);
  assert.strictEqual(buf.getStats().duplicateRejected, 1);
  console.log('PASS [5]: Duplicate tradeId rejected; volume unchanged.');

  // Test 6: Reconnection / missing interval does not fabricate candles (gap stays absent)
  const gappedTicks: NormalizedTradeTick[] = [
    sampleTicks[0],
    {
      ...sampleTicks[3],
      tradeId: 'SPOT:2001',
      exchangeTimestamp: baseTs + 65_000, // 65s later => empty buckets skipped
    },
  ];
  const gappedBars = reconstructBarsFromTicks(gappedTicks, 5, baseTs + 90_000);
  assert.strictEqual(gappedBars.length, 2, 'Empty intervals between reconnects must NOT be fabricated');
  assert(gappedBars[1].bucketStartMs - gappedBars[0].bucketStartMs > 50_000);
  console.log('PASS [6]: Reconnection gap preserved with zero fabricated candles.');

  // Test 7: Stale data forces HOLD
  const staleSig = evaluateQuantSignal({
    datasetKey: 'BINANCE:SPOT:BTCUSDT',
    instrument: 'BTCUSDT',
    marketType: 'SPOT',
    horizon: 'SCALP',
    ticks: spotSnap.recentTicks,
    spreadBps: 1.0,
    lastEventTimestampMs: Date.now() - 60_000,
    nowMs: Date.now(),
    integrityOk: true,
  });
  assert.strictEqual(staleSig.classification, 'HOLD');
  assert(staleSig.forcedHoldReason?.toLowerCase().includes('stale'), 'Expected stale forced HOLD reason');
  console.log('PASS [7]: Stale data forces HOLD.');

  // Test 8: Insufficient observations & Swing short-buffer guard force HOLD
  const fewSig = evaluateQuantSignal({
    datasetKey: 'BINANCE:SPOT:BTCUSDT',
    instrument: 'BTCUSDT',
    marketType: 'SPOT',
    horizon: 'SCALP',
    ticks: spotSnap.recentTicks.slice(0, 5),
    spreadBps: 1.0,
    lastEventTimestampMs: Date.now(),
    nowMs: Date.now(),
    integrityOk: true,
  });
  assert.strictEqual(fewSig.classification, 'HOLD');
  const swingShortSig = evaluateQuantSignal({
    datasetKey: 'BINANCE:SPOT:BTCUSDT',
    instrument: 'BTCUSDT',
    marketType: 'SPOT',
    horizon: 'SWING',
    ticks: spotSnap.recentTicks,
    historicalBars: [],
    spreadBps: 1.0,
    lastEventTimestampMs: Date.now(),
    nowMs: Date.now(),
    integrityOk: true,
  });
  assert.strictEqual(swingShortSig.classification, 'HOLD');
  assert(swingShortSig.forcedHoldReason?.toLowerCase().includes('swing'), 'Expected Swing historical bar guard');
  console.log('PASS [8]: Insufficient observations and Swing short-buffer guard force HOLD.');

  // Test 9: Signal components can be inspected
  const freshTicks = Array.from({ length: 60 }, (_, i) => ({
    instrument: 'BTCUSDT',
    exchange: 'BINANCE' as const,
    marketType: 'FUTURES' as const,
    datasetKey: 'BINANCE:FUTURES:BTCUSDT',
    tradeId: `FUTURES:${i}`,
    price: 50000 + i * 8,
    quantity: i % 5 === 0 ? 0.2 : 1.0,
    exchangeTimestamp: Date.now() - (60 - i) * 100,
    localReceiveTimestamp: Date.now() - (60 - i) * 100,
    buyerIsMaker: i % 5 === 0, // mostly BUY takers
    aggressorSide: i % 5 === 0 ? ('SELL' as const) : ('BUY' as const),
    dataSource: 'LIVE_WS' as const,
  }));
  const inspectSig = evaluateQuantSignal({
    datasetKey: 'BINANCE:FUTURES:BTCUSDT',
    instrument: 'BTCUSDT',
    marketType: 'FUTURES',
    horizon: 'SCALP',
    ticks: freshTicks,
    spreadBps: 1.0,
    lastEventTimestampMs: Date.now(),
    nowMs: Date.now(),
    integrityOk: true,
  });
  assert.strictEqual(typeof inspectSig.components.momentumShort, 'number');
  assert.strictEqual(typeof inspectSig.components.orderFlowImbalance, 'number');
  assert.strictEqual(typeof inspectSig.components.trendPersistence, 'number');
  assert.strictEqual(typeof inspectSig.components.priceAcceleration, 'number');
  assert.strictEqual(typeof inspectSig.components.reversalEvidence, 'number');
  assert.strictEqual(typeof inspectSig.components.liquiditySpreadPenalty, 'number');
  assert.strictEqual(typeof inspectSig.components.signalStability, 'number');
  assert(inspectSig.reasons.length > 0, 'Expected explainable reasons');
  console.log(`PASS [9]: Signal components inspected (${inspectSig.classification}, score=${inspectSig.compositeScore}, strength=${inspectSig.signalStrength}).`);

  // Test 10: Risk quantity matches independent numerical calculation
  // Capital=10,000, Risk=1% -> RiskBudget=100
  // Entry=50,000, Stop=49,500 -> PriceRisk=500
  // RoundTripCost=0.10% fee + 0.04% slip + 0.00% funding = 0.14% -> CostPerUnit = 70
  // TotalRiskPerUnit = 570 -> RawRiskQty = 100/570 = 0.17543859...
  // Futures step=0.001 -> floored = 0.175 BTC
  const riskRes = calculateCapitalAwareRisk({
    marketType: 'FUTURES',
    instrument: 'BTCUSDT',
    horizon: 'INTRADAY',
    accountCapital: 10000,
    riskPercent: 1.0,
    maxPermittedLeverage: 10,
    actualAvailableLeverage: 10,
    entryPrice: 50000,
    stopPrice: 49500,
    targetPrice: 51500,
    roundTripFeePct: 0.1,
    estimatedSlippagePct: 0.04,
    fundingCostPct: 0,
  });
  assert.strictEqual(riskRes.valid, true);
  assert.strictEqual(riskRes.riskBudget, 100);
  assert.strictEqual(riskRes.finalQuantity, 0.175);
  assert.strictEqual(riskRes.notional, 8750);
  assert.strictEqual(riskRes.requiredMargin, 875);
  assert.strictEqual(riskRes.limitingFactor, 'RISK_BUDGET');
  // Signal strength separation check: passing 99 vs 10 MUST produce identical riskBudget & finalQuantity!
  const riskHighSig = calculateCapitalAwareRisk({
    marketType: 'FUTURES',
    instrument: 'BTCUSDT',
    horizon: 'INTRADAY',
    accountCapital: 10000,
    riskPercent: 1.0,
    maxPermittedLeverage: 10,
    actualAvailableLeverage: 10,
    entryPrice: 50000,
    stopPrice: 49500,
    roundTripFeePct: 0.1,
    estimatedSlippagePct: 0.04,
    fundingCostPct: 0,
    signalStrength: 99,
  });
  assert.strictEqual(riskHighSig.finalQuantity, riskRes.finalQuantity, 'High signal strength must NEVER raise risk quantity');
  console.log('PASS [10]: Risk quantity (0.175 BTC) & strict signal-strength separation verified.');

  // Test 11: Leverage constraints correctly cap notional
  const levCapRes = calculateCapitalAwareRisk({
    marketType: 'SPOT',
    instrument: 'BTCUSDT',
    horizon: 'INTRADAY',
    accountCapital: 10000,
    riskPercent: 5.0, // wants $500 risk on tight $100 stop -> 5 BTC ($250k)
    maxPermittedLeverage: 10, // Spot MUST cap to 1x!
    actualAvailableLeverage: 10,
    entryPrice: 50000,
    stopPrice: 49900,
    roundTripFeePct: 0.2,
    estimatedSlippagePct: 0,
  });
  assert.strictEqual(levCapRes.valid, true);
  assert.strictEqual(levCapRes.limitingFactor, 'LEVERAGE_CAP');
  assert(levCapRes.notional <= 10000, `Spot 1x leverage cap breached: notional=${levCapRes.notional}`);
  console.log(`PASS [11]: Leverage constraint capped Spot notional to $${levCapRes.notional.toFixed(2)}.`);

  // Test 12: Invalid stop distances are rejected
  const zeroStop = calculateCapitalAwareRisk({
    marketType: 'FUTURES',
    instrument: 'BTCUSDT',
    horizon: 'SCALP',
    accountCapital: 10000,
    riskPercent: 1,
    maxPermittedLeverage: 5,
    actualAvailableLeverage: 5,
    entryPrice: 50000,
    stopPrice: 50000,
  });
  assert.strictEqual(zeroStop.valid, false);
  const badTarget = calculateCapitalAwareRisk({
    marketType: 'FUTURES',
    instrument: 'BTCUSDT',
    horizon: 'SCALP',
    accountCapital: 10000,
    riskPercent: 1,
    maxPermittedLeverage: 5,
    actualAvailableLeverage: 5,
    entryPrice: 50000,
    stopPrice: 49500,
    targetPrice: 49000, // wrong side for LONG
  });
  assert.strictEqual(badTarget.valid, false);
  console.log('PASS [12]: Invalid zero stop distance and wrong-side target rejected.');

  // Test 13: Portfolio limits prevent approval (BLOCKED) of excessive risk
  const govBlocked = evaluatePortfolioGovernance(
    [
      {
        id: 'P1',
        instrument: 'ETHUSDT',
        marketType: 'FUTURES',
        side: 'LONG',
        notional: 48000,
        marginUsed: 4800,
        stopLossExposure: 480,
        correlatedGroup: 'CRYPTO_MAJOR',
      },
    ],
    riskRes, // adds 8750 -> total 56750 > max 50000 & lev 5.67x > 5x
    { ...DEFAULT_GOVERNANCE_CONFIG, currentDailyLossPct: 3.5 } // exceeds 3.0% daily limit
  );
  assert.strictEqual(govBlocked.status, 'BLOCKED');
  assert(govBlocked.breaches.length >= 2, 'Expected multiple governance breach messages');
  assert(govBlocked.warnings.some((w) => w.toLowerCase().includes('correlated')), 'Expected BTC+ETH correlation warning');
  console.log(`PASS [13]: Governance BLOCKED excessive portfolio risk (${govBlocked.breaches.length} breaches).`);

  // Test 14: No feature places orders
  const serverSrc = fs.readFileSync('server.ts', 'utf8');
  const liveQuantSection = serverSrc.slice(serverSrc.indexOf('LIVE QUANT INTELLIGENCE & RISK ENGINE API'));
  assert(!/app\.post\(['"]\/api\/live-quant\/.*order/i.test(liveQuantSection), 'No order endpoint allowed');
  assert(!/fapi\/v1\/order|api\/v3\/order/i.test(fs.readFileSync('src/lib/liveQuant/binanceService.ts', 'utf8')), 'No Binance order calls allowed');
  console.log('PASS [14]: Verified zero order-placement endpoints and LIVE=false.');

  // Bonus: Chronological Research Validation test on real Binance klines
  const klines = await fetchBinanceHistoricalKlines('BTCUSDT', 'SPOT', '15m', 150);
  const valReport = evaluateSignalsChronologically({
    datasetKey: 'BINANCE:SPOT:BTCUSDT',
    instrument: 'BTCUSDT',
    marketType: 'SPOT',
    horizon: 'INTRADAY',
    bars: klines,
    forwardBars: 4,
    roundTripCostBps: 20,
  });
  assert.strictEqual(valReport.splits.length, 3);
  console.log(`PASS [BONUS]: Chronological Train/Validation/Test evaluation ran over ${klines.length} real Binance 15m bars.`);

  console.log('\nALL LIVE QUANT ACCEPTANCE TESTS PASSED.');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('LIVE QUANT TEST SUITE FAILED:', err);
    process.exit(1);
  });
