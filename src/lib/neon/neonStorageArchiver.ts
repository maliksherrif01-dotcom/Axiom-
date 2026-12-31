/**
 * AXIOM NEON Dukascopy Storage & Archiving Pipeline
 *
 * Responsibilities:
 *  - Strict filesystem confinement under data/neon_dukascopy/ (anti-traversal)
 *  - Exact raw CSV preservation (timestamp,askPrice,bidPrice,askVolume,bidVolume for volume mode)
 *  - Independent audit report JSON, batch manifest JSON, and .zip archive generation
 *  - Controlled CSV preview & OHLCV bar aggregation for AXIOM's BacktestEngine
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { zipSync, strToU8 } from 'fflate';
import { OHLCVBar } from '../../types/quant.ts';
import { DatasetInfo } from '../marketData.ts';
import { resolveDukascopyInstrument } from '../dukascopyFeed.ts';
import {
  NeonAuditReport,
  NeonBatchManifest,
  NeonDataMode,
  NeonOhlcRecord,
  NeonTickRecord,
} from './neonTypes.ts';

export const NEON_STORAGE_ROOT = path.resolve(process.cwd(), 'data', 'neon_dukascopy');

export function sanitizeNeonSegment(segment: string): string {
  const clean = String(segment || '').replace(/[^A-Za-z0-9._-]/g, '_');
  if (!clean || clean === '.' || clean === '..') {
    throw new Error('Invalid path segment.');
  }
  return clean;
}

export function resolveSafeNeonPath(targetPath: string): string {
  fs.mkdirSync(NEON_STORAGE_ROOT, { recursive: true });
  const resolved = path.isAbsolute(targetPath)
    ? path.resolve(targetPath)
    : path.resolve(NEON_STORAGE_ROOT, targetPath);

  if (resolved !== NEON_STORAGE_ROOT && !resolved.startsWith(NEON_STORAGE_ROOT + path.sep)) {
    throw new Error('Security violation: path escapes NEON storage root.');
  }
  return resolved;
}

export function computeBufferSha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function verifyFileSha256(filePath: string, expectedSha256: string | null | undefined): boolean {
  if (!expectedSha256) return false;
  try {
    const safePath = resolveSafeNeonPath(filePath);
    if (!fs.existsSync(safePath)) return false;
    const buf = fs.readFileSync(safePath);
    return computeBufferSha256(buf) === expectedSha256;
  } catch {
    return false;
  }
}

export function serializeNeonTicksCsv(
  ticks: NeonTickRecord[],
  dataMode: 'TICK_VOLUME' | 'TICK_PRICE_ONLY'
): string {
  if (dataMode === 'TICK_VOLUME') {
    const lines = new Array<string>(ticks.length + 1);
    lines[0] = 'timestamp,askPrice,bidPrice,askVolume,bidVolume';
    for (let i = 0; i < ticks.length; i++) {
      const t = ticks[i];
      if (t.askVolume === null || t.bidVolume === null) {
        throw new Error(
          `Cannot serialize TICK_VOLUME row at ${t.timestamp}: missing askVolume/bidVolume (zero substitution prohibited).`
        );
      }
      lines[i + 1] = `${t.timestamp},${t.askPrice},${t.bidPrice},${t.askVolume},${t.bidVolume}`;
    }
    return lines.join('\n') + '\n';
  }

  // Explicit price-only schema (volume omitted, never disguised as zero)
  const lines = new Array<string>(ticks.length + 1);
  lines[0] = 'timestamp,askPrice,bidPrice';
  for (let i = 0; i < ticks.length; i++) {
    const t = ticks[i];
    lines[i + 1] = `${t.timestamp},${t.askPrice},${t.bidPrice}`;
  }
  return lines.join('\n') + '\n';
}

export function serializeNeonOhlcCsv(bars: NeonOhlcRecord[]): string {
  const lines = new Array<string>(bars.length + 1);
  lines[0] = 'timestamp,open,high,low,close,volume';
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    lines[i + 1] = `${b.timestamp},${b.open},${b.high},${b.low},${b.close},${b.volume ?? ''}`;
  }
  return lines.join('\n') + '\n';
}

export function archiveNeonBatch(params: {
  jobId: string;
  batchId: string;
  batchKey: string;
  instrument: string;
  dataMode: NeonDataMode;
  ohlcInterval: string;
  monthLabel: string;
  batchStartUtc: string;
  batchEndUtc: string;
  csvContent?: string;
  auditReport: NeonAuditReport;
}): {
  csvPath: string;
  zipPath: string;
  auditReportPath: string;
  manifestPath: string;
  fileSizeBytes: number;
  checksumSha256: string;
  manifest: NeonBatchManifest;
} {
  const instDir = sanitizeNeonSegment(params.instrument);
  const jobDir = sanitizeNeonSegment(params.jobId);
  const monthDir = sanitizeNeonSegment(params.monthLabel);
  const batchPrefix = sanitizeNeonSegment(params.batchId);

  const dir = resolveSafeNeonPath(path.join(NEON_STORAGE_ROOT, instDir, jobDir, monthDir));
  fs.mkdirSync(dir, { recursive: true });

  const csvName = `${batchPrefix}.csv`;
  const auditName = `${batchPrefix}_audit.json`;
  const manifestName = `${batchPrefix}_manifest.json`;
  const zipName = `${batchPrefix}.zip`;

  const csvPath = resolveSafeNeonPath(path.join(dir, csvName));
  const auditReportPath = resolveSafeNeonPath(path.join(dir, auditName));
  const manifestPath = resolveSafeNeonPath(path.join(dir, manifestName));
  const zipPath = resolveSafeNeonPath(path.join(dir, zipName));

  const auditJson = JSON.stringify(params.auditReport, null, 2);
  fs.writeFileSync(auditReportPath, auditJson, 'utf8');

  let fileSizeBytes = 0;
  let checksumSha256 = computeBufferSha256(auditJson);

  if (typeof params.csvContent === 'string' && params.auditReport.passed) {
    const csvBuf = Buffer.from(params.csvContent, 'utf8');
    fs.writeFileSync(csvPath, csvBuf);
    fileSizeBytes = csvBuf.byteLength;
    checksumSha256 = computeBufferSha256(csvBuf);
  }

  const downloadTimestamp = new Date().toISOString();
  const manifest: NeonBatchManifest = {
    manifestVersion: 'NEON-MANIFEST-1.0',
    generatedAtUtc: downloadTimestamp,
    batchId: params.batchId,
    batchKey: params.batchKey,
    jobId: params.jobId,
    provider: 'DUKASCOPY',
    instrument: params.instrument,
    dataMode: params.dataMode,
    ohlcInterval: params.ohlcInterval,
    monthLabel: params.monthLabel,
    batchStartUtc: params.batchStartUtc,
    batchEndUtc: params.batchEndUtc,
    recordsCount: params.auditReport.checks.totalRecords,
    volumeAvailable: params.auditReport.volumeAvailable,
    volumeUnits: params.auditReport.volumeUnits,
    validationStatus: params.auditReport.validationStatus,
    fileSizeBytes,
    checksumSha256,
    csvFile: params.auditReport.passed ? csvName : '',
    auditReportFile: auditName,
    zipFile: params.auditReport.passed ? zipName : '',
    downloadTimestamp,
  };

  const manifestJson = JSON.stringify(manifest, null, 2);
  fs.writeFileSync(manifestPath, manifestJson, 'utf8');

  if (typeof params.csvContent === 'string' && params.auditReport.passed) {
    const zipped = zipSync({
      [csvName]: strToU8(params.csvContent),
      [auditName]: strToU8(auditJson),
      [manifestName]: strToU8(manifestJson),
    });
    fs.writeFileSync(zipPath, Buffer.from(zipped));
  }

  return {
    csvPath: params.auditReport.passed ? csvPath : '',
    zipPath: params.auditReport.passed ? zipPath : '',
    auditReportPath,
    manifestPath,
    fileSizeBytes,
    checksumSha256,
    manifest,
  };
}

export function buildConsolidatedJobArchive(params: {
  jobId: string;
  instrument: string;
  dataMode: NeonDataMode;
  ohlcInterval: string;
  startUtc: string;
  endUtc: string;
  batches: {
    batchId: string;
    monthLabel: string;
    batchStartUtc: string;
    batchEndUtc: string;
    recordsCount: number;
    csvPath: string | null;
    auditReportPath: string | null;
    validationStatus: string;
    checksumSha256: string | null;
  }[];
  auditSummary: Record<string, any>;
}): {
  combinedCsvPath: string;
  zipPath: string;
  auditReportPath: string;
  manifestPath: string;
  fileSizeBytes: number;
  checksumSha256: string;
  totalRecords: number;
} {
  const instDir = sanitizeNeonSegment(params.instrument);
  const jobDir = sanitizeNeonSegment(params.jobId);
  const dir = resolveSafeNeonPath(path.join(NEON_STORAGE_ROOT, instDir, jobDir));
  fs.mkdirSync(dir, { recursive: true });

  const combinedCsvName = `${jobDir}_verified.csv`;
  const auditSummaryName = `${jobDir}_audit_report.json`;
  const manifestName = `${jobDir}_manifest.json`;
  const zipName = `${jobDir}_archive.zip`;

  const combinedCsvPath = resolveSafeNeonPath(path.join(dir, combinedCsvName));
  const auditReportPath = resolveSafeNeonPath(path.join(dir, auditSummaryName));
  const manifestPath = resolveSafeNeonPath(path.join(dir, manifestName));
  const zipPath = resolveSafeNeonPath(path.join(dir, zipName));

  // Chronologically concatenate verified batch CSVs with a single canonical header
  const sortedBatches = [...params.batches].sort(
    (a, b) => Date.parse(a.batchStartUtc) - Date.parse(b.batchStartUtc)
  );

  let headerLine: string | null = null;
  const dataLines: string[] = [];

  for (const b of sortedBatches) {
    if (!b.csvPath || b.validationStatus !== 'VERIFIED') continue;
    const safeCsv = resolveSafeNeonPath(b.csvPath);
    if (!fs.existsSync(safeCsv)) continue;
    const text = fs.readFileSync(safeCsv, 'utf8');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) continue;
    if (!headerLine) headerLine = lines[0];
    for (let i = 1; i < lines.length; i++) {
      dataLines.push(lines[i]);
    }
  }

  if (!headerLine) {
    throw new Error('Cannot build consolidated archive: no verified CSV batches found on disk.');
  }

  const combinedCsvText = [headerLine, ...dataLines].join('\n') + '\n';
  const combinedBuf = Buffer.from(combinedCsvText, 'utf8');
  fs.writeFileSync(combinedCsvPath, combinedBuf);

  const fileSizeBytes = combinedBuf.byteLength;
  const checksumSha256 = computeBufferSha256(combinedBuf);

  const auditJson = JSON.stringify(params.auditSummary, null, 2);
  fs.writeFileSync(auditReportPath, auditJson, 'utf8');

  const manifestObj = {
    manifestVersion: 'NEON-JOB-MANIFEST-1.0',
    generatedAtUtc: new Date().toISOString(),
    jobId: params.jobId,
    provider: 'DUKASCOPY',
    instrument: params.instrument,
    dataMode: params.dataMode,
    ohlcInterval: params.ohlcInterval,
    startUtc: params.startUtc,
    endUtc: params.endUtc,
    totalRecords: dataLines.length,
    combinedCsvFile: combinedCsvName,
    combinedFileSizeBytes: fileSizeBytes,
    combinedChecksumSha256: checksumSha256,
    batches: sortedBatches.map((b) => ({
      batchId: b.batchId,
      monthLabel: b.monthLabel,
      batchStartUtc: b.batchStartUtc,
      batchEndUtc: b.batchEndUtc,
      recordsCount: b.recordsCount,
      validationStatus: b.validationStatus,
      checksumSha256: b.checksumSha256,
    })),
  };
  const manifestJson = JSON.stringify(manifestObj, null, 2);
  fs.writeFileSync(manifestPath, manifestJson, 'utf8');

  const zipFiles: Record<string, Uint8Array> = {
    [combinedCsvName]: new Uint8Array(combinedBuf),
    [auditSummaryName]: strToU8(auditJson),
    [manifestName]: strToU8(manifestJson),
  };
  const zipped = zipSync(zipFiles);
  fs.writeFileSync(zipPath, Buffer.from(zipped));

  return {
    combinedCsvPath,
    zipPath,
    auditReportPath,
    manifestPath,
    fileSizeBytes,
    checksumSha256,
    totalRecords: dataLines.length,
  };
}

export function readNeonCsvPreview(params: {
  csvPath: string;
  startUtc?: string;
  endUtc?: string;
  limit?: number;
}): {
  headers: string[];
  totalMatchedRows: number;
  rows: Record<string, string | number | null>[];
} {
  const safePath = resolveSafeNeonPath(params.csvPath);
  if (!fs.existsSync(safePath)) {
    throw new Error('Verified CSV archive not found on disk.');
  }
  const text = fs.readFileSync(safePath, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], totalMatchedRows: 0, rows: [] };
  }

  const headers = lines[0].split(',').map((h) => h.trim());
  const startMs = params.startUtc ? Date.parse(params.startUtc) : -Infinity;
  const endMs = params.endUtc ? Date.parse(params.endUtc) : Infinity;
  const limit = Math.max(1, Math.min(500, params.limit ?? 100));

  const rows: Record<string, string | number | null>[] = [];
  let totalMatchedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    const ts = parts[0];
    const ms = Date.parse(ts);
    if (!Number.isFinite(ms)) continue;
    if (ms < startMs || ms >= endMs) continue;
    totalMatchedRows++;
    if (rows.length < limit) {
      const obj: Record<string, string | number | null> = {};
      for (let c = 0; c < headers.length; c++) {
        const rawVal = parts[c] ?? '';
        if (c === 0) {
          obj[headers[c]] = rawVal;
        } else if (rawVal === '') {
          obj[headers[c]] = null;
        } else {
          const num = Number(rawVal);
          obj[headers[c]] = Number.isFinite(num) ? num : rawVal;
        }
      }
      rows.push(obj);
    }
  }

  return { headers, totalMatchedRows, rows };
}

export function aggregateNeonCsvToBacktestBars(params: {
  csvPath: string;
  dataMode: NeonDataMode;
  instrument: string;
  startUtc?: string;
  endUtc?: string;
  timeframeMinutes?: number;
  volumeAvailable: boolean;
}): {
  bars: OHLCVBar[];
  info: DatasetInfo;
  matchedRecordsCount: number;
} {
  const safePath = resolveSafeNeonPath(params.csvPath);
  if (!fs.existsSync(safePath)) {
    throw new Error('Verified CSV archive not found on disk.');
  }

  const text = fs.readFileSync(safePath, 'utf8');
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('Verified CSV contains insufficient rows for backtesting.');
  }

  const startMs = params.startUtc ? Date.parse(params.startUtc) : -Infinity;
  const endMs = params.endUtc ? Date.parse(params.endUtc) : Infinity;
  const tfMinutes = Math.max(1, Math.min(1440, params.timeframeMinutes ?? 5));
  const bucketMs = tfMinutes * 60_000;

  let matchedRecordsCount = 0;
  let bars: OHLCVBar[] = [];

  if (params.dataMode === 'OHLC') {
    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      const ms = Date.parse(parts[0]);
      if (!Number.isFinite(ms) || ms < startMs || ms >= endMs) continue;
      const open = Number(parts[1]);
      const high = Number(parts[2]);
      const low = Number(parts[3]);
      const close = Number(parts[4]);
      const vol = parts[5] !== undefined && parts[5] !== '' && Number.isFinite(Number(parts[5]))
        ? Number(parts[5])
        : 0;
      if (!Number.isFinite(open) || !Number.isFinite(close)) continue;
      matchedRecordsCount++;
      bars.push({
        date: new Date(ms).toISOString(),
        open,
        high,
        low,
        close,
        volume: vol,
      });
    }
  } else {
    // Tick aggregation into OHLCVBar[] buckets
    const buckets = new Map<
      number,
      {
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number;
      }
    >();

    for (let i = 1; i < lines.length; i++) {
      const parts = lines[i].split(',');
      const ms = Date.parse(parts[0]);
      if (!Number.isFinite(ms) || ms < startMs || ms >= endMs) continue;

      const ask = Number(parts[1]);
      const bid = Number(parts[2]);
      if (!Number.isFinite(ask) || !Number.isFinite(bid) || ask <= 0 || bid <= 0) continue;

      const mid = Number(((ask + bid) / 2).toFixed(6));
      let tickVol = 0;
      if (params.dataMode === 'TICK_VOLUME') {
        const askVol = Number(parts[3]);
        const bidVol = Number(parts[4]);
        if (Number.isFinite(askVol) && Number.isFinite(bidVol)) {
          tickVol = askVol + bidVol;
        }
      }

      matchedRecordsCount++;
      const bKey = Math.floor(ms / bucketMs) * bucketMs;
      const existing = buckets.get(bKey);
      if (!existing) {
        buckets.set(bKey, {
          open: mid,
          high: mid,
          low: mid,
          close: mid,
          volume: tickVol,
        });
      } else {
        if (mid > existing.high) existing.high = mid;
        if (mid < existing.low) existing.low = mid;
        existing.close = mid;
        existing.volume += tickVol;
      }
    }

    bars = Array.from(buckets.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([tsMs, b]) => ({
        date: new Date(tsMs).toISOString(),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: Number(b.volume.toFixed(4)),
      }));
  }

  if (bars.length === 0) {
    throw new Error('Zero bars produced for the selected UTC range.');
  }

  const spec = resolveDukascopyInstrument(params.instrument);
  const info: DatasetInfo = {
    symbol: spec.symbol,
    name: `NEON Dukascopy · ${spec.symbol} (${params.dataMode}${params.dataMode === 'OHLC' ? '' : ` · ${tfMinutes}m`})`,
    assetClass: spec.assetClass,
    description:
      `Verified Dukascopy NEON dataset [${bars[0].date} → ${bars[bars.length - 1].date}]. ` +
      `Volume ${params.volumeAvailable ? 'verified (original Dukascopy units)' : 'unavailable (price-only mode)'}. ` +
      `Strictly isolated from other providers.`,
    startDate: bars[0].date.slice(0, 10),
    endDate: bars[bars.length - 1].date.slice(0, 10),
    barsCount: bars.length,
    dataOrigin: 'MARKET_FEED',
    isSynthetic: false,
    qualifiesForRealMarketValidation: true,
  };

  return { bars, info, matchedRecordsCount };
}
