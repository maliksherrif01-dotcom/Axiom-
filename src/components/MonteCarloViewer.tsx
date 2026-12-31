/**
 * Axiom Quant AI - Monte Carlo Risk & Strategy Failure Analysis
 * Renders stochastic path trajectories, ruin probability, and drawdown distributions.
 */

import React, { useState } from 'react';
import { MonteCarloResult, MonteCarloConfig, Trade } from '../types/quant';
import { runMonteCarloSimulation } from '../lib/monteCarlo';
import { Dna, RefreshCw, AlertTriangle, ShieldCheck, HelpCircle } from 'lucide-react';

interface MonteCarloViewerProps {
  initialCapital: number;
  trades: Trade[];
  monteCarloResult: MonteCarloResult;
  onUpdateConfig: (config: MonteCarloConfig) => void;
}

export const MonteCarloViewer: React.FC<MonteCarloViewerProps> = ({
  initialCapital,
  trades,
  monteCarloResult,
  onUpdateConfig,
}) => {
  const [ruinThreshold, setRuinThreshold] = useState(monteCarloResult.config.ruinDrawdownPercent);
  const [perturbation, setPerturbation] = useState(monteCarloResult.config.returnPerturbationPercent);
  const [iterations, setIterations] = useState(monteCarloResult.config.iterations);
  const [slippageShock, setSlippageShock] = useState(monteCarloResult.config.slippageShockBps);
  const [isSimulating, setIsSimulating] = useState(false);

  const handleRerun = () => {
    setIsSimulating(true);
    setTimeout(() => {
      onUpdateConfig({
        iterations,
        ruinDrawdownPercent: ruinThreshold,
        returnPerturbationPercent: perturbation,
        slippageShockBps: slippageShock,
      });
      setIsSimulating(false);
    }, 50);
  };

  const {
    failureProbabilityPercent,
    negativeReturnProbabilityPercent,
    medianMaxDrawdown,
    percentile95MaxDrawdown,
    percentile99MaxDrawdown,
    medianTerminalEquity,
    percentile5TerminalEquity,
    percentile95TerminalEquity,
    medianSharpe,
    percentile5Sharpe,
    maxConsecutiveLossesExpected,
    samplePaths,
    percentileLines,
    drawdownDistribution,
  } = monteCarloResult;

  const isRuinLow = failureProbabilityPercent <= 5.0;
  const isRuinModerate = failureProbabilityPercent > 5.0 && failureProbabilityPercent <= 15.0;

  // SVG Chart Geometry
  const width = 900;
  const height = 280;
  const padding = { top: 20, right: 30, bottom: 35, left: 65 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  // Calculate scales across all sample points and percentiles
  const allPoints = [
    ...samplePaths.flatMap((p) => p.points),
    ...percentileLines.p5,
    ...percentileLines.p50,
    ...percentileLines.p95,
  ];
  const minEquity = Math.min(...allPoints) * 0.94;
  const maxEquity = Math.max(...allPoints) * 1.06;
  const equityRange = maxEquity - minEquity || 1;

  const numSteps = percentileLines.p50.length;
  const getX = (idx: number) => padding.left + (idx / (numSteps - 1 || 1)) * plotWidth;
  const getY = (val: number) => padding.top + plotHeight - ((val - minEquity) / equityRange) * plotHeight;

  // Path generators
  const buildSvgPath = (points: number[]) =>
    points.reduce((acc, val, i) => {
      const x = getX(i);
      const y = getY(val);
      return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
    }, '');

  // Ruin Capital Level
  const ruinCapitalLevel = initialCapital * (1 - ruinThreshold / 100);
  const ruinY = getY(ruinCapitalLevel);

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Dna className="w-3.5 h-3.5" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-100 flex items-center gap-2">
              <span>Monte Carlo Strategy Failure & Ruin Engine</span>
              <span className="text-[11px] text-slate-400 font-normal">
                ({iterations} bootstrapped stochastic trials)
              </span>
            </h3>
          </div>
        </div>

        {/* Quick Parameters Toolbar */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <label className="text-slate-400 text-[11px]">Ruin Drawdown:</label>
            <select
              value={ruinThreshold}
              onChange={(e) => setRuinThreshold(parseFloat(e.target.value))}
              className="px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-200 cursor-pointer"
            >
              <option value="15">15% Max DD</option>
              <option value="20">20% Max DD</option>
              <option value="25">25% Max DD</option>
              <option value="30">30% Max DD</option>
              <option value="40">40% Max DD</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-slate-400 text-[11px]">Noise Jitter:</label>
            <select
              value={perturbation}
              onChange={(e) => setPerturbation(parseFloat(e.target.value))}
              className="px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-200 cursor-pointer"
            >
              <option value="0">0% (Pure Shuffle)</option>
              <option value="5">±5% Perturbation</option>
              <option value="10">±10% Perturbation</option>
              <option value="15">±15% Perturbation</option>
              <option value="25">±25% Stress Noise</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-slate-400 text-[11px]">Trials:</label>
            <select
              value={iterations}
              onChange={(e) => setIterations(parseInt(e.target.value))}
              className="px-2 py-1 bg-slate-950 border border-slate-800 rounded text-slate-200 cursor-pointer"
            >
              <option value="250">250 Paths</option>
              <option value="500">500 Paths</option>
              <option value="1000">1,000 Paths</option>
            </select>
          </div>

          <button
            onClick={handleRerun}
            disabled={isSimulating}
            className="flex items-center gap-1 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-cyan-400 rounded transition-colors cursor-pointer font-medium"
          >
            <RefreshCw className={`w-3 h-3 ${isSimulating ? 'animate-spin' : ''}`} />
            <span>Simulate</span>
          </button>
        </div>
      </div>

      {/* Primary Monte Carlo Metrics Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono">
        {/* Metric 1: Probability of Strategy Failure */}
        <div className={`p-3 rounded-lg border ${
          isRuinLow
            ? 'bg-emerald-950/20 border-emerald-500/30'
            : isRuinModerate
            ? 'bg-amber-950/20 border-amber-500/30'
            : 'bg-rose-950/30 border-rose-500/40'
        }`}>
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Probability of Failure</div>
          <div className={`text-xl font-bold mt-1 tabular-nums ${
            isRuinLow ? 'text-emerald-400' : isRuinModerate ? 'text-amber-400' : 'text-rose-400'
          }`}>
            {failureProbabilityPercent}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Breach of {ruinThreshold}% Max DD
          </div>
        </div>

        {/* Metric 2: 95th Percentile Drawdown (1-in-20 worst case) */}
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">95% Worst Drawdown</div>
          <div className="text-xl font-bold text-rose-400 mt-1 tabular-nums">
            {percentile95MaxDrawdown.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            99% Tail: <strong className="text-rose-300 font-semibold">{percentile99MaxDrawdown.toFixed(1)}%</strong>
          </div>
        </div>

        {/* Metric 3: Median Expected Drawdown */}
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Median Simulated DD</div>
          <div className="text-xl font-bold text-slate-100 mt-1 tabular-nums">
            {medianMaxDrawdown.toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Loss Cluster: <strong className="text-slate-300 font-semibold">{maxConsecutiveLossesExpected} consec.</strong>
          </div>
        </div>

        {/* Metric 4: Terminal Equity Confidence Bands */}
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Median Terminal Equity</div>
          <div className="text-xl font-bold text-cyan-400 mt-1 tabular-nums">
            ${Math.round(medianTerminalEquity).toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            5th %ile: <strong className="text-slate-300 font-semibold">${Math.round(percentile5TerminalEquity).toLocaleString()}</strong>
          </div>
        </div>

        {/* Metric 5: Sharpe Confidence Band */}
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">5th %ile Worst Sharpe</div>
          <div className="text-xl font-bold text-slate-100 mt-1 tabular-nums">
            {percentile5Sharpe.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            Median: <strong className="text-cyan-300 font-semibold">{medianSharpe.toFixed(2)}</strong>
          </div>
        </div>
      </div>

      {/* Monte Carlo Fan Chart & Spaghetti Trajectories */}
      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-xs font-mono text-slate-400">
          <span>Stochastic Simulated Equity Trajectories (Sample of 45 paths + Confidence Bands)</span>
          <div className="flex items-center gap-4 text-[11px]">
            <div className="flex items-center gap-1">
              <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
              <span>95th %ile</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
              <span>Median (50th)</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-3 h-0.5 bg-rose-400 inline-block" />
              <span>5th %ile (Worst)</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-3 h-0.5 border-b border-dashed border-rose-500 inline-block" />
              <span>Ruin Line (-{ruinThreshold}%)</span>
            </div>
          </div>
        </div>

        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-64 select-none">
          {/* Horizontal Grid Lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
            const val = minEquity + (1 - pct) * equityRange;
            const y = padding.top + pct * plotHeight;
            return (
              <g key={pct}>
                <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                <text x={padding.left - 8} y={y + 4} textAnchor="end" className="text-[9px] font-mono fill-slate-500">
                  ${Math.round(val).toLocaleString()}
                </text>
              </g>
            );
          })}

          {/* Individual Translucent Spaghetti Paths */}
          {samplePaths.map((path) => (
            <path
              key={path.pathIndex}
              d={buildSvgPath(path.points)}
              fill="none"
              stroke={path.failed ? '#f43f5e' : '#38bdf8'}
              strokeWidth="0.8"
              opacity={path.failed ? 0.35 : 0.18}
            />
          ))}

          {/* Strategy Ruin Threshold Line */}
          {ruinY >= padding.top && ruinY <= padding.top + plotHeight && (
            <g>
              <line
                x1={padding.left}
                y1={ruinY}
                x2={width - padding.right}
                y2={ruinY}
                stroke="#f43f5e"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
              <text x={width - padding.right - 5} y={ruinY - 5} textAnchor="end" className="text-[10px] font-mono fill-rose-400">
                Ruin Boundary: ${Math.round(ruinCapitalLevel).toLocaleString()} (-{ruinThreshold}%)
              </text>
            </g>
          )}

          {/* 95th Percentile Upper Line */}
          <path d={buildSvgPath(percentileLines.p95)} fill="none" stroke="#22d3ee" strokeWidth="2.2" />

          {/* 50th Percentile Median Line */}
          <path d={buildSvgPath(percentileLines.p50)} fill="none" stroke="#34d399" strokeWidth="2.5" />

          {/* 5th Percentile Lower Line */}
          <path d={buildSvgPath(percentileLines.p5)} fill="none" stroke="#fb7185" strokeWidth="2.2" />

          {/* X-axis ticks */}
          <text x={padding.left} y={height - 10} className="text-[10px] font-mono fill-slate-500">
            Trade Start
          </text>
          <text x={padding.left + plotWidth / 2} y={height - 10} textAnchor="middle" className="text-[10px] font-mono fill-slate-500">
            Mid Simulation
          </text>
          <text x={width - padding.right} y={height - 10} textAnchor="end" className="text-[10px] font-mono fill-slate-500">
            Trade Sequence End
          </text>
        </svg>
      </div>

      {/* Drawdown Severity Distribution Ladder */}
      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-300">
          Maximum Drawdown Probability Spectrum ({iterations} Simulated Futures)
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center text-xs font-mono">
          {drawdownDistribution.map((bucket) => {
            const isAlarm = bucket.label.includes('25%') || bucket.label.includes('35%') || bucket.label.includes('>');
            return (
              <div
                key={bucket.label}
                className={`p-2.5 rounded border ${
                  isAlarm
                    ? 'bg-rose-950/20 border-rose-900/60 text-rose-300'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                <div className="text-[10px] text-slate-400 uppercase">{bucket.label}</div>
                <div className="text-base font-bold mt-0.5 tabular-nums">{bucket.percent}%</div>
                <div className="text-[10px] text-slate-500">{bucket.count} paths</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
