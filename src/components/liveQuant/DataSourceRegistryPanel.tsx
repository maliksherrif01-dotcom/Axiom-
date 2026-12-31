/**
 * AXIOM — Central Data Source Registry Panel
 *
 * Displays all strictly separated provider namespaces (BINANCE_SPOT, BINANCE_FUTURES,
 * METAAPI_MT, FRANKFURTER_MCP, FAWAZAHMED0_API, IBKR_TWS) plus recent persisted
 * reference-rate observations from PostgreSQL.
 */

import React, { useEffect, useState } from 'react';
import { Database, RefreshCw } from 'lucide-react';
import { parseJsonSafe } from '../../lib/authFetch';

export const DataSourceRegistryPanel: React.FC = () => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch('/api/integrations/registry');
      const json = await parseJsonSafe<any>(resp);
      if (!resp.ok) throw new Error(json.errorMessage || 'Registry unavailable.');
      setData(json.data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load data source registry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-white">Central Data Source Registry</h3>
              <p className="text-[11px] text-slate-400">
                Strictly isolated provider namespaces — one source never silently overwrites another.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={load}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded hover:text-white cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {error && <div className="text-xs text-rose-300">{error}</div>}
        {loading ? (
          <div className="text-xs text-slate-500">Loading registry...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-500 border-b border-slate-800">
                <tr>
                  <th className="py-2 text-left">Source Key</th>
                  <th className="py-2 text-left">Provider</th>
                  <th className="py-2 text-left">Data Type</th>
                  <th className="py-2 text-left">Frequency</th>
                  <th className="py-2 text-left">Status</th>
                  <th className="py-2 text-left">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {(data?.sources || []).map((s: any) => (
                  <tr key={s.sourceKey}>
                    <td className="py-2 font-mono text-white">{s.sourceKey}</td>
                    <td className="py-2 font-mono text-cyan-300">{s.provider}</td>
                    <td className="py-2 font-mono text-slate-300">{s.dataType}</td>
                    <td className="py-2 font-mono text-slate-400">{s.updateFrequency}</td>
                    <td
                      className={`py-2 font-mono ${
                        s.connectionState === 'CONNECTED_PUBLIC'
                          ? 'text-emerald-400'
                          : s.connectionState === 'TOKEN_REQUIRED'
                          ? 'text-amber-300'
                          : 'text-slate-500'
                      }`}
                    >
                      {s.connectionState}
                    </td>
                    <td className="py-2 text-slate-400 max-w-sm">{s.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
        <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
          Recent Persisted Reference Observations
        </h4>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-slate-500 border-b border-slate-800">
              <tr>
                <th className="py-1.5 text-left">Provider</th>
                <th className="py-1.5 text-left">Pair</th>
                <th className="py-1.5 text-left">Class</th>
                <th className="py-1.5 text-right">Rate</th>
                <th className="py-1.5 text-left pl-3">Obs. Date</th>
                <th className="py-1.5 text-left">Freshness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {(data?.recentObservations || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-center font-sans text-slate-500">
                    No observations cached yet. Open Reference Rates to fetch live daily observations.
                  </td>
                </tr>
              ) : (
                (data?.recentObservations || []).map((o: any) => (
                  <tr key={o.observationKey}>
                    <td className="py-1.5 text-cyan-300">{o.provider}</td>
                    <td className="py-1.5 text-white">
                      {o.baseAsset}/{o.quoteAsset}
                    </td>
                    <td className="py-1.5 text-slate-400">{o.assetClass}</td>
                    <td className="py-1.5 text-right text-slate-200">{o.rate}</td>
                    <td className="py-1.5 pl-3 text-slate-400">{o.observationDate}</td>
                    <td className="py-1.5 text-slate-400">{o.dataFreshness}</td>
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
