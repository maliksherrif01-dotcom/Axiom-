/**
 * AXIOM Live Quant — Chronological Research Validation & Signal Evaluation Engine
 *
 * Strictly zero look-ahead bias:
 *  - Evaluates signals sequentially using ONLY observations <= index i
 *  - Computes forward returns, MFE, MAE on bars [i+1 .. i+forwardHorizon]
 *  - Splits chronology strictly into Train (50%) / Validation (25%) / Test (25%)
 *  - Reports costs & turnover honestly — never reports profitability until measured
 */

import { ReconstructedBar, SignalClassification, TradingHorizon } from './types';
import { evaluateQuantSignal, HORIZON_PRESETS, SignalWeights, SignalThresholds } from './signalEngine';

export interface SignalOutcomeSample {
  timestampMs: number;
  split: 'TRAIN' | 'VALIDATION' | 'TEST';
  classification: SignalClassification;
  score: number;
  strength: number;
  volatilityRegime: string;
  entryPrice: number;
  exitPrice: number;
  grossReturnPct: number;
  netReturnPct: number;
  mfePct: number;
  maePct: number;
  isFalseSignal: boolean;
}

export interface SplitSummary {
  split: 'TRAIN' | 'VALIDATION' | 'TEST';
  barCount: number;
  totalSignals: number;
  actionableSignals: number;
  buyCount: number;
  sellCount: number;
  holdCount: number;
  avgNetForwardReturnPct: number | null;
  avgMfePct: number | null;
  avgMaePct: number | null;
  falseSignalFrequencyPct: number | null;
  avgSignalPersistenceBars: number | null;
  turnoverEvents: number;
  estimatedTotalCostPct: number;
}

export interface RegimeBreakdown {
  regime: string;
  actionableCount: number;
  avgNetReturnPct: number;
  falseSignalPct: number;
}

export interface ValidationEvaluationReport {
  instrument: string;
  marketType: 'SPOT' | 'FUTURES';
  horizon: TradingHorizon;
  forwardBars: number;
  roundTripCostBps: number;
  totalBarsAnalyzed: number;
  splits: SplitSummary[];
  regimeBreakdown: RegimeBreakdown[];
  samples: SignalOutcomeSample[];
  methodologyNote: string;
  evaluatedAtUtc: string;
}

function summarizeSplit(
  split: 'TRAIN' | 'VALIDATION' | 'TEST',
  samples: SignalOutcomeSample[],
  barCount: number,
  costBps: number
): SplitSummary {
  const buys = samples.filter((s) => s.classification === 'BUY');
  const sells = samples.filter((s) => s.classification === 'SELL');
  const holds = samples.filter((s) => s.classification === 'HOLD');
  const actionable = samples.filter((s) => s.classification !== 'HOLD');

  // Persistence: average run length of consecutive identical non-HOLD classifications
  const runs: number[] = [];
  let curDir: SignalClassification = 'HOLD';
  let curLen = 0;
  let turnoverEvents = 0;
  let prevDir: SignalClassification = 'HOLD';

  for (const s of samples) {
    if (s.classification !== prevDir && s.classification !== 'HOLD') {
      turnoverEvents += 1;
    }
    prevDir = s.classification;

    if (s.classification === curDir && s.classification !== 'HOLD') {
      curLen += 1;
    } else {
      if (curLen > 0) runs.push(curLen);
      curDir = s.classification;
      curLen = s.classification !== 'HOLD' ? 1 : 0;
    }
  }
  if (curLen > 0) runs.push(curLen);

  return {
    split,
    barCount,
    totalSignals: samples.length,
    actionableSignals: actionable.length,
    buyCount: buys.length,
    sellCount: sells.length,
    holdCount: holds.length,
    avgNetForwardReturnPct:
      actionable.length > 0
        ? Number((actionable.reduce((s, x) => s + x.netReturnPct, 0) / actionable.length).toFixed(4))
        : null,
    avgMfePct:
      actionable.length > 0
        ? Number((actionable.reduce((s, x) => s + x.mfePct, 0) / actionable.length).toFixed(4))
        : null,
    avgMaePct:
      actionable.length > 0
        ? Number((actionable.reduce((s, x) => s + x.maePct, 0) / actionable.length).toFixed(4))
        : null,
    falseSignalFrequencyPct:
      actionable.length > 0
        ? Number(((actionable.filter((x) => x.isFalseSignal).length / actionable.length) * 100).toFixed(2))
        : null,
    avgSignalPersistenceBars:
      runs.length > 0 ? Number((runs.reduce((s, x) => s + x, 0) / runs.length).toFixed(2)) : null,
    turnoverEvents,
    estimatedTotalCostPct: Number(((turnoverEvents * costBps) / 100).toFixed(4)),
  };
}

export function evaluateSignalsChronologically(params: {
  datasetKey: string;
  instrument: string;
  marketType: 'SPOT' | 'FUTURES';
  horizon: TradingHorizon;
  bars: ReconstructedBar[];
  forwardBars?: number;
  roundTripCostBps?: number;
  weightsOverride?: Partial<SignalWeights>;
  thresholdsOverride?: Partial<SignalThresholds>;
}): ValidationEvaluationReport {
  const { bars, horizon } = params;
  const preset = HORIZON_PRESETS[horizon];
  const forwardBars = Math.max(1, Math.min(30, Math.round(params.forwardBars ?? 5)));
  const costBps = Math.max(0, Number(params.roundTripCostBps ?? preset.costAssumptionBps));
  const costFraction = costBps / 10_000;

  const minWarmup = Math.max(preset.thresholds.minObservations, 30);
  const usableEnd = bars.length - forwardBars;

  const samples: SignalOutcomeSample[] = [];
  const priors: SignalClassification[] = [];

  if (usableEnd > minWarmup) {
    const span = usableEnd - minWarmup;
    const trainCutoff = minWarmup + Math.floor(span * 0.5);
    const valCutoff = minWarmup + Math.floor(span * 0.75);

    for (let i = minWarmup; i < usableEnd; i++) {
      // STRICTLY NO LOOK-AHEAD: slice only historical bars up to and including i
      const windowBars = bars.slice(Math.max(0, i - 100), i + 1);
      const currentBar = bars[i];

      const sig = evaluateQuantSignal({
        datasetKey: params.datasetKey,
        instrument: params.instrument,
        marketType: params.marketType,
        horizon,
        historicalBars: windowBars,
        spreadBps: null,
        lastEventTimestampMs: currentBar.bucketEndMs,
        nowMs: currentBar.bucketEndMs,
        integrityOk: true,
        priorClassifications: priors.slice(-5),
        weightsOverride: params.weightsOverride,
        thresholdsOverride: params.thresholdsOverride,
      });

      priors.push(sig.classification);

      const split: 'TRAIN' | 'VALIDATION' | 'TEST' =
        i < trainCutoff ? 'TRAIN' : i < valCutoff ? 'VALIDATION' : 'TEST';

      const entryPrice = currentBar.close;
      const exitBar = bars[i + forwardBars];
      const exitPrice = exitBar.close;

      const futureSlice = bars.slice(i + 1, i + forwardBars + 1);
      const maxFutureHigh = Math.max(...futureSlice.map((b) => b.high));
      const minFutureLow = Math.min(...futureSlice.map((b) => b.low));

      let grossReturnPct = 0;
      let netReturnPct = 0;
      let mfePct = 0;
      let maePct = 0;
      let isFalseSignal = false;

      if (sig.classification === 'BUY' && entryPrice > 0) {
        grossReturnPct = ((exitPrice - entryPrice) / entryPrice) * 100;
        netReturnPct = grossReturnPct - costFraction * 100;
        mfePct = ((maxFutureHigh - entryPrice) / entryPrice) * 100;
        maePct = ((minFutureLow - entryPrice) / entryPrice) * 100;
        isFalseSignal = netReturnPct < 0;
      } else if (sig.classification === 'SELL' && entryPrice > 0) {
        grossReturnPct = ((entryPrice - exitPrice) / entryPrice) * 100;
        netReturnPct = grossReturnPct - costFraction * 100;
        mfePct = ((entryPrice - minFutureLow) / entryPrice) * 100;
        maePct = ((entryPrice - maxFutureHigh) / entryPrice) * 100;
        isFalseSignal = netReturnPct < 0;
      }

      samples.push({
        timestampMs: currentBar.bucketStartMs,
        split,
        classification: sig.classification,
        score: sig.compositeScore,
        strength: sig.signalStrength,
        volatilityRegime: sig.volatilityRegime,
        entryPrice,
        exitPrice,
        grossReturnPct: Number(grossReturnPct.toFixed(4)),
        netReturnPct: Number(netReturnPct.toFixed(4)),
        mfePct: Number(mfePct.toFixed(4)),
        maePct: Number(maePct.toFixed(4)),
        isFalseSignal,
      });
    }
  }

  const trainSamples = samples.filter((s) => s.split === 'TRAIN');
  const valSamples = samples.filter((s) => s.split === 'VALIDATION');
  const testSamples = samples.filter((s) => s.split === 'TEST');

  const splits: SplitSummary[] = [
    summarizeSplit('TRAIN', trainSamples, trainSamples.length, costBps),
    summarizeSplit('VALIDATION', valSamples, valSamples.length, costBps),
    summarizeSplit('TEST', testSamples, testSamples.length, costBps),
  ];

  // Breakdown by volatility regime
  const regimes = new Map<string, SignalOutcomeSample[]>();
  for (const s of samples.filter((x) => x.classification !== 'HOLD')) {
    const arr = regimes.get(s.volatilityRegime) || [];
    arr.push(s);
    regimes.set(s.volatilityRegime, arr);
  }
  const regimeBreakdown: RegimeBreakdown[] = Array.from(regimes.entries()).map(([regime, list]) => ({
    regime,
    actionableCount: list.length,
    avgNetReturnPct: Number((list.reduce((s, x) => s + x.netReturnPct, 0) / list.length).toFixed(4)),
    falseSignalPct: Number(((list.filter((x) => x.isFalseSignal).length / list.length) * 100).toFixed(2)),
  }));

  return {
    instrument: params.instrument,
    marketType: params.marketType,
    horizon,
    forwardBars,
    roundTripCostBps: costBps,
    totalBarsAnalyzed: bars.length,
    splits,
    regimeBreakdown,
    samples: samples.slice(-120),
    methodologyNote:
      'Strict chronological split (50% Train / 25% Validation / 25% Test) with zero look-ahead bias. Round-trip transaction costs deducted from every actionable signal. Historical evaluation does not guarantee future performance.',
    evaluatedAtUtc: new Date().toISOString(),
  };
}
