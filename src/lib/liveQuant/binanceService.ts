/**
 * AXIOM Live Quant — Public Binance Spot & USD-M Futures REST Adapter
 *
 * Strictly separates Spot (api.binance.com) and USD-M Futures (fapi.binance.com).
 * Uses ONLY public market data endpoints — zero API keys, zero order endpoints.
 */

import {
  getInstrumentSpec,
  LiveInstrument,
  MarketType,
  NormalizedTradeTick,
  QuoteSnapshot,
  ReconstructedBar,
} from './types.ts';
import { classifyAggressorFromBuyerMaker } from './tickAggregator.ts';

const FETCH_TIMEOUT_MS = 8000;

async function fetchJsonWithTimeout<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`Binance HTTP ${resp.status}: ${txt.slice(0, 140)}`);
    }
    return (await resp.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function normalizeBinanceAggTrade(
  raw: {
    a: number | string;
    p: string;
    q: string;
    T: number;
    m: boolean;
  },
  instrument: LiveInstrument,
  marketType: MarketType,
  dataSource: 'LIVE_WS' | 'REST_BACKFILL'
): NormalizedTradeTick {
  const spec = getInstrumentSpec('BINANCE', marketType, instrument);
  const buyerIsMaker = Boolean(raw.m);
  return {
    instrument: spec.symbol,
    exchange: 'BINANCE',
    marketType,
    datasetKey: spec.datasetKey,
    tradeId: `${marketType}:${raw.a}`,
    price: Number(raw.p),
    quantity: Number(raw.q),
    exchangeTimestamp: Number(raw.T),
    localReceiveTimestamp: Date.now(),
    buyerIsMaker,
    aggressorSide: classifyAggressorFromBuyerMaker(buyerIsMaker),
    dataSource,
  };
}

export async function fetchBinanceLiveSnapshot(
  instrument: LiveInstrument,
  marketType: MarketType,
  tradeLimit: number = 300
): Promise<{ quote: QuoteSnapshot; recentTicks: NormalizedTradeTick[] }> {
  const spec = getInstrumentSpec('BINANCE', marketType, instrument);
  const safeLimit = Math.max(10, Math.min(1000, Math.round(tradeLimit)));

  const tickerPath =
    marketType === 'SPOT'
      ? `/api/v3/ticker/24hr?symbol=${spec.symbol}`
      : `/fapi/v1/ticker/24hr?symbol=${spec.symbol}`;
  const bookPath =
    marketType === 'SPOT'
      ? `/api/v3/ticker/bookTicker?symbol=${spec.symbol}`
      : `/fapi/v1/ticker/bookTicker?symbol=${spec.symbol}`;
  const tradesPath =
    marketType === 'SPOT'
      ? `/api/v3/aggTrades?symbol=${spec.symbol}&limit=${safeLimit}`
      : `/fapi/v1/aggTrades?symbol=${spec.symbol}&limit=${safeLimit}`;

  const [ticker24, bookTicker, rawTrades, premiumIndex] = await Promise.all([
    fetchJsonWithTimeout<any>(`${spec.restBaseUrl}${tickerPath}`),
    fetchJsonWithTimeout<any>(`${spec.restBaseUrl}${bookPath}`),
    fetchJsonWithTimeout<any[]>(`${spec.restBaseUrl}${tradesPath}`),
    marketType === 'FUTURES'
      ? fetchJsonWithTimeout<any>(`${spec.restBaseUrl}/fapi/v1/premiumIndex?symbol=${spec.symbol}`).catch(() => null)
      : Promise.resolve(null),
  ]);

  const bidPrice = Number.isFinite(Number(bookTicker?.bidPrice)) ? Number(bookTicker.bidPrice) : null;
  const askPrice = Number.isFinite(Number(bookTicker?.askPrice)) ? Number(bookTicker.askPrice) : null;
  const mid = bidPrice && askPrice ? (bidPrice + askPrice) / 2 : Number(ticker24?.lastPrice) || 0;
  const spreadAbs = bidPrice && askPrice && askPrice >= bidPrice ? askPrice - bidPrice : null;
  const spreadBps = spreadAbs !== null && mid > 0 ? (spreadAbs / mid) * 10_000 : null;

  const quote: QuoteSnapshot = {
    datasetKey: spec.datasetKey,
    instrument: spec.symbol,
    exchange: 'BINANCE',
    marketType,
    lastPrice: Number(ticker24?.lastPrice) || mid,
    bidPrice,
    bidQty: Number.isFinite(Number(bookTicker?.bidQty)) ? Number(bookTicker.bidQty) : null,
    askPrice,
    askQty: Number.isFinite(Number(bookTicker?.askQty)) ? Number(bookTicker.askQty) : null,
    spreadAbs,
    spreadBps,
    priceChange24h: Number.isFinite(Number(ticker24?.priceChange)) ? Number(ticker24.priceChange) : null,
    priceChangePct24h: Number.isFinite(Number(ticker24?.priceChangePercent))
      ? Number(ticker24.priceChangePercent)
      : null,
    high24h: Number.isFinite(Number(ticker24?.highPrice)) ? Number(ticker24.highPrice) : null,
    low24h: Number.isFinite(Number(ticker24?.lowPrice)) ? Number(ticker24.lowPrice) : null,
    volume24h: Number.isFinite(Number(ticker24?.volume)) ? Number(ticker24.volume) : null,
    quoteVolume24h: Number.isFinite(Number(ticker24?.quoteVolume)) ? Number(ticker24.quoteVolume) : null,
    markPrice: premiumIndex && Number.isFinite(Number(premiumIndex.markPrice)) ? Number(premiumIndex.markPrice) : null,
    indexPrice: premiumIndex && Number.isFinite(Number(premiumIndex.indexPrice)) ? Number(premiumIndex.indexPrice) : null,
    fundingRate: premiumIndex && Number.isFinite(Number(premiumIndex.lastFundingRate)) ? Number(premiumIndex.lastFundingRate) : null,
    nextFundingTime: premiumIndex && Number.isFinite(Number(premiumIndex.nextFundingTime)) ? Number(premiumIndex.nextFundingTime) : null,
    timestampMs: Number(ticker24?.closeTime) || Date.now(),
    source: marketType === 'SPOT' ? 'BINANCE_SPOT_REST' : 'BINANCE_FUTURES_REST',
  };

  const recentTicks: NormalizedTradeTick[] = (Array.isArray(rawTrades) ? rawTrades : [])
    .map((r) => normalizeBinanceAggTrade(r, instrument, marketType, 'REST_BACKFILL'))
    .filter((t) => Number.isFinite(t.price) && t.price > 0 && Number.isFinite(t.quantity) && t.quantity > 0);

  return { quote, recentTicks };
}

export type BinanceKlineInterval = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

const INTERVAL_TO_SEC: Record<BinanceKlineInterval, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

export async function fetchBinanceHistoricalKlines(
  instrument: LiveInstrument,
  marketType: MarketType,
  interval: BinanceKlineInterval = '5m',
  limit: number = 240
): Promise<ReconstructedBar[]> {
  const spec = getInstrumentSpec('BINANCE', marketType, instrument);
  const safeInterval: BinanceKlineInterval = INTERVAL_TO_SEC[interval] ? interval : '5m';
  const safeLimit = Math.max(20, Math.min(500, Math.round(limit)));

  const klinePath =
    marketType === 'SPOT'
      ? `/api/v3/klines?symbol=${spec.symbol}&interval=${safeInterval}&limit=${safeLimit}`
      : `/fapi/v1/klines?symbol=${spec.symbol}&interval=${safeInterval}&limit=${safeLimit}`;

  const rawRows = await fetchJsonWithTimeout<any[][]>(`${spec.restBaseUrl}${klinePath}`);
  const nowMs = Date.now();
  const intervalSec = INTERVAL_TO_SEC[safeInterval];

  const bars: ReconstructedBar[] = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (!Array.isArray(r) || r.length < 10) continue;
    const openTime = Number(r[0]);
    const closeTime = Number(r[6]);
    const open = Number(r[1]);
    const high = Number(r[2]);
    const low = Number(r[3]);
    const close = Number(r[4]);
    const volume = Number(r[5]);
    const numTrades = Number(r[8]) || 0;
    const takerBuyBaseVol = Number(r[9]) || 0;
    const takerSellBaseVol = Math.max(0, volume - takerBuyBaseVol);

    let realizedVolatilityPct: number | null = null;
    if (i >= 5) {
      const lookbackStart = Math.max(1, i - 19);
      const rets: number[] = [];
      for (let j = lookbackStart; j <= i; j++) {
        const prevC = bars[j - 1]?.close || 0;
        const curC = j === i ? close : bars[j]?.close || 0;
        if (prevC > 0 && curC > 0) rets.push(Math.log(curC / prevC));
      }
      if (rets.length >= 4) {
        const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
        const variance = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1);
        realizedVolatilityPct = Math.sqrt(variance) * 100;
      }
    }

    bars.push({
      bucketStartMs: openTime,
      bucketEndMs: closeTime,
      intervalSec,
      open,
      high,
      low,
      close,
      volume,
      buyVolume: takerBuyBaseVol,
      sellVolume: takerSellBaseVol,
      deltaVolume: takerBuyBaseVol - takerSellBaseVol,
      tickCount: numTrades,
      isComplete: nowMs >= closeTime,
      source: 'REST_BACKFILL',
      firstTradeId: `kline:${openTime}`,
      lastTradeId: `kline:${closeTime}`,
      realizedVolatilityPct,
    });
  }
  return bars;
}
