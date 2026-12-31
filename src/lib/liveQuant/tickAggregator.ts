/**
 * AXIOM Live Quant — Tick Buffer & Deterministic OHLCV / Order-Flow Aggregator
 *
 * Strict integrity guarantees:
 *  - Zero fabricated prices or interpolated candles
 *  - Strict duplicate tradeId rejection (never double-counts volume)
 *  - Chronological ordering by exchange event timestamp (handles out-of-order arrivals)
 *  - Accurate Binance aggressor side: buyerIsMaker === false => BUY taker, true => SELL taker
 *  - Empty intervals remain gaps (never filled with flat candles)
 *  - Bounded memory with configurable retention capacity
 */

import {
  AggressorSide,
  DataOriginTag,
  DataQualityStats,
  NormalizedTradeTick,
  ReconstructedBar,
} from './types';

export function classifyAggressorFromBuyerMaker(buyerIsMaker: boolean): AggressorSide {
  return buyerIsMaker ? 'SELL' : 'BUY';
}

export interface IngestResult {
  accepted: boolean;
  reason?: 'DUPLICATE' | 'INVALID' | 'DATASET_MISMATCH';
  outOfOrder?: boolean;
}

export class BoundedTickBuffer {
  private readonly datasetKey: string;
  private maxTicks: number;
  private ticks: NormalizedTradeTick[] = [];
  private seenIds: Set<string> = new Set();
  private seenQueue: string[] = [];
  private maxSeenIds: number;

  private totalAccepted = 0;
  private duplicateRejected = 0;
  private outOfOrderReordered = 0;
  private invalidRejected = 0;
  private gapEventsDetected = 0;
  private reconnectCount = 0;
  private liveWsTicks = 0;
  private backfillTicks = 0;
  private lastLocalReceiveMs: number | null = null;
  private lastMaxExchangeTs = 0;

  constructor(datasetKey: string, maxTicks: number = 4000) {
    this.datasetKey = datasetKey;
    this.maxTicks = Math.max(100, Math.min(25_000, Math.round(maxTicks)));
    this.maxSeenIds = Math.max(this.maxTicks * 2, 10_000);
  }

  public setMaxTicks(limit: number) {
    this.maxTicks = Math.max(100, Math.min(25_000, Math.round(limit)));
    this.maxSeenIds = Math.max(this.maxTicks * 2, 10_000);
    this.trimOverflow();
  }

  public recordReconnect() {
    this.reconnectCount += 1;
  }

  public recordGap() {
    this.gapEventsDetected += 1;
  }

  public clear() {
    this.ticks = [];
    this.seenIds.clear();
    this.seenQueue = [];
    this.totalAccepted = 0;
    this.duplicateRejected = 0;
    this.outOfOrderReordered = 0;
    this.invalidRejected = 0;
    this.gapEventsDetected = 0;
    this.reconnectCount = 0;
    this.liveWsTicks = 0;
    this.backfillTicks = 0;
    this.lastLocalReceiveMs = null;
    this.lastMaxExchangeTs = 0;
  }

  public ingest(raw: NormalizedTradeTick): IngestResult {
    if (raw.datasetKey !== this.datasetKey) {
      this.invalidRejected += 1;
      return { accepted: false, reason: 'DATASET_MISMATCH' };
    }
    if (
      !raw.tradeId ||
      !Number.isFinite(raw.price) ||
      raw.price <= 0 ||
      !Number.isFinite(raw.quantity) ||
      raw.quantity <= 0 ||
      !Number.isFinite(raw.exchangeTimestamp) ||
      raw.exchangeTimestamp <= 0
    ) {
      this.invalidRejected += 1;
      return { accepted: false, reason: 'INVALID' };
    }

    if (this.seenIds.has(raw.tradeId)) {
      this.duplicateRejected += 1;
      return { accepted: false, reason: 'DUPLICATE' };
    }

    const tick: NormalizedTradeTick = {
      ...raw,
      aggressorSide: classifyAggressorFromBuyerMaker(raw.buyerIsMaker),
    };

    // Detect gap (> 30s between consecutive latest ticks on an active crypto feed)
    if (this.lastMaxExchangeTs > 0 && tick.exchangeTimestamp - this.lastMaxExchangeTs > 30_000) {
      this.gapEventsDetected += 1;
    }

    const isOutOfOrder = tick.exchangeTimestamp < this.lastMaxExchangeTs;
    if (isOutOfOrder) {
      this.outOfOrderReordered += 1;
      // Binary insert to preserve strict chronological ordering by exchangeTimestamp
      let lo = 0;
      let hi = this.ticks.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (this.ticks[mid].exchangeTimestamp <= tick.exchangeTimestamp) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      this.ticks.splice(lo, 0, tick);
    } else {
      this.ticks.push(tick);
      this.lastMaxExchangeTs = tick.exchangeTimestamp;
    }

    this.seenIds.add(tick.tradeId);
    this.seenQueue.push(tick.tradeId);
    if (this.seenQueue.length > this.maxSeenIds) {
      const drop = this.seenQueue.shift();
      if (drop !== undefined) this.seenIds.delete(drop);
    }

    this.totalAccepted += 1;
    if (tick.dataSource === 'LIVE_WS') this.liveWsTicks += 1;
    else this.backfillTicks += 1;
    this.lastLocalReceiveMs = tick.localReceiveTimestamp || Date.now();

    this.trimOverflow();
    return { accepted: true, outOfOrder: isOutOfOrder };
  }

  public ingestBatch(raws: NormalizedTradeTick[]): { accepted: number; duplicates: number; invalid: number } {
    let accepted = 0;
    let duplicates = 0;
    let invalid = 0;
    for (const r of raws) {
      const res = this.ingest(r);
      if (res.accepted) accepted += 1;
      else if (res.reason === 'DUPLICATE') duplicates += 1;
      else invalid += 1;
    }
    return { accepted, duplicates, invalid };
  }

  private trimOverflow() {
    if (this.ticks.length > this.maxTicks) {
      this.ticks.splice(0, this.ticks.length - this.maxTicks);
    }
  }

  public getTicks(): NormalizedTradeTick[] {
    return this.ticks.slice();
  }

  public getLatestTick(): NormalizedTradeTick | null {
    return this.ticks.length > 0 ? this.ticks[this.ticks.length - 1] : null;
  }

  public getStats(): DataQualityStats {
    const oldest = this.ticks.length > 0 ? this.ticks[0].exchangeTimestamp : null;
    const newest = this.ticks.length > 0 ? this.ticks[this.ticks.length - 1].exchangeTimestamp : null;
    const notes: string[] = [];
    let integrityOk = true;

    for (let i = 1; i < this.ticks.length; i++) {
      if (this.ticks[i].exchangeTimestamp < this.ticks[i - 1].exchangeTimestamp) {
        integrityOk = false;
        notes.push('Non-monotonic exchange timestamp detected in buffer.');
        break;
      }
    }
    if (this.invalidRejected > 0) {
      notes.push(`${this.invalidRejected} invalid trade event(s) rejected.`);
    }
    if (this.duplicateRejected > 0) {
      notes.push(`${this.duplicateRejected} duplicate trade ID(s) deduplicated.`);
    }
    if (this.gapEventsDetected > 0) {
      notes.push(`${this.gapEventsDetected} feed gap(s) >30s observed (no synthetic candles fabricated).`);
    }

    return {
      totalAccepted: this.totalAccepted,
      bufferedCount: this.ticks.length,
      maxCapacity: this.maxTicks,
      duplicateRejected: this.duplicateRejected,
      outOfOrderReordered: this.outOfOrderReordered,
      invalidRejected: this.invalidRejected,
      gapEventsDetected: this.gapEventsDetected,
      reconnectCount: this.reconnectCount,
      liveWsTicks: this.liveWsTicks,
      backfillTicks: this.backfillTicks,
      oldestTimestampMs: oldest,
      newestTimestampMs: newest,
      lastLocalReceiveMs: this.lastLocalReceiveMs,
      integrityOk,
      integrityNotes: notes,
    };
  }
}

/**
 * Deterministically reconstructs OHLCV + order-flow bars strictly from observed trade ticks.
 * - Deduplicates trade IDs defensively even when called standalone.
 * - Orders chronologically by exchangeTimestamp (tie-broken by tradeId lexicographically).
 * - Never fabricates bars for intervals without trades (gaps remain absent).
 */
export function reconstructBarsFromTicks(
  rawTicks: NormalizedTradeTick[],
  intervalSec: number,
  nowMs: number = Date.now()
): ReconstructedBar[] {
  if (!rawTicks.length || !Number.isFinite(intervalSec) || intervalSec <= 0) {
    return [];
  }

  const intervalMs = Math.round(intervalSec * 1000);
  const seen = new Set<string>();
  const clean: NormalizedTradeTick[] = [];

  for (const t of rawTicks) {
    if (
      !t ||
      !t.tradeId ||
      seen.has(t.tradeId) ||
      !Number.isFinite(t.price) ||
      t.price <= 0 ||
      !Number.isFinite(t.quantity) ||
      t.quantity <= 0 ||
      !Number.isFinite(t.exchangeTimestamp)
    ) {
      continue;
    }
    seen.add(t.tradeId);
    clean.push(t);
  }

  clean.sort((a, b) => {
    if (a.exchangeTimestamp !== b.exchangeTimestamp) {
      return a.exchangeTimestamp - b.exchangeTimestamp;
    }
    return a.tradeId.localeCompare(b.tradeId);
  });

  const buckets = new Map<
    number,
    {
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      buyVolume: number;
      sellVolume: number;
      tickCount: number;
      hasLive: boolean;
      hasBackfill: boolean;
      firstTradeId: string;
      lastTradeId: string;
    }
  >();

  for (const t of clean) {
    const bucketStartMs = Math.floor(t.exchangeTimestamp / intervalMs) * intervalMs;
    const side = classifyAggressorFromBuyerMaker(t.buyerIsMaker);
    const existing = buckets.get(bucketStartMs);

    if (!existing) {
      buckets.set(bucketStartMs, {
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volume: t.quantity,
        buyVolume: side === 'BUY' ? t.quantity : 0,
        sellVolume: side === 'SELL' ? t.quantity : 0,
        tickCount: 1,
        hasLive: t.dataSource === 'LIVE_WS',
        hasBackfill: t.dataSource !== 'LIVE_WS',
        firstTradeId: t.tradeId,
        lastTradeId: t.tradeId,
      });
    } else {
      if (t.price > existing.high) existing.high = t.price;
      if (t.price < existing.low) existing.low = t.price;
      existing.close = t.price;
      existing.volume += t.quantity;
      if (side === 'BUY') existing.buyVolume += t.quantity;
      else existing.sellVolume += t.quantity;
      existing.tickCount += 1;
      if (t.dataSource === 'LIVE_WS') existing.hasLive = true;
      else existing.hasBackfill = true;
      existing.lastTradeId = t.tradeId;
    }
  }

  const sortedStarts = Array.from(buckets.keys()).sort((a, b) => a - b);
  const bars: ReconstructedBar[] = [];

  for (let i = 0; i < sortedStarts.length; i++) {
    const startMs = sortedStarts[i];
    const endMs = startMs + intervalMs;
    const b = buckets.get(startMs)!;
    const source: DataOriginTag =
      b.hasLive && b.hasBackfill ? 'MIXED' : b.hasLive ? 'LIVE_WS' : 'REST_BACKFILL';

    // Rolling realized volatility (stddev of log close returns across last 20 observed bars, %)
    let realizedVolatilityPct: number | null = null;
    if (i >= 5) {
      const lookbackStart = Math.max(1, i - 19);
      const rets: number[] = [];
      for (let j = lookbackStart; j <= i; j++) {
        const prevClose = bars[j - 1].close;
        const curClose = j === i ? b.close : bars[j].close;
        if (prevClose > 0 && curClose > 0) {
          rets.push(Math.log(curClose / prevClose));
        }
      }
      if (rets.length >= 4) {
        const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
        const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1);
        realizedVolatilityPct = Math.sqrt(variance) * 100;
      }
    }

    bars.push({
      bucketStartMs: startMs,
      bucketEndMs: endMs,
      intervalSec,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: Number(b.volume.toFixed(8)),
      buyVolume: Number(b.buyVolume.toFixed(8)),
      sellVolume: Number(b.sellVolume.toFixed(8)),
      deltaVolume: Number((b.buyVolume - b.sellVolume).toFixed(8)),
      tickCount: b.tickCount,
      isComplete: nowMs >= endMs,
      source,
      firstTradeId: b.firstTradeId,
      lastTradeId: b.lastTradeId,
      realizedVolatilityPct,
    });
  }

  return bars;
}

/**
 * Computes window realized volatility (%) from chronological prices (returns stddev in %).
 */
export function computeWindowRealizedVolatilityPct(prices: number[]): number | null {
  if (prices.length < 6) return null;
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    if (prices[i - 1] > 0 && prices[i] > 0) {
      rets.push(Math.log(prices[i] / prices[i - 1]));
    }
  }
  if (rets.length < 5) return null;
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * 100;
}

export function computeOrderFlowSummary(ticks: NormalizedTradeTick[]) {
  let buyVolume = 0;
  let sellVolume = 0;
  let buyCount = 0;
  let sellCount = 0;
  for (const t of ticks) {
    const side = classifyAggressorFromBuyerMaker(t.buyerIsMaker);
    if (side === 'BUY') {
      buyVolume += t.quantity;
      buyCount += 1;
    } else {
      sellVolume += t.quantity;
      sellCount += 1;
    }
  }
  const totalVolume = buyVolume + sellVolume;
  const imbalanceRatio = totalVolume > 0 ? (buyVolume - sellVolume) / totalVolume : 0;
  return {
    buyVolume,
    sellVolume,
    totalVolume,
    deltaVolume: buyVolume - sellVolume,
    imbalanceRatio, // [-1, +1]
    buyCount,
    sellCount,
  };
}
