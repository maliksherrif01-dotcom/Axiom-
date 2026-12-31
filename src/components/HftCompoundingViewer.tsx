/**
 * Axiom Quant AI - HFT-Inspired Scalping & Intelligent Compounding Dashboard
 * Strictly separated from slower institutional strategies for realistic execution-cost
 * and latency accounting, while obeying centralized portfolio risk limits.
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, BacktestParameters, BacktestResult } from '../types/quant';
import {
  computeHftCompoundingReport,
  CompoundingMode,
} from '../lib/hftCompoundingEngine';
import { ExecutionParityAuditor } from './ExecutionParityAuditor';
import {
  Zap,
  ShieldCheck,
  AlertTriangle,
  TrendingUp,
  Activity,
  Sliders,
} from 'lucide-react';

interface HftCompoundingViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
  backtestResult: BacktestResult | null;
}

const COMPOUNDING_MODE_LABELS: Record<CompoundingMode, string> = {
  FIXED_RISK: 'A. Fixed-Risk Compounding',
  CONSERVATIVE_RESERVE: 'B. Conservative Reserve',
  DRAWDOWN_ADJUSTED: 'C. Drawdown-Adjusted Fractional',
  VOLATILITY_ADJUSTED: 'D. Volatility-Adjusted',
  PORTFOLIO_LEVEL: 'E. Portfolio-Level Risk Budget',
  WITHDRAWAL_RESERVE: 'F. Withdrawal & Reserve Mode',
};

export const HftCompoundingViewer: React.FC<HftCompoundingViewerProps> = ({
  symbol,
  bars,
  parameters,
  backtestResult,
}) => {
  const [compoundingMode, setCompoundingMode] = useState<CompoundingMode>('DRAWDOWN_ADJUSTED');
  const [baseRiskPct, setBaseRiskPct] = useState<number>(1.0);
  const [safetyMarginBps, setSafetyMarginBps] = useState<number>(1.5);
  const [reserveProfitPct, setReserveProfitPct] = useState<number>(20);

  const report = useMemo(
    () =>
      computeHftCompoundingReport(symbol, bars, parameters, backtestResult, {
        compoundingMode,
        baseRiskPct,
        safetyMarginBps,
        reserveProfitPct,
      }),
    [symbol, bars, parameters, backtestResult, compoundingMode, baseRiskPct, safetyMarginBps, reserveProfitPct]
  );

  return (
    <div className="space-y-6">
      {/* 1. HFT-Inspired Scalping Intelligence (Strictly Separated from Institutional Execution) */}
      <div className="p-5 rounded-xl bg-slate-900/70 border border-amber-500/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-400" />
              <h2 className="text-base font-bold text-white tracking-tight">
                Scalping Intelligence &amp; Execution-Cost Gate ({symbol})
              </h2>
              <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                SEPARATED FROM INSTITUTIONAL EXECUTION
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {report.capabilityClassification.label} · Data-to-Decision: {report.capabilityClassification.dataToDecisionMs}ms · Order RTT: {report.capabilityClassification.orderRoundTripMs}ms
            </p>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            <label className="flex items-center gap-2">
              <span>Net Edge Safety Margin: <strong className="text-amber-300">{safetyMarginBps} bps</strong></span>
              <input
                type="range"
                min={0.5}
                max={6}
                step={0.5}
                value={safetyMarginBps}
                onChange={(e) => setSafetyMarginBps(Number(e.target.value))}
                className="w-24 accent-amber-400 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Microstructure & Gross vs Net Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono text-xs">
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Mid / Microprice</div>
            <div className="text-white font-bold">${report.microstructure.midPrice} / ${report.microstructure.microprice}</div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Est. Spread / Slippage</div>
            <div className="text-amber-300 font-bold">
              {report.microstructure.estimatedSpreadBps}bp / {report.grossVsNet.avgSlippageBps}bp
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Tick Intensity / OFI</div>
            <div className="text-cyan-300 font-bold">
              {report.microstructure.tickArrivalIntensity}x / {report.microstructure.ofiProxy}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Gross vs Net Return</div>
            <div className="text-emerald-400 font-bold">
              {report.grossVsNet.grossReturnPct}% → {report.grossVsNet.netReturnPct}%
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800">
            <div className="text-[10px] text-slate-500">Fill / Reject Rate</div>
            <div className="text-white font-bold">
              {report.grossVsNet.fillRatePct}% / {report.grossVsNet.rejectionRatePct}%
            </div>
          </div>
        </div>

        {/* Net Edge Signal Gate Table */}
        <div className="overflow-x-auto font-mono text-[11px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
                <th className="py-2 pr-3">Scalping Model</th>
                <th className="py-2 px-2">Dir</th>
                <th className="py-2 px-2 text-right">Gross Edge</th>
                <th className="py-2 px-2 text-right">Spread + Comm + Slip</th>
                <th className="py-2 px-2 text-right">Net Edge</th>
                <th className="py-2 px-2 text-right">Hold</th>
                <th className="py-2 pl-2 text-right">Gate Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {report.scalpingSignals.map((sig) => (
                <tr key={sig.strategyId}>
                  <td className="py-2 pr-3 text-white font-semibold">{sig.strategyName}</td>
                  <td className={`py-2 px-2 font-bold ${sig.direction === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {sig.direction}
                  </td>
                  <td className="py-2 px-2 text-right text-slate-200">+{sig.expectedGrossReturnBps} bps</td>
                  <td className="py-2 px-2 text-right text-rose-400">
                    -{(sig.spreadCostBps + sig.commissionBps + sig.expectedSlippageBps).toFixed(2)} bps
                  </td>
                  <td className={`py-2 px-2 text-right font-bold ${sig.netEdgeBps > sig.safetyMarginBps ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {sig.netEdgeBps >= 0 ? '+' : ''}{sig.netEdgeBps} bps
                  </td>
                  <td className="py-2 px-2 text-right text-slate-400">{sig.expectedHoldingSec}s</td>
                  <td className="py-2 pl-2 text-right">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        sig.status === 'APPROVED'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {sig.status === 'APPROVED' ? 'APPROVED' : 'REJECTED (EDGE < MARGIN)'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="text-[11px] text-slate-400 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>{report.capabilityClassification.note} {report.microstructure.volumeCaveat}</span>
        </div>
      </div>

      {/* 2. Intelligent Compounding & Dynamic Position Sizing Engine */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-cyan-500/30 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-cyan-400" />
              <h2 className="text-base font-bold text-white tracking-tight">
                Compounding Intelligence &amp; Dynamic Risk-Budget Sizing
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              r_t = r_base × f_vol ({report.compoundingState.fVolatility}) × f_dd ({report.compoundingState.fDrawdown}) × f_unc ({report.compoundingState.fUncertainty}) — never exceeds approved base risk.
            </p>
          </div>

          <select
            value={compoundingMode}
            onChange={(e) => setCompoundingMode(e.target.value as CompoundingMode)}
            className="px-3 py-1.5 text-xs font-mono bg-slate-950 border border-slate-700 rounded-lg text-cyan-300 cursor-pointer"
          >
            {(Object.keys(COMPOUNDING_MODE_LABELS) as CompoundingMode[]).map((m) => (
              <option key={m} value={m}>
                {COMPOUNDING_MODE_LABELS[m]}
              </option>
            ))}
          </select>
        </div>

        {/* Interactive Risk Controls */}
        <div className="flex flex-wrap items-center gap-6 p-3 rounded-lg bg-slate-950/80 border border-slate-800 font-mono text-xs">
          <label className="flex items-center gap-2 text-slate-300">
            <Sliders className="w-3.5 h-3.5 text-cyan-400" />
            <span>Base Risk (r_base): <strong className="text-white">{baseRiskPct.toFixed(2)}%</strong></span>
            <input
              type="range"
              min={0.25}
              max={2.5}
              step={0.25}
              value={baseRiskPct}
              onChange={(e) => setBaseRiskPct(Number(e.target.value))}
              className="w-24 accent-cyan-400 cursor-pointer"
            />
          </label>
          <label className="flex items-center gap-2 text-slate-300">
            <span>Profit Reserve: <strong className="text-emerald-400">{reserveProfitPct}%</strong></span>
            <input
              type="range"
              min={0}
              max={50}
              step={5}
              value={reserveProfitPct}
              onChange={(e) => setReserveProfitPct(Number(e.target.value))}
              className="w-24 accent-emerald-400 cursor-pointer"
            />
          </label>
          <div className="text-slate-400">
            Effective Risk r_t: <strong className="text-cyan-300">{report.compoundingState.effectiveRiskPct}%</strong> · Approved Risk Budget: <strong className="text-emerald-400">${report.compoundingState.approvedRiskBudgetDollar.toLocaleString()}</strong> · Size: <strong className="text-white">{report.compoundingState.recommendedLots} lots</strong>
          </div>
        </div>

        {/* 3-Way Identical Trade Sequence Comparison Simulator */}
        <div className="space-y-2 font-mono text-xs">
          <div className="flex items-center gap-2 text-white font-bold uppercase text-[11px]">
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Identical Trade Sequence Compounding Simulator (3-Way Comparison)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 px-2">Purpose</th>
                  <th className="py-2 px-2 text-right">Final Equity</th>
                  <th className="py-2 px-2 text-right">Reserved Profits</th>
                  <th className="py-2 px-2 text-right">Net Return</th>
                  <th className="py-2 px-2 text-right">Max Drawdown</th>
                  <th className="py-2 pl-2 text-right">Calmar Ratio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {report.compoundingComparison.map((row) => (
                  <tr key={row.method} className="hover:bg-slate-800/30">
                    <td className="py-2.5 pr-3 font-bold text-white">{row.method}</td>
                    <td className="py-2.5 px-2 text-slate-400 font-sans">{row.purpose}</td>
                    <td className="py-2.5 px-2 text-right text-cyan-300 font-bold tabular-nums">
                      ${row.finalEquity.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-2 text-right text-emerald-300 tabular-nums">
                      ${row.reservedProfits.toLocaleString()}
                    </td>
                    <td className={`py-2.5 px-2 text-right font-bold tabular-nums ${row.netReturnPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {row.netReturnPct >= 0 ? '+' : ''}{row.netReturnPct}%
                    </td>
                    <td className="py-2.5 px-2 text-right text-rose-400 tabular-nums">-{row.maxDrawdownPct}%</td>
                    <td className="py-2.5 pl-2 text-right text-white font-bold tabular-nums">{row.calmarRatio}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 3. Execution Parity Auditor (Tick Simulation vs Broker-Reported Slippage & Latency) */}
      <ExecutionParityAuditor symbol={symbol} report={report} />
    </div>
  );
};
