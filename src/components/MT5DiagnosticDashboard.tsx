/**
 * Axiom Quant AI - Real-Time MT5 Bridge Socket & Handshake Diagnostic Dashboard
 * Continuously monitors connection states between the local MT5 bridge and API,
 * visualizes handshake status, and dumps raw HTTP responses to diagnose empty-body,
 * HTML auth-wall, or invalid-JSON parsing failures.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Trash2,
  Terminal,
  Radio,
} from 'lucide-react';

interface DiagnosticCheck {
  name: string;
  url: string;
  httpStatus: number | null;
  contentType: string;
  latencyMs: number;
  jsonValid: boolean;
  diagnosis: 'OK_JSON' | 'HTML_AUTH_WALL' | 'EMPTY_BODY' | 'INVALID_JSON' | 'NETWORK_ERROR';
  detail: string;
  bodyPreview: string;
}

interface ProbeLogEntry {
  id: string;
  timestamp: string;
  targetUrl: string;
  overallStatus: 'HEALTHY' | 'ACTION_REQUIRED';
  latencyMs: number;
  primaryDiagnosis: DiagnosticCheck['diagnosis'];
  checks: DiagnosticCheck[];
}

export const MT5DiagnosticDashboard: React.FC = () => {
  const [targetUrl, setTargetUrl] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000'
  );
  const [autoPoll, setAutoPoll] = useState<boolean>(false);
  const [isProbing, setIsProbing] = useState<boolean>(false);
  const [logs, setLogs] = useState<ProbeLogEntry[]>([]);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);

  const runProbe = useCallback(async () => {
    setIsProbing(true);
    try {
      const res = await fetch('/api/mt5/diagnostics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const checks: DiagnosticCheck[] = data.checks || [];
      const avgLatency =
        checks.length > 0
          ? Math.round(checks.reduce((s, c) => s + c.latencyMs, 0) / checks.length)
          : 0;
      const failed = checks.find((c) => !c.jsonValid);
      const entry: ProbeLogEntry = {
        id: `probe-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        targetUrl: data.targetUrl || targetUrl,
        overallStatus: data.overallStatus || (failed ? 'ACTION_REQUIRED' : 'HEALTHY'),
        latencyMs: avgLatency,
        primaryDiagnosis: failed ? failed.diagnosis : 'OK_JSON',
        checks,
      };
      setLogs((prev) => [entry, ...prev].slice(0, 30));
      setSelectedLogId(entry.id);
    } catch (err: any) {
      const entry: ProbeLogEntry = {
        id: `probe-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        targetUrl,
        overallStatus: 'ACTION_REQUIRED',
        latencyMs: 0,
        primaryDiagnosis: 'NETWORK_ERROR',
        checks: [
          {
            name: 'Socket / HTTP Probe',
            url: targetUrl,
            httpStatus: null,
            contentType: 'none',
            latencyMs: 0,
            jsonValid: false,
            diagnosis: 'NETWORK_ERROR',
            detail: err?.message || 'Unable to reach /api/mt5/diagnostics',
            bodyPreview: '',
          },
        ],
      };
      setLogs((prev) => [entry, ...prev].slice(0, 30));
      setSelectedLogId(entry.id);
    } finally {
      setIsProbing(false);
    }
  }, [targetUrl]);

  useEffect(() => {
    if (!autoPoll) return;
    runProbe();
    const timer = setInterval(runProbe, 4000);
    return () => clearInterval(timer);
  }, [autoPoll, runProbe]);

  const latest = logs[0] || null;
  const selectedLog = logs.find((l) => l.id === selectedLogId) || latest;
  const healthyCount = logs.filter((l) => l.overallStatus === 'HEALTHY').length;
  const successRate = logs.length > 0 ? Math.round((healthyCount / logs.length) * 100) : 0;

  const handshakeBadge = !latest
    ? { label: 'IDLE', color: 'text-slate-400 bg-slate-800 border-slate-700', Icon: Radio }
    : latest.primaryDiagnosis === 'OK_JSON'
    ? { label: 'HANDSHAKE OK (JSON)', color: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40', Icon: CheckCircle2 }
    : latest.primaryDiagnosis === 'HTML_AUTH_WALL'
    ? { label: 'HTML AUTH WALL', color: 'text-amber-300 bg-amber-500/15 border-amber-500/40', Icon: AlertTriangle }
    : { label: latest.primaryDiagnosis.replace('_', ' '), color: 'text-rose-300 bg-rose-500/15 border-rose-500/40', Icon: XCircle };

  const StatusIcon = handshakeBadge.Icon;

  return (
    <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <Activity className="w-4 h-4 text-cyan-400" />
          <div>
            <h3 className="text-sm font-bold text-white">
              MT5 Bridge Real-Time Socket &amp; Handshake Diagnostics
            </h3>
            <p className="text-xs text-slate-400">
              Pings MT5 API endpoints, logs handshake states, and dumps raw responses to isolate empty-body vs. HTML vs. invalid-JSON errors.
            </p>
          </div>
        </div>

        <div className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold flex items-center gap-1.5 ${handshakeBadge.color}`}>
          <StatusIcon className="w-3.5 h-3.5" />
          <span>{handshakeBadge.label}</span>
        </div>
      </div>

      {/* Target URL + Live Poll Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={targetUrl}
          onChange={(e) => setTargetUrl(e.target.value)}
          placeholder="http://localhost:3000 or published URL"
          className="flex-1 min-w-[220px] bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
        />
        <button
          type="button"
          onClick={runProbe}
          disabled={isProbing}
          className="px-3.5 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isProbing ? 'animate-spin' : ''}`} />
          <span>{isProbing ? 'Probing...' : 'Ping Now'}</span>
        </button>
        <button
          type="button"
          onClick={() => setAutoPoll((p) => !p)}
          className={`px-3 py-2 text-xs font-mono font-bold rounded-lg border transition-colors cursor-pointer ${
            autoPoll
              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
              : 'bg-slate-950 border-slate-700 text-slate-400 hover:text-white'
          }`}
        >
          Live Monitor: {autoPoll ? 'ON (4s)' : 'OFF'}
        </button>
        {logs.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setLogs([]);
              setSelectedLogId(null);
            }}
            className="p-2 text-slate-400 hover:text-rose-400 rounded-lg border border-slate-800 bg-slate-950 cursor-pointer"
            title="Clear Logs"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Telemetry Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs tabular-nums">
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-500 uppercase">Handshake State</div>
          <div className="text-sm font-bold text-white mt-0.5">
            {latest ? latest.overallStatus : 'NOT TESTED'}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-500 uppercase">Avg Latency</div>
          <div className="text-sm font-bold text-cyan-300 mt-0.5">
            {latest ? `${latest.latencyMs} ms` : '—'}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-500 uppercase">JSON Success Rate</div>
          <div className="text-sm font-bold text-emerald-400 mt-0.5">
            {logs.length > 0 ? `${successRate}%` : '—'}
          </div>
        </div>
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-500 uppercase">Total Probes</div>
          <div className="text-sm font-bold text-white mt-0.5">{logs.length}</div>
        </div>
      </div>

      {/* Split: Live Socket Log (Left) + Raw Response Dump Inspector (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Socket Event Log */}
        <div className="lg:col-span-5 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-800 text-[11px] font-mono font-bold text-slate-300 flex items-center justify-between">
            <span>Socket &amp; Handshake Log</span>
            <span className="text-slate-500">{logs.length} events</span>
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/60 font-mono text-[11px]">
            {logs.length === 0 ? (
              <div className="p-4 text-center text-slate-500">
                Click <strong>Ping Now</strong> or enable <strong>Live Monitor</strong> to log handshake states.
              </div>
            ) : (
              logs.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => setSelectedLogId(entry.id)}
                  className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    selectedLog?.id === entry.id ? 'bg-slate-800/70' : 'hover:bg-slate-900'
                  }`}
                >
                  <div>
                    <span className="text-slate-500 mr-2">[{entry.timestamp}]</span>
                    <span
                      className={
                        entry.overallStatus === 'HEALTHY'
                          ? 'text-emerald-400 font-bold'
                          : 'text-rose-400 font-bold'
                      }
                    >
                      {entry.primaryDiagnosis}
                    </span>
                  </div>
                  <span className="text-slate-400 tabular-nums">{entry.latencyMs}ms</span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Raw Response Dump Console */}
        <div className="lg:col-span-7 rounded-lg bg-slate-950 border border-slate-800 overflow-hidden flex flex-col">
          <div className="px-3 py-2 border-b border-slate-800 text-[11px] font-mono font-bold text-slate-300 flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 text-cyan-400" />
            <span>Raw Response Dump &amp; Parse Inspector</span>
          </div>
          <div className="p-3 space-y-2.5 max-h-60 overflow-y-auto font-mono text-[11px]">
            {!selectedLog ? (
              <div className="text-slate-500">No probe selected yet.</div>
            ) : (
              selectedLog.checks.map((chk) => (
                <div
                  key={chk.name}
                  className={`p-2.5 rounded border space-y-1.5 ${
                    chk.jsonValid
                      ? 'bg-emerald-950/15 border-emerald-500/30'
                      : 'bg-rose-950/15 border-rose-500/30'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white">{chk.name}</span>
                    <span className={chk.jsonValid ? 'text-emerald-400' : 'text-rose-400'}>
                      HTTP {chk.httpStatus ?? 'ERR'} · {chk.contentType} · {chk.latencyMs}ms
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-300">{chk.detail}</div>
                  <pre className="p-2 rounded bg-black/70 border border-slate-800 text-[10px] text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                    {chk.bodyPreview || '(empty body — 0 bytes)'}
                  </pre>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
