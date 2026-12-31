/**
 * Axiom Quant AI - Execution Trade Log Table
 * High-density table with tabular numerals, exit reason breakdown,
 * search filtering, and CSV download.
 */

import React, { useState } from 'react';
import { Trade, ExitReason } from '../types/quant';
import { Download, Search, CheckCircle, XCircle } from 'lucide-react';

interface TradeLogTableProps {
  trades: Trade[];
  strategyName: string;
}

export const TradeLogTable: React.FC<TradeLogTableProps> = ({ trades, strategyName }) => {
  const [filterReason, setFilterReason] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  const filteredTrades = trades.filter((t) => {
    if (filterReason !== 'ALL' && t.exitReason !== filterReason) return false;
    if (outcomeFilter === 'WIN' && t.pnl <= 0) return false;
    if (outcomeFilter === 'LOSS' && t.pnl > 0) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        t.id.toLowerCase().includes(q) ||
        t.entryDate.includes(q) ||
        t.exitDate.includes(q) ||
        t.exitReason.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const exportCSV = () => {
    if (trades.length === 0) return;
    const header = [
      'Trade ID',
      'Entry Date',
      'Entry Price',
      'Exit Date',
      'Exit Price',
      'Direction',
      'Shares',
      'Entry Notional',
      'Net PnL ($)',
      'Return (%)',
      'Holding Bars',
      'Exit Reason',
    ].join(',');

    const rows = trades.map((t) =>
      [
        t.id,
        t.entryDate,
        t.entryPrice,
        t.exitDate,
        t.exitPrice,
        t.direction,
        t.shares,
        t.entryNotional,
        t.pnl,
        t.pnlPercent,
        t.holdingBars,
        t.exitReason,
      ].join(',')
    );

    const csvContent = 'data:text/csv;charset=utf-8,' + [header, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${strategyName.replace(/\s+/g, '_')}_trades.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getExitReasonLabel = (reason: ExitReason) => {
    switch (reason) {
      case 'EXIT_RULE':
        return 'Signal Exit';
      case 'STOP_LOSS':
        return 'Stop Loss';
      case 'TAKE_PROFIT':
        return 'Take Profit';
      case 'TRAILING_STOP':
        return 'Trailing Stop';
      case 'TIME_STOP':
        return 'Max Holding Time';
      case 'END_OF_SIMULATION':
        return 'Simulation End';
      default:
        return reason;
    }
  };

  return (
    <div className="rounded-lg bg-slate-900/60 border border-slate-800 p-4 space-y-4">
      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-200">
            Simulated Trade Executions ({filteredTrades.length} of {trades.length})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Filter by date or reason..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 pr-3 py-1 bg-slate-950 border border-slate-800 rounded-md text-xs text-slate-200 focus:outline-none focus:border-cyan-500 w-44"
            />
          </div>

          {/* Outcome Filter */}
          <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800 text-[11px]">
            <button
              onClick={() => setOutcomeFilter('ALL')}
              className={`px-2 py-0.5 rounded cursor-pointer ${outcomeFilter === 'ALL' ? 'bg-slate-800 text-slate-200 font-bold' : 'text-slate-400'}`}
            >
              All
            </button>
            <button
              onClick={() => setOutcomeFilter('WIN')}
              className={`px-2 py-0.5 rounded cursor-pointer ${outcomeFilter === 'WIN' ? 'bg-emerald-950 text-emerald-300 font-bold' : 'text-slate-400'}`}
            >
              Winners
            </button>
            <button
              onClick={() => setOutcomeFilter('LOSS')}
              className={`px-2 py-0.5 rounded cursor-pointer ${outcomeFilter === 'LOSS' ? 'bg-rose-950 text-rose-300 font-bold' : 'text-slate-400'}`}
            >
              Losers
            </button>
          </div>

          {/* Reason Filter */}
          <select
            value={filterReason}
            onChange={(e) => setFilterReason(e.target.value)}
            className="px-2.5 py-1 text-xs bg-slate-950 border border-slate-800 rounded text-slate-300 focus:outline-none cursor-pointer"
          >
            <option value="ALL">All Exit Reasons</option>
            <option value="EXIT_RULE">Technical Exit Rule</option>
            <option value="STOP_LOSS">Stop Loss</option>
            <option value="TAKE_PROFIT">Take Profit</option>
            <option value="TRAILING_STOP">Trailing Stop</option>
            <option value="TIME_STOP">Time Stop</option>
          </select>

          {/* CSV Export */}
          <button
            onClick={exportCSV}
            disabled={trades.length === 0}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Trades Grid */}
      {filteredTrades.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500">
          No executed trades matched the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs font-mono tabular-nums border-collapse text-left">
            <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400 z-10">
              <tr>
                <th className="py-2 px-3 font-medium">Trade</th>
                <th className="py-2 px-3 font-medium">Entry Date</th>
                <th className="py-2 px-3 font-medium">Entry Price</th>
                <th className="py-2 px-3 font-medium">Exit Date</th>
                <th className="py-2 px-3 font-medium">Exit Price</th>
                <th className="py-2 px-3 font-medium">Shares</th>
                <th className="py-2 px-3 font-medium text-right">Net PnL ($)</th>
                <th className="py-2 px-3 font-medium text-right">Return</th>
                <th className="py-2 px-3 font-medium text-center">Holding</th>
                <th className="py-2 px-3 font-medium">Exit Trigger</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-850">
              {filteredTrades.map((trade) => {
                const isWinner = trade.pnl > 0;
                return (
                  <tr key={trade.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2 px-3 font-bold text-slate-300">{trade.id}</td>
                    <td className="py-2 px-3 text-slate-400">{trade.entryDate}</td>
                    <td className="py-2 px-3 text-slate-200">${trade.entryPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-slate-400">{trade.exitDate}</td>
                    <td className="py-2 px-3 text-slate-200">${trade.exitPrice.toFixed(2)}</td>
                    <td className="py-2 px-3 text-slate-300">{trade.shares.toLocaleString()}</td>
                    <td className={`py-2 px-3 text-right font-semibold ${isWinner ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {isWinner ? '+' : ''}${trade.pnl.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td className={`py-2 px-3 text-right font-bold ${isWinner ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {isWinner ? '+' : ''}{trade.pnlPercent.toFixed(2)}%
                    </td>
                    <td className="py-2 px-3 text-center text-slate-400">{trade.holdingBars} bars</td>
                    <td className="py-2 px-3 text-slate-300">
                      <span className="text-[11px] text-slate-400">{getExitReasonLabel(trade.exitReason)}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
