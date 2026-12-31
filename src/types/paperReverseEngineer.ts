/**
 * Axiom Quant AI - Research Paper Reverse-Engineering & Iterative Reconstruction Types
 */

import { TradingStrategy, BacktestMetrics, SystematicEdgeReport, MonteCarloResult } from './quant';

export interface ResearchPaperInput {
  id: string;
  title: string;
  authors: string;
  year: number;
  venue: string;
  content: string;
}

export interface ExtractedPaperSpec {
  title: string;
  authors: string;
  coreHypothesis: string;
  mathematicalFormulation: string;
  signalMechanism: string;
  riskMethodology: string;
  assetClass: 'EQUITIES' | 'CRYPTO' | 'FIXED_INCOME' | 'COMMODITIES';
  initialStrategy: TradingStrategy;
}

export interface VerificationTestSuite {
  minSharpeRatio: number;
  maxDrawdownPercent: number;
  minProfitFactor: number;
  minTrades: number;
  minTStat: number;
  maxPValue: number;
  maxMonteCarloRuinPercent: number;
  minOosSharpeRatio: number;
  minWalkForwardEfficiency: number;
  maxIterations: number;
}

export interface MarketEventAudit {
  reconstructedEventsCount: number;
  activeZonesCount: number;
  liquidityPoolsCount: number;
  pReversalGivenSweep: number;
  pAbsorptionGivenHighVol: number;
  eventTStat: number;
  eventPValue: number;
  bootstrapCi95: [number, number];
}

export interface ReconstructionTestResult {
  id: string;
  name: string;
  category: 'PERFORMANCE' | 'RISK' | 'STATISTICAL' | 'OUT_OF_SAMPLE';
  targetLabel: string;
  actualLabel: string;
  actualValue: number;
  targetValue: number;
  passed: boolean;
  diagnostic: string;
}

export interface ReconstructionIteration {
  iteration: number;
  timestamp: string;
  strategy: TradingStrategy;
  metrics: BacktestMetrics;
  edgeReport: SystematicEdgeReport;
  monteCarlo: MonteCarloResult;
  eventAudit: MarketEventAudit;
  inSampleSharpe: number;
  outOfSampleSharpe: number;
  walkForwardEfficiency: number;
  tests: ReconstructionTestResult[];
  passedCount: number;
  totalTests: number;
  allPassed: boolean;
  diagnosis: string;
  refinementApplied: string;
  source: 'GEMINI_AI' | 'QUANT_ENGINE';
}
