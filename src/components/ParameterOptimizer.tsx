/**
 * Axiom Quant AI - Parameter Optimization & Sharpe Maximization Studio
 * 2D Parameter Response Surfaces, Grid Search Heatmaps, and Overfitting Diagnostics.
 */

import React, { useState, useEffect } from 'react';
import {
  TradingStrategy,
  OHLCVBar,
  BacktestParameters,
  ParameterRange,
  OptimizationTargetMetric,
  ParameterOptimizationReport,
  OptimizationResultPoint,
} from '../types/quant';
import { detectTunableParameters, runParameterOptimization } from '../lib/optimizer';
import { Sliders, Sparkles, Check, ArrowUpRight, AlertTriangle, ShieldCheck, Play } from 'lucide-react';

interface ParameterOptimizerProps {
  strategy: TradingStrategy;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
  onApplyOptimalStrategy: (updatedStrategy: TradingStrategy) => void;
}

export const ParameterOptimizer: React.FC<ParameterOptimizerProps> = ({
  strategy,
  bars,
  parameters,
  onApplyOptimalStrategy,
}) => {
  const tunableList = detectTunableParameters(strategy);

  const [param1Index, setParam1Index] = useState(0);
  const [param2Index, setParam2Index] = useState<number | null>(tunableList.length > 1 ? 1 : null);

  const [param1Config, setParam1Config] = useState<ParameterRange>(tunableList[0]);
  const [param2Config, setParam2Config] = useState<ParameterRange | undefined>(
    tunableList.length > 1 ? tunableList[1] : undefined
  );

  const [targetMetric, setTargetMetric] = useState<OptimizationTargetMetric>('SHARPE');
  const [report, setReport] = useState<ParameterOptimizationReport | null>(null);
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<OptimizationResultPoint | null>(null);

  // Sync parameter selection if strategy changes
  useEffect(() => {
    const list = detectTunableParameters(strategy);
    if (list.length > 0) {
      setParam1Config(list[0]);
      setParam1Index(0);
      if (list.length > 1) {
        setParam2Config(list[1]);
        setParam2Index(1);
      } else {
        setParam2Config(undefined);
        setParam2Index(null);
      }
    }
  }, [strategy.id]);

  const handleRunOptimization = () => {
    setIsOptimizing(true);
    setTimeout(() => {
      try {
        const optReport = runParameterOptimization(
          strategy,
          bars,
          parameters,
          param1Config,
          param2Config,
          targetMetric
        );
        setReport(optReport);
      } catch (err) {
        console.error('Optimization error:', err);
      } finally {
        setIsOptimizing(false);
      }
    }, 40);
  };

  // Apply optimal parameters to strategy
  const handleApplyOptimal = () => {
    if (!report) return;
    const cloned: TradingStrategy = JSON.parse(JSON.stringify(strategy));

    const apply = (param: ParameterRange, val: number) => {
      if (param.targetRule === 'ENTRY_LEFT') {
        const rule = cloned.entryRules[param.ruleIndex ?? 0];
        if (rule) rule.leftPeriod = val;
      } else if (param.targetRule === 'ENTRY_RIGHT') {
        const rule = cloned.entryRules[param.ruleIndex ?? 0];
        if (rule) {
          if (rule.rightType === 'INDICATOR') {
            rule.rightPeriod = val;
          } else {
            rule.rightValue = val;
          }
        }
      } else if (param.targetRule === 'STOP_LOSS') {
        cloned.risk.stopLossValue = val;
      } else if (param.targetRule === 'TAKE_PROFIT') {
        cloned.risk.takeProfitValue = val;
      }
    };

    apply(report.param1, report.bestPoint.param1Value);
    if (report.param2 && report.bestPoint.param2Value !== undefined) {
      apply(report.param2, report.bestPoint.param2Value);
    }

    cloned.name = `${cloned.name} (Sharpe Optimized)`;
    onApplyOptimalStrategy(cloned);
  };

  // Compute 2D Heatmap Coordinates if Param 2 exists
  const p1Vals = report ? Array.from(new Set(report.gridResults.map((r) => r.param1Value))).sort((a, b) => a - b) : [];
  const p2Vals = report && report.param2
    ? Array.from(new Set(report.gridResults.map((r) => r.param2Value!))).sort((a, b) => a - b)
    : [];

  const getHeatmapColor = (sharpe: number, maxSharpe: number, minSharpe: number) => {
    if (sharpe <= 0) return 'bg-rose-950/40 text-rose-400 border-rose-900/60';
    const range = maxSharpe - Math.max(0, minSharpe) || 1;
    const fraction = Math.max(0, Math.min(1, (sharpe - Math.max(0, minSharpe)) / range));

    if (fraction > 0.8) return 'bg-emerald-500/30 text-emerald-300 font-bold border-emerald-500/50';
    if (fraction > 0.5) return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
    if (fraction > 0.25) return 'bg-slate-800 text-slate-300 border-slate-700';
    return 'bg-slate-900 text-slate-400 border-slate-800';
  };

  const maxFoundSharpe = report ? Math.max(...report.gridResults.map((r) => r.sharpeRatio)) : 1;
  const minFoundSharpe = report ? Math.min(...report.gridResults.map((r) => r.sharpeRatio)) : 0;

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Sliders className="w-3.5 h-3.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">Parameter Optimizer & Sharpe Maximizer</h3>
            <div className="text-[11px] text-slate-400">
              Iterates through indicator periods & thresholds to discover the global optimal risk-adjusted parameter vector.
            </div>
          </div>
        </div>

        <button
          onClick={handleRunOptimization}
          disabled={isOptimizing}
          className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 rounded-lg cursor-pointer transition-all shadow-md shadow-cyan-950/20"
        >
          <Play className={`w-3.5 h-3.5 ${isOptimizing ? 'animate-spin' : 'fill-current'}`} />
          <span>{isOptimizing ? 'Iterating Grid...' : 'Run Parameter Optimization'}</span>
        </button>
      </div>

      {/* Parameter Selection & Ranges Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        {/* Param 1 Selection */}
        <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-[10px] font-bold">1</span>
            <span>Primary Parameter</span>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Target Indicator</label>
            <select
              value={param1Index}
              onChange={(e) => {
                const idx = parseInt(e.target.value);
                setParam1Index(idx);
                setParam1Config(tunableList[idx]);
              }}
              className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200 cursor-pointer"
            >
              {tunableList.map((p, idx) => (
                <option key={p.parameterName} value={idx}>
                  {p.label} (Current: {p.currentValue})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[10px] text-slate-500 block mb-0.5">Min</label>
              <input
                type="number"
                value={param1Config.min}
                onChange={(e) => setParam1Config({ ...param1Config, min: parseFloat(e.target.value) || 1 })}
                className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-0.5">Max</label>
              <input
                type="number"
                value={param1Config.max}
                onChange={(e) => setParam1Config({ ...param1Config, max: parseFloat(e.target.value) || 100 })}
                className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
              />
            </div>
            <div>
              <label className="text-[10px] text-slate-500 block mb-0.5">Step</label>
              <input
                type="number"
                value={param1Config.step}
                onChange={(e) => setParam1Config({ ...param1Config, step: parseFloat(e.target.value) || 1 })}
                className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
              />
            </div>
          </div>
        </div>

        {/* Param 2 Selection (Optional 2D Grid) */}
        <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
          <div className="font-semibold text-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-[10px] font-bold">2</span>
              <span>Secondary Parameter (2D Surface)</span>
            </div>
            {param2Config && (
              <button
                onClick={() => {
                  setParam2Config(undefined);
                  setParam2Index(null);
                }}
                className="text-[10px] text-slate-500 hover:text-rose-400 cursor-pointer"
              >
                Disable (1D only)
              </button>
            )}
          </div>

          {param2Config ? (
            <>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Target Indicator</label>
                <select
                  value={param2Index ?? 0}
                  onChange={(e) => {
                    const idx = parseInt(e.target.value);
                    setParam2Index(idx);
                    setParam2Config(tunableList[idx]);
                  }}
                  className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200 cursor-pointer"
                >
                  {tunableList.map((p, idx) => (
                    <option key={p.parameterName} value={idx}>
                      {p.label} (Current: {p.currentValue})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-[10px] text-slate-500 block mb-0.5">Min</label>
                  <input
                    type="number"
                    value={param2Config.min}
                    onChange={(e) => setParam2Config({ ...param2Config, min: parseFloat(e.target.value) || 1 })}
                    className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 block mb-0.5">Max</label>
                  <input
                    type="number"
                    value={param2Config.max}
                    onChange={(e) => setParam2Config({ ...param2Config, max: parseFloat(e.target.value) || 100 })}
                    className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 block mb-0.5">Step</label>
                  <input
                    type="number"
                    value={param2Config.step}
                    onChange={(e) => setParam2Config({ ...param2Config, step: parseFloat(e.target.value) || 1 })}
                    className="w-full px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono text-center"
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="py-6 text-center space-y-2">
              <div className="text-[11px] text-slate-500">Only 1 parameter selected. Add a second for a 2D surface.</div>
              {tunableList.length > 1 && (
                <button
                  onClick={() => {
                    setParam2Config(tunableList[1]);
                    setParam2Index(1);
                  }}
                  className="px-3 py-1 bg-slate-900 hover:bg-slate-850 text-cyan-400 border border-slate-800 rounded text-[11px] cursor-pointer"
                >
                  + Enable 2D Optimization Grid
                </button>
              )}
            </div>
          )}
        </div>

        {/* Objective Function Target */}
        <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
          <div className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <span>Optimization Objective</span>
          </div>

          <div>
            <label className="text-[11px] text-slate-400 block mb-1">Target Function to Maximize</label>
            <select
              value={targetMetric}
              onChange={(e) => setTargetMetric(e.target.value as any)}
              className="w-full px-2.5 py-1.5 bg-slate-900 border border-slate-800 rounded text-slate-200 cursor-pointer"
            >
              <option value="SHARPE">Sharpe Ratio (Risk-Adjusted Return)</option>
              <option value="SORTINO">Sortino Ratio (Downside Volatility Adjusted)</option>
              <option value="CALMAR">Calmar Ratio (CAGR / Max Drawdown)</option>
              <option value="CAGR">Total Annualized Return (CAGR)</option>
              <option value="PROFIT_FACTOR">Profit Factor (Gross Profits / Losses)</option>
              <option value="MIN_DRAWDOWN">Minimum Peak-to-Trough Drawdown</option>
            </select>
          </div>

          <div className="p-2.5 rounded bg-slate-900/60 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
            The optimizer evaluates permutations deterministically against historical bars, computing risk-adjusted metrics for each coordinate.
          </div>
        </div>
      </div>

      {/* Results View */}
      {report && (
        <div className="space-y-6 pt-2">
          {/* Optimal Discovery Hero Strip */}
          <div className="p-4 rounded-lg bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-cyan-500/40 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                  Optimal Solution Discovered ({report.totalCombinations} permutations tested in {report.executionTimeMs}ms)
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                  report.overfittingRiskScore === 'LOW'
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : report.overfittingRiskScore === 'MODERATE'
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                }`}>
                  {report.overfittingRiskScore === 'LOW'
                    ? 'Robust Plateau (Low Overfitting Risk)'
                    : report.overfittingRiskScore === 'MODERATE'
                    ? 'Moderate Sensitivity'
                    : 'Isolated Spike Warning'}
                </span>
              </div>

              <div className="flex flex-wrap items-baseline gap-4 text-slate-200 text-sm">
                <span>
                  {report.param1.label}: <strong className="font-mono text-cyan-300 font-bold">{report.bestPoint.param1Value}</strong>
                  <span className="text-slate-500 text-xs ml-1">(Baseline: {report.baselinePoint.param1Value})</span>
                </span>
                {report.param2 && report.bestPoint.param2Value !== undefined && (
                  <span>
                    {report.param2.label}: <strong className="font-mono text-cyan-300 font-bold">{report.bestPoint.param2Value}</strong>
                    <span className="text-slate-500 text-xs ml-1">(Baseline: {report.baselinePoint.param2Value})</span>
                  </span>
                )}
              </div>
            </div>

            {/* Metric Comparison Badges & Apply CTA */}
            <div className="flex items-center gap-4">
              <div className="text-right text-xs font-mono">
                <div className="text-slate-400 text-[10px] uppercase">Optimized Sharpe</div>
                <div className="text-xl font-bold text-emerald-400">
                  {report.bestPoint.sharpeRatio.toFixed(2)}
                  <span className="text-xs font-normal text-slate-400 ml-1.5">
                    (vs {report.baselinePoint.sharpeRatio.toFixed(2)})
                  </span>
                </div>
              </div>

              <button
                onClick={handleApplyOptimal}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-lg cursor-pointer transition-all shadow-md"
              >
                <Check className="w-4 h-4" />
                <span>Apply Optimal Parameters</span>
              </button>
            </div>
          </div>

          {/* 2D Heatmap Matrix Visualization */}
          {report.param2 && p2Vals.length > 0 ? (
            <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-slate-200">
                    2D Sharpe Response Surface ({report.param1.label} vs {report.param2.label})
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Hover to inspect metrics at each coordinate. Click any cell to test.
                  </div>
                </div>

                {/* Hover Inspector Pill */}
                {hoveredPoint && (
                  <div className="text-xs font-mono tabular-nums text-slate-300 flex items-center gap-3 bg-slate-900 px-3 py-1 rounded border border-slate-800">
                    <span>
                      {report.param1.label}: <strong className="text-cyan-400">{hoveredPoint.param1Value}</strong>
                    </span>
                    <span>
                      {report.param2.label}: <strong className="text-cyan-400">{hoveredPoint.param2Value}</strong>
                    </span>
                    <span>
                      Sharpe: <strong className="text-emerald-400 font-bold">{hoveredPoint.sharpeRatio.toFixed(2)}</strong>
                    </span>
                    <span>
                      CAGR: <strong className="text-slate-200">{hoveredPoint.cagr.toFixed(1)}%</strong>
                    </span>
                    <span>
                      MDD: <strong className="text-rose-400">{hoveredPoint.maxDrawdownPercent.toFixed(1)}%</strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Heatmap Grid */}
              <div className="overflow-x-auto py-2">
                <table className="text-xs font-mono tabular-nums border-collapse">
                  <thead>
                    <tr>
                      <th className="p-2 text-left text-slate-500 font-medium border-b border-slate-800">
                        {report.param1.label} ↓ \ {report.param2.label} →
                      </th>
                      {p2Vals.map((v2) => (
                        <th key={v2} className="p-2 text-center text-slate-400 font-medium border-b border-slate-800">
                          {v2}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {p1Vals.map((v1) => (
                      <tr key={v1}>
                        <td className="p-2 font-bold text-slate-400 border-r border-slate-800">{v1}</td>
                        {p2Vals.map((v2) => {
                          const point = report.gridResults.find(
                            (r) => r.param1Value === v1 && r.param2Value === v2
                          );
                          if (!point) {
                            return <td key={v2} className="p-2 text-center text-slate-700 bg-slate-950/40">-</td>;
                          }

                          const isBest =
                            point.param1Value === report.bestPoint.param1Value &&
                            point.param2Value === report.bestPoint.param2Value;

                          const colorClass = getHeatmapColor(point.sharpeRatio, maxFoundSharpe, minFoundSharpe);

                          return (
                            <td
                              key={v2}
                              onMouseEnter={() => setHoveredPoint(point)}
                              onClick={() => {
                                setHoveredPoint(point);
                                const cloned = JSON.parse(JSON.stringify(strategy));
                                const apply = (param: ParameterRange, val: number) => {
                                  if (param.targetRule === 'ENTRY_LEFT') {
                                    const rule = cloned.entryRules[param.ruleIndex ?? 0];
                                    if (rule) rule.leftPeriod = val;
                                  } else if (param.targetRule === 'ENTRY_RIGHT') {
                                    const rule = cloned.entryRules[param.ruleIndex ?? 0];
                                    if (rule) {
                                      if (rule.rightType === 'INDICATOR') rule.rightPeriod = val;
                                      else rule.rightValue = val;
                                    }
                                  }
                                };
                                apply(report.param1, point.param1Value);
                                if (report.param2 && point.param2Value !== undefined) apply(report.param2, point.param2Value);
                                onApplyOptimalStrategy(cloned);
                              }}
                              className={`p-2 text-center border cursor-pointer transition-transform hover:scale-105 ${colorClass} ${
                                isBest ? 'ring-2 ring-cyan-400 shadow-md font-extrabold' : ''
                              }`}
                              title={`Click to apply: ${v1} / ${v2} (Sharpe: ${point.sharpeRatio.toFixed(2)})`}
                            >
                              {point.sharpeRatio.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* 1D Parameter Bar Response */
            <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                1D Sharpe Response Curve ({report.param1.label})
              </div>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-xs font-mono">
                {report.gridResults.map((point) => {
                  const isBest = point.param1Value === report.bestPoint.param1Value;
                  const color = getHeatmapColor(point.sharpeRatio, maxFoundSharpe, minFoundSharpe);
                  return (
                    <div
                      key={point.param1Value}
                      className={`p-2.5 rounded border text-center ${color} ${isBest ? 'ring-2 ring-cyan-400' : ''}`}
                    >
                      <div className="text-[10px] text-slate-400">{report.param1.label}</div>
                      <div className="text-base font-bold mt-0.5">{point.param1Value}</div>
                      <div className="text-xs font-bold mt-1">Sharpe {point.sharpeRatio.toFixed(2)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Top 10 Parameter Rankings Table */}
          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
            <div className="text-xs font-semibold text-slate-200">Top 10 Performing Parameter Vectors</div>
            <div className="overflow-x-auto max-h-60">
              <table className="w-full text-xs font-mono tabular-nums text-left border-collapse">
                <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 px-3 font-medium">Rank</th>
                    <th className="py-2 px-3 font-medium">{report.param1.label}</th>
                    {report.param2 && <th className="py-2 px-3 font-medium">{report.param2.label}</th>}
                    <th className="py-2 px-3 font-medium text-right">Sharpe Ratio</th>
                    <th className="py-2 px-3 font-medium text-right">Sortino</th>
                    <th className="py-2 px-3 font-medium text-right">CAGR</th>
                    <th className="py-2 px-3 font-medium text-right">Max Drawdown</th>
                    <th className="py-2 px-3 font-medium text-right">Win Rate</th>
                    <th className="py-2 px-3 font-medium text-center">Trades</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-850">
                  {report.gridResults.slice(0, 10).map((pt, idx) => (
                    <tr key={idx} className="hover:bg-slate-800/30">
                      <td className="py-2 px-3 font-bold text-cyan-400">#{idx + 1}</td>
                      <td className="py-2 px-3 text-slate-200 font-bold">{pt.param1Value}</td>
                      {report.param2 && <td className="py-2 px-3 text-slate-200 font-bold">{pt.param2Value}</td>}
                      <td className="py-2 px-3 text-right font-bold text-emerald-400">{pt.sharpeRatio.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-slate-300">{pt.sortinoRatio.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right text-slate-200">{pt.cagr.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-rose-400">{pt.maxDrawdownPercent.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-right text-slate-300">{pt.winRatePercent.toFixed(1)}%</td>
                      <td className="py-2 px-3 text-center text-slate-400">{pt.totalTrades}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
