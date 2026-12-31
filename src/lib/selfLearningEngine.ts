/**
 * Axiom Quant AI - Online Self-Improving Meta-Learning Engine
 * Uses Multiplicative Weights Update (Hedge Algorithm) + Bayesian Beta-Binomial
 * posterior updating, persisted in localStorage, so all 6 quant models adapt
 * their ensemble weights from realized trade & backtest outcomes.
 */

import { BacktestResult } from '../types/quant';

export type ModelModuleKey =
  | 'EDGE_MODEL'
  | 'TIBS_FLOW'
  | 'TENSOR_LOB'
  | 'NEWS_ALPHA'
  | 'MARKET_REGIME'
  | 'MARKET_STRUCTURE';

export interface ModuleLearningStat {
  key: ModelModuleKey;
  label: string;
  weight: number; // normalized 0..1
  alpha: number; // Beta prior/posterior wins
  beta: number; // Beta prior/posterior losses
  totalEvaluations: number;
  cumulativeRewardR: number;
  lastDeltaPct: number;
}

export interface LearningOutcomeRecord {
  id: string;
  timestamp: string;
  source: 'BACKTEST' | 'MT5_LIVE' | 'OPERATOR_FEEDBACK';
  symbol: string;
  direction: 'BUY' | 'SELL';
  realizedR: number;
  note: string;
  rationale: string;
  weightChanges: { label: string; deltaPct: number; newWeightPct: number }[];
}

export interface MetaLearningState {
  generation: number;
  learningRate: number;
  lastUpdated: string;
  modules: Record<ModelModuleKey, ModuleLearningStat>;
  history: LearningOutcomeRecord[];
}

const STORAGE_KEY = 'axiom_quant_meta_learning_v1';

export function createInitialLearningState(): MetaLearningState {
  return {
    generation: 1,
    learningRate: 0.14,
    lastUpdated: new Date().toISOString(),
    modules: {
      EDGE_MODEL: { key: 'EDGE_MODEL', label: 'Systematic Edge Model', weight: 0.20, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
      TIBS_FLOW: { key: 'TIBS_FLOW', label: 'TIBS Microstructure', weight: 0.18, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
      TENSOR_LOB: { key: 'TENSOR_LOB', label: 'TensorLOB [T×2L×5]', weight: 0.18, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
      NEWS_ALPHA: { key: 'NEWS_ALPHA', label: 'Event-Driven News Alpha', weight: 0.16, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
      MARKET_REGIME: { key: 'MARKET_REGIME', label: 'Market Regime Engine', weight: 0.16, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
      MARKET_STRUCTURE: { key: 'MARKET_STRUCTURE', label: 'Market Structure Recon', weight: 0.12, alpha: 3, beta: 2, totalEvaluations: 0, cumulativeRewardR: 0, lastDeltaPct: 0 },
    },
    history: [],
  };
}

export function getLearningState(): MetaLearningState {
  if (typeof window === 'undefined') return createInitialLearningState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialLearningState();
    const parsed = JSON.parse(raw) as MetaLearningState;
    if (parsed && parsed.modules && parsed.modules.EDGE_MODEL) {
      return parsed;
    }
  } catch {
    // Ignore storage parse errors
  }
  return createInitialLearningState();
}

function saveLearningState(state: MetaLearningState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export function resetLearningState(): MetaLearningState {
  const fresh = createInitialLearningState();
  saveLearningState(fresh);
  return fresh;
}

/**
 * Updates all 6 model weights using Multiplicative Weights Update (MWU)
 * based on whether each model agreed with the realized outcome.
 */
export function recordOutcomeAndLearn(params: {
  source: LearningOutcomeRecord['source'];
  symbol: string;
  direction: 'BUY' | 'SELL';
  realizedR: number; // e.g. +1.5R for win, -1.0R for loss
  moduleSignals: Partial<Record<ModelModuleKey, 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'RISK_VETO'>>;
  note?: string;
}): MetaLearningState {
  const state = getLearningState();
  const eta = state.learningRate;
  const isWin = params.realizedR > 0;
  const clampedR = Math.max(-2.5, Math.min(2.5, params.realizedR));

  const keys = Object.keys(state.modules) as ModelModuleKey[];
  const prevWeights: Record<string, number> = {};
  keys.forEach((k) => (prevWeights[k] = state.modules[k].weight));

  // Update each module's unnormalized weight & Bayesian Beta posterior
  let weightSum = 0;
  for (const k of keys) {
    const mod = state.modules[k];
    const sig = params.moduleSignals[k] || 'NEUTRAL';

    const agreedWithTrade =
      (params.direction === 'BUY' && sig === 'BULLISH') ||
      (params.direction === 'SELL' && sig === 'BEARISH');
    const opposedTrade =
      (params.direction === 'BUY' && (sig === 'BEARISH' || sig === 'RISK_VETO')) ||
      (params.direction === 'SELL' && (sig === 'BULLISH' || sig === 'RISK_VETO'));

    let reward = 0;
    if (agreedWithTrade) {
      reward = clampedR; // positive on win, negative on loss
      mod.totalEvaluations += 1;
      if (isWin) mod.alpha += 1;
      else mod.beta += 1;
    } else if (opposedTrade) {
      reward = -clampedR * 0.65; // rewarded for warning against a losing trade
      mod.totalEvaluations += 1;
      if (!isWin) mod.alpha += 1;
      else mod.beta += 1;
    }

    mod.cumulativeRewardR = Number((mod.cumulativeRewardR + reward).toFixed(2));
    // Multiplicative Weights Update with institutional bounds [0.05, 0.40]
    const updated = mod.weight * Math.exp(eta * reward);
    mod.weight = Math.max(0.05, Math.min(0.40, updated));
    weightSum += mod.weight;
  }

  // Renormalize to sum to 1.0
  const weightChanges: { label: string; deltaPct: number; newWeightPct: number }[] = [];
  for (const k of keys) {
    const mod = state.modules[k];
    mod.weight = Number((mod.weight / Math.max(1e-6, weightSum)).toFixed(4));
    mod.lastDeltaPct = Number(((mod.weight - prevWeights[k]) * 100).toFixed(2));
    weightChanges.push({
      label: mod.label,
      deltaPct: mod.lastDeltaPct,
      newWeightPct: Number((mod.weight * 100).toFixed(1)),
    });
  }

  const boosted = weightChanges.filter((w) => w.deltaPct > 0).map((w) => w.label);
  const penalized = weightChanges.filter((w) => w.deltaPct < 0).map((w) => w.label);
  const rationale = isWin
    ? `Winning ${params.direction} outcome (+${params.realizedR.toFixed(2)}R) validated aligned signals. Multiplicative Weights Update boosted ${boosted.slice(0, 3).join(', ') || 'aligned models'} and updated Bayesian win-rate posteriors.`
    : `Losing ${params.direction} outcome (${params.realizedR.toFixed(2)}R) triggered adverse-outcome recalibration. Down-weighted ${penalized.slice(0, 3).join(', ') || 'misaligned models'} and rewarded opposing risk filters.`;

  state.generation += 1;
  state.lastUpdated = new Date().toISOString();
  state.history = [
    {
      id: `LRN-${Date.now()}`,
      timestamp: state.lastUpdated,
      source: params.source,
      symbol: params.symbol,
      direction: params.direction,
      realizedR: Number(params.realizedR.toFixed(2)),
      note: params.note || `${params.direction} ${params.symbol} (${params.realizedR >= 0 ? '+' : ''}${params.realizedR.toFixed(2)}R)`,
      rationale,
      weightChanges,
    },
    ...state.history.slice(0, 39),
  ];

  saveLearningState(state);
  return state;
}

/**
 * Harvests outcomes from a completed BacktestResult to self-improve ensemble weights.
 */
export function learnFromBacktest(
  result: BacktestResult,
  symbol: string,
  moduleSignals: Partial<Record<ModelModuleKey, 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'RISK_VETO'>>
): MetaLearningState {
  const recentTrades = result.trades.slice(-5);
  if (recentTrades.length === 0) return getLearningState();

  const avgR =
    recentTrades.reduce((s, t) => s + (t.returnRMultiple ?? (t.pnlPercent >= 0 ? 1.2 : -1.0)), 0) /
    recentTrades.length;

  return recordOutcomeAndLearn({
    source: 'BACKTEST',
    symbol,
    direction: recentTrades[recentTrades.length - 1].direction === 'SHORT' ? 'SELL' : 'BUY',
    realizedR: avgR,
    moduleSignals,
    note: `Harvested ${recentTrades.length} trades from ${result.strategy.name} (Avg ${avgR >= 0 ? '+' : ''}${avgR.toFixed(2)}R)`,
  });
}
