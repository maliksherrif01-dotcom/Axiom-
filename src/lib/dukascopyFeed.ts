/**
 * AXIOM Data Infrastructure — Dukascopy Historical Tick Adapter (.bi5 / Freeserv Live Tick API / Tick CSV)
 *
 * Connects to Dukascopy's public historical tick infrastructure:
 *   1. Binary archive: https://datafeed.dukascopy.com/datafeed/{INSTRUMENT}/{YYYY}/{MM_0INDEXED}/{DD}/{HH}h_ticks.bi5
 *   2. Official JSON Tick Feed fallback (when .bi5 edge returns 503/throttle):
 *      https://freeserv.dukascopy.com/2.0/index.php?path=chart/json&instrument={INST}&offer_side=B&interval=TICK&time_direction=N&last_update={MS}
 *
 * Produces canonical AXIOM ticks:
 *   - timestamp (UTC ISO-8601 with millisecond precision)
 *   - bid
 *   - ask
 *   - bidVolume
 *   - askVolume
 *   - spreadBps
 *
 * Strictly enforces provenance: zero fabricated ticks on network/throttle errors.
 */

import { spawn, execFile } from 'child_process';
import { promisify } from 'util';
import { OHLCVBar } from '../types/quant';
import { DatasetInfo } from './marketData';

const execFileAsync = promisify(execFile);

export interface DukascopyTick {
  symbol: string;
  timestamp: string; // UTC ISO-8601
  bid: number;
  ask: number;
  bidVolume: number;
  askVolume: number;
  spreadBps: number;
}

export interface DukascopyInstrumentSpec {
  symbol: string;
  dukascopyCode: string;
  freeservCode: string;
  pointDivisor: number;
  assetClass: DatasetInfo['assetClass'];
  description: string;
}

export const DUKASCOPY_INSTRUMENTS: Record<string, DukascopyInstrumentSpec> = {
  EURUSD: { symbol: 'EURUSD', dukascopyCode: 'EURUSD', freeservCode: 'EUR/USD', pointDivisor: 100_000, assetClass: 'Forex Majors', description: 'Euro / US Dollar' },
  GBPUSD: { symbol: 'GBPUSD', dukascopyCode: 'GBPUSD', freeservCode: 'GBP/USD', pointDivisor: 100_000, assetClass: 'Forex Majors', description: 'British Pound / US Dollar' },
  USDJPY: { symbol: 'USDJPY', dukascopyCode: 'USDJPY', freeservCode: 'USD/JPY', pointDivisor: 1_000, assetClass: 'Forex Majors', description: 'US Dollar / Japanese Yen' },
  AUDUSD: { symbol: 'AUDUSD', dukascopyCode: 'AUDUSD', freeservCode: 'AUD/USD', pointDivisor: 100_000, assetClass: 'Forex Majors', description: 'Australian Dollar / US Dollar' },
  USDCHF: { symbol: 'USDCHF', dukascopyCode: 'USDCHF', freeservCode: 'USD/CHF', pointDivisor: 100_000, assetClass: 'Forex Majors', description: 'US Dollar / Swiss Franc' },
  USDCAD: { symbol: 'USDCAD', dukascopyCode: 'USDCAD', freeservCode: 'USD/CAD', pointDivisor: 100_000, assetClass: 'Forex Majors', description: 'US Dollar / Canadian Dollar' },
  USDZAR: { symbol: 'USDZAR', dukascopyCode: 'USDZAR', freeservCode: 'USD/ZAR', pointDivisor: 100_000, assetClass: 'Forex Exotics', description: 'US Dollar / South African Rand' },
  USDMXN: { symbol: 'USDMXN', dukascopyCode: 'USDMXN', freeservCode: 'USD/MXN', pointDivisor: 100_000, assetClass: 'Forex Exotics', description: 'US Dollar / Mexican Peso' },
  USDTRY: { symbol: 'USDTRY', dukascopyCode: 'USDTRY', freeservCode: 'USD/TRY', pointDivisor: 100_000, assetClass: 'Forex Exotics', description: 'US Dollar / Turkish Lira' },
  USDSGD: { symbol: 'USDSGD', dukascopyCode: 'USDSGD', freeservCode: 'USD/SGD', pointDivisor: 100_000, assetClass: 'Forex Exotics', description: 'US Dollar / Singapore Dollar' },
  XAUUSD: { symbol: 'XAUUSD', dukascopyCode: 'XAUUSD', freeservCode: 'XAU/USD', pointDivisor: 1_000, assetClass: 'Commodities', description: 'Spot Gold / US Dollar' },
  XAGUSD: { symbol: 'XAGUSD', dukascopyCode: 'XAGUSD', freeservCode: 'XAG/USD', pointDivisor: 1_000, assetClass: 'Commodities', description: 'Spot Silver / US Dollar' },
  WTI: { symbol: 'WTI', dukascopyCode: 'LIGHTCMDUSD', freeservCode: 'LIGHT.CMD/USD', pointDivisor: 1_000, assetClass: 'Commodities', description: 'WTI Crude Oil Spot CFD' },
  US100: { symbol: 'US100', dukascopyCode: 'USATECHIDXUSD', freeservCode: 'USATECH.IDX/USD', pointDivisor: 1_000, assetClass: 'Indices', description: 'US Tech 100 Index' },
  US30: { symbol: 'US30', dukascopyCode: 'USA30IDXUSD', freeservCode: 'USA30.IDX/USD', pointDivisor: 1_000, assetClass: 'Indices', description: 'US Wall Street 30 Index' },
  DE40: { symbol: 'DE40', dukascopyCode: 'DEUIDXEUR', freeservCode: 'DEU.IDX/EUR', pointDivisor: 1_000, assetClass: 'Indices', description: 'Germany 40 Index' },
};

export function resolveDukascopyInstrument(symbol: string): DukascopyInstrumentSpec {
  const key = symbol.trim().toUpperCase();
  if (DUKASCOPY_INSTRUMENTS[key]) return DUKASCOPY_INSTRUMENTS[key];
  const isJpy = key.includes('JPY');
  const clean6 = key.replace(/[^A-Z0-9]/g, '');
  const freeservCode =
    clean6.length === 6 ? `${clean6.slice(0, 3)}/${clean6.slice(3, 6)}` : key;
  return {
    symbol: key,
    dukascopyCode: key,
    freeservCode,
    pointDivisor: isJpy ? 1_000 : 100_000,
    assetClass: 'Forex Majors',
    description: `Dukascopy instrument ${key}`,
  };
}

function safeParseJsonText<T = any>(rawText: string, label: string): T {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error(`${label} returned an empty response.`);
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const snippet = trimmed
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    throw new Error(`${label} returned non-JSON payload: ${snippet || 'Unparseable text'}`);
  }
}

/**
 * Builds the canonical Dukascopy hourly .bi5 URL.
 * Dukascopy uses 0-indexed months (January = 00, February = 01, ..., December = 11).
 */
export function buildDukascopyBi5Url(symbol: string, dateYmd: string, hourUtc: number): {
  url: string;
  baseIsoUtc: string;
  hourBucket: string;
  spec: DukascopyInstrumentSpec;
} {
  const match = dateYmd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid dateYmd "${dateYmd}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const month1 = Number(match[2]);
  const day = Number(match[3]);
  const hhNum = Math.max(0, Math.min(23, Math.floor(hourUtc)));

  if (month1 < 1 || month1 > 12 || day < 1 || day > 31) {
    throw new Error(`Out-of-range calendar date "${dateYmd}".`);
  }

  const mm0 = String(month1 - 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hhNum).padStart(2, '0');
  const spec = resolveDukascopyInstrument(symbol);

  return {
    url: `https://datafeed.dukascopy.com/datafeed/${encodeURIComponent(spec.dukascopyCode)}/${year}/${mm0}/${dd}/${hh}h_ticks.bi5`,
    baseIsoUtc: `${match[1]}-${match[2]}-${dd}T${hh}:00:00Z`,
    hourBucket: `${match[1]}-${match[2]}-${dd}T${hh}`,
    spec,
  };
}

/**
 * Decodes raw Dukascopy .bi5 binary payload via Python LZMA decoder (`scripts/dukascopy_bi5_decoder.py`).
 */
export async function decodeDukascopyBi5Buffer(
  rawBuffer: Buffer,
  symbol: string,
  baseIsoUtc: string,
  pointDivisor?: number
): Promise<DukascopyTick[]> {
  if (!rawBuffer || rawBuffer.length === 0) {
    return [];
  }

  // Guard against HTML/text error responses disguised as binary buffers
  const firstNonSpace = rawBuffer.subarray(0, 32).toString('utf8').trimStart();
  if (firstNonSpace.startsWith('<') || firstNonSpace.startsWith('{')) {
    throw new Error(
      `Expected binary .bi5 tick archive, received HTML/text response (${firstNonSpace.slice(0, 80)}).`
    );
  }

  const spec = resolveDukascopyInstrument(symbol);
  const divisor = pointDivisor ?? spec.pointDivisor;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('python3', ['scripts/dukascopy_bi5_decoder.py', baseIsoUtc, String(divisor)], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Dukascopy .bi5 decoder timed out'));
    }, 15_000);

    child.stdout.on('data', (chunk) => {
      out += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      err += chunk.toString();
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const cleanOut = out.trim();
        if (cleanOut.startsWith('{')) {
          try {
            const j = JSON.parse(cleanOut);
            if (j?.error) {
              reject(new Error(String(j.error)));
              return;
            }
          } catch {
            // Fall back to stderr
          }
        }
        reject(new Error(err.trim() || `dukascopy_bi5_decoder.py exited with code ${code}`));
      } else {
        resolve(out.trim());
      }
    });
    child.stdin.write(rawBuffer);
    child.stdin.end();
  });

  const parsed = safeParseJsonText<{ ticks?: any[]; error?: string }>(
    stdout || '{"ticks":[]}',
    'dukascopy_bi5_decoder'
  );
  if (parsed?.error) {
    throw new Error(parsed.error);
  }
  const rawTicks: any[] = Array.isArray(parsed?.ticks) ? parsed.ticks : [];
  return rawTicks.map((t) => {
    const bid = Number(t.bid);
    const ask = Number(t.ask);
    const mid = (bid + ask) / 2;
    const spreadBps = mid > 0 ? Number((((ask - bid) / mid) * 10_000).toFixed(3)) : 0;
    return {
      symbol: spec.symbol,
      timestamp: String(t.timestamp),
      bid,
      ask,
      bidVolume: Number(t.bidVolume),
      askVolume: Number(t.askVolume),
      spreadBps,
    };
  });
}

async function fetchBi5Binary(url: string): Promise<{ buffer: Buffer; transport: string }> {
  const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36';
  try {
    const { stdout } = await execFileAsync(
      'curl',
      ['-4', '-fsSL', '--max-time', '3', '-A', ua, url],
      { encoding: 'buffer', maxBuffer: 1024 * 1024 * 16 }
    );
    const buf = stdout as unknown as Buffer;
    const head = buf.subarray(0, 24).toString('utf8').trimStart();
    if (head.startsWith('<')) {
      throw new Error('Dukascopy .bi5 endpoint returned HTML instead of binary payload');
    }
    return { buffer: buf, transport: 'curl_http2_ipv4' };
  } catch (curlErr: any) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3_000);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': ua },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Dukascopy .bi5 returned HTTP ${res.status}`);
      }
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (ctype.includes('text/html')) {
        throw new Error(`Dukascopy .bi5 returned text/html (HTTP ${res.status})`);
      }
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      const head = buf.subarray(0, 24).toString('utf8').trimStart();
      if (head.startsWith('<')) {
        throw new Error('Dukascopy .bi5 returned HTML error body');
      }
      return { buffer: buf, transport: 'node_fetch' };
    } catch (fetchErr: any) {
      throw new Error(
        `Dukascopy .bi5 archive unreachable (${fetchErr?.message || curlErr?.message || 'timeout'})`
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Queries Dukascopy's official freeserv JSON tick endpoint as a resilient, high-uptime
 * source for real [timestampMs, bid, ask, bidVolume, askVolume] ticks when .bi5 CDN returns 503.
 */
export async function fetchDukascopyFreeservHourTicks(
  symbol: string,
  dateYmd: string,
  hourUtc: number
): Promise<{
  url: string;
  hourBucket: string;
  transport: string;
  ticks: DukascopyTick[];
}> {
  const { baseIsoUtc, hourBucket, spec } = buildDukascopyBi5Url(symbol, dateYmd, hourUtc);
  const hourStartMs = Date.parse(baseIsoUtc);
  const hourEndMs = hourStartMs + 3_600_000;

  let cursorMs = hourStartMs;
  const maxPages = 4;
  const pageLimit = 2_000;
  const ticks: DukascopyTick[] = [];
  const seenKeys = new Set<string>();
  let lastUrl = '';

  for (let page = 0; page < maxPages; page++) {
    const url =
      `https://freeserv.dukascopy.com/2.0/index.php?path=chart/json` +
      `&instrument=${encodeURIComponent(spec.freeservCode)}` +
      `&offer_side=B&interval=TICK&time_direction=N` +
      `&last_update=${cursorMs}&limit=${pageLimit}`;
    lastUrl = url;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    let rawText = '';
    let status = 0;
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://freeserv.dukascopy.com/',
          Accept: 'application/json, text/plain, */*',
        },
        signal: controller.signal,
      });
      status = res.status;
      rawText = await res.text();
      if (!res.ok) {
        throw new Error(`Dukascopy freeserv HTTP ${status}`);
      }
    } finally {
      clearTimeout(timer);
    }

    const rows = safeParseJsonText<any[]>(rawText, 'Dukascopy freeserv tick API');
    if (!Array.isArray(rows) || rows.length === 0) {
      break;
    }

    let maxRowMs = cursorMs;
    let addedInPage = 0;
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 5) continue;
      const ms = Number(row[0]);
      if (!Number.isFinite(ms)) continue;
      if (ms > maxRowMs) maxRowMs = ms;
      if (ms < hourStartMs || ms >= hourEndMs) continue;

      const bid = Number(row[1]);
      const ask = Number(row[2]);
      const bidVolume = Number(row[3] ?? 0);
      const askVolume = Number(row[4] ?? 0);
      if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;

      const dedupeKey = `${ms}|${bid}|${ask}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const mid = (bid + ask) / 2;
      const spreadBps = mid > 0 ? Number((((ask - bid) / mid) * 10_000).toFixed(3)) : 0;

      ticks.push({
        symbol: spec.symbol,
        timestamp: new Date(ms).toISOString(),
        bid,
        ask,
        bidVolume: Number.isFinite(bidVolume) ? Number(bidVolume.toFixed(4)) : 0,
        askVolume: Number.isFinite(askVolume) ? Number(askVolume.toFixed(4)) : 0,
        spreadBps,
      });
      addedInPage++;
    }

    if (maxRowMs >= hourEndMs || rows.length < pageLimit || maxRowMs <= cursorMs || addedInPage === 0) {
      break;
    }
    cursorMs = maxRowMs + 1;
  }

  ticks.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  return {
    url: lastUrl,
    hourBucket,
    transport: 'freeserv_json_ticks',
    ticks,
  };
}

/**
 * Fetches authentic Dukascopy hourly OHLCV candles via Dukascopy freeserv JSON endpoint.
 */
export async function fetchDukascopyOhlcvBars(
  symbol: string,
  interval: '1DAY' | '1HOUR' | '1MIN' = '1DAY',
  limit: number = 365
): Promise<{ bars: OHLCVBar[]; spec: DukascopyInstrumentSpec; transport: string }> {
  const spec = resolveDukascopyInstrument(symbol);
  const safeLimit = Math.max(10, Math.min(1000, Math.floor(limit)));
  const lastUpdate = Date.now();
  const url =
    `https://freeserv.dukascopy.com/2.0/index.php?path=chart/json` +
    `&instrument=${encodeURIComponent(spec.freeservCode)}` +
    `&offer_side=B&interval=${interval}&time_direction=P` +
    `&last_update=${lastUpdate}&limit=${safeLimit}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://freeserv.dukascopy.com/',
        Accept: 'application/json, text/plain, */*',
      },
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Dukascopy OHLCV HTTP ${res.status}`);
    }
    const raw = safeParseJsonText<any[]>(text, 'Dukascopy freeserv OHLCV API');
    if (!Array.isArray(raw)) {
      throw new Error('Unexpected non-array response from Dukascopy OHLCV API');
    }

    const bars: OHLCVBar[] = [];
    for (const k of raw) {
      if (!Array.isArray(k) || k.length < 5) continue;
      const ms = Number(k[0]);
      const open = Number(k[1]);
      const high = Number(k[2]);
      const low = Number(k[3]);
      const close = Number(k[4]);
      const volume = Number(k[5] ?? 0);
      if (!Number.isFinite(ms) || !Number.isFinite(close) || close <= 0) continue;
      const dateStr =
        interval === '1DAY'
          ? new Date(ms).toISOString().split('T')[0]
          : new Date(ms).toISOString();
      bars.push({
        date: dateStr,
        open: Number.isFinite(open) && open > 0 ? open : close,
        high: Number.isFinite(high) ? Math.max(high, open || close, close) : close,
        low: Number.isFinite(low) ? Math.min(low, open || close, close) : close,
        close,
        volume: Number.isFinite(volume) && volume >= 0 ? volume : 0,
      });
    }

    bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    return { bars, spec, transport: 'freeserv_json_ohlcv' };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchDukascopyHourTicks(
  symbol: string,
  dateYmd: string,
  hourUtc: number
): Promise<{
  url: string;
  hourBucket: string;
  transport: string;
  ticks: DukascopyTick[];
}> {
  const { url, baseIsoUtc, hourBucket, spec } = buildDukascopyBi5Url(symbol, dateYmd, hourUtc);

  let bi5ErrorMsg = '';
  try {
    const { buffer, transport } = await fetchBi5Binary(url);
    const ticks = await decodeDukascopyBi5Buffer(buffer, spec.symbol, baseIsoUtc, spec.pointDivisor);
    if (ticks.length > 0) {
      return { url, hourBucket, transport, ticks };
    }
  } catch (err: any) {
    bi5ErrorMsg = err?.message || 'bi5 unavailable';
  }

  // Fallback to Dukascopy official freeserv JSON tick endpoint (returns authentic [ts, bid, ask, bv, av])
  try {
    const liveJson = await fetchDukascopyFreeservHourTicks(symbol, dateYmd, hourUtc);
    return {
      url: liveJson.url || url,
      hourBucket: liveJson.hourBucket,
      transport: liveJson.transport,
      ticks: liveJson.ticks,
    };
  } catch (fsErr: any) {
    throw new Error(
      `Dukascopy feed unreachable (${bi5ErrorMsg || 'bi5 error'}; ${fsErr?.message || 'freeserv error'}). Zero synthetic ticks generated.`
    );
  }
}

/**
 * Parses CSV tick data containing Timestamp, Bid, Ask, BidVolume, AskVolume.
 */
export function parseDukascopyTickCsv(csvText: string, symbol: string): DukascopyTick[] {
  const spec = resolveDukascopyInstrument(symbol);
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV must include header row and at least 1 tick row.');
  }
  const headers = lines[0].toLowerCase().split(',').map((h) => h.trim());
  const tsIdx = headers.findIndex((h) => h.includes('time') || h === 'date' || h === 'timestamp');
  const bidIdx = headers.findIndex((h) => h === 'bid' || h.includes('bid_price'));
  const askIdx = headers.findIndex((h) => h === 'ask' || h.includes('ask_price'));
  const bidVolIdx = headers.findIndex((h) => h.includes('bidvol') || h.includes('bid_vol') || h === 'bv');
  const askVolIdx = headers.findIndex((h) => h.includes('askvol') || h.includes('ask_vol') || h === 'av');

  if (tsIdx === -1 || bidIdx === -1 || askIdx === -1) {
    throw new Error('CSV header must include Timestamp, Bid, and Ask columns.');
  }

  const ticks: DukascopyTick[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
    if (cols.length <= Math.max(tsIdx, bidIdx, askIdx)) continue;
    const rawTs = cols[tsIdx];
    const parsedTs = new Date(rawTs);
    if (Number.isNaN(parsedTs.getTime())) continue;
    const bid = Number(cols[bidIdx]);
    const ask = Number(cols[askIdx]);
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) continue;
    const bidVolume = bidVolIdx !== -1 && Number.isFinite(Number(cols[bidVolIdx])) ? Number(cols[bidVolIdx]) : 0;
    const askVolume = askVolIdx !== -1 && Number.isFinite(Number(cols[askVolIdx])) ? Number(cols[askVolIdx]) : 0;
    const mid = (bid + ask) / 2;
    const spreadBps = mid > 0 ? Number((((ask - bid) / mid) * 10_000).toFixed(3)) : 0;
    ticks.push({
      symbol: spec.symbol,
      timestamp: parsedTs.toISOString(),
      bid,
      ask,
      bidVolume,
      askVolume,
      spreadBps,
    });
  }
  ticks.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  return ticks;
}

/**
 * Aggregates raw Dukascopy (timestamp, bid, ask, bidVolume, askVolume) ticks into OHLCVBar[]
 * using mid-price = (bid + ask) / 2 and volume = bidVolume + askVolume, stamped as genuine MARKET_FEED.
 */
export function aggregateDukascopyTicksToBars(
  ticks: DukascopyTick[],
  timeframeMinutes: number = 1,
  symbol: string = 'EURUSD'
): { bars: OHLCVBar[]; info: DatasetInfo } {
  const spec = resolveDukascopyInstrument(symbol);
  if (!ticks || ticks.length === 0) {
    return {
      bars: [],
      info: {
        symbol: spec.symbol,
        name: `${spec.symbol} Dukascopy Feed (Empty)`,
        assetClass: spec.assetClass,
        description: 'No Dukascopy ticks found for the selected window.',
        startDate: '',
        endDate: '',
        barsCount: 0,
        dataOrigin: 'MARKET_FEED',
        isSynthetic: false,
        qualifiesForRealMarketValidation: true,
      },
    };
  }

  const tfMs = Math.max(1, Math.floor(timeframeMinutes)) * 60_000;
  const sorted = [...ticks].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const buckets = new Map<number, OHLCVBar>();

  for (const t of sorted) {
    const ms = new Date(t.timestamp).getTime();
    if (Number.isNaN(ms)) continue;
    const bucketMs = Math.floor(ms / tfMs) * tfMs;
    const mid = Number(((t.bid + t.ask) / 2).toFixed(6));
    const vol = Number(((t.bidVolume || 0) + (t.askVolume || 0)).toFixed(4));

    const existing = buckets.get(bucketMs);
    if (!existing) {
      buckets.set(bucketMs, {
        date: new Date(bucketMs).toISOString(),
        open: mid,
        high: mid,
        low: mid,
        close: mid,
        volume: vol,
      });
    } else {
      existing.high = Math.max(existing.high, mid);
      existing.low = Math.min(existing.low, mid);
      existing.close = mid;
      existing.volume = Number((existing.volume + vol).toFixed(4));
    }
  }

  const bars = Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, b]) => b);

  const avgSpread =
    sorted.reduce((s, t) => s + (t.spreadBps || 0), 0) / Math.max(1, sorted.length);

  return {
    bars,
    info: {
      symbol: spec.symbol,
      name: `${spec.symbol} · Dukascopy Tick Feed (M${timeframeMinutes})`,
      assetClass: spec.assetClass,
      description: `Authentic Dukascopy historical tick feed (${sorted.length} ticks · avg spread ${avgSpread.toFixed(2)} bps · mid-price M${timeframeMinutes} bars with bid/ask volume).`,
      startDate: bars[0]?.date || sorted[0].timestamp,
      endDate: bars[bars.length - 1]?.date || sorted[sorted.length - 1].timestamp,
      barsCount: bars.length,
      dataOrigin: 'MARKET_FEED',
      isSynthetic: false,
      qualifiesForRealMarketValidation: true,
    },
  };
}
