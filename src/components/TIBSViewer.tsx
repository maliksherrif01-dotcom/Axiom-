/**
 * Axiom Quant AI - Tick Imbalance Bars (TIBS) Microstructure Lab
 * Visualizes order flow tick imbalance accumulation, information-time bars,
 * and institutional accumulation/distribution signals.
 */

import React, { useMemo } from 'react';
import { OHLCVBar, TradingStrategy } from '../types/quant';
import { analyzeTIBS } from '../lib/tibs';
import { Activity, ShieldAlert, TrendingUp, TrendingDown, Layers, Play } from 'lucide-react';

interface TIBSViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  onApplyTIBSStrategy: (strategy: TradingStrategy) => void;
}

export const TIBSViewer: React.FC<TIBSViewerProps> = ({
  symbol,
  bars,
  onApplyTIBSStrategy,
}) => {
  const tibs = useMemo(() => analyzeTIBS(bars, 20), [bars]);

  const handleApplyStrategy = () => {
    const tibsStrat: TradingStrategy = {
      id: `strat_tibs_${Date.now()}`,
      name: `${symbol} Tick Imbalance Bars (TIBS) Flow Momentum`,
      description: `Samples price in information-time using cumulative tick volume imbalance (+1.25 sigma threshold).`,
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'tib_r1',
          leftIndicator: 'TIB_IMBALANCE',
          leftPeriod: 20,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 1.25,
        },
        {
          id: 'tib_r2',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'GREATER_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'BOLLINGER_MID',
          rightPeriod: 20,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'tib_x1',
          leftIndicator: 'TIB_IMBALANCE',
          leftPeriod: 20,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: -0.5,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 3.8,
        takeProfitType: 'RISK_REWARD',
        takeProfitValue: 2.5,
        maxHoldingBars: 45,
      },
      sizing: {
        type: 'PERCENT_EQUITY',
        value: 30,
      },
      tags: ['TIBS', 'Microstructure', 'Order Flow Imbalance'],
    };

    onApplyTIBSStrategy(tibsStrat);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold text-white tracking-tight">
              Tick Imbalance Bars (TIBS) Microstructure Lab: {symbol}
            </span>
            <span className="text-xs text-slate-500 font-mono">[{bars.length} Observations]</span>
          </div>
          <div className="text-xs text-slate-400">
            Sampling market dynamics in information-time based on cumulative signed tick order volume.
          </div>
        </div>

        <button
          onClick={handleApplyStrategy}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md shadow-sm transition-colors cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Backtest TIBS Strategy</span>
        </button>
      </div>

      {/* 4 Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">TIBs Bars Formed</div>
          <div className="text-2xl font-bold text-white tabular-nums">{tibs.totalBarsFormed} Bars</div>
          <div className="text-[11px] text-slate-500">From {bars.length} chronological bars</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Information Compression</div>
          <div className="text-2xl font-bold text-cyan-400 tabular-nums">{tibs.avgTicksPerBar}x</div>
          <div className="text-[11px] text-slate-500">Avg clock ticks per information bar</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Current Imbalance</div>
          <div className={`text-2xl font-bold tabular-nums ${tibs.currentImbalance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
            {tibs.currentImbalance >= 0 ? `+${tibs.currentImbalance}σ` : `${tibs.currentImbalance}σ`}
          </div>
          <div className="text-[11px] text-slate-500">Threshold: ±1.50σ</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Institutional Flow Alert</div>
          <div className={`text-lg font-bold ${
            tibs.institutionalAccumulationAlert
              ? 'text-emerald-400'
              : tibs.institutionalDistributionAlert
              ? 'text-rose-400'
              : 'text-slate-400'
          }`}>
            {tibs.institutionalAccumulationAlert
              ? 'ACCUMULATION'
              : tibs.institutionalDistributionAlert
              ? 'DISTRIBUTION'
              : 'EQUILIBRIUM'}
          </div>
          <div className="text-[11px] text-slate-500">Based on order imbalance</div>
        </div>
      </div>

      {/* SVG Order Flow Imbalance Trajectory */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 space-y-3 font-mono">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold text-slate-200">Standardized Tick Imbalance Trajectory (Latest 120 Bars)</span>
          <div className="flex items-center gap-4 text-[11px] text-slate-400">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-cyan-400"></span>
              <span>Tick Imbalance</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-emerald-500"></span>
              <span>Accumulation (+1.5σ)</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-rose-500"></span>
              <span>Distribution (-1.5σ)</span>
            </span>
          </div>
        </div>

        <div className="h-44 w-full bg-slate-950/80 border border-slate-800/80 rounded p-2">
          {(() => {
            const series = tibs.imbalanceSeries.slice(-120);
            if (series.length < 2) return null;
            const vals = series.map((s) => s.imbalance);
            const minV = -3.0;
            const maxV = 3.0;
            const range = maxV - minV;
            const h = 150;
            const getY = (val: number) => h - ((val - minV) / range) * h + 10;

            const path = series.map((s, idx) => `${idx * (100 / (series.length - 1))}%,${getY(s.imbalance)}`).join(' ');
            const zeroY = getY(0);
            const upperY = getY(1.5);
            const lowerY = getY(-1.5);

            return (
              <svg className="w-full h-full overflow-visible" viewBox={`0 0 ${series.length * 8} 170`} preserveAspectRatio="none">
                {/* Upper Threshold +1.5σ */}
                <line x1="0" y1={upperY} x2={series.length * 8} y2={upperY} stroke="#10b981" strokeDasharray="3 3" strokeWidth="1" />
                {/* Zero line */}
                <line x1="0" y1={zeroY} x2={series.length * 8} y2={zeroY} stroke="#475569" strokeDasharray="2 2" strokeWidth="1" />
                {/* Lower Threshold -1.5σ */}
                <line x1="0" y1={lowerY} x2={series.length * 8} y2={lowerY} stroke="#ef4444" strokeDasharray="3 3" strokeWidth="1" />

                {/* Imbalance Line */}
                <polyline
                  points={series.map((s, idx) => `${idx * 8},${getY(s.imbalance)}`).join(' ')}
                  fill="none"
                  stroke="#00e5ff"
                  strokeWidth="2"
                />
              </svg>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
