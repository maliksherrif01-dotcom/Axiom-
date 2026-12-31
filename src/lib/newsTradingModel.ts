/**
 * Axiom Quant AI - Event-Driven News & Macro Trading Model
 * Quantitative news-surprise scoring, volatility-shock sizing,
 * and economic calendar event catalog.
 */

export type NewsAssetClass = 'CURRENCIES' | 'INDICES' | 'EQUITIES';

export const NEWS_ASSET_UNIVERSE: Record<'CURRENCIES' | 'INDICES', string[]> = {
  CURRENCIES: ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'AUDUSD', 'USDCAD', 'XAUUSD'],
  INDICES: ['US500', 'NAS100', 'US30', 'GER40', 'UK100', 'JP225'],
};

export interface MacroNewsEvent {
  id: string;
  timestamp: string;
  category: 'CENTRAL_BANK' | 'INFLATION' | 'LABOR' | 'EARNINGS' | 'GEOPOLITICAL';
  assetClass: NewsAssetClass;
  headline: string;
  body: string;
  actual?: string;
  forecast?: string;
  surpriseZScore: number;
  primarySymbol: string;
}

export interface NewsTradingSignal {
  headline: string;
  symbol: string;
  sentimentScore: number; // -1.0 to +1.0
  surpriseMagnitude: number; // 0 to 10
  impactTier: 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME_MACRO';
  tradeAction: 'BUY' | 'SELL' | 'FADE_SPIKE' | 'STAND_DOWN';
  volatilityShockMultiplier: number;
  expectedDriftHorizonMins: number;
  recommendedLots: number;
  stopLossPips: number;
  takeProfitPips: number;
  affectedAssets: string[];
  rationale: string;
  source: 'GEMINI_AI' | 'QUANT_NLP';
}

export const MACRO_NEWS_FEED: MacroNewsEvent[] = [
  {
    id: 'evt-cpi',
    timestamp: '08:30 EST',
    category: 'INFLATION',
    assetClass: 'INDICES',
    headline: 'US Core CPI Comes In Cooler Than Expected at 0.2% MoM vs 0.3% Forecast',
    body: 'Headline and core inflation decelerated across shelter and core services, increasing market-implied probability of a 25 bps Federal Reserve rate cut.',
    actual: '0.2%',
    forecast: '0.3%',
    surpriseZScore: 2.1,
    primarySymbol: 'US500',
  },
  {
    id: 'evt-fomc',
    timestamp: '14:00 EST',
    category: 'CENTRAL_BANK',
    assetClass: 'INDICES',
    headline: 'FOMC Holds Rates Steady; Dot Plot Signals Higher-For-Longer Terminal Path',
    body: 'Chair emphasizes data dependence and warns that sticky services inflation requires restrictive policy through Q3, pushing 2Y Treasury yields up 11 bps.',
    actual: '5.25%',
    forecast: '5.25%',
    surpriseZScore: -1.85,
    primarySymbol: 'NAS100',
  },
  {
    id: 'evt-nfp',
    timestamp: '08:30 EST',
    category: 'LABOR',
    assetClass: 'CURRENCIES',
    headline: 'Non-Farm Payrolls Surge +275K vs +195K Expected; Wage Growth Accelerates',
    body: 'Robust hiring across healthcare and technology paired with 0.4% average hourly earnings growth strengthens USD and pressures EURUSD.',
    actual: '+275K',
    forecast: '+195K',
    surpriseZScore: -1.6,
    primarySymbol: 'EURUSD',
  },
  {
    id: 'evt-ecb',
    timestamp: '08:15 EST',
    category: 'CENTRAL_BANK',
    assetClass: 'CURRENCIES',
    headline: 'ECB Signals Hawkish Pause as Eurozone Services Inflation Stays Sticky at 4.0%',
    body: 'Governing Council pushes back against near-term rate cuts, lifting Bund yields and driving institutional buying in EURUSD and EUR crosses.',
    actual: '4.0%',
    forecast: '3.7%',
    surpriseZScore: 1.9,
    primarySymbol: 'EURUSD',
  },
  {
    id: 'evt-boj',
    timestamp: '23:30 EST',
    category: 'CENTRAL_BANK',
    assetClass: 'CURRENCIES',
    headline: 'Bank of Japan Hints at Faster Policy Normalization & JGB Tapering',
    body: 'Governor cites stronger Shunto wage negotiations and broad-based domestic inflation, triggering sharp yen appreciation across USDJPY.',
    actual: '0.25%',
    forecast: '0.10%',
    surpriseZScore: -2.2,
    primarySymbol: 'USDJPY',
  },
  {
    id: 'evt-boe',
    timestamp: '07:00 EST',
    category: 'INFLATION',
    assetClass: 'CURRENCIES',
    headline: 'UK Core CPI Beats Forecast at 3.9% YoY; BoE Rate Cut Odds Slashed',
    body: 'Persistent UK services inflation forces markets to reprice Bank of England easing, boosting GBPUSD and pressuring UK100.',
    actual: '3.9%',
    forecast: '3.6%',
    surpriseZScore: 1.75,
    primarySymbol: 'GBPUSD',
  },
  {
    id: 'evt-ger40',
    timestamp: '04:00 EST',
    category: 'INFLATION',
    assetClass: 'INDICES',
    headline: 'German IFO Business Climate & Eurozone Composite PMI Beat Consensus',
    body: 'Manufacturing new orders rebound into expansion territory, sparking institutional rotation into GER40 (DAX) and European cyclicals.',
    actual: '51.8',
    forecast: '49.6',
    surpriseZScore: 1.65,
    primarySymbol: 'GER40',
  },
  {
    id: 'evt-nvda',
    timestamp: '16:20 EST',
    category: 'EARNINGS',
    assetClass: 'EQUITIES',
    headline: 'NVIDIA Beats Q4 EPS by 14%, Raises Data Center Guidance Above Street Consensus',
    body: 'Hyperscaler AI compute demand drives record gross margins of 75.8% and accelerates next-generation Blackwell shipment ramp.',
    actual: '$5.16',
    forecast: '$4.52',
    surpriseZScore: 2.8,
    primarySymbol: 'NVDA',
  },
];

/**
 * Deterministic quantitative NLP news scorer (fallback when server Gemini API is offline).
 */
export function evaluateNewsLocally(
  headline: string,
  body: string,
  symbol: string
): NewsTradingSignal {
  const text = `${headline} ${body}`.toLowerCase();

  const bullishTerms = ['cooler', 'beat', 'beats', 'raises', 'rate cut', 'dovish', 'record', 'surge', 'upgrade', 'expansion'];
  const bearishTerms = ['hotter', 'miss', 'misses', 'higher-for-longer', 'hawkish', 'restrictive', 'recession', 'downgrade', 'default', 'cut guidance'];

  let score = 0;
  bullishTerms.forEach((t) => {
    if (text.includes(t)) score += 0.28;
  });
  bearishTerms.forEach((t) => {
    if (text.includes(t)) score -= 0.28;
  });

  const sentimentScore = Number(Math.max(-0.95, Math.min(0.95, score)).toFixed(2));
  const surpriseMagnitude = Number(Math.min(9.5, Math.max(2.0, Math.abs(sentimentScore) * 9.0 + 1.5)).toFixed(1));
  const impactTier: NewsTradingSignal['impactTier'] =
    surpriseMagnitude >= 7.5 ? 'EXTREME_MACRO' : surpriseMagnitude >= 5.5 ? 'HIGH' : surpriseMagnitude >= 3.5 ? 'MEDIUM' : 'LOW';

  const tradeAction: NewsTradingSignal['tradeAction'] =
    sentimentScore >= 0.25 ? 'BUY' : sentimentScore <= -0.25 ? 'SELL' : 'STAND_DOWN';

  const volatilityShockMultiplier = Number((1.2 + surpriseMagnitude * 0.16).toFixed(2));
  const recommendedLots = Number(Math.max(0.05, Math.min(0.5, 0.35 / volatilityShockMultiplier)).toFixed(2));

  const isCurrency = NEWS_ASSET_UNIVERSE.CURRENCIES.includes(symbol.toUpperCase());
  const isIndex = NEWS_ASSET_UNIVERSE.INDICES.includes(symbol.toUpperCase());
  const baseStop = isIndex ? 45 : isCurrency ? 22 : 30;
  const baseTarget = isIndex ? 110 : isCurrency ? 55 : 75;
  const defaultAffected = isCurrency
    ? [symbol, 'EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD']
    : isIndex
    ? [symbol, 'US500', 'NAS100', 'US30', 'GER40']
    : [symbol, 'US500', 'EURUSD', 'XAUUSD'];

  return {
    headline,
    symbol,
    sentimentScore,
    surpriseMagnitude,
    impactTier,
    tradeAction,
    volatilityShockMultiplier,
    expectedDriftHorizonMins: impactTier === 'EXTREME_MACRO' ? 120 : 45,
    recommendedLots,
    stopLossPips: Math.round(baseStop * volatilityShockMultiplier),
    takeProfitPips: Math.round(baseTarget * volatilityShockMultiplier),
    affectedAssets: defaultAffected.filter((v, i, a) => a.indexOf(v) === i),
    rationale: `Quantitative lexical & macro-surprise scoring detects ${impactTier} impact (${sentimentScore > 0 ? '+' : ''}${sentimentScore} sentiment) for ${isCurrency ? 'FX Currency' : isIndex ? 'Global Index' : 'Equity'} ${symbol}. Position size throttled by ${volatilityShockMultiplier}x volatility-shock factor.`,
    source: 'QUANT_NLP',
  };
}
