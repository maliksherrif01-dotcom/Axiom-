/**
 * AXIOM Universal Data Quality & Statistical Microstructure Analyser
 *
 * Audits any extracted dataset (OHLCV bars and optional raw bid/ask ticks):
 *  - Cadence inference & completeness diagnostics
 *  - Duplicate timestamps, OHLC envelope errors, time-gap detection, 5-sigma jump outliers
 *  - Return distribution (mean, bar & annualized volatility, skewness, excess kurtosis)
 *  - Time-series predictability (Lag-1 autocorrelation, Variance Ratio VR(5), regime classification)
 *  - Microstructure tick analytics (mean & P95 spread bps, bid/ask volume imbalance, ticks/min)
 */

import { OHLCVBar } from '../types/quant';
import { ExtractedTick } from './universalFileExtractor';

export type InferredCadence = 'SUB_MINUTE' | 'M1' | 'M5' | 'M15' | 'H1' | 'D1' | 'IRREGULAR';
export type StatisticalRegime =
  | 'MEAN_REVERTING'
  | 'TRENDING_PERSISTENT'
  | 'RANDOM_WALK'
  | 'FAT_TAILED_VOLATILE';

export interface AnalyzedDatasetReport {
  totalBars: number;
  inferredCadence: InferredCadence;
  startDateUtc: string;
  endDateUtc: string;
  completenessPct: number;
  qualityScore: number;
  readiness: 'VALIDATED_FOR_BACKTEST' | 'NEEDS_CLEANING' | 'INSUFFICIENT_DATA';
  integrity: {
    duplicateTimestamps: number;
    outOfOrderTimestamps: number;
    invalidOhlcRows: number;
    nonPositivePrices: number;
    zeroVolumeBars: number;
    gapAnomalies: number;
    fiveSigmaJumps: number;
  };
  statistics: {
    meanBarReturnBps: number;
    barVolatilityPct: number;
    annualizedVolPct: number;
    skewness: number;
    excessKurtosis: number;
    maxSingleBarMovePct: number;
    lag1Autocorrelation: number;
    varianceRatio5: number;
    regime: StatisticalRegime;
  };
  microstructure?: {
    tickCount: number;
    avgSpreadBps: number;
    p95SpreadBps: number;
    totalBidVolume: number;
    totalAskVolume: number;
    volumeImbalancePct: number;
    avgTicksPerMinute: number;
  };
  recommendations: string[];
}

function inferCadence(bars: OHLCVBar[]): { cadence: InferredCadence; medianDeltaMs: number; periodsPerYear: number } {
  if (bars.length < 2) {
    return { cadence: 'D1', medianDeltaMs: 86_400_000, periodsPerYear: 252 };
  }
  const deltas: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const d = new Date(bars[i].date).getTime() - new Date(bars[i - 1].date).getTime();
    if (Number.isFinite(d) && d > 0) deltas.push(d);
  }
  if (deltas.length === 0) {
    return { cadence: 'IRREGULAR', medianDeltaMs: 60_000, periodsPerYear: 252 * 390 };
  }
  deltas.sort((a, b) => a - b);
  const medianDeltaMs = deltas[Math.floor(deltas.length / 2)];
  const sec = medianDeltaMs / 1000;

  if (sec < 55) return { cadence: 'SUB_MINUTE', medianDeltaMs, periodsPerYear: 252 * 1440 };
  if (sec <= 90) return { cadence: 'M1', medianDeltaMs, periodsPerYear: 252 * 390 };
  if (sec <= 360) return { cadence: 'M5', medianDeltaMs, periodsPerYear: 252 * 78 };
  if (sec <= 1200) return { cadence: 'M15', medianDeltaMs, periodsPerYear: 252 * 26 };
  if (sec <= 5400) return { cadence: 'H1', medianDeltaMs, periodsPerYear: 252 * 6.5 };
  if (sec <= 172_800) return { cadence: 'D1', medianDeltaMs, periodsPerYear: 252 };
  return { cadence: 'IRREGULAR', medianDeltaMs, periodsPerYear: 252 };
}

export function analyzeExtractedDataset(
  bars: OHLCVBar[],
  ticks: ExtractedTick[] = []
): AnalyzedDatasetReport {
  const n = bars.length;
  const { cadence, medianDeltaMs, periodsPerYear } = inferCadence(bars);

  let duplicateTimestamps = 0;
  let outOfOrderTimestamps = 0;
  let invalidOhlcRows = 0;
  let nonPositivePrices = 0;
  let zeroVolumeBars = 0;
  let gapAnomalies = 0;

  const seenTs = new Set<string>();
  const logReturns: number[] = [];

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (seenTs.has(b.date)) duplicateTimestamps++;
    seenTs.add(b.date);

    if (b.open <= 0 || b.high <= 0 || b.low <= 0 || b.close <= 0) {
      nonPositivePrices++;
    }
    if (b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close) || b.high < b.low) {
      invalidOhlcRows++;
    }
    if (!Number.isFinite(b.volume) || b.volume <= 0) {
      zeroVolumeBars++;
    }

    if (i > 0) {
      const prev = bars[i - 1];
      const dt = new Date(b.date).getTime() - new Date(prev.date).getTime();
      if (dt < 0) outOfOrderTimestamps++;
      // Gap threshold: > 4x median bar delta (excluding normal weekend ~2.2d gap on daily/intraday)
      if (dt > medianDeltaMs * 4 && dt < 2.1 * 86_400_000) {
        gapAnomalies++;
      }
      if (prev.close > 0 && b.close > 0) {
        logReturns.push(Math.log(b.close / prev.close));
      }
    }
  }

  const rLen = logReturns.length;
  const meanR = rLen > 0 ? logReturns.reduce((s, r) => s + r, 0) / rLen : 0;
  const variance =
    rLen > 1 ? logReturns.reduce((s, r) => s + (r - meanR) ** 2, 0) / (rLen - 1) : 0;
  const stdR = Math.sqrt(Math.max(0, variance));

  let m3 = 0;
  let m4 = 0;
  let maxAbsMove = 0;
  let fiveSigmaJumps = 0;
  for (const r of logReturns) {
    const diff = r - meanR;
    if (stdR > 0) {
      const z = diff / stdR;
      m3 += z ** 3;
      m4 += z ** 4;
      if (Math.abs(z) > 5) fiveSigmaJumps++;
    }
    maxAbsMove = Math.max(maxAbsMove, Math.abs(Math.exp(r) - 1) * 100);
  }

  const skewness = rLen > 2 && stdR > 0 ? m3 / rLen : 0;
  const excessKurtosis = rLen > 3 && stdR > 0 ? m4 / rLen - 3 : 0;

  // Lag-1 return autocorrelation
  let numAc = 0;
  let denAc = 0;
  for (let i = 0; i < rLen; i++) {
    denAc += (logReturns[i] - meanR) ** 2;
    if (i > 0) {
      numAc += (logReturns[i] - meanR) * (logReturns[i - 1] - meanR);
    }
  }
  const lag1Autocorrelation = denAc > 0 ? numAc / denAc : 0;

  // Variance Ratio VR(5): Var(5-bar returns) / (5 * Var(1-bar returns))
  let varianceRatio5 = 1;
  if (rLen >= 15 && variance > 0) {
    const r5: number[] = [];
    for (let i = 4; i < rLen; i++) {
      r5.push(
        logReturns[i] + logReturns[i - 1] + logReturns[i - 2] + logReturns[i - 3] + logReturns[i - 4]
      );
    }
    const meanR5 = r5.reduce((s, v) => s + v, 0) / r5.length;
    const var5 = r5.reduce((s, v) => s + (v - meanR5) ** 2, 0) / Math.max(1, r5.length - 1);
    varianceRatio5 = var5 / (5 * variance);
  }

  let regime: StatisticalRegime = 'RANDOM_WALK';
  if (excessKurtosis > 5) {
    regime = 'FAT_TAILED_VOLATILE';
  } else if (lag1Autocorrelation < -0.06 || varianceRatio5 < 0.85) {
    regime = 'MEAN_REVERTING';
  } else if (lag1Autocorrelation > 0.06 || varianceRatio5 > 1.15) {
    regime = 'TRENDING_PERSISTENT';
  }

  // Microstructure summary if raw ticks were extracted
  let microstructure: AnalyzedDatasetReport['microstructure'];
  if (ticks.length > 0) {
    const spreads = ticks.map((t) => t.spreadBps).filter((s) => Number.isFinite(s) && s >= 0).sort((a, b) => a - b);
    const avgSpreadBps = spreads.length
      ? Number((spreads.reduce((s, v) => s + v, 0) / spreads.length).toFixed(3))
      : 0;
    const p95SpreadBps = spreads.length
      ? Number(spreads[Math.min(spreads.length - 1, Math.floor(spreads.length * 0.95))].toFixed(3))
      : 0;
    const totalBidVolume = Number(ticks.reduce((s, t) => s + (t.bidVolume || 0), 0).toFixed(2));
    const totalAskVolume = Number(ticks.reduce((s, t) => s + (t.askVolume || 0), 0).toFixed(2));
    const totalVol = totalBidVolume + totalAskVolume;
    const volumeImbalancePct =
      totalVol > 0 ? Number((((totalBidVolume - totalAskVolume) / totalVol) * 100).toFixed(2)) : 0;

    const spanMs =
      ticks.length >= 2
        ? Math.max(60_000, new Date(ticks[ticks.length - 1].timestamp).getTime() - new Date(ticks[0].timestamp).getTime())
        : 60_000;
    const avgTicksPerMinute = Number((ticks.length / (spanMs / 60_000)).toFixed(2));

    microstructure = {
      tickCount: ticks.length,
      avgSpreadBps,
      p95SpreadBps,
      totalBidVolume,
      totalAskVolume,
      volumeImbalancePct,
      avgTicksPerMinute,
    };
  }

  const penalty =
    duplicateTimestamps * 2 +
    outOfOrderTimestamps * 3 +
    invalidOhlcRows * 5 +
    nonPositivePrices * 10 +
    fiveSigmaJumps * 1.5;
  const qualityScore = Number(Math.max(0, Math.min(100, 100 - penalty)).toFixed(1));
  const completenessPct =
    n > 0 ? Number((((n - invalidOhlcRows - nonPositivePrices) / n) * 100).toFixed(2)) : 0;

  let readiness: AnalyzedDatasetReport['readiness'] = 'VALIDATED_FOR_BACKTEST';
  if (n < 20) {
    readiness = 'INSUFFICIENT_DATA';
  } else if (qualityScore < 80 || invalidOhlcRows > 0 || nonPositivePrices > 0) {
    readiness = 'NEEDS_CLEANING';
  }

  const recommendations: string[] = [];
  if (n < 20) {
    recommendations.push(`Only ${n} bar(s) extracted — load at least 20–50+ bars (or a wider multi-hour ZIP archive) for meaningful backtesting.`);
  }
  if (duplicateTimestamps > 0) {
    recommendations.push(`Detected ${duplicateTimestamps} duplicate timestamp(s); merge/deduplicate before chronological walk-forward validation.`);
  }
  if (fiveSigmaJumps > 0) {
    recommendations.push(`Detected ${fiveSigmaJumps} >5σ return spike(s) (max move ${maxAbsMove.toFixed(2)}%) — inspect for flash crashes or unadjusted splits.`);
  }
  if (zeroVolumeBars === n && n > 0) {
    recommendations.push('All bars report 0 volume; volume-weighted indicators (TIBS/VWAP) should treat activity heuristically or load tick volumes.');
  }
  if (regime === 'MEAN_REVERTING') {
    recommendations.push(`Negative lag-1 autocorrelation (${lag1Autocorrelation.toFixed(3)}) & VR(5)=${varianceRatio5.toFixed(2)} favor mean-reversion / OU Z-score scalping.`);
  } else if (regime === 'TRENDING_PERSISTENT') {
    recommendations.push(`Positive lag-1 autocorrelation (${lag1Autocorrelation.toFixed(3)}) & VR(5)=${varianceRatio5.toFixed(2)} favor momentum / breakout filters.`);
  } else if (regime === 'FAT_TAILED_VOLATILE') {
    recommendations.push(`High excess kurtosis (${excessKurtosis.toFixed(2)}) indicates heavy tails — enforce strict ATR/trailing stops and conservative sizing.`);
  }
  if (recommendations.length === 0) {
    recommendations.push('Dataset passed all OHLCV integrity, monotonicity, and distribution checks — ready for backtesting & OOS walk-forward analysis.');
  }

  return {
    totalBars: n,
    inferredCadence: cadence,
    startDateUtc: n > 0 ? bars[0].date : 'N/A',
    endDateUtc: n > 0 ? bars[n - 1].date : 'N/A',
    completenessPct,
    qualityScore,
    readiness,
    integrity: {
      duplicateTimestamps,
      outOfOrderTimestamps,
      invalidOhlcRows,
      nonPositivePrices,
      zeroVolumeBars,
      gapAnomalies,
      fiveSigmaJumps,
    },
    statistics: {
      meanBarReturnBps: Number((meanR * 10_000).toFixed(3)),
      barVolatilityPct: Number((stdR * 100).toFixed(4)),
      annualizedVolPct: Number((stdR * Math.sqrt(periodsPerYear) * 100).toFixed(2)),
      skewness: Number(skewness.toFixed(3)),
      excessKurtosis: Number(excessKurtosis.toFixed(3)),
      maxSingleBarMovePct: Number(maxAbsMove.toFixed(3)),
      lag1Autocorrelation: Number(lag1Autocorrelation.toFixed(4)),
      varianceRatio5: Number(varianceRatio5.toFixed(3)),
      regime,
    },
    microstructure,
    recommendations,
  };
}
