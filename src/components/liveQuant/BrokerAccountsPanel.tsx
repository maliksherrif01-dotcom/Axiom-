/**
 * AXIOM — MetaApi Cloud (MT4 / MT5) Multi-Account Manager (READ-ONLY)
 *
 * Strictly scoped to the authenticated user server-side.
 * Never accepts, stores, or displays passwords or API tokens.
 * Order execution is disabled (LIVE_TRADING=false, READ-ONLY).
 *
 * Distinct from Interactive Brokers (IBKR): displayed in its own separate card
 * clearly labeled NOT CONNECTED.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, PlugZap, RefreshCw, ShieldAlert, Trash2, Unplug } from 'lucide-react';
import { parseJsonSafe } from '../../lib/authFetch';

export interface BrokerAccountSummary {
  accountId: string;
  displayName: string;
  brokerName: string;
  platform: 'MT4' | 'MT5';
  region: string;
  environment: 'DEMO' | 'LIVE';
  readOnly: boolean;
  metaApiRefMasked: string;
  connectionStatus: string;
  lastSyncAt: string | null;
  currency: string | null;
  balance: number | null;
  equity: number | null;
  margin: number | null;
  freeMargin: number | null;
  leverage: number | null;
  lastError: string | null;
  createdAt: string;
}

interface BrokerAccountsPanelProps {
  selectedAccountId: string | null;
  onSelectAccount: (acc: BrokerAccountSummary | null) => void;
  onAccountsChanged?: (accounts: BrokerAccountSummary[]) => void;
}

export const BrokerAccountsPanel: React.FC<BrokerAccountsPanelProps> = ({
  selectedAccountId,
  onSelectAccount,
  onAccountsChanged,
}) => {
  const [accounts, setAccounts] = useState<BrokerAccountSummary[]>([]);
  const [tokenConfigured, setTokenConfigured] = useState<boolean>(false);
  const [ibkrStatus, setIbkrStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Register form (NO password/token fields!)
  const [displayName, setDisplayName] = useState('');
  const [brokerName, setBrokerName] = useState('');
  const [platform, setPlatform] = useState<'MT4' | 'MT5'>('MT5');
  const [environment, setEnvironment] = useState<'DEMO' | 'LIVE'>('DEMO');
  const [region, setRegion] = useState('new-york');
  const [metaApiAccountId, setMetaApiAccountId] = useState('');
  const [creating, setCreating] = useState(false);

  // Active account details (isolated per accountId)
  const [detailsTab, setDetailsTab] = useState<'POSITIONS' | 'ORDERS' | 'HISTORY'>('POSITIONS');
  const [positions, setPositions] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [detailsMsg, setDetailsMsg] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [accResp, ibkrResp] = await Promise.all([
        fetch('/api/integrations/metaapi/accounts'),
        fetch('/api/integrations/ibkr/status'),
      ]);
      const [accJson, ibkrJson] = await Promise.all([
        parseJsonSafe<any>(accResp),
        parseJsonSafe<any>(ibkrResp),
      ]);
      if (!accResp.ok) throw new Error(accJson.errorMessage || 'Failed to load broker accounts.');
      const list: BrokerAccountSummary[] = Array.isArray(accJson.data?.accounts) ? accJson.data.accounts : [];
      setAccounts(list);
      setTokenConfigured(Boolean(accJson.data?.tokenConfigured));
      onAccountsChanged?.(list);
      if (ibkrResp.ok) setIbkrStatus(ibkrJson.data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load broker accounts.');
    } finally {
      setLoading(false);
    }
  }, [onAccountsChanged]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  // Clear details whenever active account changes so positions/orders NEVER mix
  useEffect(() => {
    setPositions([]);
    setOrders([]);
    setHistory([]);
    setDetailsMsg(null);
  }, [selectedAccountId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const resp = await fetch('/api/integrations/metaapi/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName,
          brokerName,
          platform,
          environment,
          region,
          metaApiAccountId,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok || !data?.account) throw new Error(errorMessage || 'Account registration failed.');
      setDisplayName('');
      setBrokerName('');
      setMetaApiAccountId('');
      await loadAccounts();
      onSelectAccount(data.account);
    } catch (err: any) {
      setError(err?.message || 'Failed to register account.');
    } finally {
      setCreating(false);
    }
  };

  const handleSync = async (acc: BrokerAccountSummary) => {
    setBusyId(acc.accountId);
    setError(null);
    try {
      const resp = await fetch(`/api/integrations/metaapi/accounts/${encodeURIComponent(acc.accountId)}/sync`, {
        method: 'POST',
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok) {
        setError(errorMessage || 'Sync unavailable.');
      }
      await loadAccounts();
      if (data?.account && selectedAccountId === acc.accountId) {
        onSelectAccount(data.account);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (acc: BrokerAccountSummary) => {
    setBusyId(acc.accountId);
    try {
      const resp = await fetch(`/api/integrations/metaapi/accounts/${encodeURIComponent(acc.accountId)}/disconnect`, {
        method: 'POST',
      });
      const { data } = await parseJsonSafe<any>(resp);
      await loadAccounts();
      if (data?.account && selectedAccountId === acc.accountId) {
        onSelectAccount(data.account);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (acc: BrokerAccountSummary) => {
    setBusyId(acc.accountId);
    try {
      const resp = await fetch(`/api/integrations/metaapi/accounts/${encodeURIComponent(acc.accountId)}`, {
        method: 'DELETE',
      });
      if (resp.ok) {
        if (selectedAccountId === acc.accountId) onSelectAccount(null);
        await loadAccounts();
      }
    } finally {
      setBusyId(null);
    }
  };

  const loadAccountDetails = async () => {
    if (!selectedAccountId) return;
    setDetailsMsg(null);
    const path =
      detailsTab === 'POSITIONS' ? 'positions' : detailsTab === 'ORDERS' ? 'orders' : 'history?days=7';
    try {
      const resp = await fetch(`/api/integrations/metaapi/accounts/${encodeURIComponent(selectedAccountId)}/${path}`);
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok) {
        setDetailsMsg(errorMessage || 'Account details unavailable.');
        return;
      }
      if (detailsTab === 'POSITIONS') setPositions(Array.isArray(data?.positions) ? data.positions : []);
      if (detailsTab === 'ORDERS') setOrders(Array.isArray(data?.orders) ? data.orders : []);
      if (detailsTab === 'HISTORY') setHistory(Array.isArray(data?.history) ? data.history : []);
    } catch (err: any) {
      setDetailsMsg(err?.message || 'Failed to fetch account details.');
    }
  };

  const activeAccount = accounts.find((a) => a.accountId === selectedAccountId) || null;

  return (
    <div className="space-y-4">
      {/* MetaApi Policy & Token Status Banner */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-lg p-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">MetaApi Cloud — MT4 / MT5 Accounts</h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-cyan-300">
              READ-ONLY · NO EXECUTION
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Accounts are strictly isolated to your authenticated user profile server-side. No passwords or tokens are accepted or returned by the browser.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAccounts}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded hover:text-white cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {!tokenConfigured && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-3 flex items-start gap-2 text-xs text-amber-200">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <div>
            <span className="font-semibold">METAAPI_TOKEN is not configured server-side.</span>{' '}
            You can register and manage account metadata now, and switch active context safely, but live MT4/MT5 synchronization requires setting <code className="font-mono">METAAPI_TOKEN</code> in server environment secrets.
          </div>
        </div>
      )}

      {error && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-lg p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Account List */}
        <div className="lg:col-span-8 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
          <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
            Registered MT4 / MT5 Accounts ({accounts.length})
          </h4>
          {loading ? (
            <div className="text-xs text-slate-500">Loading your broker accounts...</div>
          ) : accounts.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-800 rounded">
              No MT4/MT5 accounts registered yet. Use the form on the right to register a read-only MetaApi account reference.
            </div>
          ) : (
            <div className="space-y-2.5">
              {accounts.map((acc) => {
                const isSelected = acc.accountId === selectedAccountId;
                return (
                  <div
                    key={acc.accountId}
                    className={`rounded-md border p-3 transition-colors ${
                      isSelected
                        ? 'bg-slate-950 border-cyan-500/60'
                        : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-white">{acc.displayName}</span>
                          <span className="text-[11px] font-mono text-slate-400">
                            {acc.platform} · {acc.environment}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500">{acc.metaApiRefMasked}</span>
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          {acc.brokerName} · Region: {acc.region} · Status:{' '}
                          <span
                            className={`font-mono ${
                              acc.connectionStatus === 'CONNECTED'
                                ? 'text-emerald-400'
                                : acc.connectionStatus === 'TOKEN_MISSING'
                                ? 'text-amber-300'
                                : acc.connectionStatus === 'ERROR'
                                ? 'text-rose-400'
                                : 'text-slate-300'
                            }`}
                          >
                            {acc.connectionStatus}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectAccount(isSelected ? null : acc)}
                          className={`px-2.5 py-1 text-xs rounded font-medium cursor-pointer flex items-center gap-1 ${
                            isSelected
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                              : 'bg-slate-900 text-slate-200 border border-slate-700 hover:bg-slate-800'
                          }`}
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{isSelected ? 'Active' : 'Use Account'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === acc.accountId}
                          onClick={() => handleSync(acc)}
                          className="px-2 py-1 text-xs rounded bg-slate-900 border border-slate-800 text-slate-300 hover:text-white cursor-pointer flex items-center gap-1 disabled:opacity-40"
                          title="Synchronize balances & status (read-only)"
                        >
                          <PlugZap className="w-3 h-3" />
                          <span>Sync</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === acc.accountId}
                          onClick={() => handleDisconnect(acc)}
                          className="px-2 py-1 text-xs rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-amber-300 cursor-pointer"
                          title="Disconnect"
                        >
                          <Unplug className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === acc.accountId}
                          onClick={() => handleDelete(acc)}
                          className="px-2 py-1 text-xs rounded bg-slate-900 border border-slate-800 text-slate-400 hover:text-rose-400 cursor-pointer"
                          title="Remove registration"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-3 pt-2 border-t border-slate-800/80 text-xs font-mono">
                      <div>
                        <div className="font-sans text-[10px] text-slate-500">Balance</div>
                        <div className="text-slate-200">
                          {acc.balance !== null ? `${acc.balance.toFixed(2)} ${acc.currency || ''}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-slate-500">Equity</div>
                        <div className="text-slate-200">
                          {acc.equity !== null ? `${acc.equity.toFixed(2)} ${acc.currency || ''}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-slate-500">Margin Used</div>
                        <div className="text-slate-300">
                          {acc.margin !== null ? `${acc.margin.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-slate-500">Free Margin</div>
                        <div className="text-cyan-300">
                          {acc.freeMargin !== null ? `${acc.freeMargin.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-slate-500">Last Sync</div>
                        <div className="text-slate-400 text-[11px]">
                          {acc.lastSyncAt ? new Date(acc.lastSyncAt).toISOString().slice(11, 19) + ' UTC' : 'Never'}
                        </div>
                      </div>
                    </div>
                    {acc.lastError && <div className="text-[11px] text-amber-300 mt-1.5">{acc.lastError}</div>}
                  </div>
                );
              })}
            </div>
          )}

          {/* Selected Account Positions / Orders / History */}
          {activeAccount && (
            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 text-xs">
                  {(['POSITIONS', 'ORDERS', 'HISTORY'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDetailsTab(t)}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        detailsTab === t ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {t === 'POSITIONS' ? 'Open Positions' : t === 'ORDERS' ? 'Pending Orders' : 'Deal History (7d)'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={loadAccountDetails}
                  className="text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
                >
                  Load from MetaApi ({activeAccount.displayName})
                </button>
              </div>
              {detailsMsg && <div className="text-xs text-amber-300">{detailsMsg}</div>}
              <div className="text-xs font-mono text-slate-400 bg-slate-950 border border-slate-800 rounded p-2.5">
                {detailsTab === 'POSITIONS' &&
                  (positions.length === 0
                    ? 'No open positions loaded.'
                    : JSON.stringify(positions.slice(0, 10), null, 2))}
                {detailsTab === 'ORDERS' &&
                  (orders.length === 0
                    ? 'No pending orders loaded.'
                    : JSON.stringify(orders.slice(0, 10), null, 2))}
                {detailsTab === 'HISTORY' &&
                  (history.length === 0
                    ? 'No deals loaded.'
                    : JSON.stringify(history.slice(0, 10), null, 2))}
              </div>
            </div>
          )}
        </div>

        {/* Registration Form + Separate IBKR Panel */}
        <div className="lg:col-span-4 space-y-4">
          <form
            onSubmit={handleCreate}
            className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-2.5 text-xs"
          >
            <h4 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
              Register MetaApi Account
            </h4>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Display Name</span>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Demo FX Research"
                className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>Broker Name</span>
              <input
                required
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                placeholder="e.g. ICMarkets"
                className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-slate-400">
                <span>Platform</span>
                <select
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value as 'MT4' | 'MT5')}
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
                >
                  <option value="MT5">MT5</option>
                  <option value="MT4">MT4</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-slate-400">
                <span>Environment</span>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value as 'DEMO' | 'LIVE')}
                  className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
                >
                  <option value="DEMO">DEMO</option>
                  <option value="LIVE">LIVE (Read-Only)</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>MetaApi Region</span>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100"
              >
                <option value="new-york">new-york</option>
                <option value="london">london</option>
                <option value="singapore">singapore</option>
                <option value="vint-hill">vint-hill</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-slate-400">
              <span>MetaApi Account ID (reference only)</span>
              <input
                required
                value={metaApiAccountId}
                onChange={(e) => setMetaApiAccountId(e.target.value)}
                placeholder="UUID from MetaApi dashboard"
                className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              Never enter broker passwords or tokens here. Authentication uses server-side <code className="font-mono">METAAPI_TOKEN</code>.
            </p>
            <button
              type="submit"
              disabled={creating}
              className="w-full py-2 rounded bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 font-semibold cursor-pointer"
            >
              {creating ? 'Registering...' : 'Register Read-Only Account'}
            </button>
          </form>

          {/* Distinct IBKR Adapter Card */}
          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <h4 className="font-semibold text-white">Interactive Brokers (IBKR)</h4>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                NOT CONNECTED
              </span>
            </div>
            <p className="text-slate-400 leading-relaxed">
              {ibkrStatus?.message ||
                'Separate adapter interface reserved for future TWS / IB Gateway integration. Completely distinct from MetaApi MT4/MT5.'}
            </p>
            <div className="text-[11px] font-mono text-slate-500">
              {ibkrStatus?.requiredGateway || 'IBKR TWS or IB Gateway'} · Read-only planned
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
