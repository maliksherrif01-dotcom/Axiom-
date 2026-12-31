/**
 * Axiom Quant AI - Phase C Type-Safe Drizzle Repository Helpers
 * Persists users, strategies, research experiments, portfolio allocations,
 * idempotent demo/paper order requests, system configuration, and audit events
 * to PostgreSQL with two-layer error handling (sanitizing raw DB exceptions).
 */

import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  users,
  auditEvents,
  strategyRegistry,
  researchExperiments,
  portfolioAllocations,
  orderRequests,
  systemConfiguration,
  jobRegistry,
} from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  role: 'RESEARCH' | 'OPERATOR' = 'RESEARCH'
) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, role })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function updateUserRole(params: {
  targetUid: string;
  newRole: 'RESEARCH' | 'OPERATOR';
  grantedBy: string;
  reason: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(users)
        .where(eq(users.uid, params.targetUid))
        .limit(1);

      if (existing.length === 0) return null;

      const previousRole = existing[0].role;
      const updated = await tx
        .update(users)
        .set({ role: params.newRole, updatedAt: new Date() })
        .where(eq(users.uid, params.targetUid))
        .returning();

      await tx.insert(auditEvents).values({
        eventId: `aud_role_${Date.now()}`,
        severity: 'CRITICAL',
        eventType: 'ROLE_CHANGE',
        actor: params.grantedBy,
        route: 'POST /api/admin/roles',
        detail: `User ${params.targetUid} role changed ${previousRole} -> ${params.newRole}. Reason: ${params.reason}`,
      });

      return { user: updated[0], previousRole, newRole: params.newRole };
    });
  } catch (error) {
    console.error('Database role update failed:', error);
    throw new Error('Failed to update user role.', { cause: error });
  }
}

export async function persistAuditEvent(entry: {
  eventId: string;
  severity: string;
  eventType: string;
  actor: string;
  route: string;
  detail: string;
}) {
  try {
    await db
      .insert(auditEvents)
      .values(entry)
      .onConflictDoNothing({ target: auditEvents.eventId });
  } catch (error) {
    console.error('Database audit insert failed:', error);
  }
}

export async function getPersistedAuditEvents(limit = 50) {
  try {
    return await db
      .select()
      .from(auditEvents)
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database audit query failed:', error);
    throw new Error('Failed to retrieve audit events.', { cause: error });
  }
}

export async function saveStrategy(input: {
  strategyKey: string;
  name: string;
  family: string;
  version?: string;
  status?: string;
  parametersJson: unknown;
  createdByUid?: string;
}) {
  try {
    const result = await db
      .insert(strategyRegistry)
      .values({
        strategyKey: input.strategyKey,
        name: input.name,
        family: input.family,
        version: input.version || '1.0.0',
        status: input.status || 'RESEARCH',
        parametersJson: input.parametersJson ?? {},
        createdByUid: input.createdByUid || null,
      })
      .onConflictDoUpdate({
        target: strategyRegistry.strategyKey,
        set: {
          name: input.name,
          family: input.family,
          version: input.version || '1.0.0',
          status: input.status || 'RESEARCH',
          parametersJson: input.parametersJson ?? {},
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database saveStrategy failed:', error);
    throw new Error('Failed to persist strategy.', { cause: error });
  }
}

export async function listStrategies(limit = 50) {
  try {
    return await db
      .select()
      .from(strategyRegistry)
      .orderBy(desc(strategyRegistry.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listStrategies failed:', error);
    throw new Error('Failed to list strategies.', { cause: error });
  }
}

export async function saveResearchExperiment(input: {
  experimentCode: string;
  symbol: string;
  experimentType: string;
  netReturnPct: number;
  profitFactor: number;
  sharpeRatio: number;
  maxDrawdownPct: number;
  cvar95Pct: number;
  metricsJson: unknown;
}) {
  try {
    const result = await db
      .insert(researchExperiments)
      .values({
        ...input,
        metricsJson: input.metricsJson ?? {},
      })
      .onConflictDoUpdate({
        target: researchExperiments.experimentCode,
        set: {
          netReturnPct: input.netReturnPct,
          profitFactor: input.profitFactor,
          sharpeRatio: input.sharpeRatio,
          maxDrawdownPct: input.maxDrawdownPct,
          cvar95Pct: input.cvar95Pct,
          metricsJson: input.metricsJson ?? {},
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database saveResearchExperiment failed:', error);
    throw new Error('Failed to persist research experiment.', { cause: error });
  }
}

export async function listResearchExperiments(limit = 50) {
  try {
    return await db
      .select()
      .from(researchExperiments)
      .orderBy(desc(researchExperiments.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listResearchExperiments failed:', error);
    throw new Error('Failed to list research experiments.', { cause: error });
  }
}

export async function savePortfolioAllocation(input: {
  snapshotId: string;
  strategyKey: string;
  weightPct: number;
  riskContributionPct: number;
  regime: string;
  ledoitWolfDelta: number;
}) {
  try {
    const result = await db.insert(portfolioAllocations).values(input).returning();
    return result[0];
  } catch (error) {
    console.error('Database savePortfolioAllocation failed:', error);
    throw new Error('Failed to persist portfolio allocation.', { cause: error });
  }
}

export async function listPortfolioAllocations(limit = 50) {
  try {
    return await db
      .select()
      .from(portfolioAllocations)
      .orderBy(desc(portfolioAllocations.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listPortfolioAllocations failed:', error);
    throw new Error('Failed to list portfolio allocations.', { cause: error });
  }
}

export async function createIdempotentOrderRequest(input: {
  idempotencyKey: string;
  environment: 'PAPER' | 'DEMO';
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  riskApproved: boolean;
}) {
  try {
    const inserted = await db
      .insert(orderRequests)
      .values({
        idempotencyKey: input.idempotencyKey,
        environment: input.environment,
        symbol: input.symbol,
        side: input.side,
        quantity: input.quantity,
        riskApproved: input.riskApproved,
        status: input.riskApproved ? 'QUEUED_DEMO' : 'REJECTED_RISK',
      })
      .onConflictDoNothing({ target: orderRequests.idempotencyKey })
      .returning();

    if (inserted.length > 0) {
      return { duplicate: false, order: inserted[0] };
    }
    const existing = await db
      .select()
      .from(orderRequests)
      .where(eq(orderRequests.idempotencyKey, input.idempotencyKey))
      .limit(1);
    return { duplicate: true, order: existing[0] };
  } catch (error) {
    console.error('Database createIdempotentOrderRequest failed:', error);
    throw new Error('Failed to persist order request.', { cause: error });
  }
}

export async function listOrderRequests(limit = 50) {
  try {
    return await db
      .select()
      .from(orderRequests)
      .orderBy(desc(orderRequests.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listOrderRequests failed:', error);
    throw new Error('Failed to list order requests.', { cause: error });
  }
}

export async function upsertSystemConfig(configKey: string, configValue: unknown, updatedBy: string) {
  try {
    const result = await db
      .insert(systemConfiguration)
      .values({ configKey, configValue: configValue ?? {}, updatedBy })
      .onConflictDoUpdate({
        target: systemConfiguration.configKey,
        set: { configValue: configValue ?? {}, updatedBy, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database upsertSystemConfig failed:', error);
    throw new Error('Failed to persist system configuration.', { cause: error });
  }
}

// Persistent MT5 Signal Queue (backed by order_requests with unique idempotencyKey)
export async function enqueueMt5Signal(input: {
  id: string;
  symbol: string;
  action: 'BUY' | 'SELL' | 'CLOSE_ALL';
  volumeLots: number;
  mode: 'DEMO' | 'PAPER';
}) {
  try {
    const inserted = await db
      .insert(orderRequests)
      .values({
        idempotencyKey: input.id,
        environment: input.mode,
        symbol: input.symbol,
        side: input.action,
        quantity: input.volumeLots,
        riskApproved: true,
        status: 'PENDING',
      })
      .onConflictDoNothing({ target: orderRequests.idempotencyKey })
      .returning();
    return inserted[0] || null;
  } catch (error) {
    console.error('Database enqueueMt5Signal failed:', error);
    throw new Error('Failed to persist MT5 signal.', { cause: error });
  }
}

export async function listPendingMt5Signals(limit = 50) {
  try {
    return await db
      .select()
      .from(orderRequests)
      .where(eq(orderRequests.status, 'PENDING'))
      .orderBy(desc(orderRequests.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listPendingMt5Signals failed:', error);
    throw new Error('Failed to list pending MT5 signals.', { cause: error });
  }
}

export async function ackMt5SignalOnce(id: string, finalStatus: 'EXECUTED' | 'REJECTED') {
  try {
    // Atomic conditional UPDATE: only transitions from PENDING -> EXECUTED/REJECTED once
    const updated = await db
      .update(orderRequests)
      .set({ status: finalStatus })
      .where(and(eq(orderRequests.idempotencyKey, id), eq(orderRequests.status, 'PENDING')))
      .returning();

    if (updated.length > 0) {
      return { outcome: 'ACKNOWLEDGED' as const, record: updated[0] };
    }

    const existing = await db
      .select()
      .from(orderRequests)
      .where(eq(orderRequests.idempotencyKey, id))
      .limit(1);

    if (existing.length === 0) {
      return { outcome: 'NOT_FOUND' as const, record: null };
    }
    return { outcome: 'ALREADY_ACKNOWLEDGED' as const, record: existing[0] };
  } catch (error) {
    console.error('Database ackMt5SignalOnce failed:', error);
    throw new Error('Failed to acknowledge MT5 signal.', { cause: error });
  }
}

export async function saveJobRecord(input: {
  jobId: string;
  jobType: string;
  status?: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progressPct?: number;
  inputParams?: unknown;
  resultLocation?: string | null;
}) {
  try {
    const result = await db
      .insert(jobRegistry)
      .values({
        jobId: input.jobId,
        jobType: input.jobType,
        status: input.status || 'QUEUED',
        progressPct: input.progressPct ?? 0,
        inputParams: input.inputParams ?? {},
        resultLocation: input.resultLocation ?? null,
      })
      .onConflictDoUpdate({
        target: jobRegistry.jobId,
        set: {
          status: input.status || 'QUEUED',
          progressPct: input.progressPct ?? 0,
          resultLocation: input.resultLocation ?? null,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database saveJobRecord failed:', error);
    throw new Error('Failed to persist job record.', { cause: error });
  }
}

export async function listJobRecords(limit = 50) {
  try {
    return await db
      .select()
      .from(jobRegistry)
      .orderBy(desc(jobRegistry.createdAt))
      .limit(limit);
  } catch (error) {
    console.error('Database listJobRecords failed:', error);
    throw new Error('Failed to list job records.', { cause: error });
  }
}
