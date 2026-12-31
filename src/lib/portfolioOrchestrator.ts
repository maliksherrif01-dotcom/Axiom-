/**
 * Axiom Quant AI - Strategy Portfolio Optimizer, Market Regime Heatmap
 * & Unified Multi-Metric Trade Orchestrator.
 *
 * Synthesizes all app engines:
 * - Multi-Strategy Portfolio Optimization (Max Sharpe, Risk Parity, Half-Kelly)
 * - Market Regime Classification & Strategy x Regime Heatmap
 * - Master Trade Signal combining Systematic Edge, TIBS, TensorLOB, Market Structure & Monte Carlo
 */

import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
  BacktestResult,
} from '../types/quant';
import { PRESET_STRATEGIES } from './presetStrategies';
import { BacktestEngine } from './backtester';
import { computeSystematicEdge } from './edgeModel';
import { analyzeTIBS } from './tibs';
import { reconstructTensorLOB } from './tensorLob';
import { runMarketStructureReconstruction } from './marketStructureEngine';
import { runMonteCarloSimulation } from './monteCarlo';
import { MACRO_NEWS_FEED, evaluateNewsLocally } from './newsTradingModel';
import { getLearningState } from './selfLearningEngine';
import { calculateATR } from './indicators';
import { PRELOADED_DATASETS } from './marketData';

export type MarketRegime =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'MEAN_REVERTING_CALM'
  | 'HIGH_VOL_SHOCK';

export type AllocationMethod = 'MAX_SHARPE' | 'RISK_PARITY' | 'HALF_KELLY';

export interface StrategyPortfolioItem {
  strategy: TradingStrategy;
  weight: number; // 0..1
  sharpeRatio: number;
  cagr: number;
  maxDrawdownPercent: number;
  annualizedVol: number;
  kellyFraction: number;
  edgeIndex: number;
  regimeReturns: Record<MarketRegime, number>; // avg daily return bps in each regime
}

export interface RegimeTimelinePoint {
  date: string;
  barIndex: number;
  regime: MarketRegime;
  volatilityPct: number;
  trendScore: number;
}

export interface MasterTradeSignal {
  action: 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL';
  convictionScore: number; // -100 to +100
  recommendedEquityPct: number;
  recommendedLots: number;
  currentRegime: MarketRegime;
  stopLossPips: number;
  takeProfitPips: number;
  metricContributions: {
    module: string;
    metricName: string;
    valueLabel: string;
    signal: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'RISK_VETO';
    weightPct: number;
    scoreContribution: number;
  }[];
  rationale: string;
}

export interface PortfolioOrchestratorResult {
  symbol: string;
  allocationMethod: AllocationMethod;
  items: StrategyPortfolioItem[];
  portfolioMetrics: {
    sharpeRatio: number;
    cagr: number;
    maxDrawdownPercent: number;
    annualizedVol: number;
    diversificationRatio: number;
  };
  regimeTimeline: RegimeTimelinePoint[];
  regimeCounts: Record<MarketRegime, number>;
  currentRegime: MarketRegime;
  masterSignal: MasterTradeSignal;
}

/**
 * Classifies each bar into one of 4 quantitative Market Regimes.
 */
function classifyMarketRegimes(bars: OHLCVBar[]): RegimeTimelinePoint[] {
  const atrs = calculateATR(bars, 14).map((v) => v ?? 0);
  const volSeries = bars.map((b, i) => (b.close > 0 ? (atrs[i] / b.close) * 100 : 0));
  const avgVol = volSeries.reduce((a, b) => a + b, 0) / Math.max(1, volSeries.length);

  return bars.map((b, i) => {
    const vol = volSeries[i];
    const lookbackIdx = Math.max(0, i - 20);
    const trendPct = bars[lookbackIdx].close > 0 ? ((b.close - bars[lookbackIdx].close) / bars[lookbackIdx].close) * 100 : 0;

    let regime: MarketRegime = 'MEAN_REVERTING_CALM';
    if (vol > avgVol * 1.45) {
      regime = 'HIGH_VOL_SHOCK';
    } else if (trendPct > 2.2) {
      regime = 'TRENDING_BULL';
    } else if (trendPct < -2.2) {
      regime = 'TRENDING_BEAR';
    }

    return {
      date: b.date,
      barIndex: i,
      regime,
      volatilityPct: Number(vol.toFixed(2)),
      trendScore: Number(trendPct.toFixed(2)),
    };
  });
}

/**
 * Runs the full Strategy Portfolio Optimizer, Market Regime Heatmap,
 * and Unified Multi-Metric Trade Orchestrator.
 */
export function runPortfolioOrchestrator(
  bars: OHLCVBar[],
  symbol: string,
  parameters: BacktestParameters,
  allocationMethod: AllocationMethod = 'MAX_SHARPE',
  activeBacktestResult?: BacktestResult | null
): PortfolioOrchestratorResult {
  const benchmarkBars = PRELOADED_DATASETS.SPY?.bars || bars;
  const regimeTimeline = classifyMarketRegimes(bars);
  const currentRegime = regimeTimeline[regimeTimeline.length - 1]?.regime || 'MEAN_REVERTING_CALM';

  const regimeCounts: Record<MarketRegime, number> = {
    TRENDING_BULL: 0,
    TRENDING_BEAR: 0,
    MEAN_REVERTING_CALM: 0,
    HIGH_VOL_SHOCK: 0,
  };
  regimeTimeline.forEach((r) => regimeCounts[r.regime]++);

  // 1. Backtest all preset institutional strategies
  const stratResults = PRESET_STRATEGIES.map((strat) => {
    const engine = new BacktestEngine(bars, strat, parameters, benchmarkBars);
    const res = engine.run();
    const edge = computeSystematicEdge(res.trades, res.metrics, strat);

    // Compute average daily return (in bps) per Market Regime
    const sums: Record<MarketRegime, number> = {
      TRENDING_BULL: 0,
      TRENDING_BEAR: 0,
      MEAN_REVERTING_CALM: 0,
      HIGH_VOL_SHOCK: 0,
    };
    const counts: Record<MarketRegime, number> = {
      TRENDING_BULL: 0,
      TRENDING_BEAR: 0,
      MEAN_REVERTING_CALM: 0,
      HIGH_VOL_SHOCK: 0,
    };

    res.equityCurve.forEach((pt, idx) => {
      const reg = regimeTimeline[Math.min(idx, regimeTimeline.length - 1)]?.regime || 'MEAN_REVERTING_CALM';
      sums[reg] += pt.dailyReturn * 10000; // bps
      counts[reg]++;
    });

    const regimeReturns: Record<MarketRegime, number> = {
      TRENDING_BULL: counts.TRENDING_BULL > 0 ? Number((sums.TRENDING_BULL / counts.TRENDING_BULL).toFixed(1)) : 0,
      TRENDING_BEAR: counts.TRENDING_BEAR > 0 ? Number((sums.TRENDING_BEAR / counts.TRENDING_BEAR).toFixed(1)) : 0,
      MEAN_REVERTING_CALM: counts.MEAN_REVERTING_CALM > 0 ? Number((sums.MEAN_REVERTING_CALM / counts.MEAN_REVERTING_CALM).toFixed(1)) : 0,
      HIGH_VOL_SHOCK: counts.HIGH_VOL_SHOCK > 0 ? Number((sums.HIGH_VOL_SHOCK / counts.HIGH_VOL_SHOCK).toFixed(1)) : 0,
    };

    return { strat, res, edge, regimeReturns };
  });

  // 2. Compute Optimal Portfolio Weights
  let rawWeights: number[] = stratResults.map(() => 1 / stratResults.length);

  if (allocationMethod === 'RISK_PARITY') {
    rawWeights = stratResults.map((s) => 1 / Math.max(4, s.res.metrics.annualizedVolatility));
  } else if (allocationMethod === 'HALF_KELLY') {
    rawWeights = stratResults.map((s) => Math.max(0.03, s.edge.halfKellyFraction / 100));
  } else {
    // MAX_SHARPE: weight by positive Sharpe squared + regime bonus for current regime
    rawWeights = stratResults.map((s) => {
      const baseSharpe = Math.max(0.05, s.res.metrics.sharpeRatio + 0.5);
      const regimeBonus = s.regimeReturns[currentRegime] > 0 ? 1.25 : 0.85;
      return Math.pow(baseSharpe, 2) * regimeBonus;
    });
  }

  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const weights = rawWeights.map((w) => w / weightSum);

  const items: StrategyPortfolioItem[] = stratResults.map((s, idx) => ({
    strategy: s.strat,
    weight: Number(weights[idx].toFixed(4)),
    sharpeRatio: s.res.metrics.sharpeRatio,
    cagr: s.res.metrics.cagr,
    maxDrawdownPercent: Math.abs(s.res.metrics.maxDrawdownPercent),
    annualizedVol: s.res.metrics.annualizedVolatility,
    kellyFraction: s.edge.halfKellyFraction,
    edgeIndex: s.edge.edgeIndex,
    regimeReturns: s.regimeReturns,
  }));

  // 3. Aggregate Portfolio Equity & Metrics
  const curveLen = Math.min(...stratResults.map((s) => s.res.equityCurve.length));
  const portDailyReturns: number[] = [];
  let equity = 100;
  let peak = 100;
  let maxDd = 0;

  for (let i = 0; i < curveLen; i++) {
    let dayRet = 0;
    for (let k = 0; k < stratResults.length; k++) {
      dayRet += weights[k] * (stratResults[k].res.equityCurve[i]?.dailyReturn || 0);
    }
    portDailyReturns.push(dayRet);
    equity *= 1 + dayRet;
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }

  const meanDay = portDailyReturns.reduce((a, b) => a + b, 0) / Math.max(1, portDailyReturns.length);
  const varDay =
    portDailyReturns.reduce((s, r) => s + Math.pow(r - meanDay, 2), 0) / Math.max(1, portDailyReturns.length - 1);
  const annVol = Math.sqrt(varDay) * Math.sqrt(252) * 100;
  const annRet = meanDay * 252 * 100;
  const portSharpe = annVol > 0 ? annRet / annVol : 0;
  const weightedAvgVol = items.reduce((s, it) => s + it.weight * it.annualizedVol, 0);
  const diversificationRatio = annVol > 0 ? weightedAvgVol / annVol : 1.0;

  // 4. Unified Multi-Metric Trade Orchestrator (Communicates across ALL engines)
  const tibs = analyzeTIBS(bars);
  const lob = reconstructTensorLOB(bars, symbol, 10, 40);
  const latestLob = lob.snapshots[lob.snapshots.length - 1];
  const structure = runMarketStructureReconstruction(bars, symbol, parameters.initialCapital);

  const primaryEdge = activeBacktestResult?.edgeReport || stratResults[0].edge;
  const primaryMC =
    activeBacktestResult?.monteCarlo ||
    runMonteCarloSimulation(stratResults[0].res.trades, parameters.initialCapital, {
      iterations: 200,
      ruinDrawdownPercent: 25,
      returnPerturbationPercent: 10,
      slippageShockBps: 2,
    });

  // Score each module on [-100, +100]
  const edgeScore = primaryEdge.edgeIndex >= 55 ? Math.min(100, (primaryEdge.edgeIndex - 45) * 2) : -30;
  const tibsScore = tibs.institutionalAccumulationAlert
    ? 85
    : tibs.institutionalDistributionAlert
    ? -85
    : Math.max(-60, Math.min(60, (tibs.currentImbalance / Math.max(1, tibs.imbalanceThreshold)) * 50));
  const lobScore = latestLob ? Math.max(-100, Math.min(100, latestLob.aggregateOFI * 180)) : 0;
  const regimeScore =
    currentRegime === 'TRENDING_BULL'
      ? 70
      : currentRegime === 'TRENDING_BEAR'
      ? -70
      : currentRegime === 'MEAN_REVERTING_CALM'
      ? 20
      : -40;
  const structureScore =
    structure.positioning.estimatedLongExposure > 55
      ? 45
      : structure.positioning.estimatedShortExposure > 55
      ? -45
      : 0;

  // Evaluate Event-Driven News & Macro Alpha for this symbol
  const matchedEvent =
    MACRO_NEWS_FEED.find((e) => e.primarySymbol === symbol) || MACRO_NEWS_FEED[0];
  const newsSignal = evaluateNewsLocally(matchedEvent.headline, matchedEvent.body, symbol);
  const newsScore = Math.round(newsSignal.sentimentScore * 100);

  const riskVeto = primaryMC.failureProbabilityPercent > 20 || (latestLob && latestLob.vpinToxicity > 0.78);
  const learned = getLearningState().modules;

  const wEdge = learned.EDGE_MODEL.weight;
  const wTibs = learned.TIBS_FLOW.weight;
  const wLob = learned.TENSOR_LOB.weight;
  const wNews = learned.NEWS_ALPHA.weight;
  const wRegime = learned.MARKET_REGIME.weight;
  const wStruct = learned.MARKET_STRUCTURE.weight;

  const contributions: MasterTradeSignal['metricContributions'] = [
    {
      module: 'Systematic Edge Model',
      metricName: 'Edge Index & Half-Kelly',
      valueLabel: `${primaryEdge.edgeIndex}/100 (${primaryEdge.halfKellyFraction.toFixed(1)}% Kelly)`,
      signal: edgeScore > 10 ? 'BULLISH' : edgeScore < -10 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wEdge * 100),
      scoreContribution: Number((edgeScore * wEdge).toFixed(1)),
    },
    {
      module: 'TIBS Microstructure',
      metricName: 'Signed Tick Imbalance',
      valueLabel: tibs.institutionalAccumulationAlert
        ? 'ACCUMULATION BURST'
        : tibs.institutionalDistributionAlert
        ? 'DISTRIBUTION BURST'
        : `${tibs.currentImbalance.toFixed(0)} / ${tibs.imbalanceThreshold.toFixed(0)}`,
      signal: tibsScore > 15 ? 'BULLISH' : tibsScore < -15 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wTibs * 100),
      scoreContribution: Number((tibsScore * wTibs).toFixed(1)),
    },
    {
      module: 'TensorLOB [T×2L×5]',
      metricName: 'Aggregate OFI & VPIN',
      valueLabel: latestLob
        ? `OFI ${(latestLob.aggregateOFI * 100).toFixed(1)}% · VPIN ${(latestLob.vpinToxicity * 100).toFixed(0)}%`
        : 'N/A',
      signal: latestLob && latestLob.vpinToxicity > 0.78 ? 'RISK_VETO' : lobScore > 10 ? 'BULLISH' : lobScore < -10 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wLob * 100),
      scoreContribution: Number((lobScore * wLob).toFixed(1)),
    },
    {
      module: 'Event-Driven News Alpha',
      metricName: `${matchedEvent.category} Surprise`,
      valueLabel: `${newsSignal.tradeAction} (${newsSignal.sentimentScore >= 0 ? '+' : ''}${newsSignal.sentimentScore.toFixed(2)} · ${newsSignal.volatilityShockMultiplier}x Vol)`,
      signal: newsScore > 15 ? 'BULLISH' : newsScore < -15 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wNews * 100),
      scoreContribution: Number((newsScore * wNews).toFixed(1)),
    },
    {
      module: 'Market Regime Engine',
      metricName: 'Active Volatility/Trend Regime',
      valueLabel: currentRegime.replace(/_/g, ' '),
      signal: regimeScore > 10 ? 'BULLISH' : regimeScore < -10 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wRegime * 100),
      scoreContribution: Number((regimeScore * wRegime).toFixed(1)),
    },
    {
      module: 'Market Structure Recon',
      metricName: 'Positioning & Sweep Edge',
      valueLabel: `${structure.positioning.estimatedLongExposure}% L / P(Rev) ${(structure.statisticalReport.pReversalGivenSweep * 100).toFixed(0)}%`,
      signal: structureScore > 10 ? 'BULLISH' : structureScore < -10 ? 'BEARISH' : 'NEUTRAL',
      weightPct: Math.round(wStruct * 100),
      scoreContribution: Number((structureScore * wStruct).toFixed(1)),
    },
  ];

  const rawConviction = contributions.reduce((s, c) => s + c.scoreContribution, 0);
  const convictionScore = riskVeto ? Math.round(rawConviction * 0.35) : Math.round(rawConviction);

  let action: MasterTradeSignal['action'] = 'NEUTRAL';
  if (convictionScore >= 40) action = 'STRONG_BUY';
  else if (convictionScore >= 15) action = 'BUY';
  else if (convictionScore <= -40) action = 'STRONG_SELL';
  else if (convictionScore <= -15) action = 'SELL';

  const baseEquityPct = riskVeto
    ? 5
    : Math.min(35, Math.max(5, Math.round(primaryEdge.halfKellyFraction * (Math.abs(convictionScore) / 50))));
  const recommendedEquityPct = Math.max(5, Math.round(baseEquityPct / Math.max(1, newsSignal.volatilityShockMultiplier * 0.75)));
  const recommendedLots = Number(Math.max(0.05, Math.min(2.0, (recommendedEquityPct / 100) * 1.2)).toFixed(2));

  const baseSl = currentRegime === 'HIGH_VOL_SHOCK' ? 55 : 35;
  const baseTp = currentRegime === 'TRENDING_BULL' || currentRegime === 'TRENDING_BEAR' ? 110 : 75;

  return {
    symbol,
    allocationMethod,
    items,
    portfolioMetrics: {
      sharpeRatio: Number(portSharpe.toFixed(2)),
      cagr: Number(annRet.toFixed(1)),
      maxDrawdownPercent: Number(maxDd.toFixed(1)),
      annualizedVol: Number(annVol.toFixed(1)),
      diversificationRatio: Number(diversificationRatio.toFixed(2)),
    },
    regimeTimeline,
    regimeCounts,
    currentRegime,
    masterSignal: {
      action,
      convictionScore,
      recommendedEquityPct,
      recommendedLots,
      currentRegime,
      stopLossPips: Math.round(baseSl * Math.max(1, newsSignal.volatilityShockMultiplier * 0.8)),
      takeProfitPips: Math.round(baseTp * Math.max(1, newsSignal.volatilityShockMultiplier * 0.8)),
      metricContributions: contributions,
      rationale: riskVeto
        ? `Risk Guard Active (MC Ruin ${primaryMC.failureProbabilityPercent.toFixed(1)}% / VPIN Toxicity). Position sizing automatically throttled to ${recommendedEquityPct}%.`
        : `Consensus across Edge Model, TIBS, TensorLOB, News Alpha (${newsSignal.impactTier}, ${newsSignal.volatilityShockMultiplier}x vol shock), Market Structure & ${currentRegime.replace(/_/g, ' ')} yields ${action.replace('_', ' ')} (${convictionScore > 0 ? '+' : ''}${convictionScore} conviction).`,
    },
  };
}
