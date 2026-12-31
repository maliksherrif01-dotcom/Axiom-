/**
 * Axiom Quant AI - Prominent Terminal Performance Summary Panel
 * Displays Total PnL, Win Rate, and Maximum Consecutive Losses at the top of the terminal view.
 */

import React, { useMemo } from 'react';
import { BacktestResult, BacktestParameters } from '../types/quant';
import { TrendingUp, TrendingDown, Target, AlertTriangle, Activity } from 'lucide-react';

interface TerminalSummaryPanelProps {
  symbol: string;
  strategyName: string;
  parameters: BacktestParameters;
  backtestResult: BacktestResult | null;
}

export const TerminalSummaryPanel: React.FC<TerminalSummaryPanelProps> = ({
  symbol,
  strategyName,
  parameters,
  backtestResult,
}) => {
  const stats = useMemo(() => {
    if (!backtestResult) {
      return {
        totalPnlDollar: 0,
        totalReturnPct: 0,
        winRatePct: 0,
        winningTrades: 0,
        losingTrades: 0,
        totalTrades: 0,
        maxConsecutiveLosses: 0,
        sharpeRatio: 0,
        profitFactor: 0,
      };
    }

    const trades = backtestResult.trades || [];
    const equityCurve = backtestResult.equityCurve || [];
    const finalEquity =
      equityCurve.length > 0
        ? equityCurve[equityCurve.length - 1].portfolioValue
        : parameters.initialCapital;
    const totalPnlDollar = finalEquity - parameters.initialCapital;

    let maxConsecLosses = 0;
    let currentLossStreak = 0;
    let winningTrades = 0;
    let losingTrades = 0;

    for (const t of trades) {
      const pnl = t.pnl ?? 0;
      if (pnl > 0) {
        winningTrades += 1;
        currentLossStreak = 0;
      } else {
        losingTrades += 1;
        currentLossStreak += 1;
        if (currentLossStreak > maxConsecLosses) {
          maxConsecLosses = currentLossStreak;
        }
      }
    }

    return {
      totalPnlDollar,
      totalReturnPct: backtestResult.metrics.totalReturnPercent ?? 0,
      winRatePct: backtestResult.metrics.winRatePercent ?? 0,
      winningTrades,
      losingTrades,
      totalTrades: trades.length,
      maxConsecutiveLosses: maxConsecLosses,
      sharpeRatio: backtestResult.metrics.sharpeRatio ?? 0,
      profitFactor: backtestResult.metrics.profitFactor ?? 0,
    };
  }, [backtestResult, parameters.initialCapital]);

  const isPositivePnl = stats.totalPnlDollar >= 0;

  return (
    <section
      aria-label="Performance Summary Dashboard"
      className="p-4 sm:p-5 rounded-xl bg-slate-900/80 border border-slate-800 shadow-lg space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200 font-mono">
            Performance Summary · {symbol}
          </h2>
        </div>
        <span className="text-[11px] font-mono text-slate-400 truncate max-w-md">
          {strategyName}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        {/* 1. Total PnL */}
        <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800/90 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Total PnL
            </span>
            {isPositivePnl ? (
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            ) : (
              <TrendingDown className="w-4 h-4 text-rose-400" />
            )}
          </div>
          <div className="flex items-baseline gap-2.5 font-mono">
            <span
              className={`text-2xl sm:text-3xl font-bold tabular-nums tracking-tight ${
                isPositivePnl ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {isPositivePnl ? '+' : '-'}$
              {Math.abs(stats.totalPnlDollar).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
            <span
              className={`text-xs font-semibold tabular-nums ${
                isPositivePnl ? 'text-emerald-400/90' : 'text-rose-400/90'
              }`}
            >
              ({isPositivePnl ? '+' : ''}
              {stats.totalReturnPct.toFixed(2)}%)
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Initial Capital: ${parameters.initialCapital.toLocaleString()} · Sharpe{' '}
            <span className="text-slate-300">{stats.sharpeRatio.toFixed(2)}</span>
          </div>
        </div>

        {/* 2. Win Rate */}
        <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800/90 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Win Rate
            </span>
            <Target className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="flex items-baseline gap-2.5 font-mono">
            <span className="text-2xl sm:text-3xl font-bold tabular-nums tracking-tight text-cyan-300">
              {stats.winRatePct.toFixed(1)}%
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              ({stats.winningTrades}W / {stats.losingTrades}L)
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            {stats.totalTrades} Total Trades · Profit Factor{' '}
            <span className="text-slate-300">
              {Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '—'}
            </span>
          </div>
        </div>

        {/* 3. Maximum Consecutive Losses */}
        <div className="p-4 rounded-xl bg-slate-950/90 border border-slate-800/90 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Max Consecutive Losses
            </span>
            <AlertTriangle
              className={`w-4 h-4 ${
                stats.maxConsecutiveLosses >= 5
                  ? 'text-rose-400'
                  : stats.maxConsecutiveLosses >= 3
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2.5 font-mono">
            <span
              className={`text-2xl sm:text-3xl font-bold tabular-nums tracking-tight ${
                stats.maxConsecutiveLosses >= 5
                  ? 'text-rose-400'
                  : stats.maxConsecutiveLosses >= 3
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
            >
              {stats.maxConsecutiveLosses}
            </span>
            <span className="text-xs text-slate-400">
              {stats.maxConsecutiveLosses === 1 ? 'trade streak' : 'trades in a row'}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            {stats.maxConsecutiveLosses >= 5
              ? 'Elevated drawdown streak risk'
              : stats.maxConsecutiveLosses >= 3
              ? 'Moderate streak variance'
              : 'Contained losing streak profile'}
          </div>
        </div>
      </div>
    </section>
  );
};
