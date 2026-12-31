/**
 * Axiom Quant AI - Local NLP Parsing Engine Fallback
 * Provides instant semantic extraction of quantitative indicators, backtesting rules,
 * asset tickers, and parameter optimization commands.
 */

import { IndicatorType, TradingStrategy } from '../types/quant';

export interface NLPParseResult {
  intent: 'SHOW_INDICATOR' | 'BACKTEST_STRATEGY' | 'OPTIMIZE_PARAMETERS' | 'CORRELATION_MATRIX' | 'MONTE_CARLO' | 'AUDIT_STRATEGY' | 'SYSTEMATIC_EDGE' | 'SWITCH_FEED' | 'GENERAL_QUERY';
  symbol?: string;
  source?: string;
  indicator?: {
    type: IndicatorType;
    period: number;
    label: string;
  };
  strategy?: TradingStrategy;
  narrative: string;
  action?: string;
}

const KNOWN_TICKERS = ['SPY', 'QQQ', 'NVDA', 'AAPL', 'MSFT', 'TLT', 'GLD', 'BTC', 'TSLA', 'AMZN', 'GOOGL', 'META'];

export function parseNLPCommandClient(query: string, currentSymbol: string = 'SPY'): NLPParseResult {
  const trimmed = query.trim();

  // Extract symbol
  let targetSymbol: string | null = null;
  for (const ticker of KNOWN_TICKERS) {
    if (new RegExp(`\\b${ticker}\\b`, 'i').test(trimmed)) {
      targetSymbol = ticker;
      break;
    }
  }
  const symbol = targetSymbol || currentSymbol;

  // 1. Tick Imbalance Bars (TIBS) query
  if (/tib|tick\s*imbalance|order\s*flow|microstructure|information\s*time/i.test(trimmed)) {
    const generatedStrategy: TradingStrategy = {
      id: `strat_tibs_${Date.now()}`,
      name: `${symbol} Tick Imbalance Bars (TIBS) Flow Momentum`,
      description: `Samples price in information-time using cumulative tick volume imbalance (+1.25 sigma threshold).`,
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'tib_r1',
          leftIndicator: 'TIB_IMBALANCE',
          leftPeriod: 20,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 1.25,
        },
        {
          id: 'tib_r2',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'GREATER_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'BOLLINGER_MID',
          rightPeriod: 20,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'tib_x1',
          leftIndicator: 'TIB_IMBALANCE',
          leftPeriod: 20,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: -0.5,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 3.8,
        takeProfitType: 'RISK_REWARD',
        takeProfitValue: 2.5,
        maxHoldingBars: 45,
      },
      sizing: {
        type: 'PERCENT_EQUITY',
        value: 30,
      },
      tags: ['TIBS', 'Microstructure', 'Order Flow Imbalance'],
    };

    return {
      intent: 'BACKTEST_STRATEGY',
      symbol,
      strategy: generatedStrategy,
      narrative: `Generated institutional Tick Imbalance Bars (TIBS) microstructure model on ${symbol}. Sampling in information-time with 3.8% trailing stop.`,
      action: 'EXECUTE_BACKTEST',
    };
  }

  // 2. Dynamic Grid Strategy query
  if (/grid|dynamic\s*grid|volatility\s*grid|grid\s*trading/i.test(trimmed)) {
    const generatedStrategy: TradingStrategy = {
      id: `strat_grid_${Date.now()}`,
      name: `${symbol} Dynamic Volatility-Adjusted Grid (ATR Adaptive)`,
      description: `Recalculates geometric buy/sell rungs dynamically using rolling ATR volatility with trailing center.`,
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'grid_r1',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'LESS_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'DYNAMIC_GRID_LOWER',
          rightPeriod: 20,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'grid_x1',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'GREATER_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'DYNAMIC_GRID_UPPER',
          rightPeriod: 20,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 5.5,
        takeProfitType: 'PERCENT',
        takeProfitValue: 8.0,
        maxHoldingBars: 60,
      },
      sizing: {
        type: 'PERCENT_EQUITY',
        value: 35,
      },
      gridConfig: {
        enabled: true,
        gridLevels: 10,
        spacingAtrMultiplier: 0.8,
        rebalanceThresholdPercent: 1.5,
        inventoryCapPercent: 50,
        trailingCenter: true,
      },
      tags: ['Dynamic Grid', 'Market Making', 'Volatility Harvesting'],
    };

    return {
      intent: 'BACKTEST_STRATEGY',
      symbol,
      strategy: generatedStrategy,
      narrative: `Generated Dynamic Volatility-Adjusted Grid model on ${symbol} with ATR-adaptive spacing and trailing center.`,
      action: 'EXECUTE_BACKTEST',
    };
  }

  // 3. Systematic Edge Model query
  if (/edge|kelly|expectancy|t-stat|holding\s*decay|statistical\s*significance/i.test(trimmed)) {
    return {
      intent: 'SYSTEMATIC_EDGE',
      symbol,
      narrative: 'Opening Systematic Edge Model: Kelly Criterion sizing, Student t-test significance, and holding alpha decay.',
      action: 'SHOW_EDGE',
    };
  }

  // 4. Data Feed query (Dukascopy main provider, Binance crypto)
  if (/dukascopy|binance|data\s*feed|feed\s*status/i.test(trimmed)) {
    const feedTarget = /binance/i.test(trimmed) ? 'BINANCE' : 'DUKASCOPY';
    return {
      intent: 'SWITCH_FEED',
      symbol,
      source: feedTarget,
      narrative: `Connected to ${feedTarget} financial data feed provider.`,
      action: 'CONFIGURE_FEED',
    };
  }

  // 5. Statistical Arbitrage Z-Score query
  if (/z-?score|stat-?arb|mean-?reversion|ornstein/i.test(trimmed)) {
    return {
      intent: 'BACKTEST_STRATEGY',
      symbol,
      strategy: {
        id: `strat_zscore_${Date.now()}`,
        name: `${symbol} Rolling 60-Day Z-Score Stat-Arb`,
        description: `Statistical arbitrage dip filter entering when standardized price deviation falls below -1.85 sigma.`,
        assetClass: 'EQUITIES',
        direction: 'LONG',
        entryLogic: 'ALL',
        entryRules: [
          {
            id: 'r1',
            leftIndicator: 'ZSCORE',
            leftPeriod: 60,
            operator: 'LESS_THAN',
            rightType: 'VALUE',
            rightValue: -1.85,
          },
        ],
        exitLogic: 'ANY',
        exitRules: [
          {
            id: 'x1',
            leftIndicator: 'ZSCORE',
            leftPeriod: 60,
            operator: 'GREATER_THAN',
            rightType: 'VALUE',
            rightValue: 0.5,
          },
        ],
        risk: {
          stopLossType: 'PERCENT',
          stopLossValue: 5.0,
          takeProfitType: 'PERCENT',
          takeProfitValue: 9.0,
          maxHoldingBars: 40,
        },
        sizing: {
          type: 'PERCENT_EQUITY',
          value: 25,
        },
        tags: ['Z-Score', 'Counter-Trend', 'Econometrics'],
      },
      narrative: `Generated Rolling 60-Day Z-Score Statistical Arbitrage strategy on ${symbol}.`,
      action: 'EXECUTE_BACKTEST',
    };
  }

  // 6. Technical indicator inspection query
  const maMatch = trimmed.match(/(?:show|display|plot|calculate|what is).*?(\d+)[ -]?(?:day|period)?\s*(?:simple\s*)?(?:moving\s*average|sma|ema|ma)/i)
    || trimmed.match(/(\d+)[ -]?(?:day|period)?\s*(?:sma|ema|moving\s*average)/i);

  if (maMatch) {
    const period = parseInt(maMatch[1], 10);
    return {
      intent: 'SHOW_INDICATOR',
      symbol,
      indicator: {
        type: 'SMA',
        period,
        label: `${period}-Day Simple Moving Average`,
      },
      narrative: `Inspecting ${period}-day Moving Average on ${symbol}. Calculating technical series and valuations.`,
      action: 'INSPECT_INDICATOR',
    };
  }

  // 7. Monte Carlo simulation
  if (/monte\s*carlo|ruin|failure\s*prob|stochastic\s*sim/i.test(trimmed)) {
    return {
      intent: 'MONTE_CARLO',
      symbol,
      narrative: 'Initiating Monte Carlo trade resampling and ruin probability estimation.',
      action: 'RUN_MONTE_CARLO',
    };
  }

  // 8. Parameter optimization
  if (/optimi|grid\s*search|sharpe\s*maximi|tune\s*period|parameter\s*sweep/i.test(trimmed)) {
    return {
      intent: 'OPTIMIZE_PARAMETERS',
      symbol,
      narrative: 'Opening Parameter Optimizer studio for grid search Sharpe maximization.',
      action: 'LAUNCH_OPTIMIZER',
    };
  }

  // 9. Correlation matrix
  if (/correlat|covariance|diversifi|asset\s*matrix|cross\s*asset/i.test(trimmed)) {
    return {
      intent: 'CORRELATION_MATRIX',
      symbol,
      narrative: 'Opening Cross-Asset Pearson Correlation Matrix.',
      action: 'SHOW_CORRELATION',
    };
  }

  // 10. Strategy audit
  if (/audit|overfit|p-hack|significan|stress\s*test/i.test(trimmed)) {
    return {
      intent: 'AUDIT_STRATEGY',
      symbol,
      narrative: 'Running institutional econometric AI audit on active strategy.',
      action: 'EXECUTE_AUDIT',
    };
  }

  return {
    intent: 'GENERAL_QUERY',
    symbol,
    narrative: `Processed request for ${symbol}. Available models: TIBS Microstructure, Dynamic Grid, Systematic Edge, Z-Score Stat-Arb, and Multi-Feed Connectors (yfinance, alpaca, histdata).`,
    action: 'GENERAL',
  };
}
