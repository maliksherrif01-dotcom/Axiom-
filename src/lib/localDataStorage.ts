/**
 * AXIOM Internal Storage Engine (Browser localStorage Persistence & Access)
 *
 * Stores and retrieves market OHLCV datasets, custom CSV imports, and Dukascopy
 * tick snapshots in browser localStorage with explicit provenance preservation
 * (MARKET_FEED / HISTORICAL_CSV / SYNTHETIC_GBM) and quota safety.
 */

import { OHLCVBar } from '../types/quant';
import { DatasetInfo } from './marketData';

export const USE_INTERNAL_STORAGE_KEY = 'axiom_use_internal_storage_v1';
export const INTERNAL_STORAGE_INDEX_KEY = 'axiom_internal_storage_index_v1';
export const INTERNAL_STORAGE_ITEM_PREFIX = 'axiom_internal_storage_item_v1:';
export const ACTIVE_INTERNAL_DATASET_KEY = 'axiom_active_internal_dataset_v1';

// Conservative browser localStorage budget hint (~5 MiB)
export const LOCAL_STORAGE_QUOTA_HINT_BYTES = 5 * 1024 * 1024;
const MAX_STORED_TICK_SAMPLE = 500;

export interface InternalStoredTickSample {
  timestamp: string;
  bid: number;
  ask: number;
  bidVolume: number;
  askVolume: number;
  spreadBps: number;
}

export interface DukascopyStoredSummary {
  avgSpreadBps: number;
  totalBidVolume: number;
  totalAskVolume: number;
  hourBucket?: string;
}

export type InternalDatasetSourceTag =
  | 'DUKASCOPY_BI5'
  | 'CSV_IMPORT'
  | 'FEED_CACHE'
  | 'MANUAL_SAVE';

export interface InternalDatasetMetadata {
  id: string;
  symbol: string;
  name: string;
  info: DatasetInfo;
  barsCount: number;
  tickCount?: number;
  dukascopySummary?: DukascopyStoredSummary;
  sourceTag: InternalDatasetSourceTag;
  sizeBytes: number;
  savedAt: string;
}

export interface InternalDatasetPayload {
  meta: InternalDatasetMetadata;
  bars: OHLCVBar[];
  ticksSample?: InternalStoredTickSample[];
}

export interface InternalStorageStats {
  enabled: boolean;
  datasetCount: number;
  totalBytes: number;
  quotaHintBytes: number;
  usagePct: number;
}

function resolveStorage(customStorage?: Storage): Storage | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return null;
}

function estimateUtf16Bytes(str: string): number {
  return str.length * 2;
}

function sanitizeDatasetId(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '_')
    .slice(0, 80);
}

/**
 * Returns whether "Use Internal Storage (localStorage)" is enabled.
 * Defaults to true when unset so saved datasets and local caching are ready immediately.
 */
export function getUseInternalStorage(customStorage?: Storage): boolean {
  const storage = resolveStorage(customStorage);
  if (!storage) return false;
  try {
    const val = storage.getItem(USE_INTERNAL_STORAGE_KEY);
    if (val === null) return true;
    return val === 'true';
  } catch {
    return false;
  }
}

export function setUseInternalStorage(enabled: boolean, customStorage?: Storage): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    storage.setItem(USE_INTERNAL_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage write restriction errors
  }
}

export function listInternalDatasets(customStorage?: Storage): InternalDatasetMetadata[] {
  const storage = resolveStorage(customStorage);
  if (!storage) return [];
  try {
    const raw = storage.getItem(INTERNAL_STORAGE_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  } catch {
    return [];
  }
}

function writeInternalIndex(index: InternalDatasetMetadata[], storage: Storage): void {
  storage.setItem(INTERNAL_STORAGE_INDEX_KEY, JSON.stringify(index));
}

export function saveDatasetToInternalStorage(
  params: {
    id?: string;
    symbol: string;
    info: DatasetInfo;
    bars: OHLCVBar[];
    sourceTag?: InternalDatasetSourceTag;
    tickCount?: number;
    dukascopySummary?: DukascopyStoredSummary;
    ticksSample?: InternalStoredTickSample[];
  },
  customStorage?: Storage
): InternalDatasetMetadata {
  const storage = resolveStorage(customStorage);
  if (!storage) {
    throw new Error('Browser localStorage is unavailable in this environment.');
  }
  if (!Array.isArray(params.bars) || params.bars.length === 0) {
    throw new Error('Cannot save an empty dataset to internal storage.');
  }

  const cleanSymbol = params.symbol.trim().toUpperCase();
  const originTag = params.info.dataOrigin || (params.info.isSynthetic ? 'SYNTHETIC_GBM' : 'HISTORICAL_CSV');
  const sourceTag: InternalDatasetSourceTag = params.sourceTag || 'MANUAL_SAVE';
  const id = sanitizeDatasetId(params.id || `${cleanSymbol}__${originTag}__${sourceTag}`);

  // Strictly preserve provenance flags — never upgrade synthetic data into real market validation
  const preservedInfo: DatasetInfo = {
    ...params.info,
    symbol: cleanSymbol,
    barsCount: params.bars.length,
    startDate: params.info.startDate || params.bars[0].date,
    endDate: params.info.endDate || params.bars[params.bars.length - 1].date,
    dataOrigin: originTag,
    isSynthetic: originTag === 'SYNTHETIC_GBM' ? true : Boolean(params.info.isSynthetic),
    qualifiesForRealMarketValidation:
      originTag === 'SYNTHETIC_GBM'
        ? false
        : params.info.qualifiesForRealMarketValidation ?? (originTag === 'MARKET_FEED' || originTag === 'HISTORICAL_CSV'),
  };

  const trimmedTicks = Array.isArray(params.ticksSample)
    ? params.ticksSample.slice(0, MAX_STORED_TICK_SAMPLE)
    : undefined;

  const metaDraft: InternalDatasetMetadata = {
    id,
    symbol: cleanSymbol,
    name: preservedInfo.name || cleanSymbol,
    info: preservedInfo,
    barsCount: params.bars.length,
    tickCount: params.tickCount,
    dukascopySummary: params.dukascopySummary,
    sourceTag,
    sizeBytes: 0,
    savedAt: new Date().toISOString(),
  };

  const payload: InternalDatasetPayload = {
    meta: metaDraft,
    bars: params.bars,
    ...(trimmedTicks && trimmedTicks.length > 0 ? { ticksSample: trimmedTicks } : {}),
  };

  const serialized = JSON.stringify(payload);
  metaDraft.sizeBytes = estimateUtf16Bytes(serialized);
  payload.meta.sizeBytes = metaDraft.sizeBytes;
  const finalSerialized = JSON.stringify(payload);

  try {
    storage.setItem(`${INTERNAL_STORAGE_ITEM_PREFIX}${id}`, finalSerialized);
    const existing = listInternalDatasets(storage).filter((entry) => entry.id !== id);
    existing.unshift(metaDraft);
    writeInternalIndex(existing, storage);
    return metaDraft;
  } catch (err: any) {
    if (err?.name === 'QuotaExceededError' || String(err?.message || '').toLowerCase().includes('quota')) {
      throw new Error(
        'Browser localStorage quota exceeded (~5 MB limit). Open Internal Storage to delete older cached datasets.'
      );
    }
    throw new Error(err?.message || 'Failed to persist dataset in localStorage.');
  }
}

export function loadDatasetFromInternalStorage(
  idOrSymbol: string,
  customStorage?: Storage
): InternalDatasetPayload | null {
  const storage = resolveStorage(customStorage);
  if (!storage || !idOrSymbol) return null;

  const index = listInternalDatasets(storage);
  const sanitizedKey = sanitizeDatasetId(idOrSymbol);
  const matchedMeta =
    index.find((item) => item.id === idOrSymbol || item.id === sanitizedKey) ||
    index.find((item) => item.symbol === idOrSymbol.trim().toUpperCase());

  const targetId = matchedMeta?.id || sanitizedKey;
  try {
    const raw = storage.getItem(`${INTERNAL_STORAGE_ITEM_PREFIX}${targetId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as InternalDatasetPayload;
    if (!parsed || !Array.isArray(parsed.bars) || parsed.bars.length === 0) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function deleteDatasetFromInternalStorage(id: string, customStorage?: Storage): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    storage.removeItem(`${INTERNAL_STORAGE_ITEM_PREFIX}${id}`);
    const nextIndex = listInternalDatasets(storage).filter((entry) => entry.id !== id);
    writeInternalIndex(nextIndex, storage);
    if (getActiveInternalDatasetId(storage) === id) {
      setActiveInternalDatasetId(null, storage);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export function clearAllInternalDatasets(customStorage?: Storage): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    const existing = listInternalDatasets(storage);
    for (const item of existing) {
      storage.removeItem(`${INTERNAL_STORAGE_ITEM_PREFIX}${item.id}`);
    }
    storage.removeItem(INTERNAL_STORAGE_INDEX_KEY);
    storage.removeItem(ACTIVE_INTERNAL_DATASET_KEY);
  } catch {
    // Ignore storage cleanup errors
  }
}

export function setActiveInternalDatasetId(id: string | null, customStorage?: Storage): void {
  const storage = resolveStorage(customStorage);
  if (!storage) return;
  try {
    if (!id) {
      storage.removeItem(ACTIVE_INTERNAL_DATASET_KEY);
    } else {
      storage.setItem(ACTIVE_INTERNAL_DATASET_KEY, id);
    }
  } catch {
    // Ignore
  }
}

export function getActiveInternalDatasetId(customStorage?: Storage): string | null {
  const storage = resolveStorage(customStorage);
  if (!storage) return null;
  try {
    return storage.getItem(ACTIVE_INTERNAL_DATASET_KEY);
  } catch {
    return null;
  }
}

export function getInternalStorageStats(customStorage?: Storage): InternalStorageStats {
  const storage = resolveStorage(customStorage);
  const enabled = getUseInternalStorage(storage || undefined);
  const datasets = listInternalDatasets(storage || undefined);
  const totalBytes = datasets.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  const usagePct = Number(Math.min(100, (totalBytes / LOCAL_STORAGE_QUOTA_HINT_BYTES) * 100).toFixed(1));
  return {
    enabled,
    datasetCount: datasets.length,
    totalBytes,
    quotaHintBytes: LOCAL_STORAGE_QUOTA_HINT_BYTES,
    usagePct,
  };
}
