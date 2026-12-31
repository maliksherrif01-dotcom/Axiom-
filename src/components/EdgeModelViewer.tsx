/**
 * Axiom Quant AI - Systematic Edge Model Viewer
 * Visualizes statistical expectancy, Kelly capital allocation, Student's t-test hypothesis significance,
 * holding period alpha decay, and factor attribution decomposition.
 */

import React from 'react';
import { SystematicEdgeReport, Trade } from '../types/quant';
import {
  ShieldCheck,
  AlertTriangle,
  Zap,
  TrendingUp,
  BarChart3,
  Layers,
  Scale,
  Award,
} from 'lucide-react';

interface EdgeModelViewerProps {
  edgeReport: SystematicEdgeReport;
  trades: Trade[];
  strategyName: string;
}

export const EdgeModelViewer: React.FC<EdgeModelViewerProps> = ({
  edgeReport,
  trades,
  strategyName,
}) => {
  const isStrong = edgeReport.verdict === 'STRONG_STATISTICAL_EDGE';
  const isModerate = edgeReport.verdict === 'MODERATE_EDGE';
  const isMarginal = edgeReport.verdict === 'MARGINAL_EDGE';

  return (
    <div className="space-y-6">
      {/* Top Banner & Statistical Verdict */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-bold text-white tracking-tight">Systematic Edge Model: {strategyName}</span>
            <span className="text-xs text-slate-500 font-mono">[{trades.length} Executions]</span>
          </div>
          <div className="text-xs text-slate-400">
            Econometric hypothesis testing for genuine statistical market edge vs random drift.
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[10px] text-slate-500 uppercase font-mono">EDGE CONFIDENCE INDEX</div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#00e5ff]">
              {edgeReport.edgeIndex} / 100
            </div>
          </div>
          <div
            className={`px-3 py-1.5 rounded border text-xs font-bold font-mono uppercase flex items-center gap-1.5 ${
              isStrong
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-400'
                : isModerate
                ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-300'
                : isMarginal
                ? 'bg-amber-500/10 border-amber-500/40 text-amber-400'
                : 'bg-rose-500/10 border-rose-500/40 text-rose-400'
            }`}
          >
            {isStrong ? <ShieldCheck className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            <span>{edgeReport.verdict.replace(/_/g, ' ')}</span>
          </div>
        </div>
      </div>

      {/* 4-Card Telemetry Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Expectancy */}
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1.5">
          <div className="text-xs text-slate-400 font-medium">Mathematical Expectancy (E)</div>
          <div className="text-2xl font-bold text-white font-mono tabular-nums">
            +{edgeReport.expectancyRMultiple} R
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Payoff Ratio: <strong className="text-slate-300">{edgeReport.winPayoffRatio}x</strong> (Avg Win / Avg Loss)
          </div>
        </div>

        {/* Card 2: Kelly Fraction */}
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1.5">
          <div className="text-xs text-slate-400 font-medium">Optimal Kelly Fraction (f*)</div>
          <div className="text-2xl font-bold text-cyan-400 font-mono tabular-nums">
            {edgeReport.kellyOptimalFraction}%
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Half-Kelly Target: <strong className="text-emerald-400">{edgeReport.halfKellyFraction}%</strong> (Institutional Standard)
          </div>
        </div>

        {/* Card 3: Student's t-Statistic */}
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1.5">
          <div className="text-xs text-slate-400 font-medium">Student's t-Statistic (H₀: μ ≤ 0)</div>
          <div className="text-2xl font-bold text-emerald-400 font-mono tabular-nums">
            t = {edgeReport.hypothesisTest.tStatistic}
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            p-value: <strong className="text-slate-300">{edgeReport.hypothesisTest.pValue}</strong> ({edgeReport.hypothesisTest.statisticallySignificant ? 'p < 0.05 Sig.' : 'Not Sig.'})
          </div>
        </div>

        {/* Card 4: Optimal Holding Duration */}
        <div className="p-4 rounded-lg bg-slate-900/30 border border-slate-800 space-y-1.5">
          <div className="text-xs text-slate-400 font-medium">Optimal Alpha Window</div>
          <div className="text-2xl font-bold text-[#f59e0b] font-mono tabular-nums">
            {edgeReport.optimalHoldingBars} Bars
          </div>
          <div className="text-[11px] text-slate-500 font-mono">
            Deflated Edge Score: <strong className="text-slate-300">{edgeReport.deflatedEdgeScore}/100</strong>
          </div>
        </div>
      </div>

      {/* Edge Decay & Holding Period Analysis */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h4 className="text-sm font-bold text-white">Alpha Half-Life &amp; Edge Holding Decay</h4>
            <p className="text-xs text-slate-400">
              Evaluates how trade profitability evolves over time, pinpointing the peak alpha horizon before holding decay occurs.
            </p>
          </div>
          <span className="text-xs font-mono text-[#00e5ff]">
            Peak Edge: {edgeReport.optimalHoldingBars} Bars
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 pt-2">
          {edgeReport.edgeDecay.map((bucket) => {
            const isBest = bucket.holdingBars === edgeReport.optimalHoldingBars;
            return (
              <div
                key={bucket.holdingBars}
                className={`p-3 rounded border font-mono space-y-2 ${
                  isBest
                    ? 'bg-cyan-500/10 border-cyan-500/50 text-white'
                    : 'bg-slate-950/60 border-slate-800 text-slate-300'
                }`}
              >
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400">Horizon:</span>
                  <span className="font-bold">{bucket.holdingBars} Bars</span>
                </div>
                <div className="text-base font-bold tabular-nums">
                  {bucket.avgReturn >= 0 ? `+${bucket.avgReturn}%` : `${bucket.avgReturn}%`}
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-slate-500">
                    <span>Edge Strength</span>
                    <span>{bucket.edgeStrength}%</span>
                  </div>
                  <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${isBest ? 'bg-cyan-400' : 'bg-slate-500'}`}
                      style={{ width: `${bucket.edgeStrength}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Factor Attribution Decomposition */}
      <div className="p-5 rounded-lg bg-slate-900/40 border border-slate-800 space-y-4">
        <div className="space-y-0.5">
          <h4 className="text-sm font-bold text-white">Quantitative Factor Attribution</h4>
          <p className="text-xs text-slate-400">
            Decomposition of annualized strategy alpha across four systematic factor premia pillars.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          {edgeReport.factorAttribution.map((factor) => (
            <div key={factor.factor} className="p-3.5 rounded bg-slate-950/70 border border-slate-800 space-y-2 font-mono">
              <div className="text-xs font-bold text-slate-200">{factor.label}</div>
              <div className="flex items-baseline justify-between">
                <span className="text-slate-500 text-[11px]">Weight</span>
                <span className="text-white font-bold text-sm tabular-nums">{factor.weightPercent}%</span>
              </div>
              <div className="flex items-baseline justify-between border-t border-slate-900 pt-1.5">
                <span className="text-slate-500 text-[11px]">Alpha Contribution</span>
                <span className="text-emerald-400 font-bold text-sm tabular-nums">+{factor.contributionBps} bps</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
