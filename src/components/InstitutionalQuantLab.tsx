/**
 * Axiom Quant AI - Institutional ML, Econometrics, NautilusTrader & Validation Lab
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, TradingStrategy, BacktestResult } from '../types/quant';
import {
  computeInstitutionalSuite,
  evolveStrategyCandidate,
  generateAutoResearchReportMarkdown,
  generateNautilusPythonScript,
} from '../lib/institutionalQuantSuite';
import { triggerFileDownload } from '../lib/strategyExporter';
import {
  Cpu,
  Dna,
  ShieldCheck,
  FileText,
  Zap,
  Download,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Database,
  Layers,
} from 'lucide-react';

interface InstitutionalQuantLabProps {
  symbol: string;
  bars: OHLCVBar[];
  strategy: TradingStrategy;
  backtestResult: BacktestResult | null;
  onDeployStrategy: (strategy: TradingStrategy) => void;
}

type LabSubTab = 'ml' | 'nautilus' | 'dna' | 'validation' | 'report';

export const InstitutionalQuantLab: React.FC<InstitutionalQuantLabProps> = ({
  symbol,
  bars,
  strategy,
  backtestResult,
  onDeployStrategy,
}) => {
  const [subTab, setSubTab] = useState<LabSubTab>('ml');
  const [notice, setNotice] = useState<string | null>(null);

  const report = useMemo(
    () => computeInstitutionalSuite(symbol, bars, strategy, backtestResult),
    [symbol, bars, strategy, backtestResult]
  );

  const reportMarkdown = useMemo(
    () => generateAutoResearchReportMarkdown(symbol, strategy, report),
    [symbol, strategy, report]
  );

  const nautilusCode = useMemo(
    () => generateNautilusPythonScript(symbol, strategy),
    [symbol, strategy]
  );

  const handleEvolve = () => {
    const evolved = evolveStrategyCandidate(strategy);
    onDeployStrategy(evolved);
    setNotice(`Deployed evolved candidate "${evolved.name}" into active backtester.`);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleDownloadReport = () => {
    triggerFileDownload(reportMarkdown, `${symbol.toLowerCase()}_research_report.md`, 'text/markdown');
    setNotice('Downloaded Auto Research Report (.md)');
    setTimeout(() => setNotice(null), 3000);
  };

  const handleDownloadNautilus = () => {
    triggerFileDownload(nautilusCode, `${symbol.toLowerCase()}_nautilus_strategy.py`, 'text/x-python');
    setNotice('Downloaded NautilusTrader Market Strategy (.py)');
    setTimeout(() => setNotice(null), 3000);
  };

  return (
    <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-5">
      {/* Header & Sub-Tab Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Cpu className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white font-mono">
              Institutional Research, ML &amp; Execution Intelligence Lab
            </h3>
          </div>
          <p className="text-[11px] text-slate-400">
            PySR · Optuna · SHAP · hmmlearn · statsmodels · ruptures · arch · sklearn · XGBoost · LightGBM · mlfinlab · NautilusTrader · VectorBT · LEAN · DuckDB/Polars/PyArrow/DVC/MLflow
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono">
          {(
            [
              { id: 'ml', label: 'ML & Econometrics', icon: Cpu },
              { id: 'nautilus', label: 'NautilusTrader & Engines', icon: Zap },
              { id: 'dna', label: 'DNA, Autopsy & Evolution', icon: Dna },
              { id: 'validation', label: 'Validation & Plagiarism', icon: ShieldCheck },
              { id: 'report', label: 'Auto Research Report', icon: FileText },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* TAB 1: ML & ECONOMETRICS */}
      {subTab === 'ml' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
            {/* PySR */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="text-[10px] uppercase text-cyan-400 font-bold">PySR Symbolic Regression</div>
              <div className="p-2 rounded bg-slate-900 border border-slate-800 text-[11px] text-cyan-200 break-words">
                {report.pysr.formula}
              </div>
              <div className="flex justify-between text-[11px] text-slate-400">
                <span>R²: <strong className="text-emerald-400">{report.pysr.r2Score}</strong></span>
                <span>Complexity: <strong className="text-white">{report.pysr.complexity}</strong></span>
                <span>Signal: <strong className="text-cyan-300">{report.pysr.signalValue}</strong></span>
              </div>
            </div>

            {/* Optuna */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="text-[10px] uppercase text-amber-400 font-bold">Optuna Bayesian HPO ({report.optuna.trials} Trials)</div>
              <div className="text-lg font-bold text-emerald-400">
                Best Sharpe: {report.optuna.bestSharpe} (+{report.optuna.improvementPct}%)
              </div>
              <div className="text-[11px] text-slate-400">
                Fast: {report.optuna.bestParams.fastPeriod} · Slow: {report.optuna.bestParams.slowPeriod} · SL: {report.optuna.bestParams.stopLossPct}%
              </div>
            </div>

            {/* ML Ensemble + mlfinlab */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
              <div className="text-[10px] uppercase text-emerald-400 font-bold">sklearn · XGBoost · LightGBM · mlfinlab</div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">sklearn: <strong className="text-white">{(report.mlEnsemble.sklearnProbUp * 100).toFixed(0)}%</strong></span>
                <span className="text-slate-400">XGB: <strong className="text-white">{(report.mlEnsemble.xgboostProbUp * 100).toFixed(0)}%</strong></span>
                <span className="text-slate-400">LGBM: <strong className="text-white">{(report.mlEnsemble.lightgbmProbUp * 100).toFixed(0)}%</strong></span>
              </div>
              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-800">
                <span className="text-cyan-300 font-bold">{report.mlEnsemble.consensusDirection}</span>
                <span className="text-slate-400">Meta-Label Bet Size: <strong className="text-emerald-400">{report.mlEnsemble.metaLabelSize}</strong></span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
            {/* SHAP Feature Attribution */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase text-cyan-400 font-bold">SHAP Feature Attributions</span>
                <span className="text-[11px] text-slate-400">Pred: <strong className="text-white">{report.shap.prediction}</strong></span>
              </div>
              <div className="space-y-1.5">
                {report.shap.features.map((f) => (
                  <div key={f.name} className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-300">{f.name} ({f.value})</span>
                    <span className={f.contribution >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {f.contribution >= 0 ? '+' : ''}{f.contribution}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Econometrics: statsmodels, arch, ruptures + Data/MLOps */}
            <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
              <div className="text-[10px] uppercase text-amber-400 font-bold">
                statsmodels · arch (GARCH) · ruptures · DuckDB / Polars / PyArrow / DVC / MLflow
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>ADF Stat: <strong className="text-white">{report.econometrics.adfStatistic}</strong></div>
                <div>Hurst Exp: <strong className="text-cyan-300">{report.econometrics.hurstExponent}</strong></div>
                <div>GARCH Vol: <strong className="text-amber-300">{report.econometrics.garchVolAnnualPct}%</strong></div>
                <div>Changepoints: <strong className="text-white">{report.econometrics.changepoints.length} detected</strong></div>
              </div>
              <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center gap-3 text-[10px] text-slate-400">
                <span className="flex items-center gap-1"><Database className="w-3 h-3 text-cyan-400" /> DuckDB {report.dataOps.duckdbQueryMs}ms</span>
                <span>Polars {report.dataOps.polarsSpeedup}</span>
                <span>Arrow {report.dataOps.arrowMemoryKb}KB</span>
                <span>DVC {report.dataOps.dvcHash}</span>
                <span>MLflow {report.dataOps.mlflowRunId}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: NAUTILUSTRADER & BACKTEST ENGINES */}
      {subTab === 'nautilus' && (
        <div className="space-y-4 font-mono text-xs">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800">
              <div className="text-[10px] text-slate-400 uppercase">Execution Mode</div>
              <div className="text-sm font-bold text-emerald-400 mt-1">MARKET ONLY</div>
              <div className="text-[10px] text-slate-500">No Pending Orders</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800">
              <div className="text-[10px] text-slate-400 uppercase">Nautilus Fidelity Score</div>
              <div className="text-sm font-bold text-cyan-300 mt-1">{report.nautilusSim.fidelityScore} / 100</div>
              <div className="text-[10px] text-slate-500">Latency: {report.nautilusSim.simulatedLatencyMs} ms</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800">
              <div className="text-[10px] text-slate-400 uppercase">Impl. Shortfall</div>
              <div className="text-sm font-bold text-amber-300 mt-1">{report.nautilusSim.implementationShortfallBps} bps</div>
              <div className="text-[10px] text-slate-500">Slippage: {report.nautilusSim.avgSlippageBps} bps</div>
            </div>
            <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800">
              <div className="text-[10px] text-slate-400 uppercase">Realized vs Theoretical</div>
              <div className="text-sm font-bold text-white mt-1">
                {report.nautilusSim.realizedLiveReturnPct}% / {report.nautilusSim.theoreticalReturnPct}%
              </div>
              <div className="text-[10px] text-slate-500">Fill Rate: {report.nautilusSim.fillRatePct}%</div>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">
                NautilusTrader Event-Driven Research &amp; Execution Script (VectorBT &amp; LEAN Ready)
              </span>
              <button
                type="button"
                onClick={handleDownloadNautilus}
                className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download NautilusTrader (.py)</span>
              </button>
            </div>
            <pre className="p-3 rounded bg-slate-900 border border-slate-800 text-[11px] text-cyan-200 overflow-x-auto max-h-56">
              <code>{nautilusCode}</code>
            </pre>
          </div>
        </div>
      )}

      {/* TAB 3: DNA, AUTOPSY & EVOLUTION */}
      {subTab === 'dna' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs">
          {/* Strategy DNA & Symbiotic Discovery */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-cyan-300">Strategy DNA Genome ({report.dna.genomeHash})</span>
              <button
                type="button"
                onClick={handleEvolve}
                className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Evolve Strategy</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {report.dna.ruleGenes.map((g, i) => (
                <span key={i} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-200">
                  {g}
                </span>
              ))}
            </div>
            <div className="p-2.5 rounded bg-cyan-950/30 border border-cyan-500/30 text-[11px] text-cyan-200 font-sans">
              <strong>Symbiotic Market Intelligence:</strong> {report.dna.symbioticInsight}
            </div>
          </div>

          {/* Strategy Autopsy */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-rose-400">Strategy Autopsy Engine</span>
              <span className="text-[10px] text-slate-400">
                {report.autopsy.losingTradeCount} Losses · Avg -{report.autopsy.avgLossPct}%
              </span>
            </div>
            <div className="space-y-2">
              {report.autopsy.findings.map((f) => (
                <div key={f.cause} className="p-2.5 rounded bg-slate-900 border border-slate-800 space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-white font-bold">{f.cause}</span>
                    <span className="text-rose-400">{f.impactPct}% impact</span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-sans">{f.remediation}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: VALIDATION, PLAGIARISM, STABILITY, REGIME TRANSFER & COMBINATIONS */}
      {subTab === 'validation' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-xs">
          {/* Plagiarism Detection */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">Strategy Plagiarism Detection</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  report.plagiarism.status === 'ORIGINAL'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {report.plagiarism.status} ({report.plagiarism.maxSimilarityPct}%)
              </span>
            </div>
            {report.plagiarism.matches.map((m) => (
              <div key={m.strategyName} className="flex items-center justify-between text-[11px] border-b border-slate-800/60 pb-1">
                <span className="text-slate-300 truncate max-w-[200px]">{m.strategyName}</span>
                <span className="text-cyan-300">{m.similarityPct}% overlap</span>
              </div>
            ))}
          </div>

          {/* Parameter Stability Testing */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">Parameter Stability Testing</span>
              <span className="text-emerald-400 font-bold">
                {report.parameterStability.verdict} ({report.parameterStability.stabilityScore}/100)
              </span>
            </div>
            {report.parameterStability.perturbations.map((p) => (
              <div key={p.label} className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">{p.label}</span>
                <span className="text-white">Sharpe {p.sharpe} ({p.deltaPct >= 0 ? '+' : ''}{p.deltaPct}%)</span>
              </div>
            ))}
          </div>

          {/* Market Regime Transfer Testing */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white">Market Regime Transfer Matrix</span>
              <span className="text-cyan-300 font-bold">Transfer: {report.regimeTransfer.transferScore}%</span>
            </div>
            {report.regimeTransfer.regimes.map((r) => (
              <div key={r.regime} className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300">{r.regime} ({r.barsCount}b)</span>
                <span className={r.status === 'PASS' ? 'text-emerald-400' : 'text-amber-400'}>
                  Sharpe {r.estSharpe} · {r.status}
                </span>
              </div>
            ))}
          </div>

          {/* Strategy Combination Optimization */}
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-xs font-bold text-white">Strategy Combination Optimization</span>
            </div>
            {report.combinations.map((c) => (
              <div key={c.name} className="p-2 rounded bg-slate-900 border border-slate-800 text-[11px] space-y-0.5">
                <div className="text-white font-bold">{c.name}</div>
                <div className="text-slate-400">
                  Weights: {c.weights} · Blended Sharpe: <strong className="text-emerald-400">{c.blendedSharpe}</strong> · Corr: {c.correlation} · DD -{c.maxDdReductionPct}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: AUTO RESEARCH REPORT */}
      {subTab === 'report' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono font-bold text-white">
              Auto-Generated Institutional Research Report ({symbol})
            </span>
            <button
              type="button"
              onClick={handleDownloadReport}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Report (.md)</span>
            </button>
          </div>
          <pre className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
            {reportMarkdown}
          </pre>
        </div>
      )}
    </div>
  );
};
