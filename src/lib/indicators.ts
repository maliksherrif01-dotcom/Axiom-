/**
 * Technical Indicators for Quantitative Backtesting Engine
 * Pure mathematical functions designed for lookahead-bias-free step evaluation.
 */

import { OHLCVBar, IndicatorType } from '../types/quant';

export function calculateSMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (data.length < period || period <= 0) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  result[period - 1] = sum / period;

  for (let i = period; i < data.length; i++) {
    sum += data[i] - data[i - period];
    result[i] = sum / period;
  }
  return result;
}

export function calculateEMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (data.length < period || period <= 0) return result;

  const multiplier = 2 / (period + 1);

  // Initialize with SMA
  let initialSum = 0;
  for (let i = 0; i < period; i++) {
    initialSum += data[i];
  }
  let prevEma = initialSum / period;
  result[period - 1] = prevEma;

  for (let i = period; i < data.length; i++) {
    const currentEma = (data[i] - prevEma) * multiplier + prevEma;
    result[i] = currentEma;
    prevEma = currentEma;
  }
  return result;
}

/**
 * Smoothed Moving Average (SMMA / Wilder's RMA)
 * SMMA[i] = (SMMA[i-1] * (period - 1) + data[i]) / period
 */
export function calculateSMMA(data: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (data.length < period || period <= 0) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += data[i];
  }
  let prevSmma = sum / period;
  result[period - 1] = prevSmma;

  for (let i = period; i < data.length; i++) {
    const currentSmma = (prevSmma * (period - 1) + data[i]) / period;
    result[i] = currentSmma;
    prevSmma = currentSmma;
  }
  return result;
}

/**
 * SMA applied to First Indicator's Data (e.g., 8-SMA applied to 15-SMMA)
 */
export function calculateSMMA_SMA(
  data: number[],
  smmaPeriod: number = 15,
  smaPeriod: number = 8
): (number | null)[] {
  const smma = calculateSMMA(data, smmaPeriod);
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (smaPeriod <= 0) return result;

  const validValues: number[] = [];
  const validIndices: number[] = [];
  for (let i = 0; i < smma.length; i++) {
    if (smma[i] !== null) {
      validValues.push(smma[i]!);
      validIndices.push(i);
    }
  }

  const smaOnSmma = calculateSMA(validValues, smaPeriod);
  for (let k = 0; k < smaOnSmma.length; k++) {
    if (smaOnSmma[k] !== null) {
      result[validIndices[k]] = smaOnSmma[k];
    }
  }
  return result;
}

export function calculateRSI(closes: number[], period: number = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period || period <= 0) return result;

  const gains: number[] = [];
  const losses: number[] = [];

  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    gains.push(Math.max(0, diff));
    losses.push(Math.max(0, -diff));
  }

  // Initial average gain/loss
  let avgGain = gains.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let avgLoss = losses.slice(0, period).reduce((a, b) => a + b, 0) / period;

  const firstRs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  result[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + firstRs));

  for (let i = period; i < gains.length; i++) {
    avgGain = (avgGain * (period - 1) + gains[i]) / period;
    avgLoss = (avgLoss * (period - 1) + losses[i]) / period;

    if (avgLoss === 0) {
      result[i + 1] = 100;
    } else {
      const rs = avgGain / avgLoss;
      result[i + 1] = 100 - (100 / (1 + rs));
    }
  }

  return result;
}

export interface BollingerBandsResult {
  upper: (number | null)[];
  middle: (number | null)[];
  lower: (number | null)[];
}

export function calculateBollingerBands(
  closes: number[],
  period: number = 20,
  stdDevMultiplier: number = 2.0
): BollingerBandsResult {
  const middle = calculateSMA(closes, period);
  const upper: (number | null)[] = new Array(closes.length).fill(null);
  const lower: (number | null)[] = new Array(closes.length).fill(null);

  for (let i = period - 1; i < closes.length; i++) {
    const slice = closes.slice(i - period + 1, i + 1);
    const mean = middle[i]!;
    const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    upper[i] = mean + stdDevMultiplier * stdDev;
    lower[i] = mean - stdDevMultiplier * stdDev;
  }

  return { upper, middle, lower };
}

export interface MACDResult {
  macd: (number | null)[];
  signal: (number | null)[];
  histogram: (number | null)[];
}

export function calculateMACD(
  closes: number[],
  fastPeriod: number = 12,
  slowPeriod: number = 26,
  signalPeriod: number = 9
): MACDResult {
  const fastEMA = calculateEMA(closes, fastPeriod);
  const slowEMA = calculateEMA(closes, slowPeriod);

  const macdLine: (number | null)[] = new Array(closes.length).fill(null);
  for (let i = 0; i < closes.length; i++) {
    if (fastEMA[i] !== null && slowEMA[i] !== null) {
      macdLine[i] = fastEMA[i]! - slowEMA[i]!;
    }
  }

  // Filter valid non-null macdLine values for signal calculation
  const validMacd: number[] = [];
  const validIndices: number[] = [];
  for (let i = 0; i < macdLine.length; i++) {
    if (macdLine[i] !== null) {
      validMacd.push(macdLine[i]!);
      validIndices.push(i);
    }
  }

  const signalValid = calculateEMA(validMacd, signalPeriod);
  const signalLine: (number | null)[] = new Array(closes.length).fill(null);
  const histogram: (number | null)[] = new Array(closes.length).fill(null);

  for (let k = 0; k < signalValid.length; k++) {
    const origIdx = validIndices[k];
    signalLine[origIdx] = signalValid[k];
    if (macdLine[origIdx] !== null && signalValid[k] !== null) {
      histogram[origIdx] = macdLine[origIdx]! - signalValid[k]!;
    }
  }

  return { macd: macdLine, signal: signalLine, histogram };
}

export function calculateATR(bars: OHLCVBar[], period: number = 14): (number | null)[] {
  const result: (number | null)[] = new Array(bars.length).fill(null);
  if (bars.length < period) return result;

  const trueRanges: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const currentHigh = bars[i].high;
    const currentLow = bars[i].low;
    const prevClose = bars[i - 1].close;

    const tr = Math.max(
      currentHigh - currentLow,
      Math.abs(currentHigh - prevClose),
      Math.abs(currentLow - prevClose)
    );
    trueRanges.push(tr);
  }

  // Initial ATR as simple average of first period TRs
  let atr = trueRanges.slice(0, period).reduce((a, b) => a + b, 0) / period;
  result[period - 1] = atr;

  for (let i = period; i < trueRanges.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    result[i] = atr;
  }

  return result;
}

export function calculateZScore(data: number[], period: number = 20): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (data.length < period) return result;

  for (let i = period - 1; i < data.length; i++) {
    const slice = data.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
    const stdDev = Math.sqrt(variance);
    result[i] = stdDev === 0 ? 0 : (data[i] - mean) / stdDev;
  }
  return result;
}

export function calculateROC(data: number[], period: number = 12): (number | null)[] {
  const result: (number | null)[] = new Array(data.length).fill(null);
  if (data.length <= period) return result;

  for (let i = period; i < data.length; i++) {
    const prev = data[i - period];
    result[i] = prev === 0 ? 0 : ((data[i] - prev) / prev) * 100;
  }
  return result;
}

export interface StochasticResult {
  k: (number | null)[];
  d: (number | null)[];
}

export function calculateStochastic(
  bars: OHLCVBar[],
  periodK: number = 14,
  periodD: number = 3
): StochasticResult {
  const k: (number | null)[] = new Array(bars.length).fill(null);

  for (let i = periodK - 1; i < bars.length; i++) {
    const slice = bars.slice(i - periodK + 1, i + 1);
    let highestHigh = -Infinity;
    let lowestLow = Infinity;
    for (const b of slice) {
      if (b.high > highestHigh) highestHigh = b.high;
      if (b.low < lowestLow) lowestLow = b.low;
    }

    const currentClose = bars[i].close;
    const range = highestHigh - lowestLow;
    k[i] = range === 0 ? 50 : ((currentClose - lowestLow) / range) * 100;
  }

  // Filter valid K values to smooth into D
  const validK: number[] = [];
  const validIdx: number[] = [];
  for (let i = 0; i < k.length; i++) {
    if (k[i] !== null) {
      validK.push(k[i]!);
      validIdx.push(i);
    }
  }

  const dSmoothed = calculateSMA(validK, periodD);
  const d: (number | null)[] = new Array(bars.length).fill(null);
  for (let i = 0; i < dSmoothed.length; i++) {
    if (dSmoothed[i] !== null) {
      d[validIdx[i]] = dSmoothed[i];
    }
  }

  return { k, d };
}

/**
 * Cache container for computed indicators on an OHLCV dataset
 */
export class IndicatorCache {
  private cache = new Map<string, (number | null)[]>();
  private bars: OHLCVBar[];
  private closes: number[];
  private volumes: number[];

  constructor(bars: OHLCVBar[]) {
    this.bars = bars;
    this.closes = bars.map(b => b.close);
    this.volumes = bars.map(b => b.volume);
  }

  getSeries(type: IndicatorType, period: number = 14): (number | null)[] {
    const key = `${type}_${period}`;
    if (this.cache.has(key)) {
      return this.cache.get(key)!;
    }

    let series: (number | null)[];
    switch (type) {
      case 'PRICE_CLOSE':
        series = this.closes;
        break;
      case 'SMA':
        series = calculateSMA(this.closes, period);
        break;
      case 'EMA':
        series = calculateEMA(this.closes, period);
        break;
      case 'SMMA':
        series = calculateSMMA(this.closes, period);
        break;
      case 'SMMA_SMA':
        series = calculateSMMA_SMA(this.closes, 15, period);
        break;
      case 'RSI':
        series = calculateRSI(this.closes, period);
        break;
      case 'BOLLINGER_UPPER':
        series = calculateBollingerBands(this.closes, period, 2.0).upper;
        break;
      case 'BOLLINGER_LOWER':
        series = calculateBollingerBands(this.closes, period, 2.0).lower;
        break;
      case 'BOLLINGER_MID':
        series = calculateBollingerBands(this.closes, period, 2.0).middle;
        break;
      case 'MACD':
        series = calculateMACD(this.closes, 12, 26, 9).macd;
        break;
      case 'MACD_SIGNAL':
        series = calculateMACD(this.closes, 12, 26, 9).signal;
        break;
      case 'MACD_HIST':
        series = calculateMACD(this.closes, 12, 26, 9).histogram;
        break;
      case 'ATR':
        series = calculateATR(this.bars, period);
        break;
      case 'ZSCORE':
        series = calculateZScore(this.closes, period);
        break;
      case 'ROC':
        series = calculateROC(this.closes, period);
        break;
      case 'STOCH_K':
        series = calculateStochastic(this.bars, period, 3).k;
        break;
      case 'STOCH_D':
        series = calculateStochastic(this.bars, period, 3).d;
        break;
      case 'VOLUME_SMA':
        series = calculateSMA(this.volumes, period);
        break;
      case 'TIB_IMBALANCE': {
        // Rolling tick volume imbalance normalized by dynamic expected threshold
        const imbSeries: (number | null)[] = [];
        let cum = 0;
        let prev = this.closes[0];
        for (let i = 0; i < this.closes.length; i++) {
          const delta = this.closes[i] - prev;
          const sign = delta > 0 ? 1 : delta < 0 ? -1 : 1;
          prev = this.closes[i];
          const tickImb = sign * (this.volumes[i] || 100000);
          cum = cum * 0.95 + tickImb;
          const atr = calculateATR(this.bars, period)[i] || this.closes[i] * 0.015;
          const norm = atr > 0 ? cum / (this.volumes[i] || 1000000) : 0;
          imbSeries.push(norm);
        }
        series = imbSeries;
        break;
      }
      case 'TIB_RATIO': {
        const ratios: (number | null)[] = [];
        for (let i = 0; i < this.closes.length; i++) {
          const upVol = (this.bars[i].close >= this.bars[i].open ? this.volumes[i] : 0);
          const ratio = this.volumes[i] > 0 ? (upVol / this.volumes[i]) * 2 - 1 : 0;
          ratios.push(ratio);
        }
        series = ratios;
        break;
      }
      case 'DYNAMIC_GRID_UPPER': {
        const atrs = calculateATR(this.bars, period);
        const emas = calculateEMA(this.closes, period);
        series = this.closes.map((c, i) => {
          const base = emas[i] || c;
          const atr = atrs[i] || c * 0.015;
          return base + atr * 1.5;
        });
        break;
      }
      case 'DYNAMIC_GRID_LOWER': {
        const atrs = calculateATR(this.bars, period);
        const emas = calculateEMA(this.closes, period);
        series = this.closes.map((c, i) => {
          const base = emas[i] || c;
          const atr = atrs[i] || c * 0.015;
          return base - atr * 1.5;
        });
        break;
      }
      case 'DYNAMIC_GRID_MID': {
        series = calculateEMA(this.closes, period);
        break;
      }
      default:
        series = this.closes;
    }

    this.cache.set(key, series);
    return series;
  }
}
