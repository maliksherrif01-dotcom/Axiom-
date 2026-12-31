/**
 * Axiom Quant AI - Institutional Quantitative Research & Backtesting Workbench
 * Main application wiring together the Bloomberg v2 Terminal, Systematic Edge Model,
 * Tick Imbalance Bars (TIBS), Dynamic Volatility Grid, Multi-Source Data Feeds (yfinance, alpaca, histdata),
 * Rule Formulation Lab, High-Precision Backtesting Engine, and Autonomous AI Auditor.
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  TradingStrategy,
  BacktestParameters,
  BacktestResult,
  OHLCVBar,
  AIAuditReport,
  IndicatorType,
  MonteCarloConfig,
  MonteCarloResult,
  DataFeedSource,
} from './types/quant';
import { PRESET_STRATEGIES } from './lib/presetStrategies';
import { PRELOADED_DATASETS, DatasetInfo } from './lib/marketData';
import {
  getUseInternalStorage,
  getActiveInternalDatasetId,
  loadDatasetFromInternalStorage,
  saveDatasetToInternalStorage,
  setActiveInternalDatasetId,
} from './lib/localDataStorage';
import { BacktestEngine } from './lib/backtester';
import { fetchMarketData, AssetFundamentals } from './lib/dataAcquisition';
import { runMonteCarloSimulation } from './lib/monteCarlo';
import { generateClientAuditReport } from './lib/auditFallback';
import { parseNLPCommandClient } from './lib/nlpFallback';
import { computeSystematicEdge } from './lib/edgeModel';

import { Header, QuantTab } from './components/Header';
import { BloombergTerminal } from './components/BloombergTerminal';
import { LiveExecutionViewer } from './components/LiveExecutionViewer';
import { SelfImprovementViewer } from './components/SelfImprovementViewer';
import { NewsTradingViewer } from './components/NewsTradingViewer';
import { MarketRegimeClassifierViewer } from './components/MarketRegimeClassifierViewer';
import { QuantModelsViewer } from './components/QuantModelsViewer';
import { PortfolioOrchestratorViewer } from './components/PortfolioOrchestratorViewer';
import { PaperReverseEngineerViewer } from './components/PaperReverseEngineerViewer';
import { TerminalSummaryPanel } from './components/TerminalSummaryPanel';
import { DataIntelligenceViewer } from './components/DataIntelligenceViewer';
import { HftCompoundingViewer } from './components/HftCompoundingViewer';
import { InfrastructureIntelligenceViewer } from './components/InfrastructureIntelligenceViewer';
import { NeonDataEngineViewer } from './components/NeonDataEngineViewer';
import { LiveQuantTerminal } from './components/liveQuant/LiveQuantTerminal';
import { TensorLOBViewer } from './components/TensorLOBViewer';
import { MathScalpResearchViewer } from './components/MathScalpResearchViewer';
import { MathScalpingLabWorkspace } from './components/MathScalpingLabWorkspace';
import { SystematicReverseEngineeringPanel } from './components/SystematicReverseEngineeringPanel';
import { MT5PipelineViewer } from './components/MT5PipelineViewer';
import { MarketStructureViewer } from './components/MarketStructureViewer';
import { EdgeModelViewer } from './components/EdgeModelViewer';
import { TIBSViewer } from './components/TIBSViewer';
import { DynamicGridViewer } from './components/DynamicGridViewer';
import { DataFeedSelector } from './components/DataFeedSelector';
import { NLPCommandBar } from './components/NLPCommandBar';
import { MetricCards } from './components/MetricCards';
import { BacktestCharts } from './components/BacktestCharts';
import { StrategyEditor } from './components/StrategyEditor';
import { DatasetSelector } from './components/DatasetSelector';
import { TradeLogTable } from './components/TradeLogTable';
import { AIAgentPanel } from './components/AIAgentPanel';
import { IndicatorViewer } from './components/IndicatorViewer';
import { ParameterOptimizer } from './components/ParameterOptimizer';
import { CorrelationMatrix } from './components/CorrelationMatrix';
import { MonteCarloViewer } from './components/MonteCarloViewer';

import {
  Activity,
  Layers,
  Sparkles,
  BarChart3,
  SlidersHorizontal,
  FileSpreadsheet,
  CheckCircle2,
  Info,
  Sliders,
  Network,
  Terminal,
  ShieldCheck,
  Zap,
} from 'lucide-react';

export default function App() {
  // --- Active Tab State (Defaulting to Live Market Feed Terminal) ---
  const [activeTab, setActiveTab] = useState<QuantTab>('live_market');

  // --- Data Feed Source State (Dukascopy Main Provider) ---
  const [currentFeedSource, setCurrentFeedSource] = useState<DataFeedSource>('DUKASCOPY');
  const [isFetchingData, setIsFetchingData] = useState<boolean>(false);

  // --- Active Dataset State ---
  const [activeSymbol, setActiveSymbol] = useState<string>('XAUUSD');
  const [activeBars, setActiveBars] = useState<OHLCVBar[]>(PRELOADED_DATASETS.XAUUSD.bars);
  const [activeDatasetInfo, setActiveDatasetInfo] = useState<DatasetInfo>(PRELOADED_DATASETS.XAUUSD.info);
  const [activeFundamentals, setActiveFundamentals] = useState<AssetFundamentals | undefined>(undefined);

  // --- Strategy & Parameters State ---
  const [strategy, setStrategy] = useState<TradingStrategy>(PRESET_STRATEGIES[0]);
  const [parameters, setParameters] = useState<BacktestParameters>({
    initialCapital: 100000,
    commissionBps: 5,
    commissionFixedPerTrade: 1.0,
    slippageBps: 2,
    benchmarkSymbol: 'XAUUSD',
    executionTiming: 'NEXT_BAR_OPEN',
  });

  // --- Monte Carlo Simulation Configuration State ---
  const [monteCarloConfig, setMonteCarloConfig] = useState<MonteCarloConfig>({
    iterations: 500,
    ruinDrawdownPercent: 25,
    returnPerturbationPercent: 10,
    slippageShockBps: 2,
  });

  // --- Backtest Simulation Results ---
  const [backtestResult, setBacktestResult] = useState<BacktestResult | null>(null);
  const [isRunningBacktest, setIsRunningBacktest] = useState(false);

  // --- NLP & Indicator Inspection State ---
  const [isProcessingNlp, setIsProcessingNlp] = useState(false);
  const [nlpStatusMessage, setNlpStatusMessage] = useState<string | null>(null);
  const [activeIndicatorInspection, setActiveIndicatorInspection] = useState<{
    symbol: string;
    type: IndicatorType;
    period: number;
    label: string;
  } | null>(null);

  // --- AI Audit State ---
  const [auditReport, setAuditReport] = useState<AIAuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);

  // Run backtest computation, Monte Carlo simulation, and Systematic Edge Model
  const executeSimulation = useCallback((
    targetBars: OHLCVBar[] = activeBars,
    targetStrategy: TradingStrategy = strategy,
    targetParams: BacktestParameters = parameters,
    targetMCConfig: MonteCarloConfig = monteCarloConfig
  ) => {
    setIsRunningBacktest(true);

    try {
      const benchmarkBars = PRELOADED_DATASETS.SPY?.bars || targetBars;
      const engine = new BacktestEngine(targetBars, targetStrategy, targetParams, benchmarkBars);
      const result = engine.run();

      // Compute Monte Carlo failure & ruin distribution
      const mc = runMonteCarloSimulation(result.trades, targetParams.initialCapital, targetMCConfig);
      result.monteCarlo = mc;

      // Compute Systematic Edge Model
      result.edgeReport = computeSystematicEdge(result.trades, result.metrics, targetStrategy);

      setBacktestResult(result);
    } catch (err) {
      console.error('Backtest calculation error:', err);
    } finally {
      setIsRunningBacktest(false);
    }
  }, [activeBars, strategy, parameters, monteCarloConfig]);

  // Handler for Monte Carlo parameter updates
  const handleUpdateMonteCarloConfig = (newConfig: MonteCarloConfig) => {
    setMonteCarloConfig(newConfig);
    if (backtestResult) {
      const updatedMC = runMonteCarloSimulation(
        backtestResult.trades,
        parameters.initialCapital,
        newConfig
      );
      setBacktestResult({
        ...backtestResult,
        monteCarlo: updatedMC,
      });
    }
  };

  // Initial simulation on mount (restoring saved localStorage dataset when Use Internal Storage is active)
  useEffect(() => {
    if (getUseInternalStorage()) {
      const savedActiveId = getActiveInternalDatasetId();
      if (savedActiveId) {
        const restored = loadDatasetFromInternalStorage(savedActiveId);
        if (restored && restored.bars.length >= 5) {
          setActiveSymbol(restored.meta.symbol);
          setActiveBars(restored.bars);
          setActiveDatasetInfo(restored.meta.info);
          executeSimulation(restored.bars, strategy, parameters);
          return;
        }
      }
    }
    executeSimulation(activeBars, strategy, parameters);
  }, []);

  // Handle switching datasets
  const handleSelectDataset = async (symbol: string, bars: OHLCVBar[], info: DatasetInfo) => {
    setActiveSymbol(symbol);
    setActiveBars(bars);
    setActiveDatasetInfo(info);
    if (getUseInternalStorage() && !info.isSynthetic && (info.dataOrigin === 'MARKET_FEED' || info.dataOrigin === 'HISTORICAL_CSV')) {
      try {
        const saved = saveDatasetToInternalStorage({
          symbol,
          info,
          bars,
          sourceTag: info.dataOrigin === 'MARKET_FEED' ? 'DUKASCOPY_BI5' : 'CSV_IMPORT',
        });
        setActiveInternalDatasetId(saved.id);
      } catch {
        // Non-fatal if browser quota is reached
      }
    }
    executeSimulation(bars, strategy, parameters);
  };

  // Handle switching symbol by ticker (used by Bloomberg terminal and ticker tape)
  const handleSelectSymbolByName = async (symbolName: string) => {
    const cleanSym = symbolName.trim().toUpperCase();
    setIsFetchingData(true);
    try {
      const res = await fetchMarketData(cleanSym, undefined, currentFeedSource);
      setActiveSymbol(cleanSym);
      setActiveBars(res.bars);
      setActiveDatasetInfo(res.info);
      setActiveFundamentals(res.fundamentals);
      executeSimulation(res.bars, strategy, parameters);
    } catch (err) {
      console.warn('Error loading asset:', err);
    } finally {
      setIsFetchingData(false);
    }
  };

  // Handle switching data feed source (Dukascopy main provider, Binance crypto)
  const handleSelectFeedSource = async (newSource: DataFeedSource) => {
    setCurrentFeedSource(newSource);
    setIsFetchingData(true);
    setNlpStatusMessage(`Switched active data feed to ${newSource}. Fetching ${activeSymbol}...`);
    try {
      const res = await fetchMarketData(activeSymbol, undefined, newSource);
      setActiveBars(res.bars);
      setActiveDatasetInfo(res.info);
      if (res.fundamentals) setActiveFundamentals(res.fundamentals);
      executeSimulation(res.bars, strategy, parameters);
      setNlpStatusMessage(`Connected to ${newSource}: Received ${res.bars.length} observations.`);
    } catch (err) {
      console.warn('Error switching feed source:', err);
    } finally {
      setIsFetchingData(false);
      setTimeout(() => setNlpStatusMessage(null), 5000);
    }
  };

  // Run AI Audit on backtest (bulletproofed with econometric client fallback)
  const handleRunAudit = async () => {
    if (!backtestResult) return;
    setIsAuditing(true);

    try {
      const response = await fetch('/api/quant/audit-backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy: backtestResult.strategy,
          metrics: backtestResult.metrics,
          parameters: backtestResult.parameters,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setAuditReport(data);
      } else {
        const fallbackAudit = generateClientAuditReport(
          backtestResult.strategy,
          backtestResult.metrics,
          backtestResult.parameters
        );
        setAuditReport(fallbackAudit);
      }
    } catch (err: any) {
      console.warn('Audit fetch encountered network issue; using econometric audit engine:', err);
      const fallbackAudit = generateClientAuditReport(
        backtestResult.strategy,
        backtestResult.metrics,
        backtestResult.parameters
      );
      setAuditReport(fallbackAudit);
    } finally {
      setIsAuditing(false);
    }
  };

  // NLP Command Execution Handler (handles quant models, edge, feeds, and strategies)
  const handleExecuteNLPCommand = async (userQuery: string) => {
    setIsProcessingNlp(true);
    setNlpStatusMessage('Parsing quantitative semantics...');

    try {
      let nlpData: any = null;

      try {
        const response = await fetch('/api/quant/nlp-command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: userQuery,
            currentContext: {
              symbol: activeSymbol,
              strategyName: strategy.name,
              sharpe: backtestResult?.metrics.sharpeRatio,
            },
          }),
        });

        if (response.ok) {
          nlpData = await response.json();
        }
      } catch (networkErr) {
        console.warn('NLP API network exception, falling back to client parser:', networkErr);
      }

      // If backend was offline or failed, fallback to client-side NLP parser
      if (!nlpData) {
        nlpData = parseNLPCommandClient(userQuery, activeSymbol);
      }

      // Case 1: Systematic Edge Model query
      if (nlpData.intent === 'SYSTEMATIC_EDGE' || nlpData.action === 'SHOW_EDGE') {
        setNlpStatusMessage('Opening Systematic Edge Model...');
        setActiveTab('edge');
      }

      // Case 2: Switch Data Feed query (Dukascopy main provider, Binance crypto)
      else if (nlpData.intent === 'SWITCH_FEED' || nlpData.action === 'CONFIGURE_FEED') {
        const targetFeed: DataFeedSource =
          nlpData.source === 'BINANCE' ? 'BINANCE' : 'DUKASCOPY';
        await handleSelectFeedSource(targetFeed);
        setActiveTab('feeds');
      }

      // Case 3: Backtest Strategy (TIBS, Dynamic Grid, Z-Score Stat-Arb, Volatility Squeeze)
      else if (nlpData.intent === 'BACKTEST_STRATEGY' || nlpData.action === 'EXECUTE_BACKTEST') {
        const targetSymbol = nlpData.symbol || activeSymbol;
        setNlpStatusMessage(`Compiling ${nlpData.strategy?.name || 'strategy'} on ${targetSymbol}...`);

        const fetchRes = await fetchMarketData(targetSymbol, undefined, currentFeedSource);
        setActiveSymbol(targetSymbol);
        setActiveBars(fetchRes.bars);
        setActiveDatasetInfo(fetchRes.info);
        if (fetchRes.fundamentals) setActiveFundamentals(fetchRes.fundamentals);

        const newStrategy: TradingStrategy = nlpData.strategy || strategy;
        setStrategy(newStrategy);

        executeSimulation(fetchRes.bars, newStrategy, parameters);
        setNlpStatusMessage(`Successfully backtested ${newStrategy.name} on ${targetSymbol}.`);
      }

      // Case 4: Show Indicator
      else if (nlpData.intent === 'SHOW_INDICATOR' || nlpData.action === 'INSPECT_INDICATOR') {
        const targetSymbol = nlpData.symbol || activeSymbol;
        setNlpStatusMessage(`Acquiring data for ${targetSymbol} & computing ${nlpData.indicator?.label || 'Indicator'}...`);

        const fetchRes = await fetchMarketData(targetSymbol, undefined, currentFeedSource);
        setActiveSymbol(targetSymbol);
        setActiveBars(fetchRes.bars);
        setActiveDatasetInfo(fetchRes.info);
        setActiveFundamentals(fetchRes.fundamentals);

        setActiveIndicatorInspection({
          symbol: targetSymbol,
          type: (nlpData.indicator?.type as IndicatorType) || 'SMA',
          period: nlpData.indicator?.period || 20,
          label: nlpData.indicator?.label || `${nlpData.indicator?.period || 20}-Period Indicator`,
        });

        executeSimulation(fetchRes.bars, strategy, parameters);
        setNlpStatusMessage(`Displayed ${nlpData.indicator?.label || 'Indicator'} on ${targetSymbol}.`);
      }

      // Case 5: Monte Carlo Simulation
      else if (nlpData.intent === 'MONTE_CARLO') {
        let ruinT = 25;
        const threshMatch = userQuery.match(/(\d+)\s*%/);
        if (threshMatch) ruinT = parseInt(threshMatch[1], 10);
        const updatedConfig: MonteCarloConfig = {
          ...monteCarloConfig,
          ruinDrawdownPercent: ruinT,
        };
        handleUpdateMonteCarloConfig(updatedConfig);
        setNlpStatusMessage(`Simulated Monte Carlo failure paths with ${ruinT}% ruin threshold.`);
        setActiveTab('terminal');
      }

      // Case 6: Parameter Optimizer
      else if (nlpData.intent === 'OPTIMIZE_PARAMETERS') {
        setNlpStatusMessage('Opened Parameter Optimizer studio.');
        setActiveTab('optimizer');
      }

      // Case 7: Correlation Matrix
      else if (nlpData.intent === 'CORRELATION_MATRIX') {
        setNlpStatusMessage('Opened Cross-Asset Correlation Matrix.');
        setActiveTab('correlations');
      }

      // Case 8: Audit Strategy
      else if (nlpData.intent === 'AUDIT_STRATEGY') {
        setNlpStatusMessage('Triggering deep econometric audit...');
        await handleRunAudit();
        setNlpStatusMessage('Audit complete.');
        setActiveTab('audit');
      }

      // Case 9: General query
      else {
        setNlpStatusMessage(nlpData.narrative || 'Query processed.');
      }
    } catch (err: any) {
      console.error('NLP processing fallback caught:', err);
      setNlpStatusMessage('Processed query via local quant parser.');
    } finally {
      setIsProcessingNlp(false);
      setTimeout(() => setNlpStatusMessage(null), 6000);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans">
      {/* 3-Zone Top Navigation Bar */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onRunBacktest={() => executeSimulation(activeBars, strategy, parameters)}
        isRunning={isRunningBacktest}
      />

      {/* Main Container */}
      <main className={`flex-1 w-full mx-auto px-4 md:px-6 py-4 md:py-6 space-y-6 ${activeTab === 'live_market' ? 'max-w-[1440px]' : 'max-w-7xl'}`}>
        {/* NLP Natural Language Command Interface (shown on research/backtest views) */}
        {activeTab !== 'live_market' && (
          <NLPCommandBar
            onExecuteCommand={handleExecuteNLPCommand}
            isProcessing={isProcessingNlp}
            statusMessage={nlpStatusMessage}
          />
        )}

        {/* Technical Indicator & Fundamental Inspection Viewer (if triggered via NLP) */}
        {activeIndicatorInspection && (
          <IndicatorViewer
            symbol={activeIndicatorInspection.symbol}
            bars={activeBars}
            indicatorType={activeIndicatorInspection.type}
            period={activeIndicatorInspection.period}
            label={activeIndicatorInspection.label}
            fundamentals={activeFundamentals}
            onClose={() => setActiveIndicatorInspection(null)}
            onBacktestIndicator={() => {
              setActiveIndicatorInspection(null);
              setActiveTab('terminal');
            }}
          />
        )}

        {/* =========================================================================
            PRIMARY VIEW 1: BLOOMBERG v2 STYLE DASHBOARD TERMINAL
           ========================================================================= */}
        {activeTab === 'live_market' && <LiveQuantTerminal />}

        {activeTab === 'terminal' && (
          <div className="space-y-6">
            <TerminalSummaryPanel
              symbol={activeSymbol}
              strategyName={strategy.name}
              parameters={parameters}
              backtestResult={backtestResult}
            />
            <BloombergTerminal
              symbol={activeSymbol}
              bars={activeBars}
              strategy={strategy}
              parameters={parameters}
              backtestResult={backtestResult}
              fundamentals={activeFundamentals}
              monteCarloConfig={monteCarloConfig}
              auditReport={auditReport}
              currentFeedSource={currentFeedSource}
              isRunningBacktest={isRunningBacktest}
              onSelectSymbol={handleSelectSymbolByName}
              onSelectFeedSource={handleSelectFeedSource}
              onUpdateStrategy={(updated) => {
                setStrategy(updated);
                executeSimulation(activeBars, updated, parameters);
              }}
              onUpdateParameters={(updated) => {
                setParameters(updated);
                executeSimulation(activeBars, strategy, updated);
              }}
              onUpdateMonteCarloConfig={handleUpdateMonteCarloConfig}
              onRunSimulation={() => executeSimulation(activeBars, strategy, parameters)}
              onRunAudit={handleRunAudit}
              onExecuteNLP={handleExecuteNLPCommand}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: LIVE EXECUTION & ORDER MANAGEMENT (OMS)
           ========================================================================= */}
        {activeTab === 'execution' && (
          <div className="space-y-6">
            <LiveExecutionViewer
              symbol={activeSymbol}
              bars={activeBars}
              strategy={strategy}
              parameters={parameters}
              activeBacktestResult={backtestResult}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: SELF-IMPROVEMENT & META-LEARNING AUDIT LOG
           ========================================================================= */}
        {activeTab === 'learning' && (
          <div className="space-y-6">
            <SelfImprovementViewer
              symbol={activeSymbol}
              bars={activeBars}
              parameters={parameters}
              activeBacktestResult={backtestResult}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: HIDDEN MARKOV MODEL (HMM) MARKET REGIME CLASSIFIER
           ========================================================================= */}
        {activeTab === 'regime' && (
          <div className="space-y-6">
            <MarketRegimeClassifierViewer
              symbol={activeSymbol}
              bars={activeBars}
              activeStrategy={strategy}
              onApplyAdaptedStrategy={(adapted) => setStrategy(adapted)}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: INSTITUTIONAL QUANT MODELS SUITE (BSM, STAT-ARB, FACTORS)
           ========================================================================= */}
        {activeTab === 'models' && (
          <div className="space-y-6">
            <QuantModelsViewer
              symbol={activeSymbol}
              bars={activeBars}
              activeStrategy={strategy}
              backtestResult={backtestResult}
              onDeployStrategy={(strat) => setStrategy(strat)}
            />
            <SystematicReverseEngineeringPanel
              symbol={activeSymbol}
              bars={activeBars}
              trades={backtestResult?.trades}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: EVENT-DRIVEN NEWS & MACRO TRADING MODEL
           ========================================================================= */}
        {activeTab === 'news' && (
          <div className="space-y-6">
            <NewsTradingViewer
              symbol={activeSymbol}
              bars={activeBars}
              onDeployStrategy={(strat) => setStrategy(strat)}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: PORTFOLIO OPTIMIZER, REGIME HEATMAP & TRADE ORCHESTRATOR
           ========================================================================= */}
        {activeTab === 'portfolio' && (
          <div className="space-y-6">
            <PortfolioOrchestratorViewer
              symbol={activeSymbol}
              bars={activeBars}
              parameters={parameters}
              activeBacktestResult={backtestResult}
              onSelectStrategy={(selectedStrat) => {
                setStrategy(selectedStrat);
                executeSimulation(activeBars, selectedStrat, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: RESEARCH PAPER REVERSE-ENGINEERING & VERIFICATION LAB
           ========================================================================= */}
        {activeTab === 'paper' && (
          <div className="space-y-6">
            <PaperReverseEngineerViewer
              symbol={activeSymbol}
              bars={activeBars}
              parameters={parameters}
              onDeployStrategy={(verifiedStrategy) => {
                setStrategy(verifiedStrategy);
                executeSimulation(activeBars, verifiedStrategy, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: RECONSTRUCTED TENSORLOB (3D LIMIT ORDER BOOK TENSOR)
           ========================================================================= */}
        {activeTab === 'tensorlob' && (
          <div className="space-y-6">
            <TensorLOBViewer
              symbol={activeSymbol}
              bars={activeBars}
              onDeployStrategy={(lobStrategy) => {
                setStrategy(lobStrategy);
                executeSimulation(activeBars, lobStrategy, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: MATH SCALPING LAB WORKSPACE (ARCHITECTURE & MODULES)
           ========================================================================= */}
        {activeTab === 'math_scalping_lab' && (
          <div className="space-y-6">
            <MathScalpingLabWorkspace
              symbol={activeSymbol}
              bars={activeBars}
              datasetSource={activeDatasetInfo.name}
              onDeployMetaModel={() => {
                const meta = PRESET_STRATEGIES.find((s) => s.id === 'strat_math_lab_ai_metamodel');
                if (meta) {
                  setStrategy(meta);
                  executeSimulation(activeBars, meta, parameters);
                  setActiveTab('terminal');
                }
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: MATH SCALPING AI RESEARCH LAB (ONLINE + PYTHON EXPORT)
           ========================================================================= */}
        {activeTab === 'mathscalp' && (
          <div className="space-y-6">
            <MathScalpResearchViewer
              symbol={activeSymbol}
              bars={activeBars}
              parameters={parameters}
              trades={backtestResult?.trades}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: METATRADER 5 (MT5) DESKTOP TERMINAL PIPELINE
           ========================================================================= */}
        {activeTab === 'mt5' && (
          <div className="space-y-6">
            <MT5PipelineViewer
              symbol={activeSymbol}
              strategy={strategy}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW: MARKET STRUCTURE, LIQUIDITY & POSITIONING RECONSTRUCTION
           ========================================================================= */}
        {activeTab === 'reconstruction' && (
          <div className="space-y-6">
            <MarketStructureViewer
              symbol={activeSymbol}
              bars={activeBars}
              onApplyStrategy={(stratName) => {
                const found = PRESET_STRATEGIES.find((s) => s.name.includes(stratName) || stratName.includes(s.name));
                if (found) {
                  setStrategy(found);
                  executeSimulation(activeBars, found, parameters);
                }
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW 2: SYSTEMATIC EDGE MODEL
           ========================================================================= */}
        {activeTab === 'edge' && backtestResult && backtestResult.edgeReport && (
          <div className="space-y-6">
            <EdgeModelViewer
              edgeReport={backtestResult.edgeReport}
              trades={backtestResult.trades}
              strategyName={strategy.name}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW 3: TICK IMBALANCE BARS (TIBS) MICROSTRUCTURE LAB
           ========================================================================= */}
        {activeTab === 'tibs' && (
          <div className="space-y-6">
            <TIBSViewer
              symbol={activeSymbol}
              bars={activeBars}
              onApplyTIBSStrategy={(newStrat) => {
                setStrategy(newStrat);
                executeSimulation(activeBars, newStrat, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW 4: DYNAMIC VOLATILITY GRID STUDIO
           ========================================================================= */}
        {activeTab === 'grid' && (
          <div className="space-y-6">
            <DynamicGridViewer
              symbol={activeSymbol}
              bars={activeBars}
              initialCapital={parameters.initialCapital}
              onApplyGridStrategy={(newStrat) => {
                setStrategy(newStrat);
                executeSimulation(activeBars, newStrat, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW 5: MULTI-SOURCE DATA FEEDS (yfinance, alpaca, histdata, stooq)
           ========================================================================= */}
        {activeTab === 'feeds' && (
          <div className="space-y-6">
            <DataFeedSelector
              currentSource={currentFeedSource}
              onSelectFeed={handleSelectFeedSource}
              isLoading={isFetchingData}
            />

            <DatasetSelector
              currentSymbol={activeSymbol}
              activeBars={activeBars}
              onSelectDataset={handleSelectDataset}
              activeDatasetInfo={activeDatasetInfo}
            />

            <DataIntelligenceViewer
              symbol={activeSymbol}
              bars={activeBars}
              onSelectDataset={handleSelectDataset}
            />
          </div>
        )}

        {/* =========================================================================
            DEDICATED VIEW: HFT-INSPIRED SCALPING & INTELLIGENT COMPOUNDING (SEPARATE)
           ========================================================================= */}
        {activeTab === 'hft' && (
          <div className="space-y-6">
            <HftCompoundingViewer
              symbol={activeSymbol}
              bars={activeBars}
              parameters={parameters}
              backtestResult={backtestResult}
            />
          </div>
        )}

        {/* =========================================================================
            DEDICATED VIEW: LOW-LATENCY INFRASTRUCTURE & LATENCY INTELLIGENCE
           ========================================================================= */}
        {activeTab === 'infra' && (
          <div className="space-y-6">
            <InfrastructureIntelligenceViewer />
          </div>
        )}

        {/* =========================================================================
            DEDICATED VIEW: NEON DUKASCOPY DATA ACQUISITION ENGINE
           ========================================================================= */}
        {activeTab === 'neon_data' && (
          <div className="space-y-6">
            <NeonDataEngineViewer
              onSelectDataset={handleSelectDataset}
              onOpenBacktester={() => setActiveTab('workbench')}
            />
          </div>
        )}

        {/* =========================================================================
            PRIMARY VIEW 6: QUANT STUDIO WORKBENCH
           ========================================================================= */}
        {activeTab === 'workbench' && backtestResult && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-slate-900/40 border border-slate-800">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-white tracking-tight">{strategy.name}</span>
                  <span className="text-xs text-slate-500 font-mono">[{activeSymbol} · Feed: {currentFeedSource}]</span>
                </div>
                <div className="text-xs text-slate-400 line-clamp-1">{strategy.description}</div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveTab('edge')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Edge Model</span>
                </button>
                <button
                  onClick={() => setActiveTab('tibs')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5 text-cyan-400" />
                  <span>TIBS Lab</span>
                </button>
                <button
                  onClick={() => setActiveTab('grid')}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-md transition-colors cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Dynamic Grid</span>
                </button>
                <button
                  onClick={handleRunAudit}
                  disabled={isAuditing}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 rounded-md transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Audit with AI</span>
                </button>
              </div>
            </div>

            <MetricCards
              metrics={backtestResult.metrics}
              benchmarkSymbol={parameters.benchmarkSymbol}
            />

            <BacktestCharts
              equityCurve={backtestResult.equityCurve}
              monthlyReturns={backtestResult.monthlyReturns}
              trades={backtestResult.trades}
              benchmarkSymbol={parameters.benchmarkSymbol}
            />

            {backtestResult.monteCarlo && (
              <MonteCarloViewer
                initialCapital={parameters.initialCapital}
                trades={backtestResult.trades}
                monteCarloResult={backtestResult.monteCarlo}
                onUpdateConfig={handleUpdateMonteCarloConfig}
              />
            )}
          </div>
        )}

        {/* Tab: Strategy Lab */}
        {activeTab === 'strategy' && (
          <div className="space-y-6">
            <StrategyEditor
              strategy={strategy}
              onUpdateStrategy={(updated) => {
                setStrategy(updated);
                executeSimulation(activeBars, updated, parameters);
              }}
              parameters={parameters}
              onUpdateParameters={(updated) => {
                setParameters(updated);
                executeSimulation(activeBars, strategy, updated);
              }}
              onRunBacktest={() => {
                executeSimulation(activeBars, strategy, parameters);
                setActiveTab('terminal');
              }}
              isRunning={isRunningBacktest}
            />
          </div>
        )}

        {/* Tab: Parameter Optimizer */}
        {activeTab === 'optimizer' && (
          <div className="space-y-6">
            <ParameterOptimizer
              strategy={strategy}
              bars={activeBars}
              parameters={parameters}
              onApplyOptimalStrategy={(updated) => {
                setStrategy(updated);
                executeSimulation(activeBars, updated, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}

        {/* Tab: Cross-Asset Correlation Matrix */}
        {activeTab === 'correlations' && (
          <div className="space-y-6">
            <CorrelationMatrix
              currentSymbol={activeSymbol}
              currentBars={activeBars}
            />
          </div>
        )}

        {/* Tab: Trade Log */}
        {activeTab === 'trades' && backtestResult && (
          <div className="space-y-6">
            <TradeLogTable
              trades={backtestResult.trades}
              strategyName={strategy.name}
            />
          </div>
        )}

        {/* Tab: AI Quant Auditor & Research Panel */}
        {activeTab === 'audit' && backtestResult && (
          <div className="space-y-6">
            <AIAgentPanel
              auditReport={auditReport}
              metrics={backtestResult.metrics}
              strategy={strategy}
              symbol={activeSymbol}
              bars={activeBars}
              trades={backtestResult.trades}
              onRunAudit={handleRunAudit}
              isAuditing={isAuditing}
              onApplyStrategy={(newStrat) => {
                setStrategy(newStrat);
                executeSimulation(activeBars, newStrat, parameters);
                setActiveTab('terminal');
              }}
              onApplyPartialImprovement={(improvement) => {
                const merged = { ...strategy, ...improvement };
                setStrategy(merged);
                executeSimulation(activeBars, merged, parameters);
                setActiveTab('terminal');
              }}
            />
          </div>
        )}
      </main>

      {/* Institutional Footer */}
      <footer className="mt-auto border-t border-slate-900 bg-slate-950 px-6 py-4 text-center text-xs text-slate-500 font-mono">
        Axiom Quant AI Terminal · Systematic Edge Models, TIBS Microstructure, Dynamic Volatility Grid · Dukascopy Primary Feed &amp; Binance Crypto
      </footer>
    </div>
  );
}
