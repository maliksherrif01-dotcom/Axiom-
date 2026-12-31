/**
 * Axiom Quant AI - High-Performance Financial Charts
 * Pure SVG vector charting for Equity Curves, Underwater Drawdowns,
 * Monthly Performance Heatmaps, and Trade Return Distributions.
 */

import React, { useState } from 'react';
import { DailyPerformancePoint, MonthlyReturn, Trade } from '../types/quant';

interface BacktestChartsProps {
  equityCurve: DailyPerformancePoint[];
  monthlyReturns: MonthlyReturn[];
  trades: Trade[];
  benchmarkSymbol: string;
}

export const BacktestCharts: React.FC<BacktestChartsProps> = ({
  equityCurve,
  monthlyReturns,
  trades,
  benchmarkSymbol,
}) => {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [activeChartTab, setActiveChartTab] = useState<'equity' | 'drawdown' | 'monthly' | 'distribution'>('equity');

  if (equityCurve.length === 0) {
    return (
      <div className="h-64 flex items-center justify-center rounded-lg bg-slate-900/40 border border-slate-800 text-slate-500 text-sm">
        No performance points generated yet.
      </div>
    );
  }

  // --- 1. Dimensions for Main Charts ---
  const width = 1000;
  const height = 340;
  const padding = { top: 20, right: 30, bottom: 35, left: 65 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  // Max and Min values for Equity Curve
  const allValues = equityCurve.flatMap(p => [p.portfolioValue, p.benchmarkValue]);
  const minEquity = Math.min(...allValues) * 0.96;
  const maxEquity = Math.max(...allValues) * 1.04;
  const equityRange = maxEquity - minEquity || 1;

  // Min Drawdown for Underwater Chart
  const minDrawdown = Math.min(0, Math.min(...equityCurve.map(p => p.drawdownPercent)) * 1.15);
  const maxDrawdown = 0;
  const drawdownRange = Math.abs(minDrawdown) || 1;

  // Scales
  const getX = (idx: number) => padding.left + (idx / (equityCurve.length - 1 || 1)) * plotWidth;
  const getEquityY = (val: number) => padding.top + plotHeight - ((val - minEquity) / equityRange) * plotHeight;
  const getDrawdownY = (val: number) => padding.top + (Math.abs(val) / drawdownRange) * plotHeight;

  // Generate SVG Path for Strategy Equity Curve
  const equityPath = equityCurve.reduce((acc, pt, i) => {
    const x = getX(i);
    const y = getEquityY(pt.portfolioValue);
    return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '');

  // Generate SVG Path for Benchmark Curve
  const benchmarkPath = equityCurve.reduce((acc, pt, i) => {
    const x = getX(i);
    const y = getEquityY(pt.benchmarkValue);
    return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '');

  // Area Path for Strategy Equity Gradient
  const equityAreaPath = `${equityPath} L ${getX(equityCurve.length - 1)} ${padding.top + plotHeight} L ${getX(0)} ${padding.top + plotHeight} Z`;

  // Drawdown Area Path
  const drawdownAreaPath = equityCurve.reduce((acc, pt, i) => {
    const x = getX(i);
    const y = getDrawdownY(pt.drawdownPercent);
    return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '') + ` L ${getX(equityCurve.length - 1)} ${padding.top} L ${getX(0)} ${padding.top} Z`;

  // Active hover point
  const currentHoverPoint = hoverIndex !== null && equityCurve[hoverIndex] ? equityCurve[hoverIndex] : equityCurve[equityCurve.length - 1];

  // Month names for Heatmap
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const years = Array.from(new Set(monthlyReturns.map(m => m.year))).sort((a, b) => a - b);

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4">
      {/* Chart Navigation Tabs & Real-Time Stats */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-1.5 p-1 bg-slate-950 rounded-lg border border-slate-800/80">
          <button
            onClick={() => setActiveChartTab('equity')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeChartTab === 'equity'
                ? 'bg-slate-800 text-cyan-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Equity vs {benchmarkSymbol}
          </button>
          <button
            onClick={() => setActiveChartTab('drawdown')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeChartTab === 'drawdown'
                ? 'bg-slate-800 text-rose-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Underwater Drawdown
          </button>
          <button
            onClick={() => setActiveChartTab('monthly')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeChartTab === 'monthly'
                ? 'bg-slate-800 text-cyan-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Monthly Return Heatmap
          </button>
          <button
            onClick={() => setActiveChartTab('distribution')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeChartTab === 'distribution'
                ? 'bg-slate-800 text-cyan-400 font-semibold shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Trade Distribution ({trades.length})
          </button>
        </div>

        {/* Hover Snapshot Telemetry */}
        {currentHoverPoint && (
          <div className="flex items-center gap-4 text-xs font-mono tabular-nums text-slate-300">
            <span className="text-slate-400">{currentHoverPoint.date}</span>
            <span>
              Strategy: <strong className="text-cyan-400 font-semibold">${currentHoverPoint.portfolioValue.toLocaleString()}</strong> ({currentHoverPoint.cumulativeReturn >= 0 ? '+' : ''}{currentHoverPoint.cumulativeReturn.toFixed(1)}%)
            </span>
            <span>
              {benchmarkSymbol}: <strong className="text-slate-400">${currentHoverPoint.benchmarkValue.toLocaleString()}</strong> ({currentHoverPoint.benchmarkCumulativeReturn >= 0 ? '+' : ''}{currentHoverPoint.benchmarkCumulativeReturn.toFixed(1)}%)
            </span>
            <span>
              DD: <strong className="text-rose-400">{currentHoverPoint.drawdownPercent.toFixed(1)}%</strong>
            </span>
          </div>
        )}
      </div>

      {/* Main Visual Display */}
      <div className="mt-4">
        {activeChartTab === 'equity' && (
          <div className="relative">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="w-full h-72 md:h-80 select-none"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const mouseX = e.clientX - rect.left;
                const plotX = (mouseX / rect.width) * width - padding.left;
                const fraction = Math.max(0, Math.min(1, plotX / plotWidth));
                const index = Math.round(fraction * (equityCurve.length - 1));
                setHoverIndex(index);
              }}
              onMouseLeave={() => setHoverIndex(null)}
            >
              <defs>
                <linearGradient id="equityGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.25" />
                  <stop offset="100%" stopColor="#06b6d4" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                const val = minEquity + (1 - pct) * equityRange;
                const y = padding.top + pct * plotHeight;
                return (
                  <g key={pct}>
                    <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                    <text x={padding.left - 8} y={y + 4} textAnchor="end" className="text-[10px] font-mono fill-slate-500">
                      ${Math.round(val).toLocaleString()}
                    </text>
                  </g>
                );
              })}

              {/* Benchmark Curve */}
              <path d={benchmarkPath} fill="none" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.8" />

              {/* Strategy Equity Area Gradient */}
              <path d={equityAreaPath} fill="url(#equityGrad)" />

              {/* Strategy Equity Line */}
              <path d={equityPath} fill="none" stroke="#06b6d4" strokeWidth="2.5" />

              {/* Trade Markers on Equity Curve */}
              {trades.slice(0, 50).map((trade) => {
                const x = getX(trade.entryIndex);
                const pt = equityCurve[trade.entryIndex];
                if (!pt) return null;
                const y = getEquityY(pt.portfolioValue);
                const isWinner = trade.pnl > 0;
                return (
                  <circle
                    key={trade.id}
                    cx={x}
                    cy={y}
                    r={isWinner ? 3 : 2.5}
                    fill={isWinner ? '#10b981' : '#f43f5e'}
                    stroke="#0f172a"
                    strokeWidth="1"
                    opacity="0.85"
                  />
                );
              })}

              {/* Date ticks on X axis */}
              {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                const idx = Math.min(equityCurve.length - 1, Math.round(pct * (equityCurve.length - 1)));
                const pt = equityCurve[idx];
                if (!pt) return null;
                const x = getX(idx);
                return (
                  <text key={pct} x={x} y={height - 10} textAnchor="middle" className="text-[10px] font-mono fill-slate-500">
                    {pt.date}
                  </text>
                );
              })}

              {/* Hover Cursor Vertical Line */}
              {hoverIndex !== null && (
                <g>
                  <line
                    x1={getX(hoverIndex)}
                    y1={padding.top}
                    x2={getX(hoverIndex)}
                    y2={padding.top + plotHeight}
                    stroke="#38bdf8"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  <circle
                    cx={getX(hoverIndex)}
                    cy={getEquityY(currentHoverPoint.portfolioValue)}
                    r="4.5"
                    fill="#38bdf8"
                    stroke="#0f172a"
                    strokeWidth="1.5"
                  />
                </g>
              )}
            </svg>

            {/* Legend */}
            <div className="flex items-center justify-end gap-6 text-[11px] text-slate-400 mt-2 font-mono">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
                <span>Axiom Strategy</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-slate-500 border-b border-dashed border-slate-500 inline-block" />
                <span>{benchmarkSymbol} (Buy & Hold)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                <span>Win Trade</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-rose-500 inline-block" />
                <span>Loss Trade</span>
              </div>
            </div>
          </div>
        )}

        {activeChartTab === 'drawdown' && (
          <div className="relative">
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-72 md:h-80 select-none">
              <defs>
                <linearGradient id="drawdownGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f43f5e" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#f43f5e" stopOpacity="0.05" />
                </linearGradient>
              </defs>

              {/* Grid Lines for Drawdown */}
              {[0, -5, -10, -15, -20, -30].filter(v => v >= minDrawdown).map((ddVal) => {
                const y = getDrawdownY(ddVal);
                return (
                  <g key={ddVal}>
                    <line x1={padding.left} y1={y} x2={width - padding.right} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                    <text x={padding.left - 8} y={y + 4} textAnchor="end" className="text-[10px] font-mono fill-slate-500">
                      {ddVal}%
                    </text>
                  </g>
                );
              })}

              {/* Drawdown Area & Line */}
              <path d={drawdownAreaPath} fill="url(#drawdownGrad)" />
              <path
                d={equityCurve.reduce((acc, pt, i) => {
                  const x = getX(i);
                  const y = getDrawdownY(pt.drawdownPercent);
                  return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
                }, '')}
                fill="none"
                stroke="#f43f5e"
                strokeWidth="1.8"
              />

              {/* Date ticks on X axis */}
              {[0, 0.25, 0.5, 0.75, 1].map((pct) => {
                const idx = Math.min(equityCurve.length - 1, Math.round(pct * (equityCurve.length - 1)));
                const pt = equityCurve[idx];
                if (!pt) return null;
                const x = getX(idx);
                return (
                  <text key={pct} x={x} y={height - 10} textAnchor="middle" className="text-[10px] font-mono fill-slate-500">
                    {pt.date}
                  </text>
                );
              })}
            </svg>
            <div className="text-right text-[11px] text-slate-500 font-mono mt-1">
              Underwater profile demonstrates peak-to-trough drawdowns and duration to full recovery.
            </div>
          </div>
        )}

        {activeChartTab === 'monthly' && (
          <div className="overflow-x-auto py-2">
            <table className="w-full text-xs font-mono tabular-nums border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 px-3 text-left font-medium">Year</th>
                  {monthNames.map((m) => (
                    <th key={m} className="py-2 px-2 text-center font-medium">
                      {m}
                    </th>
                  ))}
                  <th className="py-2 px-3 text-right font-medium text-slate-200">YTD</th>
                </tr>
              </thead>
              <tbody>
                {years.map((year) => {
                  const yearMonths = monthlyReturns.filter(m => m.year === year);
                  // Approximate YTD product return
                  const ytdMultiplier = yearMonths.reduce((acc, m) => acc * (1 + m.strategyReturn / 100), 1);
                  const ytdReturn = (ytdMultiplier - 1) * 100;

                  return (
                    <tr key={year} className="border-b border-slate-850 hover:bg-slate-800/20">
                      <td className="py-2.5 px-3 font-semibold text-slate-300">{year}</td>
                      {Array.from({ length: 12 }).map((_, mIdx) => {
                        const point = yearMonths.find(m => m.month === mIdx);
                        if (!point) {
                          return <td key={mIdx} className="py-2.5 px-2 text-center text-slate-600">-</td>;
                        }
                        const r = point.strategyReturn;
                        let cellBg = 'bg-slate-900/40 text-slate-400';
                        if (r > 3.0) cellBg = 'bg-emerald-500/20 text-emerald-400 font-semibold';
                        else if (r > 0) cellBg = 'bg-emerald-500/10 text-emerald-300';
                        else if (r < -3.0) cellBg = 'bg-rose-500/20 text-rose-400 font-semibold';
                        else if (r < 0) cellBg = 'bg-rose-500/10 text-rose-300';

                        return (
                          <td key={mIdx} className={`py-2 px-1 text-center rounded-sm ${cellBg}`}>
                            {r > 0 ? '+' : ''}{r.toFixed(1)}%
                          </td>
                        );
                      })}
                      <td className={`py-2.5 px-3 text-right font-bold ${ytdReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {ytdReturn >= 0 ? '+' : ''}{ytdReturn.toFixed(1)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {activeChartTab === 'distribution' && (
          <div className="py-4">
            <div className="text-xs text-slate-400 mb-3">
              Distribution of trade returns across {trades.length} executed positions:
            </div>
            {trades.length === 0 ? (
              <div className="text-sm text-slate-500 py-8 text-center">No trades executed to distribute.</div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-center text-xs font-mono">
                {[
                  { label: '< -4%', filter: (t: Trade) => t.pnlPercent < -4, color: 'bg-rose-900/40 text-rose-300 border-rose-800' },
                  { label: '-4% to -2%', filter: (t: Trade) => t.pnlPercent >= -4 && t.pnlPercent < -2, color: 'bg-rose-950/30 text-rose-400 border-rose-900' },
                  { label: '-2% to 0%', filter: (t: Trade) => t.pnlPercent >= -2 && t.pnlPercent < 0, color: 'bg-slate-900 text-slate-400 border-slate-800' },
                  { label: '0% to +2%', filter: (t: Trade) => t.pnlPercent >= 0 && t.pnlPercent < 2, color: 'bg-slate-900 text-slate-300 border-slate-800' },
                  { label: '+2% to +4%', filter: (t: Trade) => t.pnlPercent >= 2 && t.pnlPercent < 4, color: 'bg-emerald-950/30 text-emerald-400 border-emerald-900' },
                  { label: '> +4%', filter: (t: Trade) => t.pnlPercent >= 4, color: 'bg-emerald-900/40 text-emerald-300 border-emerald-800' },
                ].map((bucket) => {
                  const count = trades.filter(bucket.filter).length;
                  const pct = trades.length > 0 ? ((count / trades.length) * 100).toFixed(1) : '0';
                  return (
                    <div key={bucket.label} className={`p-3 rounded-lg border ${bucket.color}`}>
                      <div className="text-[11px] font-medium text-slate-400">{bucket.label}</div>
                      <div className="text-lg font-bold mt-1 tabular-nums">{count}</div>
                      <div className="text-[10px] opacity-75 mt-0.5">{pct}% of trades</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
