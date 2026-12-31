/**
 * AXIOM — Reverse Engineering Phase 1 Regression Test Suite
 * Verifies:
 *  1. Long and short genuine MAE/MFE calculations (price & %)
 *  2. Trades with multiple intervening bars
 *  3. Missing price data -> INSUFFICIENT_DATA
 *  4. UTC session boundaries + UNKNOWN on date-only/missing
 *  5. Causal ATR volatility regime calculations + UNKNOWN on short lookback
 *  6. Causal structural context + UNKNOWN when absent/insufficient
 *  7. Insufficient trade samples -> INSUFFICIENT_TRADES
 *  8. Zero synthetic trade substitution + explicit SIMULATED_BACKTEST vs BROKER_EXECUTION origin
 */

import assert from 'assert';
import {
  computeGenuineMaeMfe,
  classifyUtcSession,
  classifyVolRegime,
  classifyCausalStructure,
  runSystematicReverseEngineering,
} from '../src/lib/systematicReverseEngine.ts';
import { OHLCVBar, Trade } from '../src/types/quant.ts';

function makeIntradayBars(count: number, startIso = '2025-02-03T08:00:00Z'): OHLCVBar[] {
  const start = new Date(startIso).getTime();
  const bars: OHLCVBar[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(start + i * 3600 * 1000).toISOString();
    bars.push({
      date: dt,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 1000,
    });
  }
  return bars;
}

function makeTrade(overrides: Partial<Trade> & { id: string; entryDate: string; exitDate: string }): Trade {
  const entryPrice = overrides.entryPrice ?? 100;
  const exitPrice = overrides.exitPrice ?? 101;
  const shares = overrides.shares ?? 10;
  return {
    direction: 'LONG',
    entryIndex: 0,
    exitIndex: 1,
    entryPrice,
    exitPrice,
    shares,
    entryNotional: entryPrice * shares,
    exitNotional: exitPrice * shares,
    pnl: (exitPrice - entryPrice) * shares,
    pnlPercent: ((exitPrice - entryPrice) / entryPrice) * 100,
    commissions: 0,
    slippage: 0,
    holdingBars: 2,
    exitReason: 'TAKE_PROFIT',
    ...overrides,
  };
}

// ============================================================================
// TEST 1 & 2: Long & Short Genuine MAE/MFE Across Multiple Intervening Bars
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-02-03T08:00:00Z', open: 100, high: 102, low: 98, close: 101, volume: 1000 }, // idx 0 (entry)
    { date: '2025-02-03T09:00:00Z', open: 101, high: 105, low: 94, close: 96, volume: 1000 },  // idx 1 (worst low 94)
    { date: '2025-02-03T10:00:00Z', open: 96, high: 112, low: 95, close: 110, volume: 1000 },  // idx 2 (best high 112)
    { date: '2025-02-03T11:00:00Z', open: 110, high: 111, low: 104, close: 105, volume: 1000 }, // idx 3 (exit)
  ];

  // LONG entered at 100 across bars 0..3: worst low = 94 (MAE = 6, 6%), best high = 112 (MFE = 12, 12%)
  const longExc = computeGenuineMaeMfe(bars, 'LONG', 100, 0, 3);
  assert(longExc !== null);
  assert.strictEqual(longExc.maePrice, 6);
  assert.strictEqual(longExc.maePct, 6);
  assert.strictEqual(longExc.mfePrice, 12);
  assert.strictEqual(longExc.mfePct, 12);

  // SHORT entered at 100 across bars 0..3: worst high = 112 (MAE = 12, 12%), best low = 94 (MFE = 6, 6%)
  const shortExc = computeGenuineMaeMfe(bars, 'SHORT', 100, 0, 3);
  assert(shortExc !== null);
  assert.strictEqual(shortExc.maePrice, 12);
  assert.strictEqual(shortExc.maePct, 12);
  assert.strictEqual(shortExc.mfePrice, 6);
  assert.strictEqual(shortExc.mfePct, 6);
  console.log('PASS [1/8 & 2/8] Long & Short genuine MAE/MFE across multiple intervening bars');
}

// ============================================================================
// TEST 3: Missing Price Data -> INSUFFICIENT_DATA
// ============================================================================
{
  const dummyTrades: Trade[] = Array.from({ length: 6 }, (_, i) =>
    makeTrade({
      id: `T${i}`,
      entryDate: `2025-02-03T0${i}:00:00Z`,
      exitDate: `2025-02-03T0${i + 1}:00:00Z`,
      entryIndex: i,
      exitIndex: i + 1,
      entryPrice: 100,
      exitPrice: 102,
      pnl: 20,
      pnlPercent: 2,
    })
  );

  const reportNoBars = runSystematicReverseEngineering('EURUSD', [], dummyTrades);
  assert.strictEqual(reportNoBars.status, 'INSUFFICIENT_DATA');
  assert.strictEqual(reportNoBars.sampleSize, 0);
  assert.strictEqual(reportNoBars.profiledTrades.length, 0);
  console.log('PASS [3/8] Missing price data returns INSUFFICIENT_DATA with zero fabricated excursions');
}

// ============================================================================
// TEST 4: UTC Session Boundaries + UNKNOWN on Date-Only / Invalid
// ============================================================================
{
  assert.strictEqual(classifyUtcSession('2025-02-03T02:30:00Z'), 'ASIA');
  assert.strictEqual(classifyUtcSession('2025-02-03T08:15:00Z'), 'LONDON_OPEN');
  assert.strictEqual(classifyUtcSession('2025-02-03T13:45:00Z'), 'NY_KILLZONE');
  assert.strictEqual(classifyUtcSession('2025-02-03T19:00:00Z'), 'NY_PM');
  assert.strictEqual(classifyUtcSession('2025-02-03'), 'UNKNOWN', 'Date-only string must return UNKNOWN');
  assert.strictEqual(classifyUtcSession('invalid-date'), 'UNKNOWN');
  assert.strictEqual(classifyUtcSession(undefined), 'UNKNOWN');
  console.log('PASS [4/8] UTC session boundaries and UNKNOWN handling');
}

// ============================================================================
// TEST 5: Causal Volatility Regime Calculations + UNKNOWN on Short Lookback
// ============================================================================
{
  const bars = makeIntradayBars(50);
  // Short lookback (< 20) -> UNKNOWN
  assert.strictEqual(classifyVolRegime(bars, 10), 'UNKNOWN');

  // Uniform bars -> atr14 == baselineAtr -> ATR_COMPRESSION (< 1.05x)
  assert.strictEqual(classifyVolRegime(bars, 45), 'ATR_COMPRESSION');

  // Spike recent 14 bars range to 6.0 (baseline ~2.0) -> ATR_EXPANSION
  const expBars = makeIntradayBars(50);
  for (let i = 36; i < 50; i++) {
    expBars[i].high = 104;
    expBars[i].low = 96;
  }
  assert.strictEqual(classifyVolRegime(expBars, 49), 'ATR_EXPANSION');
  console.log('PASS [5/8] Causal ATR volatility regime calculations');
}

// ============================================================================
// TEST 6: Unknown Structural Context
// ============================================================================
{
  const flatBars = makeIntradayBars(30);
  // Lookback < 15 -> UNKNOWN
  assert.strictEqual(classifyCausalStructure(flatBars, 5), 'UNKNOWN');
  // Flat neutral bars with no sweep/FVG/stretch/volume spike -> UNKNOWN
  assert.strictEqual(classifyCausalStructure(flatBars, 25), 'UNKNOWN');
  console.log('PASS [6/8] Unknown structural context when insufficient lookback or neutral');
}

// ============================================================================
// TEST 7 & 8: Insufficient Trade Samples & No Synthetic Trade Substitution
// ============================================================================
{
  const bars = makeIntradayBars(60);
  const fewTrades: Trade[] = [
    makeTrade({
      id: 'T1',
      entryDate: bars[25].date,
      exitDate: bars[27].date,
      entryIndex: 25,
      exitIndex: 27,
    }),
  ];

  const reportFew = runSystematicReverseEngineering('US100', bars, fewTrades);
  assert.strictEqual(reportFew.status, 'INSUFFICIENT_TRADES');
  assert.strictEqual(reportFew.sampleSize, 0);
  assert.strictEqual(reportFew.profiledTrades.length, 0, 'Must NOT silently substitute synthetic trades');

  const reportNone = runSystematicReverseEngineering('US100', bars, undefined);
  assert.strictEqual(reportNone.status, 'INSUFFICIENT_TRADES');
  assert.strictEqual(reportNone.profiledTrades.length, 0);

  // Full 6-trade authentic run with explicit BROKER_EXECUTION origin
  const sixTrades: Trade[] = Array.from({ length: 6 }, (_, i) =>
    makeTrade({
      id: `B${i}`,
      entryDate: bars[25 + i * 3].date,
      exitDate: bars[27 + i * 3].date,
      entryIndex: 25 + i * 3,
      exitIndex: 27 + i * 3,
      direction: i % 2 === 0 ? 'LONG' : 'SHORT',
      entryPrice: 100,
      exitPrice: i % 2 === 0 ? 101 : 99,
      pnl: 10,
      pnlPercent: 1,
    })
  );
  const okReport = runSystematicReverseEngineering('US100', bars, sixTrades, { tradeOrigin: 'BROKER_EXECUTION' });
  assert.strictEqual(okReport.status, 'OK');
  assert.strictEqual(okReport.sampleSize, 6);
  assert.strictEqual(okReport.tradeOrigin, 'BROKER_EXECUTION');
  assert.strictEqual(okReport.profiledTrades[0].tradeOrigin, 'BROKER_EXECUTION');
  console.log('PASS [7/8 & 8/8] Insufficient trades gating, zero synthetic substitution & explicit trade origin');
}

console.log('ALL 8/8 REVERSE ENGINEERING PHASE 1 REGRESSION TESTS PASSED.');
