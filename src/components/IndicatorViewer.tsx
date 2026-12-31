/**
 * Axiom Quant AI - Technical Indicator & Asset Inspection Viewer
 * Displays requested indicator calculations, distances, trend slopes,
 * dual SVG price/indicator overlays, and company fundamentals.
 */

import React from 'react';
import { OHLCVBar, IndicatorType } from '../types/quant';
import { IndicatorCache } from '../lib/indicators';
import { AssetFundamentals } from '../lib/dataAcquisition';
import { TrendingUp, TrendingDown, ArrowUpRight, BarChart2, X } from 'lucide-react';

interface IndicatorViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  indicatorType: IndicatorType;
  period: number;
  label: string;
  fundamentals?: AssetFundamentals;
  onClose: () => void;
  onBacktestIndicator: () => void;
}

export const IndicatorViewer: React.FC<IndicatorViewerProps> = ({
  symbol,
  bars,
  indicatorType,
  period,
  label,
  fundamentals,
  onClose,
  onBacktestIndicator,
}) => {
  if (bars.length < 5) return null;

  const cache = new IndicatorCache(bars);
  const indicatorSeries = cache.getSeries(indicatorType, period);
  const closes = bars.map((b) => b.close);

  const lastBar = bars[bars.length - 1];
  const lastPrice = lastBar.close;
  const lastIndicatorVal = indicatorSeries[indicatorSeries.length - 1] ?? lastPrice;
  const prevIndicatorVal = indicatorSeries[indicatorSeries.length - 5] ?? lastIndicatorVal;

  const diffDollar = lastPrice - lastIndicatorVal;
  const diffPercent = lastIndicatorVal !== 0 ? (diffDollar / lastIndicatorVal) * 100 : 0;
  const isAbove = diffDollar >= 0;
  const isRising = lastIndicatorVal >= prevIndicatorVal;

  // Mini Chart Sizing
  const width = 600;
  const height = 180;
  const pad = { top: 15, right: 20, bottom: 25, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  // Filter valid recent points for clean visualization
  const windowBars = bars.slice(-120);
  const windowIndicator = indicatorSeries.slice(-120);

  const minVal = Math.min(...windowBars.map((b) => b.low), ...windowIndicator.filter((v): v is number => v !== null)) * 0.98;
  const maxVal = Math.max(...windowBars.map((b) => b.high), ...windowIndicator.filter((v): v is number => v !== null)) * 1.02;
  const range = maxVal - minVal || 1;

  const getX = (i: number) => pad.left + (i / (windowBars.length - 1 || 1)) * plotW;
  const getY = (v: number) => pad.top + plotH - ((v - minVal) / range) * plotH;

  const pricePath = windowBars.reduce((acc, b, i) => {
    const x = getX(i);
    const y = getY(b.close);
    return i === 0 ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '');

  const indicatorPath = windowIndicator.reduce((acc, v, i) => {
    if (v === null) return acc;
    const x = getX(i);
    const y = getY(v);
    return !acc ? `M ${x} ${y}` : `${acc} L ${x} ${y}`;
  }, '');

  return (
    <div className="rounded-lg bg-slate-900/90 border border-cyan-500/40 p-4 space-y-4 shadow-xl">
      {/* Header Bar */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <BarChart2 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white font-mono">{symbol}</span>
              <span className="text-xs text-slate-400">· {label}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              Evaluated across {bars.length} historical bars ({bars[0]?.date} to {lastBar.date})
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onBacktestIndicator}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded cursor-pointer shadow-sm"
          >
            <span>Backtest This Setup</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Metric Cards Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
        <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Latest Price</div>
          <div className="text-base font-bold text-white mt-0.5 tabular-nums">${lastPrice.toFixed(2)}</div>
          <div className="text-[10px] text-slate-500">As of {lastBar.date}</div>
        </div>

        <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">{label}</div>
          <div className="text-base font-bold text-amber-400 mt-0.5 tabular-nums">
            ${lastIndicatorVal.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-400 flex items-center gap-1">
            {isRising ? <TrendingUp className="w-3 h-3 text-emerald-400" /> : <TrendingDown className="w-3 h-3 text-rose-400" />}
            <span>Slope: {isRising ? 'Ascending' : 'Descending'}</span>
          </div>
        </div>

        <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Price vs {period}-Day MA</div>
          <div className={`text-base font-bold mt-0.5 tabular-nums ${isAbove ? 'text-emerald-400' : 'text-rose-400'}`}>
            {isAbove ? '+' : ''}{diffPercent.toFixed(2)}%
          </div>
          <div className="text-[10px] text-slate-400">
            {isAbove ? 'Trading Above (Bullish bias)' : 'Trading Below (Bearish bias)'}
          </div>
        </div>

        {fundamentals && (
          <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">Fundamental Valuation</div>
            <div className="text-base font-bold text-cyan-300 mt-0.5 tabular-nums">
              P/E {fundamentals.peRatio ? fundamentals.peRatio.toFixed(1) : 'N/A'}
            </div>
            <div className="text-[10px] text-slate-400">
              Beta: {fundamentals.beta.toFixed(2)} · ROE: {fundamentals.roe.toFixed(1)}%
            </div>
          </div>
        )}
      </div>

      {/* SVG Dual Series Chart */}
      <div className="p-2 rounded bg-slate-950 border border-slate-800">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 select-none">
          {/* Y-axis grid lines */}
          {[0, 0.5, 1].map((pct) => {
            const val = minVal + (1 - pct) * range;
            const y = pad.top + pct * plotH;
            return (
              <g key={pct}>
                <line x1={pad.left} y1={y} x2={width - pad.right} y2={y} stroke="#1e293b" strokeDasharray="3 3" />
                <text x={pad.left - 6} y={y + 3} textAnchor="end" className="text-[9px] font-mono fill-slate-500">
                  ${Math.round(val)}
                </text>
              </g>
            );
          })}

          {/* Close Price Line */}
          <path d={pricePath} fill="none" stroke="#38bdf8" strokeWidth="1.5" opacity="0.85" />

          {/* Indicator Line (e.g. 30 SMA) */}
          <path d={indicatorPath} fill="none" stroke="#f59e0b" strokeWidth="2.5" />

          {/* X-axis labels */}
          <text x={pad.left} y={height - 8} className="text-[9px] font-mono fill-slate-500">
            {windowBars[0]?.date}
          </text>
          <text x={width - pad.right} y={height - 8} textAnchor="end" className="text-[9px] font-mono fill-slate-500">
            {windowBars[windowBars.length - 1]?.date}
          </text>
        </svg>

        <div className="flex items-center justify-end gap-5 text-[11px] text-slate-400 font-mono mt-1 px-2">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
            <span>{symbol} Close Price</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-500 inline-block" />
            <span>{label}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
