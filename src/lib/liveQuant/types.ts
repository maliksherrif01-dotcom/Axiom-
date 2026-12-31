/**
 * AXIOM Live Quant Intelligence & Risk Engine — Core Types & Market Specifications
 *
 * Strictly separates exchange + market type datasets (e.g., BINANCE:SPOT:BTCUSDT vs BINANCE:FUTURES:BTCUSDT)
 * and provides an honest extensible adapter registry for planned providers (IBKR, Alpaca, FX, XAUUSD)
 * without claiming non-connected providers are live.
 */

export type ExchangeId = 'BINANCE' | 'IBKR' | 'ALPACA' | 'DUKASCOPY_FX';
export type MarketType = 'SPOT' | 'FUTURES';
export type LiveInstrument = 'BTCUSDT' | 'ETHUSDT';
export type ChartMode = 'LINE' | 'CANDLE' | 'OHLC_BAR';
export type ChartIntervalSec = 1 | 5 | 15 | 60 | 300 | 900;
export type TradingHorizon = 'SCALP' | 'INTRADAY' | 'SWING';
export type SignalClassification = 'BUY' | 'HOLD' | 'SELL';
export type AggressorSide = 'BUY' | 'SELL' | 'UNKNOWN';
export type DataOriginTag = 'LIVE_WS' | 'REST_BACKFILL' | 'MIXED';
export type ConnectionState = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'RECONNECTING' | 'POLL_FALLBACK' | 'ERROR';

export interface InstrumentSpec {
  exchange: ExchangeId;
  marketType: MarketType;
  symbol: LiveInstrument;
  displayName: string;
  datasetKey: string; // Strictly separates Spot vs Futures datasets
  baseAsset: string;
  quoteAsset: string;
  priceTickSize: number;
  priceDecimals: number;
  qtyStepSize: number;
  qtyDecimals: number;
  minQty: number;
  minNotional: number;
  contractMultiplier: number;
  maxExchangeLeverage: number;
  defaultTakerFeeBps: number;
  defaultMakerFeeBps: number;
  hasFundingRate: boolean;
  restBaseUrl: string;
  wsBaseUrl: string;
  correlatedGroup: string;
}

export const INSTRUMENT_SPECS: Record<string, InstrumentSpec> = {
  'BINANCE:SPOT:BTCUSDT': {
    exchange: 'BINANCE',
    marketType: 'SPOT',
    symbol: 'BTCUSDT',
    displayName: 'BTC / USDT (Spot)',
    datasetKey: 'BINANCE:SPOT:BTCUSDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    priceTickSize: 0.01,
    priceDecimals: 2,
    qtyStepSize: 0.00001,
    qtyDecimals: 5,
    minQty: 0.00001,
    minNotional: 5,
    contractMultiplier: 1,
    maxExchangeLeverage: 1,
    defaultTakerFeeBps: 10,
    defaultMakerFeeBps: 10,
    hasFundingRate: false,
    restBaseUrl: 'https://api.binance.com',
    wsBaseUrl: 'wss://stream.binance.com:9443/ws',
    correlatedGroup: 'CRYPTO_MAJOR',
  },
  'BINANCE:SPOT:ETHUSDT': {
    exchange: 'BINANCE',
    marketType: 'SPOT',
    symbol: 'ETHUSDT',
    displayName: 'ETH / USDT (Spot)',
    datasetKey: 'BINANCE:SPOT:ETHUSDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    priceTickSize: 0.01,
    priceDecimals: 2,
    qtyStepSize: 0.0001,
    qtyDecimals: 4,
    minQty: 0.0001,
    minNotional: 5,
    contractMultiplier: 1,
    maxExchangeLeverage: 1,
    defaultTakerFeeBps: 10,
    defaultMakerFeeBps: 10,
    hasFundingRate: false,
    restBaseUrl: 'https://api.binance.com',
    wsBaseUrl: 'wss://stream.binance.com:9443/ws',
    correlatedGroup: 'CRYPTO_MAJOR',
  },
  'BINANCE:FUTURES:BTCUSDT': {
    exchange: 'BINANCE',
    marketType: 'FUTURES',
    symbol: 'BTCUSDT',
    displayName: 'BTCUSDT Perpetual (USD-M)',
    datasetKey: 'BINANCE:FUTURES:BTCUSDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    priceTickSize: 0.1,
    priceDecimals: 1,
    qtyStepSize: 0.001,
    qtyDecimals: 3,
    minQty: 0.001,
    minNotional: 5,
    contractMultiplier: 1,
    maxExchangeLeverage: 125,
    defaultTakerFeeBps: 5,
    defaultMakerFeeBps: 2,
    hasFundingRate: true,
    restBaseUrl: 'https://fapi.binance.com',
    wsBaseUrl: 'wss://fstream.binance.com/ws',
    correlatedGroup: 'CRYPTO_MAJOR',
  },
  'BINANCE:FUTURES:ETHUSDT': {
    exchange: 'BINANCE',
    marketType: 'FUTURES',
    symbol: 'ETHUSDT',
    displayName: 'ETHUSDT Perpetual (USD-M)',
    datasetKey: 'BINANCE:FUTURES:ETHUSDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    priceTickSize: 0.01,
    priceDecimals: 2,
    qtyStepSize: 0.001,
    qtyDecimals: 3,
    minQty: 0.001,
    minNotional: 5,
    contractMultiplier: 1,
    maxExchangeLeverage: 100,
    defaultTakerFeeBps: 5,
    defaultMakerFeeBps: 2,
    hasFundingRate: true,
    restBaseUrl: 'https://fapi.binance.com',
    wsBaseUrl: 'wss://fstream.binance.com/ws',
    correlatedGroup: 'CRYPTO_MAJOR',
  },
};

export function getInstrumentSpec(
  exchange: ExchangeId,
  marketType: MarketType,
  symbol: LiveInstrument
): InstrumentSpec {
  const key = `${exchange}:${marketType}:${symbol}`;
  const spec = INSTRUMENT_SPECS[key];
  if (!spec) {
    throw new Error(`Unsupported live market dataset key: ${key}`);
  }
  return spec;
}

export interface ProviderAdapterInfo {
  id: string;
  exchange: ExchangeId;
  marketType: string;
  status: 'CONNECTED_PUBLIC' | 'PLANNED_NOT_CONNECTED';
  instruments: string[];
  supportsOrderFlow: boolean;
  supportsFundingRate: boolean;
  notes: string;
}

export const PROVIDER_ADAPTERS: ProviderAdapterInfo[] = [
  {
    id: 'binance-spot',
    exchange: 'BINANCE',
    marketType: 'SPOT',
    status: 'CONNECTED_PUBLIC',
    instruments: ['BTCUSDT', 'ETHUSDT'],
    supportsOrderFlow: true,
    supportsFundingRate: false,
    notes: 'Public aggTrade & bookTicker streams (no credentials required). Strictly separated from Futures.',
  },
  {
    id: 'binance-usdm-futures',
    exchange: 'BINANCE',
    marketType: 'FUTURES',
    status: 'CONNECTED_PUBLIC',
    instruments: ['BTCUSDT', 'ETHUSDT'],
    supportsOrderFlow: true,
    supportsFundingRate: true,
    notes: 'Public USD-M perpetual aggTrade, bookTicker, mark price & funding rate feeds.',
  },
  {
    id: 'ibkr-adapter',
    exchange: 'IBKR',
    marketType: 'EQUITIES_FUTURES',
    status: 'PLANNED_NOT_CONNECTED',
    instruments: ['ES', 'NQ', 'SPY'],
    supportsOrderFlow: false,
    supportsFundingRate: false,
    notes: 'Adapter interface reserved. Requires TWS/IB Gateway credentials (not connected in this research build).',
  },
  {
    id: 'alpaca-adapter',
    exchange: 'ALPACA',
    marketType: 'EQUITIES',
    status: 'PLANNED_NOT_CONNECTED',
    instruments: ['SPY', 'QQQ', 'AAPL'],
    supportsOrderFlow: false,
    supportsFundingRate: false,
    notes: 'Adapter interface reserved. Requires Alpaca market-data subscription (not connected).',
  },
  {
    id: 'fx-xauusd-adapter',
    exchange: 'DUKASCOPY_FX',
    marketType: 'FX_METALS',
    status: 'PLANNED_NOT_CONNECTED',
    instruments: ['EURUSD', 'GBPUSD', 'XAUUSD'],
    supportsOrderFlow: false,
    supportsFundingRate: false,
    notes: 'Historical acquisition is available in NEON DATA ENGINE; live streaming adapter is not yet connected here.',
  },
];

export interface NormalizedTradeTick {
  instrument: string;
  exchange: ExchangeId;
  marketType: MarketType;
  datasetKey: string;
  tradeId: string;
  price: number;
  quantity: number;
  exchangeTimestamp: number; // ms UTC
  localReceiveTimestamp: number; // ms UTC
  buyerIsMaker: boolean;
  aggressorSide: AggressorSide;
  dataSource: DataOriginTag;
}

export interface QuoteSnapshot {
  datasetKey: string;
  instrument: string;
  exchange: ExchangeId;
  marketType: MarketType;
  lastPrice: number;
  bidPrice: number | null;
  bidQty: number | null;
  askPrice: number | null;
  askQty: number | null;
  spreadAbs: number | null;
  spreadBps: number | null;
  priceChange24h: number | null;
  priceChangePct24h: number | null;
  high24h: number | null;
  low24h: number | null;
  volume24h: number | null;
  quoteVolume24h: number | null;
  markPrice: number | null;
  indexPrice: number | null;
  fundingRate: number | null;
  nextFundingTime: number | null;
  timestampMs: number;
  source: string;
}

export interface ReconstructedBar {
  bucketStartMs: number;
  bucketEndMs: number;
  intervalSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buyVolume: number;
  sellVolume: number;
  deltaVolume: number;
  tickCount: number;
  isComplete: boolean;
  source: DataOriginTag;
  firstTradeId: string;
  lastTradeId: string;
  realizedVolatilityPct: number | null;
}

export interface DataQualityStats {
  totalAccepted: number;
  bufferedCount: number;
  maxCapacity: number;
  duplicateRejected: number;
  outOfOrderReordered: number;
  invalidRejected: number;
  gapEventsDetected: number;
  reconnectCount: number;
  liveWsTicks: number;
  backfillTicks: number;
  oldestTimestampMs: number | null;
  newestTimestampMs: number | null;
  lastLocalReceiveMs: number | null;
  integrityOk: boolean;
  integrityNotes: string[];
}

export const INTERVAL_OPTIONS: { sec: ChartIntervalSec; label: string }[] = [
  { sec: 1, label: '1s' },
  { sec: 5, label: '5s' },
  { sec: 15, label: '15s' },
  { sec: 60, label: '1m' },
  { sec: 300, label: '5m' },
  { sec: 900, label: '15m' },
];
