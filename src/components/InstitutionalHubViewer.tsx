/**
 * Axiom Quant AI - Institutional Strategy Marketplace, Arbitration & Centralized Risk Hub
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, TradingStrategy } from '../types/quant';
import { PRESET_STRATEGIES } from '../lib/presetStrategies';
import {
  INSTITUTIONAL_STRATEGY_CATALOG,
  STRATEGY_FAMILY_LABELS,
  StrategyFamily,
  ExecutionEnvironment,
  RiskEngineState,
  runArbitrationEngine,
} from '../lib/institutionalStrategyHub';
import {
  ShieldAlert,
  ShieldCheck,
  Layers,
  OctagonAlert,
  Lock,
  CheckCircle2,
  Play,
  Sliders,
} from 'lucide-react';

interface InstitutionalHubViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  onDeployStrategy: (strategy: TradingStrategy) => void;
}

export const InstitutionalHubViewer: React.FC<InstitutionalHubViewerProps> = ({
  symbol,
  bars,
  onDeployStrategy,
}) => {
  const [selectedFamily, setSelectedFamily] = useState<StrategyFamily | 'ALL'>('ALL');
  const [environment, setEnvironment] = useState<ExecutionEnvironment>('RESEARCH');
  const [liveAuthorized, setLiveAuthorized] = useState<boolean>(false);
  const [halted, setHalted] = useState<boolean>(false);
  const [maxGrossExposurePct, setMaxGrossExposurePct] = useState<number>(80);
  const [maxPortfolioDrawdownPct, setMaxPortfolioDrawdownPct] = useState<number>(12);
  const [notice, setNotice] = useState<string | null>(null);

  const riskState: RiskEngineState = useMemo(
    () => ({
      halted,
      environment,
      dailyLossPct: 0.42,
      maxDailyLossPct: 2.5,
      portfolioDrawdownPct: 3.8,
      maxPortfolioDrawdownPct,
      grossExposurePct: 48,
      maxGrossExposurePct,
      netExposurePct: 26,
      maxCorrelatedExposurePct: 35,
      status: halted ? 'HALTED' : 'NOMINAL',
    }),
    [halted, environment, maxGrossExposurePct, maxPortfolioDrawdownPct]
  );

  const arbitration = useMemo(
    () => runArbitrationEngine(symbol, bars, riskState),
    [symbol, bars, riskState]
  );

  const filteredStrategies = useMemo(() => {
    if (selectedFamily === 'ALL') return INSTITUTIONAL_STRATEGY_CATALOG;
    return INSTITUTIONAL_STRATEGY_CATALOG.filter((s) => s.family === selectedFamily);
  }, [selectedFamily]);

  const handleEnvironmentChange = (nextEnv: ExecutionEnvironment) => {
    if (nextEnv === 'LIVE' && !liveAuthorized) {
      setNotice('LIVE MODE is disabled by default. Click "Authorize Live Execution" first to unlock.');
      return;
    }
    setEnvironment(nextEnv);
    setNotice(`Switched execution environment to ${nextEnv} MODE.`);
  };

  return (
    <div className="space-y-6">
      {/* 1. Execution Safety Environment & Emergency Halt Bar */}
      <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h2 className="text-base font-bold text-white tracking-tight">
                AXIOM Institutional Strategy Marketplace, Arbitration &amp; Risk Engine
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              7 Institutional Strategy Families · Standardized Signal Contract · Independent Risk Guardrails · 3-Tier Execution Safety
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            {(['RESEARCH', 'DEMO', 'LIVE'] as ExecutionEnvironment[]).map((env) => (
              <button
                key={env}
                type="button"
                onClick={() => handleEnvironmentChange(env)}
                className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                  environment === env
                    ? env === 'LIVE'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/50'
                      : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {env === 'LIVE' && !liveAuthorized && <Lock className="w-3 h-3 text-rose-400" />}
                <span>{env} MODE</span>
              </button>
            ))}

            {!liveAuthorized && (
              <button
                type="button"
                onClick={() => {
                  setLiveAuthorized(true);
                  setNotice('Explicit user authorization recorded. LIVE MODE is now unlockable.');
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 text-[11px] font-bold cursor-pointer"
              >
                Authorize Live
              </button>
            )}

            <button
              type="button"
              onClick={() => setHalted((h) => !h)}
              className={`px-3 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 cursor-pointer ${
                halted
                  ? 'bg-rose-500 text-white border-rose-400'
                  : 'bg-rose-950/40 text-rose-300 border-rose-500/40 hover:bg-rose-900/50'
              }`}
            >
              <OctagonAlert className="w-3.5 h-3.5" />
              <span>{halted ? 'HALT ACTIVE (Click to Resume)' : 'Emergency Trading Halt'}</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="p-2.5 rounded-lg bg-cyan-950/30 border border-cyan-500/30 text-xs font-mono text-cyan-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-cyan-400" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {/* 2. Institutional Strategy Marketplace (All 7 Families) */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            Institutional Strategy Marketplace ({filteredStrategies.length} Strategies)
          </h3>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setSelectedFamily('ALL')}
              className={`px-2.5 py-1 rounded border cursor-pointer ${
                selectedFamily === 'ALL'
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              All Families
            </button>
            {(Object.keys(STRATEGY_FAMILY_LABELS) as StrategyFamily[]).map((fam) => (
              <button
                key={fam}
                type="button"
                onClick={() => setSelectedFamily(fam)}
                className={`px-2.5 py-1 rounded border cursor-pointer ${
                  selectedFamily === fam
                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
                }`}
              >
                {STRATEGY_FAMILY_LABELS[fam]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
          {filteredStrategies.map((s) => (
            <div
              key={s.id}
              className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5 flex flex-col justify-between"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white">{s.name}</div>
                    <div className="text-[10px] text-cyan-300">
                      {STRATEGY_FAMILY_LABELS[s.family]} · v{s.version} · {s.instruments.join(', ')} ({s.timeframes.join('/')})
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                    {s.stage.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 font-sans leading-relaxed">
                  {s.mathematicalAssumptions}
                </p>
                <div className="text-[10px] text-slate-500 font-sans">
                  <strong>Execution:</strong> {s.executionRequirements}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-400">Sh: <strong className="text-emerald-400">{s.sharpeRatio}</strong></span>
                  <span className="text-slate-400">PF: <strong className="text-white">{s.profitFactor}</strong></span>
                  <span className="text-slate-400">DD: <strong className="text-rose-400">-{s.maxDrawdownPct}%</strong></span>
                  <span className="text-slate-400">Alloc: <strong className="text-cyan-300">{s.portfolioAllocationPct}%</strong></span>
                  <span className="text-slate-400">Qual: <strong className="text-amber-300">{s.qualificationScore}/100</strong></span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const preset =
                      PRESET_STRATEGIES.find((p) => p.id === s.linkedPresetId) || PRESET_STRATEGIES[0];
                    onDeployStrategy({ ...preset, name: s.name });
                    setNotice(`Loaded "${s.name}" into active backtester.`);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Load</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3. Strategy Arbitration Engine & Centralized Risk Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 font-mono text-xs">
        {/* Arbitration Decisions */}
        <div className="lg:col-span-7 p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-cyan-400" />
              <span className="font-bold text-white uppercase">
                Strategy Arbitration Engine &amp; Decision Audit Trail ({symbol})
              </span>
            </div>
            <span className="text-[10px] text-slate-400">Conflict &amp; Exposure Gate</span>
          </div>

          <div className="space-y-2">
            {arbitration.decisions.map((d) => (
              <div
                key={d.signalId}
                className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    {d.strategyName} · {d.requestedDirection} {d.instrument}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      d.decision === 'APPROVE'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : d.decision === 'REDUCE' || d.decision === 'DEFER'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {d.decision} ({d.approvedExposurePct}% exp)
                  </span>
                </div>
                <div className="text-[11px] text-slate-400 font-sans">{d.reason}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Centralized Risk Management Controls */}
        <div className="lg:col-span-5 p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-white uppercase">Centralized Risk Engine</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                riskState.status === 'HALTED'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-emerald-500/20 text-emerald-300'
              }`}
            >
              {riskState.status}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Daily Loss / Cap</div>
              <div className="text-white font-bold">
                -{riskState.dailyLossPct}% / -{riskState.maxDailyLossPct}%
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Portfolio DD / Cap</div>
              <div className="text-white font-bold">
                -{riskState.portfolioDrawdownPct}% / -{riskState.maxPortfolioDrawdownPct}%
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Gross Exposure</div>
              <div className="text-cyan-300 font-bold">
                {riskState.grossExposurePct}% / {riskState.maxGrossExposurePct}%
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Net Exposure</div>
              <div className="text-emerald-300 font-bold">{riskState.netExposurePct}%</div>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800 text-[11px]">
            <label className="flex items-center justify-between gap-2 text-slate-300">
              <span className="flex items-center gap-1"><Sliders className="w-3 h-3 text-cyan-400" /> Max Gross Exposure (%)</span>
              <input
                type="range"
                min={20}
                max={150}
                step={5}
                value={maxGrossExposurePct}
                onChange={(e) => setMaxGrossExposurePct(Number(e.target.value))}
                className="w-28 accent-cyan-400 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-slate-300">
              <span className="flex items-center gap-1"><Sliders className="w-3 h-3 text-amber-400" /> Max Portfolio DD (%)</span>
              <input
                type="range"
                min={5}
                max={25}
                step={1}
                value={maxPortfolioDrawdownPct}
                onChange={(e) => setMaxPortfolioDrawdownPct(Number(e.target.value))}
                className="w-28 accent-amber-400 cursor-pointer"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
