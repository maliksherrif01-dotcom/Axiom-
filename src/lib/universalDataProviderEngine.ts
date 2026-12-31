/**
 * Axiom Quant AI - Universal Market Data Acquisition & Connectivity Engine
 * Main Provider: Dukascopy (SWFX .bi5 Ticks & OHLCV)
 * Crypto Provider: Binance (Spot & USD-M Futures)
 */

export type UniversalProviderId =
  | 'DUKASCOPY'
  | 'BINANCE_SPOT'
  | 'BINANCE_FUTURES';

export type MarketDataType =
  | 'OHLCV_BARS'
  | 'TICK_PRICES'
  | 'BID_ASK_QUOTES'
  | 'INDIVIDUAL_TRADES'
  | 'EXCHANGE_VOLUME'
  | 'BROKER_TICK_VOLUME'
  | 'ORDER_BOOK_SNAPSHOT'
  | 'ORDER_BOOK_UPDATES'
  | 'FUNDING_DERIVATIVES'
  | 'INSTRUMENT_METADATA'
  | 'CORPORATE_ACTIONS'
  | 'MACROECONOMIC';

export type ProviderConnectionStatus =
  | 'UNTESTED'
  | 'CONNECTED'
  | 'AUTH_REQUIRED'
  | 'BRIDGE_REQUIRED'
  | 'LIMITATION_REPORTED'
  | 'ERROR';

export interface UniversalProviderSpec {
  id: UniversalProviderId;
  name: string;
  website: string;
  docsUrl: string;
  assetClasses: string[];
  sampleInstruments: string[];
  historicalCoverage: string;
  realtimeCapable: boolean;
  dataTypes: MarketDataType[];
  authRequirement: 'NONE_PUBLIC' | 'API_KEY_SECRET' | 'BROKER_BRIDGE' | 'ACCOUNT_PORTAL';
  subscriptionNote: string;
  rateLimit: string;
  licensingNote: string;
  integrationStatus: 'NATIVE_ADAPTER_READY' | 'AUTHORIZED_IMPORT_ONLY';
  preservationRule?: string;
}

export interface DiscoveryProviderSpec {
  id: string;
  name: string;
  website: string;
  assetCoverage: string;
  historicalDepth: string;
  tickAvailable: boolean;
  quoteAvailable: boolean;
  orderBookAvailable: boolean;
  realtimeStreaming: boolean;
  pricingTier: string;
  licensingNote: string;
}

export const UNIVERSAL_PROVIDER_REGISTRY: UniversalProviderSpec[] = [
  {
    id: 'DUKASCOPY',
    name: 'Dukascopy (Main Data Provider — .bi5 Ticks)',
    website: 'https://www.dukascopy.com',
    docsUrl: 'https://www.dukascopy.com/swiss/english/marketwatch/historical/',
    assetClasses: ['FX', 'Metals', 'Indices', 'CFDs'],
    sampleInstruments: ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'US100'],
    historicalCoverage: 'Multi-year tick-by-tick bid/ask/volume (.bi5) & aggregated bars',
    realtimeCapable: true,
    dataTypes: ['TICK_PRICES', 'BID_ASK_QUOTES', 'OHLCV_BARS', 'BROKER_TICK_VOLUME'],
    authRequirement: 'NONE_PUBLIC',
    subscriptionNote: 'Primary institutional data provider in AXIOM across backend PostgreSQL & localStorage.',
    rateLimit: 'Async throttled hourly .bi5 retrieval with local PostgreSQL & browser cache',
    licensingNote: 'Dukascopy Swiss Bank datafeed terms; UTC timestamps.',
    integrationStatus: 'NATIVE_ADAPTER_READY',
    preservationRule: 'Main AXIOM data provider: Timestamp, Bid, Ask, Bid Volume, Ask Volume.',
  },
  {
    id: 'BINANCE_SPOT',
    name: 'Binance Spot',
    website: 'https://www.binance.com',
    docsUrl: 'https://developers.binance.com/docs/binance-spot-api-docs',
    assetClasses: ['Crypto Spot'],
    sampleInstruments: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'],
    historicalCoverage: '2017–Present klines, aggTrades, depth snapshots',
    realtimeCapable: true,
    dataTypes: ['OHLCV_BARS', 'INDIVIDUAL_TRADES', 'EXCHANGE_VOLUME', 'ORDER_BOOK_SNAPSHOT', 'ORDER_BOOK_UPDATES'],
    authRequirement: 'NONE_PUBLIC',
    subscriptionNote: 'Public REST & WebSocket streams (geo-restrictions may apply in certain cloud regions).',
    rateLimit: '6,000 weight/min (IP-based)',
    licensingNote: 'Strictly separated from USD-M Futures datasets.',
    integrationStatus: 'NATIVE_ADAPTER_READY',
    preservationRule: 'BTCUSDT & ETHUSDT Spot kept separate from USD-M Futures.',
  },
  {
    id: 'BINANCE_FUTURES',
    name: 'Binance USD-M Futures',
    website: 'https://www.binance.com/en/futures',
    docsUrl: 'https://developers.binance.com/docs/derivatives/usds-margined-futures',
    assetClasses: ['Crypto Perpetuals & Futures'],
    sampleInstruments: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'],
    historicalCoverage: '2019–Present klines, aggTrades, funding rates, open interest',
    realtimeCapable: true,
    dataTypes: ['OHLCV_BARS', 'INDIVIDUAL_TRADES', 'EXCHANGE_VOLUME', 'ORDER_BOOK_SNAPSHOT', 'ORDER_BOOK_UPDATES', 'FUNDING_DERIVATIVES'],
    authRequirement: 'NONE_PUBLIC',
    subscriptionNote: 'Public USD-M Futures REST & WebSocket streams.',
    rateLimit: '2,400 weight/min (IP-based)',
    licensingNote: 'Strictly separated from Spot datasets.',
    integrationStatus: 'NATIVE_ADAPTER_READY',
    preservationRule: 'USD-M Futures klines, funding & OI kept separate from Spot.',
  },
];

export const ADDITIONAL_DISCOVERY_CATALOG: DiscoveryProviderSpec[] = [];

export interface DiscoveryQuery {
  instrument: string;
  needRealtime: boolean;
  needTicks: boolean;
}

export function discoverCompatibleProviders(query: DiscoveryQuery): UniversalProviderSpec[] {
  const q = query.instrument.trim().toUpperCase();
  return UNIVERSAL_PROVIDER_REGISTRY.filter((p) => {
    if (query.needRealtime && !p.realtimeCapable) return false;
    if (query.needTicks && !p.dataTypes.includes('TICK_PRICES') && !p.dataTypes.includes('INDIVIDUAL_TRADES')) {
      return false;
    }
    if (!q) return true;
    const matchSymbol = p.sampleInstruments.some((s) => s.toUpperCase().includes(q) || q.includes(s.toUpperCase()));
    const matchAsset = p.assetClasses.some((a) => a.toUpperCase().includes(q));
    const isCrypto = q.includes('BTC') || q.includes('ETH') || q.includes('SOL') || q.includes('USDT');
    const isFxOrMetal = !isCrypto;
    return (
      matchSymbol ||
      matchAsset ||
      (isCrypto && p.assetClasses.some((a) => a.includes('Crypto'))) ||
      (isFxOrMetal && p.id === 'DUKASCOPY')
    );
  });
}
