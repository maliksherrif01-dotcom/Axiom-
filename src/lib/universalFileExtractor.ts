/**
 * AXIOM Universal Cross-Device File & Archive Data Extractor
 *
 * Extracts financial time-series data from device internal storage across desktop & mobile:
 *  - Flat text formats: CSV, TSV, TXT (comma, semicolon, tab, pipe delimited; headered or headerless)
 *  - JSON & JSONL / NDJSON (OHLCV arrays, Binance Klines, Dukascopy ticks, AXIOM Vault exports)
 *  - ZIP archives (multi-file recursive decompression via fflate, filtering macOS junk)
 *  - Dukascopy .bi5 binary files (delegated to server LZMA decoder when bi5Decoder callback is supplied)
 */

import { unzipSync, strFromU8 } from 'fflate';
import { OHLCVBar } from '../types/quant';
import { DatasetInfo } from './marketData';

export type SupportedFileFormat = 'CSV' | 'TSV' | 'TXT' | 'JSON' | 'JSONL' | 'ZIP' | 'BI5';
export type DetectedDataSchema = 'OHLCV_BARS' | 'DUKASCOPY_TICKS' | 'BINANCE_KLINES';

export interface ExtractedTick {
  symbol: string;
  timestamp: string;
  bid: number;
  ask: number;
  bidVolume: number;
  askVolume: number;
  spreadBps: number;
}

export interface ExtractedFileEntry {
  fileName: string;
  format: SupportedFileFormat;
  schema: DetectedDataSchema;
  sizeBytes: number;
  bars: OHLCVBar[];
  ticks?: ExtractedTick[];
  warnings: string[];
}

export interface UniversalExtractionResult {
  archiveName: string;
  totalFilesScanned: number;
  entries: ExtractedFileEntry[];
  mergedBars: OHLCVBar[];
  mergedTicks: ExtractedTick[];
  symbol: string;
  datasetInfo: DatasetInfo;
  warnings: string[];
}

export function detectFileFormat(fileName: string, bytes?: Uint8Array): SupportedFileFormat {
  if (bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'ZIP';
  }
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.zip')) return 'ZIP';
  if (lower.endsWith('.bi5')) return 'BI5';
  if (lower.endsWith('.jsonl') || lower.endsWith('.ndjson')) return 'JSONL';
  if (lower.endsWith('.json')) return 'JSON';
  if (lower.endsWith('.tsv')) return 'TSV';
  if (lower.endsWith('.txt')) return 'TXT';
  return 'CSV';
}

export function normalizeTimestampToIso(raw: string | number | undefined | null): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : NaN;
    if (!Number.isFinite(ms)) return null;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  const s = String(raw).trim().replace(/^["']|["']$/g, '');
  if (!s) return null;

  // Numeric epoch string
  if (/^\d{10,13}$/.test(s)) {
    const num = Number(s);
    const ms = s.length >= 13 ? num : num * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // MT4/MT5/Dukascopy dotted date format: YYYY.MM.DD HH:MM(:SS(.mmm))?
  const dotted = s.match(/^(\d{4})\.(\d{2})\.(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/);
  if (dotted) {
    const isoCandidate = `${dotted[1]}-${dotted[2]}-${dotted[3]}${dotted[4] ? `T${dotted[4]}Z` : 'T00:00:00.000Z'}`;
    const d = new Date(isoCandidate);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // YYYYMMDD HHMMSS
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})(?:[ T](\d{2})(\d{2})(\d{2}))?$/);
  if (compact) {
    const isoCandidate = `${compact[1]}-${compact[2]}-${compact[3]}T${compact[4] || '00'}:${compact[5] || '00'}:${compact[6] || '00'}.000Z`;
    const d = new Date(isoCandidate);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }

  // Standard YYYY-MM-DD (preserve clean calendar date for daily series)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : s;
  }

  // Space-separated ISO timestamp (e.g. "2024-02-05 14:00:01.250")
  const normalized = s.includes(' ') && !s.includes('T') && !s.endsWith('Z')
    ? s.replace(' ', 'T') + 'Z'
    : s;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function detectDelimiter(sampleLines: string[]): string {
  const candidates = [',', ';', '\t', '|'];
  let bestDelim = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    const counts = sampleLines.slice(0, 5).map((line) => line.split(delim).length);
    const minCols = Math.min(...counts);
    const maxCols = Math.max(...counts);
    if (minCols >= 2 && minCols === maxCols) {
      if (minCols > bestScore) {
        bestScore = minCols;
        bestDelim = delim;
      }
    }
  }
  return bestDelim;
}

export function aggregateExtractedTicksToBars(
  ticks: ExtractedTick[],
  timeframeMinutes: number = 1
): OHLCVBar[] {
  if (ticks.length === 0) return [];
  const tfMs = Math.max(1, timeframeMinutes) * 60_000;
  const sorted = [...ticks].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const buckets = new Map<number, { open: number; high: number; low: number; close: number; volume: number }>();
  for (const t of sorted) {
    const ms = new Date(t.timestamp).getTime();
    if (!Number.isFinite(ms)) continue;
    const mid = (t.bid + t.ask) / 2;
    if (!Number.isFinite(mid) || mid <= 0) continue;
    const bucketStart = Math.floor(ms / tfMs) * tfMs;
    const tickVol = Math.max(0, (t.bidVolume || 0) + (t.askVolume || 0));

    const existing = buckets.get(bucketStart);
    if (!existing) {
      buckets.set(bucketStart, { open: mid, high: mid, low: mid, close: mid, volume: tickVol });
    } else {
      existing.high = Math.max(existing.high, mid);
      existing.low = Math.min(existing.low, mid);
      existing.close = mid;
      existing.volume += tickVol;
    }
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ts, b]) => ({
      date: new Date(ts).toISOString(),
      open: Number(b.open.toFixed(5)),
      high: Number(b.high.toFixed(5)),
      low: Number(b.low.toFixed(5)),
      close: Number(b.close.toFixed(5)),
      volume: Number(b.volume.toFixed(2)),
    }));
}

function parseJsonOrJsonlContent(
  text: string,
  fileName: string,
  symbolHint: string,
  timeframeMinutes: number
): ExtractedFileEntry {
  const format = detectFileFormat(fileName);
  const warnings: string[] = [];
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error(`File "${fileName}" is empty.`);
  }

  let items: any[] = [];
  if (format === 'JSONL' || (!trimmed.startsWith('[') && !trimmed.startsWith('{'))) {
    items = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } else {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (Array.isArray(parsed?.bars)) {
      // AXIOM local storage export or { bars, ticksSample }
      items = parsed.bars;
    } else if (Array.isArray(parsed?.ticks)) {
      items = parsed.ticks;
    } else if (Array.isArray(parsed?.data)) {
      items = parsed.data;
    } else if (Array.isArray(parsed?.candles)) {
      items = parsed.candles;
    } else {
      throw new Error(`JSON in "${fileName}" does not contain an array of bars, ticks, or klines.`);
    }
  }

  if (items.length === 0) {
    throw new Error(`No records found in "${fileName}".`);
  }

  // Case A: Binance Klines array-of-arrays [[openTime, open, high, low, close, vol, ...]]
  if (Array.isArray(items[0])) {
    const bars: OHLCVBar[] = [];
    for (const row of items) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const dateIso = normalizeTimestampToIso(row[0]);
      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const volume = Number(row[5] ?? 0);
      if (!dateIso || !Number.isFinite(close) || close <= 0) continue;
      bars.push({
        date: dateIso,
        open: Number.isFinite(open) && open > 0 ? open : close,
        high: Number.isFinite(high) ? Math.max(high, open || close, close) : close,
        low: Number.isFinite(low) ? Math.min(low, open || close, close) : close,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }
    bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    return {
      fileName,
      format,
      schema: 'BINANCE_KLINES',
      sizeBytes: text.length,
      bars,
      warnings,
    };
  }

  // Case B: Tick objects { timestamp, bid, ask, bidVolume, askVolume }
  const firstObj = items[0] || {};
  if ('bid' in firstObj && 'ask' in firstObj) {
    const ticks: ExtractedTick[] = [];
    for (const row of items) {
      const ts = normalizeTimestampToIso(row.timestamp ?? row.time ?? row.date ?? row.ts);
      const bid = Number(row.bid);
      const ask = Number(row.ask);
      if (!ts || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;
      const mid = (bid + ask) / 2;
      const spreadBps = Number((((ask - bid) / mid) * 10_000).toFixed(3));
      ticks.push({
        symbol: String(row.symbol || symbolHint).toUpperCase(),
        timestamp: ts,
        bid,
        ask,
        bidVolume: Number(row.bidVolume ?? row.bid_volume ?? row.bv ?? 1),
        askVolume: Number(row.askVolume ?? row.ask_volume ?? row.av ?? 1),
        spreadBps,
      });
    }
    if (ticks.length === 0) {
      throw new Error(`No valid tick rows extracted from "${fileName}".`);
    }
    const bars = aggregateExtractedTicksToBars(ticks, timeframeMinutes);
    return {
      fileName,
      format,
      schema: 'DUKASCOPY_TICKS',
      sizeBytes: text.length,
      bars,
      ticks,
      warnings,
    };
  }

  // Case C: Standard OHLCV objects
  const bars: OHLCVBar[] = [];
  for (const row of items) {
    const ts = normalizeTimestampToIso(row.date ?? row.timestamp ?? row.time ?? row.datetime);
    const close = Number(row.close ?? row.c ?? row.price);
    if (!ts || !Number.isFinite(close) || close <= 0) continue;
    const open = Number(row.open ?? row.o ?? close);
    const high = Number(row.high ?? row.h ?? Math.max(open, close));
    const low = Number(row.low ?? row.l ?? Math.min(open, close));
    const volume = Number(row.volume ?? row.vol ?? row.v ?? row.tickVolume ?? 0);
    bars.push({
      date: ts,
      open: Number.isFinite(open) && open > 0 ? open : close,
      high: Number.isFinite(high) ? Math.max(high, open || close, close) : close,
      low: Number.isFinite(low) ? Math.min(low, open || close, close) : close,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
    });
  }
  if (bars.length === 0) {
    throw new Error(`No valid OHLCV bars extracted from "${fileName}".`);
  }
  bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return {
    fileName,
    format,
    schema: 'OHLCV_BARS',
    sizeBytes: text.length,
    bars,
    warnings,
  };
}

export function extractTextContent(
  text: string,
  fileName: string,
  symbolHint: string = 'IMPORTED',
  timeframeMinutes: number = 1
): ExtractedFileEntry {
  const format = detectFileFormat(fileName);
  if (format === 'JSON' || format === 'JSONL') {
    return parseJsonOrJsonlContent(text, fileName, symbolHint, timeframeMinutes);
  }

  const lines = text
    .replace(/^\uFEFF/, '') // Strip UTF-8 BOM
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error(`File "${fileName}" must contain at least 2 rows of data.`);
  }

  const delim = detectDelimiter(lines);
  const firstCols = lines[0].split(delim).map((c) => c.trim().replace(/^["']|["']$/g, '').toLowerCase());
  const hasHeader = firstCols.some((h) =>
    ['date', 'time', 'timestamp', 'open', 'close', 'bid', 'ask', 'price', 'datetime'].some((k) =>
      h.includes(k)
    )
  );

  const warnings: string[] = [];
  const startIdx = hasHeader ? 1 : 0;

  if (hasHeader) {
    const findIdx = (names: string[]) => {
      for (const n of names) {
        const idx = firstCols.findIndex((h) => h === n || h.includes(n));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const bidIdx = findIdx(['bid_price', 'bid']);
    const askIdx = findIdx(['ask_price', 'ask']);
    const dateIdx = findIdx(['timestamp', 'datetime', 'date', 'utc', 'time']);
    const timeColIdx = firstCols.findIndex((h) => h === 'time');

    // Schema 1: Dukascopy / Tick Bid-Ask CSV
    if (bidIdx !== -1 && askIdx !== -1 && dateIdx !== -1) {
      const bvIdx = findIdx(['bidvolume', 'bid_vol', 'bid_volume', 'bv']);
      const avIdx = findIdx(['askvolume', 'ask_vol', 'ask_volume', 'av']);
      const ticks: ExtractedTick[] = [];

      for (let i = startIdx; i < lines.length; i++) {
        const cols = lines[i].split(delim).map((c) => c.trim().replace(/^["']|["']$/g, ''));
        const rawTs =
          timeColIdx !== -1 && timeColIdx !== dateIdx && cols[timeColIdx]
            ? `${cols[dateIdx]} ${cols[timeColIdx]}`
            : cols[dateIdx];
        const ts = normalizeTimestampToIso(rawTs);
        const bid = parseFloat(cols[bidIdx]);
        const ask = parseFloat(cols[askIdx]);
        if (!ts || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;
        const mid = (bid + ask) / 2;
        const bidVolume = bvIdx !== -1 && Number.isFinite(parseFloat(cols[bvIdx])) ? parseFloat(cols[bvIdx]) : 1;
        const askVolume = avIdx !== -1 && Number.isFinite(parseFloat(cols[avIdx])) ? parseFloat(cols[avIdx]) : 1;
        ticks.push({
          symbol: symbolHint.toUpperCase(),
          timestamp: ts,
          bid,
          ask,
          bidVolume,
          askVolume,
          spreadBps: Number((((ask - bid) / mid) * 10_000).toFixed(3)),
        });
      }

      if (ticks.length === 0) {
        throw new Error(`No valid bid/ask ticks parsed from "${fileName}".`);
      }

      const bars = aggregateExtractedTicksToBars(ticks, timeframeMinutes);
      return {
        fileName,
        format,
        schema: 'DUKASCOPY_TICKS',
        sizeBytes: text.length,
        bars,
        ticks,
        warnings,
      };
    }

    // Schema 2: OHLCV CSV/TSV/TXT
    const closeIdx = findIdx(['close', 'adj close', 'price', 'last']);
    const openIdx = findIdx(['open']);
    const highIdx = findIdx(['high']);
    const lowIdx = findIdx(['low']);
    const volIdx = findIdx(['tickvol', 'volume', 'vol']);

    if (dateIdx === -1 || closeIdx === -1) {
      throw new Error(`Could not detect Date/Timestamp and Close columns in "${fileName}".`);
    }

    const bars: OHLCVBar[] = [];
    let repairedOhlc = 0;

    for (let i = startIdx; i < lines.length; i++) {
      const cols = lines[i].split(delim).map((c) => c.trim().replace(/^["']|["']$/g, ''));
      if (cols.length <= Math.max(dateIdx, closeIdx)) continue;
      const rawDate =
        timeColIdx !== -1 && timeColIdx !== dateIdx && cols[timeColIdx]
          ? `${cols[dateIdx]} ${cols[timeColIdx]}`
          : cols[dateIdx];
      const isoDate = normalizeTimestampToIso(rawDate);
      const close = parseFloat(cols[closeIdx]);
      if (!isoDate || !Number.isFinite(close) || close <= 0) continue;

      const rawOpen = openIdx !== -1 ? parseFloat(cols[openIdx]) : close;
      const open = Number.isFinite(rawOpen) && rawOpen > 0 ? rawOpen : close;
      let high = highIdx !== -1 && Number.isFinite(parseFloat(cols[highIdx])) ? parseFloat(cols[highIdx]) : Math.max(open, close);
      let low = lowIdx !== -1 && Number.isFinite(parseFloat(cols[lowIdx])) ? parseFloat(cols[lowIdx]) : Math.min(open, close);
      if (high < Math.max(open, close) || low > Math.min(open, close)) {
        repairedOhlc++;
        high = Math.max(high, open, close);
        low = Math.min(low, open, close);
      }
      const volume = volIdx !== -1 && Number.isFinite(parseFloat(cols[volIdx])) ? Math.max(0, parseFloat(cols[volIdx])) : 0;

      bars.push({ date: isoDate, open, high, low, close, volume });
    }

    if (repairedOhlc > 0) {
      warnings.push(`Normalized ${repairedOhlc} bar(s) where high/low envelope violated open/close bounds.`);
    }
    if (bars.length === 0) {
      throw new Error(`No valid OHLCV bars parsed from "${fileName}".`);
    }

    bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    return {
      fileName,
      format,
      schema: 'OHLCV_BARS',
      sizeBytes: text.length,
      bars,
      warnings,
    };
  }

  // Headerless fallback:
  // Pattern A: Binance kline CSV (12 numeric cols: open_time, o, h, l, c, vol, ...)
  // Pattern B: MetaTrader M1 CSV (YYYY.MM.DD, HH:MM, O, H, L, C, V)
  // Pattern C: Generic Date, O, H, L, C, V
  warnings.push('No header row detected — inferred positional columns automatically.');
  const bars: OHLCVBar[] = [];

  for (const line of lines) {
    const cols = line.split(delim).map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length >= 7 && /^\d{4}\.\d{2}\.\d{2}$/.test(cols[0]) && /^\d{2}:\d{2}/.test(cols[1])) {
      const isoDate = normalizeTimestampToIso(`${cols[0]} ${cols[1]}`);
      const open = parseFloat(cols[2]);
      const high = parseFloat(cols[3]);
      const low = parseFloat(cols[4]);
      const close = parseFloat(cols[5]);
      const volume = parseFloat(cols[6]) || 0;
      if (isoDate && Number.isFinite(close) && close > 0) {
        bars.push({
          date: isoDate,
          open: Number.isFinite(open) ? open : close,
          high: Number.isFinite(high) ? Math.max(high, close) : close,
          low: Number.isFinite(low) ? Math.min(low, close) : close,
          close,
          volume,
        });
      }
      continue;
    }

    if (cols.length >= 5) {
      const isoDate = normalizeTimestampToIso(cols[0]);
      const open = parseFloat(cols[1]);
      const high = parseFloat(cols[2]);
      const low = parseFloat(cols[3]);
      const close = parseFloat(cols[4]);
      const volume = cols.length >= 6 && Number.isFinite(parseFloat(cols[5])) ? parseFloat(cols[5]) : 0;
      if (isoDate && Number.isFinite(close) && close > 0) {
        bars.push({
          date: isoDate,
          open: Number.isFinite(open) ? open : close,
          high: Number.isFinite(high) ? Math.max(high, open || close, close) : close,
          low: Number.isFinite(low) ? Math.min(low, open || close, close) : close,
          close,
          volume,
        });
      }
    }
  }

  if (bars.length === 0) {
    throw new Error(`Could not infer columns from headerless file "${fileName}".`);
  }

  bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  return {
    fileName,
    format,
    schema: firstCols.length >= 11 && /^\d{13}$/.test(firstCols[0]) ? 'BINANCE_KLINES' : 'OHLCV_BARS',
    sizeBytes: text.length,
    bars,
    warnings,
  };
}

export async function extractArchiveOrFileBuffer(
  bytes: Uint8Array,
  fileName: string,
  options: {
    symbolHint?: string;
    timeframeMinutes?: number;
    bi5Decoder?: (entryName: string, buf: Uint8Array) => Promise<ExtractedTick[]>;
  } = {}
): Promise<UniversalExtractionResult> {
  const cleanSymbol = (
    options.symbolHint ||
    fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) ||
    'IMPORTED'
  ).toUpperCase();
  const timeframeMinutes = options.timeframeMinutes ?? 1;
  const format = detectFileFormat(fileName, bytes);

  const entries: ExtractedFileEntry[] = [];
  const globalWarnings: string[] = [];
  let totalFilesScanned = 0;

  if (format === 'ZIP') {
    const unzipped = unzipSync(bytes);
    const names = Object.keys(unzipped).sort();

    for (const entryName of names) {
      // Skip folders and macOS resource fork metadata
      if (
        entryName.endsWith('/') ||
        entryName.includes('__MACOSX/') ||
        entryName.split('/').pop()?.startsWith('._')
      ) {
        continue;
      }
      totalFilesScanned++;
      const entryBytes = unzipped[entryName];
      const entryFmt = detectFileFormat(entryName, entryBytes);

      try {
        if (entryFmt === 'BI5') {
          if (!options.bi5Decoder) {
            globalWarnings.push(`Skipped ${entryName}: binary .bi5 decoder callback not attached.`);
            continue;
          }
          const ticks = await options.bi5Decoder(entryName, entryBytes);
          const bars = aggregateExtractedTicksToBars(ticks, timeframeMinutes);
          entries.push({
            fileName: entryName,
            format: 'BI5',
            schema: 'DUKASCOPY_TICKS',
            sizeBytes: entryBytes.byteLength,
            bars,
            ticks,
            warnings: [],
          });
        } else if (entryFmt === 'ZIP') {
          globalWarnings.push(`Nested ZIP "${entryName}" was skipped; extract inner ZIP separately.`);
        } else {
          const text = strFromU8(entryBytes);
          entries.push(extractTextContent(text, entryName, cleanSymbol, timeframeMinutes));
        }
      } catch (err: any) {
        globalWarnings.push(`Failed extracting "${entryName}": ${err?.message || 'unrecognized format'}`);
      }
    }
  } else if (format === 'BI5') {
    totalFilesScanned = 1;
    if (!options.bi5Decoder) {
      throw new Error('Binary .bi5 file requires server Dukascopy LZMA decoder.');
    }
    const ticks = await options.bi5Decoder(fileName, bytes);
    const bars = aggregateExtractedTicksToBars(ticks, timeframeMinutes);
    entries.push({
      fileName,
      format: 'BI5',
      schema: 'DUKASCOPY_TICKS',
      sizeBytes: bytes.byteLength,
      bars,
      ticks,
      warnings: [],
    });
  } else {
    totalFilesScanned = 1;
    const text = strFromU8(bytes);
    entries.push(extractTextContent(text, fileName, cleanSymbol, timeframeMinutes));
  }

  if (entries.length === 0) {
    throw new Error(
      globalWarnings[0] || `No supported financial data rows found inside "${fileName}".`
    );
  }

  // Merge chronological bars & ticks across all extracted files
  const mergedTicks: ExtractedTick[] = [];
  const barMap = new Map<string, OHLCVBar>();

  for (const entry of entries) {
    if (entry.ticks && entry.ticks.length > 0) {
      mergedTicks.push(...entry.ticks);
    }
    for (const b of entry.bars) {
      barMap.set(b.date, b);
    }
    globalWarnings.push(...entry.warnings);
  }

  const mergedBars = Array.from(barMap.values()).sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  mergedTicks.sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  if (mergedBars.length === 0) {
    throw new Error(`Extraction produced 0 usable OHLCV bars from "${fileName}".`);
  }

  const hasTickSource = entries.some((e) => e.schema === 'DUKASCOPY_TICKS' || e.schema === 'BINANCE_KLINES');
  const datasetInfo: DatasetInfo = {
    symbol: cleanSymbol,
    name: `${cleanSymbol} (${format === 'ZIP' ? 'ZIP Archive Extract' : `${format} Import`})`,
    assetClass: cleanSymbol.includes('BTC') || cleanSymbol.includes('ETH') || cleanSymbol.endsWith('USDT')
      ? 'Crypto'
      : cleanSymbol.includes('USD') || cleanSymbol.startsWith('XAU') || cleanSymbol.startsWith('XAG')
      ? 'Forex Majors'
      : 'Equities',
    description: `Extracted ${mergedBars.length} bars from ${entries.length} file(s)${mergedTicks.length > 0 ? ` (${mergedTicks.length.toLocaleString()} raw ticks)` : ''}.`,
    startDate: mergedBars[0].date,
    endDate: mergedBars[mergedBars.length - 1].date,
    barsCount: mergedBars.length,
    dataOrigin: hasTickSource ? 'MARKET_FEED' : 'HISTORICAL_CSV',
    isSynthetic: false,
    qualifiesForRealMarketValidation: true,
  };

  return {
    archiveName: fileName,
    totalFilesScanned,
    entries,
    mergedBars,
    mergedTicks,
    symbol: cleanSymbol,
    datasetInfo,
    warnings: Array.from(new Set(globalWarnings)),
  };
}

export async function extractMultipleFileBuffers(
  files: Array<{ fileName: string; bytes: Uint8Array }>,
  options: {
    symbolHint?: string;
    timeframeMinutes?: number;
    bi5Decoder?: (entryName: string, buf: Uint8Array) => Promise<ExtractedTick[]>;
  } = {}
): Promise<UniversalExtractionResult> {
  if (files.length === 0) {
    throw new Error('No files provided for extraction.');
  }
  if (files.length === 1) {
    return extractArchiveOrFileBuffer(files[0].bytes, files[0].fileName, options);
  }

  const cleanSymbol = (
    options.symbolHint ||
    files[0].fileName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) ||
    'IMPORTED'
  ).toUpperCase();

  const allEntries: ExtractedFileEntry[] = [];
  const allWarnings: string[] = [];
  const barMap = new Map<string, OHLCVBar>();
  const allTicks: ExtractedTick[] = [];
  let totalFilesScanned = 0;

  for (const f of files) {
    try {
      const res = await extractArchiveOrFileBuffer(f.bytes, f.fileName, {
        ...options,
        symbolHint: cleanSymbol,
      });
      totalFilesScanned += res.totalFilesScanned;
      allEntries.push(...res.entries);
      allWarnings.push(...res.warnings);
      for (const b of res.mergedBars) {
        barMap.set(b.date, b);
      }
      if (res.mergedTicks.length > 0) {
        allTicks.push(...res.mergedTicks);
      }
    } catch (err: any) {
      allWarnings.push(`Skipped "${f.fileName}": ${err?.message || 'extraction failed'}`);
    }
  }

  if (allEntries.length === 0) {
    throw new Error(allWarnings[0] || 'None of the selected files contained valid financial data.');
  }

  const mergedBars = Array.from(barMap.values()).sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  allTicks.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const hasTickSource = allEntries.some((e) => e.schema === 'DUKASCOPY_TICKS' || e.schema === 'BINANCE_KLINES');
  const datasetInfo: DatasetInfo = {
    symbol: cleanSymbol,
    name: `${cleanSymbol} (Batch ${files.length} Files)`,
    assetClass: cleanSymbol.includes('BTC') || cleanSymbol.includes('ETH') || cleanSymbol.endsWith('USDT')
      ? 'Crypto'
      : cleanSymbol.includes('USD') || cleanSymbol.startsWith('XAU') || cleanSymbol.startsWith('XAG')
      ? 'Forex Majors'
      : 'Equities',
    description: `Extracted ${mergedBars.length} bars across ${allEntries.length} file(s)${allTicks.length > 0 ? ` (${allTicks.length.toLocaleString()} raw ticks)` : ''}.`,
    startDate: mergedBars[0].date,
    endDate: mergedBars[mergedBars.length - 1].date,
    barsCount: mergedBars.length,
    dataOrigin: hasTickSource ? 'MARKET_FEED' : 'HISTORICAL_CSV',
    isSynthetic: false,
    qualifiesForRealMarketValidation: true,
  };

  return {
    archiveName: `${files.length} Device Files`,
    totalFilesScanned,
    entries: allEntries,
    mergedBars,
    mergedTicks: allTicks,
    symbol: cleanSymbol,
    datasetInfo,
    warnings: Array.from(new Set(allWarnings)),
  };
}
