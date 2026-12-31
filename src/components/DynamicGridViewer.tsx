/**
 * Axiom Quant AI - Dynamic Grid Strategy Studio
 * Visualizes dynamic ATR-adaptive grid rungs, volatility regime adaptation,
 * trailing center rebalancing, and realized grid cash yield trajectory.
 */

import React, { useState, useMemo } from 'react';
import { OHLCVBar, TradingStrategy, DynamicGridConfig } from '../types/quant';
import { simulateDynamicGrid } from '../lib/dynamicGrid';
import { Sliders, Play, TrendingUp, Layers, RefreshCw } from 'lucide-react';

interface DynamicGridViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  initialCapital: number;
  onApplyGridStrategy: (strategy: TradingStrategy) => void;
}

export const DynamicGridViewer: React.FC<DynamicGridViewerProps> = ({
  symbol,
  bars,
  initialCapital,
  onApplyGridStrategy,
}) => {
  const [gridLevels, setGridLevels] = useState<number>(10);
  const [spacingAtr, setSpacingAtr] = useState<number>(0.8);
  const [inventoryCap, setInventoryCap] = useState<number>(50);

  const gridSim = useMemo(() => {
    return simulateDynamicGrid(bars, initialCapital, {
      enabled: true,
      gridLevels,
      spacingAtrMultiplier: spacingAtr,
      rebalanceThresholdPercent: 1.5,
      inventoryCapPercent: inventoryCap,
      trailingCenter: true,
    });
  }, [bars, initialCapital, gridLevels, spacingAtr, inventoryCap]);

  const handleApplyStrategy = () => {
    const gridStrat: TradingStrategy = {
      id: `strat_grid_${Date.now()}`,
      name: `${symbol} Dynamic Volatility-Adjusted Grid (ATR Adaptive)`,
      description: `Autonomous grid model recalculating buy/sell rungs dynamically using ${spacingAtr}x ATR volatility with trailing center.`,
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'grid_r1',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'LESS_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'DYNAMIC_GRID_LOWER',
          rightPeriod: 20,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'grid_x1',
          leftIndicator: 'PRICE_CLOSE',
          operator: 'GREATER_THAN',
          rightType: 'INDICATOR',
          rightIndicator: 'DYNAMIC_GRID_UPPER',
          rightPeriod: 20,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 5.5,
        takeProfitType: 'PERCENT',
        takeProfitValue: 8.0,
        maxHoldingBars: 60,
      },
      sizing: {
        type: 'PERCENT_EQUITY',
        value: 35,
      },
      gridConfig: {
        enabled: true,
        gridLevels,
        spacingAtrMultiplier: spacingAtr,
        rebalanceThresholdPercent: 1.5,
        inventoryCapPercent: inventoryCap,
        trailingCenter: true,
      },
      tags: ['Dynamic Grid', 'Market Making', 'Volatility Harvesting'],
    };

    onApplyGridStrategy(gridStrat);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold text-white tracking-tight">
              Dynamic Volatility Grid Studio: {symbol}
            </span>
            <span className="text-xs text-slate-500 font-mono">[{gridLevels} Active Levels]</span>
          </div>
          <div className="text-xs text-slate-400">
            Autonomous volatility harvesting engine recalculating buy/sell rungs dynamically via ATR.
          </div>
        </div>

        <button
          onClick={handleApplyStrategy}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-cyan-400 hover:bg-cyan-300 rounded-md shadow-sm transition-colors cursor-pointer"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>Backtest Dynamic Grid</span>
        </button>
      </div>

      {/* 4 Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Cumulative Grid Yield</div>
          <div className="text-2xl font-bold text-emerald-400 tabular-nums">
            +{gridSim.gridCashYieldPercent}%
          </div>
          <div className="text-[11px] text-slate-500">Realized: +${gridSim.realizedGridPnl.toLocaleString()}</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Total Oscillation Trades</div>
          <div className="text-2xl font-bold text-white tabular-nums">{gridSim.totalGridTrades} Fills</div>
          <div className="text-[11px] text-slate-500">Inventory cycles completed</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Dynamic Spacing (ΔP)</div>
          <div className="text-2xl font-bold text-cyan-400 tabular-nums">
            ${gridSim.gridSpacingDollar}
          </div>
          <div className="text-[11px] text-slate-500">{gridSim.gridSpacingPercent}% of asset price</div>
        </div>

        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1 font-mono">
          <div className="text-xs text-slate-400">Volatility Regime</div>
          <div className="text-lg font-bold text-[#f59e0b]">
            {gridSim.volatilityRegime.replace(/_/g, ' ')}
          </div>
          <div className="text-[11px] text-slate-500">Center: ${gridSim.gridCenterPrice}</div>
        </div>
      </div>

      {/* Interactive Controls & Current Grid Rungs Table */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Sliders Column */}
        <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 space-y-4 font-mono">
          <h4 className="text-sm font-bold text-white flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <span>Grid Engine Parameters</span>
          </h4>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Grid Rung Levels:</span>
              <span className="font-bold text-white">{gridLevels} Rungs</span>
            </div>
            <input
              type="range"
              min="4"
              max="16"
              step="2"
              value={gridLevels}
              onChange={(e) => setGridLevels(parseInt(e.target.value, 10))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Spacing ATR Multiplier:</span>
              <span className="font-bold text-cyan-400">{spacingAtr}x ATR</span>
            </div>
            <input
              type="range"
              min="0.3"
              max="2.0"
              step="0.1"
              value={spacingAtr}
              onChange={(e) => setSpacingAtr(parseFloat(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-slate-400">Inventory Cap:</span>
              <span className="font-bold text-emerald-400">{inventoryCap}% Equity</span>
            </div>
            <input
              type="range"
              min="20"
              max="80"
              step="5"
              value={inventoryCap}
              onChange={(e) => setInventoryCap(parseInt(e.target.value, 10))}
              className="w-full accent-emerald-400 cursor-pointer"
            />
          </div>

          <div className="pt-2 border-t border-slate-800/80 text-[11px] text-slate-500">
            Grid spacing automatically widens during volatility expansions to prevent premature fill exhaustion.
          </div>
        </div>

        {/* Current Active Rungs Column */}
        <div className="lg:col-span-2 p-5 rounded-lg bg-slate-900/40 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-white">Active Grid Ladder Order Book</span>
            <span className="text-slate-400 text-[11px]">
              Center: <strong className="text-cyan-400">${gridSim.gridCenterPrice}</strong> · Range: ${gridSim.gridLowerBand} - ${gridSim.gridUpperBand}
            </span>
          </div>

          <div className="overflow-x-auto max-h-56 overflow-y-auto border border-slate-800 rounded bg-slate-950/70">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="p-2">LEVEL</th>
                  <th className="p-2">TYPE</th>
                  <th className="p-2 text-right">TARGET PRICE</th>
                  <th className="p-2 text-right">ALLOCATED</th>
                  <th className="p-2 text-right">STATUS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-[11px]">
                {gridSim.currentActiveRungs.map((rung) => (
                  <tr key={rung.levelIndex} className="hover:bg-slate-900/40">
                    <td className="p-2 text-slate-400 font-bold">
                      {rung.levelIndex > 0 ? `+${rung.levelIndex}` : rung.levelIndex}
                    </td>
                    <td className="p-2">
                      <span className={`font-bold ${rung.type === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {rung.type}
                      </span>
                    </td>
                    <td className="p-2 text-right text-white font-bold tabular-nums">
                      ${rung.targetPrice.toFixed(2)}
                    </td>
                    <td className="p-2 text-right text-slate-300 tabular-nums">
                      ${rung.allocatedCapital.toLocaleString()}
                    </td>
                    <td className="p-2 text-right font-medium">
                      {rung.filled ? (
                        <span className="text-amber-400">HOLDING</span>
                      ) : (
                        <span className="text-cyan-400">MARKET TRIGGER</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
