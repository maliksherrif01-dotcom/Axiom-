/**
 * Axiom Quant AI - Autonomous Quantitative Data Intelligence Dashboard
 * Source-aware dataset registry, live extraction test runner, OHLCV integrity auditor,
 * documented feature catalog, chronological partitioning with locked 2025 holdout,
 * and AXIOM_DATA Python/DuckDB/Polars/PyArrow storage bootstrapper.
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar } from '../types/quant';
import {
  SOURCE_AWARE_DATASET_REGISTRY,
  QUANTITATIVE_FEATURE_CATALOG,
  DEFAULT_TEMPORAL_PARTITIONS,
  auditOhlcvDataset,
  generateAxiomDataBootstrapPython,
  DataSourceId,
} from '../lib/axiomDataEngine';
import { triggerFileDownload } from '../lib/strategyExporter';
import { authFetch, parseJsonSafe } from '../lib/authFetch';
import { DatasetInfo } from '../lib/marketData';
import { analyzeExtractedDataset } from '../lib/universalDataAnalyzer';
import { UniversalDeviceImporterModal } from './UniversalDeviceImporterModal';
import {
  Database,
  ShieldCheck,
  Play,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Download,
  Layers,
  RefreshCw,
  Globe,
  Search,
  PlugZap,
  FileArchive,
} from 'lucide-react';
import {
  UNIVERSAL_PROVIDER_REGISTRY,
  discoverCompatibleProviders,
  UniversalProviderId,
  ProviderConnectionStatus,
} from '../lib/universalDataProviderEngine';

interface DataIntelligenceViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  onSelectDataset?: (symbol: string, bars: OHLCVBar[], info: DatasetInfo) => void;
}

interface ExtractionTestResult {
  source: string;
  symbol: string;
  interval: string;
  status: string;
  latencyMs: number;
  recordsExtracted: number;
  invalidOhlc?: number;
  duplicateTimestamps?: number;
  message: string;
}

export const DataIntelligenceViewer: React.FC<DataIntelligenceViewerProps> = ({
  symbol,
  bars,
  onSelectDataset,
}) => {
  const [showDeviceImporter, setShowDeviceImporter] = useState(false);
  const [testingSource, setTestingSource] = useState<DataSourceId | null>(null);
  const [extractionResults, setExtractionResults] = useState<Record<string, ExtractionTestResult>>({});
  const [discoveryQuery, setDiscoveryQuery] = useState<string>('');
  const [needRealtime, setNeedRealtime] = useState<boolean>(false);
  const [needTicks, setNeedTicks] = useState<boolean>(false);
  const [testingProviderId, setTestingProviderId] = useState<UniversalProviderId | null>(null);
  const [providerTests, setProviderTests] = useState<
    Record<
      string,
      {
        status: ProviderConnectionStatus;
        latencyMs: number;
        authStatus: string;
        remediation: string;
        message: string;
      }
    >
  >({});

  const matchedProviders = useMemo(
    () => discoverCompatibleProviders({ instrument: discoveryQuery, needRealtime, needTicks }),
    [discoveryQuery, needRealtime, needTicks]
  );

  const handleTestUniversalProvider = async (providerId: UniversalProviderId) => {
    setTestingProviderId(providerId);
    try {
      const resp = await authFetch('/api/data/provider-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId }),
      });
      const { data, errorMessage } = await parseJsonSafe(resp);
      if (!data) {
        throw new Error(errorMessage || `HTTP ${resp.status} non-JSON response from provider test.`);
      }
      setProviderTests((prev) => ({ ...prev, [providerId]: data }));
    } catch (err: any) {
      setProviderTests((prev) => ({
        ...prev,
        [providerId]: {
          status: 'ERROR',
          latencyMs: 0,
          authStatus: 'NETWORK_ERROR',
          remediation: 'Check backend connectivity and retry.',
          message: err?.message || 'Connection test failed.',
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const audit = useMemo(() => auditOhlcvDataset(bars), [bars]);
  const statAnalysis = useMemo(() => analyzeExtractedDataset(bars), [bars]);

  const handleRunExtractionTest = async (source: DataSourceId) => {
    setTestingSource(source);
    try {
      const targetSymbol = source === 'BINANCE' ? 'BTCUSDT' : 'XAUUSD';
      const resp = await authFetch('/api/data/extract-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, symbol: targetSymbol, interval: '1h', limit: 50 }),
      });
      const { data, errorMessage } = await parseJsonSafe(resp);
      if (!data) {
        throw new Error(errorMessage || `HTTP ${resp.status} non-JSON response from extraction test.`);
      }
      setExtractionResults((prev) => ({ ...prev, [source]: data }));
    } catch (err: any) {
      setExtractionResults((prev) => ({
        ...prev,
        [source]: {
          source,
          symbol: 'N/A',
          interval: '1h',
          status: 'ERROR',
          latencyMs: 0,
          recordsExtracted: 0,
          message: err?.message || 'Network error running extraction test.',
        },
      }));
    } finally {
      setTestingSource(null);
    }
  };

  const handleDownloadBootstrap = () => {
    triggerFileDownload(
      generateAxiomDataBootstrapPython(),
      'axiom_data_bootstrap.py',
      'text/x-python'
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Storage Bootstrap */}
      <div className="p-5 rounded-xl bg-slate-900/70 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-bold text-white tracking-tight">
              AXIOM Autonomous Quantitative Data Intelligence Engine
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Source-aware dataset registry, real HTTP extraction tests, OHLCV integrity auditing, leakage-safe feature catalog, and chronological partitioning with a locked 2025 final holdout.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSelectDataset && (
            <button
              type="button"
              onClick={() => setShowDeviceImporter(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded-lg cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>Import &amp; Analyze Device Data (CSV / ZIP / All)</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadBootstrap}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download AXIOM_DATA Bootstrap (.py)</span>
          </button>
        </div>
      </div>

      {/* 2. Source-Aware Dataset Registry & Real Extraction Tests */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            Source-Aware Dataset Registry &amp; Live Extraction Verification
          </h3>
          <span className="text-[11px] font-mono text-emerald-300">
            Main Provider: Dukascopy (.bi5 / PostgreSQL / localStorage) · Crypto Feed: Binance
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 font-mono text-xs">
          {SOURCE_AWARE_DATASET_REGISTRY.map((ds) => {
            const testRes = extractionResults[ds.source];
            return (
              <div
                key={ds.id}
                className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white">
                      {ds.source} · {ds.originalSymbol}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {ds.timeframe} · {ds.historicalPeriod} · TZ: {ds.originalTimezone} → UTC
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={testingSource === ds.source}
                    onClick={() => handleRunExtractionTest(ds.source)}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {testingSource === ds.source ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                    <span>Test Extract</span>
                  </button>
                </div>

                <div className="text-[10px] text-slate-400 font-sans">{ds.policyNote}</div>
                <div className="text-[10px] text-slate-500 truncate">Path: {ds.storagePath}</div>

                {testRes && (
                  <div
                    className={`p-2 rounded text-[10px] border ${
                      testRes.status === 'VERIFIED'
                        ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                        : 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                    }`}
                  >
                    <strong>{testRes.status}:</strong> {testRes.message}
                    {testRes.status === 'VERIFIED' && (
                      <span className="ml-2">
                        (Invalid OHLC: {testRes.invalidOhlc ?? 0}, Dupes: {testRes.duplicateTimestamps ?? 0})
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. Live OHLCV Data Quality & Integrity Auditor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 font-mono text-xs">
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span className="font-bold text-white uppercase">
                Live Data Quality Audit ({symbol})
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                audit.status === 'APPROVED'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {audit.status} · {audit.qualityScore}/100
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Total Bars</div>
              <div className="text-white font-bold">{audit.totalBars}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Completeness</div>
              <div className="text-emerald-400 font-bold">{audit.completenessPct}%</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Invalid OHLC</div>
              <div className={audit.invalidOhlcRows === 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                {audit.invalidOhlcRows}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Duplicate TS</div>
              <div className="text-white font-bold">{audit.duplicateTimestamps}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">5σ Jump Anomalies</div>
              <div className="text-amber-300 font-bold">{audit.extremeJumpAnomalies}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">Manifest Checksum</div>
              <div className="text-cyan-300 font-bold">{audit.checksum}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] pt-1 border-t border-slate-800/80">
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">Cadence / Vol</div>
              <div className="text-cyan-300 font-bold">
                {statAnalysis.inferredCadence} · {statAnalysis.statistics.annualizedVolPct}%
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">Stat Regime</div>
              <div className="text-emerald-300 font-bold truncate">{statAnalysis.statistics.regime}</div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">Lag-1 AC / VR(5)</div>
              <div className="text-white font-bold">
                {statAnalysis.statistics.lag1Autocorrelation} / {statAnalysis.statistics.varianceRatio5}
              </div>
            </div>
            <div className="p-2 rounded bg-slate-950/70 border border-slate-800">
              <div className="text-slate-500">Skew / Kurt</div>
              <div className="text-amber-300 font-bold">
                {statAnalysis.statistics.skewness} / {statAnalysis.statistics.excessKurtosis}
              </div>
            </div>
          </div>
        </div>

        {/* 4. Chronological Temporal Partitioning & Locked Holdout */}
        <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-white uppercase">
                Temporal Partitions &amp; Leakage Protection
              </span>
            </div>
            <span className="text-[10px] text-slate-400">Purged CV + Embargo Active</span>
          </div>

          <div className="space-y-2 text-[11px]">
            {DEFAULT_TEMPORAL_PARTITIONS.map((p) => (
              <div
                key={p.name}
                className={`p-2.5 rounded border flex items-center justify-between gap-2 ${
                  p.locked
                    ? 'bg-rose-950/20 border-rose-500/40'
                    : 'bg-slate-950/80 border-slate-800'
                }`}
              >
                <div>
                  <div className="font-bold text-white flex items-center gap-1.5">
                    {p.locked ? (
                      <Lock className="w-3 h-3 text-rose-400" />
                    ) : (
                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    )}
                    <span>{p.name}</span>
                  </div>
                  <div className="text-[10px] text-slate-400 font-sans">{p.purpose}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-cyan-300 font-bold">{p.dateRange}</div>
                  <div className="text-[10px] text-slate-500">Embargo: {p.embargoBars} bars</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 5. Documented Quantitative Feature Catalog */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-3 font-mono text-xs">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          <span className="font-bold text-white uppercase">
            Leakage-Audited Quantitative Feature Catalog
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-800 text-[10px] text-slate-400 uppercase">
                <th className="py-2 pr-3">Feature</th>
                <th className="py-2 px-2">Category</th>
                <th className="py-2 px-2">Mathematical Definition</th>
                <th className="py-2 px-2">Window</th>
                <th className="py-2 px-2">Availability</th>
                <th className="py-2 pl-2 text-right">Leakage Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {QUANTITATIVE_FEATURE_CATALOG.map((f) => (
                <tr key={f.name}>
                  <td className="py-2 pr-3 text-cyan-300 font-bold">{f.name}</td>
                  <td className="py-2 px-2 text-slate-300">{f.category}</td>
                  <td className="py-2 px-2 text-slate-200">{f.formula}</td>
                  <td className="py-2 px-2 text-slate-400">{f.window}</td>
                  <td className="py-2 px-2 text-slate-400">{f.availability}</td>
                  <td className="py-2 pl-2 text-right text-emerald-400 font-bold">
                    {f.leakageSafe ? 'SAFE (No Look-Ahead)' : 'REVIEW'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. Universal Market Data Provider & Discovery Engine */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-cyan-500/30 space-y-4 font-mono text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-cyan-400" />
            <span className="font-bold text-white uppercase">
              Universal Provider Discovery &amp; Native Adapter Registry ({matchedProviders.length}/{UNIVERSAL_PROVIDER_REGISTRY.length})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={discoveryQuery}
                onChange={(e) => setDiscoveryQuery(e.target.value)}
                placeholder="Instrument (XAUUSD, SPY, BTCUSDT)..."
                className="pl-7 pr-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-cyan-300 text-[11px] w-56 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={needRealtime}
                onChange={(e) => setNeedRealtime(e.target.checked)}
                className="accent-cyan-400"
              />
              Real-Time
            </label>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={needTicks}
                onChange={(e) => setNeedTicks(e.target.checked)}
                className="accent-cyan-400"
              />
              Ticks / Trades
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {matchedProviders.map((p) => {
            const test = providerTests[p.id];
            const status = test?.status || 'UNTESTED';
            return (
              <div key={p.id} className="p-3.5 rounded-lg bg-slate-950/85 border border-slate-800 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white flex items-center gap-2">
                      <span>{p.name}</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                        {p.realtimeCapable ? 'HIST + LIVE' : 'HISTORICAL'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {p.assetClasses.join(', ')} · {p.sampleInstruments.slice(0, 4).join(', ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTestUniversalProvider(p.id)}
                    disabled={testingProviderId === p.id}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-[10px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {testingProviderId === p.id ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : (
                      <PlugZap className="w-3 h-3" />
                    )}
                    <span>Test</span>
                  </button>
                </div>

                <div className="text-[10px] text-slate-300 font-sans">
                  {p.historicalCoverage} · <span className="text-slate-400">{p.rateLimit}</span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {p.dataTypes.slice(0, 5).map((dt) => (
                    <span key={dt} className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[9px] text-slate-300">
                      {dt}
                    </span>
                  ))}
                </div>

                {p.preservationRule && (
                  <div className="text-[10px] text-amber-300/90 font-sans">
                    Preservation: {p.preservationRule}
                  </div>
                )}

                {test ? (
                  <div className="p-2 rounded bg-slate-900/90 border border-slate-800 text-[10px] space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-bold ${
                          status === 'CONNECTED'
                            ? 'text-emerald-400'
                            : status === 'AUTH_REQUIRED' || status === 'BRIDGE_REQUIRED' || status === 'LIMITATION_REPORTED'
                            ? 'text-amber-300'
                            : 'text-rose-400'
                        }`}
                      >
                        {status} ({test.authStatus})
                      </span>
                      <span className="text-slate-400">{test.latencyMs} ms</span>
                    </div>
                    <div className="text-slate-300 font-sans">{test.message}</div>
                    <div className="text-slate-400 font-sans">{test.remediation}</div>
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-500">
                    Status: UNTESTED — Run a live test to verify connectivity &amp; entitlements.
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {onSelectDataset && (
        <UniversalDeviceImporterModal
          isOpen={showDeviceImporter}
          onClose={() => setShowDeviceImporter(false)}
          defaultSymbol={symbol}
          onSelectDataset={onSelectDataset}
        />
      )}
    </div>
  );
};
