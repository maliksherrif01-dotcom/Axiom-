/**
 * Axiom Quant AI - Portfolio Intelligence Engine Dashboard (Heart of Axiom)
 * Interactive comparison of Experiments A-E, Ledoit-Wolf correlation/redundancy,
 * model-specific risk contributions, leave-one-out ablation, and degradation detection.
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, BacktestParameters } from '../types/quant';
import {
  runPortfolioIntelligenceEngine,
  ExperimentMetrics,
} from '../lib/portfolioIntelligenceEngine';
import { triggerFileDownload } from '../lib/strategyExporter';
import {
  Cpu,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Activity,
  CheckCircle2,
  GitBranch,
  Download,
  FlaskConical,
  Scale,
  XCircle,
} from 'lucide-react';
import { runAutonomousIntelligenceCycle } from '../lib/autonomousResearchEngine';

interface PortfolioIntelligenceViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
}

export const PortfolioIntelligenceViewer: React.FC<PortfolioIntelligenceViewerProps> = ({
  symbol,
  bars,
  parameters,
}) => {
  const [ledoitWolfEnabled, setLedoitWolfEnabled] = useState<boolean>(true);
  const [customDelta, setCustomDelta] = useState<number | null>(null);
  const [autoPruneDegrading, setAutoPruneDegrading] = useState<boolean>(true);
  const [uncertaintyAversion, setUncertaintyAversion] = useState<number>(0.75);

  const report = useMemo(
    () =>
      runPortfolioIntelligenceEngine(bars, parameters, {
        enabled: ledoitWolfEnabled,
        customDelta,
        autoPruneDegrading,
      }),
    [bars, parameters, ledoitWolfEnabled, customDelta, autoPruneDegrading]
  );

  const autonomousReport = useMemo(
    () =>
      runAutonomousIntelligenceCycle(
        bars,
        parameters.initialCapital || 100000,
        uncertaintyAversion
      ),
    [bars, parameters.initialCapital, uncertaintyAversion]
  );

  const [selectedExpId, setSelectedExpId] = useState<'A' | 'B' | 'C' | 'D' | 'E'>(
    report.recommendedExperimentId
  );

  const selectedExp: ExperimentMetrics =
    report.experiments.find((e) => e.id === selectedExpId) || report.experiments[0];

  return (
    <div className="space-y-6">
      {/* 1. Heart of Axiom Header & Stack Telemetry */}
      <div className="p-5 rounded-xl bg-slate-900/70 border border-cyan-500/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <h2 className="text-base font-bold text-white tracking-tight">
                Axiom Portfolio Intelligence Engine ({symbol})
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                FOCUS: INTRADAY &amp; SCALPING
              </span>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                OBJECTIVE: ROBUST EXPECTANCY · CONTROLLED DD
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Unifies independent models via Ledoit-Wolf covariance shrinkage, HMM regime allocation, online meta-labeling arbitration, and leave-one-out marginal contribution testing.
            </p>
          </div>
          <div className="text-right font-mono">
            <div className="text-[10px] text-slate-400 uppercase">HMM Active Regime</div>
            <div className="text-xs font-bold text-cyan-300">
              {report.activeRegime.replace(/_/g, ' ')}
            </div>
          </div>
        </div>

        {/* Integrated Stack Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono">
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">PyPortfolioOpt</div>
            <div className="text-cyan-300 font-semibold">{report.stackTelemetry.pyportfolioopt}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">River Online ML</div>
            <div className="text-emerald-300 font-semibold">{report.stackTelemetry.river}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Optuna HPO</div>
            <div className="text-amber-300 font-semibold">{report.stackTelemetry.optuna}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">MLflow Tracking</div>
            <div className="text-slate-200 font-semibold">{report.stackTelemetry.mlflow}</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">NautilusTrader</div>
            <div className="text-emerald-400 font-semibold">{report.stackTelemetry.nautilusTrader}</div>
          </div>
        </div>

        {/* Interactive Ledoit-Wolf Covariance Shrinkage Control Bar */}
        <div className="p-3.5 rounded-lg bg-slate-950/90 border border-slate-800 flex flex-wrap items-center justify-between gap-4 font-mono text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setLedoitWolfEnabled((prev) => !prev)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold border transition-colors cursor-pointer ${
                ledoitWolfEnabled
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
              }`}
            >
              {ledoitWolfEnabled ? 'Ledoit-Wolf Shrinkage: ON' : 'Ledoit-Wolf Shrinkage: OFF (Sample Cov)'}
            </button>
            <button
              type="button"
              onClick={() => setAutoPruneDegrading((prev) => !prev)}
              className={`px-3 py-1.5 rounded-md text-xs font-bold border transition-colors cursor-pointer ${
                autoPruneDegrading
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
              }`}
            >
              {autoPruneDegrading ? 'Auto-Remove Failing Models: ON' : 'Auto-Remove Failing Models: OFF'}
            </button>
            <span className="text-[11px] text-slate-400">
              Active Shrinkage δ = <strong className="text-cyan-300">{report.shrinkageIntensity.toFixed(2)}</strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <label className="text-[11px] text-slate-400 flex items-center gap-2">
              <span>Intensity (δ):</span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                disabled={!ledoitWolfEnabled}
                value={customDelta ?? report.shrinkageIntensity}
                onChange={(e) => setCustomDelta(parseFloat(e.target.value))}
                className="w-28 accent-cyan-400 cursor-pointer disabled:opacity-40"
              />
            </label>
            {customDelta !== null && ledoitWolfEnabled && (
              <button
                type="button"
                onClick={() => setCustomDelta(null)}
                className="px-2 py-1 text-[10px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded cursor-pointer"
              >
                Auto δ
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Automatically Removed / Evicted Failing Models */}
      {report.removedModels.length > 0 && (
        <div className="p-4 rounded-xl bg-rose-950/20 border border-rose-500/35 space-y-2.5 font-mono text-xs">
          <div className="flex items-center gap-2 text-rose-300 font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Automatically Evicted from Portfolio Engine ({report.removedModels.length} Degrading / Non-Positive Model{report.removedModels.length > 1 ? 's' : ''})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
            {report.removedModels.map((rm) => (
              <div
                key={rm.modelName}
                className="p-2.5 rounded bg-slate-950/80 border border-rose-500/20 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-rose-200 font-bold truncate">{rm.modelName}</div>
                  <div className="text-[10px] text-slate-400 font-sans">{rm.reason}</div>
                </div>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-300 shrink-0">
                  REMOVED
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Five Controlled Portfolio Experiments (A, B, C, D, E) */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              5 Controlled Portfolio Experiments (A–E) · Click Row to Inspect Risk Contributions
            </h3>
          </div>
          <span className="text-[11px] font-mono text-emerald-400">
            Optimal Robust Architecture: Experiment {report.recommendedExperimentId}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-[11px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
                <th className="py-2 pr-3">Experiment</th>
                <th className="py-2 px-2 text-right">Net Ret</th>
                <th className="py-2 px-2 text-right">PF</th>
                <th className="py-2 px-2 text-right">Sharpe</th>
                <th className="py-2 px-2 text-right">Sortino</th>
                <th className="py-2 px-2 text-right">Max DD</th>
                <th className="py-2 px-2 text-right">Calmar</th>
                <th className="py-2 px-2 text-right">E[Ret]/Trd</th>
                <th className="py-2 px-2 text-right">CVaR 95%</th>
                <th className="py-2 px-2 text-right">Turn/Cost</th>
                <th className="py-2 px-2 text-right">OOS Sh / Ret</th>
                <th className="py-2 pl-2 text-right">Robustness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {report.experiments.map((exp) => {
                const isSelected = exp.id === selectedExpId;
                const isBest = exp.id === report.recommendedExperimentId;
                return (
                  <tr
                    key={exp.id}
                    onClick={() => setSelectedExpId(exp.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-white">{exp.name}</span>
                        {isBest && (
                          <span className="px-1.5 py-0.5 text-[9px] rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                            BEST
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 font-sans">{exp.subtitle}</div>
                    </td>
                    <td className={`py-2.5 px-2 text-right font-bold tabular-nums ${exp.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {exp.netReturnPct >= 0 ? '+' : ''}{exp.netReturnPct}%
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-200 tabular-nums">{exp.profitFactor}</td>
                    <td className="py-2.5 px-2 text-right text-cyan-300 font-bold tabular-nums">{exp.sharpeRatio}</td>
                    <td className="py-2.5 px-2 text-right text-slate-200 tabular-nums">{exp.sortinoRatio}</td>
                    <td className="py-2.5 px-2 text-right text-rose-400 tabular-nums">-{exp.maxDrawdownPct}%</td>
                    <td className="py-2.5 px-2 text-right text-slate-200 tabular-nums">{exp.calmarRatio}</td>
                    <td className="py-2.5 px-2 text-right text-emerald-300 tabular-nums">{exp.expectedReturnPerTradePct}%</td>
                    <td className="py-2.5 px-2 text-right text-amber-300 tabular-nums">{exp.cvar95Pct}%</td>
                    <td className="py-2.5 px-2 text-right text-slate-400 tabular-nums">
                      {exp.turnoverPct}% / {exp.executionCostBps}bp
                    </td>
                    <td className="py-2.5 px-2 text-right text-slate-200 tabular-nums">
                      {exp.oosSharpe} / {exp.oosReturnPct}%
                    </td>
                    <td className="py-2.5 pl-2 text-right font-bold text-emerald-400 tabular-nums">
                      {exp.robustnessScore}/100
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2.5. Automated Model vs. Original Baseline (Exp A) Report */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-white">
              Automated Baseline Comparison Report (Each Model vs. Exp A Baseline)
            </h3>
            <div className="text-[10px] text-slate-400">
              Auto-recomputed on config update · Last run: {new Date(report.generatedAtUtc).toLocaleTimeString()}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const expA = report.experiments[0];
              const rows = [
                'Model,NetReturnPct,DeltaNetReturnVsExpA,ProfitFactor,DeltaPFVsExpA,CVaR95Pct,DeltaCVaR95VsExpA',
                `Exp A Baseline,${expA.netReturnPct},0,${expA.profitFactor},0,${expA.cvar95Pct},0`,
                ...report.modelBaselineComparison.map(
                  (m) =>
                    `"${m.modelName}",${m.netReturnPct},${m.deltaNetReturnVsExpA},${m.profitFactor},${m.deltaProfitFactorVsExpA},${m.cvar95Pct},${m.deltaCvar95VsExpA}`
                ),
              ].join('\n');
              triggerFileDownload(rows, `${symbol.toLowerCase()}_baseline_comparison.csv`, 'text/csv');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Report (.csv)</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
                <th className="py-2 pr-3">Model</th>
                <th className="py-2 px-2 text-right">Net Return</th>
                <th className="py-2 px-2 text-right">Δ vs Exp A</th>
                <th className="py-2 px-2 text-right">Profit Factor</th>
                <th className="py-2 px-2 text-right">Δ PF vs Exp A</th>
                <th className="py-2 px-2 text-right">Tail Loss (CVaR 95%)</th>
                <th className="py-2 pl-2 text-right">Δ CVaR vs Exp A</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              <tr className="bg-slate-950/60">
                <td className="py-2 pr-3 font-bold text-cyan-300">Exp A: Original Baseline</td>
                <td className="py-2 px-2 text-right font-bold text-white tabular-nums">
                  {report.experiments[0].netReturnPct >= 0 ? '+' : ''}{report.experiments[0].netReturnPct}%
                </td>
                <td className="py-2 px-2 text-right text-slate-500">0.00%</td>
                <td className="py-2 px-2 text-right font-bold text-white tabular-nums">
                  {report.experiments[0].profitFactor}
                </td>
                <td className="py-2 px-2 text-right text-slate-500">0.00</td>
                <td className="py-2 px-2 text-right font-bold text-amber-300 tabular-nums">
                  {report.experiments[0].cvar95Pct}%
                </td>
                <td className="py-2 pl-2 text-right text-slate-500">0.00%</td>
              </tr>
              {report.modelBaselineComparison.map((m) => (
                <tr key={m.modelName} className="hover:bg-slate-800/30">
                  <td className="py-2 pr-3 text-slate-200 font-semibold">{m.modelName}</td>
                  <td className={`py-2 px-2 text-right font-bold tabular-nums ${m.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {m.netReturnPct >= 0 ? '+' : ''}{m.netReturnPct}%
                  </td>
                  <td className={`py-2 px-2 text-right tabular-nums ${m.deltaNetReturnVsExpA >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {m.deltaNetReturnVsExpA >= 0 ? '+' : ''}{m.deltaNetReturnVsExpA}%
                  </td>
                  <td className="py-2 px-2 text-right text-slate-200 tabular-nums">{m.profitFactor}</td>
                  <td className={`py-2 px-2 text-right tabular-nums ${m.deltaProfitFactorVsExpA >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {m.deltaProfitFactorVsExpA >= 0 ? '+' : ''}{m.deltaProfitFactorVsExpA}
                  </td>
                  <td className="py-2 px-2 text-right text-amber-300 tabular-nums">{m.cvar95Pct}%</td>
                  <td className={`py-2 pl-2 text-right tabular-nums ${m.deltaCvar95VsExpA >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {m.deltaCvar95VsExpA >= 0 ? '+' : ''}{m.deltaCvar95VsExpA}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Model-Specific Risk Contribution & Experiment B Ablation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
        {/* Selected Experiment Risk Contributions */}
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white uppercase">
                Model-Specific Risk Contribution ({selectedExp.name})
              </span>
            </div>
          </div>
          <div className="space-y-2">
            {selectedExp.modelRiskContributions.map((rc) => (
              <div key={rc.modelName} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300 truncate max-w-[210px]">{rc.modelName}</span>
                  <span className="text-slate-400">
                    Wt: <strong className="text-white">{rc.weightPct}%</strong> · Risk:{' '}
                    <strong className="text-cyan-300">{rc.riskContribPct}%</strong>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-950 overflow-hidden">
                  <div
                    className="h-full bg-cyan-400 rounded-full"
                    style={{ width: `${Math.min(100, Math.max(2, rc.riskContribPct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Experiment B: Leave-One-Out Marginal Contribution */}
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-amber-400" />
            <span className="font-bold text-white uppercase">
              Exp B: Leave-One-Out Marginal Contribution
            </span>
          </div>
          <div className="space-y-1.5 text-[11px]">
            {report.ablationResults.map((ab) => (
              <div
                key={ab.removedModel}
                className="flex items-center justify-between p-2 rounded bg-slate-950/80 border border-slate-800"
              >
                <span className="text-slate-200 truncate max-w-[180px]">{ab.removedModel}</span>
                <div className="flex items-center gap-3">
                  <span className="text-slate-400">
                    ΔSharpe:{' '}
                    <strong className={ab.marginalSharpeContrib >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {ab.marginalSharpeContrib >= 0 ? '+' : ''}{ab.marginalSharpeContrib}
                    </strong>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      ab.verdict === 'ACCRETIVE'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : ab.verdict === 'DILUTIVE'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {ab.verdict}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 4. Correlation/Redundancy Engine & Strategy Degradation Detection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
        {/* Ledoit-Wolf Redundancy Engine */}
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-white uppercase">
              Model Correlation &amp; Redundancy (Ledoit-Wolf δ={report.shrinkageIntensity})
            </span>
            <span className="text-[11px] text-cyan-300">Avg ρ: {report.avgPairwiseCorrelation}</span>
          </div>
          {report.redundantPairs.length === 0 ? (
            <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-500/30 text-emerald-300 flex items-center gap-2 text-[11px]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>No redundant model pairs detected (all pairwise |ρ| &lt; 0.72).</span>
            </div>
          ) : (
            <div className="space-y-1.5 text-[11px]">
              {report.redundantPairs.map((pair, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded bg-amber-950/20 border border-amber-500/30 flex items-center justify-between text-amber-200"
                >
                  <span className="truncate max-w-[240px]">
                    {pair.modelA} ↔ {pair.modelB}
                  </span>
                  <span className="font-bold">ρ = {pair.correlation}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Strategy Degradation Detection */}
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="font-bold text-white uppercase">
              Strategy Degradation Detection (IS vs OOS Decay)
            </span>
          </div>
          <div className="space-y-1.5 text-[11px]">
            {report.degradationAudit.map((deg) => (
              <div
                key={deg.modelName}
                className="p-2 rounded bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-slate-200 truncate">{deg.modelName}</div>
                  <div className="text-[10px] text-slate-500 font-sans">{deg.recommendation}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-slate-400">
                    IS {deg.inSampleSharpe} → OOS {deg.oosSharpe}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                      deg.status === 'HEALTHY'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : deg.status === 'WATCH'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {deg.status === 'DEGRADING' && <AlertTriangle className="w-3 h-3" />}
                    {deg.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7. Autonomous Research Scientist & Capital Allocation Intelligence */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
        {/* Pillar 1: Autonomous Research Scientist */}
        <div className="p-5 rounded-xl bg-slate-900/60 border border-cyan-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white uppercase">
                1. Autonomous Research Scientist
              </span>
            </div>
            <span className="text-[10px] text-cyan-300">
              {autonomousReport.qualifiedCount} Qualified · {autonomousReport.rejectedCount} Rejected
            </span>
          </div>
          <div className="text-[11px] text-slate-400 font-sans">
            {autonomousReport.opportunitySummary} Weak models are automatically rejected before reaching capital allocation.
          </div>
          <div className="space-y-2 text-[11px]">
            {autonomousReport.hypotheses.map((h) => (
              <div key={h.id} className="p-2.5 rounded-lg bg-slate-950/85 border border-slate-800 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">{h.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold flex items-center gap-1 shrink-0 ${
                      h.status === 'QUALIFIED'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {h.status === 'QUALIFIED' ? (
                      <CheckCircle2 className="w-2.5 h-2.5" />
                    ) : (
                      <XCircle className="w-2.5 h-2.5" />
                    )}
                    {h.status}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 font-sans">{h.hypothesis}</div>
                <div className="flex flex-wrap items-center gap-3 text-[10px] text-slate-300">
                  <span>Net: <strong className={h.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{h.netReturnPct}%</strong></span>
                  <span>PF: <strong>{h.profitFactor}</strong></span>
                  <span>Sharpe: <strong>{h.sharpeRatio}</strong></span>
                  <span>DD: <strong>{h.maxDrawdownPct}%</strong></span>
                  <span>SE: <strong>±{h.uncertaintySePct}%</strong></span>
                </div>
                {h.rejectionReasons.length > 0 && (
                  <div className="text-[10px] text-rose-300/90 font-sans">
                    Rejected: {h.rejectionReasons.join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Pillar 2: Capital Allocation Intelligence */}
        <div className="p-5 rounded-xl bg-slate-900/60 border border-emerald-500/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-white uppercase">
                2. Capital Allocation Intelligence
              </span>
            </div>
            <label className="flex items-center gap-1.5 text-[10px] text-slate-300">
              <span>Uncertainty λ: {uncertaintyAversion.toFixed(2)}</span>
              <input
                type="range"
                min={0}
                max={2}
                step={0.25}
                value={uncertaintyAversion}
                onChange={(e) => setUncertaintyAversion(Number(e.target.value))}
                className="w-20 accent-emerald-400 cursor-pointer"
              />
            </label>
          </div>
          <div className="text-[11px] text-slate-400 font-sans">
            Allocates capital exclusively to qualified models using uncertainty-adjusted net return, pairwise correlation penalty, and portfolio volatility targeting.
          </div>

          <div className="grid grid-cols-3 gap-2 text-[10px]">
            <div className="p-2 rounded bg-slate-950/90 border border-slate-800">
              <div className="text-slate-500 uppercase">Cash Reserve</div>
              <div className="text-sm font-bold text-amber-300">{autonomousReport.cashReservePct}%</div>
            </div>
            <div className="p-2 rounded bg-slate-950/90 border border-slate-800">
              <div className="text-slate-500 uppercase">Exp. Net Return</div>
              <div className="text-sm font-bold text-emerald-400">{autonomousReport.expectedPortfolioReturnPct}%</div>
            </div>
            <div className="p-2 rounded bg-slate-950/90 border border-slate-800">
              <div className="text-slate-500 uppercase">Est. Port. Vol</div>
              <div className="text-sm font-bold text-cyan-300">{autonomousReport.estimatedPortfolioVolPct}%</div>
            </div>
          </div>

          {autonomousReport.allocations.length === 0 ? (
            <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[11px] font-sans">
              No hypotheses passed strict qualification on the current dataset. 100% of capital is held safely in cash reserve.
            </div>
          ) : (
            <div className="space-y-2 text-[11px]">
              {autonomousReport.allocations.map((a) => (
                <div key={a.hypothesisId} className="p-2.5 rounded-lg bg-slate-950/85 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{a.name}</span>
                    <span className="text-emerald-400 font-bold">
                      {a.weightPct}% (${a.allocatedCapitalUsd.toLocaleString()})
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400"
                      style={{ width: `${Math.min(100, a.weightPct)}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-slate-400 font-sans">{a.rationale}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
