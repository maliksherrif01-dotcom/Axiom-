/**
 * Axiom Quant AI - Natural Language Processing (NLP) Command Interface
 * Translates plain English user queries into quantitative operations,
 * technical indicator calculations, and backtest simulations.
 */

import React, { useState } from 'react';
import { Sparkles, ArrowRight, CornerDownLeft, Loader2, Compass } from 'lucide-react';

interface NLPCommandBarProps {
  onExecuteCommand: (query: string) => Promise<void>;
  isProcessing: boolean;
  statusMessage?: string | null;
}

export const NLPCommandBar: React.FC<NLPCommandBarProps> = ({
  onExecuteCommand,
  isProcessing,
  statusMessage,
}) => {
  const [query, setQuery] = useState('');

  const samplePrompts = [
    'Show me the 30-day moving average for AAPL',
    'Backtest a simple moving average crossover strategy on SPY with a 50-day and 200-day MA',
    'Optimize SMA periods (10 to 100)',
    'Show cross-asset correlation matrix',
    'Monte Carlo failure risk with 25% ruin threshold',
    'Audit current backtest for overfitting and tail risk',
  ];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || isProcessing) return;
    onExecuteCommand(query.trim());
  };

  const handleSelectChip = (promptText: string) => {
    setQuery(promptText);
    onExecuteCommand(promptText);
  };

  return (
    <div className="rounded-lg bg-gradient-to-r from-slate-900 via-slate-900/90 to-slate-900 border border-cyan-500/30 p-3.5 space-y-2.5 shadow-lg shadow-cyan-950/20">
      {/* Input Form */}
      <form onSubmit={handleSubmit} className="relative flex items-center">
        <div className="absolute left-3 flex items-center pointer-events-none text-cyan-400">
          <Sparkles className="w-4 h-4 animate-pulse" />
        </div>

        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={isProcessing}
          placeholder="Ask in plain English: 'Show me the 30-day moving average for AAPL' or 'Backtest 50/200 SMA on SPY'..."
          className="w-full pl-9 pr-24 py-2.5 bg-slate-950/90 border border-slate-700/80 rounded-lg text-xs md:text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400/50 transition-all font-sans"
        />

        <div className="absolute right-2 flex items-center gap-1.5">
          <button
            type="submit"
            disabled={!query.trim() || isProcessing}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 rounded-md transition-all cursor-pointer whitespace-nowrap shadow-sm"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Parsing...</span>
              </>
            ) : (
              <>
                <span>Execute</span>
                <CornerDownLeft className="w-3 h-3" />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Suggested Quick Queries & Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-slate-400 flex items-center gap-1">
            <Compass className="w-3 h-3 text-cyan-400" />
            <span>Sample Prompts:</span>
          </span>
          {samplePrompts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handleSelectChip(p)}
              disabled={isProcessing}
              className="text-[11px] px-2 py-0.5 rounded bg-slate-950/80 border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors cursor-pointer truncate max-w-xs md:max-w-none"
            >
              {p}
            </button>
          ))}
        </div>

        {statusMessage && (
          <div className="text-[11px] font-mono text-cyan-300 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping inline-block" />
            <span>{statusMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
};
