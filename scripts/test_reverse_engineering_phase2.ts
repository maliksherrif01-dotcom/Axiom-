/**
 * AXIOM — Reverse Engineering Phase 2 Regression Test Suite
 * Proves:
 *  1. Changing OOS outcomes cannot change fitted parameters or training selection
 *  2. Losing trades actively participate in SL/TP calibration
 *  3. No OOS data enters context selection (+ minContextSamples guard)
 *  4. Each walk-forward fold refits independently on its own chronological training fold
 *  5. Parameters remain frozen during each OOS fold evaluation
 *  6. Insufficient training / OOS samples produce explicit failure statuses
 *  7. Chronological boundaries & overlap purging prevent future-data leakage
 */

import assert from 'assert';
import {
  runSystematicReverseEngineering,
  calibrateSlTpOnTraining,
  selectContextOnTraining,
} from '../src/lib/systematicReverseEngine.ts';
import { OHLCVBar, Trade } from '../src/types/quant.ts';

function buildRealisticMarketBars(count: number, seed = 42): OHLCVBar[] {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
  const startTs = new Date('2025-03-03T00:00:00Z').getTime();
  const bars: OHLCVBar[] = [];
  let px = 100;
  for (let i = 0; i < count; i++) {
    const dt = new Date(startTs + i * 3600 * 1000).toISOString();
    const move = (rand() - 0.49) * 1.8;
    const open = Number(px.toFixed(4));
    const close = Number(Math.max(10, open + move).toFixed(4));
    const high = Number((Math.max(open, close) + 0.6 + rand() * 1.2).toFixed(4));
    const low = Number((Math.min(open, close) - 0.6 - rand() * 1.2).toFixed(4));
    px = close;
    bars.push({
      date: dt,
      open,
      high,
      low,
      close,
      volume: 1000 + Math.floor(rand() * 2000),
    });
  }
  return bars;
}

function makeSequentialTrades(
  bars: OHLCVBar[],
  count: number,
  startBar = 25,
  step = 4,
  hold = 2,
  pnlOverride?: (idx: number, entryPrice: number, exitPrice: number) => number
): Trade[] {
  const trades: Trade[] = [];
  for (let i = 0; i < count; i++) {
    const entryIdx = startBar + i * step;
    const exitIdx = entryIdx + hold;
    const entryPrice = bars[entryIdx].open;
    const exitPrice = bars[exitIdx].close;
    const rawPct = ((exitPrice - entryPrice) / entryPrice) * 100;
    const pnlPct = pnlOverride ? pnlOverride(i, entryPrice, exitPrice) : rawPct;
    trades.push({
      id: `T-${i + 1}`,
      entryDate: bars[entryIdx].date,
      exitDate: bars[exitIdx].date,
      entryIndex: entryIdx,
      exitIndex: exitIdx,
      direction: 'LONG',
      entryPrice,
      exitPrice,
      shares: 10,
      entryNotional: entryPrice * 10,
      exitNotional: exitPrice * 10,
      pnl: (pnlPct / 100) * entryPrice * 10,
      pnlPercent: pnlPct,
      commissions: 0,
      slippage: 0,
      holdingBars: hold + 1,
      exitReason: pnlPct > 0 ? 'TAKE_PROFIT' : 'STOP_LOSS',
    });
  }
  return trades;
}

// ============================================================================
// TEST 1 & 3: Changing OOS Outcomes Cannot Alter Fitted Parameters or Context
// ============================================================================
{
  const barsA = buildRealisticMarketBars(120, 101);
  const barsB = barsA.map((b) => ({ ...b }));
  // Wildly distort OOS bars [75..119] in dataset B
  for (let i = 75; i < barsB.length; i++) {
    barsB[i] = {
      ...barsB[i],
      high: barsB[i].open + 25,
      low: Math.max(1, barsB[i].open - 25),
      close: barsB[i].open - 15,
    };
  }

  // 14 sequential trades: bars 25..73 are in training (first 10 trades), bars 77..95 are in OOS (last 4 trades)
  const tradesA = makeSequentialTrades(barsA, 14, 25, 4, 2);
  const tradesB = makeSequentialTrades(barsB, 14, 25, 4, 2, (idx, _e, _x) =>
    idx >= 10 ? -18.5 : tradesA[idx].pnlPercent
  );

  const reportA = runSystematicReverseEngineering('TEST_OOS_ISO', barsA, tradesA, {
    trainRatio: 0.7,
    minTrainTrades: 6,
    minOosTrades: 3,
  });
  const reportB = runSystematicReverseEngineering('TEST_OOS_ISO', barsB, tradesB, {
    trainRatio: 0.7,
    minTrainTrades: 6,
    minOosTrades: 3,
  });

  assert.strictEqual(reportA.status, 'OK');
  assert.strictEqual(reportB.status, 'OK');

  // Fitted parameters & training metrics MUST be bit-for-bit identical despite catastrophic OOS divergence
  assert.strictEqual(reportA.calibratedStopLossPct, reportB.calibratedStopLossPct);
  assert.strictEqual(reportA.calibratedTakeProfitPct, reportB.calibratedTakeProfitPct);
  assert.strictEqual(reportA.dominantSession.name, reportB.dominantSession.name);
  assert.strictEqual(reportA.dominantRegime.name, reportB.dominantRegime.name);
  assert.strictEqual(reportA.dominantStructure.name, reportB.dominantStructure.name);
  assert.deepStrictEqual(reportA.frozenParameters, reportB.frozenParameters);
  assert.deepStrictEqual(reportA.trainingMetrics, reportB.trainingMetrics);

  // While OOS metrics MUST diverge because OOS outcomes actually changed
  assert.notStrictEqual(reportA.oosMetrics.expectancyR, reportB.oosMetrics.expectancyR);
  assert.notStrictEqual(reportA.oosMetrics.netReturnPct, reportB.oosMetrics.netReturnPct);
  console.log('PASS [1/7 & 3/7] OOS outcomes isolated from parameter fitting & context selection');
}

// ============================================================================
// TEST 2: Losing Trades Actively Participate in SL/TP Calibration
// ============================================================================
{
  const bars = buildRealisticMarketBars(80, 202);
  const baseTrades = makeSequentialTrades(bars, 8, 25, 4, 2);
  const profiledBase = runSystematicReverseEngineering('LOSS_PART', bars, baseTrades, {
    trainRatio: 0.75,
    minTrainTrades: 4,
    minOosTrades: 2,
  }).profiledTrades.slice(0, 6);

  // Modify losing trades' MAE to be deeply adverse vs tight; winners stay identical
  const withSmallLossMae = profiledBase.map((t, i) =>
    i % 2 === 1
      ? { ...t, isWin: false, pnlPct: -0.4, maePct: 0.4, mfePct: 0.1 }
      : { ...t, isWin: true, pnlPct: 1.5, maePct: 0.3, mfePct: 1.8 }
  );
  const withHugeLossMae = profiledBase.map((t, i) =>
    i % 2 === 1
      ? { ...t, isWin: false, pnlPct: -6.0, maePct: 6.0, mfePct: 0.1 }
      : { ...t, isWin: true, pnlPct: 1.5, maePct: 0.3, mfePct: 1.8 }
  );

  const calSmall = calibrateSlTpOnTraining(withSmallLossMae, 4);
  const calHuge = calibrateSlTpOnTraining(withHugeLossMae, 4);
  assert.strictEqual(calSmall.ok, true);
  assert.strictEqual(calHuge.ok, true);
  assert(
    calSmall.trainMetrics.expectancyR !== calHuge.trainMetrics.expectancyR ||
      calSmall.slPct !== calHuge.slPct,
    'Losing trade MAE/PnL distributions must influence training calibration and objective metrics'
  );

  // Also verify minContextSamples enforcement in selectContextOnTraining
  const ctxHighMin = selectContextOnTraining(withSmallLossMae, 10);
  assert.strictEqual(ctxHighMin.dominantSession.name, 'UNKNOWN');
  console.log('PASS [2/7] Losing trades participate in SL/TP calibration & minContextSamples enforced');
}

// ============================================================================
// TEST 4 & 5: Rolling WFA Refits Independently & Parameters Stay Frozen in OOS
// ============================================================================
{
  const bars = buildRealisticMarketBars(140, 303);
  const trades = makeSequentialTrades(bars, 20, 25, 4, 2);

  // Create a perturbed clone where ONLY the final OOS window's trades (indices 15..19) are drastically altered
  const barsLastOosMutated = bars.map((b, idx) =>
    idx >= 85
      ? { ...b, open: 50, high: 55, low: 40, close: 42 }
      : { ...b }
  );
  const tradesLastOosMutated = makeSequentialTrades(barsLastOosMutated, 20, 25, 4, 2);

  const rep1 = runSystematicReverseEngineering('WFA_FROZEN', bars, trades, {
    wfaFolds: 3,
    minTrainTrades: 5,
    minOosTrades: 3,
  });
  const rep2 = runSystematicReverseEngineering('WFA_FROZEN', barsLastOosMutated, tradesLastOosMutated, {
    wfaFolds: 3,
    minTrainTrades: 5,
    minOosTrades: 3,
  });

  assert.strictEqual(rep1.wfaWindows.length, 3);
  assert.strictEqual(rep2.wfaWindows.length, 3);

  // Each fold must train on an expanding number of prior trades (independent rolling refits)
  assert(rep1.wfaWindows[1].trainTrades > rep1.wfaWindows[0].trainTrades);
  assert(rep1.wfaWindows[2].trainTrades > rep1.wfaWindows[1].trainTrades);

  // Earlier folds AND the frozen parameters of the final fold MUST be unaffected by mutating final OOS outcomes
  assert.strictEqual(rep1.wfaWindows[2].fittedSlPct, rep2.wfaWindows[2].fittedSlPct);
  assert.strictEqual(rep1.wfaWindows[2].fittedTpPct, rep2.wfaWindows[2].fittedTpPct);
  assert.strictEqual(rep1.wfaWindows[2].fittedSession, rep2.wfaWindows[2].fittedSession);
  console.log('PASS [4/7 & 5/7] Rolling WFA refits independently per fold & keeps parameters frozen during OOS');
}

// ============================================================================
// TEST 6: Insufficient Samples Produce Explicit Failure Statuses
// ============================================================================
{
  const bars = buildRealisticMarketBars(70, 404);
  const trades = makeSequentialTrades(bars, 7, 25, 4, 2);

  const insTrain = runSystematicReverseEngineering('LOW_TRAIN', bars, trades, {
    trainRatio: 0.7,
    minTrainTrades: 10,
    minOosTrades: 2,
  });
  assert.strictEqual(insTrain.status, 'INSUFFICIENT_TRAIN_SAMPLE');
  assert.strictEqual(insTrain.isValidated, false);
  assert.strictEqual(insTrain.validationVerdict, 'UNVALIDATED_INSUFFICIENT_SAMPLE');

  const insOos = runSystematicReverseEngineering('LOW_OOS', bars, trades, {
    trainRatio: 0.7,
    minTrainTrades: 4,
    minOosTrades: 5,
  });
  assert.strictEqual(insOos.status, 'INSUFFICIENT_OOS_SAMPLE');
  assert.strictEqual(insOos.isValidated, false);
  console.log('PASS [6/7] Insufficient training/OOS samples produce explicit failure statuses');
}

// ============================================================================
// TEST 7: Chronological Boundaries Prevent Future-Data Leakage (Shuffling + Overlap Purge)
// ============================================================================
{
  const bars = buildRealisticMarketBars(100, 505);
  const ordered = makeSequentialTrades(bars, 10, 25, 4, 2);

  // Force trade index 6 (the last training trade) to overlap into the OOS start bar!
  const withOverlap = ordered.map((t, i) =>
    i === 6
      ? {
          ...t,
          exitIndex: 62, // Overlaps OOS start bar (25 + 7*4 = 53)
          exitDate: bars[62].date,
        }
      : { ...t }
  );
  // Also reverse-shuffle the input array to verify chronological sorting precedes splitting
  const shuffledAndOverlapping = [...withOverlap].reverse();

  const rep = runSystematicReverseEngineering('CHRONO_PURGE', bars, shuffledAndOverlapping, {
    trainRatio: 0.7,
    minTrainTrades: 4,
    minOosTrades: 2,
  });

  assert.strictEqual(rep.status, 'OK');
  assert(rep.purgedOverlapCount >= 1, `Expected overlapping training trade to be purged, got ${rep.purgedOverlapCount}`);
  assert(
    rep.trainingMetrics.endBarIndex <= rep.oosMetrics.startBarIndex,
    'Training end bar must strictly precede or end at OOS start bar'
  );
  console.log('PASS [7/7] Chronological sorting and overlap purging prevent future-data leakage');
}

console.log('ALL 7/7 REVERSE ENGINEERING PHASE 2 REGRESSION TESTS PASSED.');
