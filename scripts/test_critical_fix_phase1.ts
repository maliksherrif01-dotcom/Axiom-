/**
 * AXIOM — Critical Fix Phase 1 Regression Test Suite
 * Verifies:
 *  1. Synthetic vs. genuine (HISTORICAL_CSV / MARKET_FEED) dataset identification
 *  2. No same-bar close execution
 *  3. Next-bar open execution timing
 *  4. Gap-through adverse stop-loss fills
 *  5. Stop-loss vs. take-profit intrabar conflict (conservative SL-first)
 *  6. Trailing-stop intrabar sequencing (current-bar high not assumed before low)
 *  7. Separate bid/ask spread + slippage + commission included in net PnL
 */

import assert from 'assert';
import {
  PRELOADED_DATASETS,
  parseCSVData,
  isDatasetQualifiedForRealValidation,
  DatasetInfo,
} from '../src/lib/marketData.ts';
import { BacktestEngine } from '../src/lib/backtester.ts';
import { OHLCVBar, TradingStrategy, BacktestParameters } from '../src/types/quant.ts';

function makeBaseStrategy(overrides: Partial<TradingStrategy> = {}): TradingStrategy {
  return {
    id: 'test_strat',
    name: 'Test Strategy',
    description: 'Regression test strategy',
    assetClass: 'EQUITIES',
    direction: 'LONG',
    entryLogic: 'ALL',
    entryRules: [
      {
        id: 'r1',
        leftIndicator: 'SMA',
        leftPeriod: 1,
        operator: 'GREATER_THAN',
        rightType: 'VALUE',
        rightValue: 105,
      },
    ],
    exitLogic: 'ANY',
    exitRules: [
      {
        id: 'x1',
        leftIndicator: 'SMA',
        leftPeriod: 1,
        operator: 'LESS_THAN',
        rightType: 'VALUE',
        rightValue: 95,
      },
    ],
    risk: {
      stopLossType: 'NONE',
      stopLossValue: 0,
      takeProfitType: 'NONE',
      takeProfitValue: 0,
    },
    sizing: {
      type: 'FIXED_CASH',
      value: 10_000,
    },
    ...overrides,
  };
}

function makeBaseParams(overrides: Partial<BacktestParameters> & { spreadBps?: number } = {}): BacktestParameters {
  return {
    initialCapital: 100_000,
    commissionBps: 0,
    commissionFixedPerTrade: 0,
    slippageBps: 0,
    benchmarkSymbol: 'TEST',
    ...overrides,
    spreadBps: overrides.spreadBps ?? 0,
  } as BacktestParameters;
}

// ============================================================================
// TEST 1: Synthetic vs. Genuine Dataset Provenance
// ============================================================================
{
  const keys = Object.keys(PRELOADED_DATASETS);
  assert(keys.length > 0, 'PRELOADED_DATASETS must not be empty');
  for (const key of keys) {
    const info = PRELOADED_DATASETS[key].info;
    assert.strictEqual(info.dataOrigin, 'SYNTHETIC_GBM', `${key} must have dataOrigin=SYNTHETIC_GBM`);
    assert.strictEqual(info.isSynthetic, true, `${key} must have isSynthetic=true`);
    assert.strictEqual(info.qualifiesForRealMarketValidation, false, `${key} must not qualify for real validation`);
    assert.strictEqual(isDatasetQualifiedForRealValidation(info), false, `${key} helper must return false`);
  }

  const csvSample = [
    'date,open,high,low,close,volume',
    '2025-01-01,100,102,99,101,1000',
    '2025-01-02,101,103,100,102,1100',
    '2025-01-03,102,104,101,103,1200',
    '2025-01-04,103,105,102,104,1300',
    '2025-01-05,104,106,103,105,1400',
  ].join('\n');
  const parsedCsv = parseCSVData(csvSample, 'REAL_CSV');
  assert.strictEqual(parsedCsv.info.dataOrigin, 'HISTORICAL_CSV');
  assert.strictEqual(parsedCsv.info.isSynthetic, false);
  assert.strictEqual(isDatasetQualifiedForRealValidation(parsedCsv.info), true);

  const marketFeedInfo: DatasetInfo = {
    symbol: 'AAPL_FEED',
    name: 'AAPL Live Feed',
    assetClass: 'Equities',
    description: 'Genuine market feed',
    startDate: '2025-01-01',
    endDate: '2025-01-05',
    barsCount: 5,
    dataOrigin: 'MARKET_FEED',
    isSynthetic: false,
    qualifiesForRealMarketValidation: true,
  };
  assert.strictEqual(isDatasetQualifiedForRealValidation(marketFeedInfo), true);
  console.log('PASS [1/7] Synthetic vs. genuine dataset provenance & validation gate');
}

// ============================================================================
// TEST 2 & 3: No Same-Bar Close Execution & Next-Bar Open Execution Timing
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-01-01', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { date: '2025-01-02', open: 100, high: 108, low: 100, close: 107, volume: 1000 }, // Signal triggers at close (>105)
    { date: '2025-01-03', open: 110, high: 112, low: 109, close: 111, volume: 1000 }, // Must enter at open = 110
    { date: '2025-01-04', open: 111, high: 111, low: 90, close: 92, volume: 1000 },   // Exit signal at close (<95)
    { date: '2025-01-05', open: 91, high: 93, low: 90, close: 92, volume: 1000 },     // Must exit at open = 91
  ];

  const engine = new BacktestEngine(bars, makeBaseStrategy(), makeBaseParams({ spreadBps: 0, slippageBps: 0 }));
  const res = engine.run();
  assert.strictEqual(res.trades.length, 1, 'Expected exactly 1 trade');
  const t = res.trades[0];
  assert.strictEqual(t.entryDate, '2025-01-03', 'Entry must occur on next bar (2025-01-03), NOT signal bar (2025-01-02)');
  assert.strictEqual(t.entryPrice, 110, 'Entry must fill at next bar open (110), NOT signal bar close (107)');
  assert.strictEqual(t.exitDate, '2025-01-05', 'Exit must occur on next bar (2025-01-05), NOT signal bar (2025-01-04)');
  assert.strictEqual(t.exitPrice, 91, 'Exit must fill at next bar open (91), NOT signal bar close (92)');
  console.log('PASS [2/7 & 3/7] No same-bar close execution + Next-bar open execution timing');
}

// ============================================================================
// TEST 4: Gap-Through Adverse Stop-Loss Fill
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-01-01', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { date: '2025-01-02', open: 100, high: 108, low: 100, close: 107, volume: 1000 }, // Entry signal
    { date: '2025-01-03', open: 100, high: 101, low: 99, close: 100, volume: 1000 },  // Enters at 100, SL = 95 (5%)
    { date: '2025-01-04', open: 88, high: 90, low: 85, close: 89, volume: 1000 },   // Gaps down below SL=95 -> fills at 88
  ];

  const strat = makeBaseStrategy({
    exitRules: [],
    risk: { stopLossType: 'PERCENT', stopLossValue: 5, takeProfitType: 'NONE', takeProfitValue: 0 },
  });
  const res = new BacktestEngine(bars, strat, makeBaseParams({ spreadBps: 0, slippageBps: 0 })).run();
  assert.strictEqual(res.trades.length, 1);
  assert.strictEqual(res.trades[0].exitReason, 'STOP_LOSS');
  assert.strictEqual(res.trades[0].exitPrice, 88, 'Gap-down below SL (95) must fill adversely at bar open (88)');
  console.log('PASS [4/7] Gap-through adverse stop-loss fill');
}

// ============================================================================
// TEST 5: Stop-Loss vs. Take-Profit Intrabar Conflict (Conservative SL-First)
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-01-01', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { date: '2025-01-02', open: 100, high: 108, low: 100, close: 107, volume: 1000 }, // Entry signal
    { date: '2025-01-03', open: 100, high: 101, low: 99, close: 100, volume: 1000 },  // Enters at 100, SL=95, TP=105
    { date: '2025-01-04', open: 100, high: 110, low: 90, close: 102, volume: 1000 }, // Both SL (95) & TP (105) breached
  ];

  const strat = makeBaseStrategy({
    exitRules: [],
    risk: { stopLossType: 'PERCENT', stopLossValue: 5, takeProfitType: 'PERCENT', takeProfitValue: 5 },
  });
  const res = new BacktestEngine(bars, strat, makeBaseParams({ spreadBps: 0, slippageBps: 0 })).run();
  assert.strictEqual(res.trades.length, 1);
  assert.strictEqual(res.trades[0].exitReason, 'STOP_LOSS', 'When both SL and TP are hit intrabar, SL must win conservatively');
  assert.strictEqual(res.trades[0].exitPrice, 95);
  console.log('PASS [5/7] Stop-loss vs. take-profit intrabar conflict (SL-first)');
}

// ============================================================================
// TEST 6: Trailing-Stop Intrabar Sequencing (Current-Bar High Not Assumed Before Low)
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-01-01', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { date: '2025-01-02', open: 100, high: 108, low: 100, close: 107, volume: 1000 }, // Entry signal
    { date: '2025-01-03', open: 100, high: 100, low: 99, close: 100, volume: 1000 },  // Enters at 100 (watermark=100, trail=95)
    // Current bar has high=120 (would raise trail to 114 if updated BEFORE checking low!) and low=97 (above prior trail 95)
    { date: '2025-01-04', open: 100, high: 120, low: 97, close: 118, volume: 1000 },
    { date: '2025-01-05', open: 118, high: 119, low: 117, close: 118, volume: 1000 },
  ];

  const strat = makeBaseStrategy({
    exitRules: [],
    risk: { stopLossType: 'TRAILING_PERCENT', stopLossValue: 5, takeProfitType: 'NONE', takeProfitValue: 0 },
  });
  const res = new BacktestEngine(bars, strat, makeBaseParams({ spreadBps: 0, slippageBps: 0 })).run();
  assert.strictEqual(res.trades.length, 1);
  assert.strictEqual(
    res.trades[0].exitReason,
    'END_OF_SIMULATION',
    'Bar 2025-01-04 low=97 must NOT trigger trailing stop at 114 using same-bar high=120'
  );
  console.log('PASS [6/7] Trailing-stop intrabar sequencing (uses prior-bar watermark)');
}

// ============================================================================
// TEST 7: Separate Bid/Ask Spread + Slippage + Commission Included in Net PnL
// ============================================================================
{
  const bars: OHLCVBar[] = [
    { date: '2025-01-01', open: 100, high: 101, low: 99, close: 100, volume: 1000 },
    { date: '2025-01-02', open: 100, high: 108, low: 100, close: 107, volume: 1000 }, // Entry signal
    { date: '2025-01-03', open: 100, high: 101, low: 99, close: 100, volume: 1000 },  // Enters at 100
    { date: '2025-01-04', open: 100, high: 101, low: 90, close: 92, volume: 1000 },   // Exit signal
    { date: '2025-01-05', open: 100, high: 101, low: 99, close: 100, volume: 1000 },  // Exits at 100 (flat price)
  ];

  const res = new BacktestEngine(
    bars,
    makeBaseStrategy(),
    makeBaseParams({ spreadBps: 20, slippageBps: 10, commissionBps: 5, commissionFixedPerTrade: 2 })
  ).run();

  assert.strictEqual(res.trades.length, 1);
  const t = res.trades[0];
  // Half-spread (10 bps) + slippage (10 bps) = 20 bps adverse on BUY -> 100.20, and 20 bps adverse on SELL -> 99.80
  assert.strictEqual(t.entryPrice, 100.2, `Expected entryPrice 100.20 with 20bps spread + 10bps slip, got ${t.entryPrice}`);
  assert.strictEqual(t.exitPrice, 99.8, `Expected exitPrice 99.80 with 20bps spread + 10bps slip, got ${t.exitPrice}`);
  assert(t.pnl < 0, `Flat-price round trip with spread, slippage & commissions must have negative net PnL (got ${t.pnl})`);
  assert(res.metrics.totalCommissions > 0, 'Total commissions must be > 0');
  assert(res.metrics.totalSlippage > 0, 'Total spread + slippage cost must be > 0');
  console.log('PASS [7/7] Separate bid/ask spread + slippage + commission reflected in net PnL');
}

console.log('ALL 7/7 CRITICAL FIX PHASE 1 REGRESSION TESTS PASSED.');
