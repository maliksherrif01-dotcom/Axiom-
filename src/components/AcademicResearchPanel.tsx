import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Search,
  ExternalLink,
  Sparkles,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Database,
  FlaskConical,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { authFetch } from '../lib/authFetch';

type AcademicSourceId = 'ARXIV' | 'SSRN' | 'CROSSREF' | 'OPENALEX';

interface PersistedPaper {
  id: number;
  paperKey: string;
  source: AcademicSourceId;
  externalId: string;
  title: string;
  authors: string[];
  publicationDate: string | null;
  abstract: string | null;
  sourceUrl: string;
  pdfUrl: string | null;
  accessLevel: 'FULL_TEXT' | 'ABSTRACT_ONLY' | 'METADATA_ONLY';
  metadata: Record<string, any>;
  retrievedAt: string;
  latestAnalysis: {
    id: number;
    analysisVersion: string;
    accessScope: string;
    extractedFactsJson: {
      researchObjective: string;
      equationsAndDefinitions: string[];
      statisticalMethods: string[];
      modelAssumptions: string[];
      datasetAndMarketCharacteristics: string;
      reportedFindings: string;
      limitationsAndBiases: string[];
      referencesNote: string;
    };
    axiomInterpretationJson: {
      practicalMathExplanation: string;
      underlyingStatisticalHypothesis: string;
      requiredDataAndVariables: string[];
      assumptionsAtRiskInTargetMarket: string[];
      leakageOverfittingRisks: string[];
      suitabilityForTesting: 'SUITABLE' | 'NEEDS_FULL_TEXT' | 'LIMITED';
      suitabilityRationale: string;
    };
    modelUsed: string;
    createdAt: string;
  } | null;
}

interface ResearchProposalRow {
  id: number;
  proposalCode: string;
  paperKey: string;
  exactCitation: string;
  sourceUrl: string;
  title: string;
  originalFormulation: string | null;
  interpretedFormulation: string;
  requiredDatasetsJson: string[];
  assumptionsJson: string[];
  proposedTestsJson: string[];
  confoundingFactorsJson: string[];
  expectedLimitationsJson: string[];
  status: string;
  createdAt: string;
}

const QUANT_TOPIC_PRESETS = [
  'Statistical arbitrage',
  'Market microstructure',
  'Mathematical scalping',
  'High-frequency market dynamics',
  'Stochastic processes order book',
  'Hawkes processes limit order book',
  'Bayesian trading models',
  'Information theory price discovery',
  'Volatility modelling GARCH rough volatility',
  'Nonlinear dynamics financial time series',
  'Regime detection Hidden Markov financial',
  'Optimal execution Almgren Chriss',
  'Transaction costs market impact',
  'Machine learning financial time series',
];

const ALL_SOURCES: AcademicSourceId[] = ['ARXIV', 'SSRN', 'CROSSREF', 'OPENALEX'];

export const AcademicResearchPanel: React.FC = () => {
  const [query, setQuery] = useState('Hawkes processes limit order book');
  const [author, setAuthor] = useState('');
  const [titleFilter, setTitleFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('2018-01-01');
  const [dateTo, setDateTo] = useState('');
  const [selectedSources, setSelectedSources] = useState<AcademicSourceId[]>([
    'ARXIV',
    'SSRN',
    'CROSSREF',
    'OPENALEX',
  ]);

  const [papers, setPapers] = useState<PersistedPaper[]>([]);
  const [proposals, setProposals] = useState<ResearchProposalRow[]>([]);
  const [selectedPaperKey, setSelectedPaperKey] = useState<string | null>(null);
  const [sourceReports, setSourceReports] = useState<any[]>([]);

  const [isSearching, setIsSearching] = useState(false);
  const [analyzingKey, setAnalyzingKey] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<{
    jobId: string;
    status: string;
    progressPct: number;
    paperKey: string;
  } | null>(null);
  const [extractingKey, setExtractingKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPersistedState = async () => {
    try {
      const [papersRes, proposalsRes] = await Promise.all([
        authFetch('/api/math-lab/academic/papers'),
        authFetch('/api/math-lab/academic/proposals'),
      ]);
      if (papersRes.ok) {
        const pData = await papersRes.json();
        const list: PersistedPaper[] = pData.papers || [];
        setPapers(list);
        if (!selectedPaperKey && list.length > 0) {
          setSelectedPaperKey(list[0].paperKey);
        }
      }
      if (proposalsRes.ok) {
        const prData = await proposalsRes.json();
        setProposals(prData.proposals || []);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load persisted academic research');
    }
  };

  useEffect(() => {
    void loadPersistedState();
  }, []);

  const toggleSource = (src: AcademicSourceId) => {
    setSelectedSources((prev) =>
      prev.includes(src) ? prev.filter((s) => s !== src) : [...prev, src]
    );
  };

  const handleSearch = async () => {
    setErrorMsg(null);
    setIsSearching(true);
    try {
      const res = await authFetch('/api/math-lab/academic/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          author,
          title: titleFilter,
          dateFrom,
          dateTo,
          sources: selectedSources.length > 0 ? selectedSources : ALL_SOURCES,
          limitPerSource: 4,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Academic search failed');
      setSourceReports(data.reports || []);
      await loadPersistedState();
      if (data.papers?.[0]?.paperKey) {
        setSelectedPaperKey(data.papers[0].paperKey);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleAnalyzePaper = async (paperKey: string) => {
    setErrorMsg(null);
    setAnalyzingKey(paperKey);
    try {
      const res = await authFetch('/api/math-lab/academic/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paperKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to enqueue paper analysis');

      const jobId: string = data.jobId;
      setActiveJob({ jobId, status: data.status || 'QUEUED', progressPct: data.progressPct || 0, paperKey });
      setSelectedPaperKey(paperKey);

      // Poll independent worker job status until COMPLETED / FAILED / CANCELLED
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((r) => setTimeout(r, 2000));
        const jobRes = await authFetch(`/api/math-lab/academic/jobs/${encodeURIComponent(jobId)}`);
        if (!jobRes.ok) continue;
        const jobData = await jobRes.json();
        setActiveJob({
          jobId,
          status: jobData.status,
          progressPct: jobData.progressPct || 0,
          paperKey,
        });
        if (jobData.status === 'COMPLETED') {
          await loadPersistedState();
          setAnalyzingKey(null);
          return;
        }
        if (jobData.status === 'FAILED' || jobData.status === 'CANCELLED') {
          throw new Error(jobData.failureReason || `Worker job ${jobData.status}`);
        }
      }
      setAnalyzingKey(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Paper analysis failed');
      setAnalyzingKey(null);
    }
  };

  const handleExtractHypotheses = async (paperKey: string) => {
    setErrorMsg(null);
    setExtractingKey(paperKey);
    try {
      const res = await authFetch('/api/math-lab/academic/extract-hypotheses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paperKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Hypothesis extraction failed');
      await loadPersistedState();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Hypothesis extraction failed');
    } finally {
      setExtractingKey(null);
    }
  };

  const selectedPaper = papers.find((p) => p.paperKey === selectedPaperKey) || null;

  return (
    <div className="space-y-5">
      {/* Research Integrity Banner */}
      <div className="p-3.5 rounded-lg bg-slate-950/90 border border-cyan-500/25 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-slate-200">
          <ShieldCheck className="w-4 h-4 text-cyan-400 shrink-0" />
          <span>
            <strong className="text-cyan-300">Stage 2A Academic Research Intelligence:</strong>{' '}
            Published evidence is strictly separated from AXIOM interpretation. Extracted hypotheses are stored as{' '}
            <code className="px-1 py-0.5 rounded bg-slate-900 text-amber-300 font-mono text-[10px]">PROPOSAL</code>{' '}
            records and never auto-promoted.
          </span>
        </div>
        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded">
          DEMO_ONLY · LIVE_TRADING=FALSE
        </span>
      </div>

      {/* Discovery & Search Controls */}
      <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] font-mono uppercase text-cyan-400 font-bold flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5" />
            Literature Discovery (arXiv · SSRN Public Metadata · Crossref · OpenAlex)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_SOURCES.map((src) => {
              const active = selectedSources.includes(src);
              return (
                <button
                  key={src}
                  onClick={() => toggleSource(src)}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                    active
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                      : 'bg-slate-900 text-slate-500 border-slate-800 hover:text-slate-300'
                  }`}
                >
                  {src}
                </button>
              );
            })}
          </div>
        </div>

        {/* Topic Presets */}
        <div className="flex flex-wrap gap-1.5">
          {QUANT_TOPIC_PRESETS.map((topic) => (
            <button
              key={topic}
              onClick={() => setQuery(topic)}
              className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                query === topic
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900/80 text-slate-400 border-slate-800 hover:border-slate-600 hover:text-slate-200'
              }`}
            >
              {topic}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search terms (e.g. Hawkes processes, rough volatility, optimal execution)..."
            className="md:col-span-4 px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder="Author (optional)"
            className="md:col-span-2 px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <input
            type="text"
            value={titleFilter}
            onChange={(e) => setTitleFilter(e.target.value)}
            placeholder="Title filter (optional)"
            className="md:col-span-2 px-3 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="md:col-span-2 px-2 py-2 rounded bg-slate-900 border border-slate-700 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          />
          <button
            onClick={handleSearch}
            disabled={isSearching}
            className="md:col-span-2 px-3 py-2 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-mono font-bold text-slate-950 flex items-center justify-center gap-1.5"
          >
            {isSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
            {isSearching ? 'Searching...' : 'Retrieve Papers'}
          </button>
        </div>

        {sourceReports.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {sourceReports.map((r) => (
              <span
                key={r.source}
                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                  r.status === 'OK'
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                }`}
              >
                {r.source}: {r.status === 'OK' ? `${r.count} retrieved` : r.error}
              </span>
            ))}
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      {/* Main Split View: Paper Library (Left) + Paper Analysis (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Retrieved Papers List */}
        <div className="lg:col-span-5 p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2.5 max-h-[620px] overflow-y-auto">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-mono uppercase text-slate-300 font-bold flex items-center gap-1.5">
              <Database className="w-3.5 h-3.5 text-cyan-400" />
              Persisted Papers ({papers.length})
            </div>
          </div>

          {papers.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded">
              No papers ingested yet. Run a literature search above to retrieve and persist papers from arXiv, SSRN, Crossref, and OpenAlex.
            </div>
          ) : (
            papers.map((p) => {
              const isSelected = p.paperKey === selectedPaperKey;
              return (
                <div
                  key={p.paperKey}
                  onClick={() => setSelectedPaperKey(p.paperKey)}
                  className={`p-3 rounded-lg border cursor-pointer transition-colors space-y-1.5 ${
                    isSelected
                      ? 'bg-cyan-500/10 border-cyan-500/50'
                      : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                      {p.source === 'SSRN' ? 'SSRN (Crossref Metadata)' : p.source}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                          p.accessLevel === 'FULL_TEXT'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {p.accessLevel}
                      </span>
                      {p.latestAnalysis && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </div>
                  </div>

                  <div className="text-xs font-semibold text-white leading-snug">{p.title}</div>

                  <div className="text-[10px] text-slate-400 truncate">
                    {p.authors.slice(0, 3).join(', ') || 'Unknown authors'}
                    {p.authors.length > 3 ? ' et al.' : ''} · {p.publicationDate || 'n.d.'}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Selected Paper Detail & Split Analysis */}
        <div className="lg:col-span-7 p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-4 max-h-[620px] overflow-y-auto">
          {!selectedPaper ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Select a paper from the library to inspect metadata, run mathematical analysis, or extract candidate hypotheses.
            </div>
          ) : (
            <>
              <div className="space-y-2 border-b border-slate-800 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-cyan-400">
                    {selectedPaper.paperKey} · Retrieved {new Date(selectedPaper.retrievedAt).toLocaleString()}
                  </span>
                  <div className="flex items-center gap-2">
                    <a
                      href={selectedPaper.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[10px] font-mono text-slate-300 hover:text-cyan-300 flex items-center gap-1"
                    >
                      Source <ExternalLink className="w-3 h-3" />
                    </a>
                    {selectedPaper.pdfUrl && (
                      <a
                        href={selectedPaper.pdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-mono text-emerald-300 hover:text-emerald-200 flex items-center gap-1"
                      >
                        PDF <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <h3 className="text-sm font-bold text-white">{selectedPaper.title}</h3>
                <p className="text-[11px] text-slate-400">
                  {selectedPaper.authors.join(', ') || 'Unknown authors'} ({selectedPaper.publicationDate || 'n.d.'})
                </p>

                {selectedPaper.abstract && (
                  <p className="text-xs text-slate-300 bg-slate-900/70 p-2.5 rounded border border-slate-800 leading-relaxed">
                    {selectedPaper.abstract}
                  </p>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => handleAnalyzePaper(selectedPaper.paperKey)}
                    disabled={analyzingKey === selectedPaper.paperKey}
                    className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-xs font-mono font-bold text-slate-950 flex items-center gap-1.5"
                  >
                    {analyzingKey === selectedPaper.paperKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {selectedPaper.latestAnalysis ? 'Re-Run Mathematical Analysis' : 'Analyze Paper'}
                  </button>

                  {selectedPaper.latestAnalysis && (
                    <button
                      onClick={() => handleExtractHypotheses(selectedPaper.paperKey)}
                      disabled={extractingKey === selectedPaper.paperKey}
                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-mono font-bold text-slate-950 flex items-center gap-1.5"
                    >
                      {extractingKey === selectedPaper.paperKey ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FlaskConical className="w-3.5 h-3.5" />
                      )}
                      Extract Candidate Hypotheses
                    </button>
                  )}
                </div>
              </div>

              {selectedPaper.latestAnalysis ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      SCOPE: {selectedPaper.latestAnalysis.accessScope}
                    </span>
                    <span className="text-slate-400">
                      v{selectedPaper.latestAnalysis.analysisVersion} · {selectedPaper.latestAnalysis.modelUsed}
                    </span>
                  </div>

                  {/* Section 1: Paper's Actual Findings */}
                  <div className="p-3 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2">
                    <div className="text-[10px] font-mono uppercase text-emerald-400 font-bold flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      1. Published Paper Evidence (Extracted Facts Only)
                    </div>
                    <div className="text-xs text-slate-200">
                      <strong className="text-slate-400">Objective:</strong>{' '}
                      {selectedPaper.latestAnalysis.extractedFactsJson.researchObjective}
                    </div>
                    <div className="text-xs text-slate-200">
                      <strong className="text-slate-400">Dataset / Market:</strong>{' '}
                      {selectedPaper.latestAnalysis.extractedFactsJson.datasetAndMarketCharacteristics}
                    </div>
                    <div className="text-xs text-slate-200">
                      <strong className="text-slate-400">Reported Findings:</strong>{' '}
                      {selectedPaper.latestAnalysis.extractedFactsJson.reportedFindings}
                    </div>
                    {selectedPaper.latestAnalysis.extractedFactsJson.equationsAndDefinitions?.length > 0 && (
                      <div className="text-xs text-slate-300">
                        <strong className="text-slate-400 block mb-1">Equations / Definitions in Source:</strong>
                        <ul className="list-disc pl-4 space-y-0.5 font-mono text-[11px] text-cyan-300">
                          {selectedPaper.latestAnalysis.extractedFactsJson.equationsAndDefinitions.map((eq, i) => (
                            <li key={i}>{eq}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* Section 2: AXIOM's Own Mathematical Interpretation */}
                  <div className="p-3 rounded-lg bg-slate-900/70 border border-cyan-500/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] font-mono uppercase text-cyan-400 font-bold flex items-center gap-1.5">
                        <BookOpen className="w-3.5 h-3.5" />
                        2. AXIOM Mathematical Interpretation & Audit
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {selectedPaper.latestAnalysis.axiomInterpretationJson.suitabilityForTesting}
                      </span>
                    </div>
                    <div className="text-xs text-slate-200">
                      <strong className="text-slate-400">Practical Math Explanation:</strong>{' '}
                      {selectedPaper.latestAnalysis.axiomInterpretationJson.practicalMathExplanation}
                    </div>
                    <div className="text-xs text-slate-200">
                      <strong className="text-slate-400">Underlying Statistical Hypothesis:</strong>{' '}
                      {selectedPaper.latestAnalysis.axiomInterpretationJson.underlyingStatisticalHypothesis}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1 text-[11px]">
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <span className="text-amber-400 font-mono text-[10px] block mb-1">Assumptions at Risk</span>
                        <ul className="list-disc pl-4 text-slate-300 space-y-0.5">
                          {(selectedPaper.latestAnalysis.axiomInterpretationJson.assumptionsAtRiskInTargetMarket || []).map(
                            (a, i) => (
                              <li key={i}>{a}</li>
                            )
                          )}
                        </ul>
                      </div>
                      <div className="p-2 rounded bg-slate-950 border border-slate-800">
                        <span className="text-rose-400 font-mono text-[10px] block mb-1">Leakage / Overfitting Risks</span>
                        <ul className="list-disc pl-4 text-slate-300 space-y-0.5">
                          {(selectedPaper.latestAnalysis.axiomInterpretationJson.leakageOverfittingRisks || []).map(
                            (r, i) => (
                              <li key={i}>{r}</li>
                            )
                          )}
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded bg-slate-900/50 border border-dashed border-slate-800 text-xs text-slate-400 text-center">
                  Click &quot;Analyze Paper&quot; to separate published evidence from AXIOM&apos;s mathematical audit.
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Research Proposals Registry (Extracted Candidate Hypotheses) */}
      <div className="p-4 rounded-lg bg-slate-950/80 border border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-mono uppercase text-amber-400 font-bold flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5" />
            Extracted Research Proposals ({proposals.length}) — Pending Independent Testing
          </div>
        </div>

        {proposals.length === 0 ? (
          <div className="p-5 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded">
            No research proposals extracted yet. Analyze a paper and click &quot;Extract Candidate Hypotheses&quot;.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {proposals.map((prop) => (
              <div
                key={prop.proposalCode}
                className="p-3.5 rounded-lg bg-slate-900/70 border border-slate-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-mono text-cyan-400">{prop.proposalCode}</span>
                  <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {prop.status} (UNVALIDATED)
                  </span>
                </div>
                <div className="text-xs font-bold text-white">{prop.title}</div>
                <div className="text-[10px] text-slate-400 italic">{prop.exactCitation}</div>
                <div className="p-2 rounded bg-slate-950 border border-slate-800 text-[11px] font-mono text-cyan-300">
                  {prop.interpretedFormulation}
                </div>
                <div className="text-[10px] text-slate-300 space-y-0.5">
                  <div>
                    <strong className="text-slate-400">Proposed Tests:</strong>{' '}
                    {(prop.proposedTestsJson || []).join('; ')}
                  </div>
                  <div>
                    <strong className="text-slate-400">Confounders:</strong>{' '}
                    {(prop.confoundingFactorsJson || []).join('; ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
