/**
 * Axiom Quant AI - Market Structure, Liquidity & Positioning Reconstruction Engine Types
 * Rigorous mathematical definitions for supply/demand zones, liquidity concentrations,
 * trader positioning distributions, event studies, and position-exit inversion models.
 */

export type ZoneType = 'SUPPLY' | 'DEMAND' | 'LIQUIDITY_POOL';

export type ZoneStatus = 'ACTIVE' | 'TESTED' | 'WEAKENED' | 'INVALIDATED' | 'ABSORBED';

export interface SupplyDemandZone {
  id: string;
  type: 'SUPPLY' | 'DEMAND';
  upperPrice: number;
  lowerPrice: number;
  midPrice: number;
  widthAtr: number;
  formationBarIndex: number;
  formationDate: string;
  displacementReturn: number;
  displacementSpeed: number; // |dP| / dt normalized by ATR
  precedingVolume: number;
  relativeVolume: number; // Volume / 20-period SMA
  aggressorImbalance: number; // [-1.0 sell aggression, +1.0 buy aggression]
  rejectionWickRatio: number; // wick size relative to bar range
  status: ZoneStatus;
  touchCount: number;
  wearFactor: number; // 1.0 (fresh) down to 0.1 (exhausted): exp(-0.35 * n)
  lastInteractionDate?: string;
  absorptionDetected: boolean;
}

export type LiquidityPoolType =
  | 'EQUAL_HIGHS'
  | 'EQUAL_LOWS'
  | 'PREVIOUS_DAY_HIGH'
  | 'PREVIOUS_DAY_LOW'
  | 'SESSION_HIGH'
  | 'SESSION_LOW'
  | 'SWING_CLUSTER'
  | 'CONSOLIDATION_BOUNDARY';

export interface LiquidityPool {
  id: string;
  type: LiquidityPoolType;
  price: number;
  toleranceWindow: number; // e.g. 0.12 * ATR
  clusterCount: number; // number of swing points forming this level
  formationDate: string;
  sessionTag: 'ASIA' | 'LONDON' | 'NY_AM' | 'NY_PM' | 'GLOBAL';
  estimatedDensityKde: number; // Kernel density estimation height
  isSwept: boolean;
  sweepDate?: string;
  sweepPenetrationAtr?: number;
}

export interface StopLossCluster {
  priceLevel: number;
  atrDistance: number; // e.g. 0.5, 1.0, 1.5, 2.0 ATR
  estimatedStopVolume: number; // estimated stop density
  participantType: 'RETAIL_BREAKOUT_STOPS' | 'SWING_PROTECTION_STOPS' | 'SYSTEMATIC_CTA_STOPS' | 'LEVERAGED_LIQUIDATIONS';
  side: 'BUY_STOPS' | 'SELL_STOPS';
  densityWeight: number; // normalized 0.0 - 1.0
}

export interface TraderPositioningDistribution {
  symbol: string;
  currentPrice: number;
  estimatedLongExposure: number; // percentage (e.g. 58%)
  estimatedShortExposure: number; // percentage (e.g. 42%)
  longBreakoutAverageEntry: number;
  shortBreakoutAverageEntry: number;
  stopLossClusters: StopLossCluster[];
  liquidationVulnerabilityUpper: number;
  liquidationVulnerabilityLower: number;
  densityKdeCurve: { price: number; density: number; type: 'LONG_STOPS' | 'SHORT_STOPS' | 'NORMAL' }[];
}

export type InteractionOutcome =
  | 'REVERSAL'
  | 'CONTINUATION_CASCADE'
  | 'CONSOLIDATION_ABSORPTION'
  | 'INVALIDATION';

export interface ZoneInteractionEvent {
  id: string;
  zoneId: string;
  zoneType: ZoneType;
  upperBoundary: number;
  lowerBoundary: number;
  formationDate: string;
  eventDate: string;
  eventBarIndex: number;
  priceBeforeInteraction: number;
  priceAtInteraction: number;
  penetrationDepthDollar: number;
  penetrationDepthAtr: number;
  activityVolumeRatio: number;
  bidAskImbalance: number;
  spreadBps: number;
  volatilityRegime: 'LOW_VOL' | 'NORMAL_VOL' | 'HIGH_VOL_SHOCK';
  marketSession: 'ASIA' | 'LONDON' | 'NY_AM' | 'NY_PM';
  reactionReturn1Bar: number;
  reactionReturn5Bars: number;
  reactionReturn15Bars: number;
  reactionReturn30Bars: number;
  maxFavourableExcursion: number; // MFE %
  maxAdverseExcursion: number; // MAE %
  outcome: InteractionOutcome;
  absorptionDetected: boolean;
}

export interface StatisticalResearchReport {
  totalEventsSampled: number;
  pReversalGivenSweep: number; // e.g. 0.62 (62%)
  pContinuationGivenSweep: number; // e.g. 0.38 (38%)
  pAbsorptionGivenHighVolume: number; // e.g. 0.71 (71%)
  averageMfePercent: number;
  averageMaePercent: number;
  meanForwardReturn5Bar: number;
  meanForwardReturn15Bar: number;
  meanForwardReturn30Bar: number;
  forwardReturnsDistribution: {
    horizonBars: 1 | 5 | 15 | 30;
    meanReturn: number;
    medianReturn: number;
    stdDev: number;
    skewness: number;
    tStat: number;
    pValue: number;
    isSignificant: boolean;
    bootstrapCi95: [number, number];
  }[];
  regimeProbabilities: {
    lowVol: { pReversal: number; pContinuation: number; sampleSize: number };
    normalVol: { pReversal: number; pContinuation: number; sampleSize: number };
    highVol: { pReversal: number; pContinuation: number; sampleSize: number };
  };
  sessionProbabilities: {
    asia: { pReversal: number; sampleSize: number };
    london: { pReversal: number; sampleSize: number };
    ny: { pReversal: number; sampleSize: number };
  };
}

export interface InversionModelPerformance {
  modelType: 'MODEL_A_CONTRARIAN_ABSORPTION' | 'MODEL_B_FORCED_EXIT_CONTINUATION' | 'MODEL_C_CONFIRMED_RETEST' | 'BENCHMARK_RANDOM' | 'BENCHMARK_BREAKOUT';
  name: string;
  description: string;
  totalTrades: number;
  winRatePercent: number;
  profitFactor: number;
  sharpeRatio: number;
  sortinoRatio: number;
  cagr: number;
  totalReturnPercent: number;
  maxDrawdownPercent: number;
  expectancyRMultiple: number;
  inSampleSharpe: number; // 60% chronological split
  outOfSampleSharpe: number; // 40% chronological split
  outOfSampleReturnPercent: number;
  walkForwardEfficiency: number; // OOS Sharpe / IS Sharpe
}

export interface MarketStructureEngineResult {
  symbol: string;
  datasetBarsCount: number;
  supplyDemandZones: SupplyDemandZone[];
  liquidityPools: LiquidityPool[];
  positioning: TraderPositioningDistribution;
  eventsDatabase: ZoneInteractionEvent[];
  statisticalReport: StatisticalResearchReport;
  modelPerformances: InversionModelPerformance[];
  timestamp: string;
}
