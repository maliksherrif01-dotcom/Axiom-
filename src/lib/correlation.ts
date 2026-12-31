/**
 * Axiom Quant AI - Cross-Asset Correlation & Risk Premia Matrix
 * Calculates Pearson correlation coefficients, covariance, beta to SPY,
 * and portfolio diversification metrics across financial assets.
 */

import { OHLCVBar, CorrelationMatrixData } from '../types/quant';
import { PRELOADED_DATASETS } from './marketData';

export function calculateCorrelationMatrix(
  additionalAsset?: { symbol: string; bars: OHLCVBar[] },
  lookbackDays: number = 252
): CorrelationMatrixData {
  // 1. Gather all assets to evaluate
  const assetMap = new Map<string, OHLCVBar[]>();

  // Core universe
  const defaultSymbols = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'TLT', 'GLD', 'BTC'];
  for (const sym of defaultSymbols) {
    if (PRELOADED_DATASETS[sym]) {
      assetMap.set(sym, PRELOADED_DATASETS[sym].bars);
    }
  }

  // Include active custom asset if not already in default
  if (additionalAsset && !assetMap.has(additionalAsset.symbol)) {
    assetMap.set(additionalAsset.symbol, additionalAsset.bars);
  }

  const symbols = Array.from(assetMap.keys());

  // 2. Align dates and compute daily returns
  // Build map: date -> { [symbol]: dailyReturn }
  const returnsByDate = new Map<string, Record<string, number>>();

  for (const [sym, bars] of assetMap.entries()) {
    for (let i = 1; i < bars.length; i++) {
      const prev = bars[i - 1].close;
      const curr = bars[i].close;
      const ret = prev > 0 ? (curr - prev) / prev : 0;
      const date = bars[i].date;

      if (!returnsByDate.has(date)) {
        returnsByDate.set(date, {});
      }
      returnsByDate.get(date)![sym] = ret;
    }
  }

  // Filter dates where all assets have returns, and slice by lookbackDays
  const sortedDates = Array.from(returnsByDate.keys()).sort();
  const effectiveLookback = Math.min(lookbackDays, sortedDates.length);
  const targetDates = sortedDates.slice(-effectiveLookback);

  // Build aligned return vectors: sym -> number[]
  const alignedReturns: Record<string, number[]> = {};
  for (const sym of symbols) {
    alignedReturns[sym] = [];
  }

  for (const d of targetDates) {
    const dayData = returnsByDate.get(d)!;
    // If an asset is missing this date, fallback to 0 or forward fill
    for (const sym of symbols) {
      alignedReturns[sym].push(dayData[sym] !== undefined ? dayData[sym] : 0);
    }
  }

  // Helper stats: mean and stdDev
  const means: Record<string, number> = {};
  const stdDevs: Record<string, number> = {};

  for (const sym of symbols) {
    const rets = alignedReturns[sym];
    const mean = rets.reduce((a, b) => a + b, 0) / (rets.length || 1);
    const variance = rets.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (rets.length || 1);
    means[sym] = mean;
    stdDevs[sym] = Math.sqrt(variance);
  }

  // Compute correlation matrix N x N
  const n = symbols.length;
  const matrix: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        matrix[i][j] = 1.0;
        continue;
      }

      const symA = symbols[i];
      const symB = symbols[j];
      const retsA = alignedReturns[symA];
      const retsB = alignedReturns[symB];
      const meanA = means[symA];
      const meanB = means[symB];
      const stdA = stdDevs[symA];
      const stdB = stdDevs[symB];

      let cov = 0;
      for (let k = 0; k < retsA.length; k++) {
        cov += (retsA[k] - meanA) * (retsB[k] - meanB);
      }
      cov = cov / (retsA.length || 1);

      const denom = stdA * stdB;
      const corr = denom > 0 ? cov / denom : 0;
      matrix[i][j] = Number(Math.max(-1, Math.min(1, corr)).toFixed(2));
    }
  }

  // SPY stats for beta calculation
  const spyIdx = symbols.indexOf('SPY');
  const spyStd = spyIdx !== -1 ? stdDevs['SPY'] : 0.01;
  const spyVar = Math.pow(spyStd, 2);

  const assetStats = symbols.map((sym, idx) => {
    const rets = alignedReturns[sym];
    const mean = means[sym];
    const std = stdDevs[sym];
    const annualizedVol = Number((std * Math.sqrt(252) * 100).toFixed(1));
    const annualizedReturn = Number(((Math.pow(1 + mean, 252) - 1) * 100).toFixed(1));

    // Calculate beta to SPY
    let beta = 1.0;
    if (spyIdx !== -1 && spyVar > 0) {
      let covToSpy = 0;
      const spyRets = alignedReturns['SPY'];
      const spyMean = means['SPY'];
      for (let k = 0; k < rets.length; k++) {
        covToSpy += (rets[k] - mean) * (spyRets[k] - spyMean);
      }
      covToSpy = covToSpy / (rets.length || 1);
      beta = Number((covToSpy / spyVar).toFixed(2));
    }

    // Average correlation to other assets
    const otherCorrs = matrix[idx].filter((_, j) => j !== idx);
    const avgCorr = Number((otherCorrs.reduce((a, b) => a + b, 0) / (otherCorrs.length || 1)).toFixed(2));

    return {
      symbol: sym,
      annualizedReturn,
      annualizedVol,
      betaToSpy: beta,
      avgCorrelation: avgCorr,
    };
  });

  return {
    symbols,
    matrix,
    lookbackDays: targetDates.length,
    startDate: targetDates[0] || '',
    endDate: targetDates[targetDates.length - 1] || '',
    assetStats,
  };
}
