/**
 * Axiom Quant AI - Tick Imbalance Bars (TIBS) & Microstructure Flow Model
 * Samples financial series in information-time based on order flow tick imbalance
 * (Marcos López de Prado - Advances in Financial Machine Learning).
 */

import { OHLCVBar, TickImbalanceBar, TIBSAnalysis } from '../types/quant';

/**
 * Computes Tick Imbalance Bars and statistical flow alerts from an OHLCV series
 */
export function analyzeTIBS(bars: OHLCVBar[], windowSize: number = 20): TIBSAnalysis {
  if (!bars || bars.length < 5) {
    return {
      totalBarsFormed: 0,
      avgTicksPerBar: 0,
      currentImbalance: 0,
      imbalanceThreshold: 1000,
      institutionalAccumulationAlert: false,
      institutionalDistributionAlert: false,
      imbalanceSeries: [],
    };
  }

  const imbalanceSeries: { date: string; imbalance: number; threshold: number; close: number }[] = [];
  let prevClose = bars[0].close;
  let prevTickSign = 1;
  let cumulativeImbalance = 0;
  const rollingWindow: number[] = [];

  const tibsBars: TickImbalanceBar[] = [];
  let currentTibTicks = 0;
  let currentTibVol = 0;
  let tibOpen = bars[0].open;
  let tibHigh = bars[0].high;
  let tibLow = bars[0].low;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const delta = bar.close - prevClose;
    let tickSign = prevTickSign;
    if (delta > 0) tickSign = 1;
    else if (delta < 0) tickSign = -1;
    prevTickSign = tickSign;
    prevClose = bar.close;

    // Signed tick volume imbalance: tickSign * volume
    const tickImbalance = tickSign * (bar.volume || 100000);
    cumulativeImbalance += tickImbalance;
    rollingWindow.push(Math.abs(tickImbalance));
    if (rollingWindow.length > windowSize) {
      rollingWindow.shift();
    }

    // Dynamic expected imbalance threshold: 1.65 * rolling average volume
    const avgVol = rollingWindow.reduce((a, b) => a + b, 0) / rollingWindow.length;
    const threshold = avgVol * 1.5;

    // Standardized z-score of imbalance
    const normalizedImbalance = threshold > 0 ? (cumulativeImbalance / threshold) : 0;

    imbalanceSeries.push({
      date: bar.date,
      imbalance: Number(normalizedImbalance.toFixed(2)),
      threshold: 1.0,
      close: bar.close,
    });

    // Check if TIB bar is completed
    currentTibTicks++;
    currentTibVol += bar.volume;
    tibHigh = Math.max(tibHigh, bar.high);
    tibLow = Math.min(tibLow, bar.low);

    if (Math.abs(cumulativeImbalance) >= threshold) {
      tibsBars.push({
        date: bar.date,
        tickCount: currentTibTicks,
        signedTickImbalance: cumulativeImbalance,
        cumulativeVolume: currentTibVol,
        open: tibOpen,
        high: tibHigh,
        low: tibLow,
        close: bar.close,
        imbalanceRatio: currentTibVol > 0 ? Number((cumulativeImbalance / currentTibVol).toFixed(3)) : 0,
      });

      // Reset for next TIB
      cumulativeImbalance = 0;
      currentTibTicks = 0;
      currentTibVol = 0;
      if (i + 1 < bars.length) {
        tibOpen = bars[i + 1].open;
        tibHigh = bars[i + 1].high;
        tibLow = bars[i + 1].low;
      }
    }
  }

  const lastImbalance = imbalanceSeries.length > 0 ? imbalanceSeries[imbalanceSeries.length - 1].imbalance : 0;
  const institutionalAccumulationAlert = lastImbalance >= 1.5;
  const institutionalDistributionAlert = lastImbalance <= -1.5;

  return {
    totalBarsFormed: tibsBars.length,
    avgTicksPerBar: tibsBars.length > 0 ? Number((bars.length / tibsBars.length).toFixed(1)) : bars.length,
    currentImbalance: lastImbalance,
    imbalanceThreshold: 1.0,
    institutionalAccumulationAlert,
    institutionalDistributionAlert,
    imbalanceSeries,
  };
}

/**
 * Calculates rolling TIB Imbalance series for rule evaluation
 */
export function calculateTIBImbalanceSeries(bars: OHLCVBar[], period: number = 20): number[] {
  const analysis = analyzeTIBS(bars, period);
  return analysis.imbalanceSeries.map((s) => s.imbalance);
}
