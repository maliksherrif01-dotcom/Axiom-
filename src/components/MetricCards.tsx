/**
 * Axiom Quant AI - High-Density Quantitative Metrics Grid
 * Strictly enforces tabular figures (tabular-nums) and zero-pill discipline.
 */

import React from 'react';
import { BacktestMetrics } from '../types/quant';

interface MetricCardsProps {
  metrics: BacktestMetrics;
  benchmarkSymbol: string;
}

export const MetricCards: React.FC<MetricCardsProps> = ({ metrics, benchmarkSymbol }) => {
  const isSharpeGood = metrics.sharpeRatio >= 1.5;
  const isReturnPositive = metrics.totalReturnPercent >= 0;
  const isAlphaPositive = metrics.alphaAnnualized >= 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
      {/* 1. Sharpe Ratio */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Sharpe Ratio (Ann.)</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-xl font-bold font-mono tabular-nums ${isSharpeGood ? 'text-cyan-400' : 'text-slate-200'}`}>
            {metrics.sharpeRatio.toFixed(2)}
          </span>
          <span className="text-[11px] text-slate-500 font-mono">Rf 4.0%</span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
          <span>Sortino: <strong className="font-mono text-slate-200 font-semibold">{metrics.sortinoRatio.toFixed(2)}</strong></span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>Calmar: <strong className="font-mono text-slate-200 font-semibold">{metrics.calmarRatio.toFixed(2)}</strong></span>
        </div>
      </div>

      {/* 2. Total Return vs Benchmark */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Strategy Total Return</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-xl font-bold font-mono tabular-nums ${isReturnPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
            {isReturnPositive ? '+' : ''}{metrics.totalReturnPercent.toFixed(1)}%
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            CAGR: {metrics.cagr.toFixed(1)}%
          </span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400">
          <span>{benchmarkSymbol}: </span>
          <span className="font-mono text-slate-300">
            {metrics.benchmarkTotalReturn >= 0 ? '+' : ''}{metrics.benchmarkTotalReturn.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* 3. Max Drawdown */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Max Drawdown (MDD)</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums text-rose-400">
            {metrics.maxDrawdownPercent.toFixed(1)}%
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            -${metrics.maxDrawdownDollar.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
          <span>Peak Recovery: <strong className="font-mono text-slate-200 font-semibold">{metrics.maxDrawdownDays}d</strong></span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>Bench DD: <strong className="font-mono text-slate-300">{metrics.benchmarkMaxDrawdown.toFixed(1)}%</strong></span>
        </div>
      </div>

      {/* 4. Win Rate & Profit Factor */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Win Rate / Profit Factor</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums text-slate-100">
            {metrics.winRatePercent.toFixed(1)}%
          </span>
          <span className="text-[11px] text-cyan-400 font-mono font-semibold">
            PF {metrics.profitFactor.toFixed(2)}
          </span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
          <span>Wins: <strong className="font-mono text-emerald-400 font-semibold">{metrics.winningTrades}</strong></span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>Losses: <strong className="font-mono text-rose-400 font-semibold">{metrics.losingTrades}</strong></span>
        </div>
      </div>

      {/* 5. Alpha & Beta */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Jensen's Alpha & Beta</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className={`text-xl font-bold font-mono tabular-nums ${isAlphaPositive ? 'text-emerald-400' : 'text-slate-300'}`}>
            α {isAlphaPositive ? '+' : ''}{metrics.alphaAnnualized.toFixed(1)}%
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            β {metrics.beta.toFixed(2)}
          </span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
          <span>Info Ratio: <strong className="font-mono text-slate-200 font-semibold">{metrics.informationRatio.toFixed(2)}</strong></span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>Vol: <strong className="font-mono text-slate-300">{metrics.annualizedVolatility.toFixed(1)}%</strong></span>
        </div>
      </div>

      {/* 6. Execution & Friction */}
      <div className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="text-[11px] font-medium text-slate-400">Trades & Friction Drag</div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-xl font-bold font-mono tabular-nums text-slate-100">
            {metrics.totalTrades}
          </span>
          <span className="text-[11px] text-slate-400 font-mono">
            {metrics.timeInMarketPercent.toFixed(0)}% in market
          </span>
        </div>
        <div className="mt-1.5 text-[11px] text-slate-400 flex items-center gap-1.5">
          <span>Fee+Slip: <strong className="font-mono text-rose-300 font-semibold">${(metrics.totalCommissions + metrics.totalSlippage).toFixed(0)}</strong></span>
          <span aria-hidden="true" className="text-slate-600">·</span>
          <span>Expect: <strong className="font-mono text-slate-200">{metrics.expectancyPercent >= 0 ? '+' : ''}{metrics.expectancyPercent.toFixed(2)}%</strong></span>
        </div>
      </div>
    </div>
  );
};
