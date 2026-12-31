/**
 * Axiom Quant AI - Strategy Portfolio Optimizer, Market Regime Heatmap
 * & Unified Multi-Metric Trade Orchestrator UI.
 */

import React, { useState, useMemo } from 'react';
import {
  OHLCVBar,
  BacktestParameters,
  BacktestResult,
  TradingStrategy,
} from '../types/quant';
import {
  runPortfolioOrchestrator,
  AllocationMethod,
  MarketRegime,
} from '../lib/portfolioOrchestrator';
import { PortfolioIntelligenceViewer } from './PortfolioIntelligenceViewer';
import { InstitutionalHubViewer } from './InstitutionalHubViewer';
import {
  PieChart,
  Activity,
  Send,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Zap,
  Sparkles,
  ArrowRight,
} from 'lucide-react';

interface PortfolioOrchestratorViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
  activeBacktestResult: BacktestResult | null;
  onSelectStrategy: (strategy: TradingStrategy) => void;
}

const REGIME_LABELS: Record<MarketRegime, { label: string; color: string; bg: string }> = {
  TRENDING_BULL: { label: 'Trending Bull', color: 'text-emerald-400', bg: 'bg-emerald-500' },
  TRENDING_BEAR: { label: 'Trending Bear', color: 'text-rose-400', bg: 'bg-rose-500' },
  MEAN_REVERTING_CALM: { label: 'Mean-Rev Calm', color: 'text-cyan-400', bg: 'bg-cyan-500' },
  HIGH_VOL_SHOCK: { label: 'High-Vol Shock', color: 'text-amber-400', bg: 'bg-amber-500' },
};

export const PortfolioOrchestratorViewer: React.FC<PortfolioOrchestratorViewerProps> = ({
  symbol,
  bars,
  parameters,
  activeBacktestResult,
  onSelectStrategy,
}) => {
  const [allocationMethod, setAllocationMethod] = useState<AllocationMethod>('MAX_SHARPE');
  const [dispatchStatus, setDispatchStatus] = useState<string | null>(null);
  const [isDispatching, setIsDispatching] = useState<boolean>(false);

  const report = useMemo(
    () => runPortfolioOrchestrator(bars, symbol, parameters, allocationMethod, activeBacktestResult),
    [bars, symbol, parameters, allocationMethod, activeBacktestResult]
  );

  const { masterSignal, portfolioMetrics, items, regimeTimeline, currentRegime } = report;

  const optimizationSuggestions = useMemo(() => {
    const suggestions: Array<{
      id: string;
      title: string;
      rationale: string;
      impactBadge: string;
      actionLabel: string;
      onApply: () => void;
    }> = [];

    const sortedBySharpe = [...items].sort((a, b) => b.sharpeRatio - a.sharpeRatio);
    const topStrat = sortedBySharpe[0];
    const maxWeightItem = [...items].sort((a, b) => b.weight - a.weight)[0];

    if (currentRegime === 'HIGH_VOL_SHOCK' && allocationMethod !== 'RISK_PARITY') {
      suggestions.push({
        id: 'sug-risk-parity',
        title: 'Switch to Risk Parity for High-Volatility Regime',
        rationale:
          'Current market regime is High-Vol Shock. Risk Parity equalizes volatility contribution across strategies to reduce tail drawdown.',
        impactBadge: '-Drawdown',
        actionLabel: 'Apply Risk Parity',
        onApply: () => setAllocationMethod('RISK_PARITY'),
      });
    } else if (
      (currentRegime === 'TRENDING_BULL' || currentRegime === 'MEAN_REVERTING_CALM') &&
      allocationMethod !== 'MAX_SHARPE'
    ) {
      suggestions.push({
        id: 'sug-max-sharpe',
        title: 'Optimize for Maximum Sharpe Ratio',
        rationale: `In a ${REGIME_LABELS[currentRegime].label} regime, Max Sharpe tilts capital toward the highest risk-adjusted alpha streams.`,
        impactBadge: '+Sharpe',
        actionLabel: 'Apply Max Sharpe',
        onApply: () => setAllocationMethod('MAX_SHARPE'),
      });
    }

    if (portfolioMetrics.maxDrawdownPercent > 12 && allocationMethod !== 'HALF_KELLY') {
      suggestions.push({
        id: 'sug-half-kelly',
        title: 'Apply Half-Kelly Fractional Sizing',
        rationale: `Combined portfolio drawdown is ${portfolioMetrics.maxDrawdownPercent.toFixed(1)}%. Half-Kelly dampens leverage while preserving ~75% of geometric growth.`,
        impactBadge: 'Capital Protection',
        actionLabel: 'Apply Half-Kelly',
        onApply: () => setAllocationMethod('HALF_KELLY'),
      });
    }

    if (maxWeightItem && maxWeightItem.weight * 100 > 40 && allocationMethod !== 'RISK_PARITY') {
      suggestions.push({
        id: 'sug-diversify',
        title: `Reduce Single-Strategy Concentration (${(maxWeightItem.weight * 100).toFixed(0)}%)`,
        rationale: `"${maxWeightItem.strategy.name}" currently holds ${(maxWeightItem.weight * 100).toFixed(1)}% of portfolio weight. Rebalancing via Risk Parity improves diversification.`,
        impactBadge: 'Diversify',
        actionLabel: 'Rebalance Now',
        onApply: () => setAllocationMethod('RISK_PARITY'),
      });
    }

    if (topStrat) {
      suggestions.push({
        id: 'sug-top-alpha',
        title: `Focus Execution on Top Alpha Leader`,
        rationale: `"${topStrat.strategy.name}" leads the current ${symbol} universe with Sharpe ${topStrat.sharpeRatio.toFixed(2)} and CAGR ${topStrat.cagr.toFixed(1)}%.`,
        impactBadge: 'Top Alpha',
        actionLabel: 'Load Strategy',
        onApply: () => onSelectStrategy(topStrat.strategy),
      });
    }

    return suggestions.slice(0, 3);
  }, [items, currentRegime, allocationMethod, portfolioMetrics.maxDrawdownPercent, symbol, onSelectStrategy]);

  const handleExecuteConsensusOnMT5 = async () => {
    setIsDispatching(true);
    setDispatchStatus(null);
    const mt5Action =
      masterSignal.action === 'STRONG_BUY' || masterSignal.action === 'BUY'
        ? 'BUY'
        : masterSignal.action === 'STRONG_SELL' || masterSignal.action === 'SELL'
        ? 'SELL'
        : null;

    if (!mt5Action) {
      setDispatchStatus('Consensus is NEUTRAL — no directional order queued.');
      setIsDispatching(false);
      return;
    }

    try {
      const res = await fetch('/api/mt5/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          action: mt5Action,
          volumeLots: masterSignal.recommendedLots,
          stopLossPips: masterSignal.stopLossPips,
          takeProfitPips: masterSignal.takeProfitPips,
          magicNumber: 202601,
          strategyName: `Consensus (${allocationMethod})`,
          mode: 'DEMO',
        }),
      });
      if (res.ok) {
        setDispatchStatus(
          `Queued ${mt5Action} ${symbol} (${masterSignal.recommendedLots} lots, SL ${masterSignal.stopLossPips}p / TP ${masterSignal.takeProfitPips}p) to MT5 Bridge.`
        );
      } else {
        setDispatchStatus('Failed to queue order to MT5 Bridge.');
      }
    } catch {
      setDispatchStatus('Network error contacting MT5 Bridge.');
    } finally {
      setIsDispatching(false);
    }
  };

  const recentTimeline = regimeTimeline.slice(-90);

  return (
    <div className="space-y-6">
      {/* 0. Axiom Portfolio Intelligence Engine (Heart of Axiom — Experiments A-E) */}
      <PortfolioIntelligenceViewer
        symbol={symbol}
        bars={bars}
        parameters={parameters}
      />

      {/* 0.5. Institutional Strategy Marketplace, Arbitration & Centralized Risk Engine */}
      <InstitutionalHubViewer
        symbol={symbol}
        bars={bars}
        onDeployStrategy={onSelectStrategy}
      />

      {/* 1. Unified Multi-Metric Trade Orchestrator Banner */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Zap className="w-4 h-4 text-cyan-400" />
              <h2 className="text-lg font-bold text-white tracking-tight">
                Portfolio Optimizer, Regime Heatmap &amp; Multi-Metric Trade Orchestrator
              </h2>
              <span className="text-xs font-mono text-slate-400">[{symbol}]</span>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              Synthesizes live telemetry from the <strong className="text-slate-200">Systematic Edge Model</strong>, <strong className="text-slate-200">TIBS</strong>, <strong className="text-slate-200">TensorLOB</strong>, <strong className="text-slate-200">Market Structure</strong>, and <strong className="text-slate-200">Monte Carlo Risk</strong> to optimize multi-strategy allocations and dispatch consensus trades to MT5.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExecuteConsensusOnMT5}
              disabled={isDispatching}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Execute Consensus on MT5 ({masterSignal.action.replace('_', ' ')})</span>
            </button>
          </div>
        </div>

        {dispatchStatus && (
          <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{dispatchStatus}</span>
          </div>
        )}

        {/* Master Trade Decision & Module Communication Strip */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
          <div className="lg:col-span-4 p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col justify-between space-y-3 font-mono">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-slate-400 uppercase">Master Consensus Signal</span>
              <span className={`text-xs font-bold ${REGIME_LABELS[currentRegime].color}`}>
                {REGIME_LABELS[currentRegime].label}
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <span
                className={`text-2xl font-bold tracking-tight ${
                  masterSignal.action.includes('BUY')
                    ? 'text-emerald-400'
                    : masterSignal.action.includes('SELL')
                    ? 'text-rose-400'
                    : 'text-amber-400'
                }`}
              >
                {masterSignal.action.replace('_', ' ')}
              </span>
              <span className="text-sm font-bold text-cyan-400 tabular-nums">
                Score: {masterSignal.convictionScore > 0 ? '+' : ''}{masterSignal.convictionScore}/100
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px] pt-2 border-t border-slate-800">
              <div>
                <div className="text-slate-500 text-[10px]">SIZE</div>
                <div className="text-white font-bold tabular-nums">{masterSignal.recommendedLots} lots</div>
              </div>
              <div>
                <div className="text-slate-500 text-[10px]">EQUITY</div>
                <div className="text-white font-bold tabular-nums">{masterSignal.recommendedEquityPct}%</div>
              </div>
              <div>
                <div className="text-slate-500 text-[10px]">SL / TP</div>
                <div className="text-slate-300 tabular-nums">
                  {masterSignal.stopLossPips}p / {masterSignal.takeProfitPips}p
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 font-sans leading-relaxed">{masterSignal.rationale}</p>
          </div>

          {/* Cross-Module Metric Communication Table */}
          <div className="lg:col-span-8 rounded-xl bg-slate-950/60 border border-slate-800 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300 flex items-center justify-between">
              <span>Live Cross-Engine Metric Bus</span>
              <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <div className="divide-y divide-slate-800/70 text-xs font-mono">
              {masterSignal.metricContributions.map((c, idx) => (
                <div key={idx} className="px-4 py-2 flex items-center justify-between gap-3">
                  <div className="min-w-[160px]">
                    <div className="text-white font-semibold">{c.module}</div>
                    <div className="text-[10px] text-slate-500">{c.metricName}</div>
                  </div>
                  <div className="text-cyan-300 truncate">{c.valueLabel}</div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        c.signal === 'BULLISH'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : c.signal === 'BEARISH'
                          ? 'bg-rose-500/20 text-rose-300'
                          : c.signal === 'RISK_VETO'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {c.signal}
                    </span>
                    <span className="text-slate-300 w-12 text-right tabular-nums">
                      {c.scoreContribution > 0 ? '+' : ''}{c.scoreContribution}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 1.5. Smart Portfolio Optimization Suggestions */}
      {optimizationSuggestions.length > 0 && (
        <div className="p-5 rounded-xl bg-slate-900/60 border border-cyan-500/30 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                Portfolio Optimization Suggestions
              </h3>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Live recommendations for {symbol} ({REGIME_LABELS[currentRegime].label})
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {optimizationSuggestions.map((sug) => (
              <div
                key={sug.id}
                className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white leading-snug">{sug.title}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shrink-0">
                      {sug.impactBadge}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">{sug.rationale}</p>
                </div>
                <button
                  type="button"
                  onClick={sug.onApply}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded transition-colors cursor-pointer"
                >
                  <span>{sug.actionLabel}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Strategy Portfolio Optimizer */}
      <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <PieChart className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Multi-Strategy Portfolio Optimizer
            </h3>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-mono">
            {(['MAX_SHARPE', 'RISK_PARITY', 'HALF_KELLY'] as AllocationMethod[]).map((method) => (
              <button
                key={method}
                onClick={() => setAllocationMethod(method)}
                className={`px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                  allocationMethod === method
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {method.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {/* Combined Portfolio KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono">
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Portfolio Sharpe</div>
            <div className="text-lg font-bold text-cyan-400 tabular-nums">{portfolioMetrics.sharpeRatio.toFixed(2)}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Portfolio CAGR</div>
            <div className="text-lg font-bold text-emerald-400 tabular-nums">
              {portfolioMetrics.cagr >= 0 ? '+' : ''}{portfolioMetrics.cagr.toFixed(1)}%
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Portfolio Max DD</div>
            <div className="text-lg font-bold text-rose-400 tabular-nums">-{portfolioMetrics.maxDrawdownPercent.toFixed(1)}%</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Annualized Vol</div>
            <div className="text-lg font-bold text-white tabular-nums">{portfolioMetrics.annualizedVol.toFixed(1)}%</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800">
            <div className="text-[10px] text-slate-400 uppercase">Diversification Ratio</div>
            <div className="text-lg font-bold text-amber-400 tabular-nums">{portfolioMetrics.diversificationRatio.toFixed(2)}x</div>
          </div>
        </div>

        {/* Strategy Allocation Table */}
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs font-mono text-left">
            <thead className="bg-slate-950 text-[10px] text-slate-400 uppercase border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Strategy Model</th>
                <th className="py-2.5 px-3 text-right">Optimal Weight</th>
                <th className="py-2.5 px-3 text-right">Sharpe</th>
                <th className="py-2.5 px-3 text-right">CAGR</th>
                <th className="py-2.5 px-3 text-right">Max DD</th>
                <th className="py-2.5 px-3 text-right">Edge Score</th>
                <th className="py-2.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {items.map((it) => (
                <tr key={it.strategy.id} className="hover:bg-slate-800/40">
                  <td className="py-2.5 px-3 text-white font-semibold">{it.strategy.name}</td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-16 bg-slate-800 h-1.5 rounded-full overflow-hidden">
                        <div className="bg-cyan-400 h-full" style={{ width: `${it.weight * 100}%` }} />
                      </div>
                      <span className="text-cyan-300 font-bold tabular-nums w-12">
                        {(it.weight * 100).toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-white">{it.sharpeRatio.toFixed(2)}</td>
                  <td className={`py-2.5 px-3 text-right tabular-nums ${it.cagr >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {it.cagr >= 0 ? '+' : ''}{it.cagr.toFixed(1)}%
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-rose-400">-{it.maxDrawdownPercent.toFixed(1)}%</td>
                  <td className="py-2.5 px-3 text-right tabular-nums text-amber-400">{it.edgeIndex}/100</td>
                  <td className="py-2.5 px-3 text-right">
                    <button
                      onClick={() => onSelectStrategy(it.strategy)}
                      className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[10px] cursor-pointer"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Market Regime Heatmap (Temporal Strip + Strategy x Regime Matrix) */}
      <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-bold text-white uppercase tracking-wider font-mono">
              Market Regime Heatmap (Temporal &amp; Strategy × Regime Alpha Matrix)
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[11px] font-mono">
            {(Object.keys(REGIME_LABELS) as MarketRegime[]).map((r) => (
              <span key={r} className="flex items-center gap-1.5 text-slate-300">
                <span className={`w-2.5 h-2.5 rounded-sm ${REGIME_LABELS[r].bg}`} />
                {REGIME_LABELS[r].label}
              </span>
            ))}
          </div>
        </div>

        {/* Temporal Regime Barcode Strip (Last 90 Bars) */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-mono text-slate-400">
            Historical Regime Timeline (Last {recentTimeline.length} Bars · Active:{' '}
            <strong className={REGIME_LABELS[currentRegime].color}>{REGIME_LABELS[currentRegime].label}</strong>)
          </div>
          <div className="flex w-full h-7 rounded-md overflow-hidden border border-slate-800">
            {recentTimeline.map((pt, idx) => (
              <div
                key={idx}
                title={`${pt.date}: ${REGIME_LABELS[pt.regime].label} (Vol ${pt.volatilityPct}%, Trend ${pt.trendScore}%)`}
                className={`flex-1 ${REGIME_LABELS[pt.regime].bg} opacity-80 hover:opacity-100 transition-opacity`}
              />
            ))}
          </div>
        </div>

        {/* Strategy x Regime Performance Heatmap Matrix (Avg Daily Return in bps) */}
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs font-mono">
            <thead className="bg-slate-950 text-[10px] text-slate-400 uppercase border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3 text-left">Strategy × Regime (Avg Daily Return bps)</th>
                {(Object.keys(REGIME_LABELS) as MarketRegime[]).map((r) => (
                  <th key={r} className={`py-2.5 px-3 text-center ${r === currentRegime ? 'text-white bg-slate-900' : ''}`}>
                    {REGIME_LABELS[r].label} {r === currentRegime ? '★' : ''}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {items.map((it) => (
                <tr key={it.strategy.id}>
                  <td className="py-2.5 px-3 text-slate-200 font-semibold">{it.strategy.name}</td>
                  {(Object.keys(REGIME_LABELS) as MarketRegime[]).map((r) => {
                    const val = it.regimeReturns[r];
                    const intensity = Math.min(0.65, Math.abs(val) / 20);
                    const cellStyle =
                      val > 0
                        ? { backgroundColor: `rgba(16, 185, 129, ${Math.max(0.08, intensity)})` }
                        : val < 0
                        ? { backgroundColor: `rgba(244, 63, 94, ${Math.max(0.08, intensity)})` }
                        : {};
                    return (
                      <td
                        key={r}
                        style={cellStyle}
                        className={`py-2.5 px-3 text-center font-bold tabular-nums ${
                          val > 0 ? 'text-emerald-200' : val < 0 ? 'text-rose-200' : 'text-slate-500'
                        }`}
                      >
                        {val > 0 ? '+' : ''}{val.toFixed(1)} bps
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
