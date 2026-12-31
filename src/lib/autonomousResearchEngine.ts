/**
 * Axiom Quant AI - Autonomous Research Scientist & Capital Allocation Intelligence
 * 1. Autonomous Research Scientist: Identifies market opportunities from loaded OHLCV data,
 *    generates quantitative hypotheses, tests them with realistic costs, and rejects weak models.
 * 2. Capital Allocation Intelligence: Allocates capital exclusively to qualified strategies
 *    based on expected net returns, estimation uncertainty (SE), correlation, and portfolio risk.
 */

import { OHLCVBar } from '../types/quant';

export interface ResearchHypothesis {
  id: string;
  name: string;
  family: 'Trend' | 'Mean-Reversion' | 'Volatility' | 'Microstructure' | 'Regime-Adaptive';
  opportunityDetected: string;
  hypothesis: string;
  netReturnPct: number;
  profitFactor: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  tradeCount: number;
  uncertaintySePct: number; // Standard error of returns (estimation uncertainty)
  avgCorrelation: number;
  annualizedVolPct: number;
  status: 'QUALIFIED' | 'REJECTED';
  rejectionReasons: string[];
  returnsSeries: number[];
}

export interface CapitalAllocationDecision {
  hypothesisId: string;
  name: string;
  family: string;
  weightPct: number;
  allocatedCapitalUsd: number;
  expectedNetReturnPct: number;
  uncertaintySePct: number;
  avgCorrelation: number;
  riskContributionPct: number;
  rationale: string;
}

export interface AutonomousIntelligenceReport {
  generatedAtUtc: string;
  opportunitySummary: string;
  hypotheses: ResearchHypothesis[];
  qualifiedCount: number;
  rejectedCount: number;
  allocations: CapitalAllocationDecision[];
  cashReservePct: number;
  totalCapitalUsd: number;
  expectedPortfolioReturnPct: number;
  estimatedPortfolioVolPct: number;
}

function pearsonCorr(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 5) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 1e-12 ? Math.max(-1, Math.min(1, num / den)) : 0;
}

function evaluateSignalSeries(
  bars: OHLCVBar[],
  signalFn: (i: number, closes: number[], smaFast: number[], smaSlow: number[], vol: number[]) => number,
  costBps = 4
) {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const smaFast: number[] = new Array(n).fill(closes[0] || 1);
  const smaSlow: number[] = new Array(n).fill(closes[0] || 1);
  const vol: number[] = new Array(n).fill(0.01);

  for (let i = 1; i < n; i++) {
    const fWin = Math.min(i + 1, 3);
    const sWin = Math.min(i + 1, 9);
    let fSum = 0;
    let sSum = 0;
    for (let k = i - fWin + 1; k <= i; k++) fSum += closes[k];
    for (let k = i - sWin + 1; k <= i; k++) sSum += closes[k];
    smaFast[i] = fSum / fWin;
    smaSlow[i] = sSum / sWin;

    const r = Math.log(Math.max(1e-8, closes[i]) / Math.max(1e-8, closes[i - 1]));
    vol[i] = Math.sqrt(0.88 * vol[i - 1] * vol[i - 1] + 0.12 * r * r);
  }

  const returns: number[] = [];
  let equity = 1.0;
  let peak = 1.0;
  let maxDd = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let trades = 0;
  let prevPos = 0;

  for (let i = 9; i < n - 1; i++) {
    const pos = signalFn(i, closes, smaFast, smaSlow, vol);
    const nextRet = (closes[i + 1] - closes[i]) / Math.max(1e-8, closes[i]);
    const turnover = Math.abs(pos - prevPos);
    if (turnover > 0.01) trades += 1;
    const netRet = pos * nextRet - turnover * (costBps / 10000);
    prevPos = pos;

    returns.push(netRet);
    equity *= 1 + netRet;
    if (equity > peak) peak = equity;
    const dd = (peak - equity) / peak;
    if (dd > maxDd) maxDd = dd;

    if (netRet > 0) grossProfit += netRet;
    else grossLoss += Math.abs(netRet);
  }

  const m = returns.length || 1;
  const mean = returns.reduce((s, v) => s + v, 0) / m;
  const variance = returns.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, m - 1);
  const std = Math.sqrt(variance);
  const se = std / Math.sqrt(m);
  const sharpe = std > 1e-9 ? (mean / std) * Math.sqrt(252) : 0;
  const pf = grossLoss > 1e-9 ? grossProfit / grossLoss : grossProfit > 0 ? 3.0 : 0;

  return {
    netReturnPct: Number(((equity - 1) * 100).toFixed(2)),
    profitFactor: Number(pf.toFixed(2)),
    sharpeRatio: Number(sharpe.toFixed(2)),
    maxDrawdownPct: Number((maxDd * 100).toFixed(2)),
    tradeCount: trades,
    uncertaintySePct: Number((se * Math.sqrt(252) * 100).toFixed(2)),
    annualizedVolPct: Number((std * Math.sqrt(252) * 100).toFixed(2)),
    returnsSeries: returns,
  };
}

export function runAutonomousIntelligenceCycle(
  bars: OHLCVBar[],
  totalCapitalUsd = 100000,
  uncertaintyAversion = 0.75
): AutonomousIntelligenceReport {
  const candidates: Array<{
    id: string;
    name: string;
    family: ResearchHypothesis['family'];
    opportunityDetected: string;
    hypothesis: string;
    signalFn: (i: number, closes: number[], smaFast: number[], smaSlow: number[], vol: number[]) => number;
  }> = [
    {
      id: 'hyp_vol_scaled_trend',
      name: 'Intraday Volatility-Scaled Momentum Scalp',
      family: 'Trend',
      opportunityDetected: 'Short-horizon directional bursts across 3/9-bar intraday window.',
      hypothesis: 'Scale fast intraday scalp exposure inversely by EWMA micro-volatility.',
      signalFn: (i, _c, f, s, v) => {
        const dir = f[i] > s[i] ? 1 : -1;
        const scale = Math.min(1, 0.008 / Math.max(0.002, v[i]));
        return Number((dir * scale).toFixed(2));
      },
    },
    {
      id: 'hyp_ou_reversion',
      name: 'Intraday OU Z-Score Scalp Reversion',
      family: 'Mean-Reversion',
      opportunityDetected: 'Rapid intraday price excursions from 9-bar micro-equilibrium.',
      hypothesis: 'Scalp >0.75σ intraday excursions back to fast equilibrium mean.',
      signalFn: (i, c, _f, s, v) => {
        const z = (c[i] - s[i]) / Math.max(1e-6, s[i] * v[i] * 2.2);
        if (z > 0.75) return -0.75;
        if (z < -0.75) return 0.75;
        return 0;
      },
    },
    {
      id: 'hyp_regime_momentum',
      name: 'Micro-Volatility Compression Breakout Scalp',
      family: 'Regime-Adaptive',
      opportunityDetected: 'Intraday volatility squeezes preceding rapid directional impulse.',
      hypothesis: 'Trigger intraday breakout scalp when price leads 3/9-bar MAs under controlled vol.',
      signalFn: (i, c, f, s, v) => {
        if (v[i] > 0.04) return 0;
        if (c[i] > f[i] && f[i] >= s[i]) return 0.85;
        if (c[i] < f[i] && f[i] <= s[i]) return -0.85;
        return 0;
      },
    },
    {
      id: 'hyp_naive_scalp',
      name: 'Unfiltered 1-Bar Noise Scalp (Control)',
      family: 'Microstructure',
      opportunityDetected: 'Tick/bar-to-bar microstructure noise oscillation.',
      hypothesis: 'Fade every single-bar move without spread/regime filtering (expected to fail cost audit).',
      signalFn: (i, c) => (c[i] > c[i - 1] ? -1 : 1),
    },
  ];

  const evaluated = candidates.map((cand) => {
    const stats = evaluateSignalSeries(bars, cand.signalFn, 4);
    const rejectionReasons: string[] = [];
    if (stats.netReturnPct <= 0) rejectionReasons.push('Negative net return after costs');
    if (stats.profitFactor < 1.05) rejectionReasons.push(`Low Profit Factor (${stats.profitFactor})`);
    if (stats.maxDrawdownPct > 22) rejectionReasons.push(`Excessive Drawdown (${stats.maxDrawdownPct}%)`);
    if (stats.tradeCount < 5) rejectionReasons.push(`Insufficient trade sample (${stats.tradeCount})`);

    return {
      ...cand,
      ...stats,
      avgCorrelation: 0,
      status: (rejectionReasons.length === 0 ? 'QUALIFIED' : 'REJECTED') as 'QUALIFIED' | 'REJECTED',
      rejectionReasons,
    };
  });

  // Compute pairwise correlation across hypotheses
  for (let i = 0; i < evaluated.length; i++) {
    let sumCorr = 0;
    let cnt = 0;
    for (let j = 0; j < evaluated.length; j++) {
      if (i === j) continue;
      sumCorr += Math.abs(pearsonCorr(evaluated[i].returnsSeries, evaluated[j].returnsSeries));
      cnt += 1;
    }
    evaluated[i].avgCorrelation = Number((cnt > 0 ? sumCorr / cnt : 0).toFixed(2));
  }

  // Capital Allocation Intelligence: allocate only to QUALIFIED strategies
  const qualified = evaluated.filter((h) => h.status === 'QUALIFIED');
  const rawScores = qualified.map((h) => {
    const uncertaintyAdjustedReturn = Math.max(0.25, h.netReturnPct - uncertaintyAversion * h.uncertaintySePct);
    const riskPenalty = Math.max(2, h.annualizedVolPct) * (1 + h.avgCorrelation);
    return uncertaintyAdjustedReturn / riskPenalty;
  });

  const totalScore = rawScores.reduce((s, v) => s + v, 0);
  // Keep a dynamic cash reserve when fewer strategies qualify
  const maxInvestedPct = qualified.length === 0 ? 0 : qualified.length === 1 ? 55 : 85;
  const cashReservePct = Number((100 - maxInvestedPct).toFixed(1));

  const allocations: CapitalAllocationDecision[] = qualified.map((h, idx) => {
    const weightPct = totalScore > 0 ? Number(((rawScores[idx] / totalScore) * maxInvestedPct).toFixed(1)) : 0;
    const allocatedCapitalUsd = Math.round((weightPct / 100) * totalCapitalUsd);
    return {
      hypothesisId: h.id,
      name: h.name,
      family: h.family,
      weightPct,
      allocatedCapitalUsd,
      expectedNetReturnPct: h.netReturnPct,
      uncertaintySePct: h.uncertaintySePct,
      avgCorrelation: h.avgCorrelation,
      riskContributionPct: weightPct,
      rationale: `Qualified (PF ${h.profitFactor}, Sharpe ${h.sharpeRatio}); sized by uncertainty-adjusted return & ${h.avgCorrelation} avg corr.`,
    };
  });

  const expectedPortfolioReturnPct = Number(
    allocations.reduce((s, a) => s + (a.weightPct / 100) * a.expectedNetReturnPct, 0).toFixed(2)
  );
  const estimatedPortfolioVolPct = Number(
    Math.sqrt(
      allocations.reduce((s, a) => {
        const hyp = qualified.find((q) => q.id === a.hypothesisId);
        const w = a.weightPct / 100;
        const v = hyp ? hyp.annualizedVolPct : 10;
        return s + w * w * v * v;
      }, 0)
    ).toFixed(2)
  );

  return {
    generatedAtUtc: new Date().toISOString(),
    opportunitySummary: `Scanned ${bars.length} bars · ${qualified.length} hypotheses qualified, ${evaluated.length - qualified.length} weak models rejected.`,
    hypotheses: evaluated,
    qualifiedCount: qualified.length,
    rejectedCount: evaluated.length - qualified.length,
    allocations,
    cashReservePct,
    totalCapitalUsd,
    expectedPortfolioReturnPct,
    estimatedPortfolioVolPct,
  };
}
