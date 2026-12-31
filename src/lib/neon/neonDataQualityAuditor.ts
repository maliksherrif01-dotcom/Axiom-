/**
 * AXIOM NEON Dukascopy Data Quality Auditor
 *
 * Independent verification pipeline that checks:
 *  1. Invalid timestamps
 *  2. Out-of-order ticks / bars
 *  3. Duplicate timestamps / quotes
 *  4. Crossed quotes (bidPrice > askPrice)
 *  5. Nonpositive prices (<= 0)
 *  6. Negative volume (< 0)
 *  7. Missing volume fields (mandatory in TICK_VOLUME; never silently replaced with 0)
 *  8. Data outside requested [startUtc, endUtc) period (exclusive end convention)
 *  9. Missing or incomplete batches
 *
 * Never marks an unaudited or failing dataset as VERIFIED.
 */

import {
  NeonAuditChecks,
  NeonAuditReport,
  NeonDataMode,
  NeonOhlcRecord,
  NeonTickRecord,
} from './neonTypes.ts';

export function auditNeonTickBatch(params: {
  instrument: string;
  dataMode: 'TICK_VOLUME' | 'TICK_PRICE_ONLY';
  requestedStartUtc: string;
  requestedEndUtc: string;
  ticks: NeonTickRecord[];
  volumeUnits: string;
  extraNotes?: string[];
  allowEmptyMarketClosed?: boolean;
}): NeonAuditReport {
  const startMs = Date.parse(params.requestedStartUtc);
  const endMs = Date.parse(params.requestedEndUtc);
  const ticks = params.ticks || [];

  const checks: NeonAuditChecks = {
    totalRecords: ticks.length,
    invalidTimestamps: 0,
    outOfOrderRecords: 0,
    duplicateRecords: 0,
    crossedQuotes: 0,
    nonPositivePrices: 0,
    negativeVolumes: 0,
    missingVolumeFields: 0,
    outOfRangeRecords: 0,
    invalidOhlcEnvelopes: 0,
    emptyOrMissingBatch: ticks.length === 0,
  };

  let prevMs = -Infinity;
  const seenKeys = new Set<string>();
  let firstTs: string | null = null;
  let lastTs: string | null = null;
  let validVolumeRows = 0;

  for (const t of ticks) {
    const ms = Date.parse(t.timestamp);
    if (!Number.isFinite(ms)) {
      checks.invalidTimestamps++;
    } else {
      if (!firstTs) firstTs = new Date(ms).toISOString();
      lastTs = new Date(ms).toISOString();
      if (ms < prevMs) {
        checks.outOfOrderRecords++;
      }
      prevMs = ms;

      if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
        if (ms < startMs || ms >= endMs) {
          checks.outOfRangeRecords++;
        }
      }
    }

    const dedupeKey = `${t.timestamp}|${t.askPrice}|${t.bidPrice}`;
    if (seenKeys.has(dedupeKey)) {
      checks.duplicateRecords++;
    }
    seenKeys.add(dedupeKey);

    if (
      !Number.isFinite(t.askPrice) ||
      !Number.isFinite(t.bidPrice) ||
      t.askPrice <= 0 ||
      t.bidPrice <= 0
    ) {
      checks.nonPositivePrices++;
    } else if (t.bidPrice > t.askPrice) {
      checks.crossedQuotes++;
    }

    const askVolMissing =
      t.askVolume === null || t.askVolume === undefined || !Number.isFinite(t.askVolume);
    const bidVolMissing =
      t.bidVolume === null || t.bidVolume === undefined || !Number.isFinite(t.bidVolume);

    if (askVolMissing || bidVolMissing) {
      checks.missingVolumeFields++;
    } else {
      if ((t.askVolume as number) < 0 || (t.bidVolume as number) < 0) {
        checks.negativeVolumes++;
      } else {
        validVolumeRows++;
      }
    }
  }

  const failureReasons: string[] = [];
  if (checks.emptyOrMissingBatch && !params.allowEmptyMarketClosed) {
    failureReasons.push('Batch returned 0 tick records for requested UTC window.');
  }
  if (checks.invalidTimestamps > 0) {
    failureReasons.push(`Detected ${checks.invalidTimestamps} invalid timestamp(s).`);
  }
  if (checks.outOfOrderRecords > 0) {
    failureReasons.push(`Detected ${checks.outOfOrderRecords} out-of-order tick(s).`);
  }
  if (checks.duplicateRecords > 0) {
    failureReasons.push(`Detected ${checks.duplicateRecords} duplicate timestamp/quote record(s).`);
  }
  if (checks.crossedQuotes > 0) {
    failureReasons.push(`Detected ${checks.crossedQuotes} crossed quote(s) (bidPrice > askPrice).`);
  }
  if (checks.nonPositivePrices > 0) {
    failureReasons.push(`Detected ${checks.nonPositivePrices} non-positive price(s).`);
  }
  if (checks.negativeVolumes > 0) {
    failureReasons.push(`Detected ${checks.negativeVolumes} negative volume record(s).`);
  }
  if (checks.outOfRangeRecords > 0) {
    failureReasons.push(
      `Detected ${checks.outOfRangeRecords} record(s) outside exclusive window [${params.requestedStartUtc}, ${params.requestedEndUtc}).`
    );
  }
  if (params.dataMode === 'TICK_VOLUME' && checks.missingVolumeFields > 0) {
    failureReasons.push(
      `Volume is mandatory in TICK_VOLUME mode: ${checks.missingVolumeFields} record(s) missing askVolume/bidVolume (zero substitution forbidden).`
    );
  }

  const volumeAvailable =
    params.dataMode === 'TICK_VOLUME'
      ? ticks.length > 0 && checks.missingVolumeFields === 0 && validVolumeRows === ticks.length
      : false;

  const passed = failureReasons.length === 0;

  return {
    auditVersion: 'NEON-AUDITOR-1.0',
    auditedAtUtc: new Date().toISOString(),
    provider: 'DUKASCOPY',
    instrument: params.instrument,
    dataMode: params.dataMode,
    requestedStartUtc: params.requestedStartUtc,
    requestedEndUtc: params.requestedEndUtc,
    actualFirstUtc: firstTs,
    actualLastUtc: lastTs,
    volumeAvailable,
    volumeUnits: volumeAvailable ? params.volumeUnits : 'PRICE_ONLY_NO_VOLUME',
    validationStatus: passed ? 'VERIFIED' : 'REJECTED',
    passed,
    checks,
    failureReasons,
    notes: params.extraNotes || [],
  };
}

export function auditNeonOhlcBatch(params: {
  instrument: string;
  requestedStartUtc: string;
  requestedEndUtc: string;
  bars: NeonOhlcRecord[];
  volumeUnits: string;
  extraNotes?: string[];
}): NeonAuditReport {
  const startMs = Date.parse(params.requestedStartUtc);
  const endMs = Date.parse(params.requestedEndUtc);
  const bars = params.bars || [];

  const checks: NeonAuditChecks = {
    totalRecords: bars.length,
    invalidTimestamps: 0,
    outOfOrderRecords: 0,
    duplicateRecords: 0,
    crossedQuotes: 0,
    nonPositivePrices: 0,
    negativeVolumes: 0,
    missingVolumeFields: 0,
    outOfRangeRecords: 0,
    invalidOhlcEnvelopes: 0,
    emptyOrMissingBatch: bars.length === 0,
  };

  let prevMs = -Infinity;
  const seenTs = new Set<string>();
  let firstTs: string | null = null;
  let lastTs: string | null = null;
  let validVolCount = 0;

  for (const b of bars) {
    const ms = Date.parse(b.timestamp);
    if (!Number.isFinite(ms)) {
      checks.invalidTimestamps++;
    } else {
      if (!firstTs) firstTs = new Date(ms).toISOString();
      lastTs = new Date(ms).toISOString();
      if (ms < prevMs) checks.outOfOrderRecords++;
      prevMs = ms;
      if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
        if (ms < startMs || ms >= endMs) checks.outOfRangeRecords++;
      }
    }

    if (seenTs.has(b.timestamp)) checks.duplicateRecords++;
    seenTs.add(b.timestamp);

    if (b.open <= 0 || b.high <= 0 || b.low <= 0 || b.close <= 0) {
      checks.nonPositivePrices++;
    }
    if (b.high < Math.max(b.open, b.close) || b.low > Math.min(b.open, b.close) || b.high < b.low) {
      checks.invalidOhlcEnvelopes++;
    }
    if (b.volume === null || b.volume === undefined || !Number.isFinite(b.volume)) {
      checks.missingVolumeFields++;
    } else if (b.volume < 0) {
      checks.negativeVolumes++;
    } else {
      validVolCount++;
    }
  }

  const failureReasons: string[] = [];
  if (checks.emptyOrMissingBatch) {
    failureReasons.push('OHLC batch returned 0 candle bars for requested UTC window.');
  }
  if (checks.invalidTimestamps > 0) failureReasons.push(`Invalid timestamps: ${checks.invalidTimestamps}`);
  if (checks.outOfOrderRecords > 0) failureReasons.push(`Out-of-order bars: ${checks.outOfOrderRecords}`);
  if (checks.duplicateRecords > 0) failureReasons.push(`Duplicate bar timestamps: ${checks.duplicateRecords}`);
  if (checks.nonPositivePrices > 0) failureReasons.push(`Non-positive prices: ${checks.nonPositivePrices}`);
  if (checks.invalidOhlcEnvelopes > 0) failureReasons.push(`Invalid OHLC envelopes: ${checks.invalidOhlcEnvelopes}`);
  if (checks.negativeVolumes > 0) failureReasons.push(`Negative volumes: ${checks.negativeVolumes}`);
  if (checks.outOfRangeRecords > 0) {
    failureReasons.push(
      `Out-of-range bars (${checks.outOfRangeRecords}) outside [${params.requestedStartUtc}, ${params.requestedEndUtc}).`
    );
  }

  const passed = failureReasons.length === 0;
  const volumeAvailable = bars.length > 0 && checks.missingVolumeFields === 0 && validVolCount === bars.length;

  return {
    auditVersion: 'NEON-AUDITOR-1.0',
    auditedAtUtc: new Date().toISOString(),
    provider: 'DUKASCOPY',
    instrument: params.instrument,
    dataMode: 'OHLC' as NeonDataMode,
    requestedStartUtc: params.requestedStartUtc,
    requestedEndUtc: params.requestedEndUtc,
    actualFirstUtc: firstTs,
    actualLastUtc: lastTs,
    volumeAvailable,
    volumeUnits: volumeAvailable ? params.volumeUnits : 'UNAVAILABLE',
    validationStatus: passed ? 'VERIFIED' : 'REJECTED',
    passed,
    checks,
    failureReasons,
    notes: params.extraNotes || [],
  };
}
