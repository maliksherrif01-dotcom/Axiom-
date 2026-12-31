/**
 * Axiom Quant AI - Hidden Markov Model (HMM) Market Regime Classifier View
 * Categorizes current market volatility & drift into 4 latent regimes
 * (Bullish, Bearish, Sideways, High Volatility) and automatically adapts
 * active strategy risk & sizing parameters.
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, TradingStrategy } from '../types/quant';
import {
  HMM_STATES,
  HMMRegimeState,
  runHMMRegimeClassifier,
} from '../lib/hmmRegimeClassifier';
import { VolatilitySurface3D } from './VolatilitySurface3D';
import {
  Activity,
  CheckCircle2,
  Sliders,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Minus,
  AlertTriangle,
} from 'lucide-react';

interface MarketRegimeClassifierViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  activeStrategy: TradingStrategy;
  onApplyAdaptedStrategy: (strategy: TradingStrategy) => void;
}

const REGIME_COLORS: Record<
  HMMRegimeState,
  { text: string; bg: string; border: string; hex: string }
> = {
  BULLISH: {
    text: 'text-emerald-400',
    bg: 'bg-emerald-500/15',
    border: 'border-emerald-500/40',
    hex: '#10b981',
  },
  BEARISH: {
    text: 'text-rose-400',
    bg: 'bg-rose-500/15',
    border: 'border-rose-500/40',
    hex: '#f43f5e',
  },
  SIDEWAYS: {
    text: 'text-cyan-400',
    bg: 'bg-cyan-500/15',
    border: 'border-cyan-500/40',
    hex: '#06b6d4',
  },
  HIGH_VOLATILITY: {
    text: 'text-amber-400',
    bg: 'bg-amber-500/15',
    border: 'border-amber-500/40',
    hex: '#f59e0b',
  },
};

export const MarketRegimeClassifierViewer: React.FC<MarketRegimeClassifierViewerProps> = ({
  symbol,
  bars,
  activeStrategy,
  onApplyAdaptedStrategy,
}) => {
  const [autoAdaptEnabled, setAutoAdaptEnabled] = useState<boolean>(true);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const analysis = useMemo(
    () => runHMMRegimeClassifier(bars, activeStrategy),
    [bars, activeStrategy]
  );

  const currentStyle = REGIME_COLORS[analysis.currentRegime];

  const handleApply = () => {
    onApplyAdaptedStrategy(analysis.adaptedStrategy);
    setAppliedBanner(
      `Applied ${analysis.currentRegime.replace('_', ' ')} HMM parameters to "${activeStrategy.name}".`
    );
  };

  const RegimeIcon =
    analysis.currentRegime === 'BULLISH'
      ? TrendingUp
      : analysis.currentRegime === 'BEARISH'
      ? TrendingDown
      : analysis.currentRegime === 'HIGH_VOLATILITY'
      ? AlertTriangle
      : Minus;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Hidden Markov Model (HMM) Market Regime Classifier
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            4-State Gaussian HMM forward-backward inference over rolling drift and realized volatility for{' '}
            <strong className="text-white font-mono">{symbol}</strong>, with automated parameter adaptation for{' '}
            <strong className="text-cyan-300">{activeStrategy.name}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAutoAdaptEnabled((prev) => !prev)}
            className={`px-3 py-2 rounded-lg text-xs font-mono font-bold border transition-colors cursor-pointer ${
              autoAdaptEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-950 border-slate-700 text-slate-400'
            }`}
          >
            Auto-Adapt: {autoAdaptEnabled ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={handleApply}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Apply Regime Parameters</span>
          </button>
        </div>
      </div>

      {appliedBanner && (
        <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{appliedBanner}</span>
        </div>
      )}

      {/* Current Regime Summary + 4-State Posterior Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`lg:col-span-4 p-5 rounded-xl border ${currentStyle.bg} ${currentStyle.border} space-y-3`}>
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300">
              Active Latent HMM State
            </span>
            <RegimeIcon className={`w-5 h-5 ${currentStyle.text}`} />
          </div>
          <div className={`text-2xl font-bold font-mono ${currentStyle.text}`}>
            {analysis.currentRegime.replace('_', ' ')}
          </div>
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/60 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-slate-400">Posterior</div>
              <div className="font-bold text-white">{analysis.confidencePct}%</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Ann. Vol</div>
              <div className="font-bold text-amber-400">{analysis.currentAnnualVolPct}%</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Ann. Drift</div>
              <div
                className={`font-bold ${
                  analysis.currentAnnualDriftPct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {analysis.currentAnnualDriftPct >= 0 ? '+' : ''}
                {analysis.currentAnnualDriftPct}%
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {analysis.stateStats.map((st) => {
            const style = REGIME_COLORS[st.state];
            const isCurrent = st.state === analysis.currentRegime;
            return (
              <div
                key={st.state}
                className={`p-3.5 rounded-xl border font-mono space-y-2 ${
                  isCurrent
                    ? `${style.bg} ${style.border}`
                    : 'bg-slate-900/40 border-slate-800'
                }`}
              >
                <div className={`text-[11px] font-bold ${style.text}`}>{st.label}</div>
                <div className="text-xl font-bold text-white tabular-nums">
                  {(st.posteriorProb * 100).toFixed(1)}%
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(4, st.posteriorProb * 100)}%`,
                      backgroundColor: style.hex,
                    }}
                  />
                </div>
                <div className="text-[10px] text-slate-400 flex justify-between tabular-nums">
                  <span>Occ: {st.occupancyPct}%</span>
                  <span>Vol: {st.annualVolPct}%</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* HMM Regime Timeline Chart */}
      <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
        <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            Decoded HMM Regime Ribbon &amp; Price Trajectory ({symbol})
          </span>
          <div className="flex items-center gap-3 text-[10px] font-mono text-slate-400">
            {HMM_STATES.map((st) => (
              <span key={st} className="flex items-center gap-1">
                <span
                  className="w-2 h-2 rounded-sm inline-block"
                  style={{ backgroundColor: REGIME_COLORS[st].hex }}
                />
                {st.replace('_', ' ')}
              </span>
            ))}
          </div>
        </div>

        <svg viewBox="0 0 680 180" className="w-full h-44 font-mono">
          {analysis.timeline.length > 1 && (() => {
            const pts = analysis.timeline;
            const minP = Math.min(...pts.map((p) => p.close));
            const maxP = Math.max(...pts.map((p) => p.close));
            const range = Math.max(1e-6, maxP - minP);
            const bandW = 620 / pts.length;

            const poly = pts
              .map((p, i) => {
                const x = 35 + (i / (pts.length - 1)) * 620;
                const y = 148 - ((p.close - minP) / range) * 120;
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');

            return (
              <>
                {pts.map((p, i) => (
                  <rect
                    key={`${p.date}-${i}`}
                    x={35 + i * bandW}
                    y={18}
                    width={Math.max(1, bandW + 0.5)}
                    height={140}
                    fill={REGIME_COLORS[p.regime].hex}
                    fillOpacity="0.14"
                  >
                    <title>{`${p.date}: ${p.regime} (${p.confidence}% conf) | Close: ${p.close.toFixed(2)} | Vol: ${p.volPct}%`}</title>
                  </rect>
                ))}
                <polyline fill="none" stroke="#f8fafc" strokeWidth="2" points={poly} />
                <text x="4" y="28" fill="#94a3b8" fontSize="9">
                  {maxP.toFixed(2)}
                </text>
                <text x="4" y="152" fill="#94a3b8" fontSize="9">
                  {minP.toFixed(2)}
                </text>
              </>
            );
          })()}
        </svg>
      </div>

      {/* Bottom Split: 4x4 Markov Transition Matrix + Auto-Adapted Strategy Parameters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Transition Matrix */}
        <div className="lg:col-span-6 p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            4×4 Markov Transition Probability Matrix P(Sₜ | Sₜ₋₁)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead>
                <tr className="text-[10px] text-slate-400 border-b border-slate-800">
                  <th className="py-2 text-left">From \ To</th>
                  {HMM_STATES.map((st) => (
                    <th key={st} className="py-2 text-center">
                      {st.slice(0, 4)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {HMM_STATES.map((fromState, rIdx) => (
                  <tr key={fromState}>
                    <td className={`py-2 font-bold ${REGIME_COLORS[fromState].text}`}>
                      {fromState.replace('_', ' ')}
                    </td>
                    {analysis.transitionMatrix[rIdx].map((prob, cIdx) => (
                      <td key={cIdx} className="py-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded ${
                            prob >= 0.5
                              ? 'bg-cyan-500/20 text-cyan-300 font-bold'
                              : prob >= 0.15
                              ? 'bg-slate-800 text-slate-200'
                              : 'text-slate-500'
                          }`}
                        >
                          {(prob * 100).toFixed(0)}%
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Auto-Adapted Strategy Parameters */}
        <div className="lg:col-span-6 p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                Automatic Parameter Adaptation
              </span>
            </div>
            <span className={`text-[10px] font-mono font-bold ${currentStyle.text}`}>
              {analysis.currentRegime.replace('_', ' ')}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {analysis.adaptationRationale}
          </p>

          <div className="divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-slate-950/60 font-mono text-xs tabular-nums">
            {analysis.parameterDiffs.map((diff) => (
              <div
                key={diff.parameter}
                className="px-3 py-2 flex items-center justify-between gap-2"
              >
                <span className="text-slate-400">{diff.parameter}</span>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 line-through">{diff.originalValue}</span>
                  <span className="text-slate-600">→</span>
                  <span className="text-white font-bold">{diff.adaptedValue}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                    {diff.deltaNote}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3D Implied Volatility Surface Heatmap */}
      <VolatilitySurface3D
        symbol={symbol}
        spotPrice={bars[bars.length - 1]?.close || 2350}
        baseVolPct={analysis.currentAnnualVolPct}
        regime={analysis.currentRegime}
      />
    </div>
  );
};
