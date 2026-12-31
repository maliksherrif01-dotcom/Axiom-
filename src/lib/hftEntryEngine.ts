/**
 * Axiom Quant AI - High-Frequency Institutional Entry Logic Engine
 * 6-Stage Microstructure Entry Gate evaluating:
 *   1. Micro-Price Edge vs Spread Hurdle
 *   2. Multi-Level Depth-Weighted Order Flow Imbalance (OFI)
 *   3. VPIN Adverse-Selection / Toxicity Veto
 *   4. Kyle's Lambda Price Impact Liquidity Gate
 *   5. TIBS Information-Time Order-Flow Acceleration
 *   6. Alpha-to-Execution-Cost Ratio (>= 1.5x)
 */

import { OHLCVBar } from '../types/quant';
import { reconstructTensorLOB } from './tensorLob';
import { analyzeTIBS } from './tibs';

export type HFTExecutionStyle = 'PASSIVE_LIMIT_JOIN' | 'MIDPOINT_PEG' | 'IOC_SWEEP' | 'NO_TRADE';

export interface HFTGateCheck {
  id: string;
  name: string;
  passed: boolean;
  valueLabel: string;
  thresholdLabel: string;
  note: string;
}

export interface HFTEntryDecision {
  authorized: boolean;
  side: 'LONG' | 'SHORT' | 'FLAT';
  executionStyle: HFTExecutionStyle;
  expectedEdgeBps: number;
  executionCostBps: number;
  alphaToCostRatio: number;
  passedGates: number;
  totalGates: number;
  gates: HFTGateCheck[];
}

/**
 * Evaluates the 6-stage institutional HFT entry pipeline on the latest market state.
 */
export function evaluateHFTEntryGate(bars: OHLCVBar[], symbol: string = 'SPY'): HFTEntryDecision {
  const lob = reconstructTensorLOB(bars, symbol, 10, 40);
  const latest = lob.snapshots[lob.snapshots.length - 1];
  const tibs = analyzeTIBS(bars);

  if (!latest) {
    return {
      authorized: false,
      side: 'FLAT',
      executionStyle: 'NO_TRADE',
      expectedEdgeBps: 0,
      executionCostBps: 0,
      alphaToCostRatio: 0,
      passedGates: 0,
      totalGates: 6,
      gates: [],
    };
  }

  const absMicroEdge = Math.abs(latest.microPriceEdgeBps);
  const absOfi = Math.abs(latest.aggregateOFI);
  const spreadBps = latest.spreadBps;
  const slippageBps = 1.5;
  const executionCostBps = Number((spreadBps * 0.5 + slippageBps).toFixed(2));

  // Estimate short-horizon expected alpha in bps from Micro-Price + OFI + TIBS alignment
  const tibsNorm = Math.min(2.0, Math.abs(tibs.currentImbalance) / Math.max(1, tibs.imbalanceThreshold));
  const expectedEdgeBps = Number((absMicroEdge * 1.6 + absOfi * 14.0 + tibsNorm * 3.5).toFixed(2));
  const alphaToCostRatio = Number((expectedEdgeBps / Math.max(0.5, executionCostBps)).toFixed(2));

  const gate1Passed = absMicroEdge >= Math.max(0.15, spreadBps * 0.12);
  const gate2Passed = absOfi >= 0.12;
  const gate3Passed = latest.vpinToxicity <= 0.72;
  const gate4Passed = latest.kylesLambda <= 18.0;
  const gate5Passed = tibsNorm >= 0.35 || tibs.institutionalAccumulationAlert || tibs.institutionalDistributionAlert;
  const gate6Passed = alphaToCostRatio >= 1.5;

  const gates: HFTGateCheck[] = [
    {
      id: 'micro_price',
      name: 'Micro-Price Edge Gate',
      passed: gate1Passed,
      valueLabel: `${latest.microPriceEdgeBps >= 0 ? '+' : ''}${latest.microPriceEdgeBps.toFixed(2)} bps`,
      thresholdLabel: `>= ${(Math.max(0.15, spreadBps * 0.12)).toFixed(2)} bps`,
      note: gate1Passed ? 'Top-of-book skew confirms directional edge.' : 'Micro-price too close to mid; insufficient queue edge.',
    },
    {
      id: 'depth_ofi',
      name: 'Multi-Level Depth OFI',
      passed: gate2Passed,
      valueLabel: `${latest.aggregateOFI >= 0 ? '+' : ''}${(latest.aggregateOFI * 100).toFixed(1)}%`,
      thresholdLabel: '|OFI| >= 12.0%',
      note: gate2Passed ? 'Institutional resting liquidity imbalance aligned.' : 'Order book balanced; no directional book pressure.',
    },
    {
      id: 'vpin_veto',
      name: 'VPIN Adverse-Selection Veto',
      passed: gate3Passed,
      valueLabel: `${(latest.vpinToxicity * 100).toFixed(1)}%`,
      thresholdLabel: '<= 72.0%',
      note: gate3Passed ? 'Safe flow toxicity; low adverse-selection risk.' : 'VETO: Toxic informed flow detected; standing down.',
    },
    {
      id: 'kyles_lambda',
      name: "Kyle's Lambda Impact Gate",
      passed: gate4Passed,
      valueLabel: `${latest.kylesLambda.toFixed(2)} bps/$1M`,
      thresholdLabel: '<= 18.0',
      note: gate4Passed ? 'Adequate market depth for institutional sizing.' : 'Thin order book; high market impact risk.',
    },
    {
      id: 'tibs_flow',
      name: 'TIBS Information-Time Burst',
      passed: gate5Passed,
      valueLabel: `${tibsNorm.toFixed(2)}x thresh`,
      thresholdLabel: '>= 0.35x',
      note: gate5Passed ? 'Signed tick volume acceleration confirmed.' : 'Low information arrival rate.',
    },
    {
      id: 'alpha_cost',
      name: 'Alpha-to-Execution-Cost Hurdle',
      passed: gate6Passed,
      valueLabel: `${alphaToCostRatio.toFixed(2)}x (${expectedEdgeBps} / ${executionCostBps} bps)`,
      thresholdLabel: '>= 1.50x',
      note: gate6Passed ? 'Expected edge clears half-spread + slippage hurdle.' : 'Edge does not justify execution cost.',
    },
  ];

  const passedGates = gates.filter((g) => g.passed).length;
  // Require VPIN veto & Alpha-to-Cost hurdle + at least 5/6 total gates
  const authorized = gate3Passed && gate6Passed && passedGates >= 5;

  const side: HFTEntryDecision['side'] = !authorized
    ? 'FLAT'
    : latest.aggregateOFI >= 0
    ? 'LONG'
    : 'SHORT';

  let executionStyle: HFTExecutionStyle = 'NO_TRADE';
  if (authorized) {
    if (alphaToCostRatio >= 3.0 && absOfi >= 0.3) {
      executionStyle = 'IOC_SWEEP'; // High urgency: cross spread with Immediate-Or-Cancel
    } else if (spreadBps <= 3.5) {
      executionStyle = 'MIDPOINT_PEG'; // Tight spread: capture midpoint
    } else {
      executionStyle = 'PASSIVE_LIMIT_JOIN'; // Join best bid/ask to earn spread
    }
  }

  return {
    authorized,
    side,
    executionStyle,
    expectedEdgeBps,
    executionCostBps,
    alphaToCostRatio,
    passedGates,
    totalGates: gates.length,
    gates,
  };
}
