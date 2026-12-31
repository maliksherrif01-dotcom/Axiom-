/**
 * AXIOM NEON Dukascopy Persistent Download Manager
 *
 * Manages durable background ingestion jobs & monthly batches in PostgreSQL:
 *  - Duplicate active-job prevention
 *  - Skipping already downloaded & SHA-256 verified batches on disk
 *  - Resuming interrupted downloads across page refreshes & server/worker restarts
 *  - Retrying failed batches without overwriting verified siblings
 *  - Safe cancellation
 *  - Mandatory independent auditing before any batch/dataset can be marked VERIFIED
 */

import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  neonDukascopyJobs,
  neonDukascopyBatches,
  neonDatasetRegistry,
  systemConfiguration,
} from '../../db/schema.ts';
import { upsertSystemConfig } from '../../db/repository.ts';
import { resolveDukascopyInstrument } from '../dukascopyFeed.ts';
import {
  fetchDukascopyOhlcRange,
  fetchDukascopyTickRange,
  generateMonthlyBatches,
  resolveNeonUtcRange,
} from './neonDukascopyProvider.ts';
import { auditNeonOhlcBatch, auditNeonTickBatch } from './neonDataQualityAuditor.ts';
import {
  archiveNeonBatch,
  buildConsolidatedJobArchive,
  serializeNeonOhlcCsv,
  serializeNeonTicksCsv,
  verifyFileSha256,
} from './neonStorageArchiver.ts';
import { NeonAuditReport, NeonDataMode, NeonOhlcInterval, NeonRangeMode } from './neonTypes.ts';

function genId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}_${Date.now()}_${rand}`;
}

export const NEON_QUEUE_SETTINGS_KEY = 'neon_queue_settings';

export interface NeonQueueSettings {
  autoRetryFailed: boolean;
  maxAutoRetries: number; // total max attempts per batch (1..5)
  backoffSeconds: number; // base exponential backoff delay (0..300)
}

export const DEFAULT_NEON_QUEUE_SETTINGS: NeonQueueSettings = {
  autoRetryFailed: false,
  maxAutoRetries: 3,
  backoffSeconds: 10,
};

function sanitizeQueueSettings(input: Partial<NeonQueueSettings> | null | undefined): NeonQueueSettings {
  const rawMax = Number(input?.maxAutoRetries);
  const rawBackoff = Number(input?.backoffSeconds);
  return {
    autoRetryFailed: Boolean(input?.autoRetryFailed),
    maxAutoRetries: Number.isFinite(rawMax)
      ? Math.max(1, Math.min(5, Math.round(rawMax)))
      : DEFAULT_NEON_QUEUE_SETTINGS.maxAutoRetries,
    backoffSeconds: Number.isFinite(rawBackoff)
      ? Math.max(0, Math.min(300, Math.round(rawBackoff)))
      : DEFAULT_NEON_QUEUE_SETTINGS.backoffSeconds,
  };
}

function extractJobConfig(job: { auditSummaryJson: any }): {
  autoRetryFailed?: boolean;
  maxAutoRetries?: number;
  maxPagesPerBatch?: number;
} {
  const summary = (job?.auditSummaryJson && typeof job.auditSummaryJson === 'object')
    ? (job.auditSummaryJson as Record<string, any>)
    : {};
  const policy = (summary.retryPolicy && typeof summary.retryPolicy === 'object')
    ? (summary.retryPolicy as Record<string, any>)
    : summary;
  return {
    autoRetryFailed: typeof policy.autoRetryFailed === 'boolean' ? policy.autoRetryFailed : undefined,
    maxAutoRetries: Number.isFinite(Number(policy.maxAutoRetries))
      ? Math.max(1, Math.min(5, Math.round(Number(policy.maxAutoRetries))))
      : undefined,
    maxPagesPerBatch: Number.isFinite(Number(policy.maxPagesPerBatch ?? summary.maxPagesPerBatch))
      ? Math.max(1, Math.min(200, Math.round(Number(policy.maxPagesPerBatch ?? summary.maxPagesPerBatch))))
      : undefined,
  };
}

function decorateJobWithPolicy<T extends { auditSummaryJson: any }>(
  job: T,
  globalSettings: NeonQueueSettings
) {
  const cfg = extractJobConfig(job);
  return {
    ...job,
    autoRetryFailed: cfg.autoRetryFailed ?? globalSettings.autoRetryFailed,
    maxAutoRetries: cfg.maxAutoRetries ?? globalSettings.maxAutoRetries,
    autoRetryUsesDefault: cfg.autoRetryFailed === undefined,
  };
}

export async function getNeonQueueSettings(): Promise<NeonQueueSettings> {
  const rows = await db
    .select()
    .from(systemConfiguration)
    .where(eq(systemConfiguration.configKey, NEON_QUEUE_SETTINGS_KEY))
    .limit(1);
  if (!rows[0]) return { ...DEFAULT_NEON_QUEUE_SETTINGS };
  return sanitizeQueueSettings(rows[0].configValue as Partial<NeonQueueSettings>);
}

export async function requeueEligibleFailedBatches(
  jobId: string,
  maxAttempts: number
): Promise<number> {
  const failed = await db
    .select()
    .from(neonDukascopyBatches)
    .where(
      and(
        eq(neonDukascopyBatches.jobId, jobId),
        eq(neonDukascopyBatches.status, 'FAILED')
      )
    );

  let requeued = 0;
  for (const b of failed) {
    // Never auto-retry data-quality auditor REJECTED failures
    if (b.validationStatus === 'REJECTED') continue;
    if (b.attemptCount >= maxAttempts) continue;

    await db
      .update(neonDukascopyBatches)
      .set({
        status: 'PENDING',
        errorMessage: `Auto-retry queued (${b.attemptCount}/${maxAttempts} used)`,
        auditReportJson: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(neonDukascopyBatches.batchId, b.batchId),
          eq(neonDukascopyBatches.status, 'FAILED')
        )
      );
    requeued++;
  }

  if (requeued > 0) {
    await recomputeJobProgress(jobId);
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'PENDING',
        errorMessage: null,
        completedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(neonDukascopyJobs.jobId, jobId));
  }
  return requeued;
}

export async function updateNeonQueueSettings(
  patch: Partial<NeonQueueSettings>,
  updatedBy: string = 'researcher'
): Promise<{ settings: NeonQueueSettings; requeuedBatches: number }> {
  const current = await getNeonQueueSettings();
  const next = sanitizeQueueSettings({
    autoRetryFailed: patch.autoRetryFailed ?? current.autoRetryFailed,
    maxAutoRetries: patch.maxAutoRetries ?? current.maxAutoRetries,
    backoffSeconds: patch.backoffSeconds ?? current.backoffSeconds,
  });

  await upsertSystemConfig(NEON_QUEUE_SETTINGS_KEY, next, updatedBy);

  let requeuedBatches = 0;
  if (next.autoRetryFailed && !current.autoRetryFailed) {
    // Re-queue eligible transient FAILED batches on jobs without explicit autoRetryFailed: false override
    const failedJobs = await db
      .select()
      .from(neonDukascopyJobs)
      .where(eq(neonDukascopyJobs.status, 'FAILED'));
    for (const j of failedJobs) {
      const cfg = extractJobConfig(j);
      if (cfg.autoRetryFailed === false) continue;
      requeuedBatches += await requeueEligibleFailedBatches(
        j.jobId,
        cfg.maxAutoRetries ?? next.maxAutoRetries
      );
    }
  }

  return { settings: next, requeuedBatches };
}

export async function setNeonJobAutoRetry(
  jobId: string,
  autoRetryFailed: boolean,
  maxAutoRetries?: number
) {
  const [job] = await db
    .select()
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);
  if (!job) throw new Error(`Job ${jobId} not found.`);

  const globalSettings = await getNeonQueueSettings();
  const existingCfg = extractJobConfig(job);
  const nextMax = Number.isFinite(Number(maxAutoRetries))
    ? Math.max(1, Math.min(5, Math.round(Number(maxAutoRetries))))
    : existingCfg.maxAutoRetries ?? globalSettings.maxAutoRetries;

  const existingSummary =
    job.auditSummaryJson && typeof job.auditSummaryJson === 'object'
      ? (job.auditSummaryJson as Record<string, any>)
      : {};

  const nextSummary = {
    ...existingSummary,
    retryPolicy: {
      autoRetryFailed: Boolean(autoRetryFailed),
      maxAutoRetries: nextMax,
      ...(existingCfg.maxPagesPerBatch ? { maxPagesPerBatch: existingCfg.maxPagesPerBatch } : {}),
    },
  };

  await db
    .update(neonDukascopyJobs)
    .set({
      auditSummaryJson: nextSummary,
      updatedAt: new Date(),
    })
    .where(eq(neonDukascopyJobs.jobId, jobId));

  let requeuedBatches = 0;
  if (autoRetryFailed) {
    requeuedBatches = await requeueEligibleFailedBatches(jobId, nextMax);
  }

  const updated = await getNeonJobDetail(jobId);
  return { job: updated, requeuedBatches };
}

export interface CreateNeonJobInput {
  instrument: string;
  dataMode: NeonDataMode;
  rangeMode: NeonRangeMode;
  ohlcInterval?: NeonOhlcInterval;
  startDate?: string;
  endDate?: string;
  monthYm?: string;
  year?: number;
  skipExistingVerified?: boolean;
  createdBy?: string;
  maxPagesPerBatch?: number;
  autoRetryFailed?: boolean;
  maxAutoRetries?: number;
}

export async function createNeonDownloadJob(input: CreateNeonJobInput) {
  const spec = resolveDukascopyInstrument(input.instrument || 'XAUUSD');
  const dataMode: NeonDataMode =
    input.dataMode === 'TICK_PRICE_ONLY' || input.dataMode === 'OHLC' ? input.dataMode : 'TICK_VOLUME';
  const rangeMode: NeonRangeMode =
    input.rangeMode === 'MONTHLY' || input.rangeMode === 'YEARLY' ? input.rangeMode : 'CUSTOM';
  const ohlcInterval: NeonOhlcInterval =
    input.ohlcInterval === '1HOUR' || input.ohlcInterval === '1DAY' ? input.ohlcInterval : '1MIN';
  const skipExistingVerified = input.skipExistingVerified !== false;

  const { startUtc, endUtc } = resolveNeonUtcRange({
    rangeMode,
    startDate: input.startDate,
    endDate: input.endDate,
    monthYm: input.monthYm,
    year: input.year,
  });

  const intervalKey = dataMode === 'OHLC' ? ohlcInterval : 'TICK';
  const dedupeKey = `DUKASCOPY|${spec.symbol}|${dataMode}|${intervalKey}|${startUtc}|${endUtc}`;

  // 1. Prevent duplicate active jobs for the exact same scope
  const existingActive = await db
    .select()
    .from(neonDukascopyJobs)
    .where(
      and(
        eq(neonDukascopyJobs.dedupeKey, dedupeKey),
        inArray(neonDukascopyJobs.status, ['PENDING', 'RUNNING', 'CANCEL_REQUESTED'])
      )
    )
    .limit(1);

  if (existingActive[0]) {
    const globalSettings = await getNeonQueueSettings();
    const batches = await db
      .select()
      .from(neonDukascopyBatches)
      .where(eq(neonDukascopyBatches.jobId, existingActive[0].jobId))
      .orderBy(asc(neonDukascopyBatches.batchStartUtc));
    return {
      duplicate: true,
      job: decorateJobWithPolicy(existingActive[0], globalSettings),
      batches,
      message: `Duplicate active job prevented: existing job ${existingActive[0].jobId} is already ${existingActive[0].status}.`,
    };
  }

  // 2. Plan monthly batches
  const plannedBatches = generateMonthlyBatches({
    instrument: spec.symbol,
    dataMode,
    ohlcInterval,
    startUtc,
    endUtc,
  });

  const jobId = genId('NEON_JOB');
  let skippedCount = 0;
  let totalSkippedRecords = 0;

  const batchRowsToInsert: (typeof neonDukascopyBatches.$inferInsert)[] = [];

  for (let i = 0; i < plannedBatches.length; i++) {
    const plan = plannedBatches[i];
    const batchId = `${jobId}_B${String(i + 1).padStart(3, '0')}`;

    let reusedVerified: (typeof neonDukascopyBatches.$inferSelect) | null = null;
    if (skipExistingVerified) {
      const candidates = await db
        .select()
        .from(neonDukascopyBatches)
        .where(
          and(
            eq(neonDukascopyBatches.batchKey, plan.batchKey),
            eq(neonDukascopyBatches.validationStatus, 'VERIFIED'),
            inArray(neonDukascopyBatches.status, ['COMPLETED', 'SKIPPED'])
          )
        )
        .orderBy(desc(neonDukascopyBatches.updatedAt))
        .limit(3);

      for (const c of candidates) {
        if (c.csvPath && verifyFileSha256(c.csvPath, c.checksumSha256)) {
          reusedVerified = c;
          break;
        }
      }
    }

    if (reusedVerified) {
      skippedCount++;
      totalSkippedRecords += reusedVerified.recordsCount;
      batchRowsToInsert.push({
        batchId,
        jobId,
        provider: 'DUKASCOPY',
        instrument: spec.symbol,
        dataMode,
        batchKey: plan.batchKey,
        monthLabel: plan.monthLabel,
        batchStartUtc: plan.batchStartUtc,
        batchEndUtc: plan.batchEndUtc,
        status: 'SKIPPED',
        attemptCount: 0,
        recordsCount: reusedVerified.recordsCount,
        csvPath: reusedVerified.csvPath,
        zipPath: reusedVerified.zipPath,
        auditReportPath: reusedVerified.auditReportPath,
        fileSizeBytes: reusedVerified.fileSizeBytes,
        checksumSha256: reusedVerified.checksumSha256,
        volumeAvailable: reusedVerified.volumeAvailable,
        volumeUnits: reusedVerified.volumeUnits,
        validationStatus: 'VERIFIED',
        auditReportJson: reusedVerified.auditReportJson,
        errorMessage: `Skipped: verified file already exists (${reusedVerified.batchId})`,
        downloadedAt: reusedVerified.downloadedAt,
      });
    } else {
      batchRowsToInsert.push({
        batchId,
        jobId,
        provider: 'DUKASCOPY',
        instrument: spec.symbol,
        dataMode,
        batchKey: plan.batchKey,
        monthLabel: plan.monthLabel,
        batchStartUtc: plan.batchStartUtc,
        batchEndUtc: plan.batchEndUtc,
        status: 'PENDING',
        attemptCount: 0,
        recordsCount: 0,
        volumeAvailable: false,
        volumeUnits: 'PENDING',
        validationStatus: 'UNAUDITED',
      });
    }
  }

  const allSkipped = skippedCount === plannedBatches.length;

  const globalSettings = await getNeonQueueSettings();
  const jobAutoRetry =
    typeof input.autoRetryFailed === 'boolean'
      ? input.autoRetryFailed
      : globalSettings.autoRetryFailed;
  const jobMaxAutoRetries =
    Number.isFinite(Number(input.maxAutoRetries))
      ? Math.max(1, Math.min(5, Math.round(Number(input.maxAutoRetries))))
      : globalSettings.maxAutoRetries;

  const initialRetryMeta = {
    retryPolicy: {
      autoRetryFailed: jobAutoRetry,
      maxAutoRetries: jobMaxAutoRetries,
      ...(input.maxPagesPerBatch ? { maxPagesPerBatch: input.maxPagesPerBatch } : {}),
    },
  };

  const [createdJob] = await db
    .insert(neonDukascopyJobs)
    .values({
      jobId,
      dedupeKey,
      provider: 'DUKASCOPY',
      instrument: spec.symbol,
      dataMode,
      rangeMode,
      ohlcInterval: intervalKey,
      startUtc,
      endUtc,
      skipExistingVerified,
      status: allSkipped ? 'COMPLETED' : 'PENDING',
      totalBatches: plannedBatches.length,
      completedBatches: 0,
      failedBatches: 0,
      skippedBatches: skippedCount,
      progressPct: allSkipped ? 100 : Math.round((skippedCount / plannedBatches.length) * 100),
      totalRecords: totalSkippedRecords,
      auditSummaryJson: initialRetryMeta,
      createdBy: input.createdBy || 'researcher',
      completedAt: allSkipped ? new Date() : null,
    })
    .returning();

  await db.insert(neonDukascopyBatches).values(batchRowsToInsert);

  if (allSkipped) {
    await finalizeJobIfDone(jobId);
  }

  const finalJob = (
    await db.select().from(neonDukascopyJobs).where(eq(neonDukascopyJobs.jobId, jobId)).limit(1)
  )[0] || createdJob;
  const finalBatches = await db
    .select()
    .from(neonDukascopyBatches)
    .where(eq(neonDukascopyBatches.jobId, jobId))
    .orderBy(asc(neonDukascopyBatches.batchStartUtc));

  return {
    duplicate: false,
    job: decorateJobWithPolicy(finalJob, globalSettings),
    batches: finalBatches,
    message: allSkipped
      ? `All ${plannedBatches.length} batch(es) already downloaded and verified on disk; job marked COMPLETED (skipped).`
      : `Queued NEON download job ${jobId} across ${plannedBatches.length} monthly batch(es)${jobAutoRetry ? ` (auto-retry ON, max ${jobMaxAutoRetries} attempts)` : ''}.`,
  };
}

export async function recoverInterruptedNeonJobs(
  staleMs: number = 1000 * 60 * 5
): Promise<number> {
  const cutoff = staleMs > 0 ? new Date(Date.now() - staleMs) : null;

  const batchWhere = cutoff
    ? and(eq(neonDukascopyBatches.status, 'RUNNING'), lt(neonDukascopyBatches.updatedAt, cutoff))
    : eq(neonDukascopyBatches.status, 'RUNNING');

  const jobWhere = cutoff
    ? and(eq(neonDukascopyJobs.status, 'RUNNING'), lt(neonDukascopyJobs.updatedAt, cutoff))
    : eq(neonDukascopyJobs.status, 'RUNNING');

  const resetBatches = await db
    .update(neonDukascopyBatches)
    .set({
      status: 'PENDING',
      errorMessage: 'Recovered after interrupted run',
      updatedAt: new Date(),
    })
    .where(batchWhere)
    .returning({ jobId: neonDukascopyBatches.jobId });

  const resetJobs = await db
    .update(neonDukascopyJobs)
    .set({
      status: 'PENDING',
      updatedAt: new Date(),
    })
    .where(jobWhere)
    .returning({ jobId: neonDukascopyJobs.jobId });

  return resetBatches.length + resetJobs.length;
}

export async function cancelNeonJob(jobId: string) {
  const [job] = await db
    .select()
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);

  if (!job) throw new Error(`Job ${jobId} not found.`);
  if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
    return job;
  }

  if (job.status === 'PENDING' || job.status === 'FAILED') {
    await db
      .update(neonDukascopyBatches)
      .set({ status: 'CANCELLED', updatedAt: new Date() })
      .where(and(eq(neonDukascopyBatches.jobId, jobId), eq(neonDukascopyBatches.status, 'PENDING')));

    const [updated] = await db
      .update(neonDukascopyJobs)
      .set({ status: 'CANCELLED', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(neonDukascopyJobs.jobId, jobId))
      .returning();
    return updated;
  }

  // Currently RUNNING -> signal safe cancellation
  const [requested] = await db
    .update(neonDukascopyJobs)
    .set({ status: 'CANCEL_REQUESTED', updatedAt: new Date() })
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .returning();
  return requested;
}

export async function retryFailedNeonBatches(jobId: string) {
  const [job] = await db
    .select()
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);
  if (!job) throw new Error(`Job ${jobId} not found.`);

  const retried = await db
    .update(neonDukascopyBatches)
    .set({
      status: 'PENDING',
      errorMessage: null,
      validationStatus: 'UNAUDITED',
      auditReportJson: null,
      updatedAt: new Date(),
    })
    .where(and(eq(neonDukascopyBatches.jobId, jobId), eq(neonDukascopyBatches.status, 'FAILED')))
    .returning();

  const batches = await recomputeJobProgress(jobId);
  const hasPendingWork = batches.some((b) => b.status === 'PENDING' || b.status === 'RUNNING');

  if (retried.length > 0 || hasPendingWork) {
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'PENDING',
        failedBatches: 0,
        errorMessage: null,
        completedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(neonDukascopyJobs.jobId, jobId));
  }

  return { retriedCount: retried.length };
}

export async function resumeNeonJob(jobId: string) {
  const [job] = await db
    .select()
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);
  if (!job) throw new Error(`Job ${jobId} not found.`);

  const resumed = await db
    .update(neonDukascopyBatches)
    .set({
      status: 'PENDING',
      errorMessage: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(neonDukascopyBatches.jobId, jobId),
        inArray(neonDukascopyBatches.status, ['FAILED', 'CANCELLED', 'RUNNING'])
      )
    )
    .returning();

  const batches = await recomputeJobProgress(jobId);
  const hasPendingWork = batches.some((b) => b.status === 'PENDING' || b.status === 'RUNNING');

  if (resumed.length > 0 || hasPendingWork) {
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'PENDING',
        errorMessage: null,
        completedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(neonDukascopyJobs.jobId, jobId));
  }

  return { resumedCount: resumed.length };
}

async function isJobCancelRequested(jobId: string): Promise<boolean> {
  const rows = await db
    .select({ status: neonDukascopyJobs.status })
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);
  return rows[0]?.status === 'CANCEL_REQUESTED' || rows[0]?.status === 'CANCELLED';
}

async function recomputeJobProgress(jobId: string) {
  const batches = await db
    .select()
    .from(neonDukascopyBatches)
    .where(eq(neonDukascopyBatches.jobId, jobId));

  const total = batches.length || 1;
  const completed = batches.filter((b) => b.status === 'COMPLETED').length;
  const skipped = batches.filter((b) => b.status === 'SKIPPED').length;
  const failed = batches.filter((b) => b.status === 'FAILED').length;
  const cancelled = batches.filter((b) => b.status === 'CANCELLED').length;
  const finished = completed + skipped + failed + cancelled;
  const totalRecords = batches.reduce(
    (acc, b) => acc + (b.status === 'COMPLETED' || b.status === 'SKIPPED' ? b.recordsCount : 0),
    0
  );
  const progressPct = Math.min(100, Math.round((finished / total) * 100));

  await db
    .update(neonDukascopyJobs)
    .set({
      totalBatches: batches.length,
      completedBatches: completed,
      skippedBatches: skipped,
      failedBatches: failed,
      totalRecords,
      progressPct,
      updatedAt: new Date(),
    })
    .where(eq(neonDukascopyJobs.jobId, jobId));

  return batches;
}

async function finalizeJobIfDone(jobId: string) {
  const batches = await recomputeJobProgress(jobId);
  const hasPending = batches.some((b) => b.status === 'PENDING' || b.status === 'RUNNING');
  if (hasPending) return false;

  const [job] = await db
    .select()
    .from(neonDukascopyJobs)
    .where(eq(neonDukascopyJobs.jobId, jobId))
    .limit(1);
  if (!job) return true;

  if (job.status === 'CANCEL_REQUESTED' || job.status === 'CANCELLED') {
    await db
      .update(neonDukascopyJobs)
      .set({ status: 'CANCELLED', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(neonDukascopyJobs.jobId, jobId));
    return true;
  }

  const failedBatches = batches.filter((b) => b.status === 'FAILED');
  if (failedBatches.length > 0) {
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'FAILED',
        errorMessage: `${failedBatches.length} batch(es) failed validation or acquisition.`,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(neonDukascopyJobs.jobId, jobId));
    return true;
  }

  const allVerified = batches.every(
    (b) => (b.status === 'COMPLETED' || b.status === 'SKIPPED') && b.validationStatus === 'VERIFIED'
  );
  if (!allVerified) {
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'FAILED',
        errorMessage: 'One or more batches lack VERIFIED audit status.',
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(neonDukascopyJobs.jobId, jobId));
    return true;
  }

  const existingCfg = extractJobConfig(job);
  const auditSummary = {
    jobId: job.jobId,
    provider: 'DUKASCOPY',
    instrument: job.instrument,
    dataMode: job.dataMode,
    ohlcInterval: job.ohlcInterval,
    startUtc: job.startUtc,
    endUtc: job.endUtc,
    validationStatus: 'VERIFIED',
    batchCount: batches.length,
    totalRecords: batches.reduce((s, b) => s + b.recordsCount, 0),
    volumeAvailable: batches.every((b) => b.volumeAvailable),
    volumeUnits: batches[0]?.volumeUnits || 'UNAVAILABLE',
    auditedAtUtc: new Date().toISOString(),
    retryPolicy: {
      ...(existingCfg.autoRetryFailed !== undefined ? { autoRetryFailed: existingCfg.autoRetryFailed } : {}),
      ...(existingCfg.maxAutoRetries !== undefined ? { maxAutoRetries: existingCfg.maxAutoRetries } : {}),
      ...(existingCfg.maxPagesPerBatch !== undefined ? { maxPagesPerBatch: existingCfg.maxPagesPerBatch } : {}),
    },
    batches: batches.map((b) => ({
      batchId: b.batchId,
      monthLabel: b.monthLabel,
      status: b.status,
      validationStatus: b.validationStatus,
      recordsCount: b.recordsCount,
      checksumSha256: b.checksumSha256,
      checks: (b.auditReportJson as any)?.checks || null,
    })),
  };

  const archive = buildConsolidatedJobArchive({
    jobId: job.jobId,
    instrument: job.instrument,
    dataMode: job.dataMode as NeonDataMode,
    ohlcInterval: job.ohlcInterval,
    startUtc: job.startUtc,
    endUtc: job.endUtc,
    batches,
    auditSummary,
  });

  await db
    .update(neonDukascopyJobs)
    .set({
      status: 'COMPLETED',
      progressPct: 100,
      totalRecords: archive.totalRecords,
      manifestPath: archive.manifestPath,
      archiveZipPath: archive.zipPath,
      auditSummaryJson: auditSummary,
      completedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(neonDukascopyJobs.jobId, jobId));

  // Register controlled verified dataset in neon_dataset_registry
  const datasetKey = `NEON_${job.instrument}_${job.dataMode}_${job.ohlcInterval}_${job.jobId}`;
  await db
    .insert(neonDatasetRegistry)
    .values({
      datasetKey,
      jobId: job.jobId,
      provider: 'DUKASCOPY',
      instrument: job.instrument,
      dataMode: job.dataMode,
      ohlcInterval: job.ohlcInterval,
      startUtc: job.startUtc,
      endUtc: job.endUtc,
      recordsCount: archive.totalRecords,
      barsCount: job.dataMode === 'OHLC' ? archive.totalRecords : 0,
      volumeAvailable: auditSummary.volumeAvailable,
      volumeUnits: auditSummary.volumeUnits,
      validationStatus: 'VERIFIED',
      csvPath: archive.combinedCsvPath,
      zipPath: archive.zipPath,
      auditReportPath: archive.auditReportPath,
      manifestPath: archive.manifestPath,
      fileSizeBytes: archive.fileSizeBytes,
      checksumSha256: archive.checksumSha256,
      auditSummaryJson: auditSummary,
      downloadTimestamp: new Date(),
    })
    .onConflictDoNothing();

  return true;
}

export async function processNeonDownloadQueueOnce(options?: {
  maxPagesPerBatch?: number;
  ignoreBackoff?: boolean;
}) {
  const globalSettings = await getNeonQueueSettings();

  // Scan up to 25 active jobs so jobs waiting in retry backoff do not starve later queued jobs
  const candidateJobs = await db
    .select()
    .from(neonDukascopyJobs)
    .where(inArray(neonDukascopyJobs.status, ['PENDING', 'RUNNING', 'CANCEL_REQUESTED']))
    .orderBy(asc(neonDukascopyJobs.createdAt))
    .limit(25);

  const nowMs = Date.now();

  for (const job of candidateJobs) {
    if (job.status === 'CANCEL_REQUESTED') {
      await db
        .update(neonDukascopyBatches)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(and(eq(neonDukascopyBatches.jobId, job.jobId), eq(neonDukascopyBatches.status, 'PENDING')));
      await finalizeJobIfDone(job.jobId);
      return { processedJobId: job.jobId, status: 'CANCELLED' };
    }

    const pendingBatches = await db
      .select()
      .from(neonDukascopyBatches)
      .where(
        and(eq(neonDukascopyBatches.jobId, job.jobId), eq(neonDukascopyBatches.status, 'PENDING'))
      )
      .orderBy(asc(neonDukascopyBatches.batchStartUtc));

    if (pendingBatches.length === 0) {
      await finalizeJobIfDone(job.jobId);
      continue;
    }

    // Respect exponential backoff window for auto-retried batches
    const nextBatch = pendingBatches.find((b) => {
      if (options?.ignoreBackoff) return true;
      const retryAfterStr = (b.auditReportJson as any)?.retryState?.nextRetryAtUtc;
      if (!retryAfterStr) return true;
      const retryAfterMs = Date.parse(retryAfterStr);
      return !Number.isFinite(retryAfterMs) || retryAfterMs <= nowMs;
    });

    if (!nextBatch) {
      continue;
    }

    // Atomically mark job & batch RUNNING
    await db
      .update(neonDukascopyJobs)
      .set({
        status: 'RUNNING',
        startedAt: job.startedAt || new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(neonDukascopyJobs.jobId, job.jobId), inArray(neonDukascopyJobs.status, ['PENDING', 'RUNNING'])));

    const claimed = await db
      .update(neonDukascopyBatches)
      .set({
        status: 'RUNNING',
        attemptCount: nextBatch.attemptCount + 1,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(
        and(eq(neonDukascopyBatches.batchId, nextBatch.batchId), eq(neonDukascopyBatches.status, 'PENDING'))
      )
      .returning();

    if (!claimed[0]) continue;

    const jobCfg = extractJobConfig(job);
    const jobMaxPages = jobCfg.maxPagesPerBatch || options?.maxPagesPerBatch || 40;
    const effectiveAutoRetry = jobCfg.autoRetryFailed ?? globalSettings.autoRetryFailed;
    const effectiveMaxRetries = jobCfg.maxAutoRetries ?? globalSettings.maxAutoRetries;
    const currentAttempt = claimed[0].attemptCount;

    try {
      let csvContent = '';
      let auditReport: NeonAuditReport;

      if (job.dataMode === 'OHLC') {
        const fetched = await fetchDukascopyOhlcRange({
          instrument: job.instrument,
          batchStartUtc: nextBatch.batchStartUtc,
          batchEndUtc: nextBatch.batchEndUtc,
          ohlcInterval: (job.ohlcInterval as NeonOhlcInterval) || '1MIN',
          maxPages: jobMaxPages,
          isCancelled: () => isJobCancelRequested(job.jobId),
          onPageProgress: async (barsSoFar) => {
            await db
              .update(neonDukascopyBatches)
              .set({ recordsCount: barsSoFar, updatedAt: new Date() })
              .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
            await db
              .update(neonDukascopyJobs)
              .set({ updatedAt: new Date() })
              .where(eq(neonDukascopyJobs.jobId, job.jobId));
          },
        });

        auditReport = auditNeonOhlcBatch({
          instrument: job.instrument,
          requestedStartUtc: nextBatch.batchStartUtc,
          requestedEndUtc: nextBatch.batchEndUtc,
          bars: fetched.bars,
          volumeUnits: fetched.volumeUnits,
          extraNotes: [`pagesFetched=${fetched.pagesFetched}`, `interval=${job.ohlcInterval}`],
        });

        if (auditReport.passed) {
          csvContent = serializeNeonOhlcCsv(fetched.bars);
        }
      } else {
        const tickMode = job.dataMode === 'TICK_PRICE_ONLY' ? 'TICK_PRICE_ONLY' : 'TICK_VOLUME';
        const fetched = await fetchDukascopyTickRange({
          instrument: job.instrument,
          batchStartUtc: nextBatch.batchStartUtc,
          batchEndUtc: nextBatch.batchEndUtc,
          dataMode: tickMode,
          maxPages: jobMaxPages,
          isCancelled: () => isJobCancelRequested(job.jobId),
          onPageProgress: async (ticksSoFar) => {
            await db
              .update(neonDukascopyBatches)
              .set({ recordsCount: ticksSoFar, updatedAt: new Date() })
              .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
            await db
              .update(neonDukascopyJobs)
              .set({ updatedAt: new Date() })
              .where(eq(neonDukascopyJobs.jobId, job.jobId));
          },
        });

        const extraNotes = [`pagesFetched=${fetched.pagesFetched}`];
        if (fetched.reachedSafetyPageCap) {
          extraNotes.push(
            `Safety page cap (${jobMaxPages} pages / ${fetched.ticks.length} ticks) reached for this batch slice.`
          );
        }

        auditReport = auditNeonTickBatch({
          instrument: job.instrument,
          dataMode: tickMode,
          requestedStartUtc: nextBatch.batchStartUtc,
          requestedEndUtc: nextBatch.batchEndUtc,
          ticks: fetched.ticks,
          volumeUnits: fetched.volumeUnits,
          extraNotes,
        });

        if (auditReport.passed) {
          csvContent = serializeNeonTicksCsv(fetched.ticks, tickMode);
        }
      }

      const archived = archiveNeonBatch({
        jobId: job.jobId,
        batchId: nextBatch.batchId,
        batchKey: nextBatch.batchKey,
        instrument: job.instrument,
        dataMode: job.dataMode as NeonDataMode,
        ohlcInterval: job.ohlcInterval,
        monthLabel: nextBatch.monthLabel,
        batchStartUtc: nextBatch.batchStartUtc,
        batchEndUtc: nextBatch.batchEndUtc,
        csvContent: auditReport.passed ? csvContent : undefined,
        auditReport,
      });

      if (!auditReport.passed) {
        await db
          .update(neonDukascopyBatches)
          .set({
            status: 'FAILED',
            recordsCount: auditReport.checks.totalRecords,
            auditReportPath: archived.auditReportPath,
            volumeAvailable: auditReport.volumeAvailable,
            volumeUnits: auditReport.volumeUnits,
            validationStatus: 'REJECTED',
            auditReportJson: auditReport,
            errorMessage: auditReport.failureReasons.join(' | ').slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
      } else {
        await db
          .update(neonDukascopyBatches)
          .set({
            status: 'COMPLETED',
            recordsCount: auditReport.checks.totalRecords,
            csvPath: archived.csvPath,
            zipPath: archived.zipPath,
            auditReportPath: archived.auditReportPath,
            fileSizeBytes: archived.fileSizeBytes,
            checksumSha256: archived.checksumSha256,
            volumeAvailable: auditReport.volumeAvailable,
            volumeUnits: auditReport.volumeUnits,
            validationStatus: 'VERIFIED',
            auditReportJson: auditReport,
            errorMessage: null,
            downloadedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
      }
    } catch (err: any) {
      const msg = String(err?.message || 'Batch acquisition error');
      const isCancelled = msg === 'DOWNLOAD_CANCELLED_BY_USER';
      const shouldAutoRetry =
        !isCancelled && effectiveAutoRetry && currentAttempt < effectiveMaxRetries;

      if (shouldAutoRetry) {
        const delaySec =
          globalSettings.backoffSeconds * Math.pow(2, Math.max(0, currentAttempt - 1));
        const nextRetryAtUtc = new Date(Date.now() + delaySec * 1000).toISOString();
        await db
          .update(neonDukascopyBatches)
          .set({
            status: 'PENDING',
            validationStatus: 'UNAUDITED',
            auditReportJson: {
              retryState: {
                autoRetryScheduled: true,
                attempt: currentAttempt,
                maxAutoRetries: effectiveMaxRetries,
                backoffSeconds: delaySec,
                nextRetryAtUtc,
                lastError: msg.slice(0, 300),
              },
            },
            errorMessage: `[Auto-retry ${currentAttempt}/${effectiveMaxRetries} scheduled at ${nextRetryAtUtc.slice(11, 19)}Z] ${msg}`.slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
        await recomputeJobProgress(job.jobId);
        return {
          processedJobId: job.jobId,
          processedBatchId: nextBatch.batchId,
          autoRetryScheduled: true,
          nextRetryAtUtc,
          attempt: currentAttempt,
        };
      }

      await db
        .update(neonDukascopyBatches)
        .set({
          status: isCancelled ? 'CANCELLED' : 'FAILED',
          validationStatus: 'UNAUDITED',
          errorMessage:
            !isCancelled && effectiveAutoRetry && currentAttempt >= effectiveMaxRetries
              ? `[Auto-retry exhausted ${currentAttempt}/${effectiveMaxRetries}] ${msg}`.slice(0, 500)
              : msg.slice(0, 500),
          updatedAt: new Date(),
        })
        .where(eq(neonDukascopyBatches.batchId, nextBatch.batchId));
    }

    await finalizeJobIfDone(job.jobId);
    return { processedJobId: job.jobId, processedBatchId: nextBatch.batchId };
  }

  return null;
}

export async function listNeonJobsWithBatches(limit: number = 20) {
  const [jobs, globalSettings] = await Promise.all([
    db
      .select()
      .from(neonDukascopyJobs)
      .orderBy(desc(neonDukascopyJobs.createdAt))
      .limit(Math.max(1, Math.min(50, limit))),
    getNeonQueueSettings(),
  ]);

  const result = [];
  for (const j of jobs) {
    const batches = await db
      .select()
      .from(neonDukascopyBatches)
      .where(eq(neonDukascopyBatches.jobId, j.jobId))
      .orderBy(asc(neonDukascopyBatches.batchStartUtc));
    result.push({ ...decorateJobWithPolicy(j, globalSettings), batches });
  }
  return result;
}

export async function getNeonJobDetail(jobId: string) {
  const [jobRows, globalSettings] = await Promise.all([
    db
      .select()
      .from(neonDukascopyJobs)
      .where(eq(neonDukascopyJobs.jobId, jobId))
      .limit(1),
    getNeonQueueSettings(),
  ]);
  const job = jobRows[0];
  if (!job) return null;

  const batches = await db
    .select()
    .from(neonDukascopyBatches)
    .where(eq(neonDukascopyBatches.jobId, jobId))
    .orderBy(asc(neonDukascopyBatches.batchStartUtc));
  return { ...decorateJobWithPolicy(job, globalSettings), batches };
}

export async function listNeonDatasets() {
  return db
    .select()
    .from(neonDatasetRegistry)
    .orderBy(desc(neonDatasetRegistry.createdAt))
    .limit(50);
}
