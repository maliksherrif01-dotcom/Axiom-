/**
 * Axiom Quant AI - Institutional Quant Models & Research-Backed Strategy Desk
 * Live Black-Scholes-Merton Options & Greeks, Statistical Arbitrage (OU),
 * Fama-French Multi-Factor Investing, Avellaneda-Stoikov Market Making,
 * Almgren-Chriss Optimal Execution, and Kalman Filter State Estimation.
 */

import React, { useMemo, useState, useEffect } from 'react';
import { OHLCVBar, TradingStrategy, BacktestResult } from '../types/quant';
import { PRESET_STRATEGIES } from '../lib/presetStrategies';
import { InstitutionalQuantLab } from './InstitutionalQuantLab';
import {
  calculateBlackScholes,
  computeQuantModelsSnapshot,
} from '../lib/quantModelsEngine';
import {
  getReconstructedModels,
  RECONSTRUCTED_MODELS_EVENT,
  ReconstructedPaperModel,
} from '../lib/reconstructedRegistry';
import {
  Calculator,
  Layers,
  TrendingUp,
  Activity,
  Scale,
  Zap,
  Play,
  CheckCircle2,
  BookOpen,
  Download,
} from 'lucide-react';
import { triggerFileDownload } from '../lib/strategyExporter';

interface QuantModelsViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  activeStrategy?: TradingStrategy;
  backtestResult?: BacktestResult | null;
  onDeployStrategy: (strategy: TradingStrategy) => void;
}

export const QuantModelsViewer: React.FC<QuantModelsViewerProps> = ({
  symbol,
  bars,
  activeStrategy,
  backtestResult = null,
  onDeployStrategy,
}) => {
  const snapshot = useMemo(() => computeQuantModelsSnapshot(bars), [bars]);

  const [strike, setStrike] = useState<number>(() => Number(snapshot.spotPrice.toFixed(2)));
  const [daysToExpiry, setDaysToExpiry] = useState<number>(30);
  const [riskFreeRate, setRiskFreeRate] = useState<number>(4.5);
  const [impliedVol, setImpliedVol] = useState<number>(() =>
    Math.max(8, Number(snapshot.realizedVolPct.toFixed(1)))
  );
  const [deployedMsg, setDeployedMsg] = useState<string | null>(null);
  const [reconstructedModels, setReconstructedModels] = useState<ReconstructedPaperModel[]>(() =>
    getReconstructedModels()
  );

  useEffect(() => {
    const handleUpdate = () => setReconstructedModels(getReconstructedModels());
    window.addEventListener(RECONSTRUCTED_MODELS_EVENT, handleUpdate);
    return () => window.removeEventListener(RECONSTRUCTED_MODELS_EVENT, handleUpdate);
  }, []);

  useEffect(() => {
    setStrike(Number(snapshot.spotPrice.toFixed(2)));
    setImpliedVol(Math.max(8, Number(snapshot.realizedVolPct.toFixed(1))));
  }, [symbol, snapshot.spotPrice, snapshot.realizedVolPct]);

  const bsm = useMemo(
    () =>
      calculateBlackScholes(
        snapshot.spotPrice,
        strike,
        daysToExpiry,
        riskFreeRate,
        impliedVol
      ),
    [snapshot.spotPrice, strike, daysToExpiry, riskFreeRate, impliedVol]
  );

  const [ssmProcessNoise, setSsmProcessNoise] = useState<number>(0.015);
  const [ssmObsNoise, setSsmObsNoise] = useState<number>(0.25);

  // 2D Local Linear Trend State-Space Model (Kalman Filter for Dynamic Trend Estimation)
  const ssmTrend = useMemo(() => {
    if (bars.length < 20) return null;
    let level = bars[0].close;
    let velocity = 0;
    let p00 = 1.0, p01 = 0.0, p10 = 0.0, p11 = 1.0;
    const qLevel = ssmProcessNoise * 0.1;
    const qVel = ssmProcessNoise * 0.01;
    const rObs = Math.max(0.01, ssmObsNoise);
    let lastGain = 0;
    let lastInnovation = 0;

    for (let i = 1; i < bars.length; i++) {
      // Predict: x_{t|t-1} = F x_{t-1}, P_{t|t-1} = F P F^T + Q
      const predLevel = level + velocity;
      const predVel = velocity;
      const np00 = p00 + p10 + p01 + p11 + qLevel;
      const np01 = p01 + p11;
      const np10 = p10 + p11;
      const np11 = p11 + qVel;

      // Update: y_t = z_t - H x_{t|t-1}
      const y = bars[i].close - predLevel;
      const S = np00 + rObs;
      const k0 = np00 / S;
      const k1 = np10 / S;

      level = predLevel + k0 * y;
      velocity = predVel + k1 * y;
      p00 = (1 - k0) * np00;
      p01 = (1 - k0) * np01;
      p10 = np10 - k1 * np00;
      p11 = np11 - k1 * np01;
      lastGain = k0;
      lastInnovation = y / Math.sqrt(Math.max(1e-9, S));
    }

    const velBps = level > 0 ? (velocity / level) * 10000 : 0;
    const signal: 'LONG_TREND' | 'SHORT_TREND' | 'FLAT' =
      velBps > 0.8 ? 'LONG_TREND' : velBps < -0.8 ? 'SHORT_TREND' : 'FLAT';

    return { level, velocity, velBps, kalmanGain: lastGain, innovationZ: lastInnovation, signal };
  }, [bars, ssmProcessNoise, ssmObsNoise]);

  const handleDownloadSsmPython = () => {
    const code = `"""
AXIOM State-Space Model (SSM) Kalman Trend-Following Strategy (${symbol})
2D Local Linear Trend Kalman Filter: x_t = [level_t, velocity_t]^T
Process Noise Q=${ssmProcessNoise} | Observation Noise R=${ssmObsNoise}
Mode: RESEARCH / DEMO ONLY (LIVE_TRADING=False)
"""
import numpy as np
import pandas as pd

def run_ssm_kalman_trend(df: pd.DataFrame, q_scale: float = ${ssmProcessNoise}, r_obs: float = ${ssmObsNoise}) -> pd.DataFrame:
    close = df["close"].values
    n = len(close)
    levels = np.zeros(n)
    vels = np.zeros(n)
    gains = np.zeros(n)
    level, vel = close[0], 0.0
    p00, p01, p10, p11 = 1.0, 0.0, 0.0, 1.0
    q_lvl, q_vel = q_scale * 0.1, q_scale * 0.01

    for i in range(n):
        pred_lvl, pred_vel = level + vel, vel
        np00 = p00 + p10 + p01 + p11 + q_lvl
        np01 = p01 + p11
        np10 = p10 + p11
        np11 = p11 + q_vel
        y = close[i] - pred_lvl
        S = np00 + r_obs
        k0, k1 = np00 / S, np10 / S
        level = pred_lvl + k0 * y
        vel = pred_vel + k1 * y
        p00, p01 = (1 - k0) * np00, (1 - k0) * np01
        p10, p11 = np10 - k1 * np00, np11 - k1 * np01
        levels[i], vels[i], gains[i] = level, vel, k0

    out = df.copy()
    out["ssm_level"] = levels
    out["ssm_vel_bps"] = (vels / np.maximum(levels, 1e-9)) * 1e4
    out["kalman_gain"] = gains
    out["signal"] = np.where(out["ssm_vel_bps"] > 0.8, 1, np.where(out["ssm_vel_bps"] < -0.8, -1, 0))
    return out

if __name__ == "__main__":
    print("AXIOM SSM Kalman Trend-Following Strategy ready for ${symbol}.")
`;
    triggerFileDownload(code, `ssm_kalman_trend_${symbol.toLowerCase()}.py`, 'text/x-python');
  };

  const handleDeployById = (strategyId: string) => {
    const found = PRESET_STRATEGIES.find((s) => s.id === strategyId);
    if (found) {
      onDeployStrategy(found);
      setDeployedMsg(`Loaded "${found.name}" into active backtester & execution engine.`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-4 h-4 text-cyan-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Institutional Quant Models Suite ({symbol})
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Research-paper-derived mathematical models computed live on{' '}
            <strong className="text-white font-mono">{symbol}</strong> (Spot:{' '}
            <span className="text-cyan-300 font-mono">${snapshot.spotPrice.toFixed(2)}</span> ·
            Realized Vol:{' '}
            <span className="text-amber-400 font-mono">{snapshot.realizedVolPct}%</span>).
          </p>
        </div>
      </div>

      {deployedMsg && (
        <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{deployedMsg}</span>
        </div>
      )}

      {/* Reconstructed Research Paper Models */}
      {reconstructedModels.length > 0 && (
        <div className="p-5 rounded-xl bg-slate-900/60 border border-cyan-500/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                Reconstructed Research Paper Models ({reconstructedModels.length})
              </span>
            </div>
            <span className="text-[11px] font-mono text-emerald-400">
              Auto-Synced to Quant Models &amp; Strategies
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {reconstructedModels.map((model) => (
              <div
                key={model.id}
                className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">{model.paperTitle}</div>
                      <div className="text-[10px] font-mono text-slate-400">{model.authors}</div>
                    </div>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 ${
                        model.passedAllTests
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                      }`}
                    >
                      {model.passedAllTests ? 'VERIFIED' : 'CANDIDATE'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {model.signalMechanism}
                  </p>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-cyan-300 break-words">
                    {model.mathematicalFormulation}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 text-[10px] font-mono">
                    <span className="text-slate-400">
                      Sharpe: <strong className="text-emerald-400">{model.sharpeRatio.toFixed(2)}</strong>
                    </span>
                    <span className="text-slate-400">
                      CAGR: <strong className="text-cyan-300">{model.cagrPercent.toFixed(1)}%</strong>
                    </span>
                    <span className="text-slate-400">
                      Max DD: <strong className="text-rose-400">{model.maxDrawdownPercent.toFixed(1)}%</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onDeployStrategy(model.strategy);
                      setDeployedMsg(
                        `Loaded reconstructed model "${model.strategy.name}" into active backtester & market execution engine.`
                      );
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    <span>Deploy Strategy</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. Black-Scholes-Merton Options Pricing & Greeks Desk */}
      <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              Black-Scholes-Merton (BSM) Options Pricing &amp; Greeks Engine
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleDeployById('strat_bsm_vrp_gamma')}
            className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
          >
            <Play className="w-3 h-3" />
            <span>Deploy BSM Volatility Risk Premium Strategy</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
          <label className="space-y-1">
            <span className="text-[10px] text-slate-400 uppercase block">Strike (K)</span>
            <input
              type="number"
              step="1"
              value={strike}
              onChange={(e) => setStrike(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-slate-400 uppercase block">Days to Expiry (T)</span>
            <input
              type="number"
              min="1"
              max="365"
              value={daysToExpiry}
              onChange={(e) => setDaysToExpiry(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-slate-400 uppercase block">Risk-Free Rate (r %)</span>
            <input
              type="number"
              step="0.1"
              value={riskFreeRate}
              onChange={(e) => setRiskFreeRate(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white tabular-nums"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] text-slate-400 uppercase block">Implied Vol (σ %)</span>
            <input
              type="number"
              step="0.5"
              value={impliedVol}
              onChange={(e) => setImpliedVol(Number(e.target.value))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-amber-300 tabular-nums"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono tabular-nums">
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Call Price</div>
            <div className="text-base font-bold text-emerald-400 mt-0.5">${bsm.callPrice.toFixed(2)}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Put Price</div>
            <div className="text-base font-bold text-rose-400 mt-0.5">${bsm.putPrice.toFixed(2)}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Delta (Δ C/P)</div>
            <div className="text-sm font-bold text-white mt-1">
              {bsm.callDelta.toFixed(2)} / {bsm.putDelta.toFixed(2)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Gamma (Γ)</div>
            <div className="text-sm font-bold text-cyan-300 mt-1">{bsm.gamma.toFixed(5)}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Vega (1% σ)</div>
            <div className="text-sm font-bold text-amber-300 mt-1">${bsm.vega.toFixed(2)}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-500 uppercase">Theta (Daily)</div>
            <div className="text-sm font-bold text-rose-300 mt-1">${bsm.callThetaDaily.toFixed(2)}/d</div>
          </div>
        </div>
      </div>

      {/* 2. Core Quantitative Field Models Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Statistical Arbitrage (Ornstein-Uhlenbeck) */}
        <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold uppercase text-white">
                Statistical Arbitrage (Ornstein-Uhlenbeck)
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleDeployById('strat_zscore_extreme')}
              className="px-2 py-0.5 text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded cursor-pointer"
            >
              Deploy Stat-Arb
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">60-Bar Z-Score</div>
              <div className="text-sm font-bold text-white">{snapshot.statArb.zScore60}σ</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">OU Half-Life</div>
              <div className="text-sm font-bold text-cyan-400">{snapshot.statArb.ouHalfLifeDays}d</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Equilibrium μ</div>
              <div className="text-sm font-bold text-emerald-400">${snapshot.statArb.fairValue}</div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400">
            Signal: <strong className="text-white">{snapshot.statArb.meanReversionSignal}</strong>
          </div>
        </div>

        {/* Fama-French Multi-Factor Investing */}
        <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold uppercase text-white">
                Fama-French Multi-Factor Investing
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleDeployById('strat_fama_french_multifactor')}
              className="px-2 py-0.5 text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-emerald-300 rounded cursor-pointer"
            >
              Deploy Factor
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Momentum (WML)</div>
              <div className="text-sm font-bold text-white">{snapshot.factorInvesting.momentumScore}σ</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Low-Vol (BAB)</div>
              <div className="text-sm font-bold text-cyan-400">{snapshot.factorInvesting.lowVolScore}σ</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Est. Alpha</div>
              <div className="text-sm font-bold text-emerald-400">
                {snapshot.factorInvesting.compositeFactorAlphaBps >= 0 ? '+' : ''}
                {snapshot.factorInvesting.compositeFactorAlphaBps} bps
              </div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400">
            Tilt: <strong className="text-white">{snapshot.factorInvesting.regimeTilt}</strong>
          </div>
        </div>

        {/* Avellaneda-Stoikov Optimal Market Making */}
        <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-bold uppercase text-white">
                Avellaneda-Stoikov Market Making
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleDeployById('strat_avellaneda_stoikov_mm')}
              className="px-2 py-0.5 text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 rounded cursor-pointer"
            >
              Deploy MM
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Optimal Bid</div>
              <div className="text-sm font-bold text-emerald-400">${snapshot.avellanedaStoikov.bidQuote}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Optimal Ask</div>
              <div className="text-sm font-bold text-rose-400">${snapshot.avellanedaStoikov.askQuote}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Spread</div>
              <div className="text-sm font-bold text-amber-300">{snapshot.avellanedaStoikov.optimalSpreadBps} bps</div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400">
            Almgren-Chriss Impact: <strong className="text-white">{snapshot.almgrenChriss.temporaryImpactBps} bps temp</strong> · {snapshot.almgrenChriss.optimalHorizonSlices} TWAP slices
          </div>
        </div>

        {/* Kalman Filter State Estimator */}
        <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold uppercase text-white">
                Kalman Filter Adaptive State Estimator
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleDeployById('strat_kalman_adaptive_trend')}
              className="px-2 py-0.5 text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded cursor-pointer"
            >
              Deploy Kalman
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Filtered State</div>
              <div className="text-sm font-bold text-white">${snapshot.kalmanFilter.filteredPrice}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Innovation Z</div>
              <div className="text-sm font-bold text-cyan-400">{snapshot.kalmanFilter.innovationZ}σ</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">State Slope</div>
              <div className="text-sm font-bold text-emerald-400">{snapshot.kalmanFilter.trendSlopePct}%</div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400">
            Recursive Bayesian state-space filter separating latent trend from microstructure noise.
          </div>
        </div>
      </div>

      {/* State-Space Model (SSM) Kalman Trend-Following Strategy */}
      {ssmTrend && (
        <div className="p-5 rounded-xl bg-slate-900/70 border border-cyan-500/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">
                  State-Space Model (SSM) — Kalman Dynamic Trend-Following ({symbol})
                </h3>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                    ssmTrend.signal === 'LONG_TREND'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : ssmTrend.signal === 'SHORT_TREND'
                        ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {ssmTrend.signal}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                2D Local Linear Trend SSM (<code className="text-cyan-300">x_t = [level, velocity]^T</code>) recursively updating trend slope &amp; Kalman Gain <code className="text-cyan-300">K_t</code> for trending regimes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSsmPython}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-mono font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download SSM .py</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeployById('strat_kalman_adaptive_trend')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-mono font-bold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Deploy SSM Trend</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Latent Level</div>
              <div className="text-sm font-bold text-white">${ssmTrend.level.toFixed(2)}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Trend Velocity</div>
              <div className={ssmTrend.velBps >= 0 ? 'text-sm font-bold text-emerald-400' : 'text-sm font-bold text-rose-400'}>
                {ssmTrend.velBps >= 0 ? '+' : ''}{ssmTrend.velBps.toFixed(2)} bps/bar
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Kalman Gain (K)</div>
              <div className="text-sm font-bold text-cyan-300">{ssmTrend.kalmanGain.toFixed(4)}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Innovation Z</div>
              <div className="text-sm font-bold text-amber-300">{ssmTrend.innovationZ.toFixed(2)}σ</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400 pt-1">
            <label className="flex items-center gap-2">
              <span>Process Noise Q={ssmProcessNoise.toFixed(3)}</span>
              <input
                type="range"
                min={0.002}
                max={0.1}
                step={0.002}
                value={ssmProcessNoise}
                onChange={(e) => setSsmProcessNoise(Number(e.target.value))}
                className="w-24 accent-cyan-400"
              />
            </label>
            <label className="flex items-center gap-2">
              <span>Observation Noise R={ssmObsNoise.toFixed(2)}</span>
              <input
                type="range"
                min={0.05}
                max={1.0}
                step={0.05}
                value={ssmObsNoise}
                onChange={(e) => setSsmObsNoise(Number(e.target.value))}
                className="w-24 accent-cyan-400"
              />
            </label>
          </div>
        </div>
      )}

      {/* Institutional ML, Econometrics, NautilusTrader, DNA/Autopsy/Evolution & Validation Suite */}
      <InstitutionalQuantLab
        symbol={symbol}
        bars={bars}
        strategy={activeStrategy || PRESET_STRATEGIES[0]}
        backtestResult={backtestResult}
        onDeployStrategy={onDeployStrategy}
      />
    </div>
  );
};
