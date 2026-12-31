/**
 * Axiom Quant AI - Execution Parity Auditor
 * Compares tick-level HFT-scalping simulation assumptions against broker-reported
 * slippage, spread, rejection rate, and latency metrics to validate strategy realism.
 */

import React, { useMemo, useState } from 'react';
import { HftCompoundingReport } from '../lib/hftCompoundingEngine';
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  RefreshCw,
  Scale,
} from 'lucide-react';

interface ExecutionParityAuditorProps {
  symbol: string;
  report: HftCompoundingReport;
}

export const ExecutionParityAuditor: React.FC<ExecutionParityAuditorProps> = ({
  symbol,
  report,
}) => {
  // Broker-reported demo/live telemetry (editable or synced from MT5 Bridge)
  const [brokerLatencyMs, setBrokerLatencyMs] = useState<number>(48.0);
  const [brokerSlippageBps, setBrokerSlippageBps] = useState<number>(
    Number((report.grossVsNet.avgSlippageBps + 0.9).toFixed(2))
  );
  const [brokerSpreadBps, setBrokerSpreadBps] = useState<number>(
    Number((report.grossVsNet.avgSpreadPaidBps + 0.6).toFixed(2))
  );
  const [brokerRejectRatePct, setBrokerRejectRatePct] = useState<number>(2.4);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  const handleSyncMt5Bridge = async () => {
    setIsSyncing(true);
    setSyncMessage(null);
    const t0 = performance.now();
    try {
      const resp = await fetch('/api/mt5/status');
      const rtt = Number((performance.now() - t0).toFixed(1));
      if (resp.ok) {
        const data = await resp.json();
        setBrokerLatencyMs(Math.max(12, Number((rtt * 1.4).toFixed(1))));
        setSyncMessage(
          data.connected
            ? `Synced live MT5 Bridge RTT (${rtt}ms) from ${data.account?.server || 'broker server'}.`
            : `MT5 Bridge reachable (${rtt}ms RTT), no desktop terminal connected — using measured API latency.`
        );
      } else {
        setSyncMessage(`Bridge status HTTP ${resp.status} — keeping manual broker telemetry.`);
      }
    } catch {
      setSyncMessage('Unable to reach /api/mt5/status — keeping manual broker telemetry.');
    } finally {
      setIsSyncing(false);
    }
  };

  const parity = useMemo(() => {
    const simLatency = report.capabilityClassification.orderRoundTripMs;
    const simSlippage = report.grossVsNet.avgSlippageBps;
    const simSpread = report.grossVsNet.avgSpreadPaidBps;
    const simReject = report.grossVsNet.rejectionRatePct;

    const latencyDeltaMs = Number((brokerLatencyMs - simLatency).toFixed(1));
    const slippageDeltaBps = Number((brokerSlippageBps - simSlippage).toFixed(2));
    const spreadDeltaBps = Number((brokerSpreadBps - simSpread).toFixed(2));
    const rejectDeltaPct = Number((brokerRejectRatePct - simReject).toFixed(2));

    const extraCostBps = Math.max(0, slippageDeltaBps) + Math.max(0, spreadDeltaBps);
    const avgGrossBps =
      report.scalpingSignals.length > 0
        ? report.scalpingSignals.reduce((acc, s) => acc + s.expectedGrossReturnBps, 0) /
          report.scalpingSignals.length
        : 8.0;
    const brokerAdjustedNetEdgeBps = Number(
      (avgGrossBps - brokerSpreadBps - brokerSlippageBps - 1.0).toFixed(2)
    );

    const penalty =
      Math.max(0, latencyDeltaMs) * 0.35 +
      Math.max(0, slippageDeltaBps) * 8.5 +
      Math.max(0, spreadDeltaBps) * 6.0 +
      Math.max(0, rejectDeltaPct) * 4.0;
    const parityScore = Number(Math.max(0, Math.min(100, 100 - penalty)).toFixed(1));

    const verdict: 'PARITY_VERIFIED' | 'DEGRADED_REALISM' | 'UNREALISTIC_REJECT' =
      brokerAdjustedNetEdgeBps <= 0 || parityScore < 55
        ? 'UNREALISTIC_REJECT'
        : parityScore < 80
        ? 'DEGRADED_REALISM'
        : 'PARITY_VERIFIED';

    return {
      simLatency,
      simSlippage,
      simSpread,
      simReject,
      latencyDeltaMs,
      slippageDeltaBps,
      spreadDeltaBps,
      rejectDeltaPct,
      extraCostBps: Number(extraCostBps.toFixed(2)),
      brokerAdjustedNetEdgeBps,
      parityScore,
      verdict,
    };
  }, [report, brokerLatencyMs, brokerSlippageBps, brokerSpreadBps, brokerRejectRatePct]);

  return (
    <div className="p-5 rounded-xl bg-slate-900/70 border border-slate-800 space-y-4 font-mono text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">
              Execution Parity Auditor ({symbol})
            </h3>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 ${
                parity.verdict === 'PARITY_VERIFIED'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : parity.verdict === 'DEGRADED_REALISM'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
              }`}
            >
              {parity.verdict === 'PARITY_VERIFIED' ? (
                <ShieldCheck className="w-3 h-3" />
              ) : parity.verdict === 'DEGRADED_REALISM' ? (
                <AlertTriangle className="w-3 h-3" />
              ) : (
                <ShieldAlert className="w-3 h-3" />
              )}
              <span>{parity.verdict.replace(/_/g, ' ')} · {parity.parityScore}/100</span>
            </span>
          </div>
          <p className="text-[11px] text-slate-400 font-sans">
            Audits tick-level simulation assumptions against broker-reported slippage, spread, rejection rate, and order round-trip latency.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSyncMt5Bridge}
          disabled={isSyncing}
          className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          <span>Sync MT5 Bridge Telemetry</span>
        </button>
      </div>

      {syncMessage && (
        <div className="p-2.5 rounded bg-slate-950 border border-slate-800 text-[11px] text-cyan-300">
          {syncMessage}
        </div>
      )}

      {/* Broker-Reported Inputs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
        <label className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-400 block">Broker Latency (ms)</span>
          <input
            type="number"
            step={1}
            min={1}
            value={brokerLatencyMs}
            onChange={(e) => setBrokerLatencyMs(Math.max(1, Number(e.target.value)))}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-bold"
          />
        </label>
        <label className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-400 block">Broker Slippage (bps)</span>
          <input
            type="number"
            step={0.1}
            min={0}
            value={brokerSlippageBps}
            onChange={(e) => setBrokerSlippageBps(Math.max(0, Number(e.target.value)))}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-bold"
          />
        </label>
        <label className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-400 block">Broker Spread (bps)</span>
          <input
            type="number"
            step={0.1}
            min={0}
            value={brokerSpreadBps}
            onChange={(e) => setBrokerSpreadBps(Math.max(0, Number(e.target.value)))}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-bold"
          />
        </label>
        <label className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
          <span className="text-[10px] text-slate-400 block">Broker Reject Rate (%)</span>
          <input
            type="number"
            step={0.1}
            min={0}
            value={brokerRejectRatePct}
            onChange={(e) => setBrokerRejectRatePct(Math.max(0, Number(e.target.value)))}
            className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white font-bold"
          />
        </label>
      </div>

      {/* Simulation vs Broker Parity Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
              <th className="py-2 pr-3">Execution Metric</th>
              <th className="py-2 px-2 text-right">Tick Simulation</th>
              <th className="py-2 px-2 text-right">Broker Reported</th>
              <th className="py-2 pl-2 text-right">Parity Drift (Δ)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            <tr>
              <td className="py-2 pr-3 text-slate-200">Order Round-Trip Latency</td>
              <td className="py-2 px-2 text-right text-slate-300">{parity.simLatency} ms</td>
              <td className="py-2 px-2 text-right text-white font-bold">{brokerLatencyMs} ms</td>
              <td className={`py-2 pl-2 text-right font-bold ${parity.latencyDeltaMs > 15 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {parity.latencyDeltaMs >= 0 ? '+' : ''}{parity.latencyDeltaMs} ms
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 text-slate-200">Average Fill Slippage</td>
              <td className="py-2 px-2 text-right text-slate-300">{parity.simSlippage} bps</td>
              <td className="py-2 px-2 text-right text-white font-bold">{brokerSlippageBps} bps</td>
              <td className={`py-2 pl-2 text-right font-bold ${parity.slippageDeltaBps > 1.0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {parity.slippageDeltaBps >= 0 ? '+' : ''}{parity.slippageDeltaBps} bps
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 text-slate-200">Effective Bid/Ask Spread</td>
              <td className="py-2 px-2 text-right text-slate-300">{parity.simSpread} bps</td>
              <td className="py-2 px-2 text-right text-white font-bold">{brokerSpreadBps} bps</td>
              <td className={`py-2 pl-2 text-right font-bold ${parity.spreadDeltaBps > 1.0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {parity.spreadDeltaBps >= 0 ? '+' : ''}{parity.spreadDeltaBps} bps
              </td>
            </tr>
            <tr>
              <td className="py-2 pr-3 text-slate-200">Order Rejection / Requote Rate</td>
              <td className="py-2 px-2 text-right text-slate-300">{parity.simReject}%</td>
              <td className="py-2 px-2 text-right text-white font-bold">{brokerRejectRatePct}%</td>
              <td className={`py-2 pl-2 text-right font-bold ${parity.rejectDeltaPct > 1.5 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {parity.rejectDeltaPct >= 0 ? '+' : ''}{parity.rejectDeltaPct}%
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Broker-Adjusted Net Edge Survival Summary */}
      <div className="p-3 rounded-lg bg-slate-950/90 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-300">
          Broker-Adjusted Net Edge:{' '}
          <strong className={parity.brokerAdjustedNetEdgeBps > 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {parity.brokerAdjustedNetEdgeBps >= 0 ? '+' : ''}{parity.brokerAdjustedNetEdgeBps} bps
          </strong>{' '}
          (Extra Real-World Friction: +{parity.extraCostBps} bps)
        </span>
        <span className="text-slate-400 font-sans">
          {parity.verdict === 'PARITY_VERIFIED'
            ? 'Strategy edge survives real broker costs — eligible for Demo progression.'
            : parity.verdict === 'DEGRADED_REALISM'
            ? 'Moderate friction drift — tighten spread/latency filters before Demo.'
            : 'Edge collapses under broker-reported costs — Live deployment blocked.'}
        </span>
      </div>
    </div>
  );
};
