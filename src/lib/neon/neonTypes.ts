/**
 * AXIOM NEON Dukascopy Data Acquisition Engine — Shared Types & Contracts
 */

export type NeonDataMode = 'TICK_VOLUME' | 'TICK_PRICE_ONLY' | 'OHLC';
export type NeonRangeMode = 'CUSTOM' | 'MONTHLY' | 'YEARLY';
export type NeonOhlcInterval = '1MIN' | '1HOUR' | '1DAY';
export type NeonValidationStatus = 'UNAUDITED' | 'VERIFIED' | 'REJECTED';
export type NeonJobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED';
export type NeonBatchStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'COMPLETED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED';

/**
 * Primary Volume-Enabled Tick Schema:
 *   timestamp,askPrice,bidPrice,askVolume,bidVolume
 */
export interface NeonTickRecord {
  timestamp: string; // UTC ISO-8601
  askPrice: number;
  bidPrice: number;
  askVolume: number | null;
  bidVolume: number | null;
}

export interface NeonOhlcRecord {
  timestamp: string; // UTC ISO-8601
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface NeonMonthlyBatchPlan {
  monthLabel: string; // YYYY-MM
  batchStartUtc: string; // inclusive UTC ISO
  batchEndUtc: string; // exclusive UTC ISO
  batchKey: string;
}

export interface NeonAuditChecks {
  totalRecords: number;
  invalidTimestamps: number;
  outOfOrderRecords: number;
  duplicateRecords: number;
  crossedQuotes: number;
  nonPositivePrices: number;
  negativeVolumes: number;
  missingVolumeFields: number;
  outOfRangeRecords: number;
  invalidOhlcEnvelopes: number;
  emptyOrMissingBatch: boolean;
}

export interface NeonAuditReport {
  auditVersion: string;
  auditedAtUtc: string;
  provider: 'DUKASCOPY';
  instrument: string;
  dataMode: NeonDataMode;
  requestedStartUtc: string;
  requestedEndUtc: string; // exclusive
  actualFirstUtc: string | null;
  actualLastUtc: string | null;
  volumeAvailable: boolean;
  volumeUnits: string;
  validationStatus: NeonValidationStatus;
  passed: boolean;
  checks: NeonAuditChecks;
  failureReasons: string[];
  notes: string[];
}

export interface NeonBatchManifest {
  manifestVersion: string;
  generatedAtUtc: string;
  batchId: string;
  batchKey: string;
  jobId: string;
  provider: 'DUKASCOPY';
  instrument: string;
  dataMode: NeonDataMode;
  ohlcInterval: string;
  monthLabel: string;
  batchStartUtc: string;
  batchEndUtc: string;
  recordsCount: number;
  volumeAvailable: boolean;
  volumeUnits: string;
  validationStatus: NeonValidationStatus;
  fileSizeBytes: number;
  checksumSha256: string;
  csvFile: string;
  auditReportFile: string;
  zipFile: string;
  downloadTimestamp: string;
}
