/**
 * Axiom Quant AI - Self-Improvement & Meta-Learning Audit View
 * Displays the chronological log of strategy adjustments, realized outcomes,
 * Bayesian posterior win rates, and the mathematical/AI rationale behind
 * every self-improving weight update.
 */

import React, { useState, useMemo } from 'react';
import {
  OHLCVBar,
  BacktestParameters,
  BacktestResult,
} from '../types/quant';
import {
  getLearningState,
  recordOutcomeAndLearn,
  learnFromBacktest,
  resetLearningState,
  MetaLearningState,
  ModelModuleKey,
} from '../lib/selfLearningEngine';
import { runPortfolioOrchestrator } from '../lib/portfolioOrchestrator';
import {
  Sparkles,
  TrendingUp,
  TrendingDown,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Brain,
  Database,
} from 'lucide-react';

interface SelfImprovementViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
  activeBacktestResult: BacktestResult | null;
}

export const SelfImprovementViewer: React.FC<SelfImprovementViewerProps> = ({
  symbol,
  bars,
  parameters,
  activeBacktestResult,
}) => {
  const [learningState, setLearningState] = useState<MetaLearningState>(() => getLearningState());

  const orchestrator = useMemo(
    () => runPortfolioOrchestrator(bars, symbol, parameters, 'MAX_SHARPE', activeBacktestResult),
    [bars, symbol, parameters, activeBacktestResult, learningState.generation]
  );

  const currentModuleSignals = useMemo(() => {
    const map: Partial<Record<ModelModuleKey, 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'RISK_VETO'>> = {};
    orchestrator.masterSignal.metricContributions.forEach((c) => {
      if (c.module.includes('Edge')) map.EDGE_MODEL = c.signal;
      else if (c.module.includes('TIBS')) map.TIBS_FLOW = c.signal;
      else if (c.module.includes('TensorLOB')) map.TENSOR_LOB = c.signal;
      else if (c.module.includes('News')) map.NEWS_ALPHA = c.signal;
      else if (c.module.includes('Regime')) map.MARKET_REGIME = c.signal;
      else if (c.module.includes('Structure')) map.MARKET_STRUCTURE = c.signal;
    });
    return map;
  }, [orchestrator]);

  const sortedModules = useMemo(
    () => Object.values(learningState.modules).sort((a, b) => b.weight - a.weight),
    [learningState]
  );

  const totalEvals = sortedModules.reduce((s, m) => s + m.totalEvaluations, 0);
  const totalRewardR = sortedModules.reduce((s, m) => s + m.cumulativeRewardR, 0);
  const topModel = sortedModules[0];

  const handleSimulateOutcome = (realizedR: number) => {
    const dir = orchestrator.masterSignal.convictionScore >= 0 ? 'BUY' : 'SELL';
    const next = recordOutcomeAndLearn({
      source: 'OPERATOR_FEEDBACK',
      symbol,
      direction: dir,
      realizedR,
      moduleSignals: currentModuleSignals,
    });
    setLearningState(next);
  };

  const handleHarvestBacktest = () => {
    if (!activeBacktestResult) return;
    const next = learnFromBacktest(activeBacktestResult, symbol, currentModuleSignals);
    setLearningState(next);
  };

  const handleReset = () => {
    setLearningState(resetLearningState());
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Brain className="w-4 h-4 text-cyan-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Self-Improvement &amp; Meta-Learning Audit Log
            </h2>
            <span className="text-xs font-mono text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 rounded">
              Gen #{learningState.generation}
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
            Tracks how all 6 quantitative models self-improve from realized trade and backtest outcomes using Multiplicative Weights Update and Bayesian posterior calibration. Every adjustment logs its exact rationale and weight shift.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <button
            onClick={handleHarvestBacktest}
            disabled={!activeBacktestResult}
            className="flex items-center gap-1.5 px-3 py-2 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Harvest Backtest</span>
          </button>
          <button
            onClick={() => handleSimulateOutcome(1.5)}
            className="px-3 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded-lg cursor-pointer"
          >
            +1.5R Win
          </button>
          <button
            onClick={() => handleSimulateOutcome(-1.0)}
            className="px-3 py-2 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 rounded-lg cursor-pointer"
          >
            -1.0R Loss
          </button>
          <button
            onClick={handleReset}
            className="flex items-center gap-1 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono">
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Learning Generation</div>
          <div className="mt-1 text-xl font-bold text-cyan-400 tabular-nums">Gen #{learningState.generation}</div>
          <div className="text-[10px] text-slate-500">Rate η = {learningState.learningRate}</div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Recorded Adjustments</div>
          <div className="mt-1 text-xl font-bold text-white tabular-nums">{learningState.history.length}</div>
          <div className="text-[10px] text-slate-500">{totalEvals} model evaluations</div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Cumulative Reward</div>
          <div className={`mt-1 text-xl font-bold tabular-nums ${totalRewardR >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {totalRewardR >= 0 ? '+' : ''}{totalRewardR.toFixed(2)}R
          </div>
          <div className="text-[10px] text-slate-500">Across all 6 models</div>
        </div>
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Top Weighted Model</div>
          <div className="mt-1 text-xs font-bold text-amber-400 truncate">{topModel?.label}</div>
          <div className="text-[10px] text-slate-400 tabular-nums">
            Weight: {((topModel?.weight ?? 0) * 100).toFixed(1)}%
          </div>
        </div>
      </div>

      {/* Main Split: Model Leaderboard (Left) + Adjustment & Rationale Log (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Model Leaderboard */}
        <div className="lg:col-span-5 p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              Learned Ensemble Leaderboard
            </span>
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          </div>

          <div className="space-y-2.5 font-mono text-xs">
            {sortedModules.map((mod, idx) => {
              const winRate = (mod.alpha / (mod.alpha + mod.beta)) * 100;
              return (
                <div key={mod.key} className="p-3 rounded-lg bg-slate-950/70 border border-slate-800 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">
                      #{idx + 1} {mod.label}
                    </span>
                    <div className="flex items-center gap-2">
                      {mod.lastDeltaPct !== 0 && (
                        <span className={`text-[10px] tabular-nums ${mod.lastDeltaPct > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {mod.lastDeltaPct > 0 ? '+' : ''}{mod.lastDeltaPct.toFixed(1)}%
                        </span>
                      )}
                      <span className="text-cyan-400 font-bold tabular-nums">{(mod.weight * 100).toFixed(1)}%</span>
                    </div>
                  </div>

                  <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-cyan-400 h-full transition-all" style={{ width: `${Math.min(100, mod.weight * 250)}%` }} />
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>Bayesian Win Rate: {winRate.toFixed(1)}%</span>
                    <span>Reward: {mod.cumulativeRewardR >= 0 ? '+' : ''}{mod.cumulativeRewardR.toFixed(2)}R</span>
                    <span>{mod.totalEvaluations} evals</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Chronological Adjustment & Rationale Log */}
        <div className="lg:col-span-7 p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              Strategy Adjustment &amp; Outcome Rationale Log
            </span>
            <span className="text-[10px] font-mono text-slate-500">Persisted in browser</span>
          </div>

          {learningState.history.length > 0 ? (
            <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
              {learningState.history.map((rec) => {
                const isWin = rec.realizedR >= 0;
                return (
                  <div
                    key={rec.id}
                    className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                      <div className="flex items-center gap-2">
                        {isWin ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <span className="font-bold text-white">{rec.note}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {rec.source}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {new Date(rec.timestamp).toLocaleTimeString()}
                      </span>
                    </div>

                    <p className="text-slate-300 leading-relaxed text-xs">
                      <strong className="text-cyan-400 font-mono text-[11px]">RATIONALE: </strong>
                      {rec.rationale || 'Recalibrated model weights from realized outcome.'}
                    </p>

                    {rec.weightChanges && rec.weightChanges.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 font-mono text-[10px]">
                        {rec.weightChanges
                          .filter((w) => w.deltaPct !== 0)
                          .map((w, i) => (
                            <span
                              key={i}
                              className={`px-2 py-0.5 rounded border ${
                                w.deltaPct > 0
                                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                  : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                              }`}
                            >
                              {w.label.split(' ')[0]}: {w.deltaPct > 0 ? '+' : ''}{w.deltaPct.toFixed(1)}% → {w.newWeightPct}%
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 space-y-2">
              <div>No learning adjustments recorded yet.</div>
              <div>
                Click <strong className="text-cyan-400">Harvest Backtest</strong> or record a trade outcome above to see live weight adaptation and rationales.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
