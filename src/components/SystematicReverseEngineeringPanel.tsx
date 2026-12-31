/**
 * Axiom Quant AI - Systematic Edge & Reverse Engineering Panel
 * Visualizes the 4-Phase Workflow:
 *   1. Reverse Engineering & Feature Extraction (MAE/MFE, Session, ATR Regime, Structure)
 *   2. Structural Hypothesis Formulation
 *   3. Deterministic Python & MQL5 Code Export
 *   4. Statistical Validation (Expectancy, OOS, Walk-Forward, Monte Carlo) & Self-Diagnosis Loop
 */

import React, { useMemo } from 'react';
import { OHLCVBar, Trade } from '../types/quant';
import { runSystematicReverseEngineering } from '../lib/systematicReverseEngine';
import { triggerFileDownload } from '../lib/strategyExporter';
import {
  Activity,
  Download,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Target,
  Layers,
} from 'lucide-react';

interface SystematicReverseEngineeringPanelProps {
  symbol: string;
  bars: OHLCVBar[];
  trades?: Trade[];
}

export const SystematicReverseEngineeringPanel: React.FC<SystematicReverseEngineeringPanelProps> = ({
  symbol,
  bars,
  trades,
}) => {
  const report = useMemo(
    () => runSystematicReverseEngineering(symbol, bars, trades),
    [symbol, bars, trades]
  );

  const handleDownloadPython = () => {
    triggerFileDownload(
      report.pythonCode,
      `axiom_reverse_engineered_${symbol.toLowerCase()}.py`,
      'text/x-python'
    );
  };

  const handleDownloadMql5 = () => {
    triggerFileDownload(
      report.mql5Code,
      `axiom_reverse_engineered_${symbol.toLowerCase()}.mq5`,
      'text/plain'
    );
  };

  return (
    <div className="p-5 rounded-xl bg-slate-900/70 border border-indigo-500/30 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white tracking-tight">
              Systematic Edge &amp; Reverse Engineering Engine ({symbol})
            </h3>
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
              SELF-DIAGNOSIS SCORE: {report.healthScore}/100
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Reconstructs winning trades ({report.sampleSize} analyzed) across MAE/MFE excursions, session/volatility context, OOS, 4-window Walk-Forward, and 200-path Monte Carlo stress testing.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadPython}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-mono font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Python (.py)</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadMql5}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 text-xs font-mono font-bold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export MQL5 (.mq5)</span>
          </button>
        </div>
      </div>

      {/* 4-Phase Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Phase 1: MAE / MFE & Contextual Profiling */}
        <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-cyan-300 uppercase">
            <Target className="w-3.5 h-3.5" />
            <span>1. MAE / MFE &amp; Context</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">Win MAE (p90)</div>
              <div className="text-rose-400 font-bold">-{report.p90WinMaePct.toFixed(2)}%</div>
            </div>
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">Win MFE (p75)</div>
              <div className="text-emerald-400 font-bold">+{report.p75WinMfePct.toFixed(2)}%</div>
            </div>
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">Calibrated SL</div>
              <div className="text-amber-300 font-bold">{report.calibratedStopLossPct.toFixed(2)}%</div>
            </div>
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">Calibrated TP</div>
              <div className="text-cyan-300 font-bold">{report.calibratedTakeProfitPct.toFixed(2)}%</div>
            </div>
          </div>
          <div className="text-[10px] font-mono text-slate-400 space-y-0.5 pt-1 border-t border-slate-800">
            <div>Best Session: <span className="text-white">{report.dominantSession.name}</span> ({report.dominantSession.winRatePct.toFixed(0)}% WR)</div>
            <div>Regime: <span className="text-white">{report.dominantRegime.name}</span></div>
            <div>Structure: <span className="text-white">{report.dominantStructure.name}</span></div>
          </div>
        </div>

        {/* Phase 2: Structural Hypothesis */}
        <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-purple-300 uppercase">
            <Layers className="w-3.5 h-3.5" />
            <span>2. Structural Hypothesis</span>
          </div>
          <div className="text-xs font-bold text-white">{report.hypothesisTitle}</div>
          <p className="text-[11px] text-slate-300 leading-relaxed">{report.hypothesisRationale}</p>
        </div>

        {/* Phase 4A: Expectancy, OOS & Walk-Forward */}
        <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-emerald-300 uppercase">
            <Activity className="w-3.5 h-3.5" />
            <span>3. Expectancy, OOS &amp; WFA</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">Expectancy</div>
              <div className={report.expectancyR >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {report.expectancyR >= 0 ? '+' : ''}{report.expectancyR.toFixed(2)}R
              </div>
            </div>
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">OOS Retention</div>
              <div className="text-cyan-300 font-bold">{report.oosRetentionPct.toFixed(0)}%</div>
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[10px] font-mono text-slate-400">Walk-Forward (4 Rolling Windows): {report.wfaPassRatePct.toFixed(0)}% Pass</div>
            <div className="grid grid-cols-4 gap-1">
              {report.wfaWindows.map((w) => (
                <div
                  key={w.windowIndex}
                  className={`p-1 rounded text-center text-[10px] font-mono border ${
                    w.passed
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  }`}
                >
                  W{w.windowIndex}: {w.expectancyR >= 0 ? '+' : ''}{w.expectancyR.toFixed(1)}R
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Phase 4B: Monte Carlo & Self-Diagnosis */}
        <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-amber-300 uppercase">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>4. Monte Carlo &amp; Self-Diagnosis</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">MC 95% Max DD</div>
              <div className="text-rose-400 font-bold">-{report.monteCarloP95MaxDdPct.toFixed(1)}%</div>
            </div>
            <div className="p-2 rounded bg-slate-900 border border-slate-800">
              <div className="text-[10px] text-slate-500">MC Median Ret</div>
              <div className={report.monteCarloMedianReturnPct >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {report.monteCarloMedianReturnPct >= 0 ? '+' : ''}{report.monteCarloMedianReturnPct.toFixed(1)}%
              </div>
            </div>
          </div>
          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            {report.diagnostics.map((d, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[10px] font-mono">
                {d.severity === 'OPTIMAL' ? (
                  <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                )}
                <div className="text-slate-300 leading-snug">
                  <span className="text-white font-bold">{d.metric}:</span> {d.recommendation}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
