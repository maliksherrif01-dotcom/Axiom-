/**
 * Axiom Quant AI - Quantitative Trading & Backtesting Engine Types
 */

export interface OHLCVBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type IndicatorType = 
  | 'SMA'
  | 'EMA'
  | 'SMMA'
  | 'SMMA_SMA'
  | 'RSI'
  | 'BOLLINGER_UPPER'
  | 'BOLLINGER_LOWER'
  | 'BOLLINGER_MID'
  | 'MACD'
  | 'MACD_SIGNAL'
  | 'MACD_HIST'
  | 'ATR'
  | 'ZSCORE'
  | 'ROC'
  | 'STOCH_K'
  | 'STOCH_D'
  | 'VOLUME_SMA'
  | 'PRICE_CLOSE'
  | 'TIB_IMBALANCE'
  | 'TIB_RATIO'
  | 'DYNAMIC_GRID_UPPER'
  | 'DYNAMIC_GRID_LOWER'
  | 'DYNAMIC_GRID_MID';

export type ComparisonOperator = 
  | 'GREATER_THAN'
  | 'LESS_THAN'
  | 'CROSS_OVER'
  | 'CROSS_UNDER'
  | 'EQUALS';

export interface RuleCondition {
  id: string;
  leftIndicator: IndicatorType;
  leftPeriod?: number;
  operator: ComparisonOperator;
  rightType: 'VALUE' | 'INDICATOR';
  rightValue?: number;
  rightIndicator?: IndicatorType;
  rightPeriod?: number;
}

export type StrategyDirection = 'LONG' | 'SHORT' | 'LONG_SHORT';

export type SizingType = 'PERCENT_EQUITY' | 'FIXED_CASH' | 'VOLATILITY_TARGET';

export type StopLossType = 'PERCENT' | 'ATR' | 'TRAILING_PERCENT' | 'NONE';
export type TakeProfitType = 'PERCENT' | 'ATR' | 'RISK_REWARD' | 'NONE';

export interface StrategyRiskConfig {
  stopLossType: StopLossType;
  stopLossValue: number; // e.g. 3% or 2.0x ATR
  takeProfitType: TakeProfitType;
  takeProfitValue: number; // e.g. 6% or 3.0x ATR
  maxHoldingBars?: number; // Time stop
}

export interface StrategySizingConfig {
  type: SizingType;
  value: number; // e.g. 25% of equity or $25,000
  targetVolAnnualized?: number; // for vol target e.g. 0.15 (15%)
}

export interface TradingStrategy {
  id: string;
  name: string;
  description: string;
  assetClass: 'EQUITIES' | 'CRYPTO' | 'FIXED_INCOME' | 'COMMODITIES';
  direction: StrategyDirection;
  entryLogic: 'ALL' | 'ANY'; // AND vs OR
  entryRules: RuleCondition[];
  exitLogic: 'ALL' | 'ANY';
  exitRules: RuleCondition[];
  risk: StrategyRiskConfig;
  sizing: StrategySizingConfig;
  gridConfig?: DynamicGridConfig;
  tags?: string[];
}

export interface DynamicGridConfig {
  enabled: boolean;
  gridLevels: number; // e.g. 10 levels (5 buy, 5 sell)
  spacingAtrMultiplier: number; // e.g. 0.8x ATR
  rebalanceThresholdPercent: number; // e.g. 1.5%
  inventoryCapPercent: number; // e.g. 50% max portfolio in grid
  trailingCenter: boolean;
}

export interface BacktestParameters {
  initialCapital: number;
  commissionBps: number; // Basis points (e.g. 5 = 0.05%)
  commissionFixedPerTrade: number; // e.g. $1.00
  slippageBps: number; // e.g. 2 bps = 0.02%
  benchmarkSymbol: string;
  executionTiming: 'NEXT_BAR_OPEN' | 'BAR_CLOSE';
  startDate?: string;
  endDate?: string;
}

export type ExitReason = 
  | 'EXIT_RULE'
  | 'STOP_LOSS'
  | 'TAKE_PROFIT'
  | 'TRAILING_STOP'
  | 'TIME_STOP'
  | 'END_OF_SIMULATION';

export interface Trade {
  id: string;
  entryIndex: number;
  entryDate: string;
  entryPrice: number;
  exitIndex: number;
  exitDate: string;
  exitPrice: number;
  direction: 'LONG' | 'SHORT';
  shares: number;
  entryNotional: number;
  exitNotional: number;
  pnl: number;
  pnlPercent: number;
  commissions: number;
  slippage: number;
  holdingBars: number;
  exitReason: ExitReason;
  returnRMultiple?: number;
}

export interface DailyPerformancePoint {
  date: string;
  barIndex: number;
  portfolioValue: number;
  cash: number;
  invested: number;
  dailyReturn: number;
  cumulativeReturn: number;
  drawdownPercent: number;
  highWatermark: number;
  benchmarkValue: number;
  benchmarkReturn: number;
  benchmarkCumulativeReturn: number;
  benchmarkDrawdown: number;
  activePositions: number;
}

export interface MonthlyReturn {
  year: number;
  month: number; // 0-11
  strategyReturn: number;
  benchmarkReturn: number;
}

export interface BacktestMetrics {
  initialCapital: number;
  finalCapital: number;
  totalReturnPercent: number;
  cagr: number;
  benchmarkTotalReturn: number;
  benchmarkCagr: number;
  alphaAnnualized: number;
  beta: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  informationRatio: number;
  annualizedVolatility: number;
  benchmarkVolatility: number;
  maxDrawdownPercent: number;
  maxDrawdownDollar: number;
  maxDrawdownDays: number;
  benchmarkMaxDrawdown: number;
  totalTrades: number;
  winRatePercent: number;
  winningTrades: number;
  losingTrades: number;
  profitFactor: number;
  winLossRatio: number;
  avgTradePnl: number;
  avgTradeReturnPercent: number;
  avgWinPercent: number;
  avgLossPercent: number;
  expectancyPercent: number;
  timeInMarketPercent: number;
  totalCommissions: number;
  totalSlippage: number;
  largestWinPercent: number;
  largestLossPercent: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  dailyReturnSkewness: number;
  dailyReturnKurtosis: number;
}

export interface MonteCarloConfig {
  iterations: number; // e.g. 500
  ruinDrawdownPercent: number; // e.g. 25 (%)
  returnPerturbationPercent: number; // e.g. 10 (%)
  slippageShockBps: number; // e.g. 2 (bps)
}

export interface MonteCarloPath {
  pathIndex: number;
  terminalEquity: number;
  maxDrawdown: number;
  failed: boolean;
  points: number[]; // trajectory values
}

export interface MonteCarloResult {
  config: MonteCarloConfig;
  totalPaths: number;
  failedPaths: number;
  failureProbabilityPercent: number;
  negativeReturnProbabilityPercent: number;
  medianMaxDrawdown: number;
  percentile95MaxDrawdown: number;
  percentile99MaxDrawdown: number;
  medianTerminalEquity: number;
  percentile5TerminalEquity: number;
  percentile95TerminalEquity: number;
  medianSharpe: number;
  percentile5Sharpe: number;
  maxConsecutiveLossesExpected: number;
  samplePaths: MonteCarloPath[]; // for plotting (e.g. 60 paths)
  percentileLines: {
    p5: number[];
    p50: number[];
    p95: number[];
  };
  drawdownDistribution: {
    label: string;
    count: number;
    percent: number;
  }[];
}

export interface ParameterRange {
  parameterName: string;
  label: string;
  targetRule: 'ENTRY_LEFT' | 'ENTRY_RIGHT' | 'EXIT_LEFT' | 'STOP_LOSS' | 'TAKE_PROFIT';
  ruleIndex?: number;
  min: number;
  max: number;
  step: number;
  currentValue: number;
}

export type OptimizationTargetMetric = 'SHARPE' | 'SORTINO' | 'CALMAR' | 'CAGR' | 'PROFIT_FACTOR' | 'MIN_DRAWDOWN';

export interface OptimizationResultPoint {
  param1Value: number;
  param2Value?: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  cagr: number;
  totalReturnPercent: number;
  maxDrawdownPercent: number;
  winRatePercent: number;
  profitFactor: number;
  totalTrades: number;
}

export interface ParameterOptimizationReport {
  strategyName: string;
  param1: ParameterRange;
  param2?: ParameterRange;
  targetMetric: OptimizationTargetMetric;
  totalCombinations: number;
  bestPoint: OptimizationResultPoint;
  baselinePoint: OptimizationResultPoint;
  gridResults: OptimizationResultPoint[];
  isRobustPlateau: boolean;
  overfittingRiskScore: 'LOW' | 'MODERATE' | 'HIGH';
  executionTimeMs: number;
}

export interface CorrelationMatrixData {
  symbols: string[];
  matrix: number[][]; // [i][j] correlation coefficient
  lookbackDays: number;
  startDate: string;
  endDate: string;
  assetStats: {
    symbol: string;
    annualizedReturn: number;
    annualizedVol: number;
    betaToSpy: number;
    avgCorrelation: number;
  }[];
}

export interface BacktestResult {
  strategy: TradingStrategy;
  parameters: BacktestParameters;
  symbol: string;
  datasetLength: number;
  metrics: BacktestMetrics;
  equityCurve: DailyPerformancePoint[];
  trades: Trade[];
  monthlyReturns: MonthlyReturn[];
  executionTimeMs: number;
  monteCarlo?: MonteCarloResult;
  edgeReport?: SystematicEdgeReport;
}

export interface AIAuditReport {
  executiveSummary: string;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  verdict: 'APPROVED_FOR_INCUBATION' | 'NEEDS_STRESS_TESTING' | 'OVERFITTING_RISK' | 'UNPROFITABLE';
  keyStrengths: string[];
  vulnerabilities: string[];
  overfittingAssessment: {
    deflatedSharpeEstimate: number;
    sampleSizeAdequacy: string;
    regimeBiasNote: string;
  };
  macroStressAnalysis: {
    scenario: string;
    expectedImpact: string;
  }[];
  actionableImprovements: {
    title: string;
    description: string;
    expectedImpact: string;
    suggestedRuleChange?: Partial<TradingStrategy>;
  }[];
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  strategyProposal?: TradingStrategy;
  auditReport?: AIAuditReport;
  reasoningSteps?: string[];
}

export interface SystematicEdgeReport {
  edgeIndex: number; // 0-100 overall edge score
  verdict: 'STRONG_STATISTICAL_EDGE' | 'MODERATE_EDGE' | 'MARGINAL_EDGE' | 'NO_EDGE_LUCK_BASED';
  expectancyDollar: number; // E[return] in $
  expectancyRMultiple: number; // in R multiples
  kellyOptimalFraction: number; // full Kelly %
  halfKellyFraction: number; // half Kelly %
  winPayoffRatio: number; // avgWin / avgLoss
  hypothesisTest: {
    tStatistic: number;
    pValue: number;
    degreesOfFreedom: number;
    statisticallySignificant: boolean;
    nullHypothesisRejected: boolean;
  };
  edgeDecay: {
    holdingBars: number;
    avgReturn: number;
    edgeStrength: number;
  }[];
  optimalHoldingBars: number;
  factorAttribution: {
    factor: 'TREND_MOMENTUM' | 'MEAN_REVERSION' | 'VOLATILITY_CARRY' | 'ORDER_IMBALANCE_TIBS';
    label: string;
    weightPercent: number;
    contributionBps: number;
  }[];
  deflatedEdgeScore: number;
}

export type DataFeedSource = 'AUTO' | 'DUKASCOPY' | 'BINANCE';

export interface DataFeedStatus {
  source: DataFeedSource;
  name: string;
  status: 'CONNECTED' | 'STANDBY' | 'CACHED';
  latencyMs: number;
  resolution: string;
  assetsSupported: string;
  coverageNotes: string;
}

export interface TickImbalanceBar {
  date: string;
  tickCount: number;
  signedTickImbalance: number;
  cumulativeVolume: number;
  open: number;
  high: number;
  low: number;
  close: number;
  imbalanceRatio: number;
}

export interface TIBSAnalysis {
  totalBarsFormed: number;
  avgTicksPerBar: number;
  currentImbalance: number;
  imbalanceThreshold: number;
  institutionalAccumulationAlert: boolean;
  institutionalDistributionAlert: boolean;
  imbalanceSeries: { date: string; imbalance: number; threshold: number; close: number }[];
}
