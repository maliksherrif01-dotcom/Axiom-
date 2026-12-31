/**
 * Axiom Quant AI - Research Paper Reverse-Engineering & Iterative Reconstruction Lab
 * Ingests quantitative research papers, extracts mathematical trading specifications,
 * and runs a closed-loop reconstruction & verification cycle until all institutional
 * tests (Sharpe, Max Drawdown, Profit Factor, Sample Size, t-Stat, Monte Carlo Ruin,
 * and Walk-Forward Out-of-Sample Sharpe) pass.
 */

import React, { useRef, useState } from 'react';
import {
  OHLCVBar,
  TradingStrategy,
  BacktestParameters,
} from '../types/quant';
import {
  ExtractedPaperSpec,
  VerificationTestSuite,
  ReconstructionIteration,
} from '../types/paperReverseEngineer';
import {
  PRESET_RESEARCH_PAPERS,
  DEFAULT_VERIFICATION_SUITE,
  evaluateStrategyAgainstTests,
  applyDeterministicRefinement,
} from '../lib/paperReverseEngineer';
import { registerReconstructedPaper } from '../lib/reconstructedRegistry';
import { authFetch } from '../lib/authFetch';
import {
  buildStrategyPythonExport,
  triggerFileDownload,
} from '../lib/strategyExporter';
import {
  FileText,
  Play,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Sparkles,
  Upload,
  Sliders,
  ArrowRight,
  Layers,
  ShieldCheck,
  Terminal,
  Download,
  RefreshCw,
  Search,
  ExternalLink,
  BookOpen,
} from 'lucide-react';

interface PaperReverseEngineerViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  parameters: BacktestParameters;
  onDeployStrategy: (strategy: TradingStrategy) => void;
}

/**
 * Local fallback extractor if the server Gemini endpoint is unreachable.
 * Parses keywords from the paper to construct a valid initial TradingStrategy.
 */
function buildLocalPaperSpec(paperText: string, title: string, authors: string): ExtractedPaperSpec {
  const lower = paperText.toLowerCase();

  let initialStrategy: TradingStrategy;
  let signalMechanism = 'Tick Imbalance Bars (TIB_RATIO) informed order-flow threshold';
  let mathematicalFormulation = 'theta_T = sum(b_t * v_t), trigger when TIB_RATIO > 1.20';

  if (lower.includes('ornstein') || lower.includes('z-score') || lower.includes('zscore')) {
    signalMechanism = 'Rolling 60-day Ornstein-Uhlenbeck Z-Score mean reversion with RSI confirmation';
    mathematicalFormulation = 'dX_t = kappa(m - X_t)dt + sigma dW_t; Enter LONG when ZSCORE(60) < -1.5';
    initialStrategy = {
      id: `paper-ou-${Date.now()}`,
      name: title.slice(0, 48) || 'OU Z-Score Reconstructed',
      description: 'Reverse-engineered Ornstein-Uhlenbeck mean-reversion model.',
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'ou-e1',
          leftIndicator: 'ZSCORE',
          leftPeriod: 60,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: -1.5,
        },
        {
          id: 'ou-e2',
          leftIndicator: 'RSI',
          leftPeriod: 14,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: 40,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'ou-x1',
          leftIndicator: 'ZSCORE',
          leftPeriod: 60,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 0.35,
        },
      ],
      risk: {
        stopLossType: 'PERCENT',
        stopLossValue: 4.5,
        takeProfitType: 'PERCENT',
        takeProfitValue: 9.0,
      },
      sizing: { type: 'PERCENT_EQUITY', value: 25 },
      tags: ['Paper-Reconstructed', 'Stat-Arb'],
    };
  } else if (lower.includes('bollinger') || lower.includes('roc') || lower.includes('squeeze')) {
    signalMechanism = 'Volatility expansion momentum via ROC(14) and RSI(14) conviction filter';
    mathematicalFormulation = 'Enter LONG when ROC(14) > 2.0% and RSI(14) > 54; Exit on RSI < 44';
    initialStrategy = {
      id: `paper-vol-${Date.now()}`,
      name: title.slice(0, 48) || 'Volatility Squeeze Reconstructed',
      description: 'Reverse-engineered volatility compression & momentum breakout model.',
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'vol-e1',
          leftIndicator: 'ROC',
          leftPeriod: 14,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 2.0,
        },
        {
          id: 'vol-e2',
          leftIndicator: 'RSI',
          leftPeriod: 14,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 54,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'vol-x1',
          leftIndicator: 'RSI',
          leftPeriod: 14,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: 44,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 4.5,
        takeProfitType: 'PERCENT',
        takeProfitValue: 12.0,
      },
      sizing: { type: 'PERCENT_EQUITY', value: 30 },
      tags: ['Paper-Reconstructed', 'Volatility'],
    };
  } else {
    initialStrategy = {
      id: `paper-tibs-${Date.now()}`,
      name: title.slice(0, 48) || 'TIBS Flow Reconstructed',
      description: 'Reverse-engineered Tick Imbalance Bar institutional flow model.',
      assetClass: 'EQUITIES',
      direction: 'LONG',
      entryLogic: 'ALL',
      entryRules: [
        {
          id: 'tibs-e1',
          leftIndicator: 'TIB_RATIO',
          leftPeriod: 14,
          operator: 'GREATER_THAN',
          rightType: 'VALUE',
          rightValue: 1.15,
        },
      ],
      exitLogic: 'ANY',
      exitRules: [
        {
          id: 'tibs-x1',
          leftIndicator: 'TIB_RATIO',
          leftPeriod: 14,
          operator: 'LESS_THAN',
          rightType: 'VALUE',
          rightValue: -0.45,
        },
      ],
      risk: {
        stopLossType: 'TRAILING_PERCENT',
        stopLossValue: 4.5,
        takeProfitType: 'PERCENT',
        takeProfitValue: 11.0,
      },
      sizing: { type: 'PERCENT_EQUITY', value: 30 },
      tags: ['Paper-Reconstructed', 'TIBS'],
    };
  }

  return {
    title: title || 'Custom Quantitative Research Paper',
    authors: authors || 'Research Author',
    coreHypothesis: paperText.split('\n')[0]?.slice(0, 220) || 'Systematic alpha extraction from empirical market structure.',
    mathematicalFormulation,
    signalMechanism,
    riskMethodology: `Stop-Loss: ${initialStrategy.risk.stopLossValue}% (${initialStrategy.risk.stopLossType}), Sizing: ${initialStrategy.sizing.value}% equity`,
    assetClass: 'EQUITIES',
    initialStrategy,
  };
}

export const PaperReverseEngineerViewer: React.FC<PaperReverseEngineerViewerProps> = ({
  symbol,
  bars,
  parameters,
  onDeployStrategy,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(PRESET_RESEARCH_PAPERS[0].id);
  const [paperTitle, setPaperTitle] = useState<string>(PRESET_RESEARCH_PAPERS[0].title);
  const [paperAuthors, setPaperAuthors] = useState<string>(PRESET_RESEARCH_PAPERS[0].authors);
  const [paperText, setPaperText] = useState<string>(PRESET_RESEARCH_PAPERS[0].content);

  const [testSuite, setTestSuite] = useState<VerificationTestSuite>(DEFAULT_VERIFICATION_SUITE);
  const [showSuiteConfig, setShowSuiteConfig] = useState<boolean>(false);

  const [status, setStatus] = useState<'IDLE' | 'EXTRACTING' | 'ITERATING' | 'PASSED' | 'MAX_ITERATIONS'>('IDLE');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [extractedSpec, setExtractedSpec] = useState<ExtractedPaperSpec | null>(null);
  const [iterations, setIterations] = useState<ReconstructionIteration[]>([]);
  const [selectedIterIdx, setSelectedIterIdx] = useState<number>(0);
  const geminiCooldownUntilRef = useRef<number>(0);

  const handleSelectPreset = (id: string) => {
    const preset = PRESET_RESEARCH_PAPERS.find((p) => p.id === id);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setPaperTitle(preset.title);
    setPaperAuthors(preset.authors);
    setPaperText(preset.content);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = String(ev.target?.result || '');
      setPaperTitle(file.name.replace(/\.(txt|md)$/i, ''));
      setPaperAuthors('Uploaded Manuscript');
      setPaperText(content);
      setSelectedPresetId('custom');
    };
    reader.readAsText(file);
  };

  const [repoQuery, setRepoQuery] = useState<string>('order book imbalance');
  const [repoSource, setRepoSource] = useState<'ALL' | 'ARXIV' | 'SSRN'>('ALL');
  const [repoSearching, setRepoSearching] = useState<boolean>(false);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [repoPapers, setRepoPapers] = useState<
    {
      id: string;
      source: 'ARXIV' | 'SSRN';
      title: string;
      authors: string;
      published: string;
      abstract: string;
      url: string;
    }[]
  >([]);

  const handleSearchRepositories = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!repoQuery.trim()) return;
    setRepoSearching(true);
    setRepoError(null);
    try {
      const res = await authFetch(
        `/api/quant/papers-search?q=${encodeURIComponent(repoQuery)}&source=${repoSource}`
      );
      if (res.ok) {
        const data = await res.json();
        const papers = data.papers || [];
        setRepoPapers(papers);
        if (papers.length === 0) {
          setRepoError(`No papers matched "${repoQuery}". Try broader quant terms like "momentum", "volatility", or "order book".`);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setRepoError(errData?.error || `Search failed (HTTP ${res.status}).`);
        setRepoPapers([]);
      }
    } catch (err: any) {
      setRepoError(err?.message || 'Network error searching research repositories.');
      setRepoPapers([]);
    } finally {
      setRepoSearching(false);
    }
  };

  const handleImportExternalPaper = (paper: {
    source: 'ARXIV' | 'SSRN';
    title: string;
    authors: string;
    abstract: string;
    url: string;
  }) => {
    setPaperTitle(paper.title);
    setPaperAuthors(`${paper.authors} (${paper.source})`);
    setPaperText(`Title: ${paper.title}\nSource: ${paper.source} (${paper.url})\nAuthors: ${paper.authors}\n\nAbstract:\n${paper.abstract}`);
    setSelectedPresetId('custom');
  };

  const runRigorousReconstruction = async () => {
    if (!paperText.trim()) return;

    setStatus('EXTRACTING');
    setStatusMessage('Extracting mathematical formulation & initial strategy rules from research paper...');
    setIterations([]);
    setSelectedIterIdx(0);
    setExtractedSpec(null);

    // Step 1: Extract Paper Spec (try Gemini server endpoint unless in 429 cooldown, fallback to deterministic parser)
    let spec: ExtractedPaperSpec;
    let extractionSource: 'GEMINI_AI' | 'QUANT_ENGINE' = 'GEMINI_AI';

    if (Date.now() < geminiCooldownUntilRef.current) {
      extractionSource = 'QUANT_ENGINE';
      spec = buildLocalPaperSpec(paperText, paperTitle, paperAuthors);
    } else {
      try {
        const res = await authFetch('/api/quant/paper-extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            paperText,
            title: paperTitle,
            authors: paperAuthors,
            symbol,
          }),
        });

        if (res.status === 429) {
          const errBody = await res.json().catch(() => ({}));
          const retrySec = Number(errBody?.retryAfterSeconds) || 20;
          geminiCooldownUntilRef.current = Date.now() + retrySec * 1000;
          throw new Error(`Rate limit (${retrySec}s cooldown)`);
        }

        if (!res.ok) {
          throw new Error(`API status ${res.status}`);
        }
        const data = await res.json();
        if (data?.initialStrategy?.entryRules?.length > 0) {
          spec = data as ExtractedPaperSpec;
        } else {
          throw new Error('Incomplete strategy schema returned');
        }
      } catch {
        extractionSource = 'QUANT_ENGINE';
        spec = buildLocalPaperSpec(paperText, paperTitle, paperAuthors);
      }
    }

    setExtractedSpec(spec);
    setStatus('ITERATING');

    // Step 2: Closed-loop Iterative Reconstruction until ALL tests pass
    let currentStrategy: TradingStrategy = spec.initialStrategy;
    let currentDiagnosis = 'Initial faithful reconstruction directly from paper specification.';
    let currentRefinement = 'Baseline implementation prior to test-driven calibration.';
    let currentSource: 'GEMINI_AI' | 'QUANT_ENGINE' = extractionSource;
    let aiRefineCallsThisRun = 0;
    const MAX_AI_REFINE_CALLS_PER_RUN = 2;

    const history: ReconstructionIteration[] = [];

    for (let iter = 1; iter <= testSuite.maxIterations; iter++) {
      setStatusMessage(
        `Iteration ${iter}/${testSuite.maxIterations}: Executing backtest, Student's t-test, 300x Monte Carlo & Walk-Forward OOS validation...`
      );

      // Yield briefly so React renders live progress
      await new Promise((r) => setTimeout(r, 120));

      const result = evaluateStrategyAgainstTests(
        currentStrategy,
        bars,
        parameters,
        testSuite,
        iter,
        currentDiagnosis,
        currentRefinement,
        currentSource
      );

      history.push(result);
      setIterations([...history]);
      setSelectedIterIdx(history.length - 1);

      if (result.allPassed) {
        registerReconstructedPaper({
          id: `recon-${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Date.now()}`,
          paperTitle: spec.title,
          authors: spec.authors || 'Research Paper',
          signalMechanism: spec.signalMechanism,
          mathematicalFormulation: spec.mathematicalFormulation,
          strategy: {
            ...result.strategy,
            name: result.strategy.name.startsWith('[Paper]')
              ? result.strategy.name
              : `[Paper] ${result.strategy.name}`,
          },
          sharpeRatio: result.metrics.sharpeRatio,
          cagrPercent: result.metrics.cagr,
          maxDrawdownPercent: result.metrics.maxDrawdownPercent,
          winRatePercent: result.metrics.winRatePercent,
          passedAllTests: true,
          reconstructedAt: new Date().toISOString(),
        });
        setStatus('PASSED');
        setStatusMessage(
          `Verification passed on Iteration ${iter}/${testSuite.maxIterations} (${result.passedCount}/${result.totalTests} tests). Automatically added to Quant Models & Strategies.`
        );
        return;
      }

      if (iter < testSuite.maxIterations) {
        const failedTests = result.tests.filter((t) => !t.passed);
        const now = Date.now();
        const inCooldown = now < geminiCooldownUntilRef.current;
        const canUseAiRefine =
          !inCooldown && aiRefineCallsThisRun < MAX_AI_REFINE_CALLS_PER_RUN;

        if (inCooldown) {
          const remainSec = Math.max(1, Math.ceil((geminiCooldownUntilRef.current - now) / 1000));
          setStatusMessage(
            `Gemini rate-limit cooldown (${remainSec}s) — continuing Iteration ${iter + 1} with deterministic Quantitative Engine...`
          );
        } else {
          setStatusMessage(
            `Iteration ${iter} failed ${failedTests.length} test(s). Diagnosing failure root cause and synthesizing Iteration ${iter + 1}...`
          );
        }

        // Request Gemini refinement (bounded per run & respecting 429 cooldown), fallback to deterministic quantitative refinement
        let refined = false;
        if (canUseAiRefine) {
          aiRefineCallsThisRun += 1;
          try {
            const refineRes = await authFetch('/api/quant/paper-refine', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                paperSpec: spec,
                currentStrategy,
                failedTests,
                metrics: result.metrics,
                iteration: iter + 1,
              }),
            });
            if (refineRes.status === 429) {
              const errBody = await refineRes.json().catch(() => ({}));
              const retrySec = Number(errBody?.retryAfterSeconds) || 20;
              geminiCooldownUntilRef.current = Date.now() + retrySec * 1000;
              setStatusMessage(
                `Gemini API quota cooldown (${retrySec}s) — switching Iteration ${iter + 1} to deterministic Quantitative Engine.`
              );
              refined = false;
            } else if (refineRes.ok) {
              const refineData = await refineRes.json();
              if (refineData?.mutatedStrategy?.entryRules?.length > 0) {
                currentStrategy = refineData.mutatedStrategy;
                currentDiagnosis = refineData.diagnosis || `Diagnosed ${failedTests.length} failed verification criteria.`;
                currentRefinement = refineData.refinementApplied || 'Applied Gemini AI mathematical parameter calibration.';
                currentSource = 'GEMINI_AI';
                refined = true;
              }
            }
          } catch {
            refined = false;
          }
        }

        if (!refined) {
          const localRef = applyDeterministicRefinement(currentStrategy, failedTests, iter + 1);
          currentStrategy = localRef.strategy;
          currentDiagnosis = localRef.diagnosis;
          currentRefinement = localRef.refinementApplied;
          currentSource = 'QUANT_ENGINE';
        }
      }
    }

    setStatus('MAX_ITERATIONS');
    const bestOfRun = [...history].sort(
      (a, b) => b.passedCount - a.passedCount || b.metrics.sharpeRatio - a.metrics.sharpeRatio
    )[0];
    if (bestOfRun) {
      registerReconstructedPaper({
        id: `recon-${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Date.now()}`,
        paperTitle: spec.title,
        authors: spec.authors || 'Research Paper',
        signalMechanism: spec.signalMechanism,
        mathematicalFormulation: spec.mathematicalFormulation,
        strategy: {
          ...bestOfRun.strategy,
          name: bestOfRun.strategy.name.startsWith('[Paper]')
            ? bestOfRun.strategy.name
            : `[Paper] ${bestOfRun.strategy.name}`,
        },
        sharpeRatio: bestOfRun.metrics.sharpeRatio,
        cagrPercent: bestOfRun.metrics.cagr,
        maxDrawdownPercent: bestOfRun.metrics.maxDrawdownPercent,
        winRatePercent: bestOfRun.metrics.winRatePercent,
        passedAllTests: false,
        reconstructedAt: new Date().toISOString(),
      });
    }
    const last = history[history.length - 1];
    setStatusMessage(
      `Reached max iterations (${testSuite.maxIterations}). Best pass rate: ${last?.passedCount ?? 0}/${last?.totalTests ?? 7} tests. Added to Quant Models & Strategies.`
    );
  };

  const activeIteration = iterations[selectedIterIdx] || null;
  const bestIteration =
    iterations.length > 0
      ? [...iterations].sort((a, b) => b.passedCount - a.passedCount || b.metrics.sharpeRatio - a.metrics.sharpeRatio)[0]
      : null;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-cyan-400" />
              <h2 className="text-lg font-bold text-white tracking-tight">
                Research Paper Viewer &amp; Rigorous Verification Engine
              </h2>
              <span className="text-xs font-mono text-slate-500">[{symbol} · {bars.length} bars]</span>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              Automates recursive reconstruction of market events and trading rules from research papers until the strategy passes all 8 statistical significance and out-of-sample robustness thresholds (Sharpe, Drawdown, Profit Factor, Sample Size, Student&apos;s t-Stat, Monte Carlo Ruin, OOS Sharpe, and Walk-Forward Efficiency).
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSuiteConfig(!showSuiteConfig)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-cyan-400" />
              <span>Test Thresholds</span>
            </button>
            <button
              onClick={runRigorousReconstruction}
              disabled={status === 'EXTRACTING' || status === 'ITERATING' || !paperText.trim()}
              className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg shadow-sm shadow-cyan-500/20 transition-all cursor-pointer"
            >
              {status === 'EXTRACTING' || status === 'ITERATING' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>
                {status === 'EXTRACTING' || status === 'ITERATING'
                  ? 'Reconstructing...'
                  : 'Reverse-Engineer & Verify'}
              </span>
            </button>
          </div>
        </div>

        {/* Live arXiv (q-fin) & SSRN Research Paper Search */}
        <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                arXiv (q-fin) &amp; SSRN Live Paper Search
              </span>
            </div>
            <div className="flex items-center gap-1 font-mono text-[10px]">
              {(['ALL', 'ARXIV', 'SSRN'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setRepoSource(src)}
                  className={`px-2 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                    repoSource === src
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {src}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleSearchRepositories} className="flex gap-2">
            <input
              type="text"
              value={repoQuery}
              onChange={(e) => setRepoQuery(e.target.value)}
              placeholder="Search arXiv q-fin & SSRN (e.g., statistical arbitrage, gold volatility, hidden markov)..."
              className="flex-1 bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
            />
            <button
              type="submit"
              disabled={repoSearching}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              {repoSearching ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{repoSearching ? 'Searching...' : 'Search Papers'}</span>
            </button>
          </form>

          {repoError && (
            <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 text-xs font-mono">
              {repoError}
            </div>
          )}

          {repoPapers.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
              {repoPapers.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 hover:border-slate-700 space-y-1.5 flex flex-col justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span
                        className={`px-1.5 py-0.5 rounded font-bold ${
                          p.source === 'ARXIV'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {p.source === 'ARXIV' ? 'arXiv q-fin' : 'SSRN'}
                      </span>
                      <span className="text-slate-500">{p.published}</span>
                    </div>
                    <div className="text-xs font-semibold text-white line-clamp-2">{p.title}</div>
                    <div className="text-[10px] text-slate-400 truncate">{p.authors}</div>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80">
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] font-mono text-slate-400 hover:text-cyan-300 flex items-center gap-1"
                    >
                      <span>Open Paper</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleImportExternalPaper(p)}
                      className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 cursor-pointer"
                    >
                      Import to Lab
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Collapsible Test Thresholds Config */}
        {showSuiteConfig && (
          <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3 text-xs font-mono">
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min Sharpe</span>
              <input
                type="number"
                step="0.05"
                value={testSuite.minSharpeRatio}
                onChange={(e) => setTestSuite({ ...testSuite, minSharpeRatio: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Max DD (%)</span>
              <input
                type="number"
                step="1"
                value={testSuite.maxDrawdownPercent}
                onChange={(e) => setTestSuite({ ...testSuite, maxDrawdownPercent: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min PF</span>
              <input
                type="number"
                step="0.05"
                value={testSuite.minProfitFactor}
                onChange={(e) => setTestSuite({ ...testSuite, minProfitFactor: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min Trades</span>
              <input
                type="number"
                step="1"
                value={testSuite.minTrades}
                onChange={(e) => setTestSuite({ ...testSuite, minTrades: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min t-Stat</span>
              <input
                type="number"
                step="0.1"
                value={testSuite.minTStat}
                onChange={(e) => setTestSuite({ ...testSuite, minTStat: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Max Ruin (%)</span>
              <input
                type="number"
                step="1"
                value={testSuite.maxMonteCarloRuinPercent}
                onChange={(e) => setTestSuite({ ...testSuite, maxMonteCarloRuinPercent: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min OOS Sharpe</span>
              <input
                type="number"
                step="0.05"
                value={testSuite.minOosSharpeRatio}
                onChange={(e) => setTestSuite({ ...testSuite, minOosSharpeRatio: Number(e.target.value) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Min WFE (%)</span>
              <input
                type="number"
                step="5"
                value={Math.round(testSuite.minWalkForwardEfficiency * 100)}
                onChange={(e) => setTestSuite({ ...testSuite, minWalkForwardEfficiency: Number(e.target.value) / 100 })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-slate-400 uppercase block">Max Iters</span>
              <input
                type="number"
                min="1"
                max="8"
                value={testSuite.maxIterations}
                onChange={(e) => setTestSuite({ ...testSuite, maxIterations: Math.max(1, Math.min(8, Number(e.target.value))) })}
                className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1 text-white"
              />
            </label>
          </div>
        )}
      </div>

      {/* Main Split Grid: Paper Ingestion (Left) + Verification & Iteration Loop (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Paper Ingestion */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                1. Research Paper Input
              </span>
              <label className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 rounded cursor-pointer transition-colors">
                <Upload className="w-3 h-3 text-cyan-400" />
                <span>Upload .txt / .md</span>
                <input type="file" accept=".txt,.md" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>

            {/* Canonical Quant Papers Selector */}
            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-400 block">Canonical Quant Papers:</label>
              <select
                value={selectedPresetId}
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-400"
              >
                {PRESET_RESEARCH_PAPERS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.authors} ({p.year}) — {p.title.slice(0, 52)}...
                  </option>
                ))}
                {selectedPresetId === 'custom' && <option value="custom">Custom Uploaded / Pasted Paper</option>}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Paper Title</label>
                <input
                  type="text"
                  value={paperTitle}
                  onChange={(e) => {
                    setPaperTitle(e.target.value);
                    setSelectedPresetId('custom');
                  }}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] text-slate-400 block">Authors</label>
                <input
                  type="text"
                  value={paperAuthors}
                  onChange={(e) => setPaperAuthors(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-slate-400 block">
                Abstract, Equations &amp; Trading Methodology
              </label>
              <textarea
                rows={10}
                value={paperText}
                onChange={(e) => {
                  setPaperText(e.target.value);
                  setSelectedPresetId('custom');
                }}
                placeholder="Paste research paper abstract, equations, entry/exit rules, and risk methodology..."
                className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-200 leading-relaxed focus:outline-none focus:border-cyan-500 resize-y"
              />
            </div>
          </div>

          {/* Extracted Mathematical Specification Card */}
          {extractedSpec && (
            <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Extracted Paper Specification</span>
              </div>
              <div className="space-y-2 text-xs">
                <div>
                  <span className="text-slate-500 font-mono text-[10px] uppercase block">Core Hypothesis</span>
                  <p className="text-slate-200 leading-relaxed">{extractedSpec.coreHypothesis}</p>
                </div>
                <div>
                  <span className="text-slate-500 font-mono text-[10px] uppercase block">Mathematical Formulation</span>
                  <p className="text-cyan-300 font-mono bg-slate-950 p-2 rounded border border-slate-800 mt-0.5">
                    {extractedSpec.mathematicalFormulation}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500 font-mono text-[10px] uppercase block">Signal Mechanism</span>
                  <p className="text-slate-300">{extractedSpec.signalMechanism}</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Iterative Verification Loop & Test Matrix */}
        <div className="lg:col-span-7 space-y-4">
          {/* Status Banner */}
          {status !== 'IDLE' && (
            <div
              className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                status === 'PASSED'
                  ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-300'
                  : status === 'MAX_ITERATIONS'
                  ? 'bg-amber-950/30 border-amber-500/40 text-amber-300'
                  : 'bg-cyan-950/30 border-cyan-500/40 text-cyan-300'
              }`}
            >
              <div className="flex items-center gap-2.5 text-xs font-medium">
                {status === 'PASSED' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : status === 'MAX_ITERATIONS' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <RefreshCw className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                )}
                <span>{statusMessage}</span>
              </div>

              {bestIteration && (status === 'PASSED' || status === 'MAX_ITERATIONS') && (
                <button
                  onClick={() => onDeployStrategy(bestIteration.strategy)}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-md transition-colors cursor-pointer shrink-0"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Deploy Verified Strategy</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Iteration Timeline Selector */}
          {iterations.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {iterations.map((it, idx) => (
                  <button
                    key={it.iteration}
                    onClick={() => setSelectedIterIdx(idx)}
                    className={`px-3 py-2 rounded-lg border text-xs font-mono flex items-center gap-2 transition-all shrink-0 cursor-pointer ${
                      selectedIterIdx === idx
                        ? 'bg-slate-800 border-cyan-400 text-white'
                        : 'bg-slate-900/50 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {it.allPassed ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    <span className="font-bold">Iter #{it.iteration}</span>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      ({it.passedCount}/{it.totalTests})
                    </span>
                  </button>
                ))}
              </div>

              {activeIteration && (
                <div className="space-y-4">
                  {/* Iteration Metrics Strip */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                    <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase">Sharpe Ratio</div>
                      <div className="text-lg font-bold text-cyan-400 tabular-nums">
                        {activeIteration.metrics.sharpeRatio.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase">OOS Walk-Forward</div>
                      <div className="text-lg font-bold text-emerald-400 tabular-nums">
                        {activeIteration.outOfSampleSharpe.toFixed(2)}
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase">Max Drawdown</div>
                      <div className="text-lg font-bold text-rose-400 tabular-nums">
                        {Math.abs(activeIteration.metrics.maxDrawdownPercent).toFixed(1)}%
                      </div>
                    </div>
                    <div className="p-3 rounded-lg bg-slate-900/50 border border-slate-800">
                      <div className="text-[10px] text-slate-400 uppercase">MC Ruin Prob</div>
                      <div className="text-lg font-bold text-amber-400 tabular-nums">
                        {activeIteration.monteCarlo.failureProbabilityPercent.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* Recursive Market Event Reconstruction Audit */}
                  <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">Reconstructed Events</div>
                      <div className="text-sm font-bold text-white tabular-nums">
                        {activeIteration.eventAudit.reconstructedEventsCount} ({activeIteration.eventAudit.activeZonesCount}Z / {activeIteration.eventAudit.liquidityPoolsCount}L)
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">P(Reversal | Sweep)</div>
                      <div className="text-sm font-bold text-cyan-400 tabular-nums">
                        {(activeIteration.eventAudit.pReversalGivenSweep * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">P(Absorb | High Vol)</div>
                      <div className="text-sm font-bold text-emerald-400 tabular-nums">
                        {(activeIteration.eventAudit.pAbsorptionGivenHighVol * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">Event t-Stat (p-val)</div>
                      <div className="text-sm font-bold text-purple-400 tabular-nums">
                        {activeIteration.eventAudit.eventTStat.toFixed(2)} ({activeIteration.eventAudit.eventPValue.toFixed(3)})
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500 uppercase">95% Bootstrap CI</div>
                      <div className="text-sm font-bold text-amber-400 tabular-nums">
                        [{activeIteration.eventAudit.bootstrapCi95[0]}%, {activeIteration.eventAudit.bootstrapCi95[1]}%]
                      </div>
                    </div>
                  </div>

                  {/* Diagnosis & Refinement Rationale */}
                  <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white uppercase tracking-wider font-mono text-[11px]">
                        Iteration #{activeIteration.iteration} Reconstruction Audit
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const pyExport = buildStrategyPythonExport(
                              activeIteration.strategy,
                              parameters
                            );
                            triggerFileDownload(
                              pyExport.content,
                              pyExport.filename,
                              'text/x-python'
                            );
                          }}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-[10px] font-mono font-bold cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Python (.py)</span>
                        </button>
                        <span className="text-[10px] font-mono text-slate-400">
                          Engine: {activeIteration.source === 'GEMINI_AI' ? 'Gemini AI' : 'Quant Calibration'}
                        </span>
                      </div>
                    </div>
                    <div className="text-slate-300">
                      <strong className="text-slate-400">Diagnosis: </strong>
                      {activeIteration.diagnosis}
                    </div>
                    <div className="text-cyan-300">
                      <strong className="text-slate-400">Refinement Applied: </strong>
                      {activeIteration.refinementApplied}
                    </div>
                    <div className="mt-2 p-2.5 rounded bg-slate-950 border border-slate-800 font-mono text-[11px] space-y-1">
                      <div className="text-emerald-400">
                        ENTRY ({activeIteration.strategy.entryLogic}):{' '}
                        {activeIteration.strategy.entryRules
                          .map((r) => `${r.leftIndicator}(${r.leftPeriod || ''}) ${r.operator} ${r.rightType === 'VALUE' ? r.rightValue : r.rightIndicator}`)
                          .join(` ${activeIteration.strategy.entryLogic} `)}
                      </div>
                      <div className="text-rose-400">
                        EXIT ({activeIteration.strategy.exitLogic}):{' '}
                        {activeIteration.strategy.exitRules
                          .map((r) => `${r.leftIndicator}(${r.leftPeriod || ''}) ${r.operator} ${r.rightType === 'VALUE' ? r.rightValue : r.rightIndicator}`)
                          .join(` ${activeIteration.strategy.exitLogic} `)}{' '}
                        | SL: {activeIteration.strategy.risk.stopLossValue}% ({activeIteration.strategy.risk.stopLossType}) | Size: {activeIteration.strategy.sizing.value}%
                      </div>
                    </div>
                  </div>

                  {/* 7-Point Verification Test Matrix */}
                  <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
                    <div className="px-4 py-3 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono">
                        Rigorous Verification Test Suite ({activeIteration.passedCount}/{activeIteration.totalTests} Passed)
                      </span>
                      <ShieldCheck className="w-4 h-4 text-cyan-400" />
                    </div>
                    <div className="divide-y divide-slate-800/70">
                      {activeIteration.tests.map((test) => (
                        <div
                          key={test.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-start gap-2.5">
                            {test.passed ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                            ) : (
                              <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <div className="font-semibold text-white">{test.name}</div>
                              <div className="text-[11px] text-slate-400">{test.diagnostic}</div>
                            </div>
                          </div>

                          <div className="flex items-center gap-4 font-mono shrink-0 pl-6 sm:pl-0">
                            <div className="text-right">
                              <div className="text-[10px] text-slate-500">TARGET</div>
                              <div className="text-slate-300 tabular-nums">{test.targetLabel}</div>
                            </div>
                            <div className="text-right min-w-[90px]">
                              <div className="text-[10px] text-slate-500">ACTUAL</div>
                              <div
                                className={`font-bold tabular-nums ${
                                  test.passed ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {test.actualLabel}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="h-full min-h-[380px] rounded-xl border border-dashed border-slate-800 bg-slate-900/20 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <Layers className="w-8 h-8 text-slate-600" />
              <div className="text-sm font-semibold text-slate-300">
                Ready for Rigorous Paper Reconstruction
              </div>
              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                Select a canonical quant paper or paste your own research manuscript on the left, then click <strong className="text-cyan-400">Reverse-Engineer &amp; Verify</strong> to start the closed-loop reconstruction and testing pipeline.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
