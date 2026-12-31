/**
 * AXIOM NEON Dukascopy Data Acquisition Engine — Verification Suite
 *
 * Tests all 10 required capabilities using small historical UTC windows (never bulk multi-year downloads):
 *  1. Provider connectivity probe
 *  2. Live XAUUSD retrieval for a small 1-hour historical window
 *  3. Exact tick CSV schema (timestamp,askPrice,bidPrice,askVolume,bidVolume) & no zero-substitution
 *  4. Monthly batch splitting across multi-month range + exclusive end-date convention
 *  5. Interrupted job recovery & retry/resume of failed batches
 *  6. Duplicate active job prevention & skip-verified batch reuse
 *  7. Independent 9-invariant Data Quality Auditor rejections
 *  8. Raw CSV + ZIP + SHA-256 + Audit JSON + Manifest creation + path traversal rejection
 *  9. Controlled Dataset Registry OHLCV aggregation & BacktestEngine execution
 * 10. Clean teardown of test artifacts from PostgreSQL & disk
 */

import 'dotenv/config';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { unzipSync } from 'fflate';
import { eq, inArray } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import {
  neonDukascopyJobs,
  neonDukascopyBatches,
  neonDatasetRegistry,
} from '../src/db/schema.ts';
import {
  testDukascopyConnectivity,
  resolveNeonUtcRange,
  generateMonthlyBatches,
  fetchDukascopyTickRange,
} from '../src/lib/neon/neonDukascopyProvider.ts';
import {
  auditNeonTickBatch,
  auditNeonOhlcBatch,
} from '../src/lib/neon/neonDataQualityAuditor.ts';
import {
  NEON_STORAGE_ROOT,
  resolveSafeNeonPath,
  serializeNeonTicksCsv,
  readNeonCsvPreview,
  aggregateNeonCsvToBacktestBars,
  verifyFileSha256,
} from '../src/lib/neon/neonStorageArchiver.ts';
import {
  createNeonDownloadJob,
  recoverInterruptedNeonJobs,
  processNeonDownloadQueueOnce,
  retryFailedNeonBatches,
  resumeNeonJob,
  getNeonJobDetail,
  getNeonQueueSettings,
  updateNeonQueueSettings,
  setNeonJobAutoRetry,
  NEON_QUEUE_SETTINGS_KEY,
} from '../src/lib/neon/neonJobManager.ts';
import { systemConfiguration } from '../src/db/schema.ts';
import { BacktestEngine } from '../src/lib/backtester.ts';
import { PRESET_STRATEGIES } from '../src/lib/presetStrategies.ts';

async function runTests() {
  const createdJobIds: string[] = [];

  try {
    console.log('--- 1. Testing Dukascopy Connectivity Probe (XAUUSD) ---');
    const conn = await testDukascopyConnectivity('XAUUSD');
    assert.strictEqual(conn.connected, true, 'Dukascopy probe must connect');
    assert.strictEqual(conn.instrument, 'XAUUSD');
    assert.strictEqual(conn.volumeAvailable, true, 'Dukascopy XAUUSD probe should confirm volume fields');
    console.log('PASS [1]:', conn.message);

    console.log('--- 2. Testing Small 1-Hour Live XAUUSD Tick Retrieval & Schema ---');
    const startUtc = '2024-02-05T14:00:00.000Z';
    const endUtc = '2024-02-05T15:00:00.000Z';
    const tickFetch = await fetchDukascopyTickRange({
      instrument: 'XAUUSD',
      batchStartUtc: startUtc,
      batchEndUtc: endUtc,
      dataMode: 'TICK_VOLUME',
      maxPages: 3,
    });
    assert(tickFetch.ticks.length > 0, 'Expected live XAUUSD ticks for 2024-02-05 14:00-15:00 UTC');
    assert.strictEqual(tickFetch.volumeAvailable, true);
    const csvText = serializeNeonTicksCsv(tickFetch.ticks, 'TICK_VOLUME');
    const firstLine = csvText.split('\n')[0];
    assert.strictEqual(
      firstLine,
      'timestamp,askPrice,bidPrice,askVolume,bidVolume',
      'Exact volume-enabled CSV header mismatch'
    );
    // Verify missing volume is never zero-substituted
    assert.throws(
      () =>
        serializeNeonTicksCsv(
          [{ timestamp: startUtc, askPrice: 2020.5, bidPrice: 2020.2, askVolume: null, bidVolume: 100 }],
          'TICK_VOLUME'
        ),
      /zero substitution prohibited/i
    );
    const priceOnlyCsv = serializeNeonTicksCsv(tickFetch.ticks.slice(0, 5), 'TICK_PRICE_ONLY');
    assert.strictEqual(priceOnlyCsv.split('\n')[0], 'timestamp,askPrice,bidPrice');
    console.log(`PASS [2 & 3]: Fetched ${tickFetch.ticks.length} XAUUSD ticks; verified exact CSV schemas & zero-substitution block.`);

    console.log('--- 4. Testing Monthly Batch Splitting & Exclusive End-Date Convention ---');
    const yr = resolveNeonUtcRange({ rangeMode: 'YEARLY', year: 2024 });
    assert.strictEqual(yr.startUtc, '2024-01-01T00:00:00.000Z');
    assert.strictEqual(yr.endUtc, '2025-01-01T00:00:00.000Z', 'Exclusive end date for 2024 must be 2025-01-01T00:00:00.000Z');
    const multiMonthPlans = generateMonthlyBatches({
      instrument: 'XAUUSD',
      dataMode: 'TICK_VOLUME',
      startUtc: '2024-01-15T00:00:00.000Z',
      endUtc: '2024-04-01T00:00:00.000Z',
    });
    assert.strictEqual(multiMonthPlans.length, 3, 'Expected Jan, Feb, Mar monthly batches');
    assert.strictEqual(multiMonthPlans[0].monthLabel, '2024-01');
    assert.strictEqual(multiMonthPlans[1].monthLabel, '2024-02');
    assert.strictEqual(multiMonthPlans[2].monthLabel, '2024-03');
    assert.strictEqual(multiMonthPlans[2].batchEndUtc, '2024-04-01T00:00:00.000Z');
    console.log('PASS [4]: Verified UTC exclusive end-date & multi-month batch planning.');

    console.log('--- 7. Testing Independent Data Quality Auditor Invariants ---');
    const crossedAudit = auditNeonTickBatch({
      instrument: 'XAUUSD',
      dataMode: 'TICK_VOLUME',
      requestedStartUtc: startUtc,
      requestedEndUtc: endUtc,
      volumeUnits: 'DUKASCOPY_RAW_UNITS',
      ticks: [
        { timestamp: '2024-02-05T14:00:01.000Z', askPrice: 2020.1, bidPrice: 2020.5, askVolume: 10, bidVolume: 10 }, // crossed
        { timestamp: '2024-02-05T14:00:00.500Z', askPrice: 2020.2, bidPrice: 2020.1, askVolume: -5, bidVolume: 10 }, // out-of-order + negative vol
        { timestamp: '2024-02-05T15:00:00.000Z', askPrice: 2020.2, bidPrice: 2020.1, askVolume: null, bidVolume: 10 }, // exact exclusive end (out of range) + missing vol
        { timestamp: '2024-02-05T15:00:00.000Z', askPrice: 2020.2, bidPrice: 2020.1, askVolume: 0, bidVolume: 10 }, // duplicate + out of range
      ],
    });
    assert.strictEqual(crossedAudit.passed, false);
    assert.strictEqual(crossedAudit.validationStatus, 'REJECTED');
    assert.strictEqual(crossedAudit.checks.crossedQuotes, 1);
    assert.strictEqual(crossedAudit.checks.outOfOrderRecords, 1);
    assert.strictEqual(crossedAudit.checks.negativeVolumes, 1);
    assert.strictEqual(crossedAudit.checks.missingVolumeFields, 1);
    assert.strictEqual(crossedAudit.checks.outOfRangeRecords, 2);
    assert.strictEqual(crossedAudit.checks.duplicateRecords, 1);

    const ohlcBadAudit = auditNeonOhlcBatch({
      instrument: 'XAUUSD',
      requestedStartUtc: startUtc,
      requestedEndUtc: endUtc,
      volumeUnits: 'DUKASCOPY_BAR_VOLUME_UNITS',
      bars: [
        { timestamp: 'bad-ts', open: 2020, high: 2019, low: 2021, close: -1, volume: 10 },
      ],
    });
    assert.strictEqual(ohlcBadAudit.passed, false);
    assert.strictEqual(ohlcBadAudit.checks.invalidTimestamps, 1);
    assert.strictEqual(ohlcBadAudit.checks.nonPositivePrices, 1);
    assert.strictEqual(ohlcBadAudit.checks.invalidOhlcEnvelopes, 1);
    console.log('PASS [7]: All 9 auditor invariants and REJECTED status verified.');

    console.log('--- 5, 6, 8, 9. Testing End-to-End Job Queue, Duplicate/Skip, Archive, Recovery & Backtest ---');
    // Test anti-traversal path guard
    assert.throws(() => resolveSafeNeonPath('../../etc/passwd'), /Security violation/i);

    const job1Create = await createNeonDownloadJob({
      instrument: 'XAUUSD',
      dataMode: 'TICK_VOLUME',
      rangeMode: 'CUSTOM',
      startDate: '2024-02-05T14:00:00.000Z',
      endDate: '2024-02-05T15:00:00.000Z',
      skipExistingVerified: false,
      createdBy: 'neon-test-suite',
      maxPagesPerBatch: 3,
    });
    assert.strictEqual(job1Create.duplicate, false);
    const job1Id = job1Create.job.jobId;
    createdJobIds.push(job1Id);

    // Duplicate active job prevention
    const dupAttempt = await createNeonDownloadJob({
      instrument: 'XAUUSD',
      dataMode: 'TICK_VOLUME',
      rangeMode: 'CUSTOM',
      startDate: '2024-02-05T14:00:00.000Z',
      endDate: '2024-02-05T15:00:00.000Z',
      skipExistingVerified: true,
    });
    assert.strictEqual(dupAttempt.duplicate, true, 'Duplicate active job must be blocked');
    assert.strictEqual(dupAttempt.job.jobId, job1Id);

    // Simulate interrupted RUNNING crash & recovery before execution
    await db
      .update(neonDukascopyJobs)
      .set({ status: 'RUNNING' })
      .where(eq(neonDukascopyJobs.jobId, job1Id));
    await db
      .update(neonDukascopyBatches)
      .set({ status: 'RUNNING' })
      .where(eq(neonDukascopyBatches.jobId, job1Id));

    const recoveredCount = await recoverInterruptedNeonJobs(0);
    assert(recoveredCount >= 2, 'Interrupted RUNNING job and batch must recover to PENDING');

    // Execute batch via worker processor
    const procRes = await processNeonDownloadQueueOnce({ maxPagesPerBatch: 3 });
    assert(procRes && procRes.processedJobId === job1Id, 'Expected worker to process queued NEON job');

    const detail = await getNeonJobDetail(job1Id);
    assert(detail, 'Job detail must exist');
    assert.strictEqual(detail.status, 'COMPLETED', `Expected COMPLETED job, got ${detail.status}: ${detail.errorMessage}`);
    assert.strictEqual(detail.batches[0].validationStatus, 'VERIFIED');
    assert(detail.batches[0].csvPath && fs.existsSync(detail.batches[0].csvPath), 'Batch CSV must exist on disk');
    assert(detail.batches[0].zipPath && fs.existsSync(detail.batches[0].zipPath), 'Batch ZIP must exist on disk');
    assert(
      verifyFileSha256(detail.batches[0].csvPath!, detail.batches[0].checksumSha256),
      'CSV SHA-256 checksum mismatch'
    );

    // Verify ZIP archive extracts valid files
    const zipBytes = fs.readFileSync(detail.batches[0].zipPath!);
    const unzipped = unzipSync(new Uint8Array(zipBytes));
    assert(Object.keys(unzipped).length >= 3, 'ZIP archive must contain CSV, audit JSON, and manifest JSON');

    // Test retry/resume API on a simulated failed batch
    await db
      .update(neonDukascopyBatches)
      .set({ status: 'FAILED', errorMessage: 'Simulated transient error' })
      .where(eq(neonDukascopyBatches.batchId, detail.batches[0].batchId));
    const retried = await retryFailedNeonBatches(job1Id);
    assert.strictEqual(retried.retriedCount, 1);
    const procRetry = await processNeonDownloadQueueOnce({ maxPagesPerBatch: 3 });
    assert(procRetry && procRetry.processedJobId === job1Id);

    const resumed = await resumeNeonJob(job1Id);
    assert.strictEqual(resumed.resumedCount, 0, 'Completed verified job has 0 non-completed batches to resume');

    // Test skipAlreadyVerified on a new job for exact same window
    const skipJobCreate = await createNeonDownloadJob({
      instrument: 'XAUUSD',
      dataMode: 'TICK_VOLUME',
      rangeMode: 'CUSTOM',
      startDate: '2024-02-05T14:00:00.000Z',
      endDate: '2024-02-05T15:00:00.000Z',
      skipExistingVerified: true,
      createdBy: 'neon-test-skip',
    });
    assert.strictEqual(skipJobCreate.duplicate, false);
    createdJobIds.push(skipJobCreate.job.jobId);
    assert.strictEqual(skipJobCreate.job.skippedBatches, 1, 'Expected verified batch to be skipped via SHA-256 verification');
    assert.strictEqual(skipJobCreate.job.status, 'COMPLETED');

    // Test controlled dataset registry preview & BacktestEngine integration
    const [regEntry] = await db
      .select()
      .from(neonDatasetRegistry)
      .where(eq(neonDatasetRegistry.jobId, job1Id))
      .limit(1);
    assert(regEntry && regEntry.validationStatus === 'VERIFIED', 'Verified dataset must be registered');

    const preview = readNeonCsvPreview({ csvPath: regEntry.csvPath, limit: 10 });
    assert.deepStrictEqual(preview.headers, ['timestamp', 'askPrice', 'bidPrice', 'askVolume', 'bidVolume']);
    assert(preview.rows.length > 0);

    const agg = aggregateNeonCsvToBacktestBars({
      csvPath: regEntry.csvPath,
      dataMode: 'TICK_VOLUME',
      instrument: 'XAUUSD',
      timeframeMinutes: 5,
      volumeAvailable: regEntry.volumeAvailable,
    });
    assert(agg.bars.length >= 6, `Expected >= 6 5m bars from 1h XAUUSD ticks, got ${agg.bars.length}`);
    assert.strictEqual(agg.info.dataOrigin, 'MARKET_FEED');
    assert.strictEqual(agg.info.isSynthetic, false);
    assert.strictEqual(agg.info.qualifiesForRealMarketValidation, true);

    const engine = new BacktestEngine(agg.bars, PRESET_STRATEGIES[0], {
      initialCapital: 100000,
      commissionBps: 5,
      commissionFixedPerTrade: 1,
      slippageBps: 2,
      benchmarkSymbol: 'XAUUSD',
      executionTiming: 'NEXT_BAR_OPEN',
    });
    const btResult = engine.run();
    assert(btResult.equityCurve.length === agg.bars.length, 'BacktestEngine must run over NEON verified bars');
    console.log(
      `PASS [5, 6, 8, 9]: Verified job lifecycle, recovery, skip-existing, ZIP/SHA-256, preview & BacktestEngine (${agg.bars.length} bars).`
    );

    console.log('--- 10. Testing Automatic Retry Toggle for Failed Monthly Batches ---');
    const prevSettings = await getNeonQueueSettings();
    try {
      const upd = await updateNeonQueueSettings(
        { autoRetryFailed: true, maxAutoRetries: 3, backoffSeconds: 0 },
        'neon-test-suite'
      );
      assert.strictEqual(upd.settings.autoRetryFailed, true);
      assert.strictEqual(upd.settings.maxAutoRetries, 3);
      const reloaded = await getNeonQueueSettings();
      assert.strictEqual(reloaded.autoRetryFailed, true);

      // Verify per-job toggle off -> on re-queues transient FAILED batch but skips REJECTED audit batch
      const arJob = await createNeonDownloadJob({
        instrument: 'XAUUSD',
        dataMode: 'TICK_VOLUME',
        rangeMode: 'CUSTOM',
        startDate: '2024-02-06T14:00:00.000Z',
        endDate: '2024-02-06T15:00:00.000Z',
        skipExistingVerified: false,
        autoRetryFailed: false,
        maxAutoRetries: 3,
        createdBy: 'neon-test-autoretry',
        maxPagesPerBatch: 1,
      });
      createdJobIds.push(arJob.job.jobId);
      assert.strictEqual(arJob.job.autoRetryFailed, false);
      const arBatchId = arJob.batches[0].batchId;

      // Case A: Transient FAILED batch (validationStatus UNAUDITED, attemptCount 1 < 3) -> MUST re-queue
      await db
        .update(neonDukascopyBatches)
        .set({ status: 'FAILED', validationStatus: 'UNAUDITED', attemptCount: 1, errorMessage: 'HTTP 503' })
        .where(eq(neonDukascopyBatches.batchId, arBatchId));
      await db
        .update(neonDukascopyJobs)
        .set({ status: 'FAILED' })
        .where(eq(neonDukascopyJobs.jobId, arJob.job.jobId));

      const toggledOn = await setNeonJobAutoRetry(arJob.job.jobId, true, 3);
      assert.strictEqual(toggledOn.requeuedBatches, 1, 'Transient FAILED batch must auto-requeue when toggled ON');
      assert.strictEqual(toggledOn.job?.autoRetryFailed, true);
      assert.strictEqual(toggledOn.job?.status, 'PENDING');
      assert.strictEqual(toggledOn.job?.batches[0].status, 'PENDING');

      // Case B: Data-quality auditor REJECTED batch -> MUST NOT auto-retry blindly
      await db
        .update(neonDukascopyBatches)
        .set({ status: 'FAILED', validationStatus: 'REJECTED', attemptCount: 1, errorMessage: 'Crossed quotes' })
        .where(eq(neonDukascopyBatches.batchId, arBatchId));
      await db
        .update(neonDukascopyJobs)
        .set({ status: 'FAILED' })
        .where(eq(neonDukascopyJobs.jobId, arJob.job.jobId));
      const toggledRejected = await setNeonJobAutoRetry(arJob.job.jobId, true, 3);
      assert.strictEqual(toggledRejected.requeuedBatches, 0, 'REJECTED audit batch must NEVER auto-retry blindly');

      // Case C: Exhausted transient batch (attemptCount == maxAutoRetries) -> MUST NOT auto-retry
      await db
        .update(neonDukascopyBatches)
        .set({ status: 'FAILED', validationStatus: 'UNAUDITED', attemptCount: 3, errorMessage: 'Exhausted' })
        .where(eq(neonDukascopyBatches.batchId, arBatchId));
      const toggledExhausted = await setNeonJobAutoRetry(arJob.job.jobId, true, 3);
      assert.strictEqual(toggledExhausted.requeuedBatches, 0, 'Exhausted batch must NOT exceed maxAutoRetries');

      // Verify retryPolicy is preserved across finalizeJobIfDone
      const completedDetail = await getNeonJobDetail(job1Id);
      assert(
        (completedDetail?.auditSummaryJson as any)?.retryPolicy !== undefined,
        'auditSummaryJson.retryPolicy must be preserved after job finalization'
      );

      console.log('PASS [10]: Auto-retry toggle persistence, transient re-queue, exhaustion guard & REJECTED safety gate verified.');
    } finally {
      await db
        .delete(systemConfiguration)
        .where(eq(systemConfiguration.configKey, NEON_QUEUE_SETTINGS_KEY));
      if (prevSettings.autoRetryFailed || prevSettings.maxAutoRetries !== 3 || prevSettings.backoffSeconds !== 10) {
        await updateNeonQueueSettings(prevSettings, 'neon-test-restore');
      }
    }

    console.log('\nALL NEON DUKASCOPY ENGINE TESTS PASSED.');
  } finally {
    // Cleanup temporary test rows & test directories created during test run
    if (createdJobIds.length > 0) {
      await db.delete(neonDatasetRegistry).where(inArray(neonDatasetRegistry.jobId, createdJobIds));
      await db.delete(neonDukascopyBatches).where(inArray(neonDukascopyBatches.jobId, createdJobIds));
      await db.delete(neonDukascopyJobs).where(inArray(neonDukascopyJobs.jobId, createdJobIds));
      for (const jid of createdJobIds) {
        const dir = path.join(NEON_STORAGE_ROOT, 'XAUUSD', jid);
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      }
    }
  }
}

runTests()
  .then(() => {
    process.exit(0);
  })
  .catch((err) => {
    console.error('NEON TEST SUITE FAILED:', err);
    process.exit(1);
  });
