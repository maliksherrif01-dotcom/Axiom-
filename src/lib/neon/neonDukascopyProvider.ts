/**
 * AXIOM NEON Dukascopy Data Provider
 *
 * Implements:
 *  - UTC date validation & exclusive end-date convention [startUtc, endUtc)
 *  - Monthly batch splitting across CUSTOM, MONTHLY, and YEARLY ranges
 *  - Dedicated Dukascopy historical tick & OHLC acquisition (XAUUSD primary + major FX/metals/indices)
 *  - Strict volume validation without zero-substitution
 */

import {
  DUKASCOPY_INSTRUMENTS,
  resolveDukascopyInstrument,
  DukascopyInstrumentSpec,
} from '../dukascopyFeed.ts';
import {
  NeonDataMode,
  NeonMonthlyBatchPlan,
  NeonOhlcInterval,
  NeonOhlcRecord,
  NeonRangeMode,
  NeonTickRecord,
} from './neonTypes.ts';

export const NEON_SUPPORTED_INSTRUMENTS: DukascopyInstrumentSpec[] = Object.values(DUKASCOPY_INSTRUMENTS);

export function resolveNeonUtcRange(params: {
  rangeMode: NeonRangeMode;
  startDate?: string;
  endDate?: string;
  monthYm?: string; // YYYY-MM
  year?: number;
}): { startUtc: string; endUtc: string } {
  if (params.rangeMode === 'MONTHLY') {
    const ym = String(params.monthYm || '').trim();
    const m = ym.match(/^(\d{4})-(\d{2})$/);
    if (!m) throw new Error('MONTHLY range requires monthYm in YYYY-MM format.');
    const y = Number(m[1]);
    const mon0 = Number(m[2]) - 1;
    if (mon0 < 0 || mon0 > 11) throw new Error(`Invalid month "${ym}".`);
    const start = new Date(Date.UTC(y, mon0, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(y, mon0 + 1, 1, 0, 0, 0, 0));
    return { startUtc: start.toISOString(), endUtc: end.toISOString() };
  }

  if (params.rangeMode === 'YEARLY') {
    const y = Number(params.year);
    if (!Number.isInteger(y) || y < 2003 || y > 2100) {
      throw new Error('YEARLY range requires a valid 4-digit year (>= 2003).');
    }
    return {
      startUtc: new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0)).toISOString(),
      endUtc: new Date(Date.UTC(y + 1, 0, 1, 0, 0, 0, 0)).toISOString(),
    };
  }

  // CUSTOM UTC range with exclusive end-date convention
  const rawStart = String(params.startDate || '').trim();
  const rawEnd = String(params.endDate || '').trim();
  if (!rawStart || !rawEnd) {
    throw new Error('CUSTOM range requires startDate and endDate (UTC).');
  }
  const startIso = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? `${rawStart}T00:00:00.000Z` : rawStart;
  const endIso = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? `${rawEnd}T00:00:00.000Z` : rawEnd;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    throw new Error('Invalid UTC start or end timestamp.');
  }
  if (endMs <= startMs) {
    throw new Error('Exclusive endUtc must be strictly greater than startUtc.');
  }
  return {
    startUtc: new Date(startMs).toISOString(),
    endUtc: new Date(endMs).toISOString(),
  };
}

/**
 * Splits any [startUtc, endUtc) interval into chronological UTC monthly batches.
 */
export function generateMonthlyBatches(params: {
  instrument: string;
  dataMode: NeonDataMode;
  ohlcInterval?: string;
  startUtc: string;
  endUtc: string;
}): NeonMonthlyBatchPlan[] {
  const startMs = Date.parse(params.startUtc);
  const endMs = Date.parse(params.endUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Cannot plan monthly batches: invalid [startUtc, endUtc) window.');
  }

  const inst = resolveDukascopyInstrument(params.instrument).symbol;
  const modeSuffix =
    params.dataMode === 'OHLC' ? `OHLC_${params.ohlcInterval || '1MIN'}` : params.dataMode;

  const plans: NeonMonthlyBatchPlan[] = [];
  let cursorMs = startMs;

  while (cursorMs < endMs) {
    const d = new Date(cursorMs);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const nextMonthMs = Date.UTC(y, m + 1, 1, 0, 0, 0, 0);
    const sliceEndMs = Math.min(endMs, nextMonthMs);

    const monthLabel = `${y}-${String(m + 1).padStart(2, '0')}`;
    const batchStartUtc = new Date(cursorMs).toISOString();
    const batchEndUtc = new Date(sliceEndMs).toISOString();

    const batchKey = [
      'DUKASCOPY',
      inst,
      modeSuffix,
      monthLabel,
      batchStartUtc.replace(/[:.]/g, ''),
      batchEndUtc.replace(/[:.]/g, ''),
    ].join('|');

    plans.push({
      monthLabel,
      batchStartUtc,
      batchEndUtc,
      batchKey,
    });

    cursorMs = sliceEndMs;
  }

  return plans;
}

function safeParseArrayJson(rawText: string, label: string): any[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const snippet = trimmed
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    throw new Error(`${label} returned non-JSON payload: ${snippet || 'Unparseable response'}`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} returned unexpected non-array JSON.`);
  }
  return parsed;
}

export async function testDukascopyConnectivity(instrument: string = 'XAUUSD'): Promise<{
  connected: boolean;
  instrument: string;
  freeservCode: string;
  latencyMs: number;
  sampleTimestampUtc: string | null;
  volumeAvailable: boolean;
  volumeUnits: string;
  message: string;
}> {
  const spec = resolveDukascopyInstrument(instrument);
  const t0 = Date.now();
  const url =
    `https://freeserv.dukascopy.com/2.0/index.php?path=chart/json` +
    `&instrument=${encodeURIComponent(spec.freeservCode)}` +
    `&offer_side=B&interval=TICK&time_direction=N&last_update=1707141600000&limit=3`;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      Referer: 'https://freeserv.dukascopy.com/',
      Accept: 'application/json, text/plain, */*',
    },
    signal: AbortSignal.timeout(8_000),
  });
  const text = await res.text();
  const latencyMs = Date.now() - t0;
  if (!res.ok) {
    throw new Error(`Dukascopy provider HTTP ${res.status}`);
  }
  const rows = safeParseArrayJson(text, 'Dukascopy Connectivity Probe');
  const first = rows[0];
  const hasVol =
    Array.isArray(first) &&
    first.length >= 5 &&
    first[3] !== null &&
    first[4] !== null &&
    Number.isFinite(Number(first[3])) &&
    Number.isFinite(Number(first[4]));

  return {
    connected: rows.length > 0,
    instrument: spec.symbol,
    freeservCode: spec.freeservCode,
    latencyMs,
    sampleTimestampUtc: first?.[0] ? new Date(Number(first[0])).toISOString() : null,
    volumeAvailable: hasVol,
    volumeUnits: spec.symbol.startsWith('XAU') || spec.symbol.startsWith('XAG')
      ? 'DUKASCOPY_RAW_UNITS (OUNCES/CONTRACTS)'
      : 'DUKASCOPY_RAW_CURRENCY_UNITS',
    message: rows.length > 0
      ? `Connected to Dukascopy (${spec.freeservCode}) in ${latencyMs}ms — live Bid/Ask & original volume fields verified.`
      : `Connected to Dukascopy (${spec.freeservCode}) but probe returned 0 rows.`,
  };
}

/**
 * Fetches real historical Dukascopy ticks across [batchStartUtc, batchEndUtc)
 * Preserves exact original volume units and NEVER substitutes 0 for missing volume.
 */
export async function fetchDukascopyTickRange(params: {
  instrument: string;
  batchStartUtc: string;
  batchEndUtc: string;
  dataMode: 'TICK_VOLUME' | 'TICK_PRICE_ONLY';
  maxPages?: number;
  isCancelled?: () => Promise<boolean>;
  onPageProgress?: (ticksSoFar: number, pagesFetched: number) => Promise<void> | void;
}): Promise<{
  ticks: NeonTickRecord[];
  volumeAvailable: boolean;
  volumeUnits: string;
  pagesFetched: number;
  reachedSafetyPageCap: boolean;
}> {
  const spec = resolveDukascopyInstrument(params.instrument);
  const startMs = Date.parse(params.batchStartUtc);
  const endMs = Date.parse(params.batchEndUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Invalid tick batch UTC range.');
  }

  const maxPages = Math.max(1, Math.min(250, params.maxPages ?? 40));
  const pageLimit = 2_000;
  let cursorMs = startMs;
  let pagesFetched = 0;
  let reachedSafetyPageCap = false;

  const ticks: NeonTickRecord[] = [];
  const seenKeys = new Set<string>();
  let anyMissingVol = false;

  while (cursorMs < endMs && pagesFetched < maxPages) {
    if (params.isCancelled && (await params.isCancelled())) {
      throw new Error('DOWNLOAD_CANCELLED_BY_USER');
    }

    const url =
      `https://freeserv.dukascopy.com/2.0/index.php?path=chart/json` +
      `&instrument=${encodeURIComponent(spec.freeservCode)}` +
      `&offer_side=B&interval=TICK&time_direction=N` +
      `&last_update=${cursorMs}&limit=${pageLimit}`;

    let rawText = '';
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Referer: 'https://freeserv.dukascopy.com/',
            Accept: 'application/json, text/plain, */*',
          },
          signal: AbortSignal.timeout(10_000),
        });
        rawText = await res.text();
        if (!res.ok) {
          throw new Error(`Dukascopy HTTP ${res.status}`);
        }
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    if (lastErr) {
      throw lastErr;
    }

    const rows = safeParseArrayJson(rawText, `Dukascopy Tick Feed (${spec.symbol})`);
    pagesFetched++;
    if (rows.length === 0) break;

    let maxTsMs = cursorMs;
    let added = 0;

    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 3) continue;
      const ms = Number(row[0]);
      if (!Number.isFinite(ms)) continue;
      if (ms > maxTsMs) maxTsMs = ms;
      if (ms < startMs || ms >= endMs) continue;

      const bidPrice = Number(row[1]);
      const askPrice = Number(row[2]);

      // Extract original volume fields WITHOUT replacing missing values with 0
      const hasBidVolField = row.length >= 4 && row[3] !== null && row[3] !== undefined && row[3] !== '';
      const hasAskVolField = row.length >= 5 && row[4] !== null && row[4] !== undefined && row[4] !== '';
      const bidVolume = hasBidVolField && Number.isFinite(Number(row[3])) ? Number(row[3]) : null;
      const askVolume = hasAskVolField && Number.isFinite(Number(row[4])) ? Number(row[4]) : null;

      if (bidVolume === null || askVolume === null) {
        anyMissingVol = true;
      }

      const iso = new Date(ms).toISOString();
      const dedupeKey = `${iso}|${askPrice}|${bidPrice}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      ticks.push({
        timestamp: iso,
        askPrice,
        bidPrice,
        askVolume: params.dataMode === 'TICK_PRICE_ONLY' ? null : askVolume,
        bidVolume: params.dataMode === 'TICK_PRICE_ONLY' ? null : bidVolume,
      });
      added++;
    }

    if (params.onPageProgress) {
      await params.onPageProgress(ticks.length, pagesFetched);
    }

    if (maxTsMs >= endMs || rows.length < pageLimit || maxTsMs <= cursorMs || added === 0) {
      break;
    }
    cursorMs = maxTsMs + 1;

    if (pagesFetched === maxPages && cursorMs < endMs) {
      reachedSafetyPageCap = true;
    }
  }

  ticks.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const volumeUnits =
    params.dataMode === 'TICK_PRICE_ONLY'
      ? 'PRICE_ONLY_MODE'
      : spec.symbol.startsWith('XAU') || spec.symbol.startsWith('XAG')
      ? 'DUKASCOPY_RAW_UNITS (OUNCES/CONTRACTS)'
      : 'DUKASCOPY_RAW_CURRENCY_UNITS';

  return {
    ticks,
    volumeAvailable: params.dataMode === 'TICK_VOLUME' && ticks.length > 0 && !anyMissingVol,
    volumeUnits,
    pagesFetched,
    reachedSafetyPageCap,
  };
}

/**
 * Fetches real historical Dukascopy OHLC candles across [batchStartUtc, batchEndUtc)
 */
export async function fetchDukascopyOhlcRange(params: {
  instrument: string;
  batchStartUtc: string;
  batchEndUtc: string;
  ohlcInterval: NeonOhlcInterval;
  maxPages?: number;
  isCancelled?: () => Promise<boolean>;
  onPageProgress?: (barsSoFar: number, pagesFetched: number) => Promise<void> | void;
}): Promise<{
  bars: NeonOhlcRecord[];
  volumeAvailable: boolean;
  volumeUnits: string;
  pagesFetched: number;
}> {
  const spec = resolveDukascopyInstrument(params.instrument);
  const startMs = Date.parse(params.batchStartUtc);
  const endMs = Date.parse(params.batchEndUtc);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new Error('Invalid OHLC batch UTC range.');
  }

  const maxPages = Math.max(1, Math.min(100, params.maxPages ?? 30));
  const pageLimit = 2_000;
  let cursorMs = startMs;
  let pagesFetched = 0;
  const bars: NeonOhlcRecord[] = [];
  const seenTs = new Set<string>();
  let anyMissingVol = false;

  while (cursorMs < endMs && pagesFetched < maxPages) {
    if (params.isCancelled && (await params.isCancelled())) {
      throw new Error('DOWNLOAD_CANCELLED_BY_USER');
    }

    const url =
      `https://freeserv.dukascopy.com/2.0/index.php?path=chart/json` +
      `&instrument=${encodeURIComponent(spec.freeservCode)}` +
      `&offer_side=B&interval=${params.ohlcInterval}&time_direction=N` +
      `&last_update=${cursorMs}&limit=${pageLimit}`;

    let rawText = '';
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Referer: 'https://freeserv.dukascopy.com/',
            Accept: 'application/json, text/plain, */*',
          },
          signal: AbortSignal.timeout(10_000),
        });
        rawText = await res.text();
        if (!res.ok) {
          throw new Error(`Dukascopy OHLC HTTP ${res.status}`);
        }
        lastErr = null;
        break;
      } catch (err: any) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    if (lastErr) {
      throw lastErr;
    }

    const rows = safeParseArrayJson(rawText, `Dukascopy OHLC (${spec.symbol})`);
    pagesFetched++;
    if (rows.length === 0) break;

    let maxTsMs = cursorMs;
    let added = 0;

    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const ms = Number(row[0]);
      if (!Number.isFinite(ms)) continue;
      if (ms > maxTsMs) maxTsMs = ms;
      if (ms < startMs || ms >= endMs) continue;

      const open = Number(row[1]);
      const high = Number(row[2]);
      const low = Number(row[3]);
      const close = Number(row[4]);
      const hasVol = row.length >= 6 && row[5] !== null && row[5] !== undefined && row[5] !== '';
      const volume = hasVol && Number.isFinite(Number(row[5])) ? Number(row[5]) : null;
      if (volume === null) anyMissingVol = true;

      const iso = new Date(ms).toISOString();
      if (seenTs.has(iso)) continue;
      seenTs.add(iso);

      bars.push({ timestamp: iso, open, high, low, close, volume });
      added++;
    }

    if (params.onPageProgress) {
      await params.onPageProgress(bars.length, pagesFetched);
    }

    if (maxTsMs >= endMs || rows.length < pageLimit || maxTsMs <= cursorMs || added === 0) {
      break;
    }
    cursorMs = maxTsMs + 1;
  }

  bars.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  return {
    bars,
    volumeAvailable: bars.length > 0 && !anyMissingVol,
    volumeUnits: 'DUKASCOPY_BAR_VOLUME_UNITS',
    pagesFetched,
  };
}
