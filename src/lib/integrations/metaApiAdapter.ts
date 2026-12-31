/**
 * AXIOM — MetaApi Cloud MT4/MT5 Server-Side Read-Only Adapter
 *
 * Official documentation: https://metaapi.cloud/docs/client/
 *
 * SECURITY & SAFETY:
 *  - MetaApi token is read EXCLUSIVELY from server-side process.env.METAAPI_TOKEN.
 *  - NEVER returns credentials, tokens, or broker passwords to the frontend.
 *  - Strictly READ-ONLY: zero order placement, execution, or account modification methods.
 *  - Strict host allow-list (*.agiliumtrade.ai) prevents SSRF.
 *  - Clear separation: MetaApi supports MT4/MT5 ONLY — never labeled as IBKR.
 */

const PROVISIONING_BASE = 'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai';
const ALLOWED_REGIONS = new Set([
  'new-york',
  'london',
  'singapore',
  'vint-hill',
  'tokyo',
  'frankfurt',
]);

const REQUEST_TIMEOUT_MS = 10_000;

export function isMetaApiConfigured(): boolean {
  return Boolean(process.env.METAAPI_TOKEN && process.env.METAAPI_TOKEN.trim().length > 10);
}

function getClientApiBase(region: string): string {
  const safeRegion = ALLOWED_REGIONS.has(region) ? region : 'new-york';
  return `https://mt-client-api-v1.${safeRegion}.agiliumtrade.ai`;
}

function getAuthTokenOrThrow(): string {
  const token = process.env.METAAPI_TOKEN?.trim();
  if (!token) {
    throw new Error(
      'METAAPI_TOKEN is not configured in server secrets. Add it server-side before connecting live/demo MT4/MT5 accounts.'
    );
  }
  return token;
}

function sanitizeAccountId(id: string): string {
  const clean = String(id || '').trim();
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(clean)) {
    throw new Error('Invalid MetaApi account identifier format.');
  }
  return clean;
}

function sanitizeSymbol(symbol: string): string {
  const clean = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z0-9._-]{2,20}$/.test(clean)) {
    throw new Error('Invalid trading symbol format.');
  }
  return clean;
}

async function metaApiGet<T>(url: string): Promise<T> {
  const token = getAuthTokenOrThrow();
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.agiliumtrade.ai')) {
    throw new Error('Blocked outbound request to non-MetaApi host.');
  }

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const resp = await fetch(parsed.toString(), {
        method: 'GET', // READ-ONLY enforcement
        signal: controller.signal,
        headers: {
          'auth-token': token,
          Accept: 'application/json',
        },
      });
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        // Never leak token or raw stack details
        throw new Error(`MetaApi HTTP ${resp.status}: ${body.slice(0, 120) || 'Request rejected'}`);
      }
      return (await resp.json()) as T;
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('MetaApi request failed.');
}

export interface MetaApiAccountSnapshot {
  connectionStatus: 'CONNECTED' | 'DEPLOYING' | 'DISCONNECTED' | 'ERROR' | 'TOKEN_MISSING';
  currency: string | null;
  balance: number | null;
  equity: number | null;
  margin: number | null;
  freeMargin: number | null;
  leverage: number | null;
  brokerName: string | null;
  platform: string | null;
  lastSyncAt: string;
}

export async function fetchMetaApiAccountInfo(
  metaApiAccountId: string,
  region: string
): Promise<MetaApiAccountSnapshot> {
  const accId = sanitizeAccountId(metaApiAccountId);
  if (!isMetaApiConfigured()) {
    return {
      connectionStatus: 'TOKEN_MISSING',
      currency: null,
      balance: null,
      equity: null,
      margin: null,
      freeMargin: null,
      leverage: null,
      brokerName: null,
      platform: null,
      lastSyncAt: new Date().toISOString(),
    };
  }

  const base = getClientApiBase(region);
  const info = await metaApiGet<any>(`${base}/users/current/accounts/${accId}/account-information`);
  return {
    connectionStatus: 'CONNECTED',
    currency: info?.currency ? String(info.currency) : null,
    balance: Number.isFinite(Number(info?.balance)) ? Number(info.balance) : null,
    equity: Number.isFinite(Number(info?.equity)) ? Number(info.equity) : null,
    margin: Number.isFinite(Number(info?.margin)) ? Number(info.margin) : null,
    freeMargin: Number.isFinite(Number(info?.freeMargin)) ? Number(info.freeMargin) : null,
    leverage: Number.isFinite(Number(info?.leverage)) ? Math.round(Number(info.leverage)) : null,
    brokerName: info?.broker ? String(info.broker) : null,
    platform: info?.platform ? String(info.platform).toUpperCase() : null,
    lastSyncAt: new Date().toISOString(),
  };
}

export async function fetchMetaApiProvisioningState(metaApiAccountId: string): Promise<{
  state: string;
  connectionStatus: string;
  region: string | null;
}> {
  const accId = sanitizeAccountId(metaApiAccountId);
  const info = await metaApiGet<any>(`${PROVISIONING_BASE}/users/current/accounts/${accId}`);
  return {
    state: String(info?.state || 'UNKNOWN'),
    connectionStatus: String(info?.connectionStatus || 'DISCONNECTED'),
    region: info?.region ? String(info.region) : null,
  };
}

export async function fetchMetaApiPositions(metaApiAccountId: string, region: string) {
  const accId = sanitizeAccountId(metaApiAccountId);
  const base = getClientApiBase(region);
  return metaApiGet<any[]>(`${base}/users/current/accounts/${accId}/positions`);
}

export async function fetchMetaApiPendingOrders(metaApiAccountId: string, region: string) {
  const accId = sanitizeAccountId(metaApiAccountId);
  const base = getClientApiBase(region);
  return metaApiGet<any[]>(`${base}/users/current/accounts/${accId}/orders`);
}

export async function fetchMetaApiHistoryDeals(
  metaApiAccountId: string,
  region: string,
  daysBack: number = 7
) {
  const accId = sanitizeAccountId(metaApiAccountId);
  const base = getClientApiBase(region);
  const end = new Date();
  const start = new Date(end.getTime() - Math.max(1, Math.min(90, daysBack)) * 86_400_000);
  const sIso = encodeURIComponent(start.toISOString());
  const eIso = encodeURIComponent(end.toISOString());
  return metaApiGet<any>(`${base}/users/current/accounts/${accId}/history-deals/time/${sIso}/${eIso}`);
}

export async function fetchMetaApiCurrentPrice(
  metaApiAccountId: string,
  region: string,
  symbol: string
) {
  const accId = sanitizeAccountId(metaApiAccountId);
  const sym = sanitizeSymbol(symbol);
  const base = getClientApiBase(region);
  const quote = await metaApiGet<any>(
    `${base}/users/current/accounts/${accId}/symbols/${encodeURIComponent(sym)}/current-price`
  );
  return {
    provider: 'METAAPI_MT',
    symbol: sym,
    bid: Number.isFinite(Number(quote?.bid)) ? Number(quote.bid) : null,
    ask: Number.isFinite(Number(quote?.ask)) ? Number(quote.ask) : null,
    time: quote?.time ? String(quote.time) : new Date().toISOString(),
    dataType: 'BROKER_QUOTE',
  };
}

export async function fetchMetaApiHistoricalCandles(
  metaApiAccountId: string,
  region: string,
  symbol: string,
  timeframe: '1m' | '5m' | '15m' | '1h' | '4h' | '1d' = '1h',
  limit: number = 120
) {
  const accId = sanitizeAccountId(metaApiAccountId);
  const sym = sanitizeSymbol(symbol);
  const safeTf = ['1m', '5m', '15m', '1h', '4h', '1d'].includes(timeframe) ? timeframe : '1h';
  const safeLimit = Math.max(10, Math.min(500, Math.round(limit)));
  const url = `https://mt-market-data-client-api-v1.${ALLOWED_REGIONS.has(region) ? region : 'new-york'}.agiliumtrade.ai/users/current/accounts/${accId}/historical-market-data/symbols/${encodeURIComponent(sym)}/timeframes/${safeTf}/candles?limit=${safeLimit}`;
  return metaApiGet<any[]>(url);
}
