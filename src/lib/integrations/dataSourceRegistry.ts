/**
 * AXIOM — Central Data Source Registry & Cross-Provider Discrepancy Checker
 *
 * Maintains strictly separate source namespaces:
 *  - BINANCE_SPOT (real-time trade ticks)
 *  - BINANCE_FUTURES (real-time USD-M perpetual trade ticks)
 *  - METAAPI_MT (broker MT4/MT5 quotes & candles — read-only)
 *  - FRANKFURTER_MCP (daily central-bank reference rates)
 *  - FAWAZAHMED0_API (daily reference fiat/metal/crypto rates)
 *  - IBKR_TWS (reserved — not connected)
 *
 * Never silently overwrites one provider's price with another.
 */

export type SourceNamespace =
  | 'BINANCE_SPOT'
  | 'BINANCE_FUTURES'
  | 'METAAPI_MT'
  | 'FRANKFURTER_MCP'
  | 'FAWAZAHMED0_API'
  | 'IBKR_TWS';

export interface DataSourceEntry {
  sourceKey: string;
  canonicalSymbol: string;
  instrumentType: 'SPOT_CRYPTO' | 'PERP_FUTURES' | 'FX_PAIR' | 'METAL' | 'REFERENCE_PAIR' | 'BROKER_CFD' | 'RESERVED';
  assetClass: 'CRYPTO' | 'FX' | 'METAL' | 'EQUITY_INDEX';
  provider: SourceNamespace;
  marketVenue: string;
  dataType: 'TRADE_TICKS' | 'BROKER_QUOTES' | 'REFERENCE_RATE_DAILY' | 'RESERVED';
  quoteCurrency: string;
  updateFrequency: 'REALTIME_WS' | 'POLL_REST' | 'DAILY_EOD' | 'NOT_CONNECTED';
  connectionState: 'CONNECTED_PUBLIC' | 'TOKEN_REQUIRED' | 'AVAILABLE_ON_DEMAND' | 'NOT_CONNECTED';
  historicalAvailable: boolean;
  notes: string;
}

export const STATIC_SOURCE_CATALOG: DataSourceEntry[] = [
  {
    sourceKey: 'BINANCE_SPOT:BTCUSDT',
    canonicalSymbol: 'BTCUSDT',
    instrumentType: 'SPOT_CRYPTO',
    assetClass: 'CRYPTO',
    provider: 'BINANCE_SPOT',
    marketVenue: 'Binance Spot',
    dataType: 'TRADE_TICKS',
    quoteCurrency: 'USDT',
    updateFrequency: 'REALTIME_WS',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'Actual trade ticks (aggTrade) with buyerIsMaker aggressor classification.',
  },
  {
    sourceKey: 'BINANCE_SPOT:ETHUSDT',
    canonicalSymbol: 'ETHUSDT',
    instrumentType: 'SPOT_CRYPTO',
    assetClass: 'CRYPTO',
    provider: 'BINANCE_SPOT',
    marketVenue: 'Binance Spot',
    dataType: 'TRADE_TICKS',
    quoteCurrency: 'USDT',
    updateFrequency: 'REALTIME_WS',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'Actual trade ticks (aggTrade) with buyerIsMaker aggressor classification.',
  },
  {
    sourceKey: 'BINANCE_FUTURES:BTCUSDT',
    canonicalSymbol: 'BTCUSDT',
    instrumentType: 'PERP_FUTURES',
    assetClass: 'CRYPTO',
    provider: 'BINANCE_FUTURES',
    marketVenue: 'Binance USD-M Futures',
    dataType: 'TRADE_TICKS',
    quoteCurrency: 'USDT',
    updateFrequency: 'REALTIME_WS',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'USD-M perpetual trades + mark price & funding rate. Strictly isolated from Spot.',
  },
  {
    sourceKey: 'BINANCE_FUTURES:ETHUSDT',
    canonicalSymbol: 'ETHUSDT',
    instrumentType: 'PERP_FUTURES',
    assetClass: 'CRYPTO',
    provider: 'BINANCE_FUTURES',
    marketVenue: 'Binance USD-M Futures',
    dataType: 'TRADE_TICKS',
    quoteCurrency: 'USDT',
    updateFrequency: 'REALTIME_WS',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'USD-M perpetual trades + mark price & funding rate. Strictly isolated from Spot.',
  },
  {
    sourceKey: 'FRANKFURTER_MCP:EURUSD',
    canonicalSymbol: 'EURUSD',
    instrumentType: 'REFERENCE_PAIR',
    assetClass: 'FX',
    provider: 'FRANKFURTER_MCP',
    marketVenue: 'mcp.frankfurter.dev',
    dataType: 'REFERENCE_RATE_DAILY',
    quoteCurrency: 'USD',
    updateFrequency: 'DAILY_EOD',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'Official MCP central-bank reference rates. NOT executable trading quotes.',
  },
  {
    sourceKey: 'FAWAZAHMED0_API:EURUSD',
    canonicalSymbol: 'EURUSD',
    instrumentType: 'REFERENCE_PAIR',
    assetClass: 'FX',
    provider: 'FAWAZAHMED0_API',
    marketVenue: 'jsdelivr CDN (fawazahmed0)',
    dataType: 'REFERENCE_RATE_DAILY',
    quoteCurrency: 'USD',
    updateFrequency: 'DAILY_EOD',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'Daily updated fiat, metals & crypto reference rates. Cross-check against Frankfurter.',
  },
  {
    sourceKey: 'FAWAZAHMED0_API:XAUUSD',
    canonicalSymbol: 'XAUUSD',
    instrumentType: 'METAL',
    assetClass: 'METAL',
    provider: 'FAWAZAHMED0_API',
    marketVenue: 'jsdelivr CDN (fawazahmed0)',
    dataType: 'REFERENCE_RATE_DAILY',
    quoteCurrency: 'USD',
    updateFrequency: 'DAILY_EOD',
    connectionState: 'CONNECTED_PUBLIC',
    historicalAvailable: true,
    notes: 'Daily reference gold rate discovered dynamically from provider catalog.',
  },
  {
    sourceKey: 'METAAPI_MT:ACCOUNT_QUOTES',
    canonicalSymbol: 'MULTI_SYMBOL',
    instrumentType: 'BROKER_CFD',
    assetClass: 'FX',
    provider: 'METAAPI_MT',
    marketVenue: 'MetaApi Cloud (MT4 / MT5)',
    dataType: 'BROKER_QUOTES',
    quoteCurrency: 'VARIES',
    updateFrequency: 'POLL_REST',
    connectionState: 'TOKEN_REQUIRED',
    historicalAvailable: true,
    notes: 'Read-only MT4/MT5 account monitoring. Distinct from IBKR. Requires server-side METAAPI_TOKEN.',
  },
  {
    sourceKey: 'IBKR_TWS:RESERVED',
    canonicalSymbol: 'ES_NQ_SPY',
    instrumentType: 'RESERVED',
    assetClass: 'EQUITY_INDEX',
    provider: 'IBKR_TWS',
    marketVenue: 'Interactive Brokers TWS / Gateway',
    dataType: 'RESERVED',
    quoteCurrency: 'USD',
    updateFrequency: 'NOT_CONNECTED',
    connectionState: 'NOT_CONNECTED',
    historicalAvailable: false,
    notes: 'Separate adapter interface reserved for future TWS/IB Gateway integration.',
  },
];

export interface CrossCheckComparison {
  base: string;
  quote: string;
  frankfurterRate: number | null;
  frankfurterDate: string | null;
  fawazRate: number | null;
  fawazDate: string | null;
  absDiff: number | null;
  pctDiff: number | null;
  note: string;
}

export function buildCrossCheckComparison(params: {
  base: string;
  quote: string;
  frankfurterRate: number | null;
  frankfurterDate: string | null;
  fawazRate: number | null;
  fawazDate: string | null;
}): CrossCheckComparison {
  const { base, quote, frankfurterRate, frankfurterDate, fawazRate, fawazDate } = params;
  if (frankfurterRate !== null && fawazRate !== null && frankfurterRate > 0) {
    const absDiff = Math.abs(frankfurterRate - fawazRate);
    const pctDiff = (absDiff / frankfurterRate) * 100;
    return {
      base,
      quote,
      frankfurterRate,
      frankfurterDate,
      fawazRate,
      fawazDate,
      absDiff: Number(absDiff.toFixed(8)),
      pctDiff: Number(pctDiff.toFixed(4)),
      note: 'Both provider observations preserved independently without overwriting.',
    };
  }
  return {
    base,
    quote,
    frankfurterRate,
    frankfurterDate,
    fawazRate,
    fawazDate,
    absDiff: null,
    pctDiff: null,
    note: 'Cross-check requires valid observations from both Frankfurter MCP and fawazahmed0.',
  };
}
