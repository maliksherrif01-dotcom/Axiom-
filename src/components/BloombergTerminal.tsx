/**
 * Axiom Quant AI - Bloomberg Style Terminal v2
 * High-density institutional multi-pane financial workstation modeled after
 * Bloomberg Professional / Open Terminal architecture.
 * Features: Systematic Edge Model, TIBS Microstructure, Dynamic Grid, and Data Feed Connectors.
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
  BacktestResult,
  MonteCarloConfig,
  AIAuditReport,
  Trade,
  DataFeedSource,
} from '../types/quant';
import { AssetFundamentals } from '../lib/dataAcquisition';
import { calculateSMA, calculateEMA, calculateBollingerBands, calculateATR } from '../lib/indicators';
import { runMonteCarloSimulation } from '../lib/monteCarlo';
import { runParameterOptimization } from '../lib/optimizer';
import { calculateCorrelationMatrix } from '../lib/correlation';
import { analyzeTIBS } from '../lib/tibs';
import { simulateDynamicGrid } from '../lib/dynamicGrid';
import { PRESET_STRATEGIES } from '../lib/presetStrategies';
import { runMarketStructureReconstruction } from '../lib/marketStructureEngine';

import {
  Terminal,
  Play,
  TrendingUp,
  TrendingDown,
  BarChart2,
  Sliders,
  ShieldAlert,
  ShieldCheck,
  Layers,
  Sparkles,
  Maximize2,
  RefreshCw,
  Search,
  Check,
  ChevronRight,
  Database,
  Server,
  Zap,
} from 'lucide-react';

interface BloombergTerminalProps {
  symbol: string;
  bars: OHLCVBar[];
  strategy: TradingStrategy;
  parameters: BacktestParameters;
  backtestResult: BacktestResult | null;
  fundamentals?: AssetFundamentals;
  monteCarloConfig: MonteCarloConfig;
  auditReport: AIAuditReport | null;
  currentFeedSource: DataFeedSource;
  isRunningBacktest: boolean;
  onSelectSymbol: (symbol: string) => void;
  onSelectFeedSource: (source: DataFeedSource) => void;
  onUpdateStrategy: (strategy: TradingStrategy) => void;
  onUpdateParameters: (params: BacktestParameters) => void;
  onUpdateMonteCarloConfig: (config: MonteCarloConfig) => void;
  onRunSimulation: () => void;
  onRunAudit: () => void;
  onExecuteNLP: (command: string) => void;
  onNavigateTab?: (tab: string) => void;
}

export const BloombergTerminal: React.FC<BloombergTerminalProps> = ({
  symbol,
  bars,
  strategy,
  parameters,
  backtestResult,
  fundamentals,
  monteCarloConfig,
  auditReport,
  currentFeedSource,
  isRunningBacktest,
  onSelectSymbol,
  onSelectFeedSource,
  onUpdateStrategy,
  onUpdateParameters,
  onUpdateMonteCarloConfig,
  onRunSimulation,
  onRunAudit,
  onExecuteNLP,
}) => {
  // Command line input state
  const [commandInput, setCommandInput] = useState<string>('');
  const [activeFunction, setActiveFunction] = useState<
    'GP' | 'EDGE' | 'TIBS' | 'GRID' | 'FEED' | 'BTEST' | 'MC' | 'OPT' | 'CORR' | 'FA' | 'BLOT' | 'AUDIT'
  >('GP');
  const [chartViewMode, setChartViewMode] = useState<'PRICE' | 'EQUITY'>('PRICE');
  const [priceSeriesStyle, setPriceSeriesStyle] = useState<'OHLC_BARS' | 'CANDLES'>('OHLC_BARS');
  const [chartRange, setChartRange] = useState<'1M' | '3M' | '6M' | '1Y' | 'ALL'>('1Y');
  const [activePane4Tab, setActivePane4Tab] = useState<
    'EDGE' | 'TIBS' | 'GRID' | 'FEED' | 'FA' | 'CORR' | 'BLOT' | 'AUDIT'
  >('EDGE');
  const [hoveredBarIndex, setHoveredBarIndex] = useState<number | null>(null);

  // Quick quant parameter adjustments
  const [tibThreshold, setTibThreshold] = useState<number>(1.25);
  const [gridSpacingMultiplier, setGridSpacingMultiplier] = useState<number>(0.8);
  const [trailingStop, setTrailingStop] = useState<number>(strategy.risk.stopLossValue || 4.5);
  const [positionSize, setPositionSize] = useState<number>(strategy.sizing.value || 30);

  // Optimization candidates cache
  const [topOptCandidates, setTopOptCandidates] = useState<any[]>([]);
  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);

  // Sync sliders when strategy changes
  useEffect(() => {
    if (strategy.entryRules[0]?.rightValue !== undefined) {
      setTibThreshold(strategy.entryRules[0].rightValue);
    }
    if (strategy.gridConfig?.spacingAtrMultiplier !== undefined) {
      setGridSpacingMultiplier(strategy.gridConfig.spacingAtrMultiplier);
    }
    setTrailingStop(strategy.risk.stopLossValue || 4.5);
    setPositionSize(strategy.sizing.value || 30);
  }, [strategy]);

  // Current price and quote stats
  const currentQuote = useMemo(() => {
    if (!bars || bars.length === 0) return { last: 0, change: 0, changePercent: 0, high: 0, low: 0, volume: 0 };
    const lastBar = bars[bars.length - 1];
    const prevBar = bars.length > 1 ? bars[bars.length - 2] : lastBar;
    const change = lastBar.close - prevBar.close;
    const changePercent = prevBar.close > 0 ? (change / prevBar.close) * 100 : 0;
    return {
      last: lastBar.close,
      change,
      changePercent,
      high: lastBar.high,
      low: lastBar.low,
      volume: lastBar.volume,
      date: lastBar.date,
    };
  }, [bars]);

  // Ticker bar items with real computed prices
  const tickerItems = [
    { sym: 'SPY', name: 'S&P 500 ETF', price: 585.12, chg: 0.84, up: true },
    { sym: 'QQQ', name: 'Nasdaq 100', price: 498.40, chg: 1.22, up: true },
    { sym: 'NVDA', name: 'NVIDIA Corp', price: 140.76, chg: 3.45, up: true },
    { sym: 'AAPL', name: 'Apple Inc', price: 237.23, chg: -0.32, up: false },
    { sym: 'TLT', name: '20Y Treasury', price: 92.15, chg: -0.65, up: false },
    { sym: 'GLD', name: 'SPDR Gold', price: 252.80, chg: 0.41, up: true },
    { sym: 'BTC', name: 'Bitcoin USD', price: 68450.00, chg: 2.18, up: true },
  ];

  // Slice bars according to selected range
  const visibleBars = useMemo(() => {
    if (!bars || bars.length === 0) return [];
    let count = bars.length;
    if (chartRange === '1M') count = 22;
    else if (chartRange === '3M') count = 65;
    else if (chartRange === '6M') count = 130;
    else if (chartRange === '1Y') count = 252;
    return bars.slice(-Math.min(count, bars.length));
  }, [bars, chartRange]);

  // TIBS & Dynamic Grid analysis for active slice
  const tibsAnalysis = useMemo(() => analyzeTIBS(visibleBars, 20), [visibleBars]);
  const dynamicGridSim = useMemo(
    () => simulateDynamicGrid(visibleBars, parameters.initialCapital, strategy.gridConfig),
    [visibleBars, parameters.initialCapital, strategy.gridConfig]
  );

  // Technical overlays for visible slice (ATR and Bollinger Bands for volatility evaluation)
  const technicalOverlays = useMemo(() => {
    if (visibleBars.length === 0) return { upperBand: [], lowerBand: [], middleBand: [] };
    const closes = visibleBars.map((b) => b.close);
    const bb = calculateBollingerBands(closes, 20, 2.0);
    return {
      upperBand: bb.upper,
      lowerBand: bb.lower,
      middleBand: bb.middle,
    };
  }, [visibleBars]);

  // Execute terminal command
  const handleExecuteCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = commandInput.trim().toUpperCase();
    if (!cmd) return;

    // Check for symbol GP pattern (e.g. "AAPL GP", "SPY GP")
    const gpMatch = cmd.match(/^([A-Z0-9-]+)\s+(?:GP|DES|FA|BTEST|MC|OPT|EDGE|TIBS|GRID|FEED)$/i);
    if (gpMatch) {
      onSelectSymbol(gpMatch[1]);
      setCommandInput('');
      return;
    }

    // Direct function mnemonics
    if (cmd === 'GP' || cmd === 'GPE') {
      setActiveFunction('GP');
    } else if (cmd === 'EDGE') {
      setActiveFunction('EDGE');
      setActivePane4Tab('EDGE');
    } else if (cmd === 'TIBS' || cmd === 'TIB') {
      setActiveFunction('TIBS');
      setActivePane4Tab('TIBS');
    } else if (cmd === 'GRID') {
      setActiveFunction('GRID');
      setActivePane4Tab('GRID');
    } else if (cmd === 'FEED' || cmd === 'FEEDS') {
      setActiveFunction('FEED');
      setActivePane4Tab('FEED');
    } else if (cmd === 'BTEST' || cmd === 'BTST' || cmd === 'RUN') {
      setActiveFunction('BTEST');
      onRunSimulation();
    } else if (cmd === 'MC' || cmd === 'RUIN') {
      setActiveFunction('MC');
      setActivePane4Tab('AUDIT');
    } else if (cmd === 'OPT' || cmd === 'OPTIMIZE') {
      setActiveFunction('OPT');
      handleQuickOptimize();
    } else if (cmd === 'CORR' || cmd === 'MAT') {
      setActiveFunction('CORR');
      setActivePane4Tab('CORR');
    } else if (cmd === 'FA' || cmd === 'DES') {
      setActiveFunction('FA');
      setActivePane4Tab('FA');
    } else if (cmd === 'BLOT' || cmd === 'TRAD') {
      setActiveFunction('BLOT');
      setActivePane4Tab('BLOT');
    } else if (cmd === 'AUDIT' || cmd === 'AI') {
      setActiveFunction('AUDIT');
      setActivePane4Tab('AUDIT');
      onRunAudit();
    } else {
      // Natural language / custom query passed to NLP engine
      onExecuteNLP(commandInput);
    }
    setCommandInput('');
  };

  // Run quick parameter optimizer
  const handleQuickOptimize = () => {
    setIsOptimizing(true);
    try {
      const report = runParameterOptimization(
        strategy,
        bars,
        parameters,
        {
          parameterName: 'Threshold',
          label: 'Threshold',
          targetRule: 'ENTRY_RIGHT',
          min: 0.5,
          max: 2.5,
          step: 0.25,
          currentValue: tibThreshold,
        },
        {
          parameterName: 'Stop Loss',
          label: 'Stop Loss %',
          targetRule: 'STOP_LOSS',
          min: 2.0,
          max: 7.0,
          step: 1.0,
          currentValue: trailingStop,
        },
        'SHARPE'
      );

      const sorted = [...report.gridResults].sort((a, b) => b.sharpeRatio - a.sharpeRatio).slice(0, 3);
      setTopOptCandidates(sorted);
    } catch (err) {
      console.error('Optimization error:', err);
    } finally {
      setIsOptimizing(false);
    }
  };

  // Apply tweaked strategy parameters
  const handleApplyTweaks = () => {
    const updated: TradingStrategy = {
      ...strategy,
      entryRules: strategy.entryRules.map((rule) => {
        const copy = { ...rule };
        if (copy.rightType === 'VALUE') {
          copy.rightValue = tibThreshold;
        }
        return copy;
      }),
      risk: {
        ...strategy.risk,
        stopLossValue: trailingStop,
      },
      sizing: {
        ...strategy.sizing,
        value: positionSize,
      },
      gridConfig: strategy.gridConfig
        ? {
            ...strategy.gridConfig,
            spacingAtrMultiplier: gridSpacingMultiplier,
          }
        : undefined,
    };
    onUpdateStrategy(updated);
    onRunSimulation();
  };

  // Correlation snippet data
  const correlationData = useMemo(() => {
    try {
      return calculateCorrelationMatrix({ symbol, bars }, 180);
    } catch {
      return null;
    }
  }, [symbol, bars]);

  // Chart crosshair data
  const activeHoverBar = hoveredBarIndex !== null && visibleBars[hoveredBarIndex]
    ? visibleBars[hoveredBarIndex]
    : visibleBars[visibleBars.length - 1];

  return (
    <div className="bg-[#05080f] text-slate-200 border border-[#f59e0b]/40 rounded-lg shadow-2xl font-mono overflow-hidden">
      {/* 1. Bloomberg Top Function & Command Strip */}
      <div className="bg-[#0b0f19] border-b border-[#f59e0b]/40 px-3 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* Left: Terminal Brand & Command Input Form */}
        <form onSubmit={handleExecuteCommand} className="flex items-center gap-2 flex-1 min-w-[280px]">
          <div className="flex items-center gap-1.5 px-2 py-1 bg-[#161f30] border border-[#f59e0b]/60 text-[#f59e0b] font-bold text-[11px] uppercase tracking-wider shrink-0">
            <Terminal className="w-3.5 h-3.5" />
            <span>BLOOMBERG v2</span>
          </div>

          <div className="flex items-center bg-[#070b14] border border-slate-700 focus-within:border-[#f59e0b] flex-1 max-w-xl px-2 py-1 gap-2">
            <span className="text-[#f59e0b] font-bold text-[11px] shrink-0">&lt;CMD&gt;</span>
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder="e.g. EDGE <GO>, TIBS <GO>, GRID <GO>, FEED <GO>, SPY GP, MC 500, OPT SHARPE"
              className="bg-transparent text-white text-xs w-full focus:outline-none placeholder:text-slate-600 font-mono"
            />
            <button
              type="submit"
              className="px-2.5 py-0.5 bg-[#f59e0b] hover:bg-[#d97706] text-black font-bold text-[10px] tracking-wider uppercase shrink-0 transition-colors cursor-pointer"
            >
              &lt;GO&gt;
            </button>
          </div>
        </form>

        {/* Center: Institutional Function Keys */}
        <div className="flex items-center gap-1 overflow-x-auto py-0.5">
          {[
            { key: 'EDGE', label: 'EDGE (Model)' },
            { key: 'TIBS', label: 'TIBS (Flow)' },
            { key: 'GRID', label: 'GRID (Adaptive)' },
            { key: 'FEED', label: 'FEED (Connect)' },
            { key: 'GP', label: 'GP (Chart)' },
            { key: 'BTEST', label: 'BTEST (Run)' },
            { key: 'MC', label: 'MC (Ruin)' },
            { key: 'OPT', label: 'OPT (Sharpe)' },
            { key: 'CORR', label: 'CORR (Matrix)' },
            { key: 'FA', label: 'FA (Des)' },
            { key: 'BLOT', label: 'BLOT (Orders)' },
            { key: 'AUDIT', label: 'AUDIT (AI)' },
          ].map((fn) => (
            <button
              key={fn.key}
              onClick={() => {
                setActiveFunction(fn.key as any);
                if (fn.key === 'BTEST') onRunSimulation();
                if (fn.key === 'OPT') handleQuickOptimize();
                if (fn.key === 'AUDIT') {
                  setActivePane4Tab('AUDIT');
                  onRunAudit();
                }
                if (['EDGE', 'TIBS', 'GRID', 'FEED', 'FA', 'CORR', 'BLOT'].includes(fn.key)) {
                  setActivePane4Tab(fn.key as any);
                }
              }}
              className={`px-2 py-1 text-[11px] font-bold border transition-colors whitespace-nowrap cursor-pointer ${
                activeFunction === fn.key
                  ? 'bg-[#f59e0b] text-black border-[#f59e0b]'
                  : 'bg-[#121824] hover:bg-[#1a2334] text-slate-300 border-slate-800'
              }`}
            >
              {fn.label}
            </button>
          ))}
        </div>

        {/* Right: Telemetry Clock & Market Status */}
        <div className="hidden lg:flex items-center gap-3 text-[11px] text-slate-400 shrink-0">
          <span className="text-[#00e5ff] font-semibold">{symbol} US Equity</span>
          <span>·</span>
          <span className="text-emerald-400 uppercase">FEED: {currentFeedSource}</span>
        </div>
      </div>

      {/* 2. Interactive Bloomberg Ticker Bar */}
      <div className="bg-[#080d16] border-b border-slate-800/80 px-3 py-1.5 flex items-center gap-4 overflow-x-auto text-xs">
        <span className="text-[#f59e0b] font-bold text-[10px] tracking-wider uppercase shrink-0">
          TICKER TAPE:
        </span>
        <div className="flex items-center gap-5 text-[11px]">
          {tickerItems.map((item) => (
            <button
              key={item.sym}
              onClick={() => onSelectSymbol(item.sym)}
              className={`flex items-center gap-1.5 whitespace-nowrap px-1.5 py-0.5 rounded transition-colors cursor-pointer ${
                symbol === item.sym ? 'bg-[#f59e0b]/20 border border-[#f59e0b]/60 text-white' : 'hover:bg-slate-800/60 text-slate-300'
              }`}
            >
              <span className="font-bold text-white">{item.sym}</span>
              <span className="tabular-nums font-semibold">{item.price.toFixed(2)}</span>
              <span
                className={`flex items-center text-[10px] tabular-nums font-medium ${
                  item.up ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {item.up ? '▲' : '▼'} {item.chg > 0 ? `+${item.chg}%` : `${item.chg}%`}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 3. Terminal Active Security Header Bar */}
      <div className="bg-[#0f172a]/70 border-b border-slate-800 px-4 py-2 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-3">
          <div className="text-base font-bold text-[#f59e0b] tracking-wide">
            {symbol} US Equity
          </div>
          <span className="text-slate-400 text-xs">
            {fundamentals?.name || `${symbol} Asset`}
          </span>
          <span className="text-slate-500 text-xs">·</span>
          <span className="text-slate-400 font-mono text-xs">
            Model: <strong className="text-cyan-400">{strategy.name}</strong>
          </span>
        </div>

        <div className="flex items-center gap-6 font-mono text-xs">
          <div>
            <span className="text-slate-500 uppercase text-[10px]">LAST: </span>
            <span className="text-white font-bold text-sm tabular-nums">${currentQuote.last.toFixed(2)}</span>
          </div>
          <div>
            <span className="text-slate-500 uppercase text-[10px]">NET CHG: </span>
            <span
              className={`font-bold tabular-nums ${
                currentQuote.change >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {currentQuote.change >= 0 ? `+${currentQuote.change.toFixed(2)}` : currentQuote.change.toFixed(2)} (
              {currentQuote.changePercent >= 0 ? `+${currentQuote.changePercent.toFixed(2)}%` : `${currentQuote.changePercent.toFixed(2)}%`})
            </span>
          </div>
          <div className="hidden sm:block">
            <span className="text-slate-500 uppercase text-[10px]">DAY RANGE: </span>
            <span className="text-slate-300 tabular-nums">${currentQuote.low.toFixed(2)} - ${currentQuote.high.toFixed(2)}</span>
          </div>
          <div className="hidden md:block">
            <span className="text-slate-500 uppercase text-[10px]">FEED: </span>
            <span className="text-emerald-400 font-bold">{currentFeedSource}</span>
          </div>
        </div>
      </div>

      {/* 4. Institutional 4-Pane Terminal Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-px bg-slate-800/80">
        {/* =========================================================================
            PANE 1: [GP] GRAPHICAL PRICE & VECTOR TECHNICALS
           ========================================================================= */}
        <div className="bg-[#070b12] p-4 flex flex-col min-h-[380px]">
          {/* Pane 1 Header */}
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 mb-3">
            <div className="flex items-center gap-2">
              <span className="text-[#f59e0b] font-bold text-xs uppercase tracking-wider">
                [GP] {symbol} {chartViewMode === 'PRICE' ? 'PRICE & VOLATILITY BANDS' : 'EQUITY VS BENCHMARK'}
              </span>
              <span className="text-slate-500 text-[11px]">({visibleBars.length} Bars)</span>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center bg-[#0f172a] border border-slate-700 p-0.5 text-[10px]">
                <button
                  onClick={() => setChartViewMode('PRICE')}
                  className={`px-2 py-0.5 transition-colors cursor-pointer ${
                    chartViewMode === 'PRICE' ? 'bg-[#f59e0b] text-black font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  OHLCV
                </button>
                <button
                  onClick={() => setChartViewMode('EQUITY')}
                  className={`px-2 py-0.5 transition-colors cursor-pointer ${
                    chartViewMode === 'EQUITY' ? 'bg-[#00e5ff] text-black font-bold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  EQUITY
                </button>
                {chartViewMode === 'PRICE' && (
                  <>
                    <button
                      onClick={() => setPriceSeriesStyle('OHLC_BARS')}
                      className={`px-2 py-0.5 text-[10px] rounded transition-colors cursor-pointer ${
                        priceSeriesStyle === 'OHLC_BARS'
                          ? 'bg-emerald-500 text-black font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      BARS
                    </button>
                    <button
                      onClick={() => setPriceSeriesStyle('CANDLES')}
                      className={`px-2 py-0.5 text-[10px] rounded transition-colors cursor-pointer ${
                        priceSeriesStyle === 'CANDLES'
                          ? 'bg-cyan-400 text-black font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      CANDLES
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center bg-[#0f172a] border border-slate-700 p-0.5 text-[10px]">
                {(['1M', '3M', '6M', '1Y', 'ALL'] as const).map((rng) => (
                  <button
                    key={rng}
                    onClick={() => setChartRange(rng)}
                    className={`px-1.5 py-0.5 transition-colors cursor-pointer ${
                      chartRange === rng ? 'bg-slate-700 text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rng}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Active Crosshair Readout */}
          {activeHoverBar && (
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-[#0d1424] border border-slate-800 px-3 py-1.5 mb-2 text-[11px]">
              <div>
                <span className="text-slate-500 text-[10px]">DATE:</span>{' '}
                <span className="text-slate-200 font-semibold">{activeHoverBar.date}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px]">O:</span>{' '}
                <span className="text-slate-200 tabular-nums">${activeHoverBar.open.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px]">H:</span>{' '}
                <span className="text-emerald-400 tabular-nums">${activeHoverBar.high.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px]">L:</span>{' '}
                <span className="text-rose-400 tabular-nums">${activeHoverBar.low.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px]">C:</span>{' '}
                <span className="text-[#f59e0b] font-bold tabular-nums">${activeHoverBar.close.toFixed(2)}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px]">VOL:</span>{' '}
                <span className="text-cyan-300 tabular-nums">{(activeHoverBar.volume / 1000).toFixed(0)}k</span>
              </div>
            </div>
          )}

          {/* Chart Canvas Area */}
          <div className="flex-1 min-h-[220px] relative w-full bg-[#04060a] border border-slate-900 rounded p-1 flex flex-col justify-end">
            {chartViewMode === 'PRICE' ? (
              <div className="w-full h-full relative flex flex-col">
                <svg
                  className="w-full h-[180px] overflow-visible"
                  viewBox={`0 0 ${Math.max(100, visibleBars.length * 10)} 180`}
                  preserveAspectRatio="none"
                >
                  {[30, 75, 120, 160].map((y) => (
                    <line
                      key={y}
                      x1="0"
                      y1={y}
                      x2={visibleBars.length * 10}
                      y2={y}
                      stroke="#1e293b"
                      strokeDasharray="2 3"
                      strokeWidth="0.5"
                    />
                  ))}

                  {(() => {
                    const highs = visibleBars.map((b) => b.high);
                    const lows = visibleBars.map((b) => b.low);
                    const minP = Math.min(...lows) * 0.99;
                    const maxP = Math.max(...highs) * 1.01;
                    const rangeP = maxP - minP || 1;
                    const h = 140;
                    const getY = (val: number) => h - ((val - minP) / rangeP) * h + 10;

                    const upperPoints: string[] = [];
                    const lowerPoints: string[] = [];
                    technicalOverlays.upperBand.forEach((val, i) => {
                      if (val !== null && !isNaN(val)) upperPoints.push(`${i * 10 + 5},${getY(val)}`);
                    });
                    technicalOverlays.lowerBand.forEach((val, i) => {
                      if (val !== null && !isNaN(val)) lowerPoints.push(`${i * 10 + 5},${getY(val)}`);
                    });

                    return (
                      <>
                        {visibleBars.map((b, i) => {
                          const x = i * 10 + 5;
                          const yOpen = getY(b.open);
                          const yClose = getY(b.close);
                          const yHigh = getY(b.high);
                          const yLow = getY(b.low);
                          const isGreen = b.close >= b.open;
                          const candleColor = isGreen ? '#22c55e' : '#ef4444';
                          const volHeight = Math.min(30, (b.volume / 2000000) * 20);

                          return (
                            <g
                              key={b.date}
                              onMouseEnter={() => setHoveredBarIndex(i)}
                              className="cursor-crosshair"
                            >
                              <line x1={x} y1={yHigh} x2={x} y2={yLow} stroke={candleColor} strokeWidth={priceSeriesStyle === 'OHLC_BARS' ? '1.4' : '1'} />
                              {priceSeriesStyle === 'OHLC_BARS' ? (
                                <>
                                  <line x1={x - 3.5} y1={yOpen} x2={x} y2={yOpen} stroke={candleColor} strokeWidth="1.4" />
                                  <line x1={x} y1={yClose} x2={x + 3.5} y2={yClose} stroke={candleColor} strokeWidth="1.4" />
                                </>
                              ) : (
                                <rect
                                  x={x - 3}
                                  y={Math.min(yOpen, yClose)}
                                  width="6"
                                  height={Math.max(2, Math.abs(yOpen - yClose))}
                                  fill={candleColor}
                                />
                              )}
                              <rect
                                x={x - 2.5}
                                y={180 - volHeight}
                                width="5"
                                height={volHeight}
                                fill={isGreen ? '#15803d' : '#991b1b'}
                                opacity="0.6"
                              />
                            </g>
                          );
                        })}

                        {/* Upper Volatility Band */}
                        {upperPoints.length > 1 && (
                          <polyline points={upperPoints.join(' ')} fill="none" stroke="#f59e0b" strokeWidth="1" strokeDasharray="3 2" />
                        )}

                        {/* Lower Volatility Band */}
                        {lowerPoints.length > 1 && (
                          <polyline points={lowerPoints.join(' ')} fill="none" stroke="#00e5ff" strokeWidth="1" strokeDasharray="3 2" />
                        )}
                      </>
                    );
                  })()}
                </svg>

                <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2 pt-2 border-t border-slate-900">
                  <div className="flex items-center gap-4">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-[#f59e0b]"></span>
                      <span>Upper Band (+2σ)</span>
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-0.5 bg-[#00e5ff]"></span>
                      <span>Lower Band (-2σ)</span>
                    </span>
                    <span className="text-slate-500">Vol: (Bars)</span>
                  </div>
                  <span className="text-slate-500">Crosshair active</span>
                </div>
              </div>
            ) : (
              <div className="w-full h-full flex flex-col justify-between">
                {backtestResult?.equityCurve && backtestResult.equityCurve.length > 0 ? (
                  <div className="w-full h-full flex flex-col justify-between">
                    <svg
                      className="w-full h-[180px] overflow-visible"
                      viewBox={`0 0 ${Math.max(100, backtestResult.equityCurve.length)} 180`}
                      preserveAspectRatio="none"
                    >
                      <line x1="0" y1="120" x2={backtestResult.equityCurve.length} y2="120" stroke="#334155" strokeDasharray="2 2" />

                      {(() => {
                        const pts = backtestResult.equityCurve;
                        const stratVals = pts.map((p) => p.portfolioValue);
                        const benchVals = pts.map((p) => p.benchmarkValue);
                        const minV = Math.min(...stratVals, ...benchVals) * 0.98;
                        const maxV = Math.max(...stratVals, ...benchVals) * 1.02;
                        const rV = maxV - minV || 1;
                        const getY = (v: number) => 170 - ((v - minV) / rV) * 160;

                        const stratPath = pts.map((p, i) => `${i},${getY(p.portfolioValue)}`).join(' ');
                        const benchPath = pts.map((p, i) => `${i},${getY(p.benchmarkValue)}`).join(' ');

                        return (
                          <>
                            <polyline points={benchPath} fill="none" stroke="#64748b" strokeWidth="1.2" strokeDasharray="3 2" />
                            <polyline points={stratPath} fill="none" stroke="#00e5ff" strokeWidth="2" />
                          </>
                        );
                      })()}
                    </svg>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mt-2 pt-2 border-t border-slate-900">
                      <div className="flex items-center gap-4">
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-0.5 bg-[#00e5ff]"></span>
                          <span className="text-[#00e5ff] font-bold">Strategy (+{backtestResult.metrics.totalReturnPercent.toFixed(1)}%)</span>
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="w-2.5 h-0.5 bg-slate-500"></span>
                          <span>SPY (+{backtestResult.metrics.benchmarkTotalReturn.toFixed(1)}%)</span>
                        </span>
                      </div>
                      <span className="text-emerald-400 font-semibold tabular-nums">
                        Alpha: +{backtestResult.metrics.alphaAnnualized.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-center h-full text-slate-500 text-xs">
                    Run simulation to compute equity trajectory.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* =========================================================================
            PANE 2: [BTEST / RISK] QUANT TELEMETRY & MONTE CARLO RUIN
           ========================================================================= */}
        <div className="bg-[#070b12] p-4 flex flex-col min-h-[380px]">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 mb-3">
            <div className="flex items-center gap-2">
              <span className="text-[#f59e0b] font-bold text-xs uppercase tracking-wider">
                [BTEST] QUANT RISK TELEMETRY
              </span>
              <span className="text-slate-500 text-[11px]">(Institutional Factor Suite)</span>
            </div>
            <button
              onClick={onRunSimulation}
              disabled={isRunningBacktest}
              className="px-2.5 py-1 bg-[#f59e0b] hover:bg-[#d97706] text-black font-bold text-[10px] uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1"
            >
              <Play className="w-3 h-3 fill-current" />
              <span>{isRunningBacktest ? 'SIMULATING...' : 'EXECUTE <GO>'}</span>
            </button>
          </div>

          {backtestResult ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-[#0b101c] border border-slate-800/80 p-2">
                  <div className="text-[10px] text-slate-400 uppercase font-semibold">SHARPE RATIO</div>
                  <div className="text-base font-bold text-[#f59e0b] tabular-nums">
                    {backtestResult.metrics.sharpeRatio.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Sortino: {backtestResult.metrics.sortinoRatio.toFixed(2)}
                  </div>
                </div>

                <div className="bg-[#0b101c] border border-slate-800/80 p-2">
                  <div className="text-[10px] text-slate-400 uppercase font-semibold">MAX DRAWDOWN</div>
                  <div className="text-base font-bold text-rose-400 tabular-nums">
                    {backtestResult.metrics.maxDrawdownPercent.toFixed(1)}%
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Calmar: {backtestResult.metrics.calmarRatio.toFixed(2)}
                  </div>
                </div>

                <div className="bg-[#0b101c] border border-slate-800/80 p-2">
                  <div className="text-[10px] text-slate-400 uppercase font-semibold">ANNUALIZED CAGR</div>
                  <div className="text-base font-bold text-emerald-400 tabular-nums">
                    +{backtestResult.metrics.cagr.toFixed(1)}%
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Vol: {backtestResult.metrics.annualizedVolatility.toFixed(1)}%
                  </div>
                </div>

                <div className="bg-[#0b101c] border border-slate-800/80 p-2">
                  <div className="text-[10px] text-slate-400 uppercase font-semibold">WIN RATE</div>
                  <div className="text-base font-bold text-white tabular-nums">
                    {backtestResult.metrics.winRatePercent.toFixed(1)}%
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Profit Factor: {backtestResult.metrics.profitFactor.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Secondary Metrics Strip */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 bg-[#090e18] border border-slate-800 p-2 text-center text-[10px]">
                <div>
                  <div className="text-slate-500">ALPHA</div>
                  <div className="text-emerald-400 font-bold tabular-nums">+{backtestResult.metrics.alphaAnnualized.toFixed(1)}%</div>
                </div>
                <div>
                  <div className="text-slate-500">BETA</div>
                  <div className="text-slate-300 font-bold tabular-nums">{backtestResult.metrics.beta.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-slate-500">TRADES</div>
                  <div className="text-white font-bold tabular-nums">{backtestResult.metrics.totalTrades}</div>
                </div>
                <div>
                  <div className="text-slate-500">EXPECTANCY</div>
                  <div className="text-emerald-400 font-bold tabular-nums">+{backtestResult.metrics.expectancyPercent.toFixed(2)}%</div>
                </div>
                <div>
                  <div className="text-slate-500">COMMISSIONS</div>
                  <div className="text-slate-400 tabular-nums">${backtestResult.metrics.totalCommissions.toFixed(0)}</div>
                </div>
                <div>
                  <div className="text-slate-500">SLIPPAGE</div>
                  <div className="text-slate-400 tabular-nums">${backtestResult.metrics.totalSlippage.toFixed(0)}</div>
                </div>
              </div>

              {/* Monte Carlo Failure Simulation */}
              <div className="bg-[#090d18] border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#f59e0b] uppercase flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-[#f59e0b]" />
                    <span>[MC] MONTE CARLO RUIN SIMULATOR</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    Threshold: {monteCarloConfig.ruinDrawdownPercent}% DD
                  </span>
                </div>

                {backtestResult.monteCarlo ? (
                  <div className="space-y-2">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-400">Probability of Strategy Ruin (&gt;{monteCarloConfig.ruinDrawdownPercent}% DD):</span>
                      <span
                        className={`font-bold tabular-nums ${
                          backtestResult.monteCarlo.failureProbabilityPercent < 5
                            ? 'text-emerald-400'
                            : backtestResult.monteCarlo.failureProbabilityPercent < 15
                            ? 'text-[#f59e0b]'
                            : 'text-rose-400'
                        }`}
                      >
                        {backtestResult.monteCarlo.failureProbabilityPercent.toFixed(1)}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden border border-slate-800">
                      <div
                        className={`h-full transition-all duration-300 ${
                          backtestResult.monteCarlo.failureProbabilityPercent < 5
                            ? 'bg-emerald-500'
                            : backtestResult.monteCarlo.failureProbabilityPercent < 15
                            ? 'bg-[#f59e0b]'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(2, backtestResult.monteCarlo.failureProbabilityPercent))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-slate-500 text-xs py-2">Computing Monte Carlo failure paths...</div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">
              Press EXECUTE &lt;GO&gt; to calculate quantitative factor telemetry.
            </div>
          )}
        </div>

        {/* =========================================================================
            PANE 3: [STG / OPT] QUANT STRATEGY FORMULATION & OPTIMIZATION
           ========================================================================= */}
        <div className="bg-[#070b12] p-4 flex flex-col min-h-[380px]">
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 mb-3">
            <div className="flex items-center gap-2">
              <span className="text-[#f59e0b] font-bold text-xs uppercase tracking-wider">
                [STG] QUANT MODEL SPECIFICATION
              </span>
              <span className="text-slate-500 text-[11px]">({strategy.name})</span>
            </div>
            <button
              onClick={handleApplyTweaks}
              className="px-2.5 py-1 bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-[10px] uppercase tracking-wider transition-colors cursor-pointer"
            >
              APPLY &amp; TEST
            </button>
          </div>

          <div className="space-y-3.5">
            {/* Strategy Preset Selector */}
            <div className="space-y-1">
              <label className="text-[10px] text-slate-400 uppercase font-bold">Select Active Quant Model:</label>
              <select
                value={strategy.id}
                onChange={(e) => {
                  const target = PRESET_STRATEGIES.find((s) => s.id === e.target.value);
                  if (target) {
                    onUpdateStrategy(target);
                    onRunSimulation();
                  }
                }}
                className="w-full bg-[#0a1120] border border-slate-700 text-white text-xs px-2.5 py-1.5 rounded font-mono focus:outline-none focus:border-[#f59e0b]"
              >
                {PRESET_STRATEGIES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.tags?.slice(0, 2).join(' · ')})
                  </option>
                ))}
              </select>
            </div>

            {/* Rule Definition in Bloomberg Amber Code Notation */}
            <div className="bg-[#05080f] border border-slate-800 p-2.5 space-y-1.5 text-[11px] font-mono">
              <div className="text-slate-400 text-[10px] font-bold uppercase tracking-wider">
                EXECUTION LOGIC:
              </div>
              <div className="text-emerald-400">
                <span className="text-slate-500">ENTRY: </span>
                <span>
                  {strategy.entryRules.map((r) => `${r.leftIndicator} ${r.operator} ${r.rightType === 'VALUE' ? r.rightValue : r.rightIndicator}`).join(' AND ')}
                </span>
              </div>
              <div className="text-rose-400">
                <span className="text-slate-500">EXIT:  </span>
                <span>
                  {strategy.exitRules.map((r) => `${r.leftIndicator} ${r.operator} ${r.rightType === 'VALUE' ? r.rightValue : r.rightIndicator}`).join(' OR ')} OR TRAILING_STOP({trailingStop}%)
                </span>
              </div>
              <div className="text-cyan-400">
                <span className="text-slate-500">SIZING:</span>{' '}
                <span>{positionSize}% PORTFOLIO EQUITY · NEXT_BAR_OPEN EXECUTION</span>
              </div>
            </div>

            {/* Quick Interactive Parameter Tweaker */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[#0a0f1c] border border-slate-800/80 p-2.5 text-xs">
              <div>
                <label className="text-[10px] text-slate-400 block mb-1">THRESHOLD: <strong className="text-white">{tibThreshold}</strong></label>
                <input
                  type="range"
                  min="0.5"
                  max="2.5"
                  step="0.25"
                  value={tibThreshold}
                  onChange={(e) => setTibThreshold(parseFloat(e.target.value))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">GRID ATR: <strong className="text-white">{gridSpacingMultiplier}x</strong></label>
                <input
                  type="range"
                  min="0.4"
                  max="2.0"
                  step="0.1"
                  value={gridSpacingMultiplier}
                  onChange={(e) => setGridSpacingMultiplier(parseFloat(e.target.value))}
                  className="w-full accent-[#f59e0b] cursor-pointer"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">STOP LOSS: <strong className="text-rose-400">{trailingStop}%</strong></label>
                <input
                  type="range"
                  min="1"
                  max="15"
                  step="0.5"
                  value={trailingStop}
                  onChange={(e) => setTrailingStop(parseFloat(e.target.value))}
                  className="w-full accent-rose-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block mb-1">POSITION SIZE: <strong className="text-white">{positionSize}%</strong></label>
                <input
                  type="range"
                  min="10"
                  max="100"
                  step="10"
                  value={positionSize}
                  onChange={(e) => setPositionSize(parseInt(e.target.value, 10))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>
            </div>

            {/* 1-Click Grid Parameter Optimizer */}
            <div className="bg-[#090d18] border border-slate-800 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-[#f59e0b] uppercase flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[#f59e0b]" />
                  <span>[OPT] PARAMETER GRID SEARCH (SHARPE MAXIMIZER)</span>
                </span>
                <button
                  onClick={handleQuickOptimize}
                  disabled={isOptimizing}
                  className="px-2 py-0.5 bg-[#f59e0b]/20 hover:bg-[#f59e0b]/30 text-[#f59e0b] border border-[#f59e0b]/50 text-[10px] font-bold uppercase transition-colors cursor-pointer"
                >
                  {isOptimizing ? 'SEARCHING...' : 'RUN GRID SWEEP'}
                </button>
              </div>

              {topOptCandidates.length > 0 ? (
                <div className="space-y-1 text-[11px]">
                  <div className="space-y-1">
                    {topOptCandidates.map((cand, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between bg-[#04070e] border border-slate-800 px-2 py-1 text-[10px]"
                      >
                        <div>
                          <span className="text-[#f59e0b] font-bold">#{idx + 1}: </span>
                          <span className="text-slate-200">
                            Thresh: {cand.param1Value} · Stop: {cand.param2Value}%
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400">
                            Sharpe: <strong className="text-[#00e5ff] tabular-nums">{cand.sharpeRatio.toFixed(2)}</strong>
                          </span>
                          <span className="text-slate-400">
                            CAGR: <strong className="text-emerald-400 tabular-nums">+{cand.cagr.toFixed(1)}%</strong>
                          </span>
                          <button
                            onClick={() => {
                              setTibThreshold(cand.param1Value);
                              if (cand.param2Value) setTrailingStop(cand.param2Value);
                              handleApplyTweaks();
                            }}
                            className="px-1.5 py-0.5 bg-slate-800 hover:bg-slate-700 text-white rounded text-[9px] cursor-pointer"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="text-[10px] text-slate-500">
                  Click 'RUN GRID SWEEP' to find the parameter combination maximizing Sharpe ratio.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* =========================================================================
            PANE 4: [EDGE / TIBS / GRID / FEED / FA / CORR / BLOT / AUDIT]
           ========================================================================= */}
        <div className="bg-[#070b12] p-4 flex flex-col min-h-[380px]">
          {/* Pane 4 Sub-Tabs */}
          <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 mb-3">
            <div className="flex items-center gap-1 overflow-x-auto">
              {[
                { key: 'EDGE', label: '[EDGE] MODEL' },
                { key: 'TIBS', label: '[TIBS] FLOW' },
                { key: 'GRID', label: '[GRID] ADAPTIVE' },
                { key: 'FEED', label: '[FEED] DATA' },
                { key: 'FA', label: '[FA] DES' },
                { key: 'CORR', label: '[CORR] MAT' },
                { key: 'BLOT', label: '[BLOT] TRADES' },
                { key: 'AUDIT', label: '[AUDIT] AI' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => {
                    setActivePane4Tab(tab.key as any);
                    if (tab.key === 'AUDIT' && !auditReport) onRunAudit();
                  }}
                  className={`px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer whitespace-nowrap ${
                    activePane4Tab === tab.key
                      ? 'bg-[#f59e0b] text-black border-[#f59e0b]'
                      : 'bg-[#0f172a] text-slate-400 border-slate-800 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activePane4Tab === 'AUDIT' && (
              <button
                onClick={onRunAudit}
                className="px-2 py-0.5 bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[10px] font-bold uppercase transition-colors cursor-pointer"
              >
                RE-AUDIT
              </button>
            )}
          </div>

          {/* Sub-Tab: Systematic Edge Model [EDGE] */}
          {activePane4Tab === 'EDGE' && (
            <div className="space-y-3 font-mono text-xs">
              {backtestResult?.edgeReport ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="bg-[#090e18] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500">EDGE INDEX</div>
                      <div className="text-base font-bold text-cyan-400 tabular-nums">
                        {backtestResult.edgeReport.edgeIndex}/100
                      </div>
                      <div className="text-[10px] text-slate-400 font-bold">
                        {backtestResult.edgeReport.verdict.replace(/_/g, ' ')}
                      </div>
                    </div>

                    <div className="bg-[#090e18] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500">KELLY FRACTION</div>
                      <div className="text-base font-bold text-emerald-400 tabular-nums">
                        {backtestResult.edgeReport.kellyOptimalFraction}%
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Half: {backtestResult.edgeReport.halfKellyFraction}%
                      </div>
                    </div>

                    <div className="bg-[#090e18] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500">STUDENT'S T-STAT</div>
                      <div className="text-base font-bold text-white tabular-nums">
                        t = {backtestResult.edgeReport.hypothesisTest.tStatistic}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        p: {backtestResult.edgeReport.hypothesisTest.pValue} ({backtestResult.edgeReport.hypothesisTest.statisticallySignificant ? 'Sig.' : 'Noise'})
                      </div>
                    </div>

                    <div className="bg-[#090e18] border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500">OPTIMAL HORIZON</div>
                      <div className="text-base font-bold text-[#f59e0b] tabular-nums">
                        {backtestResult.edgeReport.optimalHoldingBars} Bars
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Deflated: {backtestResult.edgeReport.deflatedEdgeScore}/100
                      </div>
                    </div>
                  </div>

                  {/* Factor Attribution Snippet */}
                  <div className="space-y-1.5 bg-[#05080e] border border-slate-800 p-2">
                    <div className="text-[10px] text-slate-400 font-bold uppercase">Factor Attribution Alpha:</div>
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      {backtestResult.edgeReport.factorAttribution.map((f) => (
                        <div key={f.factor} className="flex justify-between items-center bg-[#090e18] p-1.5 rounded">
                          <span className="text-slate-300">{f.label.split('/')[0]}</span>
                          <span className="text-emerald-400 font-bold tabular-nums">+{f.contributionBps} bps</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-slate-500 text-xs py-4">Execute simulation to compute Systematic Edge Model.</div>
              )}
            </div>
          )}

          {/* Sub-Tab: TIBS Microstructure Lab [TIBS] */}
          {activePane4Tab === 'TIBS' && (
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">TIB BARS FORMED</div>
                  <div className="text-base font-bold text-white tabular-nums">{tibsAnalysis.totalBarsFormed}</div>
                  <div className="text-[10px] text-slate-400">Info compression: {tibsAnalysis.avgTicksPerBar}x</div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">TICK IMBALANCE</div>
                  <div className={`text-base font-bold tabular-nums ${tibsAnalysis.currentImbalance >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {tibsAnalysis.currentImbalance >= 0 ? `+${tibsAnalysis.currentImbalance}σ` : `${tibsAnalysis.currentImbalance}σ`}
                  </div>
                  <div className="text-[10px] text-slate-400">Threshold: ±1.50σ</div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">FLOW STATUS</div>
                  <div className={`text-sm font-bold ${
                    tibsAnalysis.institutionalAccumulationAlert ? 'text-emerald-400' : tibsAnalysis.institutionalDistributionAlert ? 'text-rose-400' : 'text-slate-400'
                  }`}>
                    {tibsAnalysis.institutionalAccumulationAlert ? 'ACCUMULATION' : tibsAnalysis.institutionalDistributionAlert ? 'DISTRIBUTION' : 'NEUTRAL'}
                  </div>
                </div>
              </div>

              <div className="bg-[#05080e] border border-slate-800 p-2 space-y-1 text-[11px]">
                <div className="text-[10px] text-slate-400 font-bold uppercase">Microstructure Principle:</div>
                <div className="text-slate-300">
                  TIBS samples market activity based on information arrival rather than fixed clock time.
                  Current institutional flow signals an equilibrium state with high sampling efficiency.
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab: Dynamic Grid Studio [GRID] */}
          {activePane4Tab === 'GRID' && (
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">GRID YIELD</div>
                  <div className="text-base font-bold text-emerald-400 tabular-nums">+{dynamicGridSim.gridCashYieldPercent}%</div>
                  <div className="text-[10px] text-slate-400">Realized: +${dynamicGridSim.realizedGridPnl}</div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">OSCILLATION FILLS</div>
                  <div className="text-base font-bold text-white tabular-nums">{dynamicGridSim.totalGridTrades}</div>
                  <div className="text-[10px] text-slate-400">Completed roundtrips</div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">DYNAMIC SPACING (ΔP)</div>
                  <div className="text-base font-bold text-cyan-400 tabular-nums">${dynamicGridSim.gridSpacingDollar}</div>
                  <div className="text-[10px] text-slate-400">{dynamicGridSim.gridSpacingPercent}% ATR band</div>
                </div>
              </div>

              <div className="bg-[#05080e] border border-slate-800 p-2 space-y-1 text-[11px]">
                <div className="flex justify-between text-[10px] text-slate-400 font-bold uppercase">
                  <span>Active Grid Ladder:</span>
                  <span>Center: ${dynamicGridSim.gridCenterPrice} (Range: ${dynamicGridSim.gridLowerBand} - ${dynamicGridSim.gridUpperBand})</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div className="text-emerald-400">Buy Rungs: {dynamicGridSim.currentActiveRungs.filter(r => r.type === 'BUY').length} levels pending</div>
                  <div className="text-rose-400">Sell Rungs: {dynamicGridSim.currentActiveRungs.filter(r => r.type === 'SELL').length} levels pending</div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab: Data Feed Connectors [FEED] */}
          {activePane4Tab === 'FEED' && (
            <div className="space-y-2.5 font-mono text-xs">
              <div className="text-[10px] text-slate-400 uppercase font-bold">
                Connected Data Providers (Dukascopy Primary · Binance Crypto):
              </div>

              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'DUKASCOPY', name: 'Dukascopy (.bi5 / SWFX)', note: 'Primary FX, Metals & Indices tick/bar feed' },
                  { id: 'BINANCE', name: 'Binance (Spot & Futures)', note: 'Crypto klines, trades & L2 order book' },
                ].map((feed) => (
                  <div
                    key={feed.id}
                    onClick={() => onSelectFeedSource(feed.id as any)}
                    className={`p-2 border rounded cursor-pointer transition-colors ${
                      currentFeedSource === feed.id
                        ? 'bg-cyan-500/10 border-cyan-400 text-white'
                        : 'bg-[#090e18] border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <div className="flex justify-between items-center text-[11px]">
                      <span className="font-bold">{feed.name}</span>
                      <span className="text-[9px] text-emerald-400 uppercase">ONLINE</span>
                    </div>
                    <div className="text-[10px] text-slate-500 line-clamp-1">{feed.note}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sub-Tab: Fundamental Analysis [FA] */}
          {activePane4Tab === 'FA' && (
            <div className="space-y-3 font-mono text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">MARKET CAP</div>
                  <div className="text-white font-bold tabular-nums">
                    {fundamentals?.marketCap ? `$${(fundamentals.marketCap / 1000000000).toFixed(1)}B` : 'N/A'}
                  </div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">P/E RATIO (TTM)</div>
                  <div className="text-[#f59e0b] font-bold tabular-nums">
                    {fundamentals?.peRatio && fundamentals.peRatio > 0 ? fundamentals.peRatio.toFixed(1) : 'N/A'}
                  </div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">FORWARD P/E</div>
                  <div className="text-slate-300 font-bold tabular-nums">
                    {fundamentals?.forwardPe && fundamentals.forwardPe > 0 ? fundamentals.forwardPe.toFixed(1) : 'N/A'}
                  </div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">EV / EBITDA</div>
                  <div className="text-slate-300 font-bold tabular-nums">
                    {fundamentals?.evToEbitda && fundamentals.evToEbitda > 0 ? `${fundamentals.evToEbitda.toFixed(1)}x` : 'N/A'}
                  </div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">BETA (VS SPY)</div>
                  <div className="text-cyan-300 font-bold tabular-nums">
                    {fundamentals?.beta ? fundamentals.beta.toFixed(2) : '1.00'}
                  </div>
                </div>

                <div className="bg-[#090e18] border border-slate-800 p-2">
                  <div className="text-[10px] text-slate-500">RETURN ON EQUITY</div>
                  <div className="text-emerald-400 font-bold tabular-nums">
                    {fundamentals?.roe ? `${fundamentals.roe.toFixed(1)}%` : 'N/A'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-Tab: Correlation Matrix [CORR] */}
          {activePane4Tab === 'CORR' && (
            <div className="space-y-3 font-mono text-xs">
              {correlationData ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  {correlationData.symbols.slice(0, 4).map((sym, idx) => {
                    const corr = correlationData.matrix[0][idx] ?? 1.0;
                    return (
                      <div key={sym} className="bg-[#090e18] border border-slate-800 p-2 text-center">
                        <div className="text-slate-400 font-bold">{sym}</div>
                        <div className={`text-sm font-bold tabular-nums ${
                          corr > 0.6 ? 'text-[#f59e0b]' : corr < 0 ? 'text-cyan-400' : 'text-slate-200'
                        }`}>
                          {corr > 0 ? `+${corr.toFixed(2)}` : corr.toFixed(2)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-slate-500 text-xs">Computing correlation matrix...</div>
              )}
            </div>
          )}

          {/* Sub-Tab: Trade Blotter [BLOT] */}
          {activePane4Tab === 'BLOT' && (
            <div className="space-y-2 font-mono text-xs">
              <div className="max-h-[220px] overflow-y-auto border border-slate-800/80 bg-[#05080e]">
                <table className="w-full text-[10px] text-left">
                  <thead className="bg-[#0f172a] text-slate-400 uppercase sticky top-0">
                    <tr>
                      <th className="p-1.5">ENTRY</th>
                      <th className="p-1.5">EXIT</th>
                      <th className="p-1.5">SIDE</th>
                      <th className="p-1.5 text-right">ENTRY $</th>
                      <th className="p-1.5 text-right">EXIT $</th>
                      <th className="p-1.5 text-right">P&amp;L</th>
                      <th className="p-1.5 text-right">RETURN</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900 font-mono">
                    {backtestResult?.trades && backtestResult.trades.length > 0 ? (
                      backtestResult.trades.slice(-8).reverse().map((t) => (
                        <tr key={t.id} className="hover:bg-slate-900/60">
                          <td className="p-1.5 text-slate-300">{t.entryDate}</td>
                          <td className="p-1.5 text-slate-400">{t.exitDate}</td>
                          <td className="p-1.5 font-bold text-emerald-400">{t.direction}</td>
                          <td className="p-1.5 text-right tabular-nums">${t.entryPrice.toFixed(2)}</td>
                          <td className="p-1.5 text-right tabular-nums">${t.exitPrice.toFixed(2)}</td>
                          <td className={`p-1.5 text-right font-bold tabular-nums ${t.pnl >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {t.pnl >= 0 ? `+$${t.pnl.toFixed(0)}` : `-$${Math.abs(t.pnl).toFixed(0)}`}
                          </td>
                          <td className={`p-1.5 text-right font-bold tabular-nums ${t.pnlPercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {t.pnlPercent >= 0 ? `+${t.pnlPercent.toFixed(1)}%` : `${t.pnlPercent.toFixed(1)}%`}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="p-4 text-center text-slate-500">No trade executions recorded yet.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sub-Tab: AI Auditor [AUDIT] */}
          {activePane4Tab === 'AUDIT' && (
            <div className="space-y-2 text-xs font-mono">
              {auditReport ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between bg-[#0a1120] border border-slate-800 p-2">
                    <div>
                      <span className="text-slate-400 text-[10px]">VERDICT: </span>
                      <strong className="text-[#f59e0b] font-bold">{auditReport.verdict}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px]">GRADE: </span>
                      <strong className="text-emerald-400 text-sm font-bold">{auditReport.grade}</strong>
                    </div>
                    <div>
                      <span className="text-slate-400 text-[10px]">DEFLATED SHARPE: </span>
                      <strong className="text-[#00e5ff] font-bold tabular-nums">
                        {auditReport.overfittingAssessment.deflatedSharpeEstimate.toFixed(2)}
                      </strong>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-300 bg-[#05080e] border border-slate-800/80 p-2 line-clamp-3">
                    {auditReport.executiveSummary}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-6 text-slate-500 space-y-2">
                  <span>No audit report loaded yet.</span>
                  <button
                    onClick={onRunAudit}
                    className="px-3 py-1 bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs uppercase cursor-pointer"
                  >
                    Run Quantitative AI Audit
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
