import assert from 'node:assert/strict';
import {
  getUseInternalStorage,
  setUseInternalStorage,
  saveDatasetToInternalStorage,
  loadDatasetFromInternalStorage,
  listInternalDatasets,
  deleteDatasetFromInternalStorage,
  clearAllInternalDatasets,
  getInternalStorageStats,
  setActiveInternalDatasetId,
  getActiveInternalDatasetId,
} from '../src/lib/localDataStorage';
import { isDatasetQualifiedForRealValidation } from '../src/lib/marketData';

function createMemoryStorage(throwOnQuota = false): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      if (throwOnQuota && !key.includes('use_internal_storage')) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, value);
    },
  };
}

let passed = 0;

// 1. Toggle preference persistence
{
  const storage = createMemoryStorage();
  assert.equal(getUseInternalStorage(storage), true);
  setUseInternalStorage(false, storage);
  assert.equal(getUseInternalStorage(storage), false);
  setUseInternalStorage(true, storage);
  assert.equal(getUseInternalStorage(storage), true);
  passed++;
  console.log('✓ Test 1 passed: Use Internal Storage preference persists');
}

// 2. Save & load MARKET_FEED + Dukascopy tick sample with preserved provenance
{
  const storage = createMemoryStorage();
  const saved = saveDatasetToInternalStorage(
    {
      id: 'EURUSD__DUKASCOPY_M1',
      symbol: 'EURUSD',
      info: {
        symbol: 'EURUSD',
        name: 'EURUSD Dukascopy M1',
        assetClass: 'Forex Majors',
        description: 'Dukascopy tick feed',
        startDate: '2024-02-05T14:00:00Z',
        endDate: '2024-02-05T14:59:00Z',
        barsCount: 2,
        dataOrigin: 'MARKET_FEED',
        isSynthetic: false,
        qualifiesForRealMarketValidation: true,
      },
      bars: [
        { date: '2024-02-05T14:00:00.000Z', open: 1.075, high: 1.076, low: 1.074, close: 1.0755, volume: 120 },
        { date: '2024-02-05T14:01:00.000Z', open: 1.0755, high: 1.0762, low: 1.075, close: 1.076, volume: 98 },
      ],
      sourceTag: 'DUKASCOPY_BI5',
      tickCount: 342,
      dukascopySummary: {
        avgSpreadBps: 0.7,
        totalBidVolume: 112.5,
        totalAskVolume: 105.5,
        hourBucket: '2024-02-05T14:00:00Z',
      },
      ticksSample: [
        { timestamp: '2024-02-05T14:00:00.120Z', bid: 1.075, ask: 1.0751, bidVolume: 1.5, askVolume: 2.0, spreadBps: 0.93 },
      ],
    },
    storage
  );

  setActiveInternalDatasetId(saved.id, storage);
  assert.equal(getActiveInternalDatasetId(storage), 'EURUSD__DUKASCOPY_M1');

  const loaded = loadDatasetFromInternalStorage('EURUSD', storage);
  assert.ok(loaded);
  assert.equal(loaded.bars.length, 2);
  assert.equal(loaded.meta.tickCount, 342);
  assert.equal(loaded.ticksSample?.length, 1);
  assert.equal(isDatasetQualifiedForRealValidation(loaded.meta.info), true);
  passed++;
  console.log('✓ Test 2 passed: Dukascopy MARKET_FEED bars & tick sample persist with provenance intact');
}

// 3. Synthetic dataset cannot be upgraded via localStorage
{
  const storage = createMemoryStorage();
  const synthMeta = saveDatasetToInternalStorage(
    {
      symbol: 'XAUUSD',
      info: {
        symbol: 'XAUUSD',
        name: 'Gold Synthetic',
        assetClass: 'Commodities',
        description: 'GBM',
        startDate: '2022-01-03',
        endDate: '2026-03-15',
        barsCount: 1,
        dataOrigin: 'SYNTHETIC_GBM',
        isSynthetic: true,
        qualifiesForRealMarketValidation: true, // Attempted mislabeling must be blocked
      },
      bars: [{ date: '2022-01-03', open: 2000, high: 2010, low: 1990, close: 2005, volume: 1000 }],
    },
    storage
  );

  assert.equal(synthMeta.info.isSynthetic, true);
  assert.equal(synthMeta.info.qualifiesForRealMarketValidation, false);
  assert.equal(isDatasetQualifiedForRealValidation(synthMeta.info), false);
  passed++;
  console.log('✓ Test 3 passed: SYNTHETIC_GBM remains non-qualifying in localStorage');
}

// 4. Delete, stats, clearAll, and QuotaExceededError handling
{
  const storage = createMemoryStorage();
  const m1 = saveDatasetToInternalStorage(
    {
      symbol: 'SPY',
      info: {
        symbol: 'SPY',
        name: 'SPY CSV',
        assetClass: 'Indices',
        description: 'CSV',
        startDate: '2024-01-02',
        endDate: '2024-01-03',
        barsCount: 1,
        dataOrigin: 'HISTORICAL_CSV',
      },
      bars: [{ date: '2024-01-02', open: 470, high: 472, low: 469, close: 471, volume: 50000 }],
    },
    storage
  );

  assert.equal(listInternalDatasets(storage).length, 1);
  const stats = getInternalStorageStats(storage);
  assert.equal(stats.datasetCount, 1);
  assert.ok(stats.totalBytes > 0);

  deleteDatasetFromInternalStorage(m1.id, storage);
  assert.equal(listInternalDatasets(storage).length, 0);
  clearAllInternalDatasets(storage);

  const fullStorage = createMemoryStorage(true);
  assert.throws(
    () =>
      saveDatasetToInternalStorage(
        {
          symbol: 'AAPL',
          info: {
            symbol: 'AAPL',
            name: 'AAPL CSV',
            assetClass: 'Equities',
            description: 'CSV',
            startDate: '2024-01-02',
            endDate: '2024-01-02',
            barsCount: 1,
            dataOrigin: 'HISTORICAL_CSV',
          },
          bars: [{ date: '2024-01-02', open: 185, high: 186, low: 184, close: 185.5, volume: 10000 }],
        },
        fullStorage
      ),
    /quota exceeded/i
  );
  passed++;
  console.log('✓ Test 4 passed: Stats, deletion, clearAll, and QuotaExceededError handling');
}

console.log(`ALL ${passed}/4 INTERNAL LOCAL STORAGE TESTS PASSED.`);
