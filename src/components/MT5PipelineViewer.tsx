/**
 * Axiom Quant AI - MetaTrader 5 (MT5) Desktop Terminal Pipeline Workstation
 * Connects the web research platform to a local MT5 Desktop Terminal via
 * REST bridge polling (mt5_bridge.py) and generates compilable MQL5 Expert Advisors.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { TradingStrategy } from '../types/quant';
import { generateMT5PythonBridge, generateMQL5ExpertAdvisor } from '../lib/mt5Exporter';
import {
  Terminal,
  Download,
  Copy,
  Check,
  RefreshCw,
  Send,
  ShieldAlert,
  Activity,
  Code,
  CheckCircle2,
  XCircle,
  Radio,
} from 'lucide-react';
import { MT5DiagnosticDashboard } from './MT5DiagnosticDashboard';

interface MT5PipelineViewerProps {
  symbol: string;
  strategy: TradingStrategy;
}

interface MT5StatusResponse {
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
  positions: {
    ticket: number;
    symbol: string;
    type: 'BUY' | 'SELL';
    volume: number;
    openPrice: number;
    currentPrice: number;
    profit: number;
    magic: number;
  }[];
  signals: {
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
  }[];
}

export const MT5PipelineViewer: React.FC<MT5PipelineViewerProps> = ({
  symbol,
  strategy,
}) => {
  const [status, setStatus] = useState<MT5StatusResponse | null>(null);
  const [mt5Symbol, setMt5Symbol] = useState<string>(symbol === 'SPY' ? 'EURUSD' : symbol);
  const [diagUrl, setDiagUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
  );
  const [diagRunning, setDiagRunning] = useState<boolean>(false);
  const [diagResult, setDiagResult] = useState<{
    overallStatus: 'HEALTHY' | 'ACTION_REQUIRED';
    timestamp: string;
    checks: {
      name: string;
      url: string;
      httpStatus: number | null;
      contentType: string;
      latencyMs: number;
      jsonValid: boolean;
      diagnosis: string;
      detail: string;
      bodyPreview: string;
    }[];
  } | null>(null);

  const runHandshakeDiagnostic = async () => {
    setDiagRunning(true);
    try {
      const res = await fetch('/api/mt5/diagnostics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: diagUrl }),
      });
      if (res.ok) {
        const data = await res.json();
        setDiagResult(data);
      }
    } catch {
      setDiagResult({
        overallStatus: 'ACTION_REQUIRED',
        timestamp: new Date().toISOString(),
        checks: [
          {
            name: 'Diagnostic API',
            url: diagUrl,
            httpStatus: null,
            contentType: 'none',
            latencyMs: 0,
            jsonValid: false,
            diagnosis: 'NETWORK_ERROR',
            detail: 'Could not reach /api/mt5/diagnostics on the server.',
            bodyPreview: '',
          },
        ],
      });
    } finally {
      setDiagRunning(false);
    }
  };
  const [volumeLots, setVolumeLots] = useState<number>(0.1);
  const [stopLossPips, setStopLossPips] = useState<number>(35);
  const [takeProfitPips, setTakeProfitPips] = useState<number>(85);
  const [magicNumber, setMagicNumber] = useState<number>(202601);
  const [executionMode, setExecutionMode] = useState<'DEMO' | 'LIVE'>('DEMO');
  const [activeCodeTab, setActiveCodeTab] = useState<'PYTHON' | 'MQL5'>('PYTHON');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [isSending, setIsSending] = useState<boolean>(false);

  const appBaseUrl = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const pythonBridgeCode = generateMT5PythonBridge(appBaseUrl, magicNumber);
  const mql5Code = generateMQL5ExpertAdvisor(strategy, mt5Symbol, magicNumber);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/mt5/status');
      if (res.ok) {
        const data = await res.json();
        setStatus(data);
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    fetchStatus();
    const timer = setInterval(fetchStatus, 3000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  const handleDispatchSignal = async (action: 'BUY' | 'SELL' | 'CLOSE_ALL') => {
    setIsSending(true);
    try {
      await fetch('/api/mt5/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: mt5Symbol,
          action,
          volumeLots,
          stopLossPips,
          takeProfitPips,
          magicNumber,
          strategyName: strategy.name,
          mode: executionMode,
        }),
      });
      await fetchStatus();
    } finally {
      setIsSending(false);
    }
  };

  const handleDownloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(activeCodeTab === 'PYTHON' ? pythonBridgeCode : mql5Code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const isConnected = Boolean(status?.connected);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Terminal className="w-4 h-4 text-emerald-400" />
              <h2 className="text-lg font-bold text-white tracking-tight">
                MetaTrader 5 (MT5) Desktop Terminal Execution Pipeline
              </h2>
              <span
                className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                  isConnected
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                }`}
              >
                {isConnected ? 'MT5 CONNECTED' : 'AWAITING LOCAL MT5 BRIDGE'}
              </span>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              Test and execute <strong className="text-white">{strategy.name}</strong> directly on real markets via your local MetaTrader 5 Desktop Terminal. Run <code className="text-cyan-300">mt5_bridge.py</code> locally to stream live broker telemetry and execute queued signals, or compile the exported <code className="text-cyan-300">.mq5</code> Expert Advisor in MT5 Strategy Tester.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => handleDownloadFile('mt5_bridge.py', pythonBridgeCode)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download mt5_bridge.py</span>
            </button>
            <button
              onClick={() => handleDownloadFile('AxiomQuantStrategy.mq5', mql5Code)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Code className="w-3.5 h-3.5 text-amber-400" />
              <span>Export MQL5 EA (.mq5)</span>
            </button>
          </div>
        </div>
      </div>

      {/* Live Account Telemetry Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 font-mono">
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Broker / Server</div>
          <div className="mt-1 text-xs font-bold text-white truncate">
            {status?.terminalInfo?.broker || 'Not Connected'}
          </div>
          <div className="text-[10px] text-slate-500 truncate">
            {status?.terminalInfo?.server || 'Run mt5_bridge.py locally'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Account Balance</div>
          <div className="mt-1 text-lg font-bold text-white tabular-nums">
            {status?.terminalInfo
              ? `${status.terminalInfo.balance.toLocaleString()} ${status.terminalInfo.currency}`
              : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            Login: {status?.terminalInfo?.accountLogin || '—'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Live Equity</div>
          <div className="mt-1 text-lg font-bold text-emerald-400 tabular-nums">
            {status?.terminalInfo
              ? `${status.terminalInfo.equity.toLocaleString()} ${status.terminalInfo.currency}`
              : '—'}
          </div>
          <div className="text-[10px] text-slate-500">
            Free Margin: {status?.terminalInfo ? status.terminalInfo.freeMargin.toLocaleString() : '—'}
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Open MT5 Positions</div>
          <div className="mt-1 text-lg font-bold text-cyan-400 tabular-nums">
            {status?.positions?.length ?? 0}
          </div>
          <div className="text-[10px] text-slate-500">Magic #{magicNumber}</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Last Heartbeat</div>
          <div className="mt-1 text-xs font-bold text-amber-400 tabular-nums">
            {status?.lastHeartbeat ? new Date(status.lastHeartbeat).toLocaleTimeString() : 'Waiting...'}
          </div>
          <div className="text-[10px] text-slate-500 flex items-center gap-1 mt-0.5">
            <Radio className={`w-3 h-3 ${isConnected ? 'text-emerald-400' : 'text-slate-600'}`} />
            <span>2s polling bridge</span>
          </div>
        </div>
      </div>

      {/* Main Split: Order Dispatch & Signal Queue (Left) + Code & Setup (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Signal Dispatch & Execution Queue */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Order Router &amp; Risk Guardrails
              </span>
              <div className="flex items-center gap-1 text-[10px] font-mono">
                <button
                  onClick={() => setExecutionMode('DEMO')}
                  className={`px-2 py-0.5 rounded border cursor-pointer ${
                    executionMode === 'DEMO'
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  DEMO
                </button>
                <button
                  onClick={() => setExecutionMode('LIVE')}
                  className={`px-2 py-0.5 rounded border cursor-pointer ${
                    executionMode === 'LIVE'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold'
                      : 'bg-slate-950 text-slate-400 border-slate-800'
                  }`}
                >
                  LIVE
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase block">MT5 Symbol</span>
                <input
                  type="text"
                  value={mt5Symbol}
                  onChange={(e) => setMt5Symbol(e.target.value.toUpperCase())}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase block">Volume (Lots)</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={volumeLots}
                  onChange={(e) => setVolumeLots(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase block">Stop-Loss (Pips)</span>
                <input
                  type="number"
                  value={stopLossPips}
                  onChange={(e) => setStopLossPips(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-slate-400 uppercase block">Take-Profit (Pips)</span>
                <input
                  type="number"
                  value={takeProfitPips}
                  onChange={(e) => setTakeProfitPips(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-white"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                onClick={() => handleDispatchSignal('BUY')}
                disabled={isSending}
                className="py-2 text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>BUY {mt5Symbol}</span>
              </button>
              <button
                onClick={() => handleDispatchSignal('SELL')}
                disabled={isSending}
                className="py-2 text-xs font-bold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>SELL {mt5Symbol}</span>
              </button>
              <button
                onClick={() => handleDispatchSignal('CLOSE_ALL')}
                disabled={isSending}
                className="py-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                CLOSE ALL
              </button>
            </div>
          </div>

          {/* Signal Queue & Execution Log */}
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                MT5 Signal Queue &amp; Fill Audit
              </span>
              <button
                onClick={fetchStatus}
                className="text-slate-400 hover:text-white cursor-pointer"
                title="Refresh Queue"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {status?.signals && status.signals.length > 0 ? (
              <div className="space-y-2 max-h-64 overflow-y-auto font-mono text-xs">
                {status.signals.map((sig) => (
                  <div
                    key={sig.id}
                    className="p-2.5 rounded-lg bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-bold ${
                            sig.action === 'BUY'
                              ? 'text-emerald-400'
                              : sig.action === 'SELL'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }`}
                        >
                          {sig.action} {sig.symbol}
                        </span>
                        <span className="text-slate-400">{sig.volumeLots} lots</span>
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(sig.timestamp).toLocaleTimeString()} · {sig.note || sig.mode}
                      </div>
                    </div>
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
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate-500">
                No signals dispatched yet. Click BUY, SELL, or CLOSE ALL to queue an order for MT5.
              </div>
            )}
          </div>

          {/* MT5 Bridge Handshake & JSON Diagnostic Tool */}
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200 font-mono">
                  Handshake &amp; JSON Diagnostic Tool
                </span>
              </div>
              {diagResult && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                    diagResult.overallStatus === 'HEALTHY'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {diagResult.overallStatus}
                </span>
              )}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={diagUrl}
                onChange={(e) => setDiagUrl(e.target.value)}
                placeholder="http://localhost:3000 or published URL"
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
              />
              <button
                type="button"
                onClick={runHandshakeDiagnostic}
                disabled={diagRunning}
                className="px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {diagRunning ? 'Probing...' : 'Ping & Diagnose'}
              </button>
            </div>

            {diagResult && (
              <div className="space-y-2 font-mono text-[11px]">
                {diagResult.checks.map((chk) => (
                  <div
                    key={chk.name}
                    className={`p-2.5 rounded-lg border space-y-1 ${
                      chk.jsonValid
                        ? 'bg-emerald-950/20 border-emerald-500/30'
                        : 'bg-rose-950/20 border-rose-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">{chk.name}</span>
                      <span className={chk.jsonValid ? 'text-emerald-400' : 'text-rose-400'}>
                        {chk.diagnosis} · HTTP {chk.httpStatus ?? 'ERR'} · {chk.latencyMs}ms
                      </span>
                    </div>
                    <div className="text-slate-300 text-[10px]">{chk.detail}</div>
                    {!chk.jsonValid && chk.bodyPreview && (
                      <div className="text-[10px] text-slate-400 bg-slate-950 p-1.5 rounded truncate">
                        Raw: {chk.bodyPreview}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Python Bridge & MQL5 EA Code Viewer */}
        <div className="lg:col-span-7 p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
            <div className="flex items-center gap-2 text-xs font-mono">
              <button
                onClick={() => setActiveCodeTab('PYTHON')}
                className={`px-3 py-1.5 rounded border cursor-pointer ${
                  activeCodeTab === 'PYTHON'
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                mt5_bridge.py (Live Desktop Bridge)
              </button>
              <button
                onClick={() => setActiveCodeTab('MQL5')}
                className={`px-3 py-1.5 rounded border cursor-pointer ${
                  activeCodeTab === 'MQL5'
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                AxiomQuantStrategy.mq5 (Strategy Tester EA)
              </button>
            </div>

            <button
              onClick={handleCopyCode}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded cursor-pointer"
            >
              {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
            </button>
          </div>

          <pre className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 text-[11px] font-mono text-cyan-300 overflow-x-auto max-h-[420px] leading-relaxed">
            <code>{activeCodeTab === 'PYTHON' ? pythonBridgeCode : mql5Code}</code>
          </pre>
        </div>
      </div>

      {/* Real-Time MT5 Bridge Socket & Handshake Diagnostic Dashboard */}
      <MT5DiagnosticDashboard />
    </div>
  );
};
