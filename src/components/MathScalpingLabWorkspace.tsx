/**
 * Axiom Quant AI — MATH SCALPING LAB WORKSPACE
 * Specialized mathematical quantitative research environment (UI & Architecture Foundation).
 * Reuses existing PostgreSQL registries (research_experiments, strategy_registry, job_registry),
 * durable job queue, independent Python workers, and RBAC authentication.
 * No fabricated metrics — displays live persisted records or honest awaiting-engine states.
 * LIVE_TRADING=false and DEMO_ONLY remain strictly enforced.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { authFetch } from '../lib/authFetch';
import { AcademicResearchPanel } from './AcademicResearchPanel';
import {
  Sigma,
  BookOpen,
  GitBranch,
  Sparkles,
  FlaskConical,
  Cpu,
  History,
  Database,
  ShieldCheck,
  RefreshCw,
  Layers,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Activity,
} from 'lucide-react';

type LabModuleId =
  | 'overview'
  | 'math_discovery'
  | 'academic_research'
  | 'reverse_engineering'
  | 'strategy_discovery'
  | 'experiment_lab'
  | 'autonomous_improvement'
  | 'research_history';

import { OHLCVBar } from '../types/quant';

interface PersistedExperiment {
  id: string;
  experimentCode?: string;
  experiment_code?: string;
  name?: string;
  symbol?: string;
  experimentType?: string;
  experiment_type?: string;
  status?: string;
  metricsJson?: any;
  metrics_json?: any;
  createdAt?: string;
  created_at?: string;
}

interface PersistedStrategy {
  id: string;
  name?: string;
  status?: string;
  version?: string;
  updatedAt?: string;
  updated_at?: string;
}

interface PersistedJob {
  id: string;
  jobId?: string;
  job_id?: string;
  jobType?: string;
  job_type?: string;
  status?: string;
  progressPct?: number;
  progress_pct?: number;
  resultLocation?: string;
  result_location?: string;
  createdAt?: string;
  created_at?: string;
}

interface MathScalpingLabWorkspaceProps {
  symbol: string;
  bars?: OHLCVBar[];
  datasetSource?: string;
  onDeployMetaModel?: () => void;
}

const LAB_MODULES: {
  id: LabModuleId;
  label: string;
  shortLabel: string;
  icon: React.FC<{ className?: string }>;
  subtitle: string;
  scope: string[];
  reusedInfra: string[];
}[] = [
  {
    id: 'overview',
    label: 'Research Overview',
    shortLabel: 'Overview',
    icon: Layers,
    subtitle: 'Institutional laboratory control plane and lifecycle status across all persisted research states.',
    scope: [
      'Live PostgreSQL registry counts (Experiments, Strategies, Durable Jobs)',
      'Lifecycle separation: In Progress, Candidate, Validated, Rejected, Improving',
      'Shared infrastructure bindings (Cloud SQL, Python Worker Pool, Backtest Engine)',
    ],
    reusedInfra: ['PostgreSQL (Cloud SQL)', 'RBAC Bearer Auth', 'Durable Job Queue'],
  },
  {
    id: 'math_discovery',
    label: '1. Mathematical Discovery',
    shortLabel: 'Math Discovery',
    icon: Sigma,
    subtitle: 'Probability modelling, statistical inference, stochastic processes, mathematical feature discovery and conditional market behaviour.',
    scope: [
      'Stochastic process calibration (OU, Hawkes, Rough Volatility, State-Space)',
      'Conditional market microstructure distributions & regime transition matrices',
      'Hypothesis-first mathematical feature extraction without curve-fitting',
    ],
    reusedInfra: ['Python Research Worker', 'Historical Market Data Acquisition'],
  },
  {
    id: 'academic_research',
    label: '2. Academic Research',
    shortLabel: 'Academic',
    icon: BookOpen,
    subtitle: 'SSRN, arXiv (q-fin) and peer-reviewed quantitative mathematical literature ingestion and formalization.',
    scope: [
      'Structured literature indexing (SSRN, arXiv q-fin.TR / q-fin.ST / q-fin.PR)',
      'Equation extraction, assumption verification and citation provenance',
      'Mapping academic theorems to testable intraday microstructure hypotheses',
    ],
    reusedInfra: ['Research Experiment Registry', 'Durable Job Queue'],
  },
  {
    id: 'reverse_engineering',
    label: '3. Strategy Reverse Engineering',
    shortLabel: 'Reverse Eng.',
    icon: GitBranch,
    subtitle: 'Reconstruction and mathematical analysis of documented retail and discretionary strategies.',
    scope: [
      'Trade-log alignment with high-resolution market data & contextual tagging',
      'MAE / MFE excursion profiling for deterministic stop-loss and target calibration',
      'Translating discretionary heuristics into unambiguous mathematical specifications',
    ],
    reusedInfra: ['Python Reconstruction Engine', 'Strategy Registry'],
  },
  {
    id: 'strategy_discovery',
    label: '4. Original Strategy Discovery',
    shortLabel: 'Discovery',
    icon: Sparkles,
    subtitle: 'Autonomous generation of new quantitative scalping hypotheses grounded in microstructure dynamics.',
    scope: [
      'Hypothesis synthesis from order-flow imbalance, volatility regimes & liquidity structure',
      'Candidate strategy registration with immutable configuration hashes',
      'Strict isolation from live broker execution (RESEARCH_ONLY / DEMO_ONLY)',
    ],
    reusedInfra: ['Strategy Registry', 'Durable Job Queue', 'Python Research Worker'],
  },
  {
    id: 'experiment_lab',
    label: '5. Experiment Laboratory',
    shortLabel: 'Experiment Lab',
    icon: FlaskConical,
    subtitle: 'Backtesting, walk-forward testing, Monte Carlo, execution-cost modelling and out-of-sample validation.',
    scope: [
      'Deterministic historical backtesting with spread, commission & slippage models',
      'Rolling Walk-Forward Analysis (WFA) and frozen Out-of-Sample (OOS) evaluation',
      'Monte Carlo trade-order & cost-stress resampling for tail drawdown bounds',
    ],
    reusedInfra: ['AXIOM Backtesting Engine', 'Python Research Worker', 'Research Experiment Registry'],
  },
  {
    id: 'autonomous_improvement',
    label: '6. Autonomous Improvement',
    shortLabel: 'Improvement',
    icon: Cpu,
    subtitle: 'Research diagnostics, model training, failed-experiment analysis, model comparison and version management.',
    scope: [
      'Automated failure-mode diagnostics across volatility & session regimes',
      'Controlled model comparison and version lineage in Strategy Registry',
      'Reproducible, audited parameter refinement without modifying risk limits',
    ],
    reusedInfra: ['Strategy Registry', 'Durable Job Queue', 'Audit Events'],
  },
  {
    id: 'research_history',
    label: '7. Research History',
    shortLabel: 'History',
    icon: History,
    subtitle: 'Permanent experiment records, discovered hypotheses, strategy versions and validation reports.',
    scope: [
      'Immutable PostgreSQL audit trail of all research experiments and jobs',
      'Versioned strategy registry lineage and validation status transitions',
      'Full reproducibility metadata (seeds, datasets, parameters, timestamps)',
    ],
    reusedInfra: ['PostgreSQL research_experiments', 'PostgreSQL strategy_registry', 'PostgreSQL job_registry'],
  },
];

export const MathScalpingLabWorkspace: React.FC<MathScalpingLabWorkspaceProps> = ({
  symbol,
  bars = [],
  datasetSource = 'AXIOM_PRELOADED',
  onDeployMetaModel,
}) => {
  const [activeModule, setActiveModule] = useState<LabModuleId>('overview');
  const [experiments, setExperiments] = useState<PersistedExperiment[]>([]);
  const [strategies, setStrategies] = useState<PersistedStrategy[]>([]);
  const [jobs, setJobs] = useState<PersistedJob[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [randomSeed, setRandomSeed] = useState<number>(42);
  const [isSubmittingJob, setIsSubmittingJob] = useState<boolean>(false);
  const [activeJobNotice, setActiveJobNotice] = useState<string | null>(null);

  const handleRunMathematicalDiscovery = async () => {
    if (bars.length < 60) {
      setSyncError('At least 60 chronological market bars are required for 60/20/20 discovery splits.');
      return;
    }
    setIsSubmittingJob(true);
    setSyncError(null);
    setActiveJobNotice(null);
    try {
      const resp = await authFetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobType: 'MATHEMATICAL_DISCOVERY',
          inputParams: {
            symbol,
            datasetSource,
            datasetVersion: `bars_${bars.length}_${bars[0]?.date || 'start'}_to_${bars[bars.length - 1]?.date || 'end'}`,
            randomSeed,
            bars: bars.slice(-300),
          },
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `Job submission failed (HTTP ${resp.status})`);
      }
      setActiveJobNotice(`Queued durable job ${data.jobId || data.job?.jobId || ''} for isolated Python worker execution.`);
      await loadPersistedState();
    } catch (err: any) {
      setSyncError(err?.message || 'Failed to submit MATHEMATICAL_DISCOVERY job.');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const discoveryExperiments = experiments.filter(
    (e) => (e.experimentType || e.experiment_type) === 'MATHEMATICAL_DISCOVERY'
  );
  const latestDiscovery = discoveryExperiments[0];
  const latestDiscoveryPayload = latestDiscovery?.metricsJson || latestDiscovery?.metrics_json || null;

  const loadPersistedState = useCallback(async () => {
    setIsLoading(true);
    setSyncError(null);
    try {
      const [expRes, stratRes, jobRes] = await Promise.all([
        authFetch('/api/state/experiments'),
        authFetch('/api/state/strategies'),
        authFetch('/api/jobs?limit=25'),
      ]);

      if (expRes.ok) {
        const data = await expRes.json();
        setExperiments(Array.isArray(data?.experiments) ? data.experiments : Array.isArray(data) ? data : []);
      }
      if (stratRes.ok) {
        const data = await stratRes.json();
        setStrategies(Array.isArray(data?.strategies) ? data.strategies : Array.isArray(data) ? data : []);
      }
      if (jobRes.ok) {
        const data = await jobRes.json();
        setJobs(Array.isArray(data?.jobs) ? data.jobs : Array.isArray(data) ? data : []);
      }
    } catch (err: any) {
      setSyncError(err?.message || 'Unable to query persisted PostgreSQL registries.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPersistedState();
  }, [loadPersistedState]);

  // Real lifecycle counts derived strictly from persisted PostgreSQL records (never fabricated)
  const inProgressCount = jobs.filter((j) =>
    ['QUEUED', 'RUNNING', 'RETRYING'].includes(String(j.status || '').toUpperCase())
  ).length;
  const candidateCount = strategies.filter((s) =>
    ['CANDIDATE', 'DRAFT', 'RESEARCH'].includes(String(s.status || '').toUpperCase())
  ).length;
  const validatedCount = strategies.filter((s) =>
    ['VALIDATED', 'APPROVED', 'ACTIVE'].includes(String(s.status || '').toUpperCase())
  ).length;
  const rejectedCount = strategies.filter((s) =>
    ['REJECTED', 'FAILED', 'ARCHIVED'].includes(String(s.status || '').toUpperCase())
  ).length;
  const improvingCount = experiments.filter((e) =>
    ['IMPROVING', 'OPTIMIZING', 'RUNNING'].includes(String(e.status || '').toUpperCase())
  ).length;

  const currentModuleMeta = LAB_MODULES.find((m) => m.id === activeModule) || LAB_MODULES[0];

  return (
    <div className="space-y-5">
      {/* Workspace Header */}
      <div className="p-5 rounded-xl bg-slate-900/80 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Sigma className="w-4 h-4" />
            </div>
            <h1 className="text-lg font-bold text-white tracking-tight">MATH SCALPING LAB</h1>
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-slate-800 text-cyan-300 border border-slate-700">
              WORKSPACE ARCHITECTURE · {symbol}
            </span>
            <span className="px-2 py-0.5 text-[10px] font-mono font-bold rounded bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              DEMO_ONLY · LIVE_TRADING=FALSE
            </span>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            AXIOM&apos;s specialized mathematical quantitative research environment for probability modelling, academic literature formalization, strategy reverse engineering, hypothesis discovery, validation, and autonomous improvement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onDeployMetaModel && (
            <button
              type="button"
              onClick={onDeployMetaModel}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 text-xs font-mono font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Deploy Math Lab AI Model</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadPersistedState()}
            disabled={isLoading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-mono cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync PostgreSQL Registries</span>
          </button>
        </div>
      </div>

      {syncError && (
        <div className="p-3 rounded-lg bg-amber-950/30 border border-amber-500/40 text-amber-300 text-xs font-mono">
          Registry sync notice: {syncError}
        </div>
      )}

      {/* Main Workspace Layout: Left Module Rail + Right Content Pane */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Navigation Rail */}
        <aside className="lg:col-span-3 space-y-2">
          <div className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
            <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              Laboratory Modules
            </div>
            {LAB_MODULES.map((mod) => {
              const Icon = mod.icon;
              const isActive = activeModule === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveModule(mod.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40 font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-cyan-400' : 'text-slate-500'}`} />
                  <span className="truncate">{mod.label}</span>
                </button>
              );
            })}
          </div>

          {/* Shared Infrastructure Bindings */}
          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              <span>Reused AXIOM Infrastructure</span>
            </div>
            <ul className="space-y-1.5 text-[11px] font-mono text-slate-400">
              <li className="flex justify-between">
                <span>PostgreSQL DB</span>
                <span className="text-emerald-400">BOUND</span>
              </li>
              <li className="flex justify-between">
                <span>strategy_registry</span>
                <span className="text-slate-200">{strategies.length}</span>
              </li>
              <li className="flex justify-between">
                <span>research_experiments</span>
                <span className="text-slate-200">{experiments.length}</span>
              </li>
              <li className="flex justify-between">
                <span>job_registry (Queue)</span>
                <span className="text-slate-200">{jobs.length}</span>
              </li>
              <li className="flex justify-between">
                <span>Python Workers</span>
                <span className="text-cyan-400">ISOLATED</span>
              </li>
            </ul>
          </div>
        </aside>

        {/* Right Active Workspace Content */}
        <section className="lg:col-span-9 space-y-5">
          {/* Lifecycle Status Strip (Strict separation of research states — real DB counts only) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-cyan-400">
                <Clock className="w-3 h-3" />
                <span>In Progress</span>
              </div>
              <div className="text-xl font-mono font-bold text-white">{inProgressCount}</div>
              <div className="text-[10px] text-slate-500">Queued / running jobs</div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-amber-400">
                <Sparkles className="w-3 h-3" />
                <span>Candidates</span>
              </div>
              <div className="text-xl font-mono font-bold text-white">{candidateCount}</div>
              <div className="text-[10px] text-slate-500">Awaiting validation</div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-emerald-400">
                <CheckCircle2 className="w-3 h-3" />
                <span>Validated</span>
              </div>
              <div className="text-xl font-mono font-bold text-white">{validatedCount}</div>
              <div className="text-[10px] text-slate-500">Passed OOS / WFA</div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-rose-400">
                <XCircle className="w-3 h-3" />
                <span>Rejected</span>
              </div>
              <div className="text-xl font-mono font-bold text-white">{rejectedCount}</div>
              <div className="text-[10px] text-slate-500">Failed statistical gates</div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-indigo-400">
                <Activity className="w-3 h-3" />
                <span>Improving</span>
              </div>
              <div className="text-xl font-mono font-bold text-white">{improvingCount}</div>
              <div className="text-[10px] text-slate-500">Active diagnostics</div>
            </div>
          </div>

          {/* Active Module Panel */}
          <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white">{currentModuleMeta.label}</h2>
                <p className="text-xs text-slate-400 max-w-2xl">{currentModuleMeta.subtitle}</p>
              </div>
              <span className="px-2.5 py-1 rounded bg-slate-950 border border-slate-700 text-[10px] font-mono text-amber-300">
                {activeModule === 'math_discovery' ? 'STAGE 1: ACTIVE (PYTHON WORKER)' : 'ENGINE STAGE: AWAITING APPROVAL'}
              </span>
            </div>

            {/* STAGE 1: MATHEMATICAL DISCOVERY ENGINE CONTROLS & PERSISTED FINDINGS */}
            {activeModule === 'math_discovery' && (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-slate-950/90 border border-cyan-500/30 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1 text-xs font-mono">
                    <div className="text-white font-bold">
                      Submit Durable Mathematical Discovery Job ({symbol} · {bars.length} bars)
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Source: {datasetSource} · Split: 60% Train / 20% Val / 20% OOS · Corrections: BH-FDR + Bonferroni
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                      <span>Seed:</span>
                      <input
                        type="number"
                        value={randomSeed}
                        onChange={(e) => setRandomSeed(Number(e.target.value) || 42)}
                        className="w-16 px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => void handleRunMathematicalDiscovery()}
                      disabled={isSubmittingJob}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 text-xs font-mono font-bold cursor-pointer"
                    >
                      <Sigma className="w-3.5 h-3.5" />
                      <span>{isSubmittingJob ? 'Queueing Job...' : 'Run Discovery Job'}</span>
                    </button>
                  </div>
                </div>

                {activeJobNotice && (
                  <div className="p-3 rounded-lg bg-cyan-950/30 border border-cyan-500/40 text-cyan-300 text-xs font-mono">
                    {activeJobNotice}
                  </div>
                )}

                {latestDiscoveryPayload && Array.isArray(latestDiscoveryPayload.hypotheses) ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400 p-3 rounded-lg bg-slate-950 border border-slate-800">
                      <span>
                        Experiment: <strong className="text-cyan-300">{latestDiscovery.experimentCode || latestDiscovery.experiment_code}</strong>
                      </span>
                      <span>
                        Split: {latestDiscoveryPayload.splitSummary?.trainBars}T / {latestDiscoveryPayload.splitSummary?.validationBars}V / {latestDiscoveryPayload.splitSummary?.oosBars}OOS
                      </span>
                      <span>
                        Seed: {latestDiscoveryPayload.randomSeed} · Supported: {latestDiscoveryPayload.counts?.supported ?? 0} · Inconclusive: {latestDiscoveryPayload.counts?.inconclusive ?? 0} · Rejected: {latestDiscoveryPayload.counts?.rejected ?? 0}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {latestDiscoveryPayload.hypotheses.map((h: any) => (
                        <div key={h.hypothesisId} className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-white">{h.title}</div>
                              <div className="text-[10px] font-mono text-slate-400">
                                {h.hypothesisId} · {h.method}
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                                h.verdict === 'STATISTICALLY_SUPPORTED'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                  : h.verdict === 'INCONCLUSIVE'
                                    ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                    : h.verdict === 'NOT_APPLICABLE'
                                      ? 'bg-slate-800 text-slate-400 border-slate-700'
                                      : 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              }`}
                            >
                              {h.verdict}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {(h.equations || []).map((eq: string, idx: number) => (
                              <code key={idx} className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[10px] font-mono text-cyan-300">
                                {eq}
                              </code>
                            ))}
                          </div>

                          <p className="text-[11px] text-slate-300">{h.interpretation}</p>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono">
                            <div className="p-2 rounded bg-slate-900 border border-slate-800">
                              <span className="text-slate-500 block">Train / Val / OOS</span>
                              <span className="text-white">
                                {h.metrics?.trainEffect} / {h.metrics?.valEffect} / {h.metrics?.oosEffect}
                              </span>
                            </div>
                            <div className="p-2 rounded bg-slate-900 border border-slate-800">
                              <span className="text-slate-500 block">Raw / BH-FDR p</span>
                              <span className="text-cyan-300">
                                {h.metrics?.rawPValue} / {h.metrics?.bhFdrPValue ?? '—'}
                              </span>
                            </div>
                            <div className="p-2 rounded bg-slate-900 border border-slate-800">
                              <span className="text-slate-500 block">OOS 95% CI</span>
                              <span className="text-slate-200">
                                [{h.metrics?.ci95?.[0]}, {h.metrics?.ci95?.[1]}]
                              </span>
                            </div>
                            <div className="p-2 rounded bg-slate-900 border border-slate-800">
                              <span className="text-slate-500 block">Test</span>
                              <span className="text-slate-300 truncate block">{h.statisticalTest}</span>
                            </div>
                          </div>

                          <div className="text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800">
                            Verdict Note: {h.verdictReason}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-5 rounded-lg bg-slate-950/70 border border-dashed border-slate-800 text-center text-xs text-slate-400">
                    No persisted Mathematical Discovery experiments found in PostgreSQL yet. Click &quot;Run Discovery Job&quot; above to enqueue an isolated Python worker run.
                  </div>
                )}
              </div>
            )}

            {/* Stage 2A: Academic Research Intelligence Interface */}
            {activeModule === 'academic_research' && <AcademicResearchPanel />}

            {/* Module Scope & Infrastructure Architecture */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                <div className="text-[10px] font-mono uppercase text-cyan-400 font-bold">
                  Planned Research Capabilities
                </div>
                <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                  {currentModuleMeta.scope.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2">
                <div className="text-[10px] font-mono uppercase text-emerald-400 font-bold">
                  Bound AXIOM Infrastructure
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {currentModuleMeta.reusedInfra.map((infra) => (
                    <span
                      key={infra}
                      className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[11px] font-mono text-slate-200"
                    >
                      {infra}
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 pt-2 leading-relaxed">
                  All computation will execute asynchronously via AXIOM&apos;s independent Python worker pool and durable PostgreSQL job queue without blocking Express HTTP handlers or touching broker execution.
                </p>
              </div>
            </div>

            {/* Overview Grid of all 7 Modules when on Overview */}
            {activeModule === 'overview' && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 pt-2">
                {LAB_MODULES.filter((m) => m.id !== 'overview').map((mod) => {
                  const Icon = mod.icon;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => setActiveModule(mod.id)}
                      className="p-3.5 rounded-lg bg-slate-950/80 hover:bg-slate-900 border border-slate-800 hover:border-cyan-500/40 text-left space-y-1.5 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 text-xs font-bold text-white">
                        <Icon className="w-3.5 h-3.5 text-cyan-400" />
                        <span>{mod.label}</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                        {mod.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Persisted Research History Table (Live PostgreSQL Records — Zero Fabricated Data) */}
            {(activeModule === 'research_history' || activeModule === 'overview') && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-mono font-bold uppercase text-slate-300">
                    Persisted Research Experiment &amp; Job History (PostgreSQL)
                  </div>
                  <span className="text-[10px] font-mono text-slate-500">
                    {experiments.length} experiments · {jobs.length} jobs
                  </span>
                </div>

                {experiments.length === 0 && jobs.length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-950/70 border border-dashed border-slate-800 text-center space-y-1.5">
                    <AlertCircle className="w-5 h-5 text-slate-500 mx-auto" />
                    <div className="text-xs font-semibold text-slate-300">
                      No persisted Math Scalping Lab experiments recorded yet
                    </div>
                    <p className="text-[11px] text-slate-500 max-w-md mx-auto">
                      This workspace displays only real PostgreSQL records from <code className="text-slate-400">research_experiments</code>, <code className="text-slate-400">strategy_registry</code>, and <code className="text-slate-400">job_registry</code>. No synthetic or placeholder metrics are shown.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-slate-800">
                    <table className="w-full text-left text-xs font-mono">
                      <thead className="bg-slate-950 text-[10px] uppercase text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="px-3 py-2">Record ID</th>
                          <th className="px-3 py-2">Type / Name</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2">Created</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 bg-slate-950/50 text-slate-300">
                        {jobs.slice(0, 8).map((job) => (
                          <tr key={job.id}>
                            <td className="px-3 py-2 text-cyan-300">{String(job.id).slice(0, 14)}</td>
                            <td className="px-3 py-2">{job.jobType || job.job_type || 'RESEARCH_JOB'}</td>
                            <td className="px-3 py-2">{job.status || 'UNKNOWN'}</td>
                            <td className="px-3 py-2 text-slate-500">
                              {job.createdAt || job.created_at || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
