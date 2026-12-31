/**
 * AXIOM — NEON DUKASCOPY DATA ACQUISITION ENGINE
 *
 * Institutional-grade historical Dukascopy acquisition interface:
 *  - Connectivity & schema probe (XAUUSD primary + FX/commodities/indices)
 *  - Persistent backend download manager (Custom / Monthly / Yearly UTC ranges, exclusive end date)
 *  - Volume-enabled ticks (`timestamp,askPrice,bidPrice,askVolume,bidVolume`), explicit price-only, & OHLC
 *  - Independent Data Quality Auditor report viewer (9 invariants)
 *  - Controlled verified dataset registry, raw CSV preview, ZIP/CSV/Audit download & Backtester loader
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  Eye,
  FileArchive,
  FileCheck2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Square,
  Wifi,
} from 'lucide-react';
import { authFetch, parseJsonSafe } from '../lib/authFetch';
import { DatasetInfo } from '../lib/marketData';
import { OHLCVBar } from '../types/quant';

interface NeonDataEngineViewerProps {
  onSelectDataset: (symbol: string, bars: OHLCVBar[], info: DatasetInfo) => void;
  onOpenBacktester?: () => void;
}

interface SupportedInstrument {
  symbol: string;
  freeservCode: string;
  assetClass: string;
  description: string;
}

interface NeonBatchRow {
  batchId: string;
  jobId: string;
  instrument: string;
  dataMode: string;
  monthLabel: string;
  batchStartUtc: string;
  batchEndUtc: string;
  status: string;
  attemptCount: number;
  recordsCount: number;
  fileSizeBytes: number;
  checksumSha256: string | null;
  volumeAvailable: boolean;
  volumeUnits: string;
  validationStatus: string;
  auditReportJson: any;
  errorMessage: string | null;
}

interface NeonJobRow {
  jobId: string;
  instrument: string;
  dataMode: string;
  rangeMode: string;
  ohlcInterval: string;
  startUtc: string;
  endUtc: string;
  skipExistingVerified: boolean;
  status: string;
  totalBatches: number;
  completedBatches: number;
  failedBatches: number;
  skippedBatches: number;
  progressPct: number;
  totalRecords: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  autoRetryFailed?: boolean;
  maxAutoRetries?: number;
  autoRetryUsesDefault?: boolean;
  batches: NeonBatchRow[];
}

interface NeonDatasetRow {
  datasetKey: string;
  jobId: string;
  provider: string;
  instrument: string;
  dataMode: string;
  ohlcInterval: string;
  startUtc: string;
  endUtc: string;
  recordsCount: number;
  barsCount: number;
  volumeAvailable: boolean;
  volumeUnits: string;
  validationStatus: string;
  fileSizeBytes: number;
  checksumSha256: string;
  auditSummaryJson: any;
  downloadTimestamp: string;
}

const DEFAULT_INSTRUMENTS: SupportedInstrument[] = [
  { symbol: 'XAUUSD', freeservCode: 'XAU/USD', assetClass: 'Commodities', description: 'Spot Gold / US Dollar' },
  { symbol: 'EURUSD', freeservCode: 'EUR/USD', assetClass: 'Forex Majors', description: 'Euro / US Dollar' },
  { symbol: 'GBPUSD', freeservCode: 'GBP/USD', assetClass: 'Forex Majors', description: 'British Pound / US Dollar' },
  { symbol: 'USDJPY', freeservCode: 'USD/JPY', assetClass: 'Forex Majors', description: 'US Dollar / Japanese Yen' },
  { symbol: 'AUDUSD', freeservCode: 'AUD/USD', assetClass: 'Forex Majors', description: 'Australian Dollar / US Dollar' },
  { symbol: 'USDCHF', freeservCode: 'USD/CHF', assetClass: 'Forex Majors', description: 'US Dollar / Swiss Franc' },
  { symbol: 'USDCAD', freeservCode: 'USD/CAD', assetClass: 'Forex Majors', description: 'US Dollar / Canadian Dollar' },
  { symbol: 'XAGUSD', freeservCode: 'XAG/USD', assetClass: 'Commodities', description: 'Spot Silver / US Dollar' },
  { symbol: 'US100', freeservCode: 'USATECH.IDX/USD', assetClass: 'Indices', description: 'US Tech 100 Index' },
];

function StatusBadge({ status }: { status: string }) {
  const s = String(status || '').toUpperCase();
  let cls = 'bg-slate-800 text-slate-300 border-slate-700';
  if (s === 'COMPLETED' || s === 'VERIFIED') {
    cls = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
  } else if (s === 'RUNNING' || s === 'PENDING') {
    cls = 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40';
  } else if (s === 'SKIPPED') {
    cls = 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40';
  } else if (s === 'FAILED' || s === 'REJECTED') {
    cls = 'bg-rose-500/15 text-rose-300 border-rose-500/40';
  } else if (s === 'CANCELLED' || s === 'CANCEL_REQUESTED' || s === 'UNAUDITED') {
    cls = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
  }
  return (
    <span className={`px-2 py-0.5 text-[10px] font-mono font-semibold uppercase rounded border ${cls}`}>
      {s}
    </span>
  );
}

export const NeonDataEngineViewer: React.FC<NeonDataEngineViewerProps> = ({
  onSelectDataset,
  onOpenBacktester,
}) => {
  const [instruments, setInstruments] = useState<SupportedInstrument[]>(DEFAULT_INSTRUMENTS);
  const [storageNotes, setStorageNotes] = useState<string>(
    'Raw CSV, ZIP, Manifest, and Audit JSON archives are persisted under data/neon_dukascopy/ while jobs & registry metadata persist in PostgreSQL.'
  );

  // Form state
  const [instrument, setInstrument] = useState<string>('XAUUSD');
  const [dataMode, setDataMode] = useState<'TICK_VOLUME' | 'TICK_PRICE_ONLY' | 'OHLC'>('TICK_VOLUME');
  const [ohlcInterval, setOhlcInterval] = useState<'1MIN' | '1HOUR' | '1DAY'>('1MIN');
  const [rangeMode, setRangeMode] = useState<'CUSTOM' | 'MONTHLY' | 'YEARLY'>('CUSTOM');
  const [startDate, setStartDate] = useState<string>('2024-02-05T14:00:00Z');
  const [endDate, setEndDate] = useState<string>('2024-02-05T15:00:00Z');
  const [monthYm, setMonthYm] = useState<string>('2024-02');
  const [yearNum, setYearNum] = useState<number>(2024);
  const [skipExistingVerified, setSkipExistingVerified] = useState<boolean>(true);
  const [queueAutoRetry, setQueueAutoRetry] = useState<boolean>(false);
  const [queueMaxRetries, setQueueMaxRetries] = useState<number>(3);
  const [jobAutoRetry, setJobAutoRetry] = useState<boolean>(false);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const hasInitializedRetryRef = useRef<boolean>(false);

  // Runtime & response state
  const [probeLoading, setProbeLoading] = useState<boolean>(false);
  const [probeResult, setProbeResult] = useState<any>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ type: 'info' | 'error' | 'success'; text: string } | null>(null);

  const [jobs, setJobs] = useState<NeonJobRow[]>([]);
  const [datasets, setDatasets] = useState<NeonDatasetRow[]>([]);
  const [expandedJobs, setExpandedJobs] = useState<Record<string, boolean>>({});
  const [selectedAudit, setSelectedAudit] = useState<any>(null);

  // Preview & Backtest loader state
  const [previewDataset, setPreviewDataset] = useState<NeonDatasetRow | null>(null);
  const [previewData, setPreviewData] = useState<{
    headers: string[];
    totalMatchedRows: number;
    rows: Record<string, any>[];
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [backtestTimeframeMin, setBacktestTimeframeMin] = useState<number>(5);
  const [subRangeStart, setSubRangeStart] = useState<string>('');
  const [subRangeEnd, setSubRangeEnd] = useState<string>('');
  const [loadingBacktestKey, setLoadingBacktestKey] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [statusRes, jobsRes, dsRes] = await Promise.all([
        authFetch('/api/neon/status'),
        authFetch('/api/neon/jobs?limit=20'),
        authFetch('/api/neon/datasets'),
      ]);

      const [statusJson, jobsJson, dsJson] = await Promise.all([
        parseJsonSafe(statusRes),
        parseJsonSafe(jobsRes),
        parseJsonSafe(dsRes),
      ]);

      if (statusJson.data?.supportedInstruments?.length) {
        setInstruments(statusJson.data.supportedInstruments);
      }
      if (statusJson.data?.storageNotes) {
        setStorageNotes(statusJson.data.storageNotes);
      }
      if (statusJson.data?.queueSettings) {
        const qs = statusJson.data.queueSettings;
        const enabled = Boolean(qs.autoRetryFailed);
        setQueueAutoRetry(enabled);
        if (!hasInitializedRetryRef.current) {
          hasInitializedRetryRef.current = true;
          setJobAutoRetry(enabled);
        }
        if (Number.isFinite(Number(qs.maxAutoRetries))) {
          setQueueMaxRetries(Number(qs.maxAutoRetries));
        }
      }
      if (jobsJson.data?.jobs) {
        setJobs(jobsJson.data.jobs);
      }
      if (dsJson.data?.datasets) {
        setDatasets(dsJson.data.datasets);
      }
    } catch {
      // Transient polling errors are tolerated
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Real-time queue polling while any job is PENDING, RUNNING, or CANCEL_REQUESTED
  useEffect(() => {
    const hasActive = jobs.some((j) =>
      ['PENDING', 'RUNNING', 'CANCEL_REQUESTED'].includes(j.status)
    );
    if (!hasActive) return;
    const timer = setInterval(() => {
      void refreshAll();
    }, 2500);
    return () => clearInterval(timer);
  }, [jobs, refreshAll]);

  const handleTestConnectivity = async () => {
    setProbeLoading(true);
    setBanner(null);
    try {
      const res = await authFetch('/api/neon/connectivity-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instrument }),
      });
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok || !data) {
        throw new Error(errorMessage || 'Connectivity probe failed');
      }
      setProbeResult(data);
      setBanner({ type: 'success', text: data.message });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Failed to probe Dukascopy connectivity' });
    } finally {
      setProbeLoading(false);
    }
  };

  const handleSubmitJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setBanner(null);
    try {
      const payload: Record<string, any> = {
        instrument,
        dataMode,
        rangeMode,
        ohlcInterval,
        skipExistingVerified,
        autoRetryFailed: jobAutoRetry,
        maxAutoRetries: queueMaxRetries,
      };
      if (rangeMode === 'CUSTOM') {
        payload.startDate = startDate;
        payload.endDate = endDate;
      } else if (rangeMode === 'MONTHLY') {
        payload.monthYm = monthYm;
      } else {
        payload.year = yearNum;
      }

      const res = await authFetch('/api/neon/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const { data, errorMessage } = await parseJsonSafe(res);

      if (res.status === 409 && data?.duplicate) {
        setBanner({ type: 'info', text: data.message || 'Duplicate active job prevented.' });
        if (data.job?.jobId) {
          setExpandedJobs((prev) => ({ ...prev, [data.job.jobId]: true }));
        }
        await refreshAll();
        return;
      }

      if (!res.ok || !data) {
        throw new Error(errorMessage || 'Failed to queue download job');
      }

      setBanner({ type: 'success', text: data.message });
      if (data.job?.jobId) {
        setExpandedJobs((prev) => ({ ...prev, [data.job.jobId]: true }));
      }
      await refreshAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Could not start download job' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleJobAction = async (jobId: string, action: 'cancel' | 'retry' | 'resume') => {
    setBanner(null);
    try {
      const res = await authFetch(`/api/neon/jobs/${encodeURIComponent(jobId)}/${action}`, {
        method: 'POST',
      });
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(errorMessage || `Failed to ${action} job`);
      }
      setBanner({
        type: 'info',
        text:
          action === 'cancel'
            ? `Cancellation processed for ${jobId}.`
            : action === 'retry'
            ? `Queued ${data?.retriedCount ?? 0} failed batch(es) for retry on ${jobId}.`
            : `Resumed ${data?.resumedCount ?? 0} interrupted batch(es) on ${jobId}.`,
      });
      await refreshAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || `Action ${action} failed` });
    }
  };

  const handleToggleGlobalAutoRetry = async (nextEnabled: boolean, nextMaxRetries?: number) => {
    setSavingSettings(true);
    setBanner(null);
    try {
      const targetMax = nextMaxRetries ?? queueMaxRetries;
      const res = await authFetch('/api/neon/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoRetryFailed: nextEnabled,
          maxAutoRetries: targetMax,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok || !data?.settings) {
        throw new Error(errorMessage || 'Failed to update automatic retry setting');
      }
      setQueueAutoRetry(Boolean(data.settings.autoRetryFailed));
      setQueueMaxRetries(Number(data.settings.maxAutoRetries));
      setJobAutoRetry(Boolean(data.settings.autoRetryFailed));
      const requeued = Number(data.requeuedBatches || 0);
      setBanner({
        type: 'info',
        text: data.settings.autoRetryFailed
          ? `Queue auto-retry enabled (max ${data.settings.maxAutoRetries} attempts for transient failures; REJECTED audit failures stay manual)${requeued > 0 ? `. Re-queued ${requeued} failed batch(es).` : '.'}`
          : 'Queue auto-retry disabled. Failed monthly batches will wait for manual retry.',
      });
      await refreshAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Failed to save auto-retry setting' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleJobAutoRetry = async (job: NeonJobRow) => {
    const nextVal = !job.autoRetryFailed;
    setBanner(null);
    try {
      const res = await authFetch(`/api/neon/jobs/${encodeURIComponent(job.jobId)}/auto-retry`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoRetryFailed: nextVal,
          maxAutoRetries: job.maxAutoRetries ?? queueMaxRetries,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok) {
        throw new Error(errorMessage || 'Failed to toggle job auto-retry');
      }
      const requeued = Number(data?.requeuedBatches || 0);
      setBanner({
        type: 'info',
        text: `Auto-retry ${nextVal ? 'enabled' : 'disabled'} for ${job.jobId}${requeued > 0 ? ` (${requeued} transient failed batch(es) re-queued).` : '.'}`,
      });
      await refreshAll();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Could not update job auto-retry' });
    }
  };

  const handleAuthenticatedDownload = async (
    scope: 'job' | 'batch' | 'dataset',
    id: string,
    kind: 'csv' | 'zip' | 'audit' | 'manifest',
    suggestedFilename: string
  ) => {
    setBanner(null);
    try {
      const url = `/api/neon/files/download?scope=${encodeURIComponent(scope)}&id=${encodeURIComponent(id)}&kind=${encodeURIComponent(kind)}`;
      const res = await authFetch(url);
      if (!res.ok) {
        const { errorMessage } = await parseJsonSafe(res);
        throw new Error(errorMessage || `Download failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = suggestedFilename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'File download error' });
    }
  };

  const handlePreviewDataset = async (ds: NeonDatasetRow) => {
    setPreviewDataset(ds);
    setSubRangeStart(ds.startUtc);
    setSubRangeEnd(ds.endUtc);
    setPreviewLoading(true);
    setBanner(null);
    try {
      const res = await authFetch(`/api/neon/datasets/${encodeURIComponent(ds.datasetKey)}/preview?limit=40`);
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok || !data?.preview) {
        throw new Error(errorMessage || 'Failed to load dataset preview');
      }
      setPreviewData(data.preview);
    } catch (err: any) {
      setPreviewData(null);
      setBanner({ type: 'error', text: err?.message || 'Preview failed' });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleLoadIntoBacktester = async (ds: NeonDatasetRow) => {
    setLoadingBacktestKey(ds.datasetKey);
    setBanner(null);
    try {
      const res = await authFetch(`/api/neon/datasets/${encodeURIComponent(ds.datasetKey)}/backtest-bars`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startUtc: previewDataset?.datasetKey === ds.datasetKey ? subRangeStart : undefined,
          endUtc: previewDataset?.datasetKey === ds.datasetKey ? subRangeEnd : undefined,
          timeframeMinutes: backtestTimeframeMin,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe(res);
      if (!res.ok || !data?.bars || !data?.datasetInfo) {
        throw new Error(errorMessage || 'Failed to load verified dataset into backtester');
      }
      onSelectDataset(ds.instrument, data.bars, data.datasetInfo);
      setBanner({
        type: 'success',
        text: `Loaded ${data.bars.length} OHLCV bars from verified Dukascopy NEON archive (${data.matchedRecordsCount} raw rows) into AXIOM BacktestEngine.`,
      });
      if (onOpenBacktester) {
        onOpenBacktester();
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Could not load dataset into backtester' });
    } finally {
      setLoadingBacktestKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white tracking-tight">
                  NEON DATA ENGINE · Dukascopy Historical Pipeline
                </h1>
                <p className="text-xs text-slate-400">
                  Institutional UTC tick &amp; OHLC ingestion, independent 9-invariant audit verification, SHA-256 archiving &amp; isolated research loading.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono text-emerald-300">
              LIVE_TRADING=false · DEMO_ONLY=true
            </span>
            <button
              type="button"
              onClick={handleTestConnectivity}
              disabled={probeLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-semibold text-cyan-300 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{probeLoading ? 'Probing...' : `Test Dukascopy (${instrument})`}</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshAll()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
              Primary Volume-Enabled Schema
            </div>
            <div className="mt-1 font-mono text-cyan-300">
              timestamp,askPrice,bidPrice,askVolume,bidVolume
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
              Timestamp &amp; Range Semantics
            </div>
            <div className="mt-1 font-mono text-slate-200">
              UTC ISO-8601 · Exclusive End [startUtc, endUtc)
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-950/70 border border-slate-800/80">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
              Volume Integrity Rule
            </div>
            <div className="mt-1 text-slate-300">
              Original Dukascopy units preserved. Missing volume is rejected—never coerced to zero.
            </div>
          </div>
        </div>

        {probeResult && (
          <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/30 text-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-emerald-300 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{probeResult.message}</span>
            </div>
            <div className="font-mono text-[11px] text-slate-400">
              Code: {probeResult.freeservCode} · Sample UTC: {probeResult.sampleTimestampUtc || 'N/A'} · Units: {probeResult.volumeUnits}
            </div>
          </div>
        )}

        {banner && (
          <div
            className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
              banner.type === 'error'
                ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                : banner.type === 'success'
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                : 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
            }`}
          >
            {banner.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            )}
            <span>{banner.text}</span>
          </div>
        )}
      </div>

      {/* Section 1: Historical Acquisition Launcher */}
      <form
        onSubmit={handleSubmitJob}
        className="rounded-xl bg-slate-900/60 border border-slate-800 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              1. Schedule Dukascopy Historical Acquisition Job
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInstrument('XAUUSD');
                setDataMode('TICK_VOLUME');
                setRangeMode('CUSTOM');
                setStartDate('2024-02-05T14:00:00Z');
                setEndDate('2024-02-05T15:00:00Z');
              }}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-cyan-300 border border-slate-700 cursor-pointer"
            >
              Preset: 1h XAUUSD Sample
            </button>
            <button
              type="button"
              onClick={() => {
                setInstrument('XAUUSD');
                setDataMode('OHLC');
                setOhlcInterval('1HOUR');
                setRangeMode('MONTHLY');
                setMonthYm('2024-02');
              }}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 border border-slate-700 cursor-pointer"
            >
              Preset: 1-Month 1H OHLC
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Instrument */}
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Instrument
            </label>
            <select
              value={instrument}
              onChange={(e) => setInstrument(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
            >
              {instruments.map((inst) => (
                <option key={inst.symbol} value={inst.symbol}>
                  {inst.symbol} — {inst.description}
                </option>
              ))}
            </select>
          </div>

          {/* Data Mode */}
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Acquisition Mode
            </label>
            <select
              value={dataMode}
              onChange={(e) => setDataMode(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
            >
              <option value="TICK_VOLUME">Tick Data (With Mandatory Volume)</option>
              <option value="TICK_PRICE_ONLY">Tick Data (Explicit Price-Only)</option>
              <option value="OHLC">Historical OHLC Candles</option>
            </select>
          </div>

          {/* Range Mode */}
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Range Mode (UTC)
            </label>
            <select
              value={rangeMode}
              onChange={(e) => setRangeMode(e.target.value as any)}
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
            >
              <option value="CUSTOM">Custom UTC Range [start, end)</option>
              <option value="MONTHLY">Single UTC Month (YYYY-MM)</option>
              <option value="YEARLY">Full UTC Year (12 Monthly Batches)</option>
            </select>
          </div>

          {/* OHLC Interval (when OHLC selected) OR Skip Verified toggle */}
          {dataMode === 'OHLC' ? (
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                OHLC Interval
              </label>
              <select
                value={ohlcInterval}
                onChange={(e) => setOhlcInterval(e.target.value as any)}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              >
                <option value="1MIN">1MIN</option>
                <option value="1HOUR">1HOUR</option>
                <option value="1DAY">1DAY</option>
              </select>
            </div>
          ) : (
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={skipExistingVerified}
                  onChange={(e) => setSkipExistingVerified(e.target.checked)}
                  className="rounded border-slate-600 bg-slate-950 text-cyan-400"
                />
                <span>Skip already verified batches</span>
              </label>
            </div>
          )}
        </div>

        {/* Date / Month / Year Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
          {rangeMode === 'CUSTOM' && (
            <>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Start UTC (Inclusive)
                </label>
                <input
                  type="text"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  placeholder="2024-02-05T14:00:00Z or YYYY-MM-DD"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  End UTC (Exclusive)
                </label>
                <input
                  type="text"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  placeholder="2024-02-05T15:00:00Z or YYYY-MM-DD"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
                />
              </div>
            </>
          )}

          {rangeMode === 'MONTHLY' && (
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                UTC Month (YYYY-MM)
              </label>
              <input
                type="text"
                value={monthYm}
                onChange={(e) => setMonthYm(e.target.value)}
                placeholder="2024-02"
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          )}

          {rangeMode === 'YEARLY' && (
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                UTC Year (YYYY)
              </label>
              <input
                type="number"
                min={2003}
                max={2030}
                value={yearNum}
                onChange={(e) => setYearNum(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={jobAutoRetry}
                onChange={(e) => setJobAutoRetry(e.target.checked)}
                className="rounded border-slate-600 bg-slate-950 text-cyan-400"
              />
              <span>Auto-retry failed monthly batches (max {queueMaxRetries})</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 text-xs font-bold transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{submitting ? 'Scheduling...' : 'Queue Backend Download Job'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Section 2: Persistent Download Manager */}
      <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileArchive className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-bold text-white uppercase tracking-wider">
              2. Persistent Download Manager &amp; Monthly Batch Matrix
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
              <button
                type="button"
                role="switch"
                aria-checked={queueAutoRetry}
                disabled={savingSettings}
                onClick={() => void handleToggleGlobalAutoRetry(!queueAutoRetry)}
                className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:opacity-50 ${
                  queueAutoRetry
                    ? 'bg-emerald-500/30 border-emerald-400/60'
                    : 'bg-slate-800 border-slate-600'
                }`}
                title="Automatically retry failed monthly batches (transient errors only; REJECTED audit failures remain manual)"
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
                    queueAutoRetry ? 'translate-x-4 bg-emerald-300' : 'translate-x-0.5 bg-slate-400'
                  }`}
                />
              </button>
              <span className="text-[11px] font-mono text-slate-200">
                Auto-Retry Failed: <strong className={queueAutoRetry ? 'text-emerald-300' : 'text-slate-400'}>{queueAutoRetry ? 'ON' : 'OFF'}</strong>
              </span>
              <select
                value={queueMaxRetries}
                disabled={savingSettings}
                onChange={(e) => void handleToggleGlobalAutoRetry(queueAutoRetry, Number(e.target.value))}
                aria-label="Max auto-retry attempts per batch"
                className="ml-1 px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700 text-[10px] font-mono text-slate-200"
              >
                <option value={1}>1x</option>
                <option value={2}>2x</option>
                <option value={3}>3x</option>
                <option value={4}>4x</option>
                <option value={5}>5x</option>
              </select>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {jobs.length} recent job(s)
            </span>
          </div>
        </div>

        {jobs.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No NEON Dukascopy download jobs queued yet. Use the form above (or the 1h XAUUSD preset) to run an audited acquisition.
          </div>
        ) : (
          <div className="space-y-3">
            {jobs.map((job) => {
              const isExpanded = Boolean(expandedJobs[job.jobId]);
              return (
                <div key={job.jobId} className="rounded-lg bg-slate-950/70 border border-slate-800 overflow-hidden">
                  <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedJobs((prev) => ({ ...prev, [job.jobId]: !prev[job.jobId] }))
                        }
                        className="p-1 rounded hover:bg-slate-800 text-slate-400 cursor-pointer"
                      >
                        {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-white font-mono">{job.instrument}</span>
                          <span className="text-[11px] font-mono text-cyan-300">
                            {job.dataMode}
                            {job.dataMode === 'OHLC' ? ` (${job.ohlcInterval})` : ''}
                          </span>
                          <StatusBadge status={job.status} />
                          <span className="text-[11px] font-mono text-slate-500">{job.jobId}</span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                          [{job.startUtc} → {job.endUtc}) · {job.completedBatches} done, {job.skippedBatches} skipped, {job.failedBatches} failed / {job.totalBatches} batch(es) · {job.totalRecords.toLocaleString()} records
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="w-28 h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            job.status === 'FAILED' ? 'bg-rose-500' : 'bg-cyan-400'
                          }`}
                          style={{ width: `${job.progressPct}%` }}
                        />
                      </div>
                      <span className="text-xs font-mono text-slate-300 w-9 text-right">
                        {job.progressPct}%
                      </span>

                      <button
                        type="button"
                        onClick={() => void handleToggleJobAutoRetry(job)}
                        title="Toggle automatic retry for failed monthly batches in this job"
                        className={`flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] font-mono cursor-pointer transition-colors ${
                          job.autoRetryFailed
                            ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-300'
                            : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-400'
                        }`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Auto-Retry: {job.autoRetryFailed ? `ON (${job.maxAutoRetries ?? queueMaxRetries}x)` : 'OFF'}</span>
                      </button>

                      {['PENDING', 'RUNNING'].includes(job.status) && (
                        <button
                          type="button"
                          onClick={() => void handleJobAction(job.jobId, 'cancel')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-[11px] text-rose-300 cursor-pointer"
                        >
                          <Square className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      )}

                      {job.failedBatches > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleJobAction(job.jobId, 'retry')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-[11px] text-amber-300 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Retry Failed</span>
                        </button>
                      )}

                      {['FAILED', 'CANCELLED'].includes(job.status) && (
                        <button
                          type="button"
                          onClick={() => void handleJobAction(job.jobId, 'resume')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[11px] text-cyan-300 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Resume</span>
                        </button>
                      )}

                      {job.status === 'COMPLETED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAuthenticatedDownload(
                                'job',
                                job.jobId,
                                'zip',
                                `${job.instrument}_${job.jobId}.zip`
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                          >
                            <Download className="w-3 h-3 text-cyan-400" />
                            <span>ZIP</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAuthenticatedDownload(
                                'job',
                                job.jobId,
                                'csv',
                                `${job.instrument}_${job.jobId}.csv`
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                          >
                            <Download className="w-3 h-3 text-emerald-400" />
                            <span>CSV</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleAuthenticatedDownload(
                                'job',
                                job.jobId,
                                'audit',
                                `${job.instrument}_${job.jobId}_audit.json`
                              )
                            }
                            className="flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 cursor-pointer"
                          >
                            <FileCheck2 className="w-3 h-3 text-amber-400" />
                            <span>Audit JSON</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {job.errorMessage && (
                    <div className="px-4 py-2 bg-rose-950/30 border-t border-rose-500/20 text-[11px] font-mono text-rose-300">
                      {job.errorMessage}
                    </div>
                  )}

                  {/* Expanded Monthly Batches */}
                  {isExpanded && job.batches?.length > 0 && (
                    <div className="border-t border-slate-800 bg-slate-950/90 overflow-x-auto">
                      <table className="w-full text-left text-[11px] font-mono">
                        <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px]">
                          <tr>
                            <th className="px-3 py-2">Month</th>
                            <th className="px-3 py-2">UTC Batch Window [Start, End)</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Attempts</th>
                            <th className="px-3 py-2">Audit</th>
                            <th className="px-3 py-2">Records</th>
                            <th className="px-3 py-2">Volume</th>
                            <th className="px-3 py-2">SHA-256</th>
                            <th className="px-3 py-2 text-right">Artifacts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70">
                          {job.batches.map((b) => {
                            const hasAuditChecks = Boolean(b.auditReportJson?.checks);
                            const retryScheduled = Boolean(b.auditReportJson?.retryState?.autoRetryScheduled);
                            return (
                            <tr key={b.batchId} className="hover:bg-slate-900/50">
                              <td className="px-3 py-2 text-white font-semibold">{b.monthLabel}</td>
                              <td className="px-3 py-2 text-slate-400">
                                <div>{b.batchStartUtc.slice(0, 19)}Z → {b.batchEndUtc.slice(0, 19)}Z</div>
                                {b.errorMessage && (b.status === 'FAILED' || retryScheduled) && (
                                  <div className={`text-[10px] truncate max-w-xs ${retryScheduled ? 'text-amber-300' : 'text-rose-300'}`} title={b.errorMessage}>
                                    {b.errorMessage}
                                  </div>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <StatusBadge status={b.status} />
                              </td>
                              <td className="px-3 py-2 text-slate-300">
                                {b.attemptCount}/{job.maxAutoRetries ?? queueMaxRetries}
                              </td>
                              <td className="px-3 py-2">
                                <StatusBadge status={b.validationStatus} />
                              </td>
                              <td className="px-3 py-2 text-slate-200">{b.recordsCount.toLocaleString()}</td>
                              <td className="px-3 py-2 text-slate-300">
                                {b.volumeAvailable ? 'YES' : 'NO'} ({b.volumeUnits})
                              </td>
                              <td className="px-3 py-2 text-slate-500">
                                {b.checksumSha256 ? `${b.checksumSha256.slice(0, 12)}…` : '—'}
                              </td>
                              <td className="px-3 py-2 text-right space-x-1.5 whitespace-nowrap">
                                {hasAuditChecks && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedAudit(b.auditReportJson)}
                                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 cursor-pointer"
                                  >
                                    Inspect Audit
                                  </button>
                                )}
                                {b.validationStatus === 'VERIFIED' && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleAuthenticatedDownload(
                                          'batch',
                                          b.batchId,
                                          'csv',
                                          `${b.instrument}_${b.monthLabel}.csv`
                                        )
                                      }
                                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                                    >
                                      CSV
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleAuthenticatedDownload(
                                          'batch',
                                          b.batchId,
                                          'zip',
                                          `${b.instrument}_${b.monthLabel}.zip`
                                        )
                                      }
                                      className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                                    >
                                      ZIP
                                    </button>
                                  </>
                                )}
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 3: Independent Data Quality Auditor Inspector (when selected) */}
      {selectedAudit && (
        <div className="rounded-xl bg-slate-900/70 border border-cyan-500/30 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {selectedAudit.passed ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              ) : (
                <ShieldAlert className="w-4 h-4 text-rose-400" />
              )}
              <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                Independent Data Quality Audit Report · {selectedAudit.instrument} ({selectedAudit.dataMode})
              </h3>
              <StatusBadge status={selectedAudit.validationStatus} />
            </div>
            <button
              type="button"
              onClick={() => setSelectedAudit(null)}
              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono">
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">TOTAL RECORDS</div>
              <div className="text-white font-bold">{selectedAudit.checks?.totalRecords ?? 0}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">CROSSED QUOTES</div>
              <div className={selectedAudit.checks?.crossedQuotes ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.crossedQuotes ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">OUT OF ORDER</div>
              <div className={selectedAudit.checks?.outOfOrderRecords ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.outOfOrderRecords ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">DUPLICATES</div>
              <div className={selectedAudit.checks?.duplicateRecords ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.duplicateRecords ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">MISSING VOLUME</div>
              <div className={selectedAudit.checks?.missingVolumeFields ? 'text-amber-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.missingVolumeFields ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">INVALID TS</div>
              <div className={selectedAudit.checks?.invalidTimestamps ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.invalidTimestamps ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">NON-POSITIVE PX</div>
              <div className={selectedAudit.checks?.nonPositivePrices ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.nonPositivePrices ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">NEGATIVE VOL</div>
              <div className={selectedAudit.checks?.negativeVolumes ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.negativeVolumes ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">OUT OF RANGE</div>
              <div className={selectedAudit.checks?.outOfRangeRecords ? 'text-rose-400 font-bold' : 'text-emerald-400'}>
                {selectedAudit.checks?.outOfRangeRecords ?? 0}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
              <div className="text-[10px] text-slate-500">VOLUME UNITS</div>
              <div className="text-cyan-300 truncate">{selectedAudit.volumeUnits}</div>
            </div>
          </div>

          {selectedAudit.failureReasons?.length > 0 && (
            <div className="p-3 rounded bg-rose-950/30 border border-rose-500/30 text-xs text-rose-300 space-y-1">
              {selectedAudit.failureReasons.map((r: string, i: number) => (
                <div key={i}>• {r}</div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section 4: Controlled Verified Dataset Registry */}
      <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-bold text-white uppercase tracking-wider">
                3. Verified Dukascopy Dataset Registry &amp; Controlled Backtest Loader
              </h2>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Only VERIFIED datasets pass into AXIOM backtesting. Strictly isolated from HistData, Deriv, and preloaded data.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[11px] font-mono text-slate-400">Bar Aggregation:</label>
            <select
              value={backtestTimeframeMin}
              onChange={(e) => setBacktestTimeframeMin(Number(e.target.value))}
              className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-xs font-mono text-white"
            >
              <option value={1}>1 Min OHLCV</option>
              <option value={5}>5 Min OHLCV</option>
              <option value={15}>15 Min OHLCV</option>
              <option value={60}>1 Hour OHLCV</option>
              <option value={1440}>1 Day OHLCV</option>
            </select>
          </div>
        </div>

        {datasets.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
            No VERIFIED NEON Dukascopy datasets archived yet.
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded-lg">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-slate-950 text-slate-400 text-[10px] uppercase">
                <tr>
                  <th className="px-3 py-2.5">Instrument</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5">UTC Window [Start, End)</th>
                  <th className="px-3 py-2.5">Records</th>
                  <th className="px-3 py-2.5">Volume</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">SHA-256</th>
                  <th className="px-3 py-2.5 text-right">Research Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 bg-slate-950/40">
                {datasets.map((ds) => (
                  <tr key={ds.datasetKey} className="hover:bg-slate-900/50">
                    <td className="px-3 py-2.5 font-bold text-white">{ds.instrument}</td>
                    <td className="px-3 py-2.5 text-cyan-300">
                      {ds.dataMode}
                      {ds.dataMode === 'OHLC' ? ` (${ds.ohlcInterval})` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-slate-300">
                      {ds.startUtc.slice(0, 19)}Z → {ds.endUtc.slice(0, 19)}Z
                    </td>
                    <td className="px-3 py-2.5 text-slate-200">{ds.recordsCount.toLocaleString()}</td>
                    <td className="px-3 py-2.5 text-slate-300">
                      {ds.volumeAvailable ? 'VERIFIED' : 'PRICE_ONLY'}
                    </td>
                    <td className="px-3 py-2.5">
                      <StatusBadge status={ds.validationStatus} />
                    </td>
                    <td className="px-3 py-2.5 text-slate-500">{ds.checksumSha256.slice(0, 10)}…</td>
                    <td className="px-3 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handlePreviewDataset(ds)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        <Eye className="w-3 h-3 text-cyan-400" />
                        <span>Preview</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleAuthenticatedDownload(
                            'dataset',
                            ds.datasetKey,
                            'csv',
                            `${ds.instrument}_${ds.datasetKey}.csv`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>CSV</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleAuthenticatedDownload(
                            'dataset',
                            ds.datasetKey,
                            'zip',
                            `${ds.instrument}_${ds.datasetKey}.zip`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        <FileArchive className="w-3 h-3" />
                        <span>ZIP</span>
                      </button>
                      <button
                        type="button"
                        disabled={ds.validationStatus !== 'VERIFIED' || loadingBacktestKey === ds.datasetKey}
                        onClick={() => void handleLoadIntoBacktester(ds)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 font-bold cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>
                          {loadingBacktestKey === ds.datasetKey ? 'Loading...' : 'Load Verified into Backtester'}
                        </span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Dataset Raw CSV Preview & Sub-Range Selector */}
        {previewDataset && (
          <div className="rounded-lg bg-slate-950 border border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-white">
                  Raw Verified CSV Preview · {previewDataset.instrument} ({previewDataset.dataMode})
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  {previewData
                    ? `Showing first ${previewData.rows.length} of ${previewData.totalMatchedRows.toLocaleString()} rows`
                    : 'Loading CSV preview...'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <input
                  type="text"
                  value={subRangeStart}
                  onChange={(e) => setSubRangeStart(e.target.value)}
                  placeholder="Sub-range startUtc"
                  className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 w-44"
                />
                <span className="text-slate-500">→</span>
                <input
                  type="text"
                  value={subRangeEnd}
                  onChange={(e) => setSubRangeEnd(e.target.value)}
                  placeholder="Sub-range endUtc"
                  className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-slate-200 w-44"
                />
                <button
                  type="button"
                  onClick={() => void handleLoadIntoBacktester(previewDataset)}
                  className="px-2.5 py-1 rounded bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold cursor-pointer"
                >
                  Load Selected Window
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDataset(null);
                    setPreviewData(null);
                  }}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

            {previewLoading ? (
              <div className="text-xs text-slate-400 py-4">Reading verified CSV from disk...</div>
            ) : previewData && previewData.rows.length > 0 ? (
              <div className="max-h-64 overflow-auto border border-slate-800 rounded">
                <table className="w-full text-left text-[11px] font-mono">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      {previewData.headers.map((h) => (
                        <th key={h} className="px-2.5 py-1.5">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {previewData.rows.map((r, idx) => (
                      <tr key={idx} className="hover:bg-slate-900/40">
                        {previewData.headers.map((h) => (
                          <td key={h} className="px-2.5 py-1 text-slate-300">
                            {r[h] === null || r[h] === undefined ? 'null' : String(r[h])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        )}

        <div className="text-[11px] text-slate-500 font-mono">{storageNotes}</div>
      </div>
    </div>
  );
};
