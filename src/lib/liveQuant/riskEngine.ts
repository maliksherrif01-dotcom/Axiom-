/**
 * AXIOM Live Quant — Capital-Aware Risk Management & Portfolio Governance Engine
 *
 * Strict separation of Signal Engine vs Risk Engine:
 *  - Signal strength NEVER increases risk percentage or leverage allowance.
 *  - Enforces exact exchange quantity step sizes, contract multipliers, and max leverage.
 *  - Server-side authoritative validation blocks APPROVED whenever any limit is breached.
 *  - Research-only: zero order execution.
 */

import { ExchangeId, LiveInstrument, MarketType, TradingHorizon, getInstrumentSpec } from './types';

export interface RiskCalculationInput {
  exchange?: ExchangeId;
  marketType: MarketType;
  instrument: LiveInstrument;
  horizon: TradingHorizon;
  accountCapital: number;
  accountCurrency?: string;
  riskPercent: number; // e.g. 1 means 1%
  maxPermittedLeverage: number;
  actualAvailableLeverage: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice?: number | null;
  roundTripFeePct?: number; // e.g. 0.10 means 0.10% (10 bps)
  estimatedSlippagePct?: number; // e.g. 0.04 means 0.04% (4 bps)
  fundingCostPct?: number; // e.g. 0.02 means 0.02% for futures hold period
  // Optional weak-signal filter ONLY (never increases risk budget for strong signals!)
  signalStrength?: number | null;
  rejectWeakSignals?: boolean;
  minSignalStrength?: number;
}

export interface RiskCalculationResult {
  valid: boolean;
  validationErrors: string[];
  instrument: LiveInstrument;
  marketType: MarketType;
  horizon: TradingHorizon;
  accountCurrency: string;
  accountCapital: number;
  riskPercent: number;
  riskBudget: number;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number | null;
  direction: 'LONG' | 'SHORT';
  priceRiskPerUnit: number;
  roundTripCostPct: number;
  costPerUnit: number;
  totalRiskPerUnit: number;
  rawRiskQuantity: number;
  rawLeverageQuantity: number;
  limitingFactor: 'RISK_BUDGET' | 'LEVERAGE_CAP' | 'NONE';
  finalQuantity: number;
  contractMultiplier: number;
  notional: number;
  leverageUsed: number;
  requiredMargin: number;
  effectiveLeverage: number;
  stopLossExposure: number;
  estimatedTransactionCosts: number;
  remainingCapitalAfterMargin: number;
  rewardToRiskRatio: number | null;
  estimatedLiquidationPrice: number | null;
  warnings: string[];
  disclaimers: string[];
}

export interface PortfolioPosition {
  id: string;
  instrument: string;
  marketType: MarketType;
  side: 'LONG' | 'SHORT';
  notional: number;
  marginUsed: number;
  stopLossExposure: number;
  correlatedGroup: string;
}

export interface PortfolioGovernanceConfig {
  accountCapital: number;
  maxRiskPerPositionPct: number;
  maxPortfolioLeverage: number;
  maxTotalNotional: number;
  maxMarginUtilizationPct: number;
  maxAggregateStopLossPct: number;
  maxInstrumentConcentrationPct: number;
  dailyLossLimitPct: number;
  maxDrawdownThresholdPct: number;
  consecutiveLossWarningCount: number;
  currentDailyLossPct: number;
  currentDrawdownPct: number;
  currentConsecutiveLosses: number;
}

export const DEFAULT_GOVERNANCE_CONFIG: PortfolioGovernanceConfig = {
  accountCapital: 10000,
  maxRiskPerPositionPct: 2.0,
  maxPortfolioLeverage: 5.0,
  maxTotalNotional: 50000,
  maxMarginUtilizationPct: 60,
  maxAggregateStopLossPct: 6.0,
  maxInstrumentConcentrationPct: 60,
  dailyLossLimitPct: 3.0,
  maxDrawdownThresholdPct: 10.0,
  consecutiveLossWarningCount: 3,
  currentDailyLossPct: 0,
  currentDrawdownPct: 0,
  currentConsecutiveLosses: 0,
};

export interface GovernanceEvaluation {
  status: 'APPROVED' | 'BLOCKED';
  totalOpenNotional: number;
  totalMarginUsed: number;
  marginUtilizationPct: number;
  availableCapital: number;
  aggregateStopLossExposure: number;
  aggregateStopLossPct: number;
  portfolioLeverage: number;
  instrumentConcentrationPct: number;
  breaches: string[];
  warnings: string[];
}

function floorToStep(value: number, step: number, decimals: number): number {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(step) || step <= 0) return 0;
  const floored = Math.floor((value + 1e-12) / step) * step;
  return Number(floored.toFixed(decimals));
}

export function calculateCapitalAwareRisk(input: RiskCalculationInput): RiskCalculationResult {
  const exchange = input.exchange || 'BINANCE';
  const spec = getInstrumentSpec(exchange, input.marketType, input.instrument);
  const currency = input.accountCurrency || spec.quoteAsset || 'USDT';

  const validationErrors: string[] = [];
  const warnings: string[] = [];

  const capital = Number(input.accountCapital);
  const riskPct = Number(input.riskPercent);
  const maxPermLev = Number(input.maxPermittedLeverage);
  const availLev = Number(input.actualAvailableLeverage);
  const entry = Number(input.entryPrice);
  const stop = Number(input.stopPrice);
  const target =
    input.targetPrice !== undefined && input.targetPrice !== null && String(input.targetPrice) !== ''
      ? Number(input.targetPrice)
      : null;

  const feePct = Number.isFinite(Number(input.roundTripFeePct))
    ? Math.max(0, Number(input.roundTripFeePct))
    : (spec.defaultTakerFeeBps * 2) / 100;
  const slippagePct = Number.isFinite(Number(input.estimatedSlippagePct))
    ? Math.max(0, Number(input.estimatedSlippagePct))
    : 0.04;
  const fundingPct = spec.hasFundingRate && Number.isFinite(Number(input.fundingCostPct))
    ? Math.max(0, Number(input.fundingCostPct))
    : 0;

  if (!Number.isFinite(capital) || capital <= 0) {
    validationErrors.push('Account capital must be strictly positive.');
  }
  if (!Number.isFinite(riskPct) || riskPct <= 0 || riskPct > 100) {
    validationErrors.push('Risk percentage per position must be between 0% (exclusive) and 100%.');
  }
  if (!Number.isFinite(maxPermLev) || maxPermLev < 1) {
    validationErrors.push('Maximum permitted leverage must be at least 1x.');
  }
  if (!Number.isFinite(availLev) || availLev < 1) {
    validationErrors.push('Actual available leverage must be at least 1x.');
  }
  if (!Number.isFinite(entry) || entry <= 0) {
    validationErrors.push('Entry price must be strictly positive.');
  }
  if (!Number.isFinite(stop) || stop <= 0) {
    validationErrors.push('Stop-loss price must be strictly positive.');
  }
  if (Number.isFinite(entry) && Number.isFinite(stop) && Math.abs(entry - stop) <= 0) {
    validationErrors.push('Invalid stop distance: stop-loss price cannot equal entry price.');
  }

  const direction: 'LONG' | 'SHORT' = stop < entry ? 'LONG' : 'SHORT';

  if (target !== null) {
    if (!Number.isFinite(target) || target <= 0) {
      validationErrors.push('Target price must be strictly positive when specified.');
    } else if (direction === 'LONG' && target <= entry) {
      validationErrors.push('For a LONG setup (stop < entry), target price must be above entry.');
    } else if (direction === 'SHORT' && target >= entry) {
      validationErrors.push('For a SHORT setup (stop > entry), target price must be below entry.');
    }
  }

  // Optional weak-signal gate ONLY (never increases risk budget!)
  if (
    input.rejectWeakSignals &&
    typeof input.signalStrength === 'number' &&
    Number.isFinite(input.minSignalStrength) &&
    input.signalStrength < Number(input.minSignalStrength)
  ) {
    validationErrors.push(
      `Signal strength (${input.signalStrength}) is below minimum configured filter (${input.minSignalStrength}). Note: higher strength never increases risk budget.`
    );
  }

  const disclaimers = [
    'Initial margin is collateral reserved — NOT your maximum possible loss.',
    'Leverage never reduces price risk; stop orders do not guarantee fill price during gaps or rapid volatility.',
    'Signal strength is strictly separated from risk budgeting and cannot raise allowed risk.',
  ];
  if (spec.hasFundingRate) {
    disclaimers.push('USD-M Futures carry ongoing funding-rate charges and liquidation risk before stop fill if over-leveraged.');
  }

  if (validationErrors.length > 0) {
    return {
      valid: false,
      validationErrors,
      instrument: input.instrument,
      marketType: input.marketType,
      horizon: input.horizon,
      accountCurrency: currency,
      accountCapital: Number.isFinite(capital) ? capital : 0,
      riskPercent: Number.isFinite(riskPct) ? riskPct : 0,
      riskBudget: 0,
      entryPrice: Number.isFinite(entry) ? entry : 0,
      stopPrice: Number.isFinite(stop) ? stop : 0,
      targetPrice: target,
      direction,
      priceRiskPerUnit: 0,
      roundTripCostPct: 0,
      costPerUnit: 0,
      totalRiskPerUnit: 0,
      rawRiskQuantity: 0,
      rawLeverageQuantity: 0,
      limitingFactor: 'NONE',
      finalQuantity: 0,
      contractMultiplier: spec.contractMultiplier,
      notional: 0,
      leverageUsed: 1,
      requiredMargin: 0,
      effectiveLeverage: 0,
      stopLossExposure: 0,
      estimatedTransactionCosts: 0,
      remainingCapitalAfterMargin: Number.isFinite(capital) ? capital : 0,
      rewardToRiskRatio: null,
      estimatedLiquidationPrice: null,
      warnings,
      disclaimers,
    };
  }

  // Enforce exchange ceiling on permitted & available leverage
  const effectiveMaxLeverage = Math.min(maxPermLev, availLev, spec.maxExchangeLeverage);
  if (maxPermLev > spec.maxExchangeLeverage) {
    warnings.push(
      `Permitted leverage ${maxPermLev}x capped at ${spec.displayName} exchange limit (${spec.maxExchangeLeverage}x).`
    );
  }
  if (input.marketType === 'SPOT' && (maxPermLev > 1 || availLev > 1)) {
    warnings.push('Binance Spot operates unleveraged (1x). Leverage inputs capped to 1x.');
  }

  // Core prompt equations
  const riskBudget = capital * (riskPct / 100);
  const priceRiskPerUnit = Math.abs(entry - stop);
  const roundTripCostPct = feePct + slippagePct + fundingPct;
  const costPerUnit = entry * (roundTripCostPct / 100);
  const totalRiskPerUnit = priceRiskPerUnit + costPerUnit;

  const rawRiskQuantity = riskBudget / totalRiskPerUnit;
  const rawLeverageQuantity = (capital * effectiveMaxLeverage) / entry;
  const limitingFactor: RiskCalculationResult['limitingFactor'] =
    rawLeverageQuantity < rawRiskQuantity ? 'LEVERAGE_CAP' : 'RISK_BUDGET';

  const rawFinalUnits = Math.min(rawRiskQuantity, rawLeverageQuantity) / spec.contractMultiplier;
  const finalQuantity = floorToStep(rawFinalUnits, spec.qtyStepSize, spec.qtyDecimals);

  const notional = finalQuantity * spec.contractMultiplier * entry;
  const leverageUsed = effectiveMaxLeverage;
  const requiredMargin = notional / leverageUsed;
  const effectiveLeverage = notional / capital;
  const stopLossExposure = finalQuantity * spec.contractMultiplier * totalRiskPerUnit;
  const estimatedTransactionCosts = finalQuantity * spec.contractMultiplier * costPerUnit;
  const remainingCapitalAfterMargin = capital - requiredMargin;

  let rewardToRiskRatio: number | null = null;
  if (target !== null) {
    const netRewardPerUnit = Math.abs(target - entry) - costPerUnit;
    rewardToRiskRatio = totalRiskPerUnit > 0 ? netRewardPerUnit / totalRiskPerUnit : null;
  }

  // Simplified isolated-margin liquidation estimate for futures only (maintenance margin ~0.5%)
  let estimatedLiquidationPrice: number | null = null;
  if (spec.hasFundingRate && leverageUsed > 1) {
    const maintMarginRate = 0.005;
    const rawLiq =
      direction === 'LONG'
        ? entry * (1 - 1 / leverageUsed + maintMarginRate)
        : entry * (1 + 1 / leverageUsed - maintMarginRate);
    estimatedLiquidationPrice = rawLiq > 0 ? Number(rawLiq.toFixed(spec.priceDecimals)) : null;

    if (
      estimatedLiquidationPrice !== null &&
      ((direction === 'LONG' && stop <= estimatedLiquidationPrice) ||
        (direction === 'SHORT' && stop >= estimatedLiquidationPrice))
    ) {
      warnings.push(
        `Estimated liquidation (${estimatedLiquidationPrice}) occurs before stop-loss (${stop}) at ${leverageUsed}x leverage!`
      );
    }
  }

  if (finalQuantity < spec.minQty) {
    warnings.push(`Calculated size (${finalQuantity}) is below minimum instrument lot (${spec.minQty}).`);
  } else if (notional < spec.minNotional) {
    warnings.push(`Notional (${notional.toFixed(2)} ${currency}) is below minimum (${spec.minNotional} ${currency}).`);
  }
  if (limitingFactor === 'LEVERAGE_CAP') {
    warnings.push(`Position size capped by maximum leverage (${leverageUsed}x) rather than risk budget.`);
  }
  if (stopLossExposure > riskBudget * 1.005) {
    warnings.push('Estimated stop exposure slightly exceeds risk budget after step rounding.');
  }
  if (remainingCapitalAfterMargin < 0) {
    warnings.push('Insufficient capital to cover required initial margin.');
  }

  return {
    valid: true,
    validationErrors: [],
    instrument: input.instrument,
    marketType: input.marketType,
    horizon: input.horizon,
    accountCurrency: currency,
    accountCapital: capital,
    riskPercent: riskPct,
    riskBudget,
    entryPrice: entry,
    stopPrice: stop,
    targetPrice: target,
    direction,
    priceRiskPerUnit,
    roundTripCostPct,
    costPerUnit,
    totalRiskPerUnit,
    rawRiskQuantity,
    rawLeverageQuantity,
    limitingFactor,
    finalQuantity,
    contractMultiplier: spec.contractMultiplier,
    notional,
    leverageUsed,
    requiredMargin,
    effectiveLeverage,
    stopLossExposure,
    estimatedTransactionCosts,
    remainingCapitalAfterMargin,
    rewardToRiskRatio,
    estimatedLiquidationPrice,
    warnings,
    disclaimers,
  };
}

export function evaluatePortfolioGovernance(
  openPositions: PortfolioPosition[],
  candidate: RiskCalculationResult | null,
  config: PortfolioGovernanceConfig
): GovernanceEvaluation {
  const breaches: string[] = [];
  const warnings: string[] = [];
  const capital = Math.max(config.accountCapital, candidate?.accountCapital || 0, 1);

  let totalNotional = openPositions.reduce((s, p) => s + Math.max(0, p.notional), 0);
  let totalMargin = openPositions.reduce((s, p) => s + Math.max(0, p.marginUsed), 0);
  let totalStopRisk = openPositions.reduce((s, p) => s + Math.max(0, p.stopLossExposure), 0);

  let candidateInstrumentNotional = 0;
  let candidateGroup = 'CRYPTO_MAJOR';

  if (candidate && candidate.valid) {
    totalNotional += candidate.notional;
    totalMargin += candidate.requiredMargin;
    totalStopRisk += candidate.stopLossExposure;
    candidateInstrumentNotional = candidate.notional;
    if (candidate.riskPercent > config.maxRiskPerPositionPct) {
      breaches.push(
        `Per-position risk ${candidate.riskPercent.toFixed(2)}% exceeds governance max ${config.maxRiskPerPositionPct.toFixed(2)}%.`
      );
    }
    if (candidate.remainingCapitalAfterMargin < 0) {
      breaches.push('Candidate position exceeds available account capital for margin.');
    }
  } else if (candidate && !candidate.valid) {
    breaches.push(...candidate.validationErrors);
  }

  for (const p of openPositions) {
    if (candidate && p.instrument === candidate.instrument) {
      candidateInstrumentNotional += p.notional;
    }
  }

  const marginUtilizationPct = (totalMargin / capital) * 100;
  const availableCapital = capital - totalMargin;
  const aggregateStopLossPct = (totalStopRisk / capital) * 100;
  const portfolioLeverage = totalNotional / capital;
  const instrumentConcentrationPct =
    totalNotional > 0 ? (candidateInstrumentNotional / totalNotional) * 100 : 0;

  if (totalNotional > config.maxTotalNotional) {
    breaches.push(
      `Total open notional ($${totalNotional.toFixed(0)}) exceeds cap ($${config.maxTotalNotional.toFixed(0)}).`
    );
  }
  if (portfolioLeverage > config.maxPortfolioLeverage) {
    breaches.push(
      `Portfolio leverage (${portfolioLeverage.toFixed(2)}x) exceeds max (${config.maxPortfolioLeverage.toFixed(2)}x).`
    );
  }
  if (marginUtilizationPct > config.maxMarginUtilizationPct) {
    breaches.push(
      `Margin utilization (${marginUtilizationPct.toFixed(1)}%) exceeds max (${config.maxMarginUtilizationPct.toFixed(1)}%).`
    );
  }
  if (aggregateStopLossPct > config.maxAggregateStopLossPct) {
    breaches.push(
      `Aggregate stop-loss exposure (${aggregateStopLossPct.toFixed(2)}%) exceeds max (${config.maxAggregateStopLossPct.toFixed(2)}%).`
    );
  }
  if (totalNotional > 0 && instrumentConcentrationPct > config.maxInstrumentConcentrationPct && openPositions.length > 0) {
    warnings.push(
      `Instrument concentration (${instrumentConcentrationPct.toFixed(1)}%) exceeds advisory threshold (${config.maxInstrumentConcentrationPct.toFixed(1)}%).`
    );
  }
  if (config.currentDailyLossPct >= config.dailyLossLimitPct) {
    breaches.push(
      `Daily loss limit reached (${config.currentDailyLossPct.toFixed(2)}% >= ${config.dailyLossLimitPct.toFixed(2)}%).`
    );
  }
  if (config.currentDrawdownPct >= config.maxDrawdownThresholdPct) {
    breaches.push(
      `Maximum drawdown threshold breached (${config.currentDrawdownPct.toFixed(2)}% >= ${config.maxDrawdownThresholdPct.toFixed(2)}%).`
    );
  }
  if (config.currentConsecutiveLosses >= config.consecutiveLossWarningCount) {
    warnings.push(
      `Consecutive-loss warning: ${config.currentConsecutiveLosses} straight losing trades (threshold: ${config.consecutiveLossWarningCount}).`
    );
  }

  // Correlated exposure check (e.g., BTC + ETH crypto majors)
  const sameGroupCount =
    openPositions.filter((p) => p.correlatedGroup === candidateGroup).length +
    (candidate && candidate.valid ? 1 : 0);
  if (sameGroupCount >= 2) {
    const groupInstruments = Array.from(
      new Set([
        ...openPositions.filter((p) => p.correlatedGroup === candidateGroup).map((p) => p.instrument),
        ...(candidate?.valid ? [candidate.instrument] : []),
      ])
    );
    if (groupInstruments.length >= 2) {
      warnings.push(
        `Correlated exposure warning: simultaneous exposure across ${groupInstruments.join(', ')} (${candidateGroup}).`
      );
    }
  }

  return {
    status: breaches.length === 0 ? 'APPROVED' : 'BLOCKED',
    totalOpenNotional: Number(totalNotional.toFixed(2)),
    totalMarginUsed: Number(totalMargin.toFixed(2)),
    marginUtilizationPct: Number(marginUtilizationPct.toFixed(2)),
    availableCapital: Number(availableCapital.toFixed(2)),
    aggregateStopLossExposure: Number(totalStopRisk.toFixed(2)),
    aggregateStopLossPct: Number(aggregateStopLossPct.toFixed(2)),
    portfolioLeverage: Number(portfolioLeverage.toFixed(3)),
    instrumentConcentrationPct: Number(instrumentConcentrationPct.toFixed(2)),
    breaches,
    warnings,
  };
}
