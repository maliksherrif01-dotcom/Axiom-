/**
 * Axiom Quant AI - Dynamic Grid Strategy Engine
 * Adapts grid rung spacing, inventory limits, and geometric thresholds dynamically
 * based on real-time ATR volatility and market regime.
 */

import { OHLCVBar, DynamicGridConfig } from '../types/quant';
import { calculateATR, calculateEMA } from './indicators';

export interface GridRung {
  levelIndex: number;
  type: 'BUY' | 'SELL';
  targetPrice: number;
  allocatedCapital: number;
  filled: boolean;
  fillPrice?: number;
  fillDate?: string;
}

export interface DynamicGridSimulationResult {
  config: DynamicGridConfig;
  totalGridTrades: number;
  gridCashYieldPercent: number; // Cumulative return purely from grid oscillations
  realizedGridPnl: number;
  maxInventoryDrawdownPercent: number;
  currentActiveRungs: GridRung[];
  gridCenterPrice: number;
  gridSpacingDollar: number;
  gridSpacingPercent: number;
  gridUpperBand: number;
  gridLowerBand: number;
  volatilityRegime: 'LOW_VOL_TIGHT_GRID' | 'NORMAL_VOL' | 'HIGH_VOL_EXPANDED_GRID';
  inventoryTrajectory: { date: string; inventoryPercent: number; gridYield: number; price: number }[];
}

export function simulateDynamicGrid(
  bars: OHLCVBar[],
  initialCapital: number = 100000,
  config: DynamicGridConfig = {
    enabled: true,
    gridLevels: 8,
    spacingAtrMultiplier: 0.75,
    rebalanceThresholdPercent: 1.5,
    inventoryCapPercent: 50,
    trailingCenter: true,
  }
): DynamicGridSimulationResult {
  if (!bars || bars.length < 20) {
    return {
      config,
      totalGridTrades: 0,
      gridCashYieldPercent: 0,
      realizedGridPnl: 0,
      maxInventoryDrawdownPercent: 0,
      currentActiveRungs: [],
      gridCenterPrice: 100,
      gridSpacingDollar: 1,
      gridSpacingPercent: 1,
      gridUpperBand: 105,
      gridLowerBand: 95,
      volatilityRegime: 'NORMAL_VOL',
      inventoryTrajectory: [],
    };
  }

  const atrs = calculateATR(bars, 14);
  const closes = bars.map((b) => b.close);
  const emas = calculateEMA(closes, 20);

  const inventoryTrajectory: { date: string; inventoryPercent: number; gridYield: number; price: number }[] = [];
  let realizedGridPnl = 0;
  let totalGridTrades = 0;
  let activePositions: { entryPrice: number; sizeDollar: number; rungIndex: number }[] = [];

  const maxInventoryDollars = (config.inventoryCapPercent / 100) * initialCapital;
  const capitalPerRung = maxInventoryDollars / (config.gridLevels / 2);

  let currentCenter = emas[19] || bars[19].close;
  let currentAtr = atrs[19] || bars[19].close * 0.015;
  let spacing = Math.max(0.2, currentAtr * config.spacingAtrMultiplier);

  for (let i = 20; i < bars.length; i++) {
    const bar = bars[i];
    const atr = atrs[i] || currentAtr;
    const ema = emas[i] || bar.close;

    // Update trailing center if enabled
    if (config.trailingCenter) {
      if (Math.abs(bar.close - currentCenter) > spacing * (config.gridLevels / 2)) {
        currentCenter = ema;
        spacing = Math.max(0.2, atr * config.spacingAtrMultiplier);
      }
    }

    // Generate active grid rungs for this bar
    const half = Math.floor(config.gridLevels / 2);

    // Check fills on buys
    for (let k = 1; k <= half; k++) {
      const buyPrice = currentCenter - k * spacing;
      if (bar.low <= buyPrice && activePositions.filter((p) => p.rungIndex === -k).length === 0) {
        // Buy rung filled
        activePositions.push({
          entryPrice: buyPrice,
          sizeDollar: capitalPerRung,
          rungIndex: -k,
        });
      }
    }

    // Check unwinds on sells
    const remainingPositions: typeof activePositions = [];
    for (const pos of activePositions) {
      const targetSellPrice = pos.entryPrice + spacing;
      if (bar.high >= targetSellPrice) {
        // Filled with profit = spacing / entryPrice * sizeDollar
        const profit = (spacing / pos.entryPrice) * pos.sizeDollar;
        realizedGridPnl += profit;
        totalGridTrades++;
      } else {
        remainingPositions.push(pos);
      }
    }
    activePositions = remainingPositions;

    const currentInventory = activePositions.reduce((acc, p) => acc + p.sizeDollar, 0);
    const inventoryPercent = Number(((currentInventory / initialCapital) * 100).toFixed(1));
    const gridYield = Number(((realizedGridPnl / initialCapital) * 100).toFixed(2));

    if (i % 2 === 0 || i === bars.length - 1) {
      inventoryTrajectory.push({
        date: bar.date,
        inventoryPercent,
        gridYield,
        price: bar.close,
      });
    }
  }

  const lastBar = bars[bars.length - 1];
  const lastAtr = atrs[atrs.length - 1] || lastBar.close * 0.015;
  const finalSpacing = Math.max(0.2, lastAtr * config.spacingAtrMultiplier);
  const finalCenter = currentCenter;

  const currentActiveRungs: GridRung[] = [];
  const half = Math.floor(config.gridLevels / 2);

  // Buy rungs
  for (let k = half; k >= 1; k--) {
    currentActiveRungs.push({
      levelIndex: -k,
      type: 'BUY',
      targetPrice: Number((finalCenter - k * finalSpacing).toFixed(2)),
      allocatedCapital: Math.round(capitalPerRung),
      filled: activePositions.some((p) => p.rungIndex === -k),
    });
  }

  // Sell rungs
  for (let k = 1; k <= half; k++) {
    currentActiveRungs.push({
      levelIndex: k,
      type: 'SELL',
      targetPrice: Number((finalCenter + k * finalSpacing).toFixed(2)),
      allocatedCapital: Math.round(capitalPerRung),
      filled: false,
    });
  }

  const gridCashYieldPercent = Number(((realizedGridPnl / initialCapital) * 100).toFixed(2));
  const maxInventoryDrawdownPercent = Number((finalSpacing * half / finalCenter * 100).toFixed(1));

  let volatilityRegime: DynamicGridSimulationResult['volatilityRegime'] = 'NORMAL_VOL';
  if (lastAtr / lastBar.close < 0.012) {
    volatilityRegime = 'LOW_VOL_TIGHT_GRID';
  } else if (lastAtr / lastBar.close > 0.028) {
    volatilityRegime = 'HIGH_VOL_EXPANDED_GRID';
  }

  return {
    config,
    totalGridTrades,
    gridCashYieldPercent,
    realizedGridPnl: Math.round(realizedGridPnl),
    maxInventoryDrawdownPercent,
    currentActiveRungs,
    gridCenterPrice: Number(finalCenter.toFixed(2)),
    gridSpacingDollar: Number(finalSpacing.toFixed(2)),
    gridSpacingPercent: Number(((finalSpacing / finalCenter) * 100).toFixed(2)),
    gridUpperBand: Number((finalCenter + half * finalSpacing).toFixed(2)),
    gridLowerBand: Number((finalCenter - half * finalSpacing).toFixed(2)),
    volatilityRegime,
    inventoryTrajectory,
  };
}
