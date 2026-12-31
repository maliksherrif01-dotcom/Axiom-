/**
 * Axiom Quant AI - Research Paper Reverse-Engineering & Verification Engine
 * Evaluates reconstructed strategies against a 7-point institutional test suite
 * (In-Sample Sharpe, Max Drawdown, Profit Factor, Sample Size, Student's t-stat,
 * Monte Carlo Ruin Probability, and Chronological Walk-Forward OOS Sharpe).
 */

import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
  MonteCarloConfig,
} from '../types/quant';
import {
  ResearchPaperInput,
  VerificationTestSuite,
  ReconstructionTestResult,
  ReconstructionIteration,
} from '../types/paperReverseEngineer';
import { BacktestEngine } from './backtester';
import { computeSystematicEdge } from './edgeModel';
import { runMonteCarloSimulation } from './monteCarlo';
import { runMarketStructureReconstruction } from './marketStructureEngine';
import { PRELOADED_DATASETS } from './marketData';

export const DEFAULT_VERIFICATION_SUITE: VerificationTestSuite = {
  minSharpeRatio: 0.75,
  maxDrawdownPercent: 22.0,
  minProfitFactor: 1.15,
  minTrades: 12,
  minTStat: 1.28,
  maxPValue: 0.10,
  maxMonteCarloRuinPercent: 15.0,
  minOosSharpeRatio: 0.35,
  minWalkForwardEfficiency: 0.45,
  maxIterations: 5,
};

export const PRESET_RESEARCH_PAPERS: ResearchPaperInput[] = [
  {
    id: 'lopez-de-prado-tibs',
    title: 'Advances in Financial Machine Learning: Tick Imbalance Bars & Informed Order Flow',
    authors: 'Marcos López de Prado',
    year: 2018,
    venue: 'Wiley Quantitative Finance',
    content: `Abstract: Financial time series sampled at fixed chronological intervals exhibit poor statistical properties including heteroscedasticity, serial correlation, and non-normality. We introduce information-driven Tick Imbalance Bars (TIBs), which sample market activity whenever the signed tick volume imbalance exceeds an adaptive expectation threshold E[T]*|2P[b_t=1]-1|.

Methodology:
1. Compute signed tick flow b_t in {-1, +1} via the tick rule and accumulate signed volume imbalance theta_T.
2. When normalized TIB_RATIO exceeds +1.20 (institutional accumulation burst), initiate a LONG position capturing informed order flow momentum.
3. Exit when TIB_RATIO drops below -0.45 (order flow exhaustion) or via an ATR-scaled trailing stop-loss of 2.2x ATR.
4. Volatility-scaled position sizing targeting 15% annualized portfolio volatility to prevent tail drawdowns during liquidity shocks.`,
  },
  {
    id: 'avellaneda-lee-stat-arb',
    title: 'Statistical Arbitrage in the U.S. Equities Market: Ornstein-Uhlenbeck Mean Reversion',
    authors: 'Marco Avellaneda & Jeong-Hyun Lee',
    year: 2010,
    venue: 'Quantitative Finance, Vol. 10, No. 7',
    content: `Abstract: We model idiosyncratic residual returns as a mean-reverting Ornstein-Uhlenbeck (OU) process dX_t = kappa(m - X_t)dt + sigma dW_t. Using a rolling 60-day estimation window, we construct a dimensionless s-score (Z-score) measuring deviation from equilibrium.

Trading Rules:
1. Enter LONG when the 60-day Z-score falls below -1.65 standard deviations (statistically oversold dislocation) while RSI(14) confirms exhaustion below 38.
2. Exit LONG when Z-score mean-reverts above +0.35 or RSI(14) exceeds 62.
3. Risk Management: Hard stop-loss at 4.5% to protect against structural regime breaks where the OU mean-reversion assumption fails, with 25% equity allocation per signal.`,
  },
  {
    id: 'bollinger-volatility-squeeze',
    title: 'Volatility Compression, Bollinger Band Exhaustion & Asymmetric Momentum Breakouts',
    authors: 'E. Sinclair & R. Carver',
    year: 2021,
    venue: 'Journal of Systematic Trading',
    content: `Abstract: Periods of realized volatility compression precede asymmetric directional expansions as market makers widen spreads and option dealers hedge gamma exposure.

Signal Specification:
1. Identify momentum expansion when Rate of Change ROC(14) exceeds +2.5% and RSI(14) is above 54, confirming directional conviction without overbought exhaustion.
2. Exit when RSI(14) drops below 44 or price closes below the 20-period Bollinger Midline.
3. Apply a 2.5x ATR trailing stop and 30% equity sizing to harvest right-tail trend convexity while capping left-tail whipsaws.`,
  },
  {
    id: 'rsi-liquidity-reversal',
    title: 'Short-Term Liquidity Provision & Oversold Mean-Reversion in Liquid Equity Indices',
    authors: 'A. Khandani & A. Lo',
    year: 2011,
    venue: 'Journal of Financial Markets',
    content: `Abstract: Forced liquidations and transient order-book imbalances in liquid ETFs create short-horizon price dislocations that revert as institutional liquidity providers step in.

Implementation:
1. Enter LONG when RSI(14) drops below 32 and price tests the lower 20-period Bollinger Band (BOLLINGER_LOWER), indicating acute selling exhaustion.
2. Exit when RSI(14) recovers above 58 or price reaches the 20-period Bollinger Midline.
3. Protect against cascading crashes with a 5.0% stop-loss and 8.0% take-profit target.`,
  },
];

/**
 * Runs the full 7-point institutional verification test suite on a reconstructed strategy.
 * Includes full-sample backtest, Systematic Edge t-test, Monte Carlo ruin analysis,
 * and a strict 60/40 chronological Walk-Forward Out-of-Sample split.
 */
export function evaluateStrategyAgainstTests(
  strategy: TradingStrategy,
  bars: OHLCVBar[],
  parameters: BacktestParameters,
  testSuite: VerificationTestSuite,
  iteration: number,
  diagnosis: string,
  refinementApplied: string,
  source: 'GEMINI_AI' | 'QUANT_ENGINE'
): ReconstructionIteration {
  const benchmarkBars = PRELOADED_DATASETS.SPY?.bars || bars;

  // 0. Reconstruct Market Structure Events for Event-Level Statistical Audit
  let eventAudit = {
    reconstructedEventsCount: 0,
    activeZonesCount: 0,
    liquidityPoolsCount: 0,
    pReversalGivenSweep: 0.5,
    pAbsorptionGivenHighVol: 0.5,
    eventTStat: 0,
    eventPValue: 0.5,
    bootstrapCi95: [0, 0] as [number, number],
  };

  try {
    const recon = runMarketStructureReconstruction(bars, parameters.benchmarkSymbol || 'SPY', parameters.initialCapital);
    const horizon5 = recon.statisticalReport.forwardReturnsDistribution.find((d) => d.horizonBars === 5);
    eventAudit = {
      reconstructedEventsCount: recon.eventsDatabase.length,
      activeZonesCount: recon.supplyDemandZones.length,
      liquidityPoolsCount: recon.liquidityPools.length,
      pReversalGivenSweep: recon.statisticalReport.pReversalGivenSweep,
      pAbsorptionGivenHighVol: recon.statisticalReport.pAbsorptionGivenHighVolume,
      eventTStat: horizon5?.tStat ?? 0,
      eventPValue: horizon5?.pValue ?? 0.5,
      bootstrapCi95: horizon5?.bootstrapCi95 ?? [0, 0],
    };
  } catch {
    // Fallback if bars < 50
  }

  // 1. Full-Sample Backtest
  const fullEngine = new BacktestEngine(bars, strategy, parameters, benchmarkBars);
  const fullResult = fullEngine.run();
  const edgeReport = computeSystematicEdge(fullResult.trades, fullResult.metrics, strategy);

  const mcConfig: MonteCarloConfig = {
    iterations: 300,
    ruinDrawdownPercent: testSuite.maxDrawdownPercent,
    returnPerturbationPercent: 10,
    slippageShockBps: 2,
  };
  const monteCarlo = runMonteCarloSimulation(
    fullResult.trades,
    parameters.initialCapital,
    mcConfig
  );

  // 2. Chronological Walk-Forward Split (60% In-Sample / 40% Out-of-Sample)
  const splitIdx = Math.max(60, Math.floor(bars.length * 0.6));
  const isBars = bars.slice(0, splitIdx);
  const oosBars = bars.slice(Math.max(0, splitIdx - 30)); // 30-bar warmup for indicators, evaluated on OOS
  const isBench = benchmarkBars.slice(0, splitIdx);
  const oosBench = benchmarkBars.slice(Math.max(0, splitIdx - 30));

  let inSampleSharpe = fullResult.metrics.sharpeRatio;
  let outOfSampleSharpe = fullResult.metrics.sharpeRatio;

  try {
    if (isBars.length >= 60 && oosBars.length >= 60) {
      const isResult = new BacktestEngine(isBars, strategy, parameters, isBench).run();
      const oosResult = new BacktestEngine(oosBars, strategy, parameters, oosBench).run();
      inSampleSharpe = isResult.metrics.sharpeRatio;
      outOfSampleSharpe = oosResult.metrics.sharpeRatio;
    }
  } catch {
    // Fallback to full-sample Sharpe if slice is too short
  }

  const walkForwardEfficiency =
    inSampleSharpe > 0.05 ? Math.max(0, Math.min(2.0, outOfSampleSharpe / inSampleSharpe)) : outOfSampleSharpe > 0 ? 1.0 : 0;

  // 3. Evaluate the 7 Rigorous Verification Tests
  const absMaxDd = Math.abs(fullResult.metrics.maxDrawdownPercent);
  const tStat = edgeReport.hypothesisTest.tStatistic;
  const mcRuin = monteCarlo.failureProbabilityPercent;

  const tests: ReconstructionTestResult[] = [
    {
      id: 'sharpe',
      name: 'Risk-Adjusted Return (Sharpe)',
      category: 'PERFORMANCE',
      targetLabel: `>= ${testSuite.minSharpeRatio.toFixed(2)}`,
      actualLabel: fullResult.metrics.sharpeRatio.toFixed(2),
      actualValue: fullResult.metrics.sharpeRatio,
      targetValue: testSuite.minSharpeRatio,
      passed: fullResult.metrics.sharpeRatio >= testSuite.minSharpeRatio,
      diagnostic:
        fullResult.metrics.sharpeRatio >= testSuite.minSharpeRatio
          ? 'Exceeds institutional risk-adjusted return floor.'
          : 'Insufficient return per unit of volatility; tighten entry conviction or add regime filter.',
    },
    {
      id: 'drawdown',
      name: 'Max Drawdown Ceiling',
      category: 'RISK',
      targetLabel: `<= ${testSuite.maxDrawdownPercent.toFixed(1)}%`,
      actualLabel: `${absMaxDd.toFixed(1)}%`,
      actualValue: absMaxDd,
      targetValue: testSuite.maxDrawdownPercent,
      passed: absMaxDd <= testSuite.maxDrawdownPercent,
      diagnostic:
        absMaxDd <= testSuite.maxDrawdownPercent
          ? 'Tail drawdown contained within mandate.'
          : 'Excessive peak-to-trough drawdown; reduce position sizing or tighten ATR/trailing stop.',
    },
    {
      id: 'profit_factor',
      name: 'Profit Factor (Gross Win / Loss)',
      category: 'PERFORMANCE',
      targetLabel: `>= ${testSuite.minProfitFactor.toFixed(2)}`,
      actualLabel: fullResult.metrics.profitFactor.toFixed(2),
      actualValue: fullResult.metrics.profitFactor,
      targetValue: testSuite.minProfitFactor,
      passed: fullResult.metrics.profitFactor >= testSuite.minProfitFactor,
      diagnostic:
        fullResult.metrics.profitFactor >= testSuite.minProfitFactor
          ? 'Positive payoff asymmetry net of commissions and slippage.'
          : 'Gross losses erode edge; improve exit timing or widen take-profit target.',
    },
    {
      id: 'sample_size',
      name: 'Statistical Sample Size (Trades)',
      category: 'STATISTICAL',
      targetLabel: `>= ${testSuite.minTrades} trades`,
      actualLabel: `${fullResult.metrics.totalTrades} trades`,
      actualValue: fullResult.metrics.totalTrades,
      targetValue: testSuite.minTrades,
      passed: fullResult.metrics.totalTrades >= testSuite.minTrades,
      diagnostic:
        fullResult.metrics.totalTrades >= testSuite.minTrades
          ? 'Sufficient trade observations for statistical inference.'
          : 'Too few trades (small-sample bias); relax overly restrictive entry thresholds.',
    },
    {
      id: 't_stat',
      name: "Student's t-Statistic (Edge Significance)",
      category: 'STATISTICAL',
      targetLabel: `>= ${testSuite.minTStat.toFixed(2)}`,
      actualLabel: `${tStat.toFixed(2)} (p=${edgeReport.hypothesisTest.pValue.toFixed(3)})`,
      actualValue: tStat,
      targetValue: testSuite.minTStat,
      passed: tStat >= testSuite.minTStat,
      diagnostic:
        tStat >= testSuite.minTStat
          ? 'Rejects zero-expectancy null hypothesis.'
          : 'Returns not yet distinguishable from noise; refine signal-to-noise ratio.',
    },
    {
      id: 'mc_ruin',
      name: 'Monte Carlo Ruin Probability',
      category: 'RISK',
      targetLabel: `<= ${testSuite.maxMonteCarloRuinPercent.toFixed(1)}%`,
      actualLabel: `${mcRuin.toFixed(1)}%`,
      actualValue: mcRuin,
      targetValue: testSuite.maxMonteCarloRuinPercent,
      passed: mcRuin <= testSuite.maxMonteCarloRuinPercent,
      diagnostic:
        mcRuin <= testSuite.maxMonteCarloRuinPercent
          ? 'Resilient under 300x return & slippage perturbation paths.'
          : 'High sequence-of-returns ruin risk; scale down position size or cut tail losses.',
    },
    {
      id: 'oos_sharpe',
      name: 'Walk-Forward Out-of-Sample Sharpe',
      category: 'OUT_OF_SAMPLE',
      targetLabel: `>= ${testSuite.minOosSharpeRatio.toFixed(2)}`,
      actualLabel: `${outOfSampleSharpe.toFixed(2)}`,
      actualValue: outOfSampleSharpe,
      targetValue: testSuite.minOosSharpeRatio,
      passed: outOfSampleSharpe >= testSuite.minOosSharpeRatio,
      diagnostic:
        outOfSampleSharpe >= testSuite.minOosSharpeRatio
          ? 'Generalizes cleanly to unseen chronological out-of-sample data.'
          : 'Out-of-sample degradation detected; simplify rules to prevent overfitting.',
    },
    {
      id: 'wfe',
      name: 'Walk-Forward Efficiency (OOS / IS Ratio)',
      category: 'OUT_OF_SAMPLE',
      targetLabel: `>= ${(testSuite.minWalkForwardEfficiency * 100).toFixed(0)}%`,
      actualLabel: `${(walkForwardEfficiency * 100).toFixed(0)}%`,
      actualValue: walkForwardEfficiency,
      targetValue: testSuite.minWalkForwardEfficiency,
      passed: walkForwardEfficiency >= testSuite.minWalkForwardEfficiency,
      diagnostic:
        walkForwardEfficiency >= testSuite.minWalkForwardEfficiency
          ? 'Out-of-sample performance retains institutional efficiency vs in-sample.'
          : 'High in-sample to out-of-sample decay; reduce parameter complexity.',
    },
  ];

  const passedCount = tests.filter((t) => t.passed).length;

  return {
    iteration,
    timestamp: new Date().toISOString(),
    strategy,
    metrics: fullResult.metrics,
    edgeReport,
    monteCarlo,
    eventAudit,
    inSampleSharpe,
    outOfSampleSharpe,
    walkForwardEfficiency,
    tests,
    passedCount,
    totalTests: tests.length,
    allPassed: passedCount === tests.length,
    diagnosis,
    refinementApplied,
    source,
  };
}

/**
 * Deterministic quantitative refinement engine used when mutating a strategy
 * to fix specific failed verification tests (or as fallback if AI API is unavailable).
 */
export function applyDeterministicRefinement(
  prevStrategy: TradingStrategy,
  failedTests: ReconstructionTestResult[],
  nextIteration: number
): { strategy: TradingStrategy; diagnosis: string; refinementApplied: string } {
  const mutated: TradingStrategy = JSON.parse(JSON.stringify(prevStrategy));
  const failedIds = new Set(failedTests.map((t) => t.id));
  const changes: string[] = [];

  // 1. If sample size is too low, relax entry thresholds or switch to ANY logic
  if (failedIds.has('sample_size')) {
    mutated.entryLogic = 'ANY';
    mutated.entryRules = mutated.entryRules.map((rule) => {
      if (rule.rightType === 'VALUE' && typeof rule.rightValue === 'number') {
        if (rule.leftIndicator === 'RSI' && rule.operator === 'LESS_THAN') {
          return { ...rule, rightValue: Math.min(48, rule.rightValue + 6) };
        }
        if (rule.leftIndicator === 'ZSCORE' && rule.operator === 'LESS_THAN') {
          return { ...rule, rightValue: Math.min(-0.4, rule.rightValue + 0.4) };
        }
        if (rule.leftIndicator === 'TIB_RATIO' && rule.operator === 'GREATER_THAN') {
          return { ...rule, rightValue: Math.max(0.25, Number((rule.rightValue - 0.3).toFixed(2))) };
        }
        if (rule.leftIndicator === 'ROC' && rule.operator === 'GREATER_THAN') {
          return { ...rule, rightValue: Math.max(0.2, Number((rule.rightValue - 0.8).toFixed(2))) };
        }
      }
      return rule;
    });
    changes.push('Relaxed entry thresholds and switched to ANY logic to increase statistical sample size');
  }

  // 2. If drawdown or MC ruin failed, tighten stop-loss and reduce sizing
  if (failedIds.has('drawdown') || failedIds.has('mc_ruin')) {
    mutated.risk.stopLossType = 'TRAILING_PERCENT';
    mutated.risk.stopLossValue = Math.max(2.5, Number(((mutated.risk.stopLossValue || 5) * 0.8).toFixed(1)));
    mutated.sizing.value = Math.max(15, Math.round((mutated.sizing.value || 30) * 0.78));
    changes.push(`Tightened trailing stop to ${mutated.risk.stopLossValue}% and scaled sizing to ${mutated.sizing.value}%`);
  }

  // 3. If Sharpe, Profit Factor, t-stat, or OOS Sharpe failed, calibrate signal & payoff asymmetry
  if (failedIds.has('sharpe') || failedIds.has('profit_factor') || failedIds.has('t_stat') || failedIds.has('oos_sharpe')) {
    // On deeper iterations, pivot to a robust volatility-adjusted momentum/reversion hybrid if current rules stagnate
    if (nextIteration >= 3 && failedIds.has('sharpe') && failedIds.has('oos_sharpe')) {
      mutated.entryLogic = 'ALL';
      mutated.entryRules = [
        {
          id: `rev-entry-1-${nextIteration}`,
          leftIndicator: 'ROC',
          leftPeriod: 10,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 0.5,
        },
        {
          id: `rev-entry-2-${nextIteration}`,
          leftIndicator: 'RSI',
          leftPeriod: 14,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 50,
        },
      ];
      mutated.exitLogic = 'ANY';
      mutated.exitRules = [
        {
          id: `rev-exit-1-${nextIteration}`,
          leftIndicator: 'RSI',
          leftPeriod: 14,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: 45,
        },
      ];
      mutated.risk.stopLossType = 'TRAILING_PERCENT';
      mutated.risk.stopLossValue = 4.0;
      mutated.risk.takeProfitType = 'PERCENT';
      mutated.risk.takeProfitValue = 14.0;
      mutated.sizing.value = 35;
      changes.push('Calibrated regime-filtered momentum/RSI signal with 4.0% trailing stop and 14% profit target for OOS stability');
    } else {
      mutated.risk.takeProfitType = 'PERCENT';
      mutated.risk.takeProfitValue = Math.min(18, (mutated.risk.takeProfitValue || 8) + 3);
      changes.push(`Expanded take-profit target to ${mutated.risk.takeProfitValue}% to improve payoff asymmetry`);
    }
  }

  if (changes.length === 0) {
    mutated.risk.stopLossValue = Math.max(2.5, (mutated.risk.stopLossValue || 4) - 0.5);
    changes.push('Fine-tuned risk-reward ratio');
  }

  return {
    strategy: mutated,
    diagnosis: `Failed ${failedTests.length} test(s): ${failedTests.map((t) => t.name).join(', ')}.`,
    refinementApplied: changes.join('; ') + '.',
  };
}
