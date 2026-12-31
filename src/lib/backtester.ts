/**
 * Axiom Quant AI - High-Precision Backtesting Engine
 * Simulates systematic trading strategies on historical price series with commission,
 * slippage, position sizing, stop-loss/take-profit, and risk-adjusted metrics.
 */

import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
  BacktestResult,
  Trade,
  DailyPerformancePoint,
  MonthlyReturn,
  BacktestMetrics,
  ExitReason,
  RuleCondition,
} from '../types/quant';
import { IndicatorCache } from './indicators';
import { computeSystematicEdge } from './edgeModel';

export class BacktestEngine {
  private bars: OHLCVBar[];
  private benchmarkBars: OHLCVBar[];
  private strategy: TradingStrategy;
  private params: BacktestParameters;
  private cache: IndicatorCache;

  constructor(
    bars: OHLCVBar[],
    strategy: TradingStrategy,
    params: BacktestParameters,
    benchmarkBars?: OHLCVBar[]
  ) {
    this.bars = bars;
    this.strategy = strategy;
    this.params = params;
    this.cache = new IndicatorCache(bars);
    this.benchmarkBars = benchmarkBars || bars; // Defaults to asset's own buy-and-hold if no separate benchmark
  }

  /**
   * Evaluates a single rule condition at bar index i
   */
  private evaluateCondition(cond: RuleCondition, i: number): boolean {
    if (i < 1) return false;

    const leftSeries = this.cache.getSeries(cond.leftIndicator, cond.leftPeriod || 14);
    const leftCurrent = leftSeries[i];
    const leftPrev = leftSeries[i - 1];

    if (leftCurrent === null) return false;

    let rightCurrent: number;
    let rightPrev: number;

    if (cond.rightType === 'INDICATOR' && cond.rightIndicator) {
      const rightSeries = this.cache.getSeries(cond.rightIndicator, cond.rightPeriod || 14);
      if (rightSeries[i] === null) return false;
      rightCurrent = rightSeries[i]!;
      rightPrev = rightSeries[i - 1] ?? rightCurrent;
    } else {
      rightCurrent = cond.rightValue ?? 0;
      rightPrev = cond.rightValue ?? 0;
    }

    switch (cond.operator) {
      case 'GREATER_THAN':
        return leftCurrent > rightCurrent;
      case 'LESS_THAN':
        return leftCurrent < rightCurrent;
      case 'CROSS_OVER':
        return (leftPrev ?? leftCurrent) <= rightPrev && leftCurrent > rightCurrent;
      case 'CROSS_UNDER':
        return (leftPrev ?? leftCurrent) >= rightPrev && leftCurrent < rightCurrent;
      case 'EQUALS':
        return Math.abs(leftCurrent - rightCurrent) < 0.0001;
      default:
        return false;
    }
  }

  /**
   * Evaluates if entry rules trigger at bar i
   */
  private checkEntrySignal(i: number): boolean {
    if (this.strategy.entryRules.length === 0) return false;

    if (this.strategy.entryLogic === 'ALL') {
      return this.strategy.entryRules.every(rule => this.evaluateCondition(rule, i));
    } else {
      return this.strategy.entryRules.some(rule => this.evaluateCondition(rule, i));
    }
  }

  /**
   * Evaluates if exit rules trigger at bar i
   */
  private checkExitSignal(i: number): boolean {
    if (this.strategy.exitRules.length === 0) return false;

    if (this.strategy.exitLogic === 'ALL') {
      return this.strategy.exitRules.every(rule => this.evaluateCondition(rule, i));
    } else {
      return this.strategy.exitRules.some(rule => this.evaluateCondition(rule, i));
    }
  }

  /**
   * Runs the full historical backtest simulation
   */
  public run(): BacktestResult {
    const startTime = performance.now();
    const bars = this.bars;
    const n = bars.length;

    let cash = this.params.initialCapital;
    let currentPosition: {
      direction: 'LONG' | 'SHORT';
      shares: number;
      entryIndex: number;
      entryDate: string;
      entryPrice: number;
      entryNotional: number;
      stopLossPrice?: number;
      takeProfitPrice?: number;
      highestPriceSinceEntry: number;
      lowestPriceSinceEntry: number;
    } | null = null;

    const trades: Trade[] = [];
    const equityCurve: DailyPerformancePoint[] = [];

    let highWatermark = this.params.initialCapital;
    let totalCommissions = 0;
    let totalSlippage = 0;

    // Benchmark initial tracking
    const benchmarkStartClose = this.benchmarkBars[0]?.close || 1;
    let benchmarkHighWatermark = this.params.initialCapital;

    // Pre-calculate ATR if needed for risk management
    const atrSeries = this.cache.getSeries('ATR', 14);

    // Pending signal queued from prior bar's close -> executes at next bar's open (zero same-bar look-ahead)
    let pendingAction: 'ENTER_LONG' | 'EXIT_RULE' | null = null;

    for (let i = 0; i < n; i++) {
      const bar = bars[i];

      // 1. Execute Pending Signal from Bar (i - 1) Close at Bar i Open (Next-Bar Open Execution)
      if (pendingAction === 'EXIT_RULE' && currentPosition) {
        const fillPrice = this.calculateFillPrice(bar.open, 'SELL');
        this.closePosition(currentPosition, i, bar.date, fillPrice, 'EXIT_RULE', trades, (comm, slip) => {
          cash += currentPosition!.shares * fillPrice - comm;
          totalCommissions += comm;
          totalSlippage += slip;
        });
        currentPosition = null;
      } else if (pendingAction === 'ENTER_LONG' && !currentPosition) {
        const fillPrice = this.calculateFillPrice(bar.open, 'BUY');
        const priorAtr = i > 0 ? (atrSeries[i - 1] ?? fillPrice * 0.02) : fillPrice * 0.02;
        const shares = this.calculatePositionSize(cash, fillPrice, priorAtr);

        if (shares > 0) {
          const notional = shares * fillPrice;
          const comm = this.calculateCommission(notional);
          const slip = this.calculateExecutionCost(notional);

          if (cash >= notional + comm) {
            cash -= notional + comm;
            totalCommissions += comm;
            totalSlippage += slip;

            const stops = this.calculateStops('LONG', fillPrice, priorAtr);

            currentPosition = {
              direction: 'LONG',
              shares,
              entryIndex: i,
              entryDate: bar.date,
              entryPrice: fillPrice,
              entryNotional: notional,
              stopLossPrice: stops.stopLoss,
              takeProfitPrice: stops.takeProfit,
              highestPriceSinceEntry: fillPrice,
              lowestPriceSinceEntry: fillPrice,
            };
          }
        }
      }
      pendingAction = null;

      // 2. Check Intra-Bar Risk Limits (Conservative Worst-Case Sequencing: SL / Trailing Stop BEFORE TP)
      if (currentPosition) {
        let exitReason: ExitReason | null = null;
        let exitPrice = bar.close;

        // 2a. Trailing Stop evaluated using PRIOR-BAR highestPriceSinceEntry (never assume bar.high precedes bar.low)
        if (this.strategy.risk.stopLossType === 'TRAILING_PERCENT' && currentPosition.direction === 'LONG') {
          const trailingStop =
            currentPosition.highestPriceSinceEntry * (1 - this.strategy.risk.stopLossValue / 100);
          if (bar.low <= trailingStop) {
            exitReason = 'TRAILING_STOP';
            exitPrice = Math.min(bar.open, trailingStop); // adverse gap-through fill
          }
        }

        // 2b. Fixed Stop Loss (evaluated BEFORE Take Profit when intrabar order is unknown)
        if (!exitReason && currentPosition.stopLossPrice) {
          if (currentPosition.direction === 'LONG' && bar.low <= currentPosition.stopLossPrice) {
            exitReason = 'STOP_LOSS';
            exitPrice = Math.min(bar.open, currentPosition.stopLossPrice); // adverse gap-through fill
          }
        }

        // 2c. Take Profit (conservative limit fill — no favorable gap-through bonus assumed)
        if (!exitReason && currentPosition.takeProfitPrice) {
          if (currentPosition.direction === 'LONG' && bar.high >= currentPosition.takeProfitPrice) {
            exitReason = 'TAKE_PROFIT';
            exitPrice = currentPosition.takeProfitPrice;
          }
        }

        // 2d. Max Holding Period (Time Stop at bar close)
        if (!exitReason && this.strategy.risk.maxHoldingBars) {
          if (i - currentPosition.entryIndex >= this.strategy.risk.maxHoldingBars) {
            exitReason = 'TIME_STOP';
            exitPrice = bar.close;
          }
        }

        // Update excursion watermarks AFTER checking stops for this bar
        currentPosition.highestPriceSinceEntry = Math.max(currentPosition.highestPriceSinceEntry, bar.high);
        currentPosition.lowestPriceSinceEntry = Math.min(currentPosition.lowestPriceSinceEntry, bar.low);

        // If risk exit triggered, execute immediately at adverse fill price
        if (exitReason) {
          const fillPrice = this.calculateFillPrice(exitPrice, 'SELL');
          this.closePosition(currentPosition, i, bar.date, fillPrice, exitReason, trades, (comm, slip) => {
            cash += currentPosition!.shares * fillPrice - comm;
            totalCommissions += comm;
            totalSlippage += slip;
          });
          currentPosition = null;
        }
      }

      // 3. Evaluate Strategy Signals at Bar i Close -> Queue for Bar (i + 1) Open
      const hasEntrySignal = this.checkEntrySignal(i);
      const hasExitSignal = this.checkExitSignal(i);

      if (currentPosition && hasExitSignal) {
        pendingAction = 'EXIT_RULE';
      } else if (!currentPosition && hasEntrySignal) {
        pendingAction = 'ENTER_LONG';
      }

      // 4. Mark-to-Market Valuation at End of Bar
      const positionValue = currentPosition ? currentPosition.shares * bar.close : 0;
      const portfolioValue = cash + positionValue;

      highWatermark = Math.max(highWatermark, portfolioValue);
      const drawdownPercent = highWatermark > 0 ? ((portfolioValue - highWatermark) / highWatermark) * 100 : 0;

      const prevPortfolioValue = i > 0 ? equityCurve[i - 1].portfolioValue : this.params.initialCapital;
      const dailyReturn = prevPortfolioValue > 0 ? (portfolioValue - prevPortfolioValue) / prevPortfolioValue : 0;
      const cumulativeReturn = ((portfolioValue - this.params.initialCapital) / this.params.initialCapital) * 100;

      // Benchmark valuation
      const benchClose = this.benchmarkBars[i]?.close || bar.close;
      const benchmarkValue = (benchClose / benchmarkStartClose) * this.params.initialCapital;
      benchmarkHighWatermark = Math.max(benchmarkHighWatermark, benchmarkValue);
      const benchmarkDrawdown = benchmarkHighWatermark > 0 ? ((benchmarkValue - benchmarkHighWatermark) / benchmarkHighWatermark) * 100 : 0;
      const prevBenchValue = i > 0 ? equityCurve[i - 1].benchmarkValue : this.params.initialCapital;
      const benchmarkReturn = prevBenchValue > 0 ? (benchmarkValue - prevBenchValue) / prevBenchValue : 0;
      const benchmarkCumulativeReturn = ((benchmarkValue - this.params.initialCapital) / this.params.initialCapital) * 100;

      equityCurve.push({
        date: bar.date,
        barIndex: i,
        portfolioValue: Number(portfolioValue.toFixed(2)),
        cash: Number(cash.toFixed(2)),
        invested: Number(positionValue.toFixed(2)),
        dailyReturn,
        cumulativeReturn: Number(cumulativeReturn.toFixed(3)),
        drawdownPercent: Number(drawdownPercent.toFixed(3)),
        highWatermark: Number(highWatermark.toFixed(2)),
        benchmarkValue: Number(benchmarkValue.toFixed(2)),
        benchmarkReturn,
        benchmarkCumulativeReturn: Number(benchmarkCumulativeReturn.toFixed(3)),
        benchmarkDrawdown: Number(benchmarkDrawdown.toFixed(3)),
        activePositions: currentPosition ? 1 : 0,
      });
    }

    // Close any remaining open position at final bar close for clean reconciliation
    if (currentPosition) {
      const lastBar = bars[n - 1];
      const fillPrice = this.calculateFillPrice(lastBar.close, 'SELL');
      this.closePosition(currentPosition, n - 1, lastBar.date, fillPrice, 'END_OF_SIMULATION', trades, (comm, slip) => {
        cash += currentPosition!.shares * fillPrice - comm;
        totalCommissions += comm;
        totalSlippage += slip;
      });
      currentPosition = null;
    }

    // 5. Calculate Comprehensive Quantitative Metrics
    const metrics = this.computeMetrics(equityCurve, trades, totalCommissions, totalSlippage);
    const monthlyReturns = this.computeMonthlyReturns(equityCurve);
    const executionTimeMs = performance.now() - startTime;

    return {
      strategy: this.strategy,
      parameters: this.params,
      symbol: bars[0] ? (bars === this.benchmarkBars ? 'ACTIVE_ASSET' : this.params.benchmarkSymbol) : 'DATA',
      datasetLength: n,
      metrics,
      equityCurve,
      trades,
      monthlyReturns,
      executionTimeMs: Number(executionTimeMs.toFixed(2)),
      edgeReport: computeSystematicEdge(trades, metrics, this.strategy),
    };
  }

  private getHalfSpreadBps(): number {
    const spreadBps = typeof (this.params as any).spreadBps === 'number' ? (this.params as any).spreadBps : 2;
    return Math.max(0, spreadBps) / 2;
  }

  private calculateExecutionCost(notional: number): number {
    const totalCostBps = this.getHalfSpreadBps() + Math.max(0, this.params.slippageBps);
    return notional * (totalCostBps / 10000);
  }

  private calculateFillPrice(rawPrice: number, action: 'BUY' | 'SELL'): number {
    // Separate bid/ask half-spread + adverse slippage
    const totalFraction = (this.getHalfSpreadBps() + Math.max(0, this.params.slippageBps)) / 10000;
    if (action === 'BUY') {
      return Number((rawPrice * (1 + totalFraction)).toFixed(4));
    } else {
      return Number((rawPrice * (1 - totalFraction)).toFixed(4));
    }
  }

  private calculateCommission(notional: number): number {
    const bpsComm = notional * (this.params.commissionBps / 10000);
    return Number((bpsComm + this.params.commissionFixedPerTrade).toFixed(2));
  }

  private calculatePositionSize(availableCash: number, fillPrice: number, currentAtr: number): number {
    if (fillPrice <= 0 || availableCash <= 0) return 0;

    let targetNotional = availableCash;

    if (this.strategy.sizing.type === 'PERCENT_EQUITY') {
      const pct = Math.min(100, Math.max(1, this.strategy.sizing.value)) / 100;
      targetNotional = availableCash * pct;
    } else if (this.strategy.sizing.type === 'FIXED_CASH') {
      targetNotional = Math.min(availableCash, this.strategy.sizing.value);
    } else if (this.strategy.sizing.type === 'VOLATILITY_TARGET') {
      // Risk 1% of equity per trade, stop distance approximated by 2x ATR
      const dollarRisk = availableCash * 0.01;
      const stopDistance = Math.max(0.1, currentAtr * 2.0);
      const sharesToRisk = dollarRisk / stopDistance;
      targetNotional = Math.min(availableCash, sharesToRisk * fillPrice);
    }

    const shares = Math.floor(targetNotional / fillPrice);
    return Math.max(0, shares);
  }

  private calculateStops(direction: 'LONG', fillPrice: number, currentAtr: number): { stopLoss?: number; takeProfit?: number } {
    let stopLoss: number | undefined;
    let takeProfit: number | undefined;

    // Stop Loss
    if (this.strategy.risk.stopLossType === 'PERCENT' && this.strategy.risk.stopLossValue > 0) {
      stopLoss = fillPrice * (1 - this.strategy.risk.stopLossValue / 100);
    } else if (this.strategy.risk.stopLossType === 'ATR' && this.strategy.risk.stopLossValue > 0) {
      stopLoss = fillPrice - currentAtr * this.strategy.risk.stopLossValue;
    }

    // Take Profit
    if (this.strategy.risk.takeProfitType === 'PERCENT' && this.strategy.risk.takeProfitValue > 0) {
      takeProfit = fillPrice * (1 + this.strategy.risk.takeProfitValue / 100);
    } else if (this.strategy.risk.takeProfitType === 'ATR' && this.strategy.risk.takeProfitValue > 0) {
      takeProfit = fillPrice + currentAtr * this.strategy.risk.takeProfitValue;
    } else if (this.strategy.risk.takeProfitType === 'RISK_REWARD' && stopLoss) {
      const riskDistance = fillPrice - stopLoss;
      takeProfit = fillPrice + riskDistance * (this.strategy.risk.takeProfitValue || 2.0);
    }

    return {
      stopLoss: stopLoss ? Number(stopLoss.toFixed(2)) : undefined,
      takeProfit: takeProfit ? Number(takeProfit.toFixed(2)) : undefined,
    };
  }

  private closePosition(
    pos: NonNullable<any>,
    exitIndex: number,
    exitDate: string,
    exitPrice: number,
    reason: ExitReason,
    trades: Trade[],
    callback: (comm: number, slip: number) => void
  ) {
    const exitNotional = pos.shares * exitPrice;
    const comm = this.calculateCommission(exitNotional);
    const slip = exitNotional * (this.params.slippageBps / 10000);

    const grossPnl = pos.direction === 'LONG'
      ? (exitPrice - pos.entryPrice) * pos.shares
      : (pos.entryPrice - exitPrice) * pos.shares;

    const netPnl = grossPnl - comm;
    const pnlPercent = (netPnl / pos.entryNotional) * 100;
    const holdingBars = exitIndex - pos.entryIndex;

    callback(comm, slip);

    trades.push({
      id: `TR-${trades.length + 1}`,
      entryIndex: pos.entryIndex,
      entryDate: pos.entryDate,
      entryPrice: pos.entryPrice,
      exitIndex,
      exitDate,
      exitPrice,
      direction: pos.direction,
      shares: pos.shares,
      entryNotional: Number(pos.entryNotional.toFixed(2)),
      exitNotional: Number(exitNotional.toFixed(2)),
      pnl: Number(netPnl.toFixed(2)),
      pnlPercent: Number(pnlPercent.toFixed(2)),
      commissions: Number(comm.toFixed(2)),
      slippage: Number(slip.toFixed(2)),
      holdingBars,
      exitReason: reason,
    });
  }

  private computeMetrics(
    curve: DailyPerformancePoint[],
    trades: Trade[],
    totalCommissions: number,
    totalSlippage: number
  ): BacktestMetrics {
    const initial = this.params.initialCapital;
    const finalVal = curve[curve.length - 1]?.portfolioValue || initial;
    const totalReturnPercent = ((finalVal - initial) / initial) * 100;

    const numDays = curve.length;
    const years = Math.max(0.08, numDays / 252);
    const cagr = (Math.pow(Math.max(0.001, finalVal / initial), 1 / years) - 1) * 100;

    // Benchmark comparison
    const benchInitial = initial;
    const benchFinal = curve[curve.length - 1]?.benchmarkValue || initial;
    const benchmarkTotalReturn = ((benchFinal - benchInitial) / benchInitial) * 100;
    const benchmarkCagr = (Math.pow(Math.max(0.001, benchFinal / benchInitial), 1 / years) - 1) * 100;

    // Daily returns series
    const dailyReturns = curve.map(c => c.dailyReturn);
    const benchDailyReturns = curve.map(c => c.benchmarkReturn);

    // Volatility calculations
    const meanDaily = dailyReturns.reduce((a, b) => a + b, 0) / (dailyReturns.length || 1);
    const varDaily = dailyReturns.reduce((sum, r) => sum + Math.pow(r - meanDaily, 2), 0) / (dailyReturns.length || 1);
    const stdDaily = Math.sqrt(varDaily);
    const annualizedVolatility = stdDaily * Math.sqrt(252) * 100;

    const benchMeanDaily = benchDailyReturns.reduce((a, b) => a + b, 0) / (benchDailyReturns.length || 1);
    const benchVarDaily = benchDailyReturns.reduce((sum, r) => sum + Math.pow(r - benchMeanDaily, 2), 0) / (benchDailyReturns.length || 1);
    const benchmarkVolatility = Math.sqrt(benchVarDaily) * Math.sqrt(252) * 100;

    // Sharpe Ratio (assuming 4.0% annualized risk-free rate)
    const riskFreeDaily = 0.04 / 252;
    const excessDaily = meanDaily - riskFreeDaily;
    const sharpeRatio = stdDaily > 0 ? (excessDaily / stdDaily) * Math.sqrt(252) : 0;

    // Sortino Ratio (downside deviation only)
    const downsideDiffs = dailyReturns.map(r => Math.min(0, r - riskFreeDaily));
    const downsideVar = downsideDiffs.reduce((sum, d) => sum + Math.pow(d, 2), 0) / (downsideDiffs.length || 1);
    const downsideStd = Math.sqrt(downsideVar);
    const sortinoRatio = downsideStd > 0 ? (excessDaily / downsideStd) * Math.sqrt(252) : 0;

    // Max Drawdown
    let maxDrawdownPercent = 0;
    let maxDrawdownDollar = 0;
    let currentDdDays = 0;
    let maxDrawdownDays = 0;

    for (const pt of curve) {
      if (pt.drawdownPercent < maxDrawdownPercent) {
        maxDrawdownPercent = pt.drawdownPercent;
      }
      const dollarDd = pt.highWatermark - pt.portfolioValue;
      if (dollarDd > maxDrawdownDollar) {
        maxDrawdownDollar = dollarDd;
      }

      if (pt.portfolioValue < pt.highWatermark) {
        currentDdDays++;
        if (currentDdDays > maxDrawdownDays) {
          maxDrawdownDays = currentDdDays;
        }
      } else {
        currentDdDays = 0;
      }
    }

    const calmarRatio = Math.abs(maxDrawdownPercent) > 0 ? cagr / Math.abs(maxDrawdownPercent) : 0;

    // Benchmark Max Drawdown
    let benchmarkMaxDrawdown = 0;
    for (const pt of curve) {
      if (pt.benchmarkDrawdown < benchmarkMaxDrawdown) {
        benchmarkMaxDrawdown = pt.benchmarkDrawdown;
      }
    }

    // Beta and Alpha vs Benchmark
    let covariance = 0;
    for (let k = 0; k < dailyReturns.length; k++) {
      covariance += (dailyReturns[k] - meanDaily) * (benchDailyReturns[k] - benchMeanDaily);
    }
    covariance = covariance / (dailyReturns.length || 1);
    const beta = benchVarDaily > 0 ? covariance / benchVarDaily : 1.0;
    const alphaAnnualized = cagr - (4.0 + beta * (benchmarkCagr - 4.0));

    // Information Ratio
    const trackingDiffs = dailyReturns.map((r, idx) => r - benchDailyReturns[idx]);
    const meanTracking = trackingDiffs.reduce((a, b) => a + b, 0) / (trackingDiffs.length || 1);
    const trackingVar = trackingDiffs.reduce((sum, d) => sum + Math.pow(d - meanTracking, 2), 0) / (trackingDiffs.length || 1);
    const trackingError = Math.sqrt(trackingVar) * Math.sqrt(252);
    const activeReturn = (cagr - benchmarkCagr) / 100;
    const informationRatio = trackingError > 0 ? activeReturn / trackingError : 0;

    // Trade statistics
    const totalTrades = trades.length;
    const winningTrades = trades.filter(t => t.pnl > 0);
    const losingTrades = trades.filter(t => t.pnl <= 0);

    const winRatePercent = totalTrades > 0 ? (winningTrades.length / totalTrades) * 100 : 0;
    const grossProfits = winningTrades.reduce((sum, t) => sum + t.pnl, 0);
    const grossLosses = Math.abs(losingTrades.reduce((sum, t) => sum + t.pnl, 0));
    const profitFactor = grossLosses > 0 ? grossProfits / grossLosses : (grossProfits > 0 ? 99.0 : 0);

    const avgWinPercent = winningTrades.length > 0
      ? winningTrades.reduce((s, t) => s + t.pnlPercent, 0) / winningTrades.length
      : 0;
    const avgLossPercent = losingTrades.length > 0
      ? Math.abs(losingTrades.reduce((s, t) => s + t.pnlPercent, 0) / losingTrades.length)
      : 0;
    const winLossRatio = avgLossPercent > 0 ? avgWinPercent / avgLossPercent : avgWinPercent;

    const avgTradePnl = totalTrades > 0 ? trades.reduce((s, t) => s + t.pnl, 0) / totalTrades : 0;
    const avgTradeReturnPercent = totalTrades > 0 ? trades.reduce((s, t) => s + t.pnlPercent, 0) / totalTrades : 0;

    const winProb = winRatePercent / 100;
    const expectancyPercent = winProb * avgWinPercent - (1 - winProb) * avgLossPercent;

    const daysWithPosition = curve.filter(c => c.activePositions > 0).length;
    const timeInMarketPercent = (daysWithPosition / (curve.length || 1)) * 100;

    // Largest win & loss
    const largestWinPercent = trades.length > 0 ? Math.max(...trades.map(t => t.pnlPercent)) : 0;
    const largestLossPercent = trades.length > 0 ? Math.min(...trades.map(t => t.pnlPercent)) : 0;

    // Consecutive wins / losses
    let maxConsecWins = 0, currWins = 0;
    let maxConsecLosses = 0, currLosses = 0;
    for (const t of trades) {
      if (t.pnl > 0) {
        currWins++;
        currLosses = 0;
        if (currWins > maxConsecWins) maxConsecWins = currWins;
      } else {
        currLosses++;
        currWins = 0;
        if (currLosses > maxConsecLosses) maxConsecLosses = currLosses;
      }
    }

    // Skewness and Kurtosis of daily returns
    let m3 = 0, m4 = 0;
    for (const r of dailyReturns) {
      m3 += Math.pow((r - meanDaily) / (stdDaily || 1), 3);
      m4 += Math.pow((r - meanDaily) / (stdDaily || 1), 4);
    }
    const dailyReturnSkewness = dailyReturns.length > 0 ? m3 / dailyReturns.length : 0;
    const dailyReturnKurtosis = dailyReturns.length > 0 ? (m4 / dailyReturns.length) - 3 : 0; // Excess kurtosis

    return {
      initialCapital: initial,
      finalCapital: Number(finalVal.toFixed(2)),
      totalReturnPercent: Number(totalReturnPercent.toFixed(2)),
      cagr: Number(cagr.toFixed(2)),
      benchmarkTotalReturn: Number(benchmarkTotalReturn.toFixed(2)),
      benchmarkCagr: Number(benchmarkCagr.toFixed(2)),
      alphaAnnualized: Number(alphaAnnualized.toFixed(2)),
      beta: Number(beta.toFixed(2)),
      sharpeRatio: Number(sharpeRatio.toFixed(2)),
      sortinoRatio: Number(sortinoRatio.toFixed(2)),
      calmarRatio: Number(calmarRatio.toFixed(2)),
      informationRatio: Number(informationRatio.toFixed(2)),
      annualizedVolatility: Number(annualizedVolatility.toFixed(2)),
      benchmarkVolatility: Number(benchmarkVolatility.toFixed(2)),
      maxDrawdownPercent: Number(maxDrawdownPercent.toFixed(2)),
      maxDrawdownDollar: Number(maxDrawdownDollar.toFixed(2)),
      maxDrawdownDays,
      benchmarkMaxDrawdown: Number(benchmarkMaxDrawdown.toFixed(2)),
      totalTrades,
      winRatePercent: Number(winRatePercent.toFixed(2)),
      winningTrades: winningTrades.length,
      losingTrades: losingTrades.length,
      profitFactor: Number(profitFactor.toFixed(2)),
      winLossRatio: Number(winLossRatio.toFixed(2)),
      avgTradePnl: Number(avgTradePnl.toFixed(2)),
      avgTradeReturnPercent: Number(avgTradeReturnPercent.toFixed(2)),
      avgWinPercent: Number(avgWinPercent.toFixed(2)),
      avgLossPercent: Number(avgLossPercent.toFixed(2)),
      expectancyPercent: Number(expectancyPercent.toFixed(2)),
      timeInMarketPercent: Number(timeInMarketPercent.toFixed(2)),
      totalCommissions: Number(totalCommissions.toFixed(2)),
      totalSlippage: Number(totalSlippage.toFixed(2)),
      largestWinPercent: Number(largestWinPercent.toFixed(2)),
      largestLossPercent: Number(largestLossPercent.toFixed(2)),
      consecutiveWins: maxConsecWins,
      consecutiveLosses: maxConsecLosses,
      dailyReturnSkewness: Number(dailyReturnSkewness.toFixed(3)),
      dailyReturnKurtosis: Number(dailyReturnKurtosis.toFixed(3)),
    };
  }

  private computeMonthlyReturns(curve: DailyPerformancePoint[]): MonthlyReturn[] {
    const monthlyGroups = new Map<string, { startVal: number; endVal: number; startBench: number; endBench: number; year: number; month: number }>();

    for (const pt of curve) {
      const d = new Date(pt.date);
      const year = d.getFullYear();
      const month = d.getMonth();
      const key = `${year}-${month}`;

      if (!monthlyGroups.has(key)) {
        monthlyGroups.set(key, {
          startVal: pt.portfolioValue,
          endVal: pt.portfolioValue,
          startBench: pt.benchmarkValue,
          endBench: pt.benchmarkValue,
          year,
          month,
        });
      } else {
        const item = monthlyGroups.get(key)!;
        item.endVal = pt.portfolioValue;
        item.endBench = pt.benchmarkValue;
      }
    }

    const result: MonthlyReturn[] = [];
    for (const item of monthlyGroups.values()) {
      const stratRet = item.startVal > 0 ? ((item.endVal - item.startVal) / item.startVal) * 100 : 0;
      const benchRet = item.startBench > 0 ? ((item.endBench - item.startBench) / item.startBench) * 100 : 0;
      result.push({
        year: item.year,
        month: item.month,
        strategyReturn: Number(stratRet.toFixed(2)),
        benchmarkReturn: Number(benchRet.toFixed(2)),
      });
    }

    return result.sort((a, b) => a.year !== b.year ? a.year - b.year : a.month - b.month);
  }
}
