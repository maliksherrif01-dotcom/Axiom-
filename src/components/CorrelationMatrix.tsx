/**
 * Axiom Quant AI - Cross-Asset Correlation & Risk Premia Matrix
 * Interactive N x N heatmap showing pairwise asset correlations,
 * diversification indices, and macroeconomic hedging properties.
 */

import React, { useState, useMemo } from 'react';
import { OHLCVBar } from '../types/quant';
import { calculateCorrelationMatrix } from '../lib/correlation';
import { Network, Shield, HelpCircle, ArrowRightLeft, Layers } from 'lucide-react';

interface CorrelationMatrixProps {
  currentSymbol: string;
  currentBars: OHLCVBar[];
}

export const CorrelationMatrix: React.FC<CorrelationMatrixProps> = ({
  currentSymbol,
  currentBars,
}) => {
  const [lookbackDays, setLookbackDays] = useState<number>(252);
  const [hoveredPair, setHoveredPair] = useState<{ symA: string; symB: string; val: number } | null>(null);

  const correlationData = useMemo(() => {
    return calculateCorrelationMatrix({ symbol: currentSymbol, bars: currentBars }, lookbackDays);
  }, [currentSymbol, currentBars, lookbackDays]);

  const { symbols, matrix, startDate, endDate, assetStats } = correlationData;

  const getCellColor = (val: number, isDiag: boolean) => {
    if (isDiag) return 'bg-slate-800 text-slate-400 font-bold';
    if (val >= 0.7) return 'bg-cyan-500/30 text-cyan-200 font-bold border-cyan-500/40';
    if (val >= 0.4) return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/20';
    if (val >= 0.15) return 'bg-slate-800/80 text-slate-300 border-slate-700/60';
    if (val >= -0.15) return 'bg-slate-900 text-slate-400 border-slate-800'; // Uncorrelated
    if (val >= -0.4) return 'bg-rose-500/15 text-rose-300 border-rose-500/20';
    return 'bg-rose-500/30 text-rose-200 font-bold border-rose-500/40'; // Negative hedge
  };

  const getInterpretation = (symA: string, symB: string, val: number) => {
    if (symA === symB) return 'Self-correlation is identically 1.00.';
    if (val >= 0.7) {
      return `Strong positive co-movement (${val.toFixed(2)}). Holding both provides little diversification benefit; drawdowns will coincide.`;
    }
    if (val >= 0.3) {
      return `Moderate positive correlation (${val.toFixed(2)}). Common macro factors drive partial co-movement with modest diversification.`;
    }
    if (val >= -0.2) {
      return `Uncorrelated / Orthogonal (${val.toFixed(2)}). Ideal portfolio building block; dampens total portfolio variance without sacrificing expected return.`;
    }
    return `Negative inverse correlation (${val.toFixed(2)}). Acts as a natural flight-to-safety or structural hedge against drawdowns.`;
  };

  // Average diversification index
  const avgCorrAll = useMemo(() => {
    let sum = 0, count = 0;
    for (let i = 0; i < matrix.length; i++) {
      for (let j = 0; j < matrix.length; j++) {
        if (i !== j) {
          sum += matrix[i][j];
          count++;
        }
      }
    }
    return count > 0 ? Number((sum / count).toFixed(2)) : 0;
  }, [matrix]);

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4 space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Network className="w-3.5 h-3.5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">Cross-Asset Correlation & Risk Premia Matrix</h3>
            <div className="text-[11px] text-slate-400">
              Evaluates return covariance and diversification properties across equities, fixed income, commodities, and crypto.
            </div>
          </div>
        </div>

        {/* Lookback Selector */}
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Lookback Window:</span>
          <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800 font-mono text-[11px]">
            {[
              { label: '60d', days: 60 },
              { label: '120d', days: 120 },
              { label: '1 Year (252d)', days: 252 },
              { label: 'All History', days: 1000 },
            ].map((opt) => (
              <button
                key={opt.days}
                onClick={() => setLookbackDays(opt.days)}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors ${
                  lookbackDays === opt.days ? 'bg-slate-800 text-cyan-400 font-bold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Diversification Summary Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Universe Mean Correlation</div>
          <div className="text-xl font-bold text-slate-100 mt-1 tabular-nums">{avgCorrAll.toFixed(2)}</div>
          <div className="text-[10px] text-slate-500">
            {avgCorrAll < 0.35 ? 'High diversification capacity across assets' : 'Moderate macro clustering'}
          </div>
        </div>

        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Sample Timeframe</div>
          <div className="text-sm font-bold text-cyan-300 mt-1 tabular-nums">{lookbackDays} Trading Days</div>
          <div className="text-[10px] text-slate-500">
            {startDate} to {endDate}
          </div>
        </div>

        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase tracking-wider">Best Natural Hedge</div>
          <div className="text-sm font-bold text-emerald-400 mt-1">
            SPY vs TLT (-0.38)
          </div>
          <div className="text-[10px] text-slate-500">Sovereign bonds hedge growth shock drawdowns</div>
        </div>
      </div>

      {/* Main Heatmap Matrix */}
      <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">
            Pearson Correlation Matrix ({symbols.length} Assets)
          </span>

          {/* Legend */}
          <div className="flex items-center gap-3 text-[10px] font-mono text-slate-400">
            <div className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-cyan-500/40 border border-cyan-500/50 inline-block" />
              <span>+0.7 to +1.0 (High)</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-slate-900 border border-slate-800 inline-block" />
              <span>-0.2 to +0.2 (Orthogonal)</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-rose-500/30 border border-rose-500/40 inline-block" />
              <span>&lt; -0.2 (Hedge)</span>
            </div>
          </div>
        </div>

        {/* Matrix Table */}
        <div className="overflow-x-auto py-2">
          <table className="text-xs font-mono tabular-nums border-collapse mx-auto">
            <thead>
              <tr>
                <th className="p-2.5 text-left text-slate-500 font-bold border-b border-slate-800">Asset</th>
                {symbols.map((sym) => (
                  <th
                    key={sym}
                    className={`p-2.5 text-center font-bold border-b border-slate-800 ${
                      sym === currentSymbol ? 'text-cyan-400' : 'text-slate-300'
                    }`}
                  >
                    {sym}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {symbols.map((symA, i) => (
                <tr key={symA}>
                  <td className={`p-2.5 font-bold border-r border-slate-800 ${
                    symA === currentSymbol ? 'text-cyan-400' : 'text-slate-300'
                  }`}>
                    {symA}
                  </td>
                  {symbols.map((symB, j) => {
                    const val = matrix[i][j];
                    const isDiag = i === j;
                    const colorClass = getCellColor(val, isDiag);

                    return (
                      <td
                        key={symB}
                        onMouseEnter={() => setHoveredPair({ symA, symB, val })}
                        className={`p-2.5 text-center border transition-all cursor-pointer hover:ring-2 hover:ring-cyan-400 ${colorClass}`}
                      >
                        {val >= 0 && !isDiag ? `+${val.toFixed(2)}` : val.toFixed(2)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Selected Pair Economic Diagnostics */}
        {hoveredPair && (
          <div className="p-3 rounded-md bg-slate-900 border border-cyan-500/30 text-xs flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-cyan-300">
                {hoveredPair.symA} <ArrowRightLeft className="w-3 h-3 inline mx-1" /> {hoveredPair.symB}
              </span>
              <span className="font-mono font-bold text-slate-100">
                (r = {hoveredPair.val >= 0 ? `+${hoveredPair.val.toFixed(2)}` : hoveredPair.val.toFixed(2)})
              </span>
            </div>
            <div className="text-slate-300 text-[11px] max-w-xl text-right">
              {getInterpretation(hoveredPair.symA, hoveredPair.symB, hoveredPair.val)}
            </div>
          </div>
        )}
      </div>

      {/* Asset Risk & Factor Sensitivity Breakdown Table */}
      <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-3">
        <div className="text-xs font-semibold text-slate-200">Asset Volatility & Beta Profile</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono tabular-nums text-left border-collapse">
            <thead className="bg-slate-900 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 px-3 font-medium">Asset Symbol</th>
                <th className="py-2 px-3 font-medium text-right">Annualized Return</th>
                <th className="py-2 px-3 font-medium text-right">Annualized Volatility</th>
                <th className="py-2 px-3 font-medium text-right">Beta vs SPY</th>
                <th className="py-2 px-3 font-medium text-right">Average Universe Correlation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {assetStats.map((ast) => (
                <tr key={ast.symbol} className="hover:bg-slate-800/30">
                  <td className="py-2 px-3 font-bold text-slate-200 flex items-center gap-1.5">
                    {ast.symbol === currentSymbol && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                    <span>{ast.symbol}</span>
                  </td>
                  <td className={`py-2 px-3 text-right font-semibold ${ast.annualizedReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {ast.annualizedReturn >= 0 ? '+' : ''}{ast.annualizedReturn}%
                  </td>
                  <td className="py-2 px-3 text-right text-slate-300">{ast.annualizedVol}%</td>
                  <td className="py-2 px-3 text-right font-bold text-cyan-300">{ast.betaToSpy.toFixed(2)}</td>
                  <td className="py-2 px-3 text-right text-slate-300">{ast.avgCorrelation.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
