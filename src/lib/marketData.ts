/**
 * Axiom Quant AI - Market Data Universe & Generators
 * Provides multi-asset historical daily OHLCV series, synthetic regime generators, and CSV import.
 */

import { OHLCVBar } from '../types/quant';

export type DataOrigin = 'SYNTHETIC_GBM' | 'HISTORICAL_CSV' | 'MARKET_FEED';

export interface DatasetInfo {
  symbol: string;
  name: string;
  assetClass:
    | 'Indices'
    | 'Equities'
    | 'Commodities'
    | 'Forex Majors'
    | 'Forex Exotics'
    | 'Fixed Income'
    | 'Crypto'
    | 'Synthetic';
  description: string;
  startDate: string;
  endDate: string;
  barsCount: number;
  dataOrigin?: DataOrigin;
  isSynthetic?: boolean;
  qualifiesForRealMarketValidation?: boolean;
}

export function isDatasetQualifiedForRealValidation(info?: DatasetInfo | null): boolean {
  if (!info) return false;
  if (info.isSynthetic === true) return false;
  if (info.dataOrigin === 'SYNTHETIC_GBM') return false;
  if (info.qualifiesForRealMarketValidation === false) return false;
  return info.dataOrigin === 'HISTORICAL_CSV' || info.dataOrigin === 'MARKET_FEED';
}

// Deterministic Pseudo-Random Number Generator for reproducible market series
function createSeededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function () {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

// Generate realistic daily bars using Geometric Brownian Motion with stochastic volatility and regime transitions
export function generateRealisticDailyData(
  seed: number,
  startPrice: number,
  annualDrift: number,
  annualVol: number,
  totalDays: number = 1000,
  regimeType: 'STANDARD' | 'BULL_MOMENTUM' | 'BEAR_CRASH' | 'MEAN_REVERTING' = 'STANDARD'
): OHLCVBar[] {
  const rand = createSeededRandom(seed);
  const bars: OHLCVBar[] = [];

  const dt = 1 / 252;
  let price = startPrice;
  const startDate = new Date('2022-01-03');

  // Normal random via Box-Muller
  function nextGaussian(): number {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  let currentVol = annualVol;
  let baseVolume = 45000000;

  for (let i = 0; i < totalDays; i++) {
    // Skip weekends
    const currentDate = new Date(startDate.getTime() + i * 24 * 60 * 60 * 1000);
    const dayOfWeek = currentDate.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) {
      continue;
    }

    // Dynamic regime modulation
    let effectiveDrift = annualDrift;
    if (regimeType === 'BULL_MOMENTUM') {
      effectiveDrift = 0.24 + 0.05 * Math.sin(i / 60);
      currentVol = annualVol * 0.85;
    } else if (regimeType === 'BEAR_CRASH') {
      if (i > 150 && i < 350) {
        effectiveDrift = -0.38;
        currentVol = annualVol * 2.2;
      } else {
        effectiveDrift = -0.05;
      }
    } else if (regimeType === 'MEAN_REVERTING') {
      const distance = (price - startPrice) / startPrice;
      effectiveDrift = -0.8 * distance; // Mean reversion pull
      currentVol = annualVol * 0.9;
    }

    // Occasional jumps
    const jumpProb = rand();
    let jump = 0;
    if (jumpProb < 0.015) {
      jump = (rand() - 0.55) * 0.06; // negative jump skew
    }

    const shock = nextGaussian();
    const returnDay = (effectiveDrift - 0.5 * Math.pow(currentVol, 2)) * dt + currentVol * Math.sqrt(dt) * shock + jump;

    const openPrice = price * (1 + (rand() - 0.5) * 0.004);
    const closePrice = Math.max(0.5, price * Math.exp(returnDay));
    const intraVol = currentVol * Math.sqrt(dt) * (0.8 + 0.6 * rand());

    const highPrice = Math.max(openPrice, closePrice) * (1 + Math.abs(nextGaussian()) * intraVol * 0.7);
    const lowPrice = Math.min(openPrice, closePrice) * (1 - Math.abs(nextGaussian()) * intraVol * 0.7);

    // Volume correlates with volatility & return magnitude
    const volumeMultiplier = 0.6 + 2.0 * Math.abs(returnDay) / (currentVol * Math.sqrt(dt) || 1) + (rand() - 0.5) * 0.3;
    const volume = Math.round(baseVolume * Math.max(0.2, volumeMultiplier));

    const decimals = startPrice < 20 ? 4 : 2;
    bars.push({
      date: currentDate.toISOString().split('T')[0],
      open: Number(openPrice.toFixed(decimals)),
      high: Number(highPrice.toFixed(decimals)),
      low: Number(Math.max(startPrice < 20 ? 0.0001 : 0.1, lowPrice).toFixed(decimals)),
      close: Number(closePrice.toFixed(decimals)),
      volume: volume,
    });

    price = closePrice;
  }

  return bars;
}

// Pre-compiled market datasets
export const PRELOADED_DATASETS: Record<string, { info: DatasetInfo; bars: OHLCVBar[] }> = {
  XAUUSD: {
    info: {
      symbol: 'XAUUSD',
      name: 'Gold Spot / US Dollar (XAU/USD)',
      assetClass: 'Commodities',
      description: 'Institutional London/COMEX Spot Gold benchmark with macro safe-haven drift and London/NY liquidity regimes.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(79, 2350.0, 0.145, 0.175, 1100, 'BULL_MOMENTUM'),
  },
  V10: {
    info: {
      symbol: 'V10',
      name: 'Deriv Volatility 10 Index (R_10)',
      assetClass: 'Synthetic',
      description: 'Deriv 24/7 synthetic index calibrated to a constant 10% annualized volatility process with 1-second tick generation.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1010, 6200.0, 0.04, 0.10, 1100, 'STANDARD'),
  },
  V25: {
    info: {
      symbol: 'V25',
      name: 'Deriv Volatility 25 Index (R_25)',
      assetClass: 'Synthetic',
      description: 'Deriv 24/7 synthetic index calibrated to a constant 25% annualized volatility process for systematic mean-reversion and scalping.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(2525, 1850.0, 0.06, 0.25, 1100, 'STANDARD'),
  },
  V75: {
    info: {
      symbol: 'V75',
      name: 'Deriv Volatility 75 Index (R_75)',
      assetClass: 'Synthetic',
      description: 'Deriv flagship high-beta synthetic index calibrated to a constant 75% annualized volatility process with wide intraday swings.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(7575, 425000.0, 0.12, 0.75, 1100, 'BULL_MOMENTUM'),
  },
  SPY: {
    info: {
      symbol: 'SPY',
      name: 'SPDR S&P 500 ETF Trust',
      assetClass: 'Indices',
      description: 'Benchmark ETF tracking the 500 largest US public corporations.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(42, 475.0, 0.115, 0.165, 1100, 'STANDARD'),
  },
  US100: {
    info: {
      symbol: 'US100',
      name: 'Nasdaq 100 Index CFD (US100)',
      assetClass: 'Indices',
      description: 'High-beta US technology benchmark index with strong NY killzone momentum.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1001, 18250.0, 0.16, 0.22, 1100, 'BULL_MOMENTUM'),
  },
  US30: {
    info: {
      symbol: 'US30',
      name: 'Dow Jones Industrial Average (US30)',
      assetClass: 'Indices',
      description: '30 US blue-chip industrial leaders with institutional NY open liquidity sweeps.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(3030, 39200.0, 0.10, 0.15, 1100, 'STANDARD'),
  },
  DE40: {
    info: {
      symbol: 'DE40',
      name: 'DAX 40 German Index (DE40)',
      assetClass: 'Indices',
      description: 'Frankfurt blue-chip equity index with sharp London/Frankfurt open volatility.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(4040, 18400.0, 0.095, 0.17, 1100, 'STANDARD'),
  },
  AAPL: {
    info: {
      symbol: 'AAPL',
      name: 'Apple Inc. (NASDAQ: AAPL)',
      assetClass: 'Equities',
      description: 'Mega-cap US technology equity with deep L2 liquidity and tight spreads.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1101, 188.5, 0.14, 0.24, 1100, 'BULL_MOMENTUM'),
  },
  NVDA: {
    info: {
      symbol: 'NVDA',
      name: 'NVIDIA Corporation (NASDAQ: NVDA)',
      assetClass: 'Equities',
      description: 'High-beta AI semiconductor leader ideal for intraday momentum & VWAP scalping.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1102, 118.0, 0.32, 0.46, 1100, 'BULL_MOMENTUM'),
  },
  TSLA: {
    info: {
      symbol: 'TSLA',
      name: 'Tesla Inc. (NASDAQ: TSLA)',
      assetClass: 'Equities',
      description: 'High-volatility EV & autonomy equity with strong intraday mean-reversion swings.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1103, 245.0, 0.11, 0.52, 1100, 'MEAN_REVERTING'),
  },
  XAGUSD: {
    info: {
      symbol: 'XAGUSD',
      name: 'Silver Spot / US Dollar (XAG/USD)',
      assetClass: 'Commodities',
      description: 'High-beta precious metal with amplified gold correlation and liquidity sweeps.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(2001, 29.8, 0.12, 0.26, 1100, 'STANDARD'),
  },
  WTI: {
    info: {
      symbol: 'WTI',
      name: 'WTI Crude Oil Futures (USOIL)',
      assetClass: 'Commodities',
      description: 'Benchmark US crude oil driven by inventory reports and macro supply/demand.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(2002, 78.5, 0.04, 0.31, 1100, 'MEAN_REVERTING'),
  },
  EURUSD: {
    info: {
      symbol: 'EURUSD',
      name: 'Euro / US Dollar (EUR/USD)',
      assetClass: 'Forex Majors',
      description: 'Most liquid global FX pair with tightest institutional spreads and London/NY sessions.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(3001, 1.085, 0.01, 0.085, 1100, 'MEAN_REVERTING'),
  },
  GBPUSD: {
    info: {
      symbol: 'GBPUSD',
      name: 'British Pound / US Dollar (GBP/USD)',
      assetClass: 'Forex Majors',
      description: 'Cable major pair known for sharp London Open stop-hunts and trend extensions.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(3002, 1.268, 0.015, 0.095, 1100, 'STANDARD'),
  },
  USDJPY: {
    info: {
      symbol: 'USDJPY',
      name: 'US Dollar / Japanese Yen (USD/JPY)',
      assetClass: 'Forex Majors',
      description: 'Rate-differential carry major with strong Tokyo/NY directional trends.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(3003, 152.4, 0.06, 0.105, 1100, 'BULL_MOMENTUM'),
  },
  AUDUSD: {
    info: {
      symbol: 'AUDUSD',
      name: 'Australian Dollar / US Dollar (AUD/USD)',
      assetClass: 'Forex Majors',
      description: 'Commodity-linked major pair active during Asia and London crossover.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(3004, 0.662, 0.005, 0.098, 1100, 'MEAN_REVERTING'),
  },
  USDZAR: {
    info: {
      symbol: 'USDZAR',
      name: 'US Dollar / South African Rand (USD/ZAR)',
      assetClass: 'Forex Exotics',
      description: 'High-volatility emerging-market exotic pair with wide intraday range expansions.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(4001, 18.45, 0.05, 0.165, 1100, 'STANDARD'),
  },
  USDMXN: {
    info: {
      symbol: 'USDMXN',
      name: 'US Dollar / Mexican Peso (USD/MXN)',
      assetClass: 'Forex Exotics',
      description: 'Liquid LatAm exotic carry pair with strong NY session order-flow bursts.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(4002, 17.15, 0.03, 0.145, 1100, 'MEAN_REVERTING'),
  },
  USDTRY: {
    info: {
      symbol: 'USDTRY',
      name: 'US Dollar / Turkish Lira (USD/TRY)',
      assetClass: 'Forex Exotics',
      description: 'High-drift emerging-market exotic pair for macro trend and volatility-scaled models.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(4003, 32.4, 0.18, 0.19, 1100, 'BULL_MOMENTUM'),
  },
  USDSGD: {
    info: {
      symbol: 'USDSGD',
      name: 'US Dollar / Singapore Dollar (USD/SGD)',
      assetClass: 'Forex Exotics',
      description: 'Managed-band Asian exotic pair ideal for Ornstein-Uhlenbeck mean-reversion scalping.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(4004, 1.345, 0.005, 0.055, 1100, 'MEAN_REVERTING'),
  },
  QQQ: {
    info: {
      symbol: 'QQQ',
      name: 'Invesco QQQ Trust (Nasdaq-100)',
      assetClass: 'Indices',
      description: 'Tech-heavy growth benchmark featuring mega-cap tech innovators.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(108, 398.0, 0.165, 0.22, 1100, 'STANDARD'),
  },
  TLT: {
    info: {
      symbol: 'TLT',
      name: 'iShares 20+ Year Treasury Bond ETF',
      assetClass: 'Fixed Income',
      description: 'Long-duration sovereign fixed income with rate sensitivity and flights to safety.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(999, 145.0, -0.06, 0.18, 1100, 'BEAR_CRASH'),
  },
  GLD: {
    info: {
      symbol: 'GLD',
      name: 'SPDR Gold Shares',
      assetClass: 'Commodities',
      description: 'Physical gold trust serving as inflation hedge and safe-haven asset.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(777, 170.0, 0.12, 0.14, 1100, 'STANDARD'),
  },
  BTC: {
    info: {
      symbol: 'BTC-USD',
      name: 'Bitcoin / USD',
      assetClass: 'Crypto',
      description: 'Decentralized digital currency with hyper-volatility and cyclical halving trends.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(1337, 47000.0, 0.35, 0.58, 1100, 'BULL_MOMENTUM'),
  },
  CHOPPY_REGIME: {
    info: {
      symbol: 'SYNTH-RANGING',
      name: 'Synthetic Oscillating Range',
      assetClass: 'Synthetic',
      description: 'Mean-reverting regime designed to test trend filters vs oscillators.',
      startDate: '2022-01-03',
      endDate: '2026-03-15',
      barsCount: 750,
    },
    bars: generateRealisticDailyData(555, 100.0, 0.0, 0.22, 1100, 'MEAN_REVERTING'),
  },
};

/**
 * Parses user-uploaded CSV text into OHLCV bars
 */
export function parseCSVData(csvText: string, customSymbol: string = 'CUSTOM'): { info: DatasetInfo; bars: OHLCVBar[] } {
  const lines = csvText.trim().split(/\r?\n/);
  if (lines.length < 5) {
    throw new Error('CSV must contain a header and at least 5 rows of data');
  }

  const header = lines[0].toLowerCase().split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));

  const findIdx = (names: string[]) => {
    for (const name of names) {
      const idx = header.findIndex(h => h.includes(name));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const dateIdx = findIdx(['date', 'time', 'timestamp']);
  const openIdx = findIdx(['open']);
  const highIdx = findIdx(['high']);
  const lowIdx = findIdx(['low']);
  const closeIdx = findIdx(['close', 'price', 'adj close']);
  const volIdx = findIdx(['volume', 'vol']);

  if (dateIdx === -1 || closeIdx === -1) {
    throw new Error('CSV must contain at least "Date" and "Close" columns');
  }

  const bars: OHLCVBar[] = [];

  for (let i = 1; i < lines.length; i++) {
    const row = lines[i].split(',').map(s => s.trim().replace(/^["']|["']$/g, ''));
    if (row.length <= Math.max(dateIdx, closeIdx)) continue;

    const dateStr = row[dateIdx];
    const close = parseFloat(row[closeIdx]);
    if (isNaN(close)) continue;

    const open = openIdx !== -1 && !isNaN(parseFloat(row[openIdx])) ? parseFloat(row[openIdx]) : close;
    const high = highIdx !== -1 && !isNaN(parseFloat(row[highIdx])) ? parseFloat(row[highIdx]) : Math.max(open, close);
    const low = lowIdx !== -1 && !isNaN(parseFloat(row[lowIdx])) ? parseFloat(row[lowIdx]) : Math.min(open, close);
    const volume = volIdx !== -1 && !isNaN(parseFloat(row[volIdx])) ? parseFloat(row[volIdx]) : 1000000;

    bars.push({
      date: dateStr,
      open,
      high,
      low,
      close,
      volume,
    });
  }

  if (bars.length < 5) {
    throw new Error('Could not parse at least 5 valid price rows from CSV');
  }

  // Sort chronologically if needed
  bars.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  return {
    info: {
      symbol: customSymbol.toUpperCase(),
      name: `Custom Dataset (${customSymbol})`,
      assetClass: 'Equities',
      description: `User-imported historical CSV dataset with ${bars.length} bars.`,
      startDate: bars[0].date,
      endDate: bars[bars.length - 1].date,
      barsCount: bars.length,
      dataOrigin: 'HISTORICAL_CSV',
      isSynthetic: false,
      qualifiesForRealMarketValidation: true,
    },
    bars,
  };
}

// Stamp every GBM-generated dataset in PRELOADED_DATASETS with explicit SYNTHETIC_GBM provenance
for (const entry of Object.values(PRELOADED_DATASETS)) {
  entry.info.dataOrigin = 'SYNTHETIC_GBM';
  entry.info.isSynthetic = true;
  entry.info.qualifiesForRealMarketValidation = false;
}

