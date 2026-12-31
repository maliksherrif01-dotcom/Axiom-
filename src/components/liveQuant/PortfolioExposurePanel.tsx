/**
 * AXIOM Live Quant — Portfolio Exposure & Governance Console
 *
 * Research-only exposure ledger & governance guardrails persisted in PostgreSQL.
 * Blocks candidate risk approvals when portfolio leverage, notional, margin,
 * daily loss, drawdown, or stop-loss limits are breached.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, Save } from 'lucide-react';
import {
  DEFAULT_GOVERNANCE_CONFIG,
  GovernanceEvaluation,
  PortfolioGovernanceConfig,
  PortfolioPosition,
} from '../../lib/liveQuant/riskEngine';
import { parseJsonSafe } from '../../lib/authFetch';

interface PortfolioExposurePanelProps {
  refreshSignal?: number;
}

export const PortfolioExposurePanel: React.FC<PortfolioExposurePanelProps> = ({ refreshSignal = 0 }) => {
  const [governance, setGovernance] = useState<PortfolioGovernanceConfig>(DEFAULT_GOVERNANCE_CONFIG);
  const [positions, setPositions] = useState<PortfolioPosition[]>([]);
  const [evaluation, setEvaluation] = useState<GovernanceEvaluation | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [newInst, setNewInst] = useState('BTCUSDT');
  const [newMarket, setNewMarket] = useState<'SPOT' | 'FUTURES'>('FUTURES');
  const [newSide, setNewSide] = useState<'LONG' | 'SHORT'>('LONG');
  const [newNotional, setNewNotional] = useState(5000);
  const [newMargin, setNewMargin] = useState(1000);
  const [newStopRisk, setNewStopRisk] = useState(100);

  const loadPortfolio = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch('/api/live-quant/portfolio');
      const { data } = await parseJsonSafe<any>(resp);
      if (resp.ok && data) {
        setGovernance(data.governance || DEFAULT_GOVERNANCE_CONFIG);
        setPositions(Array.isArray(data.positions) ? data.positions : []);
        setEvaluation(data.evaluation || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPortfolio();
  }, [loadPortfolio, refreshSignal]);

  const handleSave = async (nextGov = governance, nextPos = positions) => {
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/live-quant/portfolio', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ governance: nextGov, positions: nextPos }),
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok || !data) throw new Error(errorMessage || 'Save failed.');
      setGovernance(data.governance);
      setPositions(data.positions);
      setEvaluation(data.evaluation);
      setFeedback('Portfolio governance state saved to PostgreSQL.');
    } catch (err: any) {
      setFeedback(`Error: ${err?.message || 'Save failed'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleAddPosition = () => {
    if (newNotional <= 0) return;
    const pos: PortfolioPosition = {
      id: `POS_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      instrument: newInst,
      marketType: newMarket,
      side: newSide,
      notional: newNotional,
      marginUsed: newMargin,
      stopLossExposure: newStopRisk,
      correlatedGroup: 'CRYPTO_MAJOR',
    };
    const next = [...positions, pos];
    setPositions(next);
    void handleSave(governance, next);
  };

  const handleRemovePosition = (id: string) => {
    const next = positions.filter((p) => p.id !== id);
    setPositions(next);
    void handleSave(governance, next);
  };

  if (loading) {
    return (
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-6 text-sm text-slate-400">
        Loading portfolio governance state...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Live Governance Summary */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Portfolio Exposure & Governance</h3>
            <p className="text-xs text-slate-400">
              Hypothetical research exposure book enforcing hard caps on candidate risk calculations. Zero live orders.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span
              className={`text-xs font-mono font-semibold ${
                evaluation?.status === 'APPROVED' ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              Status: {evaluation?.status || 'UNKNOWN'}
            </span>
            <button
              type="button"
              onClick={() => handleSave()}
              disabled={saving}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-md cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Limits'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 py-3 border-y border-slate-800 text-xs">
          <div>
            <div className="text-slate-500">Total Open Notional</div>
            <div className="font-mono text-sm text-white">${(evaluation?.totalOpenNotional || 0).toFixed(2)}</div>
          </div>
          <div>
            <div className="text-slate-500">Total Margin Used</div>
            <div className="font-mono text-sm text-white">
              ${(evaluation?.totalMarginUsed || 0).toFixed(2)} ({(evaluation?.marginUtilizationPct || 0).toFixed(1)}%)
            </div>
          </div>
          <div>
            <div className="text-slate-500">Available Capital</div>
            <div className="font-mono text-sm text-white">${(evaluation?.availableCapital || 0).toFixed(2)}</div>
          </div>
          <div>
            <div className="text-slate-500">Aggregate Stop Risk</div>
            <div className="font-mono text-sm text-rose-400">
              ${(evaluation?.aggregateStopLossExposure || 0).toFixed(2)} ({(evaluation?.aggregateStopLossPct || 0).toFixed(2)}%)
            </div>
          </div>
          <div>
            <div className="text-slate-500">Portfolio Leverage</div>
            <div className="font-mono text-sm text-white">{(evaluation?.portfolioLeverage || 0).toFixed(2)}x</div>
          </div>
          <div>
            <div className="text-slate-500">Active Positions</div>
            <div className="font-mono text-sm text-white">{positions.length}</div>
          </div>
        </div>

        {evaluation && evaluation.breaches.length > 0 && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md p-3 space-y-1">
            {evaluation.breaches.map((b, i) => (
              <div key={i}>Breach: {b}</div>
            ))}
          </div>
        )}
        {evaluation && evaluation.warnings.length > 0 && (
          <div className="text-xs text-amber-300 space-y-1">
            {evaluation.warnings.map((w, i) => (
              <div key={i}>Warning: {w}</div>
            ))}
          </div>
        )}
        {feedback && <div className="text-xs font-mono text-cyan-300">{feedback}</div>}

        {/* Governance Threshold Inputs */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          {(
            [
              ['accountCapital', 'Account Capital ($)'],
              ['maxRiskPerPositionPct', 'Max Risk / Pos. (%)'],
              ['maxPortfolioLeverage', 'Max Portfolio Lev. (x)'],
              ['maxTotalNotional', 'Max Total Notional ($)'],
              ['maxMarginUtilizationPct', 'Max Margin Util. (%)'],
              ['maxAggregateStopLossPct', 'Max Agg. Stop Risk (%)'],
              ['dailyLossLimitPct', 'Daily Loss Limit (%)'],
              ['maxDrawdownThresholdPct', 'Max Drawdown Limit (%)'],
              ['currentDailyLossPct', 'Current Daily Loss (%)'],
              ['currentDrawdownPct', 'Current Drawdown (%)'],
              ['consecutiveLossWarningCount', 'Consec. Loss Warn'],
              ['currentConsecutiveLosses', 'Current Consec. Losses'],
              ['maxInstrumentConcentrationPct', 'Max Concentration (%)'],
            ] as [keyof PortfolioGovernanceConfig, string][]
          ).map(([k, lbl]) => (
            <label key={k} className="flex flex-col gap-1 text-slate-400">
              <span>{lbl}</span>
              <input
                type="number"
                step="any"
                value={governance[k]}
                onChange={(e) => setGovernance({ ...governance, [k]: Number(e.target.value) || 0 })}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Research Exposure Ledger */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
        <h4 className="text-xs font-semibold text-white">Tracked Research Positions</h4>
        <div className="flex flex-wrap items-end gap-2 text-xs">
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Instrument</span>
            <select
              value={newInst}
              onChange={(e) => setNewInst(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
            >
              <option value="BTCUSDT">BTCUSDT</option>
              <option value="ETHUSDT">ETHUSDT</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Market</span>
            <select
              value={newMarket}
              onChange={(e) => setNewMarket(e.target.value as 'SPOT' | 'FUTURES')}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
            >
              <option value="SPOT">Spot</option>
              <option value="FUTURES">Futures</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Side</span>
            <select
              value={newSide}
              onChange={(e) => setNewSide(e.target.value as 'LONG' | 'SHORT')}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
            >
              <option value="LONG">Long</option>
              <option value="SHORT">Short</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Notional ($)</span>
            <input
              type="number"
              value={newNotional}
              onChange={(e) => setNewNotional(Number(e.target.value) || 0)}
              className="w-28 bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
            />
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Margin ($)</span>
            <input
              type="number"
              value={newMargin}
              onChange={(e) => setNewMargin(Number(e.target.value) || 0)}
              className="w-24 bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
            />
          </label>
          <label className="flex flex-col gap-1 text-slate-400">
            <span>Stop Risk ($)</span>
            <input
              type="number"
              value={newStopRisk}
              onChange={(e) => setNewStopRisk(Number(e.target.value) || 0)}
              className="w-24 bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
            />
          </label>
          <button
            type="button"
            onClick={handleAddPosition}
            className="flex items-center gap-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-md cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Position</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500 border-b border-slate-800">
              <tr>
                <th className="py-2 text-left font-medium">Instrument</th>
                <th className="py-2 text-left font-medium">Market</th>
                <th className="py-2 text-left font-medium">Side</th>
                <th className="py-2 text-right font-medium">Notional</th>
                <th className="py-2 text-right font-medium">Margin</th>
                <th className="py-2 text-right font-medium">Stop Risk</th>
                <th className="py-2 text-left font-medium pl-4">Group</th>
                <th className="py-2 text-right font-medium">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {positions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center font-sans text-slate-500">
                    No tracked research positions. Add hypothetical positions to test correlation and leverage limits.
                  </td>
                </tr>
              ) : (
                positions.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-800/30">
                    <td className="py-2 text-white">{p.instrument}</td>
                    <td className="py-2 text-slate-300">{p.marketType}</td>
                    <td className={`py-2 ${p.side === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>{p.side}</td>
                    <td className="py-2 text-right text-slate-200">${p.notional.toFixed(2)}</td>
                    <td className="py-2 text-right text-slate-200">${p.marginUsed.toFixed(2)}</td>
                    <td className="py-2 text-right text-rose-300">${p.stopLossExposure.toFixed(2)}</td>
                    <td className="py-2 pl-4 text-slate-400">{p.correlatedGroup}</td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemovePosition(p.id)}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                        aria-label="Remove position"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
