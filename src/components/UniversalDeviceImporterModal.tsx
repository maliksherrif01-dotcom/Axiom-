/**
 * AXIOM Universal Cross-Device Data Importer, Archive Extractor & Quality Analyser
 *
 * Supports Desktop, iOS Files, and Android Internal Storage imports across all major formats:
 * CSV, TSV, TXT, JSON, JSONL/NDJSON, ZIP archives (multi-file recursive decompression), and Dukascopy .bi5 binaries.
 */

import React, { useRef, useState } from 'react';
import { OHLCVBar } from '../types/quant';
import { DatasetInfo } from '../lib/marketData';
import {
  extractMultipleFileBuffers,
  extractTextContent,
  UniversalExtractionResult,
  ExtractedTick,
} from '../lib/universalFileExtractor';
import {
  analyzeExtractedDataset,
  AnalyzedDatasetReport,
} from '../lib/universalDataAnalyzer';
import {
  getUseInternalStorage,
  saveDatasetToInternalStorage,
  setActiveInternalDatasetId,
} from '../lib/localDataStorage';
import { authFetch, parseJsonSafe } from '../lib/authFetch';
import { triggerFileDownload } from '../lib/strategyExporter';
import {
  Upload,
  FileArchive,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  HardDrive,
  Download,
  BarChart3,
  ShieldCheck,
  Smartphone,
  FileCode,
  Activity,
} from 'lucide-react';

interface UniversalDeviceImporterModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSymbol?: string;
  onSelectDataset: (symbol: string, bars: OHLCVBar[], info: DatasetInfo) => void;
  onSavedToVault?: () => void;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

function inferBi5DateAndHour(
  entryName: string,
  fallbackDateYmd: string,
  fallbackHourUtc: number
): { dateYmd: string; hourUtc: number } {
  let dateYmd = fallbackDateYmd;
  let hourUtc = fallbackHourUtc;

  // Check ISO folder structure: YYYY-MM-DD/HHh_ticks.bi5 or YYYY/MM/DD/HHh_ticks.bi5
  const ymdMatch = entryName.match(/(\d{4})[-_/](\d{2})[-_/](\d{2})/);
  if (ymdMatch) {
    dateYmd = `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  }
  const hourMatch = entryName.match(/(?:^|[-_/])(\d{1,2})h(?:_ticks)?\.bi5$/i);
  if (hourMatch) {
    const parsedHour = parseInt(hourMatch[1], 10);
    if (Number.isFinite(parsedHour) && parsedHour >= 0 && parsedHour <= 23) {
      hourUtc = parsedHour;
    }
  }
  return { dateYmd, hourUtc };
}

function inferSymbolFromFilename(fileName: string, fallback: string): string {
  const base = fileName
    .split('/')
    .pop()
    ?.replace(/\.[^.]+$/, '')
    .toUpperCase() || '';
  const fxOrCrypto = base.match(
    /(EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|EURGBP|EURJPY|XAUUSD|XAGUSD|BTCUSDT|ETHUSDT|SOLUSDT|BNBUSDT|BTC-USD|ETH-USD|SPY|QQQ|AAPL|MSFT|NVDA|TSLA|US100|US500)/
  );
  if (fxOrCrypto) return fxOrCrypto[1];
  const cleaned = base.replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  return cleaned && cleaned !== 'TICKS' && !/^\d+H_TICKS$/.test(cleaned)
    ? cleaned
    : fallback;
}

export const UniversalDeviceImporterModal: React.FC<UniversalDeviceImporterModalProps> = ({
  isOpen,
  onClose,
  defaultSymbol = 'EURUSD',
  onSelectDataset,
  onSavedToVault,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputMode, setInputMode] = useState<'FILES' | 'PASTE'>('FILES');
  const [symbolHint, setSymbolHint] = useState<string>(defaultSymbol || 'EURUSD');
  const [timeframeMinutes, setTimeframeMinutes] = useState<number>(1);
  const [bi5DateYmd, setBi5DateYmd] = useState<string>('2024-02-05');
  const [bi5HourUtc, setBi5HourUtc] = useState<number>(14);

  const [pastedText, setPastedText] = useState<string>('');
  const [pasteFormat, setPasteFormat] = useState<'CSV' | 'TSV' | 'JSON' | 'JSONL'>('CSV');

  const [isDragging, setIsDragging] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [extraction, setExtraction] = useState<UniversalExtractionResult | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzedDatasetReport | null>(null);
  const [previewTab, setPreviewTab] = useState<'BARS' | 'TICKS'>('BARS');

  if (!isOpen) return null;

  const decodeBi5ViaServer = async (
    entryName: string,
    buf: Uint8Array,
    targetSymbol: string
  ): Promise<ExtractedTick[]> => {
    const { dateYmd, hourUtc } = inferBi5DateAndHour(entryName, bi5DateYmd, bi5HourUtc);
    const payload = uint8ToBase64(buf);
    const resp = await authFetch('/api/data/dukascopy/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: targetSymbol,
        format: 'BI5_BASE64',
        payload,
        dateYmd,
        hourUtc,
        timeframeMinutes,
      }),
    });
    const { data, errorMessage } = await parseJsonSafe(resp);
    if (!resp.ok || !data) {
      throw new Error(errorMessage || data?.error || `Failed to decode .bi5 binary (${entryName})`);
    }
    return (data.ticks || []) as ExtractedTick[];
  };

  const processSelectedFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setErrorMsg(null);
    setStatusMsg(null);
    setIsExtracting(true);

    try {
      const resolvedSymbol = (
        symbolHint.trim() && symbolHint.trim() !== 'IMPORTED'
          ? symbolHint.trim()
          : inferSymbolFromFilename(files[0].name, 'EURUSD')
      ).toUpperCase();

      const buffers = await Promise.all(
        files.map(async (f) => ({
          fileName: f.name,
          bytes: new Uint8Array(await f.arrayBuffer()),
        }))
      );

      const res = await extractMultipleFileBuffers(buffers, {
        symbolHint: resolvedSymbol,
        timeframeMinutes,
        bi5Decoder: (entryName, buf) => decodeBi5ViaServer(entryName, buf, resolvedSymbol),
      });

      const report = analyzeExtractedDataset(res.mergedBars, res.mergedTicks);
      setExtraction(res);
      setAnalysis(report);
      setPreviewTab(res.mergedTicks.length > 0 ? 'TICKS' : 'BARS');
      setStatusMsg(
        `Extracted ${res.mergedBars.length.toLocaleString()} OHLCV bars${
          res.mergedTicks.length > 0 ? ` and ${res.mergedTicks.length.toLocaleString()} raw ticks` : ''
        } across ${res.entries.length} file entry(ies).`
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to extract or analyze the selected device file(s).');
      setExtraction(null);
      setAnalysis(null);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleAnalyzePastedText = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (!pastedText.trim()) {
      setErrorMsg('Paste CSV, TSV, JSON, or JSONL data before extracting.');
      return;
    }

    setIsExtracting(true);
    try {
      const cleanSymbol = (symbolHint.trim() || 'IMPORTED').toUpperCase();
      const virtualName = `${cleanSymbol.toLowerCase()}.${pasteFormat.toLowerCase()}`;
      const entry = extractTextContent(pastedText, virtualName, cleanSymbol, timeframeMinutes);
      const ticks = entry.ticks || [];
      const res: UniversalExtractionResult = {
        archiveName: `Clipboard (${pasteFormat})`,
        totalFilesScanned: 1,
        entries: [entry],
        mergedBars: entry.bars,
        mergedTicks: ticks,
        symbol: cleanSymbol,
        datasetInfo: {
          symbol: cleanSymbol,
          name: `${cleanSymbol} (${pasteFormat} Paste Import)`,
          assetClass: cleanSymbol.includes('BTC') || cleanSymbol.includes('ETH') || cleanSymbol.endsWith('USDT')
            ? 'Crypto'
            : cleanSymbol.includes('USD') || cleanSymbol.startsWith('XAU') || cleanSymbol.startsWith('XAG')
            ? 'Forex Majors'
            : 'Equities',
          description: `Extracted ${entry.bars.length} bars from pasted ${pasteFormat} payload.`,
          startDate: entry.bars[0].date,
          endDate: entry.bars[entry.bars.length - 1].date,
          barsCount: entry.bars.length,
          dataOrigin: entry.schema === 'OHLCV_BARS' ? 'HISTORICAL_CSV' : 'MARKET_FEED',
          isSynthetic: false,
          qualifiesForRealMarketValidation: true,
        },
        warnings: entry.warnings,
      };
      const report = analyzeExtractedDataset(res.mergedBars, res.mergedTicks);
      setExtraction(res);
      setAnalysis(report);
      setPreviewTab(ticks.length > 0 ? 'TICKS' : 'BARS');
      setStatusMsg(`Parsed & analyzed ${res.mergedBars.length} bars from ${pasteFormat} text.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to parse pasted content.');
      setExtraction(null);
      setAnalysis(null);
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSaveToVault = () => {
    if (!extraction) return;
    try {
      const saved = saveDatasetToInternalStorage({
        id: `${extraction.symbol}__DEVICE_IMPORT_M${timeframeMinutes}`,
        symbol: extraction.symbol,
        info: extraction.datasetInfo,
        bars: extraction.mergedBars,
        sourceTag: extraction.datasetInfo.dataOrigin === 'MARKET_FEED' ? 'DUKASCOPY_BI5' : 'CSV_IMPORT',
        tickCount: extraction.mergedTicks.length || undefined,
        ticksSample: extraction.mergedTicks.length > 0 ? extraction.mergedTicks : undefined,
      });
      setActiveInternalDatasetId(saved.id);
      setStatusMsg(
        `Saved ${saved.symbol} (${saved.barsCount} bars · ${(saved.sizeBytes / 1024).toFixed(1)} KB) to Local Vault.`
      );
      onSavedToVault?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save extracted dataset to browser localStorage.');
    }
  };

  const handleLoadIntoAxiom = () => {
    if (!extraction) return;
    if (getUseInternalStorage()) {
      try {
        const saved = saveDatasetToInternalStorage({
          id: `${extraction.symbol}__DEVICE_IMPORT_M${timeframeMinutes}`,
          symbol: extraction.symbol,
          info: extraction.datasetInfo,
          bars: extraction.mergedBars,
          sourceTag: extraction.datasetInfo.dataOrigin === 'MARKET_FEED' ? 'DUKASCOPY_BI5' : 'CSV_IMPORT',
          tickCount: extraction.mergedTicks.length || undefined,
          ticksSample: extraction.mergedTicks.length > 0 ? extraction.mergedTicks : undefined,
        });
        setActiveInternalDatasetId(saved.id);
        onSavedToVault?.();
      } catch {
        // Non-fatal if browser quota reached
      }
    }
    onSelectDataset(extraction.symbol, extraction.mergedBars, extraction.datasetInfo);
    onClose();
  };

  const handleExportCleanedCsv = () => {
    if (!extraction) return;
    const header = 'date,open,high,low,close,volume';
    const rows = extraction.mergedBars.map(
      (b) => `${b.date},${b.open},${b.high},${b.low},${b.close},${b.volume}`
    );
    triggerFileDownload(
      [header, ...rows].join('\n'),
      `${extraction.symbol.toLowerCase()}_extracted_clean.csv`,
      'text/csv'
    );
  };

  const handleExportAnalysisJson = () => {
    if (!extraction || !analysis) return;
    triggerFileDownload(
      JSON.stringify(
        {
          archiveName: extraction.archiveName,
          symbol: extraction.symbol,
          datasetInfo: extraction.datasetInfo,
          entries: extraction.entries.map((e) => ({
            fileName: e.fileName,
            format: e.format,
            schema: e.schema,
            sizeBytes: e.sizeBytes,
            barsCount: e.bars.length,
            ticksCount: e.ticks?.length || 0,
            warnings: e.warnings,
          })),
          analysis,
        },
        null,
        2
      ),
      `${extraction.symbol.toLowerCase()}_data_analysis_report.json`,
      'application/json'
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-cyan-500/40 rounded-xl max-w-5xl w-full p-4 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
              <FileArchive className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Universal Internal Storage Importer · Extractor &amp; Data Analyser</span>
            </div>
            <p className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5">
              <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                Cross-device support (Desktop, iOS Files, Android Storage): CSV, TSV, TXT, ZIP archives, JSON, JSONL, &amp; Dukascopy .bi5
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-mono cursor-pointer"
          >
            ✕ Close
          </button>
        </div>

        {/* Mode Tabs & Extraction Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs font-mono">
          <div className="lg:col-span-4 flex items-center gap-1.5 bg-slate-950 p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setInputMode('FILES')}
              className={`flex-1 py-1.5 px-2.5 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                inputMode === 'FILES'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Device Files / ZIP
            </button>
            <button
              type="button"
              onClick={() => setInputMode('PASTE')}
              className={`flex-1 py-1.5 px-2.5 rounded text-[11px] font-bold cursor-pointer transition-colors ${
                inputMode === 'PASTE'
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Paste CSV / JSON
            </button>
          </div>

          <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">Symbol Hint</label>
              <input
                type="text"
                value={symbolHint}
                onChange={(e) => setSymbolHint(e.target.value.toUpperCase())}
                placeholder="EURUSD, XAUUSD, BTCUSDT"
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-cyan-300 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">Tick → Bar TF</label>
              <select
                value={timeframeMinutes}
                onChange={(e) => setTimeframeMinutes(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs"
              >
                <option value={1}>M1 (1 min)</option>
                <option value={5}>M5 (5 min)</option>
                <option value={15}>M15 (15 min)</option>
                <option value={60}>H1 (60 min)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">.bi5 UTC Date</label>
              <input
                type="date"
                value={bi5DateYmd}
                onChange={(e) => setBi5DateYmd(e.target.value)}
                className="w-full px-2 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-500 mb-0.5">.bi5 UTC Hour</label>
              <input
                type="number"
                min={0}
                max={23}
                value={bi5HourUtc}
                onChange={(e) => setBi5HourUtc(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200 text-xs"
              />
            </div>
          </div>
        </div>

        {/* File Dropzone or Paste Area */}
        {inputMode === 'FILES' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                void processSelectedFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`p-6 rounded-xl border-2 border-dashed text-center cursor-pointer transition-colors space-y-2 ${
              isDragging
                ? 'border-cyan-400 bg-cyan-500/10'
                : 'border-slate-700 bg-slate-950/70 hover:border-cyan-500/60 hover:bg-slate-950'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".csv,.tsv,.txt,.zip,.bi5,.json,.jsonl,.ndjson,text/csv,text/plain,application/json,application/zip,application/x-zip-compressed,application/octet-stream"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void processSelectedFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />

            {isExtracting ? (
              <div className="flex flex-col items-center gap-2 py-2 text-cyan-300 font-mono text-xs">
                <Loader2 className="w-7 h-7 animate-spin" />
                <span>Decompressing archive &amp; running quantitative integrity analyser...</span>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-center gap-2 text-cyan-400">
                  <Upload className="w-6 h-6" />
                  <FileArchive className="w-6 h-6 text-emerald-400" />
                  <FileSpreadsheet className="w-6 h-6 text-amber-300" />
                </div>
                <div className="text-xs sm:text-sm font-semibold text-slate-100">
                  Tap to browse device internal storage or drag &amp; drop files here
                </div>
                <div className="text-[11px] font-mono text-slate-400 max-w-2xl mx-auto">
                  Supports single or multi-file batch selection:{' '}
                  <span className="text-cyan-300">.zip</span> archives,{' '}
                  <span className="text-cyan-300">.csv / .tsv / .txt</span> (Dukascopy ticks, MT4/MT5, TradingView, Yahoo, generic OHLCV),{' '}
                  <span className="text-cyan-300">.json / .jsonl</span> (Binance Klines, Vault snapshots), and{' '}
                  <span className="text-emerald-300">.bi5</span> (Dukascopy LZMA binary).
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2.5 text-xs font-mono">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Select format and paste raw text from clipboard:</span>
              <div className="flex items-center gap-1.5">
                {(['CSV', 'TSV', 'JSON', 'JSONL'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setPasteFormat(fmt)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-bold cursor-pointer ${
                      pasteFormat === fmt
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={6}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              placeholder={`Timestamp,Bid,Ask,BidVolume,AskVolume\n2024-02-05T14:00:00.120Z,1.07421,1.07429,2.5,1.8\n...`}
              className="w-full p-2.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] text-cyan-300 focus:outline-none focus:border-cyan-500"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleAnalyzePastedText}
                disabled={isExtracting}
                className="px-4 py-1.5 rounded bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
              >
                {isExtracting ? 'Extracting...' : 'Extract & Analyze Payload'}
              </button>
            </div>
          </div>
        )}

        {/* Status & Errors */}
        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-700 text-xs font-mono text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && !errorMsg && (
          <div className="p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-200 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Extracted Manifest + Analyser Report */}
        {extraction && analysis && (
          <div className="space-y-4">
            {/* Archive / File Extractor Breakdown */}
            <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5 font-mono text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-white">
                  <FileCode className="w-4 h-4 text-cyan-400" />
                  <span>Data Extractor Manifest · {extraction.archiveName}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-slate-300">
                    Scanned: {extraction.totalFilesScanned} file(s)
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
                    Origin: {extraction.datasetInfo.dataOrigin}
                  </span>
                </div>
              </div>

              <div className="max-h-36 overflow-y-auto rounded border border-slate-800">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5">Extracted File</th>
                      <th className="px-2.5 py-1.5">Format</th>
                      <th className="px-2.5 py-1.5">Detected Schema</th>
                      <th className="px-2.5 py-1.5 text-right">OHLCV Bars</th>
                      <th className="px-2.5 py-1.5 text-right">Raw Ticks</th>
                      <th className="px-2.5 py-1.5 text-right">Size</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900 text-slate-200">
                    {extraction.entries.map((e, idx) => (
                      <tr key={idx}>
                        <td className="px-2.5 py-1 text-cyan-300 truncate max-w-[220px]">{e.fileName}</td>
                        <td className="px-2.5 py-1">{e.format}</td>
                        <td className="px-2.5 py-1 text-emerald-300">{e.schema}</td>
                        <td className="px-2.5 py-1 text-right font-bold">{e.bars.length.toLocaleString()}</td>
                        <td className="px-2.5 py-1 text-right text-slate-400">
                          {e.ticks ? e.ticks.length.toLocaleString() : '—'}
                        </td>
                        <td className="px-2.5 py-1 text-right text-slate-400">
                          {(e.sizeBytes / 1024).toFixed(1)} KB
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {extraction.warnings.length > 0 && (
                <div className="p-2 rounded bg-amber-950/30 border border-amber-500/40 text-[10px] text-amber-200 space-y-0.5">
                  {extraction.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </div>

            {/* Data Analyser Diagnostic Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 font-mono text-xs">
              {/* Integrity & Readiness */}
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-white">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Data Analyser · Integrity &amp; Readiness</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      analysis.readiness === 'VALIDATED_FOR_BACKTEST'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : analysis.readiness === 'NEEDS_CLEANING'
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                    }`}
                  >
                    {analysis.readiness} · {analysis.qualityScore}/100
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Cadence</span>
                    <strong className="text-cyan-300">{analysis.inferredCadence}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Total Bars</span>
                    <strong className="text-white">{analysis.totalBars.toLocaleString()}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Completeness</span>
                    <strong className="text-emerald-400">{analysis.completenessPct}%</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">5σ Jumps</span>
                    <strong className={analysis.integrity.fiveSigmaJumps > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                      {analysis.integrity.fiveSigmaJumps}
                    </strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Duplicate TS</span>
                    <strong className={analysis.integrity.duplicateTimestamps > 0 ? 'text-amber-300' : 'text-white'}>
                      {analysis.integrity.duplicateTimestamps}
                    </strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Invalid OHLC</span>
                    <strong className={analysis.integrity.invalidOhlcRows > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                      {analysis.integrity.invalidOhlcRows}
                    </strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Gap Anomalies</span>
                    <strong className="text-white">{analysis.integrity.gapAnomalies}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Zero Vol Bars</span>
                    <strong className="text-slate-300">{analysis.integrity.zeroVolumeBars}</strong>
                  </div>
                </div>

                <div className="text-[10px] text-slate-400">
                  Window (UTC): <strong className="text-slate-200">{analysis.startDateUtc}</strong> →{' '}
                  <strong className="text-slate-200">{analysis.endDateUtc}</strong>
                </div>
              </div>

              {/* Statistical Profile & Tick Microstructure */}
              <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-white">
                    <BarChart3 className="w-4 h-4 text-cyan-400" />
                    <span>Statistical &amp; Regime Diagnostics</span>
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/40">
                    {analysis.statistics.regime}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Ann. Volatility</span>
                    <strong className="text-white">{analysis.statistics.annualizedVolPct}%</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Lag-1 Autocorr</span>
                    <strong className="text-cyan-300">{analysis.statistics.lag1Autocorrelation}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Variance Ratio VR(5)</span>
                    <strong className="text-white">{analysis.statistics.varianceRatio5}</strong>
                  </div>
                  <div className="p-2 rounded bg-slate-900 border border-slate-800">
                    <span className="text-[10px] text-slate-500 block">Excess Kurtosis</span>
                    <strong className="text-amber-300">{analysis.statistics.excessKurtosis}</strong>
                  </div>
                </div>

                {analysis.microstructure && (
                  <div className="p-2.5 rounded-lg bg-emerald-950/20 border border-emerald-500/30 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                    <div>
                      <span className="text-slate-400 block">Raw Ticks</span>
                      <strong className="text-emerald-300">
                        {analysis.microstructure.tickCount.toLocaleString()}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Spread Avg / P95</span>
                      <strong className="text-cyan-300">
                        {analysis.microstructure.avgSpreadBps} / {analysis.microstructure.p95SpreadBps} bps
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Bid/Ask Imbalance</span>
                      <strong className="text-white">{analysis.microstructure.volumeImbalancePct}%</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Density</span>
                      <strong className="text-amber-300">{analysis.microstructure.avgTicksPerMinute} ticks/min</strong>
                    </div>
                  </div>
                )}

                <div className="space-y-1 text-[10px] text-slate-300 font-sans">
                  {analysis.recommendations.map((rec, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <Activity className="w-3 h-3 text-cyan-400 shrink-0 mt-0.5" />
                      <span>{rec}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Preview Table */}
            <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden font-mono text-[11px]">
              <div className="flex items-center justify-between px-3 py-2 bg-slate-900/90 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('BARS')}
                    className={`px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                      previewTab === 'BARS'
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Aggregated OHLCV Bars ({extraction.mergedBars.length.toLocaleString()})
                  </button>
                  {extraction.mergedTicks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewTab('TICKS')}
                      className={`px-2.5 py-1 rounded text-[10px] font-bold cursor-pointer ${
                        previewTab === 'TICKS'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Raw Bid/Ask Ticks ({extraction.mergedTicks.length.toLocaleString()})
                    </button>
                  )}
                </div>
                <span className="text-[10px] text-slate-500">Showing first 100 rows</span>
              </div>

              <div className="max-h-48 overflow-y-auto">
                {previewTab === 'TICKS' && extraction.mergedTicks.length > 0 ? (
                  <table className="w-full text-left">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1">Timestamp (UTC)</th>
                        <th className="px-2.5 py-1">Bid</th>
                        <th className="px-2.5 py-1">Ask</th>
                        <th className="px-2.5 py-1">Bid Vol</th>
                        <th className="px-2.5 py-1">Ask Vol</th>
                        <th className="px-2.5 py-1">Spread (bps)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900 text-slate-200">
                      {extraction.mergedTicks.slice(0, 100).map((t, idx) => (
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
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-900 text-slate-400 sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1">Date / Timestamp (UTC)</th>
                        <th className="px-2.5 py-1">Open</th>
                        <th className="px-2.5 py-1">High</th>
                        <th className="px-2.5 py-1">Low</th>
                        <th className="px-2.5 py-1">Close</th>
                        <th className="px-2.5 py-1">Volume</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900 text-slate-200">
                      {extraction.mergedBars.slice(0, 100).map((b, idx) => (
                        <tr key={idx}>
                          <td className="px-2.5 py-1 text-slate-400">{b.date}</td>
                          <td className="px-2.5 py-1">{b.open}</td>
                          <td className="px-2.5 py-1 text-emerald-300">{b.high}</td>
                          <td className="px-2.5 py-1 text-rose-300">{b.low}</td>
                          <td className="px-2.5 py-1 text-cyan-300 font-bold">{b.close}</td>
                          <td className="px-2.5 py-1 text-slate-400">{b.volume}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            {/* Footer Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs font-mono">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCleanedCsv}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Export Cleaned CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAnalysisJson}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Export Analyser JSON</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveToVault}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/40 font-semibold cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Save to Local Vault</span>
                </button>
                <button
                  type="button"
                  onClick={handleLoadIntoAxiom}
                  className="px-4 py-1.5 rounded bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold cursor-pointer"
                >
                  Load into AXIOM &amp; Backtest
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
