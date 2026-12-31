/**
 * AXIOM Live Quant — Deterministic, Explainable BUY / HOLD / SELL Signal Engine
 *
 * Strictly research-only directional classification:
 *  - Signal strength (0-100) is NOT probability of profit
 *  - Weights are transparent, configurable, and NOT claimed optimal unless tested out-of-sample
 *  - Forced HOLD gates enforce discipline on stale feeds, insufficient observations,
 *    excessive spread, extreme volatility, contradictory components, or failed integrity checks
 *  - Swing horizon explicitly refuses to generate signals from short tick buffers
 */

import {
  NormalizedTradeTick,
  ReconstructedBar,
  SignalClassification,
  TradingHorizon,
} from './types';
import { computeOrderFlowSummary, computeWindowRealizedVolatilityPct } from './tickAggregator';

export const SIGNAL_RULE_VERSION = 'LQI-1.0.0';

export interface SignalWeights {
  momentumShort: number;
  momentumMedium: number;
  orderFlowImbalance: number;
  trendPersistence: number;
  priceAcceleration: number;
  signalStability: number;
  reversalPenalty: number;
  marketQualityPenalty: number;
}

export interface SignalThresholds {
  buyThreshold: number; // positive composite score required for BUY
  sellThreshold: number; // negative composite score required for SELL (stored negative, e.g. -0.25)
  maxSpreadBps: number;
  minVolatilityPct: number;
  maxVolatilityPct: number;
  maxStaleMs: number;
  minObservations: number;
  contradictionSpreadThreshold: number; // forces HOLD if core components strongly disagree
}

export interface HorizonPreset {
  horizon: TradingHorizon;
  label: string;
  description: string;
  defaultIntervalLabel: string;
  costAssumptionBps: number;
  requiresHistoricalBars: boolean;
  weights: SignalWeights;
  thresholds: SignalThresholds;
}

export const HORIZON_PRESETS: Record<TradingHorizon, HorizonPreset> = {
  SCALP: {
    horizon: 'SCALP',
    label: 'Scalp',
    description: 'Short holding periods driven by short-term momentum, aggressor imbalance, spread, and rapid decay.',
    defaultIntervalLabel: '1s–15s ticks',
    costAssumptionBps: 10,
    requiresHistoricalBars: false,
    weights: {
      momentumShort: 0.28,
      momentumMedium: 0.14,
      orderFlowImbalance: 0.30,
      trendPersistence: 0.12,
      priceAcceleration: 0.08,
      signalStability: 0.08,
      reversalPenalty: 0.22,
      marketQualityPenalty: 0.25,
    },
    thresholds: {
      buyThreshold: 0.26,
      sellThreshold: -0.26,
      maxSpreadBps: 12,
      minVolatilityPct: 0.0002,
      maxVolatilityPct: 1.5,
      maxStaleMs: 15_000,
      minObservations: 30,
      contradictionSpreadThreshold: 0.65,
    },
  },
  INTRADAY: {
    horizon: 'INTRADAY',
    label: 'Intraday',
    description: 'Within-session directional structure balancing trend persistence, volatility regime, and order-flow consistency.',
    defaultIntervalLabel: '1m–15m bars',
    costAssumptionBps: 12,
    requiresHistoricalBars: true,
    weights: {
      momentumShort: 0.18,
      momentumMedium: 0.26,
      orderFlowImbalance: 0.18,
      trendPersistence: 0.24,
      priceAcceleration: 0.06,
      signalStability: 0.08,
      reversalPenalty: 0.20,
      marketQualityPenalty: 0.20,
    },
    thresholds: {
      buyThreshold: 0.24,
      sellThreshold: -0.24,
      maxSpreadBps: 20,
      minVolatilityPct: 0.005,
      maxVolatilityPct: 3.0,
      maxStaleMs: 120_000,
      minObservations: 25,
      contradictionSpreadThreshold: 0.6,
    },
  },
  SWING: {
    horizon: 'SWING',
    label: 'Swing',
    description: 'Multi-session directional bias requiring sufficient historical OHLCV bars (refuses short tick buffers).',
    defaultIntervalLabel: '1h–4h historical bars',
    costAssumptionBps: 18,
    requiresHistoricalBars: true,
    weights: {
      momentumShort: 0.10,
      momentumMedium: 0.30,
      orderFlowImbalance: 0.08,
      trendPersistence: 0.34,
      priceAcceleration: 0.04,
      signalStability: 0.14,
      reversalPenalty: 0.24,
      marketQualityPenalty: 0.15,
    },
    thresholds: {
      buyThreshold: 0.28,
      sellThreshold: -0.28,
      maxSpreadBps: 35,
      minVolatilityPct: 0.05,
      maxVolatilityPct: 6.0,
      maxStaleMs: 3_600_000,
      minObservations: 60,
      contradictionSpreadThreshold: 0.55,
    },
  },
};

export interface SignalComponents {
  momentumShort: number; // [-1, 1]
  momentumMedium: number; // [-1, 1]
  orderFlowImbalance: number; // [-1, 1]
  realizedVolatility: number; // raw %
  volatilityScore: number; // [0, 1] quality indicator
  trendPersistence: number; // [-1, 1]
  priceAcceleration: number; // [-1, 1]
  reversalEvidence: number; // [0, 1] penalty
  liquiditySpreadPenalty: number; // [0, 1] penalty
  signalStability: number; // [-1, 1]
}

export interface SignalEvaluationInput {
  datasetKey: string;
  instrument: string;
  marketType: 'SPOT' | 'FUTURES';
  horizon: TradingHorizon;
  ticks?: NormalizedTradeTick[];
  historicalBars?: ReconstructedBar[]; // e.g., 1m/5m/1h REST klines for Intraday/Swing
  spreadBps: number | null;
  lastEventTimestampMs: number | null;
  nowMs?: number;
  integrityOk: boolean;
  priorClassifications?: SignalClassification[];
  weightsOverride?: Partial<SignalWeights>;
  thresholdsOverride?: Partial<SignalThresholds>;
}

export interface SignalResult {
  datasetKey: string;
  instrument: string;
  marketType: 'SPOT' | 'FUTURES';
  horizon: TradingHorizon;
  classification: SignalClassification;
  rawDirectionBeforeGates: SignalClassification;
  compositeScore: number; // [-1, 1]
  signalStrength: number; // 0..100 (NOT probability of profit)
  strengthDisclaimer: string;
  observationCount: number;
  observationSource: 'LIVE_TICKS' | 'HISTORICAL_BARS';
  referencePrice: number;
  spreadBps: number | null;
  volatilityPct: number | null;
  volatilityRegime: 'LOW' | 'NORMAL' | 'HIGH' | 'EXTREME' | 'UNKNOWN';
  signalAgeMs: number | null;
  evaluatedAtMs: number;
  forcedHoldReason: string | null;
  components: SignalComponents;
  contributions: Record<string, number>;
  weights: SignalWeights;
  thresholds: SignalThresholds;
  reasons: string[];
  ruleVersion: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(min, Math.min(max, value));
}

function tanhNorm(value: number, scale: number): number {
  if (!Number.isFinite(value) || scale <= 0) return 0;
  return Math.tanh(value / scale);
}

function computeEfficiencyRatio(prices: number[]): number {
  if (prices.length < 3) return 0;
  const netMove = prices[prices.length - 1] - prices[0];
  let pathLen = 0;
  for (let i = 1; i < prices.length; i++) {
    pathLen += Math.abs(prices[i] - prices[i - 1]);
  }
  if (pathLen <= 0) return 0;
  return clamp(netMove / pathLen, -1, 1); // signed Kaufman efficiency ratio
}

export function evaluateQuantSignal(input: SignalEvaluationInput): SignalResult {
  const preset = HORIZON_PRESETS[input.horizon];
  const nowMs = input.nowMs ?? Date.now();
  const weights: SignalWeights = { ...preset.weights, ...(input.weightsOverride || {}) };
  const thresholds: SignalThresholds = { ...preset.thresholds, ...(input.thresholdsOverride || {}) };

  const useBars =
    (input.horizon === 'SWING' || (input.horizon === 'INTRADAY' && (input.historicalBars?.length || 0) >= 20)) &&
    Array.isArray(input.historicalBars);

  const ticks = input.ticks || [];
  const bars = input.historicalBars || [];

  const prices = useBars ? bars.map((b) => b.close) : ticks.map((t) => t.price);
  const observationCount = prices.length;
  const observationSource: 'LIVE_TICKS' | 'HISTORICAL_BARS' = useBars ? 'HISTORICAL_BARS' : 'LIVE_TICKS';
  const referencePrice = prices.length > 0 ? prices[prices.length - 1] : 0;

  const dataLastMs = useBars
    ? (bars.length > 0 ? bars[bars.length - 1].bucketEndMs : null)
    : (ticks.length > 0 ? ticks[ticks.length - 1].exchangeTimestamp : null);
  const lastEventMs =
    dataLastMs !== null && input.lastEventTimestampMs !== null && input.lastEventTimestampMs > 0
      ? Math.min(dataLastMs, input.lastEventTimestampMs)
      : dataLastMs ?? input.lastEventTimestampMs;

  const signalAgeMs = lastEventMs !== null && lastEventMs > 0 ? Math.max(0, nowMs - lastEventMs) : null;

  // Component defaults
  const zeroComponents: SignalComponents = {
    momentumShort: 0,
    momentumMedium: 0,
    orderFlowImbalance: 0,
    realizedVolatility: 0,
    volatilityScore: 0,
    trendPersistence: 0,
    priceAcceleration: 0,
    reversalEvidence: 0,
    liquiditySpreadPenalty: 0,
    signalStability: 0,
  };

  // --- Forced HOLD Safety Gates ---
  const buildHold = (reason: string, volPct: number | null = null, comps = zeroComponents): SignalResult => ({
    datasetKey: input.datasetKey,
    instrument: input.instrument,
    marketType: input.marketType,
    horizon: input.horizon,
    classification: 'HOLD',
    rawDirectionBeforeGates: 'HOLD',
    compositeScore: 0,
    signalStrength: 0,
    strengthDisclaimer: 'Research direction score (0-100). Not probability of profit or out-of-sample calibrated confidence.',
    observationCount,
    observationSource,
    referencePrice,
    spreadBps: input.spreadBps,
    volatilityPct: volPct,
    volatilityRegime: volPct === null ? 'UNKNOWN' : volPct > thresholds.maxVolatilityPct ? 'EXTREME' : volPct < thresholds.minVolatilityPct ? 'LOW' : 'NORMAL',
    signalAgeMs,
    evaluatedAtMs: nowMs,
    forcedHoldReason: reason,
    components: comps,
    contributions: {},
    weights,
    thresholds,
    reasons: [reason],
    ruleVersion: SIGNAL_RULE_VERSION,
  });

  if (!input.integrityOk) {
    return buildHold('Data integrity check failed — forced HOLD until feed consistency is restored.');
  }

  if (input.horizon === 'SWING' && (!input.historicalBars || input.historicalBars.length < thresholds.minObservations)) {
    return buildHold(
      `Swing analysis requires at least ${thresholds.minObservations} historical bars (got ${input.historicalBars?.length || 0}). Short tick buffers cannot substitute for multi-session history.`
    );
  }

  if (observationCount < thresholds.minObservations) {
    return buildHold(
      `Insufficient observations for ${preset.label} horizon (${observationCount}/${thresholds.minObservations} required).`
    );
  }

  if (signalAgeMs === null || signalAgeMs > thresholds.maxStaleMs) {
    const ageLabel = signalAgeMs === null ? 'unknown' : `${Math.round(signalAgeMs / 1000)}s`;
    return buildHold(
      `Market feed is stale (last event age: ${ageLabel}, limit: ${Math.round(thresholds.maxStaleMs / 1000)}s) — forced HOLD.`
    );
  }

  // --- Calculate Realized Volatility & Core Components ---
  const volPct = computeWindowRealizedVolatilityPct(prices.slice(-80)) ?? 0;
  const volScale = Math.max(volPct / 100, input.horizon === 'SCALP' ? 0.00015 : input.horizon === 'INTRADAY' ? 0.001 : 0.005);

  const shortLen = Math.max(5, Math.floor(Math.min(prices.length, input.horizon === 'SCALP' ? 20 : 12)));
  const medLen = Math.max(shortLen + 2, Math.floor(Math.min(prices.length, input.horizon === 'SCALP' ? 80 : 36)));

  const shortBase = prices[prices.length - shortLen];
  const medBase = prices[prices.length - medLen];
  const lastPrice = prices[prices.length - 1];

  const retShort = shortBase > 0 ? (lastPrice - shortBase) / shortBase : 0;
  const retMed = medBase > 0 ? (lastPrice - medBase) / medBase : 0;

  const momentumShort = tanhNorm(retShort, volScale * 1.5);
  const momentumMedium = tanhNorm(retMed, volScale * 2.5);

  // Order-flow imbalance from actual aggressor-side volumes
  let orderFlowImbalance = 0;
  if (useBars) {
    const recentBars = bars.slice(-20);
    let buyV = 0;
    let sellV = 0;
    for (const b of recentBars) {
      buyV += b.buyVolume;
      sellV += b.sellVolume;
    }
    const tot = buyV + sellV;
    orderFlowImbalance = tot > 0 ? clamp((buyV - sellV) / tot, -1, 1) : 0;
  } else {
    const flow = computeOrderFlowSummary(ticks.slice(-120));
    orderFlowImbalance = clamp(flow.imbalanceRatio, -1, 1);
  }

  // Trend persistence via signed Kaufman efficiency ratio
  const trendPersistence = computeEfficiencyRatio(prices.slice(-medLen));

  // Price acceleration = short momentum relative to medium momentum
  const priceAcceleration = clamp(momentumShort - momentumMedium * 0.85, -1, 1);

  // Reversal evidence: extreme short stretch against recent high/low or divergence with order flow
  const recentSlice = prices.slice(-medLen);
  const hi = Math.max(...recentSlice);
  const lo = Math.min(...recentSlice);
  const rangePos = hi > lo ? (lastPrice - lo) / (hi - lo) : 0.5;
  const overextended =
    (momentumShort > 0.55 && rangePos > 0.92 && orderFlowImbalance < 0.05) ||
    (momentumShort < -0.55 && rangePos < 0.08 && orderFlowImbalance > -0.05);
  const momentumOrderFlowDivergence = Math.abs(momentumShort - orderFlowImbalance) > 0.85 ? 0.45 : 0;
  const reversalEvidence = clamp((overextended ? 0.5 : 0) + momentumOrderFlowDivergence, 0, 1);

  // Liquidity / spread penalty
  const spreadBps = input.spreadBps;
  const liquiditySpreadPenalty =
    spreadBps !== null && spreadBps > 0
      ? clamp(spreadBps / thresholds.maxSpreadBps, 0, 1.5)
      : 0.1;

  // Signal stability over prior classifications
  let signalStability = 0;
  const priors = (input.priorClassifications || []).slice(-5);
  if (priors.length > 0) {
    const numeric = priors.map((c) => (c === 'BUY' ? 1 : c === 'SELL' ? -1 : 0));
    signalStability = clamp(numeric.reduce<number>((s, v) => s + v, 0) / numeric.length, -1, 1);
  }

  // Volatility regime classification
  let volatilityRegime: SignalResult['volatilityRegime'] = 'NORMAL';
  if (volPct > thresholds.maxVolatilityPct) volatilityRegime = 'EXTREME';
  else if (volPct > thresholds.maxVolatilityPct * 0.65) volatilityRegime = 'HIGH';
  else if (volPct < thresholds.minVolatilityPct) volatilityRegime = 'LOW';

  const volatilityScore =
    volatilityRegime === 'NORMAL' ? 1 : volatilityRegime === 'HIGH' ? 0.6 : volatilityRegime === 'LOW' ? 0.35 : 0;

  const components: SignalComponents = {
    momentumShort: Number(momentumShort.toFixed(4)),
    momentumMedium: Number(momentumMedium.toFixed(4)),
    orderFlowImbalance: Number(orderFlowImbalance.toFixed(4)),
    realizedVolatility: Number(volPct.toFixed(5)),
    volatilityScore,
    trendPersistence: Number(trendPersistence.toFixed(4)),
    priceAcceleration: Number(priceAcceleration.toFixed(4)),
    reversalEvidence: Number(reversalEvidence.toFixed(4)),
    liquiditySpreadPenalty: Number(clamp(liquiditySpreadPenalty, 0, 1).toFixed(4)),
    signalStability: Number(signalStability.toFixed(4)),
  };

  // Weighted composite formula
  const cMomS = weights.momentumShort * components.momentumShort;
  const cMomM = weights.momentumMedium * components.momentumMedium;
  const cOfi = weights.orderFlowImbalance * components.orderFlowImbalance;
  const cTrend = weights.trendPersistence * components.trendPersistence;
  const cAccel = weights.priceAcceleration * components.priceAcceleration;
  const cStab = weights.signalStability * components.signalStability;
  const pRev = weights.reversalPenalty * components.reversalEvidence;
  const pMq = weights.marketQualityPenalty * components.liquiditySpreadPenalty;

  const directionalMagnitude = cMomS + cMomM + cOfi + cTrend + cAccel + cStab;
  const directionSign = directionalMagnitude >= 0 ? 1 : -1;
  // Penalties dampen conviction toward zero without flipping BUY into SELL artificially
  const damped =
    directionSign * Math.max(0, Math.abs(directionalMagnitude) - (pRev + pMq));
  const compositeScore = Number(clamp(damped, -1, 1).toFixed(4));

  const contributions: Record<string, number> = {
    momentumShort: Number(cMomS.toFixed(4)),
    momentumMedium: Number(cMomM.toFixed(4)),
    orderFlowImbalance: Number(cOfi.toFixed(4)),
    trendPersistence: Number(cTrend.toFixed(4)),
    priceAcceleration: Number(cAccel.toFixed(4)),
    signalStability: Number(cStab.toFixed(4)),
    reversalPenalty: Number((-pRev).toFixed(4)),
    marketQualityPenalty: Number((-pMq).toFixed(4)),
  };

  const rawDirectionBeforeGates: SignalClassification =
    compositeScore >= thresholds.buyThreshold
      ? 'BUY'
      : compositeScore <= thresholds.sellThreshold
      ? 'SELL'
      : 'HOLD';

  // Post-score HOLD safety gates
  const reasons: string[] = [];
  let forcedHoldReason: string | null = null;

  if (spreadBps !== null && spreadBps > thresholds.maxSpreadBps) {
    forcedHoldReason = `Spread ${spreadBps.toFixed(2)} bps exceeds ${thresholds.maxSpreadBps} bps limit — forced HOLD.`;
  } else if (volPct > thresholds.maxVolatilityPct) {
    forcedHoldReason = `Realized volatility ${volPct.toFixed(4)}% exceeds max ${thresholds.maxVolatilityPct}% — forced HOLD.`;
  } else if (volPct < thresholds.minVolatilityPct) {
    forcedHoldReason = `Realized volatility ${volPct.toFixed(4)}% is below min ${thresholds.minVolatilityPct}% (flat/inactive market) — forced HOLD.`;
  } else if (
    Math.abs(components.momentumShort - components.orderFlowImbalance) >= thresholds.contradictionSpreadThreshold &&
    Math.sign(components.momentumShort) !== Math.sign(components.orderFlowImbalance) &&
    Math.abs(components.momentumShort) > 0.25 &&
    Math.abs(components.orderFlowImbalance) > 0.25
  ) {
    forcedHoldReason = `Material component contradiction: short momentum (${components.momentumShort.toFixed(2)}) opposes aggressor order-flow (${components.orderFlowImbalance.toFixed(2)}) — forced HOLD.`;
  }

  const classification: SignalClassification = forcedHoldReason ? 'HOLD' : rawDirectionBeforeGates;

  // Signal strength 0-100 scaled relative to thresholds (NOT probability of profit)
  const signalStrength = Math.round(clamp(Math.abs(compositeScore) * 100, 0, 100));

  if (forcedHoldReason) {
    reasons.push(forcedHoldReason);
  } else if (classification === 'BUY') {
    reasons.push(
      `Composite score ${compositeScore.toFixed(3)} exceeds BUY threshold (${thresholds.buyThreshold.toFixed(2)}).`
    );
  } else if (classification === 'SELL') {
    reasons.push(
      `Composite score ${compositeScore.toFixed(3)} is below SELL threshold (${thresholds.sellThreshold.toFixed(2)}).`
    );
  } else {
    reasons.push(
      `Composite score ${compositeScore.toFixed(3)} remains within neutral HOLD band [${thresholds.sellThreshold.toFixed(2)}, ${thresholds.buyThreshold.toFixed(2)}].`
    );
  }
  reasons.push(
    `Short/med momentum: ${components.momentumShort.toFixed(2)} / ${components.momentumMedium.toFixed(2)} · Aggressor imbalance: ${components.orderFlowImbalance.toFixed(2)} · Trend persistence: ${components.trendPersistence.toFixed(2)}.`
  );
  if (components.reversalEvidence > 0.1) {
    reasons.push(`Reversal penalty applied (-${pRev.toFixed(3)}) due to overextension or flow divergence.`);
  }
  if (spreadBps !== null) {
    reasons.push(`Live spread ${spreadBps.toFixed(2)} bps applied market-quality penalty (-${pMq.toFixed(3)}).`);
  }

  return {
    datasetKey: input.datasetKey,
    instrument: input.instrument,
    marketType: input.marketType,
    horizon: input.horizon,
    classification,
    rawDirectionBeforeGates,
    compositeScore,
    signalStrength,
    strengthDisclaimer: 'Research direction score (0-100). Not probability of profit or out-of-sample calibrated confidence.',
    observationCount,
    observationSource,
    referencePrice,
    spreadBps,
    volatilityPct: components.realizedVolatility,
    volatilityRegime,
    signalAgeMs,
    evaluatedAtMs: nowMs,
    forcedHoldReason,
    components,
    contributions,
    weights,
    thresholds,
    reasons,
    ruleVersion: SIGNAL_RULE_VERSION,
  };
}
