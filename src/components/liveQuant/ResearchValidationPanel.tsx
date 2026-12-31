/**
 * AXIOM Live Quant — Chronological Research Validation Panel
 *
 * Runs strict Train (50%) / Validation (25%) / Test (25%) evaluation over real
 * Binance Spot or USD-M Futures historical klines with zero look-ahead bias
 * and explicit round-trip transaction cost deduction.
 */

import React, { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { LiveInstrument, MarketType, TradingHorizon } from '../../lib/liveQuant/types';
import { SignalThresholds, SignalWeights } from '../../lib/liveQuant/signalEngine';
import { ValidationEvaluationReport } from '../../lib/liveQuant/validationEngine';
import { parseJsonSafe } from '../../lib/authFetch';

interface ResearchValidationPanelProps {
  instrument: LiveInstrument;
  marketType: MarketType;
  horizon: TradingHorizon;
  weights: SignalWeights;
  thresholds: SignalThresholds;
}

export const ResearchValidationPanel: React.FC<ResearchValidationPanelProps> = ({
  instrument,
  marketType,
  horizon,
  weights,
  thresholds,
}) => {
  const [interval, setIntervalVal] = useState<'1m' | '5m' | '15m' | '1h' | '4h'>(
    horizon === 'SWING' ? '1h' : horizon === 'INTRADAY' ? '15m' : '5m'
  );
  const [limit, setLimit] = useState(300);
  const [forwardBars, setForwardBars] = useState(5);
  const [costBps, setCostBps] = useState(marketType === 'FUTURES' ? 10 : 20);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ValidationEvaluationReport | null>(null);

  const runEvaluation = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/live-quant/validation/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument,
          marketType,
          horizon,
          interval,
          limit,
          forwardBars,
          roundTripCostBps: costBps,
          weightsOverride: weights,
          thresholdsOverride: thresholds,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok || !data?.report) throw new Error(errorMessage || 'Validation failed.');
      setReport(data.report);
    } catch (err: any) {
      setError(err?.message || 'Failed to run chronological validation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Chronological Signal Validation</h3>
          <p className="text-xs text-slate-400">
            50% Train / 25% Validation / 25% Test split with zero look-ahead bias on real Binance {marketType} bars.
          </p>
        </div>
        <button
          type="button"
          onClick={runEvaluation}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-md cursor-pointer"
        >
          <FlaskConical className="w-3.5 h-3.5" />
          <span>{loading ? 'Evaluating...' : 'Run Evaluation'}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Bar Interval</span>
          <select
            value={interval}
            onChange={(e) => setIntervalVal(e.target.value as any)}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
          >
            <option value="1m">1m</option>
            <option value="5m">5m</option>
            <option value="15m">15m</option>
            <option value="1h">1h</option>
            <option value="4h">4h</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>History Bars</span>
          <input
            type="number"
            min="80"
            max="500"
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value) || 300)}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Forward Horizon (bars)</span>
          <input
            type="number"
            min="1"
            max="30"
            value={forwardBars}
            onChange={(e) => setForwardBars(Number(e.target.value) || 5)}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Round-Trip Cost (bps)</span>
          <input
            type="number"
            min="0"
            max="200"
            value={costBps}
            onChange={(e) => setCostBps(Number(e.target.value) || 0)}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
      </div>

      {error && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded p-2.5">{error}</div>}

      {!report ? (
        <div className="py-8 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-md">
          No evaluation run yet. Profitability is never reported until measured on chronological out-of-sample data.
        </div>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-left font-medium">Split</th>
                  <th className="py-2 text-right font-medium">Signals (B/S/H)</th>
                  <th className="py-2 text-right font-medium">Avg Net Ret %</th>
                  <th className="py-2 text-right font-medium">Avg MFE %</th>
                  <th className="py-2 text-right font-medium">Avg MAE %</th>
                  <th className="py-2 text-right font-medium">False Sig. %</th>
                  <th className="py-2 text-right font-medium">Persistence</th>
                  <th className="py-2 text-right font-medium">Turnover</th>
                  <th className="py-2 text-right font-medium">Est. Cost %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {report.splits.map((s) => (
                  <tr key={s.split} className="hover:bg-slate-800/30">
                    <td className="py-2 font-semibold text-slate-200">{s.split}</td>
                    <td className="py-2 text-right text-slate-300">
                      {s.buyCount}/{s.sellCount}/{s.holdCount}
                    </td>
                    <td
                      className={`py-2 text-right ${
                        s.avgNetForwardReturnPct === null
                          ? 'text-slate-500'
                          : s.avgNetForwardReturnPct >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {s.avgNetForwardReturnPct !== null ? `${s.avgNetForwardReturnPct.toFixed(4)}%` : '—'}
                    </td>
                    <td className="py-2 text-right text-emerald-300/90">
                      {s.avgMfePct !== null ? `${s.avgMfePct.toFixed(4)}%` : '—'}
                    </td>
                    <td className="py-2 text-right text-rose-300/90">
                      {s.avgMaePct !== null ? `${s.avgMaePct.toFixed(4)}%` : '—'}
                    </td>
                    <td className="py-2 text-right text-slate-200">
                      {s.falseSignalFrequencyPct !== null ? `${s.falseSignalFrequencyPct.toFixed(1)}%` : '—'}
                    </td>
                    <td className="py-2 text-right text-slate-300">
                      {s.avgSignalPersistenceBars !== null ? `${s.avgSignalPersistenceBars.toFixed(2)} bars` : '—'}
                    </td>
                    <td className="py-2 text-right text-slate-300">{s.turnoverEvents}</td>
                    <td className="py-2 text-right text-amber-300">{s.estimatedTotalCostPct.toFixed(3)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {report.regimeBreakdown.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-slate-300">Performance by Volatility Regime</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                {report.regimeBreakdown.map((rb) => (
                  <div key={rb.regime} className="bg-slate-950 border border-slate-800 rounded p-2.5">
                    <div className="text-slate-300 font-semibold">{rb.regime}</div>
                    <div className="text-slate-400 mt-1">
                      n={rb.actionableCount} · Net {rb.avgNetReturnPct.toFixed(4)}% · False {rb.falseSignalPct.toFixed(1)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-[11px] text-slate-500">{report.methodologyNote}</p>
        </div>
      )}
    </div>
  );
};
