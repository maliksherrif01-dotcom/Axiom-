/**
 * Axiom Quant AI - Market Dataset Selector & CSV Importer
 */

import React, { useEffect, useState } from 'react';
import { PRELOADED_DATASETS, parseCSVData, DatasetInfo } from '../lib/marketData';
import {
  getUseInternalStorage,
  setUseInternalStorage,
  listInternalDatasets,
  saveDatasetToInternalStorage,
  loadDatasetFromInternalStorage,
  deleteDatasetFromInternalStorage,
  clearAllInternalDatasets,
  getInternalStorageStats,
  setActiveInternalDatasetId,
  InternalDatasetMetadata,
  InternalStorageStats,
} from '../lib/localDataStorage';
import { authFetch, parseJsonSafe } from '../lib/authFetch';
import { triggerFileDownload } from '../lib/strategyExporter';
import { UniversalDeviceImporterModal } from './UniversalDeviceImporterModal';
import { OHLCVBar } from '../types/quant';
import {
  Database,
  Upload,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Globe,
  Loader2,
  HardDrive,
  Save,
  Trash2,
  Download,
  FileArchive,
} from 'lucide-react';

interface DatasetSelectorProps {
  currentSymbol: string;
  activeBars?: OHLCVBar[];
  onSelectDataset: (symbol: string, bars: OHLCVBar[], info: DatasetInfo) => void;
  activeDatasetInfo: DatasetInfo;
}

export const DatasetSelector: React.FC<DatasetSelectorProps> = ({
  currentSymbol,
  activeBars,
  onSelectDataset,
  activeDatasetInfo,
}) => {
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showUniversalImporter, setShowUniversalImporter] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [customName, setCustomName] = useState('CUSTOM_ALPHA');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeClass, setActiveClass] = useState<string>('ALL');

  // Internal Local Storage (browser localStorage) State
  const [useInternalStorage, setUseInternalStorageState] = useState<boolean>(() => getUseInternalStorage());
  const [showLocalStorageModal, setShowLocalStorageModal] = useState(false);
  const [storedDatasets, setStoredDatasets] = useState<InternalDatasetMetadata[]>(() => listInternalDatasets());
  const [storageStats, setStorageStats] = useState<InternalStorageStats>(() => getInternalStorageStats());
  const [storageFeedback, setStorageFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const refreshInternalStorageState = () => {
    setUseInternalStorageState(getUseInternalStorage());
    setStoredDatasets(listInternalDatasets());
    setStorageStats(getInternalStorageStats());
  };

  useEffect(() => {
    refreshInternalStorageState();
  }, [currentSymbol, activeDatasetInfo.barsCount]);

  // Dukascopy Historical Tick Feed State
  const [showDukascopyModal, setShowDukascopyModal] = useState(false);
  const [dukSymbol, setDukSymbol] = useState('EURUSD');
  const [dukDate, setDukDate] = useState('2024-02-05');
  const [dukHour, setDukHour] = useState(14);
  const [dukTf, setDukTf] = useState(1);
  const [dukLoading, setDukLoading] = useState(false);
  const [dukError, setDukError] = useState<string | null>(null);
  const [dukResult, setDukResult] = useState<{
    symbol: string;
    hourBucket: string;
    sourceUrl: string;
    cacheHit: boolean;
    transport: string;
    tickCount: number;
    summary: {
      avgSpreadBps: number;
      totalBidVolume: number;
      totalAskVolume: number;
    };
    ticks: Array<{
      timestamp: string;
      bid: number;
      ask: number;
      bidVolume: number;
      askVolume: number;
      spreadBps: number;
    }>;
    bars: OHLCVBar[];
    datasetInfo: DatasetInfo;
  } | null>(null);

  const assetClasses = [
    'ALL',
    'Indices',
    'Equities',
    'Commodities',
    'Forex Majors',
    'Forex Exotics',
    'Crypto',
    'Synthetic',
  ];

  const handleSelectPreloaded = (symbolKey: string) => {
    const dataset = PRELOADED_DATASETS[symbolKey];
    if (dataset) {
      onSelectDataset(symbolKey, dataset.bars, dataset.info);
    }
  };

  const handleParseAndLoadCSV = () => {
    setUploadError(null);
    try {
      const parsed = parseCSVData(csvText, customName);
      onSelectDataset(parsed.info.symbol, parsed.bars, parsed.info);
      setShowUploadModal(false);
      setCsvText('');
    } catch (err: any) {
      setUploadError(err.message || 'Failed to parse CSV file');
    }
  };

  const handleToggleInternalStorage = () => {
    const next = !useInternalStorage;
    setUseInternalStorage(next);
    setStorageFeedback({
      type: 'ok',
      text: next
        ? 'Internal Storage (localStorage) enabled: datasets and feed fetches can be saved and accessed locally.'
        : 'Internal Storage (localStorage) paused: dataset reads will bypass browser localStorage.',
    });
    refreshInternalStorageState();
  };

  const handleSaveActiveToInternalStorage = () => {
    setStorageFeedback(null);
    const barsToSave = activeBars && activeBars.length > 0 ? activeBars : PRELOADED_DATASETS[currentSymbol]?.bars;
    if (!barsToSave || barsToSave.length === 0) {
      setStorageFeedback({ type: 'err', text: 'No active bars available to save into localStorage.' });
      return;
    }
    try {
      const saved = saveDatasetToInternalStorage({
        symbol: currentSymbol,
        info: activeDatasetInfo,
        bars: barsToSave,
        sourceTag: 'MANUAL_SAVE',
      });
      setActiveInternalDatasetId(saved.id);
      setStorageFeedback({
        type: 'ok',
        text: `Saved ${saved.symbol} (${saved.barsCount} bars · ${(saved.sizeBytes / 1024).toFixed(1)} KB) to browser localStorage.`,
      });
      refreshInternalStorageState();
    } catch (err: any) {
      setStorageFeedback({ type: 'err', text: err?.message || 'Failed to save dataset to localStorage.' });
    }
  };

  return (
    <div className="p-4 rounded-lg bg-slate-900/60 border border-slate-800 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-semibold text-slate-200">Historical Market Dataset Universe</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleInternalStorage}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold rounded-md border transition-colors cursor-pointer ${
              useInternalStorage
                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/50 hover:bg-cyan-500/25'
                : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="Toggle browser localStorage data persistence and local read-through access"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Use Internal Storage: {useInternalStorage ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              refreshInternalStorageState();
              setShowLocalStorageModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-semibold text-slate-200 bg-slate-850 hover:bg-slate-800 border border-slate-700/80 rounded-md transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              Local Vault ({storageStats.datasetCount} · {(storageStats.totalBytes / 1024).toFixed(0)} KB)
            </span>
          </button>

          <button
            onClick={() => setShowDukascopyModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/40 rounded-md transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-emerald-400" />
            <span>Dukascopy Tick Feed (.bi5)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowUniversalImporter(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono font-bold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/50 rounded-md transition-colors cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5 text-cyan-400" />
            <span>Import Device Data (CSV / ZIP / All)</span>
          </button>

          <button
            onClick={() => setShowUploadModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-850 hover:bg-slate-800 border border-slate-700/80 rounded-md transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-cyan-400" />
            <span>Quick Paste CSV</span>
          </button>
        </div>
      </div>

      {/* Asset Class Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 pb-1 border-b border-slate-800/80">
        {assetClasses.map((cls) => (
          <button
            key={cls}
            type="button"
            onClick={() => setActiveClass(cls)}
            className={`px-2.5 py-1 text-[10px] font-mono font-semibold rounded transition-colors cursor-pointer ${
              activeClass === cls
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-slate-200'
            }`}
          >
            {cls}
          </button>
        ))}
      </div>

      {/* Dataset Picker Pill/Buttons */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {Object.entries(PRELOADED_DATASETS)
          .filter(([, item]) => activeClass === 'ALL' || item.info.assetClass === activeClass)
          .map(([key, item]) => {
            const isSelected = currentSymbol === key;
            return (
              <button
                key={key}
                onClick={() => handleSelectPreloaded(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                  isSelected
                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/50 shadow-sm'
                    : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                <span className="font-mono font-bold mr-1.5">{item.info.symbol}</span>
                <span className="opacity-80">({item.info.assetClass})</span>
              </button>
            );
          })}
      </div>

      {/* Persistent Synthetic Data Provenance Warning */}
      {(activeDatasetInfo.isSynthetic || activeDatasetInfo.dataOrigin === 'SYNTHETIC_GBM') && (
        <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/40 text-[11px] font-mono text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong className="text-amber-300">SYNTHETIC DATA ({activeDatasetInfo.dataOrigin || 'SYNTHETIC_GBM'}):</strong>{' '}
            Generated GBM series for research prototyping only — does <strong>NOT</strong> qualify as real-market validation. Upload a{' '}
            <code className="px-1 py-0.5 rounded bg-slate-900 text-cyan-300">HISTORICAL_CSV</code> or connect a{' '}
            <code className="px-1 py-0.5 rounded bg-slate-900 text-cyan-300">MARKET_FEED</code> for real-market validation.
          </span>
        </div>
      )}

      {/* Verified Real Market Feed Provenance Badge */}
      {activeDatasetInfo.dataOrigin === 'MARKET_FEED' && (
        <div className="p-2.5 rounded-md bg-emerald-500/10 border border-emerald-500/40 text-[11px] font-mono text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>
            <strong className="text-emerald-300">VERIFIED MARKET FEED ({activeDatasetInfo.dataOrigin}):</strong>{' '}
            Authentic historical Dukascopy tick data (Timestamp, Bid, Ask, Bid/Ask Volumes) persisted in PostgreSQL — qualifies for empirical validation.
          </span>
        </div>
      )}

      {/* Active Dataset Overview Metadata */}
      <div className="p-3 rounded-md bg-slate-950/70 border border-slate-800/80 text-xs font-mono flex flex-wrap items-center justify-between gap-4 text-slate-400">
        <div>
          <span className="text-slate-200 font-bold">{activeDatasetInfo.name}</span>
          <span aria-hidden="true" className="mx-2 text-slate-700">·</span>
          <span>{activeDatasetInfo.description}</span>
        </div>
        <div className="flex items-center gap-4 text-[11px] tabular-nums">
          <span>Bars: <strong className="text-slate-200">{activeDatasetInfo.barsCount}</strong></span>
          <span>Window: <strong className="text-slate-200">{activeDatasetInfo.startDate}</strong> to <strong className="text-slate-200">{activeDatasetInfo.endDate}</strong></span>
        </div>
      </div>

      {/* CSV Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <FileText className="w-4 h-4 text-cyan-400" />
                <span>Import Custom OHLCV Historical Price CSV</span>
              </div>
              <button
                onClick={() => setShowUploadModal(false)}
                className="text-slate-400 hover:text-slate-200 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-400 block mb-1">Asset Symbol Identifier</label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value.toUpperCase())}
                  className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                  placeholder="e.g. TSLA, ETH-USD, FOREX-EURUSD"
                />
              </div>

              <div>
                <label className="text-slate-400 block mb-1">Paste CSV Content (Header must contain Date, Close)</label>
                <textarea
                  rows={8}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder={`Date,Open,High,Low,Close,Volume
2023-01-03,130.28,130.90,124.17,125.07,112117500
2023-01-04,126.89,128.66,125.08,126.36,89113600
2023-01-05,127.13,127.77,124.76,125.02,87929400
...`}
                  className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded font-mono text-[11px] text-cyan-300 focus:outline-none focus:border-cyan-500"
                />
              </div>

              {uploadError && (
                <div className="p-2.5 rounded bg-rose-950/40 border border-rose-800 text-rose-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowUploadModal(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleParseAndLoadCSV}
                className="px-4 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded cursor-pointer"
              >
                Import & Backtest
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dukascopy Tick Feed Ingestion Modal */}
      {showDukascopyModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-emerald-500/40 rounded-lg max-w-3xl w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <Globe className="w-4 h-4 text-emerald-400" />
                <span>Dukascopy Historical Tick Feed (.bi5 Binary Infrastructure)</span>
              </div>
              <button
                onClick={() => setShowDukascopyModal(false)}
                className="text-slate-400 hover:text-slate-200 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
              <div>
                <label className="text-slate-400 block mb-1 font-mono text-[10px]">Instrument</label>
                <select
                  value={dukSymbol}
                  onChange={(e) => setDukSymbol(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                >
                  {['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCHF', 'USDCAD', 'USDZAR', 'USDMXN', 'XAUUSD', 'XAGUSD', 'US100'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-mono text-[10px]">UTC Date</label>
                <input
                  type="date"
                  value={dukDate}
                  onChange={(e) => setDukDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-mono text-[10px]">UTC Hour (0–23)</label>
                <input
                  type="number"
                  min={0}
                  max={23}
                  value={dukHour}
                  onChange={(e) => setDukHour(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-mono text-[10px]">Bar Aggregation</label>
                <select
                  value={dukTf}
                  onChange={(e) => setDukTf(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                >
                  <option value={1}>M1 (1 min)</option>
                  <option value={5}>M5 (5 min)</option>
                  <option value={15}>M15 (15 min)</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  onClick={async () => {
                    setDukError(null);
                    setDukLoading(true);
                    try {
                      const res = await authFetch('/api/data/dukascopy/fetch', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          symbol: dukSymbol,
                          dateYmd: dukDate,
                          hourUtc: dukHour,
                          timeframeMinutes: dukTf,
                        }),
                      });
                      const { data, errorMessage } = await parseJsonSafe(res);
                      if (!res.ok || !data) {
                        throw new Error(errorMessage || data?.error || `Failed to fetch Dukascopy ticks (HTTP ${res.status})`);
                      }
                      if (data.tickCount === 0) {
                        setDukError(
                          `No Dukascopy ticks recorded for ${dukSymbol} on ${dukDate} at ${String(dukHour).padStart(2, '0')}:00 UTC (market may be closed/weekend). Try a weekday London/NY session (e.g. 2024-02-05 at 14:00 UTC).`
                        );
                        setDukResult(null);
                      } else {
                        setDukResult(data);
                      }
                    } catch (err: any) {
                      setDukError(err?.message || 'Dukascopy fetch failed');
                    } finally {
                      setDukLoading(false);
                    }
                  }}
                  disabled={dukLoading}
                  className="w-full px-3 py-1.5 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-50 text-slate-950 font-mono font-bold rounded flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {dukLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  <span>{dukLoading ? 'Fetching...' : 'Fetch Ticks'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded bg-slate-950/70 border border-slate-800 text-[11px] font-mono">
              <span className="text-slate-400">
                Or import local Dukascopy <code className="text-emerald-300">.bi5</code> binary / Tick CSV (<code className="text-cyan-300">Timestamp,Bid,Ask,BidVolume,AskVolume</code>):
              </span>
              <label className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 cursor-pointer">
                <span>Upload .bi5 / CSV</span>
                <input
                  type="file"
                  accept=".bi5,.csv,.txt"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setDukError(null);
                    setDukLoading(true);
                    try {
                      const isBi5 = file.name.toLowerCase().endsWith('.bi5');
                      let payload = '';
                      if (isBi5) {
                        const buf = await file.arrayBuffer();
                        const bytes = new Uint8Array(buf);
                        let bin = '';
                        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
                        payload = btoa(bin);
                      } else {
                        payload = await file.text();
                      }
                      const res = await authFetch('/api/data/dukascopy/import', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          symbol: dukSymbol,
                          format: isBi5 ? 'BI5_BASE64' : 'CSV',
                          payload,
                          dateYmd: dukDate,
                          hourUtc: dukHour,
                          timeframeMinutes: dukTf,
                        }),
                      });
                      const { data, errorMessage } = await parseJsonSafe(res);
                      if (!res.ok || !data) {
                        throw new Error(errorMessage || data?.error || `Import failed (HTTP ${res.status})`);
                      }
                      setDukResult(data);
                    } catch (err: any) {
                      setDukError(err?.message || 'File import failed');
                    } finally {
                      setDukLoading(false);
                      e.target.value = '';
                    }
                  }}
                />
              </label>
            </div>

            {dukError && (
              <div className="p-2.5 rounded bg-rose-950/40 border border-rose-800 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{dukError}</span>
              </div>
            )}

            {dukResult && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <span className="text-slate-500 block">Ticks Decoded</span>
                    <strong className="text-white">{dukResult.tickCount.toLocaleString()}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <span className="text-slate-500 block">Avg Spread</span>
                    <strong className="text-cyan-300">{dukResult.summary.avgSpreadBps} bps</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <span className="text-slate-500 block">Total Bid Vol</span>
                    <strong className="text-emerald-300">{dukResult.summary.totalBidVolume.toLocaleString()}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <span className="text-slate-500 block">Total Ask Vol</span>
                    <strong className="text-amber-300">{dukResult.summary.totalAskVolume.toLocaleString()}</strong>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto rounded border border-slate-800 bg-slate-950">
                  <table className="w-full text-left text-[11px] font-mono">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Timestamp (UTC)</th>
                        <th className="px-2.5 py-1.5">Bid</th>
                        <th className="px-2.5 py-1.5">Ask</th>
                        <th className="px-2.5 py-1.5">Bid Vol</th>
                        <th className="px-2.5 py-1.5">Ask Vol</th>
                        <th className="px-2.5 py-1.5">Spread (bps)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900 text-slate-200">
                      {dukResult.ticks.slice(0, 50).map((t, idx) => (
                        <tr key={idx}>
                          <td className="px-2.5 py-1 text-slate-400">{t.timestamp}</td>
                          <td className="px-2.5 py-1 text-emerald-300">{t.bid}</td>
                          <td className="px-2.5 py-1 text-rose-300">{t.ask}</td>
                          <td className="px-2.5 py-1">{t.bidVolume}</td>
                          <td className="px-2.5 py-1">{t.askVolume}</td>
                          <td className="px-2.5 py-1 text-cyan-300">{t.spreadBps}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] font-mono text-slate-400">
                    Source: {dukResult.cacheHit ? 'PostgreSQL Tick Cache' : dukResult.transport} · {dukResult.bars.length} aggregated M{dukTf} bars
                    {useInternalStorage ? ' · Auto-syncs to localStorage' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        try {
                          const saved = saveDatasetToInternalStorage({
                            id: `${dukResult.symbol}__DUKASCOPY_M${dukTf}`,
                            symbol: dukResult.symbol,
                            info: dukResult.datasetInfo,
                            bars: dukResult.bars,
                            sourceTag: 'DUKASCOPY_BI5',
                            tickCount: dukResult.tickCount,
                            dukascopySummary: {
                              ...dukResult.summary,
                              hourBucket: dukResult.hourBucket,
                            },
                            ticksSample: dukResult.ticks,
                          });
                          setStorageFeedback({
                            type: 'ok',
                            text: `Saved Dukascopy ${saved.symbol} (${dukResult.tickCount} ticks / ${saved.barsCount} M${dukTf} bars) to localStorage.`,
                          });
                          refreshInternalStorageState();
                        } catch (err: any) {
                          setDukError(err?.message || 'Failed to save Dukascopy data to localStorage.');
                        }
                      }}
                      disabled={dukResult.bars.length === 0}
                      className="px-3 py-1.5 text-xs font-mono font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-cyan-300 border border-slate-700 rounded cursor-pointer"
                    >
                      Save to Local Storage
                    </button>
                    <button
                      onClick={() => {
                        if (dukResult.bars.length > 0) {
                          if (useInternalStorage) {
                            try {
                              const saved = saveDatasetToInternalStorage({
                                id: `${dukResult.symbol}__DUKASCOPY_M${dukTf}`,
                                symbol: dukResult.symbol,
                                info: dukResult.datasetInfo,
                                bars: dukResult.bars,
                                sourceTag: 'DUKASCOPY_BI5',
                                tickCount: dukResult.tickCount,
                                dukascopySummary: {
                                  ...dukResult.summary,
                                  hourBucket: dukResult.hourBucket,
                                },
                                ticksSample: dukResult.ticks,
                              });
                              setActiveInternalDatasetId(saved.id);
                              refreshInternalStorageState();
                            } catch {
                              // Non-fatal if browser quota is reached
                            }
                          }
                          onSelectDataset(dukResult.symbol, dukResult.bars, dukResult.datasetInfo);
                          setShowDukascopyModal(false);
                        }
                      }}
                      disabled={dukResult.bars.length === 0}
                      className="px-4 py-1.5 text-xs font-mono font-bold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-slate-950 rounded cursor-pointer"
                    >
                      Load into AXIOM (MARKET_FEED)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Internal Local Storage Vault Modal */}
      {showLocalStorageModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-cyan-500/40 rounded-lg max-w-3xl w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                <HardDrive className="w-4 h-4 text-cyan-400" />
                <span>Internal Data Storage (Browser localStorage Access)</span>
              </div>
              <button
                type="button"
                onClick={() => setShowLocalStorageModal(false)}
                className="text-slate-400 hover:text-slate-200 text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
              <div className="space-y-1">
                <div className="text-slate-200 font-bold">
                  Mode:{' '}
                  <span className={useInternalStorage ? 'text-emerald-400' : 'text-amber-400'}>
                    {useInternalStorage ? 'INTERNAL STORAGE ACTIVE' : 'PAUSED (NETWORK / MEMORY ONLY)'}
                  </span>
                </div>
                <div className="text-[11px] text-slate-400">
                  {storageStats.datasetCount} stored dataset(s) · {(storageStats.totalBytes / 1024).toFixed(1)} KB / {(storageStats.quotaHintBytes / 1024).toFixed(0)} KB ({storageStats.usagePct}%)
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleInternalStorage}
                  className={`px-3 py-1.5 rounded font-bold border cursor-pointer ${
                    useInternalStorage
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {useInternalStorage ? 'Disable Internal Storage' : 'Enable Internal Storage'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowLocalStorageModal(false);
                    setShowUniversalImporter(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded font-bold bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40 cursor-pointer"
                >
                  <FileArchive className="w-3.5 h-3.5" />
                  <span>Import from Device</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveActiveToInternalStorage}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Active ({currentSymbol})</span>
                </button>
                {storedDatasets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearAllInternalDatasets();
                      setStorageFeedback({ type: 'ok', text: 'Cleared all datasets from browser localStorage.' });
                      refreshInternalStorageState();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-cyan-400 transition-all"
                style={{ width: `${Math.min(100, storageStats.usagePct)}%` }}
              />
            </div>

            {storageFeedback && (
              <div
                className={`p-2.5 rounded text-xs font-mono flex items-center gap-2 border ${
                  storageFeedback.type === 'ok'
                    ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-950/40 border-rose-800 text-rose-300'
                }`}
              >
                {storageFeedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{storageFeedback.text}</span>
              </div>
            )}

            {storedDatasets.length === 0 ? (
              <div className="p-6 rounded-lg bg-slate-950/60 border border-slate-800 text-center text-xs font-mono text-slate-400">
                No datasets saved in browser localStorage yet. Click <strong className="text-cyan-300">Save Active ({currentSymbol})</strong> above, upload a CSV, or ingest Dukascopy ticks to store locally for offline / instant access.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {storedDatasets.map((item) => {
                  const origin = item.info.dataOrigin || (item.info.isSynthetic ? 'SYNTHETIC_GBM' : 'HISTORICAL_CSV');
                  const originBadgeClass =
                    origin === 'MARKET_FEED'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                      : origin === 'HISTORICAL_CSV'
                      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg bg-slate-950/80 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-white">{item.symbol}</strong>
                          <span className={`px-1.5 py-0.5 text-[10px] rounded border ${originBadgeClass}`}>
                            {origin}
                          </span>
                          <span className="text-[10px] text-slate-500">{item.sourceTag}</span>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {item.barsCount} bars
                          {item.tickCount ? ` · ${item.tickCount.toLocaleString()} raw ticks` : ''}
                          {item.dukascopySummary ? ` · Avg spread ${item.dukascopySummary.avgSpreadBps} bps` : ''}
                          {' · '}
                          {(item.sizeBytes / 1024).toFixed(1)} KB
                          {' · '}
                          Saved {new Date(item.savedAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const loaded = loadDatasetFromInternalStorage(item.id);
                            if (!loaded) {
                              setStorageFeedback({ type: 'err', text: `Could not read ${item.id} from localStorage.` });
                              return;
                            }
                            setActiveInternalDatasetId(item.id);
                            onSelectDataset(loaded.meta.symbol, loaded.bars, loaded.meta.info);
                            setShowLocalStorageModal(false);
                          }}
                          className="px-3 py-1 bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold rounded cursor-pointer"
                        >
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const loaded = loadDatasetFromInternalStorage(item.id);
                            if (!loaded) return;
                            triggerFileDownload(
                              JSON.stringify(loaded, null, 2),
                              `${item.symbol.toLowerCase()}_local_storage.json`,
                              'application/json'
                            );
                          }}
                          className="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded cursor-pointer"
                          title="Export dataset & tick snapshot as JSON"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            deleteDatasetFromInternalStorage(item.id);
                            setStorageFeedback({ type: 'ok', text: `Deleted ${item.symbol} from localStorage.` });
                            refreshInternalStorageState();
                          }}
                          className="p-1.5 bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-800/60 rounded cursor-pointer"
                          title="Delete from localStorage"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Universal Cross-Device Importer, Archive Extractor & Data Analyser */}
      <UniversalDeviceImporterModal
        isOpen={showUniversalImporter}
        onClose={() => setShowUniversalImporter(false)}
        defaultSymbol={currentSymbol}
        onSelectDataset={onSelectDataset}
        onSavedToVault={refreshInternalStorageState}
      />
    </div>
  );
};
