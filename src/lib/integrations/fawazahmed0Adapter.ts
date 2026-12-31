/**
 * AXIOM — fawazahmed0/exchange-api Backend Reference Adapter
 *
 * Official CDN endpoints:
 *  - Latest:     https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/{base}.json
 *  - Historical: https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@{YYYY-MM-DD}/v1/currencies/{base}.json
 *  - Discovery:  https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies.json
 *
 * IMPORTANT: Daily updated reference rates ONLY — never real-time streaming tick prices.
 * Symbols are discovered dynamically from the provider; never hardcoded blindly.
 */

const CDN_BASE = 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api';
const FETCH_TIMEOUT_MS = 9000;
const CACHE_TTL_MS = 10 * 60 * 1000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry<any>>();

function getCached<T>(key: string): T | null {
  const e = cache.get(key);
  if (!e) return null;
  if (Date.now() > e.expiresAt) {
    cache.delete(key);
    return null;
  }
  return e.value as T;
}

function setCached<T>(key: string, value: T, ttlMs = CACHE_TTL_MS) {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

export type ReferenceAssetClass = 'FIAT' | 'METAL' | 'CRYPTO';

export interface FawazRateRecord {
  baseAsset: string;
  quoteAsset: string;
  assetClass: ReferenceAssetClass;
  rate: number;
  provider: 'FAWAZAHMED0_API';
  observationDate: string; // YYYY-MM-DD
  retrievedAtUtc: string;
  sourceEndpoint: string;
  sourceVersion: string; // 'latest' | 'YYYY-MM-DD'
  dataType: 'REFERENCE_RATE_DAILY';
  dataFreshness: 'FRESH_DAILY' | 'STALE_REFERENCE';
}

const KNOWN_METAL_CODES = new Set(['xau', 'xag', 'xpt', 'xpd', 'xdr', 'xrh']);
const KNOWN_CRYPTO_HINT_WORDS = [
  'bitcoin', 'ethereum', 'tether', 'solana', 'cardano', 'ripple', 'dogecoin',
  'chainlink', 'avalanche', 'polkadot', 'litecoin', 'polygon', 'uniswap', 'aave',
  'usd coin', 'binance', 'coin', 'token', 'chain', 'network', 'protocol', 'swap',
];

export function classifyDynamicSymbol(code: string, name: string): ReferenceAssetClass {
  const c = code.toLowerCase();
  const n = name.toLowerCase();
  if (KNOWN_METAL_CODES.has(c) || n.includes('gold ounce') || n.includes('silver ounce') || n.includes('platinum') || n.includes('palladium')) {
    return 'METAL';
  }
  if (c.length >= 4 || KNOWN_CRYPTO_HINT_WORDS.some((w) => n.includes(w))) {
    return 'CRYPTO';
  }
  return 'FIAT';
}

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!resp.ok) {
      throw new Error(`fawazahmed0 HTTP ${resp.status} for ${url}`);
    }
    return (await resp.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function validateSymbol(raw: string): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!/^[a-z0-9]{2,12}$/.test(clean)) {
    throw new Error(`Invalid asset symbol '${raw}'.`);
  }
  return clean;
}

function computeFreshness(obsDate: string, isHistorical: boolean): 'FRESH_DAILY' | 'STALE_REFERENCE' {
  if (isHistorical) return 'STALE_REFERENCE';
  const parsed = Date.parse(`${obsDate}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return 'STALE_REFERENCE';
  const ageDays = (Date.now() - parsed) / 86_400_000;
  return ageDays <= 3 ? 'FRESH_DAILY' : 'STALE_REFERENCE';
}

export async function discoverFawazSymbols(): Promise<{
  totalCount: number;
  symbols: Record<string, string>;
  classified: { code: string; name: string; assetClass: ReferenceAssetClass }[];
  sourceEndpoint: string;
  retrievedAtUtc: string;
}> {
  const cacheKey = 'fawaz:symbols';
  const hit = getCached<any>(cacheKey);
  if (hit) return hit;

  const url = `${CDN_BASE}@latest/v1/currencies.json`;
  const symbols = await fetchJson<Record<string, string>>(url);
  const classified = Object.entries(symbols)
    .map(([code, name]) => ({
      code: code.toUpperCase(),
      name: String(name || code.toUpperCase()),
      assetClass: classifyDynamicSymbol(code, String(name || '')),
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const payload = {
    totalCount: classified.length,
    symbols,
    classified,
    sourceEndpoint: url,
    retrievedAtUtc: new Date().toISOString(),
  };
  setCached(cacheKey, payload, 60 * 60 * 1000);
  return payload;
}

export async function getFawazRates(params: {
  base: string;
  quotes?: string[];
  date?: string; // YYYY-MM-DD optional
}): Promise<{
  baseAsset: string;
  observationDate: string;
  sourceVersion: string;
  sourceEndpoint: string;
  rates: FawazRateRecord[];
}> {
  const base = validateSymbol(params.base || 'usd');
  const version = params.date ? params.date.trim() : 'latest';
  if (version !== 'latest' && !/^\d{4}-\d{2}-\d{2}$/.test(version)) {
    throw new Error(`Invalid date '${params.date}'. Expected YYYY-MM-DD.`);
  }

  const catalog = await discoverFawazSymbols();
  if (!catalog.symbols[base]) {
    throw new Error(`Symbol '${base.toUpperCase()}' is not supported by fawazahmed0/exchange-api.`);
  }

  const cacheKey = `fawaz:rates:${version}:${base}`;
  let raw = getCached<{ date: string; map: Record<string, number> }>(cacheKey);
  const url = `${CDN_BASE}@${version}/v1/currencies/${base}.json`;

  if (!raw) {
    const body = await fetchJson<any>(url);
    const map = body?.[base];
    if (!map || typeof map !== 'object') {
      throw new Error(`Malformed fawazahmed0 response for ${base.toUpperCase()}.`);
    }
    raw = { date: String(body.date || version), map };
    setCached(cacheKey, raw, version === 'latest' ? CACHE_TTL_MS : 24 * 60 * 60 * 1000);
  }

  const requestedQuotes =
    Array.isArray(params.quotes) && params.quotes.length > 0
      ? params.quotes.map(validateSymbol).slice(0, 40)
      : Object.keys(raw.map).slice(0, 25);

  const nowUtc = new Date().toISOString();
  const rates: FawazRateRecord[] = [];
  for (const q of requestedQuotes) {
    const val = Number(raw.map[q]);
    if (!Number.isFinite(val)) continue;
    const symName = catalog.symbols[q] || q.toUpperCase();
    rates.push({
      baseAsset: base.toUpperCase(),
      quoteAsset: q.toUpperCase(),
      assetClass: classifyDynamicSymbol(q, symName),
      rate: val,
      provider: 'FAWAZAHMED0_API',
      observationDate: raw.date,
      retrievedAtUtc: nowUtc,
      sourceEndpoint: url,
      sourceVersion: version,
      dataType: 'REFERENCE_RATE_DAILY',
      dataFreshness: computeFreshness(raw.date, version !== 'latest'),
    });
  }

  return {
    baseAsset: base.toUpperCase(),
    observationDate: raw.date,
    sourceVersion: version,
    sourceEndpoint: url,
    rates,
  };
}
