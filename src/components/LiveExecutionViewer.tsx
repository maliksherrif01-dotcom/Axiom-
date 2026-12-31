/**
 * Axiom Quant AI - Live Execution & Order Management (OMS)
 * Integrates live MT5 Desktop Pipeline telemetry (active positions, floating PnL,
 * execution blotter) with an autonomous Auto-Trade engine driven by the
 * optimized portfolio & multi-metric consensus orchestrator.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
  BacktestResult,
} from '../types/quant';
import { runPortfolioOrchestrator } from '../lib/portfolioOrchestrator';
import { evaluateHFTEntryGate } from '../lib/hftEntryEngine';
import {
  getLearningState,
  recordOutcomeAndLearn,
  learnFromBacktest,
  resetLearningState,
  MetaLearningState,
  ModelModuleKey,
} from '../lib/selfLearningEngine';
import {
  Activity,
  Power,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Send,
  Radio,
  TrendingUp,
  TrendingDown,
  Sliders,
} from 'lucide-react';

interface LiveExecutionViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  strategy: TradingStrategy;
  parameters: BacktestParameters;
  activeBacktestResult: BacktestResult | null;
}

interface MT5Position {
  ticket: number;
  symbol: string;
  type: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  currentPrice: number;
  profit: number;
  magic: number;
}

interface MT5SignalRecord {
  id: string;
  timestamp: string;
  symbol: string;
  action: 'BUY' | 'SELL' | 'CLOSE_ALL';
  volumeLots: number;
  stopLossPips?: number;
  takeProfitPips?: number;
  magicNumber: number;
  strategyName: string;
  mode: 'DEMO' | 'LIVE';
  status: 'PENDING' | 'EXECUTED' | 'REJECTED';
  ticket?: number;
  fillPrice?: number;
  note?: string;
}

interface MT5StatusData {
  connected: boolean;
  lastHeartbeat: string | null;
  terminalInfo: {
    broker: string;
    server: string;
    accountLogin: number;
    accountMode: 'DEMO' | 'LIVE';
    balance: number;
    equity: number;
    margin: number;
    freeMargin: number;
    leverage: number;
    currency: string;
  } | null;
  positions: MT5Position[];
  signals: MT5SignalRecord[];
}

export const LiveExecutionViewer: React.FC<LiveExecutionViewerProps> = ({
  symbol,
  bars,
  strategy,
  parameters,
  activeBacktestResult,
}) => {
  const [mt5Status, setMt5Status] = useState<MT5StatusData | null>(null);
  const [autoTradeEnabled, setAutoTradeEnabled] = useState<boolean>(false);
  const [executionMode, setExecutionMode] = useState<'DEMO' | 'LIVE'>('DEMO');
  const [minConviction, setMinConviction] = useState<number>(20);
  const [maxOpenPositions, setMaxOpenPositions] = useState<number>(3);
  const [dailyLossLimit, setDailyLossLimit] = useState<number>(1500);
  const [autoTradeLog, setAutoTradeLog] = useState<{ time: string; message: string; type: 'INFO' | 'ORDER' | 'GUARD' }[]>([]);
  const [learningState, setLearningState] = useState<MetaLearningState>(() => getLearningState());
  const lastAutoDispatchRef = useRef<number>(0);

  // Compute live optimized strategy consensus & 6-stage HFT Entry Gate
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

  const handleRecordOutcome = (realizedR: number) => {
    const dir = orchestrator.masterSignal.convictionScore >= 0 ? 'BUY' : 'SELL';
    const next = recordOutcomeAndLearn({
      source: 'OPERATOR_FEEDBACK',
      symbol,
      direction: dir,
      realizedR,
      moduleSignals: currentModuleSignals,
    });
    setLearningState(next);
    appendLog(
      `Meta-Learning Gen #${next.generation}: Updated all 6 model weights from ${dir} ${symbol} (${realizedR >= 0 ? '+' : ''}${realizedR.toFixed(1)}R).`,
      'INFO'
    );
  };

  const handleHarvestBacktest = () => {
    if (!activeBacktestResult) return;
    const next = learnFromBacktest(activeBacktestResult, symbol, currentModuleSignals);
    setLearningState(next);
    appendLog(`Meta-Learning Gen #${next.generation}: Harvested backtest trade outcomes to recalibrate model weights.`, 'INFO');
  };

  const hftGate = useMemo(() => evaluateHFTEntryGate(bars, symbol), [bars, symbol]);

  const { masterSignal } = orchestrator;

  const fetchMt5Status = useCallback(async () => {
    try {
      const res = await fetch('/api/mt5/status');
      if (res.ok) {
        const data = await res.json();
        setMt5Status(data);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    fetchMt5Status();
    const timer = setInterval(fetchMt5Status, 2500);
    return () => clearInterval(timer);
  }, [fetchMt5Status]);

  const floatingPnl = useMemo(() => {
    if (!mt5Status?.positions?.length) return 0;
    return mt5Status.positions.reduce((sum, p) => sum + p.profit, 0);
  }, [mt5Status]);

  const appendLog = useCallback((message: string, type: 'INFO' | 'ORDER' | 'GUARD') => {
    setAutoTradeLog((prev) => [
      { time: new Date().toLocaleTimeString(), message, type },
      ...prev.slice(0, 29),
    ]);
  }, []);

  const dispatchOrder = useCallback(
    async (action: 'BUY' | 'SELL' | 'CLOSE_ALL', targetSymbol: string, lots: number, notePrefix: string) => {
      try {
        const res = await fetch('/api/mt5/signal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: targetSymbol,
            action,
            volumeLots: lots,
            stopLossPips: masterSignal.stopLossPips,
            takeProfitPips: masterSignal.takeProfitPips,
            magicNumber: 202601,
            strategyName: `${notePrefix}: ${strategy.name}`,
            mode: executionMode,
          }),
        });
        if (res.ok) {
          appendLog(
            `Dispatched ${action} ${targetSymbol} (${lots} lots, SL ${masterSignal.stopLossPips}p / TP ${masterSignal.takeProfitPips}p) [${executionMode}]`,
            'ORDER'
          );
          await fetchMt5Status();
        }
      } catch {
        appendLog(`Failed to dispatch ${action} ${targetSymbol} to MT5 Bridge.`, 'GUARD');
      }
    },
    [executionMode, fetchMt5Status, masterSignal.stopLossPips, masterSignal.takeProfitPips, strategy.name, appendLog]
  );

  // Autonomous Auto-Trade Evaluation Loop
  useEffect(() => {
    if (!autoTradeEnabled) return;

    const evaluateAndTrade = () => {
      const now = Date.now();
      // 15-second cooldown between autonomous dispatches
      if (now - lastAutoDispatchRef.current < 15_000) return;

      // Guardrail 1: Daily Loss Kill-Switch
      if (floatingPnl <= -Math.abs(dailyLossLimit)) {
        appendLog(
          `KILL-SWITCH TRIGGERED: Floating PnL ($${floatingPnl.toFixed(2)}) breached -$${dailyLossLimit}. Auto-Trade disarmed.`,
          'GUARD'
        );
        setAutoTradeEnabled(false);
        return;
      }

      // Guardrail 2: Max Open Positions
      const openCount = mt5Status?.positions?.length ?? 0;
      if (openCount >= maxOpenPositions) {
        appendLog(
          `Position cap reached (${openCount}/${maxOpenPositions}). Holding new entries.`,
          'INFO'
        );
        lastAutoDispatchRef.current = now;
        return;
      }

      // Guardrail 3: HFT Institutional Entry Gate
      if (!hftGate.authorized) {
        appendLog(
          `HFT GATE HOLD (${hftGate.passedGates}/${hftGate.totalGates} gates, Alpha/Cost ${hftGate.alphaToCostRatio}x). Waiting for institutional microstructure alignment.`,
          'INFO'
        );
        lastAutoDispatchRef.current = now;
        return;
      }

      // Guardrail 4: Conviction Threshold
      const absConviction = Math.abs(masterSignal.convictionScore);
      if (absConviction < minConviction || masterSignal.action === 'NEUTRAL') {
        appendLog(
          `Signal conviction (${masterSignal.convictionScore}) below threshold (${minConviction}). Monitoring...`,
          'INFO'
        );
        lastAutoDispatchRef.current = now;
        return;
      }

      const mt5Action = masterSignal.convictionScore > 0 ? 'BUY' : 'SELL';
      lastAutoDispatchRef.current = now;
      dispatchOrder(mt5Action, symbol, masterSignal.recommendedLots, `HFT-${hftGate.executionStyle}`);
    };

    evaluateAndTrade();
    const interval = setInterval(evaluateAndTrade, 5000);
    return () => clearInterval(interval);
  }, [
    autoTradeEnabled,
    floatingPnl,
    dailyLossLimit,
    mt5Status?.positions?.length,
    maxOpenPositions,
    masterSignal,
    minConviction,
    symbol,
    dispatchOrder,
    appendLog,
  ]);

  const handleToggleAutoTrade = () => {
    const next = !autoTradeEnabled;
    setAutoTradeEnabled(next);
    appendLog(
      next
        ? `Auto-Trade ARMED (${executionMode}) for ${symbol} — Strategy: ${strategy.name} (Min Conviction: ${minConviction}).`
        : 'Auto-Trade DISARMED by operator.',
      next ? 'INFO' : 'GUARD'
    );
  };

  const isConnected = Boolean(mt5Status?.connected);
  const currency = mt5Status?.terminalInfo?.currency || 'USD';

  return (
    <div className="space-y-6">
      {/* Top OMS Header & Auto-Trade Toggle */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Activity className="w-4 h-4 text-emerald-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Live Execution &amp; Order Management (OMS)
            </h2>
            <span
              className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                isConnected
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
              }`}
            >
              {isConnected ? 'MT5 LIVE FEED' : 'MT5 STANDBY'}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Active Strategy: <strong className="text-white">{strategy.name}</strong> · Consensus:{' '}
            <strong className={masterSignal.convictionScore >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
              {masterSignal.action.replace('_', ' ')} ({masterSignal.convictionScore > 0 ? '+' : ''}{masterSignal.convictionScore})
            </strong>
          </p>
        </div>

        {/* Auto-Trade Master Switch */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1 text-[10px] font-mono">
            <button
              onClick={() => setExecutionMode('DEMO')}
              className={`px-2.5 py-1.5 rounded border cursor-pointer ${
                executionMode === 'DEMO'
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                  : 'bg-slate-950 text-slate-400 border-slate-800'
              }`}
            >
              DEMO
            </button>
            <button
              onClick={() => setExecutionMode('LIVE')}
              className={`px-2.5 py-1.5 rounded border cursor-pointer ${
                executionMode === 'LIVE'
                  ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold'
                  : 'bg-slate-950 text-slate-400 border-slate-800'
              }`}
            >
              LIVE
            </button>
          </div>

          <button
            onClick={handleToggleAutoTrade}
            className={`flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-lg border transition-all cursor-pointer ${
              autoTradeEnabled
                ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/20'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            <span>Auto-Trade: {autoTradeEnabled ? 'ON (ARMED)' : 'OFF'}</span>
          </button>
        </div>
      </div>

      {/* Live PnL & Account Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono">
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Floating PnL</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              floatingPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {floatingPnl >= 0 ? '+' : '-'}${Math.abs(floatingPnl).toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500">{mt5Status?.positions?.length ?? 0} active position(s)</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Account Equity</div>
          <div className="mt-1 text-lg font-bold text-white tabular-nums">
            {mt5Status?.terminalInfo ? `${mt5Status.terminalInfo.equity.toLocaleString()} ${currency}` : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            Balance: {mt5Status?.terminalInfo ? mt5Status.terminalInfo.balance.toLocaleString() : '—'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Free Margin</div>
          <div className="mt-1 text-lg font-bold text-cyan-400 tabular-nums">
            {mt5Status?.terminalInfo ? `${mt5Status.terminalInfo.freeMargin.toLocaleString()} ${currency}` : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            Used: {mt5Status?.terminalInfo ? mt5Status.terminalInfo.margin.toLocaleString() : '—'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Pending / Executed</div>
          <div className="mt-1 text-lg font-bold text-amber-400 tabular-nums">
            {mt5Status?.signals?.filter((s) => s.status === 'PENDING').length ?? 0} /{' '}
            {mt5Status?.signals?.filter((s) => s.status === 'EXECUTED').length ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">MT5 Bridge Queue</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Auto-Trade Status</div>
          <div className={`mt-1 text-sm font-bold ${autoTradeEnabled ? 'text-emerald-400' : 'text-slate-400'}`}>
            {autoTradeEnabled ? 'MONITORING & TRADING' : 'MANUAL ONLY'}
          </div>
          <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
            <Radio className={`w-3 h-3 ${autoTradeEnabled ? 'text-emerald-400 animate-pulse' : 'text-slate-600'}`} />
            <span>Kill-switch: -${dailyLossLimit}</span>
          </div>
        </div>
      </div>

      {/* Auto-Trade Guardrails Config Bar */}
      <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
        <div className="flex items-center gap-2 text-slate-300">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          <span className="font-bold uppercase">Auto-Trade Risk Guardrails:</span>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2">
            <span className="text-slate-400">Min Conviction:</span>
            <input
              type="number"
              min="5"
              max="90"
              value={minConviction}
              onChange={(e) => setMinConviction(Number(e.target.value))}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-slate-400">Max Positions:</span>
            <input
              type="number"
              min="1"
              max="10"
              value={maxOpenPositions}
              onChange={(e) => setMaxOpenPositions(Number(e.target.value))}
              className="w-16 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
            />
          </label>
          <label className="flex items-center gap-2">
            <span className="text-slate-400">Daily Loss Kill-Switch ($):</span>
            <input
              type="number"
              step="100"
              min="100"
              value={dailyLossLimit}
              onChange={(e) => setDailyLossLimit(Number(e.target.value))}
              className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
            />
          </label>
        </div>
      </div>

      {/* 6-Stage High-Frequency Institutional Entry Gate Panel */}
      <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              HFT Institutional Entry Pipeline ({hftGate.passedGates}/{hftGate.totalGates} Gates Passed)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                hftGate.authorized
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
              }`}
            >
              {hftGate.authorized ? `AUTHORIZED (${hftGate.side})` : 'ENTRY BLOCKED'}
            </span>
          </div>
          <div className="flex items-center gap-4 text-xs font-mono">
            <span className="text-slate-400">
              Execution Style: <strong className="text-cyan-400">{hftGate.executionStyle}</strong>
            </span>
            <span className="text-slate-400">
              Alpha/Cost: <strong className="text-white tabular-nums">{hftGate.alphaToCostRatio.toFixed(2)}x</strong>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 font-mono text-xs">
          {hftGate.gates.map((g) => (
            <div
              key={g.id}
              className={`p-2.5 rounded-lg border flex items-start justify-between gap-2 ${
                g.passed
                  ? 'bg-emerald-950/15 border-emerald-500/25'
                  : 'bg-rose-950/15 border-rose-500/25'
              }`}
            >
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-1.5">
                  {g.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  )}
                  <span className="font-bold text-white truncate">{g.name}</span>
                </div>
                <div className="text-[10px] text-slate-400 font-sans">{g.note}</div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-bold tabular-nums ${g.passed ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {g.valueLabel}
                </div>
                <div className="text-[10px] text-slate-500 tabular-nums">{g.thresholdLabel}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Self-Improving Meta-Learning Engine Panel */}
      <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-cyan-400 font-mono">
              Online Self-Improving Meta-Learning Engine (Gen #{learningState.generation})
            </span>
            <span className="text-[10px] font-mono text-slate-500">
              Multiplicative Weights + Bayesian Posteriors (Persisted)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <button
              onClick={() => handleRecordOutcome(1.5)}
              className="px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded cursor-pointer"
            >
              Learn: Win (+1.5R)
            </button>
            <button
              onClick={() => handleRecordOutcome(-1.0)}
              className="px-2.5 py-1 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 rounded cursor-pointer"
            >
              Learn: Loss (-1.0R)
            </button>
            <button
              onClick={handleHarvestBacktest}
              className="px-2.5 py-1 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
            >
              Harvest Backtest
            </button>
            <button
              onClick={() => setLearningState(resetLearningState())}
              className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 font-mono text-xs">
          {(Object.values(learningState.modules)).map((mod) => {
            const winRate = (mod.alpha / (mod.alpha + mod.beta)) * 100;
            return (
              <div key={mod.key} className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 space-y-1">
                <div className="text-[10px] text-slate-400 truncate">{mod.label}</div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-bold text-white tabular-nums">{(mod.weight * 100).toFixed(1)}%</span>
                  {mod.lastDeltaPct !== 0 && (
                    <span className={`text-[10px] tabular-nums ${mod.lastDeltaPct > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {mod.lastDeltaPct > 0 ? '+' : ''}{mod.lastDeltaPct.toFixed(1)}%
                    </span>
                  )}
                </div>
                <div className="w-full bg-slate-800 h-1 rounded-full overflow-hidden">
                  <div className="bg-cyan-400 h-full" style={{ width: `${Math.min(100, mod.weight * 250)}%` }} />
                </div>
                <div className="text-[10px] text-slate-500 tabular-nums">
                  Post. Win: {winRate.toFixed(0)}% ({mod.totalEvaluations} evals)
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Split: Active Positions & Execution Blotter (Left) + Auto-Trade Log (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-6">
          {/* Active Open Positions Table */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
            <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                Active MT5 Open Positions ({mt5Status?.positions?.length ?? 0})
              </span>
              <button
                onClick={() => dispatchOrder('CLOSE_ALL', symbol, masterSignal.recommendedLots, 'Manual')}
                className="px-2.5 py-1 text-[10px] font-mono font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 rounded cursor-pointer"
              >
                FLATTEN ALL ({symbol})
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono text-left">
                <thead className="bg-slate-950 text-[10px] text-slate-400 uppercase border-b border-slate-800">
                  <tr>
                    <th className="py-2 px-3">Ticket</th>
                    <th className="py-2 px-3">Symbol</th>
                    <th className="py-2 px-3">Side</th>
                    <th className="py-2 px-3 text-right">Lots</th>
                    <th className="py-2 px-3 text-right">Open</th>
                    <th className="py-2 px-3 text-right">Current</th>
                    <th className="py-2 px-3 text-right">Live PnL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {mt5Status?.positions && mt5Status.positions.length > 0 ? (
                    mt5Status.positions.map((pos) => (
                      <tr key={pos.ticket} className="hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-400">#{pos.ticket}</td>
                        <td className="py-2 px-3 text-white font-bold">{pos.symbol}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              pos.type === 'BUY' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {pos.type}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-slate-200">{pos.volume.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-slate-300">{pos.openPrice.toFixed(5)}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-white">{pos.currentPrice.toFixed(5)}</td>
                        <td
                          className={`py-2 px-3 text-right font-bold tabular-nums ${
                            pos.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {pos.profit >= 0 ? '+' : ''}{pos.profit.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500">
                        No active open positions reported by MT5 Desktop Terminal.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Order & Execution Blotter */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
            <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                Live Execution Blotter ({mt5Status?.signals?.length ?? 0})
              </span>
              <button onClick={fetchMt5Status} className="text-slate-400 hover:text-white cursor-pointer">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs font-mono text-left">
                <thead className="bg-slate-950 text-[10px] text-slate-400 uppercase border-b border-slate-800">
                  <tr>
                    <th className="py-2 px-3">Time</th>
                    <th className="py-2 px-3">Order</th>
                    <th className="py-2 px-3">Strategy</th>
                    <th className="py-2 px-3 text-right">Lots</th>
                    <th className="py-2 px-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {mt5Status?.signals && mt5Status.signals.length > 0 ? (
                    mt5Status.signals.map((sig) => (
                      <tr key={sig.id} className="hover:bg-slate-800/40">
                        <td className="py-2 px-3 text-slate-400">{new Date(sig.timestamp).toLocaleTimeString()}</td>
                        <td className="py-2 px-3 font-bold text-white">
                          <span className={sig.action === 'BUY' ? 'text-emerald-400' : sig.action === 'SELL' ? 'text-rose-400' : 'text-amber-400'}>
                            {sig.action}
                          </span>{' '}
                          {sig.symbol}
                        </td>
                        <td className="py-2 px-3 text-slate-300 truncate max-w-[180px]">{sig.strategyName}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-slate-200">{sig.volumeLots}</td>
                        <td className="py-2 px-3 text-right">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              sig.status === 'EXECUTED'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : sig.status === 'REJECTED'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {sig.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        No orders in the execution blotter yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Auto-Trade Decision Feed */}
        <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-slate-900/40 flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-cyan-400 font-mono">
              Auto-Trade Engine Log
            </span>
            <span className="text-[10px] font-mono text-slate-500">5s eval cycle</span>
          </div>
          <div className="p-3 space-y-2 flex-1 max-h-[420px] overflow-y-auto font-mono text-[11px]">
            {autoTradeLog.length > 0 ? (
              autoTradeLog.map((entry, idx) => (
                <div
                  key={idx}
                  className={`p-2.5 rounded-lg border ${
                    entry.type === 'ORDER'
                      ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                      : entry.type === 'GUARD'
                      ? 'bg-rose-950/30 border-rose-500/30 text-rose-300'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300'
                  }`}
                >
                  <div className="text-[10px] text-slate-500">{entry.time}</div>
                  <div className="mt-0.5 leading-relaxed">{entry.message}</div>
                </div>
              ))
            ) : (
              <div className="py-10 text-center text-slate-500">
                Enable <strong className="text-emerald-400">Auto-Trade</strong> above to begin autonomous signal evaluation and MT5 order execution.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
