/**
 * Axiom Quant AI - Systematic Edge & Reverse Engineering Engine
 * Phase 1: Authentic Trade Analysis (Genuine OHLCV MAE/MFE, Causal Context, Provenance)
 * Phase 2: OOS Integrity & Rolling Walk-Forward Validation (Zero Training/OOS Contamination)
 *
 * LIVE_TRADING=false | DEMO_ONLY=true
 */

import { OHLCVBar, Trade } from '../types/quant';

export type SessionWindow = 'ASIA' | 'LONDON_OPEN' | 'NY_KILLZONE' | 'NY_PM' | 'UNKNOWN';
export type VolRegime = 'ATR_EXPANSION' | 'ATR_COMPRESSION' | 'UNKNOWN';
export type StructuralTag = 'LIQUIDITY_SWEEP' | 'FVG_IMBALANCE' | 'HVN_MAGNET' | 'MEAN_REVERT' | 'UNKNOWN';
export type ReverseEngineeringStatus =
  | 'OK'
  | 'INSUFFICIENT_TRADES'
  | 'INSUFFICIENT_DATA'
  | 'INSUFFICIENT_TRAIN_SAMPLE'
  | 'INSUFFICIENT_OOS_SAMPLE';
export type TradeOrigin = 'SIMULATED_BACKTEST' | 'BROKER_EXECUTION';
export type ValidationVerdict = 'OOS_PASSED' | 'OOS_UNSTABLE' | 'OOS_FAILED' | 'UNVALIDATED_INSUFFICIENT_SAMPLE';

export interface ProfiledTrade {
  id: string;
  side: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  pnlPct: number;
  isWin: boolean;
  session: SessionWindow;
  volRegime: VolRegime;
  structure: StructuralTag;
  maePrice: number;
  mfePrice: number;
  maePct: number;
  mfePct: number;
  rMultiple: number;
  entryBarIndex: number;
  exitBarIndex: number;
  barsHeld: number;
  tradeOrigin: TradeOrigin;
}

export interface PartitionMetrics {
  label: 'TRAINING' | 'VALIDATION_WFA' | 'OUT_OF_SAMPLE';
  tradeCount: number;
  coveragePct: number;
  winRatePct: number;
  avgRewardRisk: number;
  expectancyR: number;
  netReturnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  startBarIndex: number;
  endBarIndex: number;
}

export interface FrozenParameters {
  calibratedStopLossPct: number;
  calibratedTakeProfitPct: number;
  selectedSession: SessionWindow;
  selectedRegime: VolRegime;
  selectedStructure: StructuralTag;
  fittedOnTradeCount: number;
  fittedUpToBarIndex: number;
  selectionBasis: 'TRAINING_ONLY';
}

export interface WalkForwardWindow {
  windowIndex: number;
  trainTrades: number;
  trades: number; // OOS test trades in this fold
  trainStartBarIndex: number;
  trainEndBarIndex: number;
  testStartBarIndex: number;
  testEndBarIndex: number;
  fittedSlPct: number;
  fittedTpPct: number;
  fittedSession: SessionWindow;
  fittedRegime: VolRegime;
  fittedStructure: StructuralTag;
  winRatePct: number;
  expectancyR: number;
  returnPct: number;
  profitFactor: number;
  maxDrawdownPct: number;
  insufficientSample: boolean;
  passed: boolean;
}

export interface SelfDiagnosisAction {
  severity: 'OPTIMAL' | 'ADJUST' | 'CRITICAL';
  metric: string;
  finding: string;
  recommendation: string;
}

export interface ReverseEngineeringOptions {
  tradeOrigin?: TradeOrigin;
  trainRatio?: number; // Default 0.70
  minTrainTrades?: number; // Default 4
  minOosTrades?: number; // Default 2
  minContextSamples?: number; // Default 2
  wfaFolds?: number; // Default 3
}

export interface SystematicReverseEngineeringReport {
  status: ReverseEngineeringStatus;
  statusReason: string;
  validationVerdict: ValidationVerdict;
  isValidated: boolean;
  tradeOrigin: TradeOrigin;
  unmatchedTradesCount: number;
  purgedOverlapCount: number;
  symbol: string;
  sampleSize: number;
  profiledTrades: ProfiledTrade[];
  // Phase 1: Genuine MAE/MFE & Context (Training-fitted only)
  avgWinMaePct: number;
  p90WinMaePct: number;
  avgWinMfePct: number;
  p75WinMfePct: number;
  calibratedStopLossPct: number;
  calibratedTakeProfitPct: number;
  dominantSession: { name: SessionWindow; winRatePct: number; count: number };
  dominantRegime: { name: VolRegime; winRatePct: number; count: number };
  dominantStructure: { name: StructuralTag; winRatePct: number; count: number };
  frozenParameters: FrozenParameters | null;
  // Phase 2: Hypothesis
  hypothesisTitle: string;
  hypothesisRationale: string;
  // Phase 3: Code
  pythonCode: string;
  mql5Code: string;
  // Phase 4: Strict Separated Validation Metrics
  trainingMetrics: PartitionMetrics;
  oosMetrics: PartitionMetrics;
  validationSummary: {
    foldsRequested: number;
    foldsEvaluated: number;
    foldsPassed: number;
    passRatePct: number;
    aggregateOosExpectancyR: number;
    aggregateOosReturnPct: number;
    aggregateOosMaxDrawdownPct: number;
    isUnstable: boolean;
    stabilityNote: string;
  };
  oosFilteredEvaluation: {
    matchingTrades: number;
    winRatePct: number;
    expectancyR: number;
    netReturnPct: number;
    maxDrawdownPct: number;
  };
  // Legacy summary aliases (computed honestly from separated partitions)
  winRatePct: number;
  avgRewardRisk: number;
  expectancyR: number;
  profitFactor: number;
  inSampleExpectancyR: number;
  outOfSampleExpectancyR: number;
  oosRetentionPct: number;
  wfaWindows: WalkForwardWindow[];
  wfaPassRatePct: number;
  monteCarloMedianReturnPct: number;
  monteCarloP95MaxDdPct: number;
  monteCarloRuinProbPct: number;
  // Self-Diagnosis
  healthScore: number;
  diagnostics: SelfDiagnosisAction[];
}

export const MIN_TRADES_REQUIRED = 6;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

/**
 * Genuine UTC session classification.
 * Returns UNKNOWN when timestamp is missing, invalid, or date-only (YYYY-MM-DD).
 */
export function classifyUtcSession(dateStr?: string | null): SessionWindow {
  if (!dateStr || typeof dateStr !== 'string') return 'UNKNOWN';
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'UNKNOWN';
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return 'UNKNOWN';

  const hour = parsed.getUTCHours();
  if (hour >= 0 && hour < 7) return 'ASIA';
  if (hour >= 7 && hour < 12) return 'LONDON_OPEN';
  if (hour >= 12 && hour < 17) return 'NY_KILLZONE';
  return 'NY_PM';
}

/**
 * Strictly causal ATR volatility regime classification using only bars <= entryIdx.
 */
export function classifyVolRegime(bars: OHLCVBar[], entryIdx: number): VolRegime {
  if (!bars || entryIdx < 20 || entryIdx >= bars.length) return 'UNKNOWN';

  const trueRange = (i: number) => {
    const b = bars[i];
    if (i === 0) return Math.max(0, b.high - b.low);
    const prevClose = bars[i - 1].close;
    return Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
  };

  let shortSum = 0;
  for (let i = entryIdx - 13; i <= entryIdx; i++) {
    shortSum += trueRange(i);
  }
  const atr14 = shortSum / 14;

  const baseStart = Math.max(0, entryIdx - 39);
  const baseCount = entryIdx - baseStart + 1;
  let baseSum = 0;
  for (let i = baseStart; i <= entryIdx; i++) {
    baseSum += trueRange(i);
  }
  const baselineAtr = baseSum / baseCount;
  if (baselineAtr <= 1e-12) return 'UNKNOWN';

  return atr14 >= baselineAtr * 1.05 ? 'ATR_EXPANSION' : 'ATR_COMPRESSION';
}

/**
 * Strictly causal market-structure classification using only bars <= entryIdx.
 */
export function classifyCausalStructure(bars: OHLCVBar[], entryIdx: number): StructuralTag {
  if (!bars || entryIdx < 15 || entryIdx >= bars.length) return 'UNKNOWN';

  const curr = bars[entryIdx];
  const prior10 = bars.slice(entryIdx - 10, entryIdx);
  const prior10Low = Math.min(...prior10.map((b) => b.low));
  const prior10High = Math.max(...prior10.map((b) => b.high));

  if ((curr.low < prior10Low && curr.close > prior10Low) || (curr.high > prior10High && curr.close < prior10High)) {
    return 'LIQUIDITY_SWEEP';
  }

  const b2 = bars[entryIdx - 2];
  if (curr.low > b2.high || curr.high < b2.low) {
    return 'FVG_IMBALANCE';
  }

  const prior12 = bars.slice(entryIdx - 12, entryIdx);
  const mu = prior12.reduce((s, b) => s + b.close, 0) / prior12.length;
  const variance = prior12.reduce((s, b) => s + (b.close - mu) ** 2, 0) / prior12.length;
  const sd = Math.sqrt(variance);
  if (sd > 1e-12 && Math.abs((curr.close - mu) / sd) >= 1.5) {
    return 'MEAN_REVERT';
  }

  const prior14 = bars.slice(entryIdx - 14, entryIdx);
  const avgVol = prior14.reduce((s, b) => s + (b.volume || 0), 0) / prior14.length;
  const avgRange = prior14.reduce((s, b) => s + (b.high - b.low), 0) / prior14.length;
  if (avgVol > 0 && curr.volume >= avgVol * 1.5 && Math.abs(curr.close - mu) <= Math.max(1e-9, avgRange * 0.5)) {
    return 'HVN_MAGNET';
  }

  return 'UNKNOWN';
}

function resolveBarIndex(bars: OHLCVBar[], explicitIdx?: number, dateStr?: string): number {
  if (typeof explicitIdx === 'number' && Number.isInteger(explicitIdx) && explicitIdx >= 0 && explicitIdx < bars.length) {
    return explicitIdx;
  }
  if (!dateStr) return -1;
  const exact = bars.findIndex((b) => b.date === dateStr);
  if (exact !== -1) return exact;
  const targetTs = new Date(dateStr).getTime();
  if (Number.isNaN(targetTs)) return -1;
  return bars.findIndex((b) => new Date(b.date).getTime() === targetTs);
}

/**
 * Genuine intra-trade MAE and MFE in both price and percentage units from actual OHLCV bars.
 */
export function computeGenuineMaeMfe(
  bars: OHLCVBar[],
  side: 'LONG' | 'SHORT',
  entryPrice: number,
  entryIdx: number,
  exitIdx: number
): { maePrice: number; mfePrice: number; maePct: number; mfePct: number } | null {
  if (!bars || bars.length === 0 || entryPrice <= 0) return null;
  if (entryIdx < 0 || exitIdx < entryIdx || exitIdx >= bars.length) return null;

  let maePrice = 0;
  let mfePrice = 0;

  for (let i = entryIdx; i <= exitIdx; i++) {
    const b = bars[i];
    if (!Number.isFinite(b.high) || !Number.isFinite(b.low)) return null;
    if (side === 'LONG') {
      const adv = Math.max(0, entryPrice - b.low);
      const fav = Math.max(0, b.high - entryPrice);
      if (adv > maePrice) maePrice = adv;
      if (fav > mfePrice) mfePrice = fav;
    } else {
      const adv = Math.max(0, b.high - entryPrice);
      const fav = Math.max(0, entryPrice - b.low);
      if (adv > maePrice) maePrice = adv;
      if (fav > mfePrice) mfePrice = fav;
    }
  }

  return {
    maePrice,
    mfePrice,
    maePct: (maePrice / entryPrice) * 100,
    mfePct: (mfePrice / entryPrice) * 100,
  };
}

/**
 * Evaluates a candidate (SL%, TP%) pair against a slice of trades using conservative SL-first ordering
 * and including BOTH winning and losing trades.
 */
export function evaluateTradeSliceWithSlTp(
  trades: ProfiledTrade[],
  slPct: number,
  tpPct: number,
  label: PartitionMetrics['label'] = 'OUT_OF_SAMPLE',
  totalSampleCount: number = trades.length
): PartitionMetrics {
  if (trades.length === 0) {
    return {
      label,
      tradeCount: 0,
      coveragePct: 0,
      winRatePct: 0,
      avgRewardRisk: 0,
      expectancyR: 0,
      netReturnPct: 0,
      profitFactor: 0,
      maxDrawdownPct: 0,
      startBarIndex: -1,
      endBarIndex: -1,
    };
  }

  let eq = 1.0;
  let peak = 1.0;
  let maxDd = 0;
  const simPnls: number[] = [];

  for (const t of trades) {
    let simPnl = t.pnlPct;
    if (slPct > 0 && tpPct > 0) {
      if (t.maePct >= slPct && t.mfePct >= tpPct) {
        // Conservative worst-case assumption when intrabar order between SL and TP is unknown
        simPnl = -slPct;
      } else if (t.maePct >= slPct) {
        simPnl = -slPct;
      } else if (t.mfePct >= tpPct) {
        simPnl = tpPct;
      }
    } else if (slPct > 0 && t.maePct >= slPct) {
      simPnl = -slPct;
    } else if (tpPct > 0 && t.mfePct >= tpPct) {
      simPnl = tpPct;
    }

    simPnls.push(simPnl);
    eq *= 1 + simPnl / 100;
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  const wins = simPnls.filter((p) => p > 0);
  const losses = simPnls.filter((p) => p <= 0);
  const winRate = wins.length / simPnls.length;
  const lossRate = 1 - winRate;
  const avgWin = wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0;
  const avgLoss = losses.length ? losses.reduce((a, b) => a + Math.abs(b), 0) / losses.length : 0;
  const riskUnit = avgLoss > 1e-6 ? avgLoss : slPct > 0 ? slPct : 0.25;
  const avgRewardRisk = riskUnit > 1e-6 ? avgWin / riskUnit : 0;
  const expectancyR = riskUnit > 1e-6 ? winRate * avgRewardRisk - lossRate * (avgLoss > 1e-6 ? 1.0 : 0) : 0;

  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = losses.reduce((a, b) => a + Math.abs(b), 0);
  const profitFactor = grossLoss > 1e-6 ? grossWin / grossLoss : grossWin > 0 ? 3.0 : 0;
  const netReturnPct = (eq - 1) * 100;

  return {
    label,
    tradeCount: trades.length,
    coveragePct: totalSampleCount > 0 ? (trades.length / totalSampleCount) * 100 : 0,
    winRatePct: winRate * 100,
    avgRewardRisk,
    expectancyR,
    netReturnPct,
    profitFactor,
    maxDrawdownPct: maxDd,
    startBarIndex: trades[0].entryBarIndex,
    endBarIndex: trades[trades.length - 1].exitBarIndex,
  };
}

/**
 * Raw un-parameterized partition metrics (when evaluating raw realized trade returns).
 */
export function computeRawPartitionMetrics(
  trades: ProfiledTrade[],
  label: PartitionMetrics['label'],
  totalSampleCount: number
): PartitionMetrics {
  return evaluateTradeSliceWithSlTp(trades, 0, 0, label, totalSampleCount);
}

/**
 * Calibrates SL and TP strictly on TRAINING trades, incorporating BOTH winning and losing trades,
 * optimizing risk-adjusted expectancy + drawdown control rather than win rate alone.
 */
export function calibrateSlTpOnTraining(
  trainTrades: ProfiledTrade[],
  minTrainTrades: number = 4
): {
  ok: boolean;
  slPct: number;
  tpPct: number;
  avgWinMaePct: number;
  p90WinMaePct: number;
  avgWinMfePct: number;
  p75WinMfePct: number;
  trainMetrics: PartitionMetrics;
} {
  if (trainTrades.length < minTrainTrades) {
    return {
      ok: false,
      slPct: 0,
      tpPct: 0,
      avgWinMaePct: 0,
      p90WinMaePct: 0,
      avgWinMfePct: 0,
      p75WinMfePct: 0,
      trainMetrics: evaluateTradeSliceWithSlTp(trainTrades, 0, 0, 'TRAINING', trainTrades.length),
    };
  }

  // Genuine MAE/MFE across ALL training trades (winners AND losers)
  const allMaes = trainTrades.map((t) => t.maePct).filter((v) => Number.isFinite(v) && v > 0);
  const allMfes = trainTrades.map((t) => t.mfePct).filter((v) => Number.isFinite(v) && v > 0);
  const wins = trainTrades.filter((t) => t.isWin);
  const winMaes = wins.map((t) => t.maePct);
  const winMfes = wins.map((t) => t.mfePct);

  const avgWinMaePct = winMaes.length ? winMaes.reduce((a, b) => a + b, 0) / winMaes.length : 0;
  const p90WinMaePct = winMaes.length ? percentile(winMaes, 90) : 0;
  const avgWinMfePct = winMfes.length ? winMfes.reduce((a, b) => a + b, 0) / winMfes.length : 0;
  const p75WinMfePct = winMfes.length ? percentile(winMfes, 75) : 0;

  const slCandidatesRaw = [
    percentile(allMaes, 25),
    percentile(allMaes, 50),
    percentile(allMaes, 75),
    percentile(allMaes, 90),
    ...trainTrades.filter((t) => !t.isWin).map((t) => Math.max(0.05, t.maePct * 0.8)),
  ]
    .map((v) => Number(Math.max(0.05, v).toFixed(3)))
    .filter((v, idx, arr) => v > 0 && arr.indexOf(v) === idx);

  const tpCandidatesRaw = [
    percentile(allMfes, 40),
    percentile(allMfes, 60),
    percentile(allMfes, 75),
    percentile(allMfes, 90),
  ]
    .map((v) => Number(Math.max(0.08, v).toFixed(3)))
    .filter((v, idx, arr) => v > 0 && arr.indexOf(v) === idx);

  const slCandidates = slCandidatesRaw.length > 0 ? slCandidatesRaw : [0.5];
  const tpCandidates = tpCandidatesRaw.length > 0 ? tpCandidatesRaw : [1.0];

  let bestSl = slCandidates[0];
  let bestTp = tpCandidates[0];
  let bestObjective = -Infinity;
  let bestMetrics = evaluateTradeSliceWithSlTp(trainTrades, bestSl, bestTp, 'TRAINING', trainTrades.length);

  for (const sl of slCandidates) {
    for (const tp of tpCandidates) {
      if (tp < sl * 0.8) continue; // enforce sensible R:R floor
      const m = evaluateTradeSliceWithSlTp(trainTrades, sl, tp, 'TRAINING', trainTrades.length);
      // Objective: net expectancy * sqrt(N) + net return bonus - drawdown penalty (never win rate alone)
      const ddPenalty = m.maxDrawdownPct * 0.15;
      const obj = m.expectancyR * Math.sqrt(m.tradeCount) + m.netReturnPct * 0.05 - ddPenalty;
      if (obj > bestObjective) {
        bestObjective = obj;
        bestSl = sl;
        bestTp = tp;
        bestMetrics = m;
      }
    }
  }

  return {
    ok: true,
    slPct: bestSl,
    tpPct: bestTp,
    avgWinMaePct,
    p90WinMaePct,
    avgWinMfePct,
    p75WinMfePct,
    trainMetrics: bestMetrics,
  };
}

/**
 * Selects dominant session, volatility regime, and market structure strictly on TRAINING trades,
 * enforcing minimum sample counts and risk-adjusted expectancy ranking (not win rate alone).
 */
export function selectContextOnTraining(
  trainTrades: ProfiledTrade[],
  minContextSamples: number = 2
): {
  dominantSession: { name: SessionWindow; winRatePct: number; count: number };
  dominantRegime: { name: VolRegime; winRatePct: number; count: number };
  dominantStructure: { name: StructuralTag; winRatePct: number; count: number };
} {
  const selectBestBucket = <T extends string>(
    keys: T[],
    getter: (t: ProfiledTrade) => T
  ): { name: T; winRatePct: number; count: number } => {
    let best = { name: 'UNKNOWN' as T, winRatePct: 0, count: 0 };
    let bestScore = -Infinity;

    for (const k of keys) {
      if (k === 'UNKNOWN') continue;
      const subset = trainTrades.filter((t) => getter(t) === k);
      if (subset.length < minContextSamples) continue;

      const m = computeRawPartitionMetrics(subset, 'TRAINING', trainTrades.length);
      const score = m.expectancyR * Math.sqrt(subset.length) + m.netReturnPct * 0.02 - m.maxDrawdownPct * 0.05;
      if (score > bestScore) {
        bestScore = score;
        best = { name: k, winRatePct: m.winRatePct, count: subset.length };
      }
    }

    if (best.count === 0) {
      const wr = trainTrades.length ? (trainTrades.filter((t) => t.isWin).length / trainTrades.length) * 100 : 0;
      return { name: 'UNKNOWN' as T, winRatePct: wr, count: trainTrades.length };
    }
    return best;
  };

  return {
    dominantSession: selectBestBucket<SessionWindow>(
      ['ASIA', 'LONDON_OPEN', 'NY_KILLZONE', 'NY_PM', 'UNKNOWN'],
      (t) => t.session
    ),
    dominantRegime: selectBestBucket<VolRegime>(
      ['ATR_EXPANSION', 'ATR_COMPRESSION', 'UNKNOWN'],
      (t) => t.volRegime
    ),
    dominantStructure: selectBestBucket<StructuralTag>(
      ['LIQUIDITY_SWEEP', 'FVG_IMBALANCE', 'HVN_MAGNET', 'MEAN_REVERT', 'UNKNOWN'],
      (t) => t.structure
    ),
  };
}

/**
 * Genuine Rolling Walk-Forward Validation:
 * Each fold independently refits SL/TP and context on its rolling training window ONLY,
 * freezes those parameters, and evaluates strictly on the subsequent unseen OOS window.
 */
export function runRollingWalkForward(
  sortedTrades: ProfiledTrade[],
  options: {
    wfaFolds?: number;
    minTrainTrades?: number;
    minOosTrades?: number;
    minContextSamples?: number;
  } = {}
): {
  windows: WalkForwardWindow[];
  foldsEvaluated: number;
  foldsPassed: number;
  passRatePct: number;
  aggregateOosExpectancyR: number;
  aggregateOosReturnPct: number;
  aggregateOosMaxDrawdownPct: number;
  isUnstable: boolean;
  stabilityNote: string;
} {
  const foldsRequested = Math.max(2, options.wfaFolds ?? 3);
  const minTrainTrades = Math.max(2, options.minTrainTrades ?? 4);
  const minOosTrades = Math.max(1, options.minOosTrades ?? 2);
  const minContextSamples = Math.max(1, options.minContextSamples ?? 2);

  const n = sortedTrades.length;
  const windows: WalkForwardWindow[] = [];

  // Rolling anchored-origin or sliding chronological folds across [0..n]
  const testChunkSize = Math.max(minOosTrades, Math.floor((n - minTrainTrades) / foldsRequested));
  const oosTradesCollected: ProfiledTrade[] = [];

  for (let w = 0; w < foldsRequested; w++) {
    const trainEnd = minTrainTrades + w * testChunkSize;
    const testStart = trainEnd;
    const testEnd = Math.min(n, testStart + testChunkSize);

    if (testStart >= n || testEnd - testStart < minOosTrades) {
      windows.push({
        windowIndex: w + 1,
        trainTrades: Math.min(n, trainEnd),
        trades: Math.max(0, testEnd - testStart),
        trainStartBarIndex: sortedTrades[0]?.entryBarIndex ?? -1,
        trainEndBarIndex: sortedTrades[Math.max(0, Math.min(n - 1, trainEnd - 1))]?.exitBarIndex ?? -1,
        testStartBarIndex: sortedTrades[testStart]?.entryBarIndex ?? -1,
        testEndBarIndex: sortedTrades[Math.max(0, testEnd - 1)]?.exitBarIndex ?? -1,
        fittedSlPct: 0,
        fittedTpPct: 0,
        fittedSession: 'UNKNOWN',
        fittedRegime: 'UNKNOWN',
        fittedStructure: 'UNKNOWN',
        winRatePct: 0,
        expectancyR: 0,
        returnPct: 0,
        profitFactor: 0,
        maxDrawdownPct: 0,
        insufficientSample: true,
        passed: false,
      });
      continue;
    }

    const rawTrain = sortedTrades.slice(0, trainEnd);
    const foldTest = sortedTrades.slice(testStart, testEnd);
    const testEntryFloorBar = foldTest[0].entryBarIndex;

    // Chronological purge: remove any training trade whose exitBarIndex extends past test start bar
    const foldTrain = rawTrain.filter((t) => t.exitBarIndex <= testEntryFloorBar);

    if (foldTrain.length < minTrainTrades) {
      windows.push({
        windowIndex: w + 1,
        trainTrades: foldTrain.length,
        trades: foldTest.length,
        trainStartBarIndex: foldTrain[0]?.entryBarIndex ?? -1,
        trainEndBarIndex: foldTrain[foldTrain.length - 1]?.exitBarIndex ?? -1,
        testStartBarIndex: foldTest[0].entryBarIndex,
        testEndBarIndex: foldTest[foldTest.length - 1].exitBarIndex,
        fittedSlPct: 0,
        fittedTpPct: 0,
        fittedSession: 'UNKNOWN',
        fittedRegime: 'UNKNOWN',
        fittedStructure: 'UNKNOWN',
        winRatePct: 0,
        expectancyR: 0,
        returnPct: 0,
        profitFactor: 0,
        maxDrawdownPct: 0,
        insufficientSample: true,
        passed: false,
      });
      continue;
    }

    // Step A: Refit parameters strictly on foldTrain ONLY
    const cal = calibrateSlTpOnTraining(foldTrain, minTrainTrades);
    const ctx = selectContextOnTraining(foldTrain, minContextSamples);

    // Step B: Freeze parameters and evaluate ONLY on unseen foldTest
    const testMetrics = evaluateTradeSliceWithSlTp(
      foldTest,
      cal.slPct,
      cal.tpPct,
      'VALIDATION_WFA',
      foldTest.length
    );

    oosTradesCollected.push(...foldTest);

    windows.push({
      windowIndex: w + 1,
      trainTrades: foldTrain.length,
      trades: foldTest.length,
      trainStartBarIndex: foldTrain[0].entryBarIndex,
      trainEndBarIndex: foldTrain[foldTrain.length - 1].exitBarIndex,
      testStartBarIndex: foldTest[0].entryBarIndex,
      testEndBarIndex: foldTest[foldTest.length - 1].exitBarIndex,
      fittedSlPct: cal.slPct,
      fittedTpPct: cal.tpPct,
      fittedSession: ctx.dominantSession.name,
      fittedRegime: ctx.dominantRegime.name,
      fittedStructure: ctx.dominantStructure.name,
      winRatePct: testMetrics.winRatePct,
      expectancyR: testMetrics.expectancyR,
      returnPct: testMetrics.netReturnPct,
      profitFactor: testMetrics.profitFactor,
      maxDrawdownPct: testMetrics.maxDrawdownPct,
      insufficientSample: false,
      passed: testMetrics.expectancyR > 0 && testMetrics.profitFactor > 1.0,
    });
  }

  const evaluated = windows.filter((w) => !w.insufficientSample);
  const foldsEvaluated = evaluated.length;
  const foldsPassed = evaluated.filter((w) => w.passed).length;
  const passRatePct = foldsEvaluated > 0 ? (foldsPassed / foldsEvaluated) * 100 : 0;

  const aggExp =
    foldsEvaluated > 0 ? evaluated.reduce((s, w) => s + w.expectancyR, 0) / foldsEvaluated : 0;
  const aggRet = evaluated.reduce((s, w) => s + w.returnPct, 0);
  const aggDd = evaluated.reduce((mx, w) => Math.max(mx, w.maxDrawdownPct), 0);

  const hasSignFlip =
    evaluated.some((w) => w.expectancyR > 0) && evaluated.some((w) => w.expectancyR <= 0);
  const isUnstable = foldsEvaluated < 2 || passRatePct < 50 || hasSignFlip;

  let stabilityNote = 'Consistent positive expectancy across rolling OOS folds.';
  if (foldsEvaluated === 0) {
    stabilityNote = 'No WFA folds met minimum training and OOS trade sample counts.';
  } else if (foldsEvaluated < 2) {
    stabilityNote = `Only ${foldsEvaluated} WFA fold evaluated; insufficient fold count for stability claim.`;
  } else if (hasSignFlip || passRatePct < 50) {
    stabilityNote = `Unstable WFA performance (${foldsPassed}/${foldsEvaluated} folds positive; regime or parameter decay detected).`;
  }

  return {
    windows,
    foldsEvaluated,
    foldsPassed,
    passRatePct,
    aggregateOosExpectancyR: aggExp,
    aggregateOosReturnPct: aggRet,
    aggregateOosMaxDrawdownPct: aggDd,
    isUnstable,
    stabilityNote,
  };
}

function emptyPartitionMetrics(label: PartitionMetrics['label']): PartitionMetrics {
  return {
    label,
    tradeCount: 0,
    coveragePct: 0,
    winRatePct: 0,
    avgRewardRisk: 0,
    expectancyR: 0,
    netReturnPct: 0,
    profitFactor: 0,
    maxDrawdownPct: 0,
    startBarIndex: -1,
    endBarIndex: -1,
  };
}

function buildInsufficientReport(
  symbol: string,
  status: Exclude<ReverseEngineeringStatus, 'OK'>,
  statusReason: string,
  tradeOrigin: TradeOrigin,
  unmatchedTradesCount: number,
  purgedOverlapCount: number = 0,
  sampleSize: number = 0,
  profiledTrades: ProfiledTrade[] = []
): SystematicReverseEngineeringReport {
  return {
    status,
    statusReason,
    validationVerdict: 'UNVALIDATED_INSUFFICIENT_SAMPLE',
    isValidated: false,
    tradeOrigin,
    unmatchedTradesCount,
    purgedOverlapCount,
    symbol,
    sampleSize,
    profiledTrades,
    avgWinMaePct: 0,
    p90WinMaePct: 0,
    avgWinMfePct: 0,
    p75WinMfePct: 0,
    calibratedStopLossPct: 0,
    calibratedTakeProfitPct: 0,
    dominantSession: { name: 'UNKNOWN', winRatePct: 0, count: 0 },
    dominantRegime: { name: 'UNKNOWN', winRatePct: 0, count: 0 },
    dominantStructure: { name: 'UNKNOWN', winRatePct: 0, count: 0 },
    frozenParameters: null,
    hypothesisTitle: `${status}: Validation rejected`,
    hypothesisRationale: statusReason,
    pythonCode: `# ${status}: ${statusReason}\n`,
    mql5Code: `// ${status}: ${statusReason}\n`,
    trainingMetrics: emptyPartitionMetrics('TRAINING'),
    oosMetrics: emptyPartitionMetrics('OUT_OF_SAMPLE'),
    validationSummary: {
      foldsRequested: 0,
      foldsEvaluated: 0,
      foldsPassed: 0,
      passRatePct: 0,
      aggregateOosExpectancyR: 0,
      aggregateOosReturnPct: 0,
      aggregateOosMaxDrawdownPct: 0,
      isUnstable: true,
      stabilityNote: statusReason,
    },
    oosFilteredEvaluation: {
      matchingTrades: 0,
      winRatePct: 0,
      expectancyR: 0,
      netReturnPct: 0,
      maxDrawdownPct: 0,
    },
    winRatePct: 0,
    avgRewardRisk: 0,
    expectancyR: 0,
    profitFactor: 0,
    inSampleExpectancyR: 0,
    outOfSampleExpectancyR: 0,
    oosRetentionPct: 0,
    wfaWindows: [],
    wfaPassRatePct: 0,
    monteCarloMedianReturnPct: 0,
    monteCarloP95MaxDdPct: 0,
    monteCarloRuinProbPct: 0,
    healthScore: 0,
    diagnostics: [
      {
        severity: 'CRITICAL',
        metric: status,
        finding: statusReason,
        recommendation:
          status === 'INSUFFICIENT_DATA'
            ? 'Provide historical OHLCV bars covering every trade entry and exit timestamp/bar index.'
            : 'Provide sufficient chronologically separated training and untouched out-of-sample trades before validating.',
      },
    ],
  };
}

export function runSystematicReverseEngineering(
  symbol: string,
  bars: OHLCVBar[],
  trades?: Trade[],
  options: ReverseEngineeringOptions = {}
): SystematicReverseEngineeringReport {
  const tradeOrigin: TradeOrigin = options.tradeOrigin ?? 'SIMULATED_BACKTEST';
  const trainRatio = Math.min(0.85, Math.max(0.5, options.trainRatio ?? 0.7));
  const minTrainTrades = Math.max(2, options.minTrainTrades ?? 4);
  const minOosTrades = Math.max(1, options.minOosTrades ?? 2);
  const minContextSamples = Math.max(1, options.minContextSamples ?? 2);
  const wfaFolds = Math.max(2, options.wfaFolds ?? 3);

  // 1. Strict gate: never synthesize trades
  if (!trades || trades.length < MIN_TRADES_REQUIRED) {
    return buildInsufficientReport(
      symbol,
      'INSUFFICIENT_TRADES',
      `Received ${trades?.length ?? 0} trades; at least ${MIN_TRADES_REQUIRED} executed trades are required. Synthetic trade substitution is disabled.`,
      tradeOrigin,
      0
    );
  }

  // 2. Strict gate: historical OHLCV bars are mandatory
  if (!bars || bars.length === 0) {
    return buildInsufficientReport(
      symbol,
      'INSUFFICIENT_DATA',
      'Historical OHLCV price bars are unavailable; cannot compute genuine intra-trade MAE/MFE.',
      tradeOrigin,
      trades.length
    );
  }

  const profiledUnsorted: ProfiledTrade[] = [];
  let unmatchedTradesCount = 0;

  for (let idx = 0; idx < trades.length; idx++) {
    const t = trades[idx];
    const side: 'LONG' | 'SHORT' = t.direction === 'SHORT' ? 'SHORT' : 'LONG';
    const entryPrice = t.entryPrice;
    const exitPrice = t.exitPrice;
    if (!Number.isFinite(entryPrice) || entryPrice <= 0 || !Number.isFinite(exitPrice)) {
      unmatchedTradesCount++;
      continue;
    }

    const entryIdx = resolveBarIndex(bars, (t as any).entryIndex, t.entryDate);
    const exitIdx = resolveBarIndex(bars, (t as any).exitIndex, t.exitDate);
    const excursion = computeGenuineMaeMfe(bars, side, entryPrice, entryIdx, exitIdx);
    if (!excursion) {
      unmatchedTradesCount++;
      continue;
    }

    const pnlPct =
      typeof t.pnlPercent === 'number'
        ? t.pnlPercent
        : ((side === 'LONG' ? exitPrice - entryPrice : entryPrice - exitPrice) / entryPrice) * 100;

    const entryTimestamp = t.entryDate || bars[entryIdx]?.date;
    const session = classifyUtcSession(entryTimestamp);
    const volRegime = classifyVolRegime(bars, entryIdx);
    const structure = classifyCausalStructure(bars, entryIdx);

    profiledUnsorted.push({
      id: String(t.id ?? `TRD-${idx + 1}`),
      side,
      entryPrice,
      exitPrice,
      pnlPct,
      isWin: pnlPct > 0,
      session,
      volRegime,
      structure,
      maePrice: excursion.maePrice,
      mfePrice: excursion.mfePrice,
      maePct: excursion.maePct,
      mfePct: excursion.mfePct,
      rMultiple: excursion.maePct > 1e-6 ? pnlPct / excursion.maePct : pnlPct,
      entryBarIndex: entryIdx,
      exitBarIndex: exitIdx,
      barsHeld: exitIdx - entryIdx + 1,
      tradeOrigin,
    });
  }

  if (profiledUnsorted.length < MIN_TRADES_REQUIRED) {
    return buildInsufficientReport(
      symbol,
      'INSUFFICIENT_DATA',
      `Only ${profiledUnsorted.length} of ${trades.length} trades aligned to available OHLCV bars (${unmatchedTradesCount} unmatched); at least ${MIN_TRADES_REQUIRED} bar-aligned trades are required.`,
      tradeOrigin,
      unmatchedTradesCount
    );
  }

  // Enforce strict chronological order before any partitioning
  const profiled = [...profiledUnsorted].sort((a, b) =>
    a.entryBarIndex !== b.entryBarIndex
      ? a.entryBarIndex - b.entryBarIndex
      : a.exitBarIndex - b.exitBarIndex
  );
  const sampleSize = profiled.length;

  // Chronological Train / Untouched OOS Split
  const splitIdx = Math.max(1, Math.min(sampleSize - 1, Math.floor(sampleSize * trainRatio)));
  const rawTrainTrades = profiled.slice(0, splitIdx);
  const oosTrades = profiled.slice(splitIdx);
  const oosStartBarIndex = oosTrades[0].entryBarIndex;

  // Purge any training trade whose exit bar extends beyond the start of the OOS period
  const trainTrades = rawTrainTrades.filter((t) => t.exitBarIndex <= oosStartBarIndex);
  const purgedOverlapCount = rawTrainTrades.length - trainTrades.length;

  if (trainTrades.length < minTrainTrades) {
    return buildInsufficientReport(
      symbol,
      'INSUFFICIENT_TRAIN_SAMPLE',
      `Chronological training partition has ${trainTrades.length} non-overlapping trades (${purgedOverlapCount} overlap-purged), below minimum ${minTrainTrades}. Rejecting parameter calibration.`,
      tradeOrigin,
      unmatchedTradesCount,
      purgedOverlapCount,
      sampleSize,
      profiled
    );
  }

  if (oosTrades.length < minOosTrades) {
    return buildInsufficientReport(
      symbol,
      'INSUFFICIENT_OOS_SAMPLE',
      `Untouched out-of-sample partition has ${oosTrades.length} trades, below minimum ${minOosTrades}. Rejecting OOS validation.`,
      tradeOrigin,
      unmatchedTradesCount,
      purgedOverlapCount,
      sampleSize,
      profiled
    );
  }

  // Phase 1 & 2 Isolation: Fit SL/TP & Context STRICTLY on trainTrades ONLY (using winners + losers)
  const calibration = calibrateSlTpOnTraining(trainTrades, minTrainTrades);
  const contextSelection = selectContextOnTraining(trainTrades, minContextSamples);

  const frozenParameters: FrozenParameters = {
    calibratedStopLossPct: calibration.slPct,
    calibratedTakeProfitPct: calibration.tpPct,
    selectedSession: contextSelection.dominantSession.name,
    selectedRegime: contextSelection.dominantRegime.name,
    selectedStructure: contextSelection.dominantStructure.name,
    fittedOnTradeCount: trainTrades.length,
    fittedUpToBarIndex: trainTrades[trainTrades.length - 1].exitBarIndex,
    selectionBasis: 'TRAINING_ONLY',
  };

  // Evaluate frozen training parameters strictly on untouched OOS partition
  const trainingMetrics = {
    ...calibration.trainMetrics,
    coveragePct: (trainTrades.length / sampleSize) * 100,
  };
  const oosMetrics = evaluateTradeSliceWithSlTp(
    oosTrades,
    frozenParameters.calibratedStopLossPct,
    frozenParameters.calibratedTakeProfitPct,
    'OUT_OF_SAMPLE',
    sampleSize
  );

  // Also check untouched OOS subset matching the frozen training context conditions
  const oosMatching = oosTrades.filter((t) => {
    const sOk = frozenParameters.selectedSession === 'UNKNOWN' || t.session === frozenParameters.selectedSession;
    const rOk = frozenParameters.selectedRegime === 'UNKNOWN' || t.volRegime === frozenParameters.selectedRegime;
    const stOk = frozenParameters.selectedStructure === 'UNKNOWN' || t.structure === frozenParameters.selectedStructure;
    return sOk && rOk && stOk;
  });
  const oosMatchingEval = evaluateTradeSliceWithSlTp(
    oosMatching,
    frozenParameters.calibratedStopLossPct,
    frozenParameters.calibratedTakeProfitPct,
    'OUT_OF_SAMPLE',
    oosTrades.length
  );

  // Rolling Walk-Forward Validation (each fold refits independently on prior training window)
  const wfa = runRollingWalkForward(profiled, {
    wfaFolds,
    minTrainTrades,
    minOosTrades,
    minContextSamples,
  });

  const oosRetentionPct =
    trainingMetrics.expectancyR > 0.01
      ? Math.max(0, Math.min(150, (oosMetrics.expectancyR / trainingMetrics.expectancyR) * 100))
      : oosMetrics.expectancyR > 0
        ? 100
        : 0;

  // Deterministic seeded Monte Carlo on UNTOUCHED OOS returns ONLY (never inflate with IS returns)
  const mcReturns: number[] = [];
  const mcMaxDds: number[] = [];
  let ruinCount = 0;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const oosPnlList = oosTrades.map((t) => t.pnlPct / 100);
  for (let sim = 0; sim < 200; sim++) {
    let eq = 1.0;
    let peak = 1.0;
    let maxDd = 0;
    for (let k = 0; k < Math.max(10, oosPnlList.length); k++) {
      const r = oosPnlList[Math.floor(rand() * oosPnlList.length)];
      const slip = 0.0002 * (0.5 + rand());
      eq *= 1 + (r - slip);
      if (eq > peak) peak = eq;
      const dd = (peak - eq) / peak;
      if (dd > maxDd) maxDd = dd;
    }
    mcReturns.push((eq - 1) * 100);
    mcMaxDds.push(maxDd * 100);
    if (maxDd >= 0.2) ruinCount++;
  }
  const monteCarloMedianReturnPct = percentile(mcReturns, 50);
  const monteCarloP95MaxDdPct = percentile(mcMaxDds, 95);
  const monteCarloRuinProbPct = (ruinCount / 200) * 100;

  // Validation verdict (never describe IS performance as validated performance)
  let validationVerdict: ValidationVerdict = 'OOS_FAILED';
  if (oosMetrics.tradeCount < 5 || wfa.foldsEvaluated < 2) {
    validationVerdict = 'UNVALIDATED_INSUFFICIENT_SAMPLE';
  } else if (oosMetrics.expectancyR > 0 && wfa.passRatePct >= 50 && !wfa.isUnstable) {
    validationVerdict = 'OOS_PASSED';
  } else if (oosMetrics.expectancyR > 0 && wfa.isUnstable) {
    validationVerdict = 'OOS_UNSTABLE';
  } else {
    validationVerdict = 'OOS_FAILED';
  }

  const isValidated = validationVerdict === 'OOS_PASSED' && tradeOrigin === 'BROKER_EXECUTION';

  const hypothesisTitle = `${frozenParameters.selectedSession} ${frozenParameters.selectedStructure} under ${frozenParameters.selectedRegime}`;
  const hypothesisRationale =
    `Fitted strictly on Training partition (n=${trainTrades.length}, bars <= ${frozenParameters.fittedUpToBarIndex}) with SL=${frozenParameters.calibratedStopLossPct.toFixed(3)}%, TP=${frozenParameters.calibratedTakeProfitPct.toFixed(3)}%. ` +
    `Frozen parameters evaluated on untouched OOS (n=${oosTrades.length}): OOS Expectancy=${oosMetrics.expectancyR.toFixed(3)}R, PF=${oosMetrics.profitFactor.toFixed(2)}, MaxDD=-${oosMetrics.maxDrawdownPct.toFixed(2)}%. ` +
    `Note: Training performance (${trainingMetrics.expectancyR.toFixed(3)}R) is descriptive in-sample calibration only and NOT validated performance.`;

  const diagnostics: SelfDiagnosisAction[] = [];
  if (oosMetrics.expectancyR <= 0) {
    diagnostics.push({
      severity: 'CRITICAL',
      metric: `OOS Expectancy ${oosMetrics.expectancyR.toFixed(2)}R`,
      finding: `Frozen training parameters failed untouched OOS evaluation (IS=${trainingMetrics.expectancyR.toFixed(2)}R -> OOS=${oosMetrics.expectancyR.toFixed(2)}R).`,
      recommendation: 'Reject fitted SL/TP and context rules; in-sample edge does not generalize out-of-sample.',
    });
  } else {
    diagnostics.push({
      severity: wfa.isUnstable ? 'ADJUST' : 'OPTIMAL',
      metric: `OOS Expectancy +${oosMetrics.expectancyR.toFixed(2)}R`,
      finding: `Untouched OOS expectancy positive (PF ${oosMetrics.profitFactor.toFixed(2)}, WFA pass ${wfa.passRatePct.toFixed(0)}%, origin=${tradeOrigin}).`,
      recommendation: wfa.stabilityNote,
    });
  }

  if (wfa.isUnstable) {
    diagnostics.push({
      severity: 'ADJUST',
      metric: `WFA Stability (${wfa.foldsPassed}/${wfa.foldsEvaluated} folds)`,
      finding: wfa.stabilityNote,
      recommendation: 'Require multi-fold chronological consistency on broker/historical data before promotion.',
    });
  }

  // Health score weighted heavily toward OOS & WFA stability (never IS inflation)
  const healthScore = Math.round(
    Math.min(
      100,
      Math.max(
        10,
        (oosMetrics.expectancyR > 0 ? 35 : 5) +
          wfa.passRatePct * 0.35 +
          (!wfa.isUnstable ? 15 : 0) +
          (monteCarloP95MaxDdPct < 15 ? 15 : 5)
      )
    )
  );

  const pythonCode =
    `# AXIOM Reverse-Engineered Frozen Template (${symbol} | ${tradeOrigin} | ${validationVerdict})\n` +
    `# Fitted strictly on Training n=${trainTrades.length} | Untouched OOS n=${oosTrades.length} Expectancy=${oosMetrics.expectancyR.toFixed(3)}R\n` +
    `# STOP_LOSS_PCT=${frozenParameters.calibratedStopLossPct.toFixed(3)}% | TAKE_PROFIT_PCT=${frozenParameters.calibratedTakeProfitPct.toFixed(3)}% | DEMO_ONLY\n`;
  const mql5Code =
    `// AXIOM Reverse-Engineered Frozen Template (${symbol} | ${tradeOrigin} | ${validationVerdict})\n` +
    `// Fitted strictly on Training n=${trainTrades.length} | Untouched OOS n=${oosTrades.length} Expectancy=${oosMetrics.expectancyR.toFixed(3)}R\n` +
    `// SL=${frozenParameters.calibratedStopLossPct.toFixed(3)}% | TP=${frozenParameters.calibratedTakeProfitPct.toFixed(3)}% | DEMO_ONLY\n`;

  return {
    status: 'OK',
    statusReason: `Chronologically separated Training (n=${trainTrades.length}) and untouched OOS (n=${oosTrades.length}); ${wfa.foldsEvaluated} rolling WFA folds evaluated (${validationVerdict}).`,
    validationVerdict,
    isValidated,
    tradeOrigin,
    unmatchedTradesCount,
    purgedOverlapCount,
    symbol,
    sampleSize,
    profiledTrades: profiled,
    avgWinMaePct: calibration.avgWinMaePct,
    p90WinMaePct: calibration.p90WinMaePct,
    avgWinMfePct: calibration.avgWinMfePct,
    p75WinMfePct: calibration.p75WinMfePct,
    calibratedStopLossPct: frozenParameters.calibratedStopLossPct,
    calibratedTakeProfitPct: frozenParameters.calibratedTakeProfitPct,
    dominantSession: contextSelection.dominantSession,
    dominantRegime: contextSelection.dominantRegime,
    dominantStructure: contextSelection.dominantStructure,
    frozenParameters,
    hypothesisTitle,
    hypothesisRationale,
    pythonCode,
    mql5Code,
    trainingMetrics,
    oosMetrics,
    validationSummary: {
      foldsRequested: wfaFolds,
      foldsEvaluated: wfa.foldsEvaluated,
      foldsPassed: wfa.foldsPassed,
      passRatePct: wfa.passRatePct,
      aggregateOosExpectancyR: wfa.aggregateOosExpectancyR,
      aggregateOosReturnPct: wfa.aggregateOosReturnPct,
      aggregateOosMaxDrawdownPct: wfa.aggregateOosMaxDrawdownPct,
      isUnstable: wfa.isUnstable,
      stabilityNote: wfa.stabilityNote,
    },
    oosFilteredEvaluation: {
      matchingTrades: oosMatchingEval.tradeCount,
      winRatePct: oosMatchingEval.winRatePct,
      expectancyR: oosMatchingEval.expectancyR,
      netReturnPct: oosMatchingEval.netReturnPct,
      maxDrawdownPct: oosMatchingEval.maxDrawdownPct,
    },
    // Top-level headline metrics strictly reflect UNTOUCHED OOS rather than in-sample training
    winRatePct: oosMetrics.winRatePct,
    avgRewardRisk: oosMetrics.avgRewardRisk,
    expectancyR: oosMetrics.expectancyR,
    profitFactor: oosMetrics.profitFactor,
    inSampleExpectancyR: trainingMetrics.expectancyR,
    outOfSampleExpectancyR: oosMetrics.expectancyR,
    oosRetentionPct,
    wfaWindows: wfa.windows,
    wfaPassRatePct: wfa.passRatePct,
    monteCarloMedianReturnPct,
    monteCarloP95MaxDdPct,
    monteCarloRuinProbPct,
    healthScore,
    diagnostics,
  };
}
