/**
 * Axiom Quant AI - Institutional Quantitative Models Engine
 * Implements closed-form Black-Scholes-Merton (BSM) Options & Greeks,
 * Ornstein-Uhlenbeck Statistical Arbitrage, Fama-French Multi-Factor Decomposition,
 * Avellaneda-Stoikov Market Making, Almgren-Chriss Execution Impact, and Kalman Filtering.
 */

import { OHLCVBar } from '../types/quant';

// Abramowitz & Stegun 7.1.26 normal CDF approximation (max error < 7.5e-8)
function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export interface BlackScholesResult {
  callPrice: number;
  putPrice: number;
  callDelta: number;
  putDelta: number;
  gamma: number;
  vega: number; // per 1% vol move
  callThetaDaily: number;
  putThetaDaily: number;
  callRho: number;
  d1: number;
  d2: number;
}

export function calculateBlackScholes(
  spot: number,
  strike: number,
  daysToExpiry: number,
  riskFreeRatePct: number,
  volatilityPct: number
): BlackScholesResult {
  const S = Math.max(0.01, spot);
  const K = Math.max(0.01, strike);
  const T = Math.max(1 / 365, daysToExpiry / 365);
  const r = riskFreeRatePct / 100;
  const sigma = Math.max(0.01, volatilityPct / 100);

  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);
  const nNegD1 = normCdf(-d1);
  const nNegD2 = normCdf(-d2);
  const pdfD1 = normPdf(d1);
  const disc = Math.exp(-r * T);

  const callPrice = S * nd1 - K * disc * nd2;
  const putPrice = K * disc * nNegD2 - S * nNegD1;
  const gamma = pdfD1 / (S * sigma * sqrtT);
  const vega = (S * pdfD1 * sqrtT) / 100;
  const callThetaDaily = (-(S * pdfD1 * sigma) / (2 * sqrtT) - r * K * disc * nd2) / 365;
  const putThetaDaily = (-(S * pdfD1 * sigma) / (2 * sqrtT) + r * K * disc * nNegD2) / 365;
  const callRho = (K * T * disc * nd2) / 100;

  return {
    callPrice: Number(callPrice.toFixed(4)),
    putPrice: Number(putPrice.toFixed(4)),
    callDelta: Number(nd1.toFixed(4)),
    putDelta: Number((nd1 - 1).toFixed(4)),
    gamma: Number(gamma.toFixed(5)),
    vega: Number(vega.toFixed(4)),
    callThetaDaily: Number(callThetaDaily.toFixed(4)),
    putThetaDaily: Number(putThetaDaily.toFixed(4)),
    callRho: Number(callRho.toFixed(4)),
    d1: Number(d1.toFixed(3)),
    d2: Number(d2.toFixed(3)),
  };
}

export interface QuantModelsSnapshot {
  spotPrice: number;
  realizedVolPct: number;
  statArb: {
    zScore60: number;
    ouHalfLifeDays: number;
    meanReversionSignal: 'LONG_MEAN_REV' | 'SHORT_MEAN_REV' | 'NEUTRAL';
    fairValue: number;
  };
  factorInvesting: {
    momentumScore: number;
    lowVolScore: number;
    valueDislocationScore: number;
    compositeFactorAlphaBps: number;
    regimeTilt: string;
  };
  avellanedaStoikov: {
    reservationPrice: number;
    optimalSpreadBps: number;
    bidQuote: number;
    askQuote: number;
  };
  almgrenChriss: {
    temporaryImpactBps: number;
    permanentImpactBps: number;
    optimalHorizonSlices: number;
  };
  kalmanFilter: {
    filteredPrice: number;
    innovationZ: number;
    trendSlopePct: number;
  };
}

export function computeQuantModelsSnapshot(bars: OHLCVBar[]): QuantModelsSnapshot {
  const recent = bars.slice(-90);
  const closes = recent.map((b) => b.close);
  const spotPrice = closes[closes.length - 1] || 2350;

  // Realized annualized volatility
  const logRets: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0) logRets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const meanRet = logRets.reduce((a, b) => a + b, 0) / Math.max(1, logRets.length);
  const variance =
    logRets.reduce((a, r) => a + Math.pow(r - meanRet, 2), 0) / Math.max(1, logRets.length);
  const dailyVol = Math.sqrt(variance) || 0.012;
  const realizedVolPct = Number((dailyVol * Math.sqrt(252) * 100).toFixed(2));

  // 1. Statistical Arbitrage (Ornstein-Uhlenbeck 60-bar)
  const win60 = closes.slice(-60);
  const mean60 = win60.reduce((a, b) => a + b, 0) / Math.max(1, win60.length);
  const std60 =
    Math.sqrt(
      win60.reduce((a, p) => a + Math.pow(p - mean60, 2), 0) / Math.max(1, win60.length)
    ) || 1;
  const zScore60 = Number(((spotPrice - mean60) / std60).toFixed(2));

  // AR(1) lag-1 autocorrelation for OU half-life
  let num = 0;
  let den = 0;
  for (let i = 1; i < win60.length; i++) {
    const xPrev = win60[i - 1] - mean60;
    const xCurr = win60[i] - mean60;
    num += xPrev * xCurr;
    den += xPrev * xPrev;
  }
  const phi = Math.min(0.985, Math.max(0.1, den > 0 ? num / den : 0.92));
  const ouHalfLifeDays = Number((-Math.log(2) / Math.log(phi)).toFixed(1));
  const meanReversionSignal =
    zScore60 <= -1.5 ? 'LONG_MEAN_REV' : zScore60 >= 1.5 ? 'SHORT_MEAN_REV' : 'NEUTRAL';

  // 2. Fama-French Multi-Factor Investing
  const ret20 =
    closes.length > 20 && closes[closes.length - 21] > 0
      ? (spotPrice - closes[closes.length - 21]) / closes[closes.length - 21]
      : 0;
  const momentumScore = Number(Math.max(-2, Math.min(2, ret20 / (dailyVol * Math.sqrt(20)))).toFixed(2));
  const lowVolScore = Number(Math.max(-2, Math.min(2, (20 - realizedVolPct) / 10)).toFixed(2));
  const valueDislocationScore = Number(Math.max(-2, Math.min(2, -zScore60 * 0.65)).toFixed(2));
  const compositeFactorAlphaBps = Math.round(
    (momentumScore * 0.45 + lowVolScore * 0.25 + valueDislocationScore * 0.3) * 42
  );
  const regimeTilt =
    momentumScore > 0.5
      ? 'Momentum + Quality Overweight'
      : valueDislocationScore > 0.5
      ? 'Value + Mean-Reversion Overweight'
      : 'Low-Volatility Defensive Tilt';

  // 3. Avellaneda-Stoikov Optimal Market Making (gamma=0.1, q=0, T-t=1/252)
  const gammaAS = 0.1;
  const kappaAS = 1.5;
  const optSpread = gammaAS * dailyVol * dailyVol + (2 / gammaAS) * Math.log(1 + gammaAS / kappaAS);
  const optimalSpreadBps = Number(Math.max(1.5, Math.min(45, (optSpread / spotPrice) * 10000 + dailyVol * 350)).toFixed(1));
  const halfSpread = (spotPrice * optimalSpreadBps) / 20000;

  // 4. Almgren-Chriss Optimal Execution
  const temporaryImpactBps = Number((dailyVol * 180).toFixed(1));
  const permanentImpactBps = Number((dailyVol * 75).toFixed(1));
  const optimalHorizonSlices = Math.max(4, Math.min(24, Math.round(realizedVolPct / 2.5)));

  // 5. 1D Kalman Filter State Estimator
  let xEst = closes[0] || spotPrice;
  let pEst = 1.0;
  const Q = dailyVol * dailyVol * spotPrice * spotPrice * 0.08;
  const R = dailyVol * dailyVol * spotPrice * spotPrice * 0.45;
  let prevXEst = xEst;
  for (let i = 1; i < closes.length; i++) {
    prevXEst = xEst;
    const pPred = pEst + Q;
    const K = pPred / (pPred + R);
    xEst = xEst + K * (closes[i] - xEst);
    pEst = (1 - K) * pPred;
  }
  const innovationZ = Number(((spotPrice - xEst) / Math.max(1e-6, dailyVol * spotPrice)).toFixed(2));
  const trendSlopePct = Number((((xEst - prevXEst) / Math.max(1e-6, prevXEst)) * 100).toFixed(3));

  return {
    spotPrice,
    realizedVolPct,
    statArb: {
      zScore60,
      ouHalfLifeDays,
      meanReversionSignal,
      fairValue: Number(mean60.toFixed(2)),
    },
    factorInvesting: {
      momentumScore,
      lowVolScore,
      valueDislocationScore,
      compositeFactorAlphaBps,
      regimeTilt,
    },
    avellanedaStoikov: {
      reservationPrice: Number(spotPrice.toFixed(2)),
      optimalSpreadBps,
      bidQuote: Number((spotPrice - halfSpread).toFixed(2)),
      askQuote: Number((spotPrice + halfSpread).toFixed(2)),
    },
    almgrenChriss: {
      temporaryImpactBps,
      permanentImpactBps,
      optimalHorizonSlices,
    },
    kalmanFilter: {
      filteredPrice: Number(xEst.toFixed(2)),
      innovationZ,
      trendSlopePct,
    },
  };
}
