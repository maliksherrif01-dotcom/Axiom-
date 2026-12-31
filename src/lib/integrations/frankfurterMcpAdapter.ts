/**
 * AXIOM — Frankfurter Official MCP Adapter (https://mcp.frankfurter.dev/)
 *
 * Uses strictly the official MCP JSON-RPC 2.0 protocol and discovered tools:
 *  - list_currencies (query?)
 *  - list_providers (query?, country?, currency?)
 *  - get_rates (base?, date?, quotes?, provider?, expand?)
 *  - convert (amount, from, to, date?, provider?, details?)
 *
 * All returned values are DAILY REFERENCE RATES — never executable trading quotes.
 */

export const FRANKFURTER_MCP_ENDPOINT = 'https://mcp.frankfurter.dev/';
export const FRANKFURTER_SOURCE_VERSION = 'frankfurter-mcp-0.8.0';

const REQUEST_TIMEOUT_MS = 10_000;
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry<any>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = CACHE_TTL_MS) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (cache.size > 400) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

export interface FrankfurterRateRecord {
  date: string;
  base: string;
  quote: string;
  rate: number;
  providers?: { key: string; date: string; rate: number; excluded?: boolean }[];
  dataType: 'REFERENCE_RATE_DAILY';
  sourceProvider: 'FRANKFURTER_MCP';
  sourceEndpoint: string;
  sourceVersion: string;
  dataFreshness: 'FRESH_DAILY' | 'STALE_REFERENCE';
  retrievedAtUtc: string;
}

export interface FrankfurterConversionResult {
  amount: number;
  currency: string;
  rate?: number;
  date?: string | null;
  provider?: string;
  sourceProvider: 'FRANKFURTER_MCP';
  dataType: 'REFERENCE_RATE_DAILY';
  retrievedAtUtc: string;
}

function computeDailyFreshness(obsDate: string): 'FRESH_DAILY' | 'STALE_REFERENCE' {
  const parsed = Date.parse(`${obsDate}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return 'STALE_REFERENCE';
  const ageDays = (Date.now() - parsed) / (1000 * 60 * 60 * 24);
  // Central bank reference rates skip weekends/holidays (<= 4 days considered fresh daily)
  return ageDays <= 4 ? 'FRESH_DAILY' : 'STALE_REFERENCE';
}

function validateCurrencyCode(code: string): string {
  const clean = String(code || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{3,5}$/.test(clean)) {
    throw new Error(`Invalid currency/asset code '${code}'. Expected 3-5 alphanumeric chars.`);
  }
  return clean;
}

function validateIsoDate(dateStr: string): string {
  const clean = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`Invalid date '${dateStr}'. Expected YYYY-MM-DD.`);
  }
  return clean;
}

let rpcSeq = 1;

async function callMcp(method: string, params: Record<string, any> = {}): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(FRANKFURTER_MCP_ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: rpcSeq++,
        method,
        params,
      }),
    });
    if (!resp.ok) {
      throw new Error(`Frankfurter MCP HTTP ${resp.status}`);
    }
    const text = await resp.text();
    // Handle both direct JSON and SSE event framing if returned
    let jsonPayload: any = null;
    if (text.trim().startsWith('{')) {
      jsonPayload = JSON.parse(text);
    } else {
      const dataLine = text
        .split('\n')
        .find((l) => l.startsWith('data:'));
      if (dataLine) {
        jsonPayload = JSON.parse(dataLine.slice(5).trim());
      }
    }
    if (!jsonPayload) throw new Error('Invalid response payload from Frankfurter MCP.');
    if (jsonPayload.error) {
      throw new Error(jsonPayload.error.message || 'Frankfurter MCP returned an error.');
    }
    return jsonPayload.result;
  } finally {
    clearTimeout(timer);
  }
}

async function callMcpTool<T>(toolName: string, args: Record<string, any>): Promise<T> {
  const result = await callMcp('tools/call', { name: toolName, arguments: args });
  if (result?.isError) {
    const errText = result?.content?.[0]?.text || `MCP tool ${toolName} failed.`;
    throw new Error(errText);
  }
  const textContent = result?.content?.find((c: any) => c.type === 'text')?.text;
  if (!textContent) {
    throw new Error(`MCP tool ${toolName} returned empty content.`);
  }
  return JSON.parse(textContent) as T;
}

export async function initializeFrankfurterMcp() {
  const result = await callMcp('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'axiom-quant', version: '1.0.0' },
  });
  return {
    endpoint: FRANKFURTER_MCP_ENDPOINT,
    serverInfo: result?.serverInfo || null,
    protocolVersion: result?.protocolVersion || '2024-11-05',
  };
}

export async function discoverFrankfurterTools(): Promise<string[]> {
  const res = await callMcp('tools/list', {});
  return Array.isArray(res?.tools) ? res.tools.map((t: any) => String(t.name)) : [];
}

export async function listFrankfurterCurrencies(query?: string): Promise<Record<string, string>> {
  const cleanQuery = query ? String(query).trim().slice(0, 32) : '';
  const cacheKey = `ff:currencies:${cleanQuery.toLowerCase()}`;
  const hit = getCached<Record<string, string>>(cacheKey);
  if (hit) return hit;

  const args = cleanQuery ? { query: cleanQuery } : {};
  const data = await callMcpTool<Record<string, string>>('list_currencies', args);
  setCached(cacheKey, data, 30 * 60 * 1000);
  return data;
}

export async function listFrankfurterProviders(params?: {
  query?: string;
  country?: string;
  currency?: string;
}): Promise<any> {
  const args: Record<string, string> = {};
  if (params?.query) args.query = String(params.query).trim().slice(0, 32);
  if (params?.country && /^[A-Za-z]{2}$/.test(params.country.trim())) args.country = params.country.trim().toUpperCase();
  if (params?.currency) args.currency = validateCurrencyCode(params.currency);

  const cacheKey = `ff:providers:${JSON.stringify(args)}`;
  const hit = getCached<any>(cacheKey);
  if (hit) return hit;

  const data = await callMcpTool<any>('list_providers', args);
  setCached(cacheKey, data, 30 * 60 * 1000);
  return data;
}

export async function getFrankfurterRates(params: {
  base?: string;
  quotes?: string[];
  date?: string;
  expandProviders?: boolean;
}): Promise<{ rates: FrankfurterRateRecord[]; errors?: any[] }> {
  const base = validateCurrencyCode(params.base || 'EUR');
  const quotes = Array.isArray(params.quotes) && params.quotes.length > 0
    ? params.quotes.map(validateCurrencyCode).slice(0, 25)
    : undefined;
  const date = params.date ? validateIsoDate(params.date) : undefined;
  const expand = params.expandProviders ? 'providers' : undefined;

  const cacheKey = `ff:rates:${base}:${date || 'latest'}:${(quotes || []).join(',')}:${expand || ''}`;
  const hit = getCached<{ rates: FrankfurterRateRecord[]; errors?: any[] }>(cacheKey);
  if (hit) return hit;

  const args: Record<string, any> = { base };
  if (quotes) args.quotes = quotes;
  if (date) args.date = date;
  if (expand) args.expand = expand;

  const raw = await callMcpTool<any>('get_rates', args);
  const rawList = Array.isArray(raw) ? raw : Array.isArray(raw?.rates) ? raw.rates : [];
  const errors = Array.isArray(raw?.errors) ? raw.errors : undefined;
  const nowUtc = new Date().toISOString();

  const records: FrankfurterRateRecord[] = rawList
    .filter((r: any) => r && Number.isFinite(Number(r.rate)))
    .map((r: any) => ({
      date: String(r.date),
      base: String(r.base).toUpperCase(),
      quote: String(r.quote).toUpperCase(),
      rate: Number(r.rate),
      providers: Array.isArray(r.providers) ? r.providers : undefined,
      dataType: 'REFERENCE_RATE_DAILY',
      sourceProvider: 'FRANKFURTER_MCP',
      sourceEndpoint: FRANKFURTER_MCP_ENDPOINT,
      sourceVersion: FRANKFURTER_SOURCE_VERSION,
      dataFreshness: date ? 'STALE_REFERENCE' : computeDailyFreshness(String(r.date)),
      retrievedAtUtc: nowUtc,
    }));

  const payload = { rates: records, ...(errors ? { errors } : {}) };
  setCached(cacheKey, payload, date ? 60 * 60 * 1000 : CACHE_TTL_MS);
  return payload;
}

export async function convertFrankfurter(params: {
  amount: number;
  from: string;
  to: string;
  date?: string;
}): Promise<FrankfurterConversionResult> {
  const amount = Number(params.amount);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Conversion amount must be a non-negative finite number.');
  }
  const from = validateCurrencyCode(params.from);
  const to = validateCurrencyCode(params.to);
  const args: Record<string, any> = { amount, from, to, details: true };
  if (params.date) args.date = validateIsoDate(params.date);

  const raw = await callMcpTool<any>('convert', args);
  return {
    amount: Number(raw?.amount ?? amount),
    currency: String(raw?.currency || to).toUpperCase(),
    rate: Number.isFinite(Number(raw?.rate)) ? Number(raw.rate) : undefined,
    date: raw?.date ?? null,
    provider: raw?.provider ? String(raw.provider) : undefined,
    sourceProvider: 'FRANKFURTER_MCP',
    dataType: 'REFERENCE_RATE_DAILY',
    retrievedAtUtc: new Date().toISOString(),
  };
}

/**
 * Fetches a bounded historical daily time series (up to 14 sampled weekday dates)
 * strictly using the official get_rates MCP tool (never inventing unsupported tools).
 */
export async function getFrankfurterTimeSeries(params: {
  base: string;
  quote: string;
  startDate: string;
  endDate: string;
  maxPoints?: number;
}): Promise<FrankfurterRateRecord[]> {
  const base = validateCurrencyCode(params.base);
  const quote = validateCurrencyCode(params.quote);
  const startMs = Date.parse(`${validateIsoDate(params.startDate)}T00:00:00Z`);
  const endMs = Date.parse(`${validateIsoDate(params.endDate)}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    throw new Error('Invalid date range: endDate must be on or after startDate.');
  }

  const maxPts = Math.max(2, Math.min(14, Math.round(params.maxPoints ?? 10)));
  const dayMs = 86_400_000;
  const totalDays = Math.max(1, Math.round((endMs - startMs) / dayMs) + 1);
  const stepDays = Math.max(1, Math.ceil(totalDays / maxPts));

  const targetDates: string[] = [];
  for (let d = startMs; d <= endMs && targetDates.length < maxPts; d += stepDays * dayMs) {
    targetDates.push(new Date(d).toISOString().slice(0, 10));
  }
  const endStr = new Date(endMs).toISOString().slice(0, 10);
  if (targetDates[targetDates.length - 1] !== endStr && targetDates.length < maxPts) {
    targetDates.push(endStr);
  }

  const results: FrankfurterRateRecord[] = [];
  const seenDates = new Set<string>();
  const batchRes = await Promise.allSettled(
    targetDates.map((d) => getFrankfurterRates({ base, quotes: [quote], date: d }))
  );
  for (const r of batchRes) {
    if (r.status === 'fulfilled' && r.value.rates[0]) {
      const rec = r.value.rates[0];
      if (!seenDates.has(rec.date)) {
        seenDates.add(rec.date);
        results.push(rec);
      }
    }
  }
  results.sort((a, b) => a.date.localeCompare(b.date));
  return results;
}
