/**
 * Axiom Quant AI - Institutional AI Auditor & Research Panel
 * Provides econometric stress-testing, deflated Sharpe diagnostics,
 * and multi-turn quant research reasoning.
 */

import React, { useState, useMemo } from 'react';
import {
  AIAuditReport,
  AgentChatMessage,
  TradingStrategy,
  BacktestMetrics,
  OHLCVBar,
  Trade,
} from '../types/quant';
import { runSystematicReverseEngineering } from '../lib/systematicReverseEngine';
import { triggerFileDownload } from '../lib/strategyExporter';
import {
  ShieldAlert,
  ShieldCheck,
  Cpu,
  Send,
  Sparkles,
  Zap,
  ArrowRight,
  TrendingDown,
  Layers,
  FileCode,
  Activity,
  Download,
  CheckCircle2,
} from 'lucide-react';

interface AIAgentPanelProps {
  auditReport: AIAuditReport | null;
  metrics: BacktestMetrics;
  strategy: TradingStrategy;
  symbol?: string;
  bars?: OHLCVBar[];
  trades?: Trade[];
  onRunAudit: () => Promise<void>;
  isAuditing: boolean;
  onApplyStrategy: (strat: TradingStrategy) => void;
  onApplyPartialImprovement?: (improvement: Partial<TradingStrategy>) => void;
}

export const AIAgentPanel: React.FC<AIAgentPanelProps> = ({
  auditReport,
  metrics,
  strategy,
  symbol = 'XAUUSD',
  bars = [],
  trades = [],
  onRunAudit,
  isAuditing,
  onApplyStrategy,
  onApplyPartialImprovement,
}) => {
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      id: 'm1',
      role: 'assistant',
      content: `Welcome to the Axiom Quant AI Research Terminal. I'm your Principal Quantitative Research Partner. I evaluate factor alpha, inspect cross-sectional and time-series rules, audit backtests for p-hacking / selection bias, and generate production trading models. Ask me to formulate a new alpha thesis, diagnose drawdown vulnerabilities, or stress-test your strategy.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    },
  ]);
  const [inputPrompt, setInputPrompt] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'audit' | 'chat' | 'diagnostics'>('chat');
  const [appliedPatch, setAppliedPatch] = useState(false);
  const [selectedModel, setSelectedModel] = useState<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'>(
    'gemini-4-hydrogen'
  );

  const selfDiag = useMemo(
    () => runSystematicReverseEngineering(symbol, bars, trades),
    [symbol, bars, trades]
  );

  const handleApplySelfImprovement = () => {
    if (!onApplyPartialImprovement) return;
    onApplyPartialImprovement({
      risk: {
        ...strategy.risk,
        stopLossType: 'PERCENT',
        stopLossValue: Number(selfDiag.calibratedStopLossPct.toFixed(2)),
        takeProfitType: 'PERCENT',
        takeProfitValue: Number(selfDiag.calibratedTakeProfitPct.toFixed(2)),
      },
    });
    setAppliedPatch(true);
    setTimeout(() => setAppliedPatch(false), 2500);
  };

  const handleSendMessage = async (e?: React.FormEvent, overridePrompt?: string) => {
    if (e) e.preventDefault();
    const promptToSend = (overridePrompt ?? inputPrompt).trim();
    if (!promptToSend || isSending) return;

    const userMessage: AgentChatMessage = {
      id: `usr_${Date.now()}`,
      role: 'user',
      content: promptToSend,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInputPrompt('');
    setIsSending(true);

    try {
      const response = await fetch('/api/quant/agent-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: userMessage.content,
          currentStrategy: strategy,
          currentMetrics: metrics,
          history: nextHistory.slice(-6),
          model: selectedModel,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Server returned HTTP ${response.status}`);
      }

      const botMessage: AgentChatMessage = {
        id: `bot_${Date.now()}`,
        role: 'assistant',
        content: data.content,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        strategyProposal: data.proposedStrategy,
        reasoningSteps: data.reasoningSteps,
      };

      setMessages((prev) => [...prev, botMessage]);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `bot_err_${Date.now()}`,
          role: 'assistant',
          content: `Unable to complete request (${err.message || 'Unknown error'}). Please try again or switch Google AI models above.`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const getVerdictBadge = (verdict: AIAuditReport['verdict']) => {
    switch (verdict) {
      case 'APPROVED_FOR_INCUBATION':
        return { label: 'Approved for Incubation', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' };
      case 'NEEDS_STRESS_TESTING':
        return { label: 'Needs Stress Testing', color: 'bg-amber-500/20 text-amber-400 border-amber-500/40' };
      case 'OVERFITTING_RISK':
        return { label: 'High Overfitting Risk', color: 'bg-rose-500/20 text-rose-400 border-rose-500/40' };
      default:
        return { label: 'Unprofitable', color: 'bg-slate-800 text-slate-400 border-slate-700' };
    }
  };

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4 space-y-4">
      {/* Sub-Tab Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Cpu className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-100">AI Quant Auditor &amp; Research Agent</div>
            <div className="text-[10px] text-slate-400 font-mono">Powered by Google AI</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedModel}
            onChange={(e) =>
              setSelectedModel(e.target.value as 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite')
            }
            aria-label="Select Google AI Model"
            className="px-2.5 py-1 text-[11px] font-mono bg-slate-950 border border-slate-700 rounded text-cyan-300 focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            <option value="gemini-4-hydrogen">Google AI: Gemini 4 Flash</option>
            <option value="gemini-3.1-flash-lite">Google AI: Gemini 3.1 Flash Lite</option>
          </select>

          <div className="flex items-center gap-1 p-0.5 bg-slate-950 rounded border border-slate-800 text-xs">
            <button
              type="button"
              onClick={() => setActiveSubTab('chat')}
              className={`px-3 py-1 rounded cursor-pointer font-medium transition-colors ${
                activeSubTab === 'chat' ? 'bg-slate-800 text-cyan-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Quant Research Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('audit')}
              className={`px-3 py-1 rounded cursor-pointer font-medium transition-colors ${
                activeSubTab === 'audit' ? 'bg-slate-800 text-cyan-400 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Institutional Audit Report
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('diagnostics')}
              className={`px-3 py-1 rounded cursor-pointer font-medium transition-colors ${
                activeSubTab === 'diagnostics' ? 'bg-slate-800 text-indigo-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Autonomous Self-Diagnostics
            </button>
          </div>

          {activeSubTab === 'audit' && (
            <button
              type="button"
              onClick={onRunAudit}
              disabled={isAuditing}
              className="flex items-center gap-1.5 px-3 py-1 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 rounded cursor-pointer transition-colors shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isAuditing ? 'Auditing Math...' : 'Run Deep Audit'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mode 0: Autonomous Self-Diagnostics & Code Adjustment Proposals */}
      {activeSubTab === 'diagnostics' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-950 border border-indigo-500/30">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Activity className="w-4 h-4 text-indigo-400" />
                <span>Autonomous Self-Diagnostic Engine — {strategy.name} ({symbol})</span>
                <span className="px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 text-[10px] font-mono">
                  HEALTH {selfDiag.healthScore}/100
                </span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                Analyzed {selfDiag.sampleSize} trades · Expectancy {selfDiag.expectancyR >= 0 ? '+' : ''}{selfDiag.expectancyR.toFixed(2)}R · WFA Pass {selfDiag.wfaPassRatePct.toFixed(0)}% · MC 95% DD -{selfDiag.monteCarloP95MaxDdPct.toFixed(1)}%
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onApplyPartialImprovement && (
                <button
                  type="button"
                  onClick={handleApplySelfImprovement}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 text-xs font-mono font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{appliedPatch ? 'Applied SL/TP Patch!' : 'Apply Calibrated SL/TP'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  triggerFileDownload(
                    selfDiag.pythonCode,
                    `self_improved_${symbol.toLowerCase()}.py`,
                    'text/x-python'
                  )
                }
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 text-xs font-mono font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Patched .py</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[10px] font-mono uppercase text-amber-400 font-bold">
                Regime-Specific Failure &amp; Edge Diagnostics
              </div>
              <div className="space-y-2">
                {selfDiag.diagnostics.map((d, i) => (
                  <div key={i} className="p-2.5 rounded bg-slate-900 border border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-white">{d.metric}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] ${
                          d.severity === 'OPTIMAL'
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : d.severity === 'ADJUST'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {d.severity}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">{d.finding}</div>
                    <div className="text-[11px] text-cyan-300 font-mono">Fix: {d.recommendation}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-[10px] font-mono uppercase text-cyan-400 font-bold">
                Proposed Strategy Code Adjustment (Python)
              </div>
              <pre className="p-2.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-emerald-300 overflow-x-auto max-h-64 overflow-y-auto leading-relaxed">
                <code>{selfDiag.pythonCode}</code>
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Mode 1: Institutional Audit Report */}
      {activeSubTab === 'audit' && (
        <div className="space-y-4">
          {!auditReport ? (
            <div className="py-12 text-center space-y-3">
              <ShieldCheck className="w-10 h-10 text-cyan-400/40 mx-auto" />
              <div className="text-sm font-semibold text-slate-300">Ready for Institutional Audit</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Click "Run Deep Audit" above to have the AI agent perform an econometric evaluation of sample size adequacy, deflated Sharpe ratio, regime sensitivity, and macro stress scenarios.
              </p>
              <button
                onClick={onRunAudit}
                disabled={isAuditing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg cursor-pointer transition-all shadow-md"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isAuditing ? 'Evaluating Invariants...' : 'Audit Current Backtest'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4 text-xs font-sans">
              {/* Executive Summary Card */}
              <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-medium">Investment Committee Grade:</span>
                    <span className="px-2.5 py-0.5 rounded font-mono font-bold text-sm bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                      {auditReport.grade}
                    </span>
                  </div>

                  <span className={`px-2.5 py-0.5 rounded text-xs font-semibold border ${getVerdictBadge(auditReport.verdict).color}`}>
                    {getVerdictBadge(auditReport.verdict).label}
                  </span>
                </div>

                <p className="text-slate-300 text-xs leading-relaxed">
                  {auditReport.executiveSummary}
                </p>
              </div>

              {/* Strengths & Vulnerabilities Split */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Strengths */}
                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Identified Alpha Strengths</span>
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-slate-300">
                    {auditReport.keyStrengths.map((str, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-emerald-400 font-bold">✓</span>
                        <span>{str}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Vulnerabilities */}
                <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                  <div className="text-xs font-semibold text-rose-400 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Structural Vulnerabilities</span>
                  </div>
                  <ul className="space-y-1.5 text-[11px] text-slate-300">
                    {auditReport.vulnerabilities.map((vuln, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <span className="text-rose-400 font-bold">⚠</span>
                        <span>{vuln}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Overfitting Diagnostics Grid */}
              <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <span>Overfitting & P-Hacking Diagnostics</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400 uppercase">Deflated Sharpe Est.</div>
                    <div className="text-base font-bold text-cyan-300 mt-0.5 tabular-nums">
                      {auditReport.overfittingAssessment.deflatedSharpeEstimate.toFixed(2)}
                    </div>
                    <div className="text-[10px] text-slate-500">Backtested: {metrics.sharpeRatio.toFixed(2)}</div>
                  </div>

                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400 uppercase">Sample Size Adequacy</div>
                    <div className="text-xs font-semibold text-slate-200 mt-1">
                      {auditReport.overfittingAssessment.sampleSizeAdequacy}
                    </div>
                    <div className="text-[10px] text-slate-500">{metrics.totalTrades} total trade events</div>
                  </div>

                  <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                    <div className="text-[10px] text-slate-400 uppercase">Regime Dependency</div>
                    <div className="text-xs text-slate-300 mt-1 line-clamp-2">
                      {auditReport.overfittingAssessment.regimeBiasNote}
                    </div>
                  </div>
                </div>
              </div>

              {/* Macro Stress Scenarios */}
              <div className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <TrendingDown className="w-4 h-4 text-amber-400" />
                  <span>Macroeconomic Stress Testing Scenarios</span>
                </div>
                <div className="space-y-2">
                  {auditReport.macroStressAnalysis.map((sc, i) => (
                    <div key={i} className="p-2.5 rounded bg-slate-900/80 border border-slate-800/80 text-xs">
                      <div className="font-semibold text-amber-300">{sc.scenario}</div>
                      <div className="text-slate-400 text-[11px] mt-0.5">{sc.expectedImpact}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Actionable Algorithmic Improvements */}
              <div className="p-3.5 rounded-lg bg-slate-950/60 border border-cyan-500/30 space-y-3">
                <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  <span>Actionable Algorithmic Optimizations</span>
                </div>
                <div className="space-y-2.5">
                  {auditReport.actionableImprovements.map((imp, idx) => (
                    <div key={idx} className="p-3 rounded-md bg-slate-900 border border-slate-800 flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 max-w-xl">
                        <div className="font-semibold text-slate-200">{imp.title}</div>
                        <div className="text-slate-400 text-[11px] leading-relaxed">{imp.description}</div>
                        <div className="text-emerald-400 text-[11px] font-mono">Expected Benefit: {imp.expectedImpact}</div>
                      </div>

                      {imp.suggestedRuleChange && onApplyPartialImprovement && (
                        <button
                          onClick={() => onApplyPartialImprovement(imp.suggestedRuleChange!)}
                          className="px-2.5 py-1 text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Apply to Strategy
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Quant Research Chat */}
      {activeSubTab === 'chat' && (
        <div className="space-y-3">
          {/* Messages Scroll Area */}
          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`p-3 rounded-lg text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'bg-cyan-950/40 border border-cyan-500/30 ml-8 text-slate-200'
                    : 'bg-slate-950/80 border border-slate-800 mr-8 text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5 font-mono">
                  <span className="font-bold text-cyan-400">
                    {msg.role === 'user' ? 'Quantitative Researcher' : 'Axiom Quant AI'}
                  </span>
                  <span>{msg.timestamp}</span>
                </div>

                {/* Reasoning Steps if present */}
                {msg.reasoningSteps && msg.reasoningSteps.length > 0 && (
                  <div className="mb-2 p-2 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-cyan-300/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Reasoning Process:</div>
                    {msg.reasoningSteps.map((step, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className="text-cyan-400 font-bold">›</span>
                        <span>{step}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="whitespace-pre-wrap">{msg.content}</div>

                {/* Strategy Proposal Injection Button */}
                {msg.strategyProposal && (
                  <div className="mt-3 p-2.5 rounded bg-slate-900 border border-cyan-500/40 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-cyan-300 font-mono text-xs">{msg.strategyProposal.name}</div>
                      <div className="text-[11px] text-slate-400">{msg.strategyProposal.description}</div>
                    </div>
                    <button
                      onClick={() => onApplyStrategy(msg.strategyProposal!)}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded cursor-pointer whitespace-nowrap shadow-sm"
                    >
                      <Zap className="w-3.5 h-3.5 fill-current" />
                      <span>Load into Workbench</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
            {isSending && (
              <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 mr-8 text-xs text-cyan-400 flex items-center gap-2">
                <Sparkles className="w-4 h-4 animate-spin" />
                <span>Formulating econometric hypothesis and factor analysis...</span>
              </div>
            )}
          </div>

          {/* Chat Input */}
          <form onSubmit={handleSendMessage} className="flex items-center gap-2 pt-2 border-t border-slate-800">
            <input
              type="text"
              value={inputPrompt}
              onChange={(e) => setInputPrompt(e.target.value)}
              disabled={isSending}
              placeholder="Ask Axiom: 'How can I hedge tech drawdown?' or 'Write a momentum formula for NVDA'..."
              className="flex-1 px-3 py-2 bg-slate-950 border border-slate-800 rounded-md text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={!inputPrompt.trim() || isSending}
              className="flex items-center gap-1.5 px-4 py-2 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 font-semibold text-xs rounded-md transition-colors cursor-pointer"
            >
              <span>Consult</span>
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
