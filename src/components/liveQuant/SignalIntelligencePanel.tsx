/**
 * AXIOM Live Quant — Explainable BUY / HOLD / SELL Signal Intelligence Panel
 *
 * Displays:
 *  - Research-only direction classification (not auto-trading instructions)
 *  - Signal strength 0-100 (explicitly NOT probability of profit)
 *  - Multi-horizon selector (Scalp / Intraday / Swing)
 *  - Full component breakdown & forced HOLD reasons
 *  - Configurable weights and thresholds (transparent, not claimed optimal)
 */

import React, { useState } from 'react';
import { Save, SlidersHorizontal, RotateCcw } from 'lucide-react';
import {
  HORIZON_PRESETS,
  SignalResult,
  SignalThresholds,
  SignalWeights,
} from '../../lib/liveQuant/signalEngine';
import { TradingHorizon } from '../../lib/liveQuant/types';

interface SignalIntelligencePanelProps {
  signal: SignalResult;
  horizon: TradingHorizon;
  onHorizonChange: (h: TradingHorizon) => void;
  weights: SignalWeights;
  thresholds: SignalThresholds;
  onWeightsChange: (w: SignalWeights) => void;
  onThresholdsChange: (t: SignalThresholds) => void;
  onResetDefaults: () => void;
  onRecordSignal: () => Promise<void>;
  recording: boolean;
  recordMessage: string | null;
  compact?: boolean;
}

const COMPONENT_LABELS: { key: keyof SignalResult['components']; label: string; isPenalty?: boolean }[] = [
  { key: 'momentumShort', label: 'Short-Term Momentum' },
  { key: 'momentumMedium', label: 'Medium-Term Momentum' },
  { key: 'orderFlowImbalance', label: 'Order-Flow Imbalance' },
  { key: 'trendPersistence', label: 'Trend Persistence' },
  { key: 'priceAcceleration', label: 'Price Acceleration' },
  { key: 'signalStability', label: 'Signal Stability' },
  { key: 'reversalEvidence', label: 'Reversal Penalty', isPenalty: true },
  { key: 'liquiditySpreadPenalty', label: 'Spread / Liquidity Penalty', isPenalty: true },
];

export const SignalIntelligencePanel: React.FC<SignalIntelligencePanelProps> = ({
  signal,
  horizon,
  onHorizonChange,
  weights,
  thresholds,
  onWeightsChange,
  onThresholdsChange,
  onResetDefaults,
  onRecordSignal,
  recording,
  recordMessage,
  compact = false,
}) => {
  const [showConfig, setShowConfig] = useState(!compact);

  const classColor =
    signal.classification === 'BUY'
      ? 'text-emerald-400 border-emerald-500/40 bg-emerald-500/10'
      : signal.classification === 'SELL'
      ? 'text-rose-400 border-rose-500/40 bg-rose-500/10'
      : 'text-amber-300 border-amber-500/40 bg-amber-500/10';

  const barColor =
    signal.classification === 'BUY'
      ? 'bg-emerald-500'
      : signal.classification === 'SELL'
      ? 'bg-rose-500'
      : 'bg-amber-400';

  const ageSec = signal.signalAgeMs !== null ? (signal.signalAgeMs / 1000).toFixed(1) : '—';

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
      {/* Header + Horizon selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-white">Signal Classification</h3>
          <div className="text-[11px] text-slate-400">
            Research direction only · {signal.ruleVersion}
          </div>
        </div>
        <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
          {(['SCALP', 'INTRADAY', 'SWING'] as TradingHorizon[]).map((h) => (
            <button
              key={h}
              type="button"
              onClick={() => onHorizonChange(h)}
              className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                horizon === h ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {HORIZON_PRESETS[h].label}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Direction Readout */}
      <div className={`border rounded-md p-3 ${classColor}`}>
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-2xl font-bold tracking-tight font-mono">{signal.classification}</div>
          <div className="text-right font-mono">
            <div className="text-xs text-slate-300">Score {signal.compositeScore.toFixed(3)}</div>
            <div className="text-xs text-slate-400">Strength {signal.signalStrength} / 100</div>
          </div>
        </div>
        <div className="mt-2 h-1.5 w-full bg-slate-950/70 rounded overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${barColor}`}
            style={{ width: `${signal.signalStrength}%` }}
          />
        </div>
        <p className="mt-2 text-[11px] text-slate-300/90 leading-snug">
          Signal strength is not probability of profit. A SELL classification is not an instruction to short or close a position.
        </p>
      </div>

      {/* Key Signal Telemetry (Unboxed typography) */}
      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs border-y border-slate-800 py-3">
        <div>
          <div className="text-slate-500">Observations</div>
          <div className="font-mono text-slate-200">
            {signal.observationCount} · {signal.observationSource === 'LIVE_TICKS' ? 'Ticks' : 'Hist. Bars'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Volatility Regime</div>
          <div className="font-mono text-slate-200">
            {signal.volatilityRegime}
            {signal.volatilityPct !== null ? ` (${signal.volatilityPct.toFixed(4)}%)` : ''}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Event Age</div>
          <div className="font-mono text-slate-200">{ageSec}s</div>
        </div>
        <div>
          <div className="text-slate-500">Last Evaluated</div>
          <div className="font-mono text-slate-200">
            {new Date(signal.evaluatedAtMs).toISOString().slice(11, 19)} UTC
          </div>
        </div>
      </div>

      {/* Forced HOLD notice or Reasons */}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-slate-300">
          {signal.forcedHoldReason ? 'Forced HOLD Gate Active' : 'Classification Drivers'}
        </div>
        <ul className="space-y-1 text-[11px] text-slate-400">
          {signal.reasons.map((r, i) => (
            <li key={i} className={signal.forcedHoldReason && i === 0 ? 'text-amber-300' : ''}>
              {r}
            </li>
          ))}
        </ul>
      </div>

      {/* Component Contributions */}
      <div className="space-y-2">
        <div className="text-xs font-medium text-slate-300">Normalized Components</div>
        <div className="space-y-1.5">
          {COMPONENT_LABELS.map((item) => {
            const val = signal.components[item.key];
            const pct = Math.min(100, Math.abs(val) * 100);
            const barCls = item.isPenalty
              ? 'bg-amber-400/80'
              : val >= 0
              ? 'bg-emerald-500/80'
              : 'bg-rose-500/80';
            return (
              <div key={item.key} className="space-y-0.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">{item.label}</span>
                  <span className="font-mono text-slate-200">
                    {item.isPenalty ? `-${Math.abs(val).toFixed(2)}` : `${val >= 0 ? '+' : ''}${val.toFixed(2)}`}
                  </span>
                </div>
                <div className="h-1 bg-slate-950 rounded overflow-hidden">
                  <div className={`h-full ${barCls}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onRecordSignal}
          disabled={recording}
          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{recording ? 'Recording...' : 'Record to Audit Trail'}</span>
        </button>
        <button
          type="button"
          onClick={() => setShowConfig((s) => !s)}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800 rounded-md transition-colors cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{showConfig ? 'Hide Weights' : 'Weights'}</span>
        </button>
      </div>
      {recordMessage && (
        <div className="text-[11px] font-mono text-cyan-300">{recordMessage}</div>
      )}

      {/* Configurable Weights & Thresholds */}
      {showConfig && (
        <div className="pt-3 border-t border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">Weights & Thresholds</span>
            <button
              type="button"
              onClick={onResetDefaults}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Manual research weights — not claimed statistically optimal unless validated out-of-sample.
          </p>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            {(
              [
                ['momentumShort', 'Mom. Short'],
                ['momentumMedium', 'Mom. Med.'],
                ['orderFlowImbalance', 'Order Flow'],
                ['trendPersistence', 'Trend Pers.'],
                ['priceAcceleration', 'Accel.'],
                ['signalStability', 'Stability'],
                ['reversalPenalty', 'Rev. Penalty'],
                ['marketQualityPenalty', 'Spread Pen.'],
              ] as [keyof SignalWeights, string][]
            ).map(([k, lbl]) => (
              <label key={k} className="flex flex-col gap-0.5 text-slate-400">
                <span>{lbl}</span>
                <input
                  type="number"
                  step="0.02"
                  min="0"
                  max="1"
                  value={weights[k]}
                  onChange={(e) =>
                    onWeightsChange({ ...weights, [k]: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })
                  }
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>BUY Threshold</span>
              <input
                type="number"
                step="0.02"
                min="0.05"
                max="0.95"
                value={thresholds.buyThreshold}
                onChange={(e) => {
                  const v = Math.max(0.05, Math.min(0.95, Number(e.target.value) || 0.25));
                  onThresholdsChange({ ...thresholds, buyThreshold: v });
                }}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>SELL Threshold</span>
              <input
                type="number"
                step="0.02"
                min="-0.95"
                max="-0.05"
                value={thresholds.sellThreshold}
                onChange={(e) => {
                  const v = Math.min(-0.05, Math.max(-0.95, Number(e.target.value) || -0.25));
                  onThresholdsChange({ ...thresholds, sellThreshold: v });
                }}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>Max Spread (bps)</span>
              <input
                type="number"
                step="1"
                min="1"
                max="200"
                value={thresholds.maxSpreadBps}
                onChange={(e) =>
                  onThresholdsChange({ ...thresholds, maxSpreadBps: Math.max(1, Number(e.target.value) || 12) })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-slate-400">
              <span>Min Obs.</span>
              <input
                type="number"
                step="5"
                min="10"
                max="300"
                value={thresholds.minObservations}
                onChange={(e) =>
                  onThresholdsChange({ ...thresholds, minObservations: Math.max(10, Math.round(Number(e.target.value) || 30)) })
                }
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100 font-mono"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
