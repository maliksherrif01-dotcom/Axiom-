/**
 * AXIOM Math Scalping Lab — Stage 2A: Academic Paper Mathematical Analyzer & Hypothesis Extractor
 *
 * Server-side only. Uses @google/genai with strict research-integrity guardrails:
 *  - Separates published paper evidence from AXIOM's own mathematical interpretation.
 *  - Never fabricates equations, citations, datasets, or results not present in the source text.
 *  - Explicitly labels abstract/metadata-only analyses.
 *  - Extracted hypotheses are stored strictly as research proposals (PROPOSAL), never auto-promoted.
 */

import { ThinkingLevel } from '@google/genai';
import {
  generateContentResilient,
  getServerGenAIClient,
  parseGeminiJson,
} from './geminiClient';

export interface PaperForAnalysis {
  paperKey: string;
  source: string;
  externalId: string;
  title: string;
  authors: string[];
  publicationDate: string | null;
  abstract: string | null;
  sourceUrl: string;
  accessLevel: string;
  metadata: Record<string, any>;
}

export interface PaperAnalysisResult {
  analysisVersion: string;
  accessScope: 'FULL_TEXT' | 'ABSTRACT_METADATA_ONLY';
  modelUsed: string;
  extractedFacts: {
    researchObjective: string;
    equationsAndDefinitions: string[];
    statisticalMethods: string[];
    modelAssumptions: string[];
    datasetAndMarketCharacteristics: string;
    reportedFindings: string;
    limitationsAndBiases: string[];
    referencesNote: string;
  };
  axiomInterpretation: {
    practicalMathExplanation: string;
    underlyingStatisticalHypothesis: string;
    requiredDataAndVariables: string[];
    assumptionsAtRiskInTargetMarket: string[];
    leakageOverfittingRisks: string[];
    suitabilityForTesting: 'SUITABLE' | 'NEEDS_FULL_TEXT' | 'LIMITED';
    suitabilityRationale: string;
  };
}

export interface ExtractedProposalCandidate {
  title: string;
  originalFormulation: string | null;
  interpretedFormulation: string;
  requiredDatasets: string[];
  assumptions: string[];
  proposedTests: string[];
  confoundingFactors: string[];
  expectedLimitations: string[];
}

export function formatExactCitation(paper: PaperForAnalysis): string {
  const authorStr =
    paper.authors.length > 3
      ? `${paper.authors.slice(0, 3).join(', ')} et al.`
      : paper.authors.length > 0
      ? paper.authors.join(', ')
      : 'Unknown Author(s)';
  const year = paper.publicationDate ? paper.publicationDate.slice(0, 4) : 'n.d.';
  const idPart = paper.metadata?.doi ? `DOI: ${paper.metadata.doi}` : `${paper.source}: ${paper.externalId}`;
  return `${authorStr} (${year}). "${paper.title}". ${paper.metadata?.venue || paper.source}. ${idPart}.`;
}

export async function analyzeAcademicPaper(paper: PaperForAnalysis): Promise<PaperAnalysisResult> {
  const accessScope: 'FULL_TEXT' | 'ABSTRACT_METADATA_ONLY' =
    paper.accessLevel === 'FULL_TEXT' ? 'FULL_TEXT' : 'ABSTRACT_METADATA_ONLY';
  const modelName = 'gemini-4-hydrogen';

  if (!getServerGenAIClient()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const systemInstruction = `You are AXIOM's Principal Mathematical Finance Research Auditor.
CRITICAL RESEARCH INTEGRITY RULES:
1. You are analyzing an academic paper whose available text is labeled: ${accessScope}.
2. NEVER invent equations, citations, datasets, sample sizes, Sharpe ratios, or empirical results that are NOT explicitly present in the provided title/abstract/metadata.
3. If an item (such as explicit equations, dataset span, or reported findings) is not present in the abstract/metadata, explicitly state "Not specified in available abstract/metadata — full text required."
4. Strictly separate "extractedFacts" (ONLY what is stated in the source paper) from "axiomInterpretation" (AXIOM's independent mathematical critique and translation).
5. Never claim a strategy is profitable without independent out-of-sample testing.
Return ONLY valid JSON matching the requested schema.`;

  const prompt = `Analyze the following academic paper record:
Title: ${paper.title}
Authors: ${paper.authors.join(', ') || 'Not listed'}
Publication Date: ${paper.publicationDate || 'Not listed'}
Source: ${paper.source} (${paper.externalId})
URL: ${paper.sourceUrl}
Access Level: ${paper.accessLevel}
Venue: ${paper.metadata?.venue || 'Not listed'}
Abstract: ${paper.abstract || 'No abstract available (metadata-only record).'}

Return a JSON object with exact keys:
{
  "extractedFacts": {
    "researchObjective": "string",
    "equationsAndDefinitions": ["string (only if explicitly present in abstract, otherwise state not present in abstract)"],
    "statisticalMethods": ["string"],
    "modelAssumptions": ["string"],
    "datasetAndMarketCharacteristics": "string",
    "reportedFindings": "string",
    "limitationsAndBiases": ["string"],
    "referencesNote": "string"
  },
  "axiomInterpretation": {
    "practicalMathExplanation": "string",
    "underlyingStatisticalHypothesis": "string",
    "requiredDataAndVariables": ["string"],
    "assumptionsAtRiskInTargetMarket": ["string"],
    "leakageOverfittingRisks": ["string"],
    "suitabilityForTesting": "SUITABLE | NEEDS_FULL_TEXT | LIMITED",
    "suitabilityRationale": "string"
  }
}`;

  const { response, modelUsed } = await generateContentResilient({
    preferredModel: modelName,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const parsed = parseGeminiJson<Record<string, any>>(response.text, {});

  return {
    analysisVersion: '2A.1',
    accessScope,
    modelUsed,
    extractedFacts: {
      researchObjective: parsed?.extractedFacts?.researchObjective || 'Not specified in available abstract/metadata.',
      equationsAndDefinitions: Array.isArray(parsed?.extractedFacts?.equationsAndDefinitions)
        ? parsed.extractedFacts.equationsAndDefinitions
        : ['Not explicitly stated in available abstract/metadata.'],
      statisticalMethods: Array.isArray(parsed?.extractedFacts?.statisticalMethods)
        ? parsed.extractedFacts.statisticalMethods
        : [],
      modelAssumptions: Array.isArray(parsed?.extractedFacts?.modelAssumptions)
        ? parsed.extractedFacts.modelAssumptions
        : [],
      datasetAndMarketCharacteristics:
        parsed?.extractedFacts?.datasetAndMarketCharacteristics || 'Not specified in available abstract/metadata.',
      reportedFindings:
        parsed?.extractedFacts?.reportedFindings || 'Not specified in available abstract/metadata.',
      limitationsAndBiases: Array.isArray(parsed?.extractedFacts?.limitationsAndBiases)
        ? parsed.extractedFacts.limitationsAndBiases
        : [],
      referencesNote:
        parsed?.extractedFacts?.referencesNote ||
        `Citation count: ${paper.metadata?.citationCount ?? 'N/A'}; References indexed: ${paper.metadata?.referencesCount ?? 'N/A'}.`,
    },
    axiomInterpretation: {
      practicalMathExplanation: parsed?.axiomInterpretation?.practicalMathExplanation || '',
      underlyingStatisticalHypothesis: parsed?.axiomInterpretation?.underlyingStatisticalHypothesis || '',
      requiredDataAndVariables: Array.isArray(parsed?.axiomInterpretation?.requiredDataAndVariables)
        ? parsed.axiomInterpretation.requiredDataAndVariables
        : [],
      assumptionsAtRiskInTargetMarket: Array.isArray(parsed?.axiomInterpretation?.assumptionsAtRiskInTargetMarket)
        ? parsed.axiomInterpretation.assumptionsAtRiskInTargetMarket
        : [],
      leakageOverfittingRisks: Array.isArray(parsed?.axiomInterpretation?.leakageOverfittingRisks)
        ? parsed.axiomInterpretation.leakageOverfittingRisks
        : [],
      suitabilityForTesting:
        parsed?.axiomInterpretation?.suitabilityForTesting === 'SUITABLE' ||
        parsed?.axiomInterpretation?.suitabilityForTesting === 'NEEDS_FULL_TEXT' ||
        parsed?.axiomInterpretation?.suitabilityForTesting === 'LIMITED'
          ? parsed.axiomInterpretation.suitabilityForTesting
          : 'NEEDS_FULL_TEXT',
      suitabilityRationale: parsed?.axiomInterpretation?.suitabilityRationale || '',
    },
  };
}

export async function extractHypothesesFromPaper(
  paper: PaperForAnalysis,
  analysis: PaperAnalysisResult
): Promise<ExtractedProposalCandidate[]> {
  const modelName = 'gemini-4-hydrogen';

  if (!getServerGenAIClient()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const systemInstruction = `You are AXIOM's Quantitative Hypothesis Formalization Engine.
Extract 1 to 2 falsifiable, mathematically explicit candidate research proposals from the analyzed paper.
RULES:
1. Clearly distinguish "originalFormulation" (null if not explicitly present in the paper's abstract/metadata) from "interpretedFormulation" (AXIOM's explicit mathematical formulation for testing).
2. Every proposal must be falsifiable and specify required datasets, assumptions, statistical tests, confounding factors, and expected limitations.
3. Do NOT claim the hypothesis is profitable or validated.
Return ONLY valid JSON: { "proposals": [ ... ] }.`;

  const prompt = `Source Paper: ${formatExactCitation(paper)}
Access Scope: ${analysis.accessScope}
Abstract: ${paper.abstract || 'None'}
Extracted Objective: ${analysis.extractedFacts.researchObjective}
AXIOM Underlying Hypothesis: ${analysis.axiomInterpretation.underlyingStatisticalHypothesis}

Return JSON:
{
  "proposals": [
    {
      "title": "string",
      "originalFormulation": "string or null if not in abstract",
      "interpretedFormulation": "string (explicit mathematical equation / conditional expectation)",
      "requiredDatasets": ["string"],
      "assumptions": ["string"],
      "proposedTests": ["string"],
      "confoundingFactors": ["string"],
      "expectedLimitations": ["string"]
    }
  ]
}`;

  const { response } = await generateContentResilient({
    preferredModel: modelName,
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const parsed = parseGeminiJson<{ proposals?: any[] }>(response.text, { proposals: [] });
  const proposals: any[] = Array.isArray(parsed?.proposals) ? parsed.proposals : [];

  return proposals.slice(0, 3).map((p) => ({
    title: String(p.title || `Candidate Hypothesis from ${paper.externalId}`),
    originalFormulation: p.originalFormulation ? String(p.originalFormulation) : null,
    interpretedFormulation: String(p.interpretedFormulation || ''),
    requiredDatasets: Array.isArray(p.requiredDatasets) ? p.requiredDatasets.map(String) : [],
    assumptions: Array.isArray(p.assumptions) ? p.assumptions.map(String) : [],
    proposedTests: Array.isArray(p.proposedTests) ? p.proposedTests.map(String) : [],
    confoundingFactors: Array.isArray(p.confoundingFactors) ? p.confoundingFactors.map(String) : [],
    expectedLimitations: Array.isArray(p.expectedLimitations) ? p.expectedLimitations.map(String) : [],
  }));
}
