/**
 * Axiom Quant AI - Parameter Optimization & Grid Search Engine
 * Systematically iterates through indicator periods and thresholds to maximize
 * Sharpe Ratio or risk-adjusted return while testing for parameter stability.
 */

import {
  TradingStrategy,
  OHLCVBar,
  BacktestParameters,
  ParameterRange,
  OptimizationTargetMetric,
  OptimizationResultPoint,
  ParameterOptimizationReport,
} from '../types/quant';
import { BacktestEngine } from './backtester';

/**
 * Automatically inspects a strategy and identifies tunable indicator parameters
 */
export function detectTunableParameters(strategy: TradingStrategy): ParameterRange[] {
  const ranges: ParameterRange[] = [];

  // 1. Entry Rules Parameters
  strategy.entryRules.forEach((rule, idx) => {
    if (rule.leftIndicator !== 'PRICE_CLOSE' && rule.leftPeriod !== undefined) {
      const current = rule.leftPeriod;
      ranges.push({
        parameterName: `entry_${idx}_left_${rule.leftIndicator}`,
        label: `Entry Rule #${idx + 1} (${rule.leftIndicator} Period)`,
        targetRule: 'ENTRY_LEFT',
        ruleIndex: idx,
        min: Math.max(5, Math.floor(current * 0.4)),
        max: Math.max(current + 40, Math.floor(current * 2.5)),
        step: current > 50 ? 10 : current > 20 ? 5 : 2,
        currentValue: current,
      });
    }

    if (rule.rightType === 'INDICATOR' && rule.rightPeriod !== undefined) {
      const current = rule.rightPeriod;
      ranges.push({
        parameterName: `entry_${idx}_right_${rule.rightIndicator}`,
        label: `Entry Rule #${idx + 1} (${rule.rightIndicator} Period)`,
        targetRule: 'ENTRY_RIGHT',
        ruleIndex: idx,
        min: Math.max(10, Math.floor(current * 0.4)),
        max: Math.max(current + 60, Math.floor(current * 2.2)),
        step: current > 50 ? 10 : 5,
        currentValue: current,
      });
    } else if (rule.rightType === 'VALUE' && rule.rightValue !== undefined && rule.leftIndicator === 'RSI') {
      const current = rule.rightValue;
      ranges.push({
        parameterName: `entry_${idx}_threshold_rsi`,
        label: `Entry Rule #${idx + 1} (RSI Threshold)`,
        targetRule: 'ENTRY_RIGHT',
        ruleIndex: idx,
        min: Math.max(15, current - 15),
        max: Math.min(85, current + 15),
        step: 2,
        currentValue: current,
      });
    }
  });

  // 2. Stop Loss & Take Profit if configured
  if (strategy.risk.stopLossType !== 'NONE' && strategy.risk.stopLossValue > 0) {
    const current = strategy.risk.stopLossValue;
    ranges.push({
      parameterName: 'risk_stop_loss',
      label: `Stop Loss (${strategy.risk.stopLossType})`,
      targetRule: 'STOP_LOSS',
      min: Math.max(0.5, Number((current * 0.4).toFixed(1))),
      max: Number((current * 2.2).toFixed(1)),
      step: 0.5,
      currentValue: current,
    });
  }

  // Fallback defaults if no indicator period was found
  if (ranges.length === 0) {
    ranges.push({
      parameterName: 'default_fast_sma',
      label: 'Fast Trend Period (e.g. SMA/EMA 10-100)',
      targetRule: 'ENTRY_LEFT',
      ruleIndex: 0,
      min: 10,
      max: 100,
      step: 10,
      currentValue: 20,
    });
    ranges.push({
      parameterName: 'default_slow_sma',
      label: 'Slow Trend Period (e.g. SMA/EMA 50-200)',
      targetRule: 'ENTRY_RIGHT',
      ruleIndex: 0,
      min: 50,
      max: 200,
      step: 25,
      currentValue: 50,
    });
  }

  return ranges;
}

/**
 * Creates a modified clone of the strategy with the candidate parameter values applied
 */
function applyParameterValues(
  baseStrategy: TradingStrategy,
  param1: ParameterRange,
  val1: number,
  param2?: ParameterRange,
  val2?: number
): TradingStrategy {
  const cloned: TradingStrategy = JSON.parse(JSON.stringify(baseStrategy));

  const applySingle = (param: ParameterRange, value: number) => {
    if (param.targetRule === 'ENTRY_LEFT') {
      const rule = cloned.entryRules[param.ruleIndex ?? 0];
      if (rule) rule.leftPeriod = value;
    } else if (param.targetRule === 'ENTRY_RIGHT') {
      const rule = cloned.entryRules[param.ruleIndex ?? 0];
      if (rule) {
        if (rule.rightType === 'INDICATOR') {
          rule.rightPeriod = value;
        } else {
          rule.rightValue = value;
        }
      }
    } else if (param.targetRule === 'STOP_LOSS') {
      cloned.risk.stopLossValue = value;
    } else if (param.targetRule === 'TAKE_PROFIT') {
      cloned.risk.takeProfitValue = value;
    }
  };

  applySingle(param1, val1);
  if (param2 && val2 !== undefined) {
    applySingle(param2, val2);
  }

  return cloned;
}

/**
 * Executes multi-dimensional Grid Search parameter optimization
 */
export function runParameterOptimization(
  baseStrategy: TradingStrategy,
  bars: OHLCVBar[],
  parameters: BacktestParameters,
  param1: ParameterRange,
  param2?: ParameterRange,
  targetMetric: OptimizationTargetMetric = 'SHARPE',
  benchmarkBars?: OHLCVBar[]
): ParameterOptimizationReport {
  const startTime = performance.now();
  const benchmark = benchmarkBars || bars;

  // Generate discrete parameter values
  const generateValues = (range: ParameterRange) => {
    const vals: number[] = [];
    const step = Math.max(0.1, range.step);
    for (let v = range.min; v <= range.max + 0.0001; v += step) {
      vals.push(Number(v.toFixed(2)));
    }
    // Cap at 25 steps per dimension to keep grid computation fast
    if (vals.length > 25) {
      const reducedStep = (range.max - range.min) / 20;
      const reducedVals: number[] = [];
      for (let v = range.min; v <= range.max + 0.0001; v += reducedStep) {
        reducedVals.push(Number(v.toFixed(2)));
      }
      return reducedVals;
    }
    return vals;
  };

  const p1Vals = generateValues(param1);
  const p2Vals = param2 ? generateValues(param2) : [undefined];

  const gridResults: OptimizationResultPoint[] = [];

  // Helper metric getter
  const getMetricValue = (m: OptimizationResultPoint) => {
    switch (targetMetric) {
      case 'SHARPE':
        return m.sharpeRatio;
      case 'SORTINO':
        return m.sortinoRatio;
      case 'CALMAR':
        return m.calmarRatio;
      case 'CAGR':
        return m.cagr;
      case 'PROFIT_FACTOR':
        return m.profitFactor;
      case 'MIN_DRAWDOWN':
        return -Math.abs(m.maxDrawdownPercent);
      default:
        return m.sharpeRatio;
    }
  };

  for (const v1 of p1Vals) {
    for (const v2 of p2Vals) {
      // If param1 and param2 are fast/slow periods on the same rule, skip inverted combinations
      if (
        param2 &&
        v2 !== undefined &&
        param1.label.includes('Period') &&
        param2.label.includes('Period') &&
        param1.min < param2.min &&
        v1 >= v2
      ) {
        continue;
      }

      const candidateStrategy = applyParameterValues(baseStrategy, param1, v1, param2, v2);
      const engine = new BacktestEngine(bars, candidateStrategy, parameters, benchmark);
      const res = engine.run();

      gridResults.push({
        param1Value: v1,
        param2Value: v2,
        sharpeRatio: res.metrics.sharpeRatio,
        sortinoRatio: res.metrics.sortinoRatio,
        calmarRatio: res.metrics.calmarRatio,
        cagr: res.metrics.cagr,
        totalReturnPercent: res.metrics.totalReturnPercent,
        maxDrawdownPercent: res.metrics.maxDrawdownPercent,
        winRatePercent: res.metrics.winRatePercent,
        profitFactor: res.metrics.profitFactor,
        totalTrades: res.metrics.totalTrades,
      });
    }
  }

  // Sort results by target metric
  gridResults.sort((a, b) => getMetricValue(b) - getMetricValue(a));

  const bestPoint = gridResults[0] || {
    param1Value: param1.currentValue,
    param2Value: param2?.currentValue,
    sharpeRatio: 0,
    sortinoRatio: 0,
    calmarRatio: 0,
    cagr: 0,
    totalReturnPercent: 0,
    maxDrawdownPercent: 0,
    winRatePercent: 0,
    profitFactor: 0,
    totalTrades: 0,
  };

  // Run baseline for comparison
  const baselineEngine = new BacktestEngine(bars, baseStrategy, parameters, benchmark);
  const baselineRes = baselineEngine.run();
  const baselinePoint: OptimizationResultPoint = {
    param1Value: param1.currentValue,
    param2Value: param2?.currentValue,
    sharpeRatio: baselineRes.metrics.sharpeRatio,
    sortinoRatio: baselineRes.metrics.sortinoRatio,
    calmarRatio: baselineRes.metrics.calmarRatio,
    cagr: baselineRes.metrics.cagr,
    totalReturnPercent: baselineRes.metrics.totalReturnPercent,
    maxDrawdownPercent: baselineRes.metrics.maxDrawdownPercent,
    winRatePercent: baselineRes.metrics.winRatePercent,
    profitFactor: baselineRes.metrics.profitFactor,
    totalTrades: baselineRes.metrics.totalTrades,
  };

  // Evaluate parameter plateau vs isolated spike (overfitting check)
  // Check how many neighbors within +/- 1 step of best point maintain at least 80% of best Sharpe
  const topSharpe = bestPoint.sharpeRatio;
  const goodNeighbors = gridResults.filter((p) => {
    const dist1 = Math.abs(p.param1Value - bestPoint.param1Value) <= param1.step * 1.5;
    const dist2 = param2 && bestPoint.param2Value !== undefined && p.param2Value !== undefined
      ? Math.abs(p.param2Value - bestPoint.param2Value) <= param2.step * 1.5
      : true;
    return dist1 && dist2 && p.sharpeRatio >= topSharpe * 0.75;
  });

  const isRobustPlateau = goodNeighbors.length >= 3;
  const overfittingRiskScore = isRobustPlateau ? 'LOW' : goodNeighbors.length >= 2 ? 'MODERATE' : 'HIGH';

  const executionTimeMs = Number((performance.now() - startTime).toFixed(1));

  return {
    strategyName: baseStrategy.name,
    param1,
    param2,
    targetMetric,
    totalCombinations: gridResults.length,
    bestPoint,
    baselinePoint,
    gridResults,
    isRobustPlateau,
    overfittingRiskScore,
    executionTimeMs,
  };
}
