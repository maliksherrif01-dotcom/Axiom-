/**
 * Axiom Quant AI - Monte Carlo Simulation Engine
 * Evaluates strategy robustness and probability of ruin/failure by bootstrapping
 * trade return sequences and applying stochastic return & slippage perturbations.
 */

import { Trade, MonteCarloConfig, MonteCarloResult, MonteCarloPath } from '../types/quant';

function createSeededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return function () {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function runMonteCarloSimulation(
  trades: Trade[],
  initialCapital: number,
  config: MonteCarloConfig,
  seed: number = 42
): MonteCarloResult {
  const rand = createSeededRandom(seed);

  // Normal distribution sample via Box-Muller
  function nextGaussian(): number {
    let u = 0, v = 0;
    while (u === 0) u = rand();
    while (v === 0) v = rand();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
  }

  const {
    iterations,
    ruinDrawdownPercent,
    returnPerturbationPercent,
    slippageShockBps,
  } = config;

  // Extract trade returns (fractions)
  const tradeReturns = trades.length > 0
    ? trades.map((t) => t.pnlPercent / 100)
    : [0.015, -0.012, 0.024, -0.008, 0.035, -0.018]; // Fallback baseline if 0 trades

  const totalTradesInSim = Math.max(30, Math.min(150, tradeReturns.length));
  const numSamplePoints = 25; // Number of steps along each curve
  const stepInterval = Math.max(1, Math.floor(totalTradesInSim / (numSamplePoints - 1)));

  const allTerminalEquities: number[] = [];
  const allMaxDrawdowns: number[] = [];
  const allSharpes: number[] = [];
  let failedPathsCount = 0;
  let negativeReturnPathsCount = 0;
  let maxConsecLossObserved = 0;

  // Store matrix of trajectory points: [stepIndex][iterationIndex]
  const trajectoryMatrix: number[][] = Array.from({ length: numSamplePoints }, () => []);
  const samplePaths: MonteCarloPath[] = [];

  for (let iter = 0; iter < iterations; iter++) {
    let equity = initialCapital;
    let highWatermark = initialCapital;
    let maxDrawdown = 0;
    let failed = false;
    let consecutiveLosses = 0;
    let localMaxConsecLoss = 0;

    const pathPoints: number[] = [initialCapital];
    const tradeDailyReturns: number[] = [];

    for (let t = 0; t < totalTradesInSim; t++) {
      // 1. Resample trade with replacement
      const randomTradeIdx = Math.floor(rand() * tradeReturns.length);
      const baseReturn = tradeReturns[randomTradeIdx];

      // 2. Perturb return with stochastic noise and adverse slippage
      const noise = nextGaussian() * (returnPerturbationPercent / 100);
      const slippageDrag = slippageShockBps / 10000;
      const perturbedReturn = baseReturn * (1 + noise) - slippageDrag;

      // 3. Mark PnL
      const positionAllocation = 0.25; // standard 25% allocation
      const tradeDollarPnl = equity * positionAllocation * perturbedReturn;
      equity = Math.max(100, equity + tradeDollarPnl);
      tradeDailyReturns.push(perturbedReturn);

      // Track consecutive losses
      if (tradeDollarPnl <= 0) {
        consecutiveLosses++;
        if (consecutiveLosses > localMaxConsecLoss) localMaxConsecLoss = consecutiveLosses;
      } else {
        consecutiveLosses = 0;
      }

      // 4. Update Drawdown
      if (equity > highWatermark) {
        highWatermark = equity;
      }
      const currentDd = highWatermark > 0 ? ((equity - highWatermark) / highWatermark) * 100 : 0;
      if (currentDd < maxDrawdown) {
        maxDrawdown = currentDd;
      }

      // Check failure / ruin trigger
      if (Math.abs(currentDd) >= ruinDrawdownPercent) {
        failed = true;
      }

      // Record point at sampled step intervals
      if ((t + 1) % stepInterval === 0 || t === totalTradesInSim - 1) {
        if (pathPoints.length < numSamplePoints) {
          pathPoints.push(Number(equity.toFixed(2)));
        }
      }
    }

    // Ensure path has exact length of numSamplePoints
    while (pathPoints.length < numSamplePoints) {
      pathPoints.push(Number(equity.toFixed(2)));
    }

    // Populate matrix for percentile envelope
    for (let p = 0; p < numSamplePoints; p++) {
      trajectoryMatrix[p].push(pathPoints[p]);
    }

    if (failed) failedPathsCount++;
    if (equity < initialCapital) negativeReturnPathsCount++;
    if (localMaxConsecLoss > maxConsecLossObserved) maxConsecLossObserved = localMaxConsecLoss;

    allTerminalEquities.push(equity);
    allMaxDrawdowns.push(maxDrawdown);

    // Calculate approximate Sharpe for path
    const meanR = tradeDailyReturns.reduce((a, b) => a + b, 0) / (tradeDailyReturns.length || 1);
    const varR = tradeDailyReturns.reduce((s, r) => s + Math.pow(r - meanR, 2), 0) / (tradeDailyReturns.length || 1);
    const stdR = Math.sqrt(varR);
    const pathSharpe = stdR > 0 ? (meanR / stdR) * Math.sqrt(252 / 3) : 0;
    allSharpes.push(pathSharpe);

    // Save subset for visual spaghetti rendering (first 45 paths)
    if (iter < 45) {
      samplePaths.push({
        pathIndex: iter,
        terminalEquity: Number(equity.toFixed(2)),
        maxDrawdown: Number(maxDrawdown.toFixed(2)),
        failed,
        points: pathPoints,
      });
    }
  }

  // Calculate Percentiles helper
  function getPercentile(arr: number[], pct: number): number {
    const sorted = [...arr].sort((a, b) => a - b);
    const idx = Math.floor((pct / 100) * (sorted.length - 1));
    return sorted[idx];
  }

  // Compute 5th, 50th, 95th percentile lines across trajectory points
  const p5Line: number[] = [];
  const p50Line: number[] = [];
  const p95Line: number[] = [];

  for (let p = 0; p < numSamplePoints; p++) {
    const slice = trajectoryMatrix[p];
    p5Line.push(Number(getPercentile(slice, 5).toFixed(2)));
    p50Line.push(Number(getPercentile(slice, 50).toFixed(2)));
    p95Line.push(Number(getPercentile(slice, 95).toFixed(2)));
  }

  // Drawdown distribution buckets
  const sortedDrawdowns = allMaxDrawdowns.map(Math.abs);
  const buckets = [
    { label: '< 10%', min: 0, max: 10, count: 0, percent: 0 },
    { label: '10% - 15%', min: 10, max: 15, count: 0, percent: 0 },
    { label: '15% - 20%', min: 15, max: 20, count: 0, percent: 0 },
    { label: '20% - 25%', min: 20, max: 25, count: 0, percent: 0 },
    { label: '25% - 35%', min: 25, max: 35, count: 0, percent: 0 },
    { label: '> 35%', min: 35, max: 1000, count: 0, percent: 0 },
  ];

  for (const dd of sortedDrawdowns) {
    for (const b of buckets) {
      if (dd >= b.min && dd < b.max) {
        b.count++;
        break;
      }
    }
  }
  for (const b of buckets) {
    b.percent = Number(((b.count / iterations) * 100).toFixed(1));
  }

  const failureProbabilityPercent = Number(((failedPathsCount / iterations) * 100).toFixed(1));
  const negativeReturnProbabilityPercent = Number(((negativeReturnPathsCount / iterations) * 100).toFixed(1));

  return {
    config,
    totalPaths: iterations,
    failedPaths: failedPathsCount,
    failureProbabilityPercent,
    negativeReturnProbabilityPercent,
    medianMaxDrawdown: Number(getPercentile(allMaxDrawdowns, 50).toFixed(2)),
    percentile95MaxDrawdown: Number(getPercentile(allMaxDrawdowns, 5).toFixed(2)), // 5th percentile of negative numbers is 95% worst
    percentile99MaxDrawdown: Number(getPercentile(allMaxDrawdowns, 1).toFixed(2)),
    medianTerminalEquity: Number(getPercentile(allTerminalEquities, 50).toFixed(2)),
    percentile5TerminalEquity: Number(getPercentile(allTerminalEquities, 5).toFixed(2)),
    percentile95TerminalEquity: Number(getPercentile(allTerminalEquities, 95).toFixed(2)),
    medianSharpe: Number(getPercentile(allSharpes, 50).toFixed(2)),
    percentile5Sharpe: Number(getPercentile(allSharpes, 5).toFixed(2)),
    maxConsecutiveLossesExpected: maxConsecLossObserved,
    samplePaths,
    percentileLines: {
      p5: p5Line,
      p50: p50Line,
      p95: p95Line,
    },
    drawdownDistribution: buckets,
  };
}
