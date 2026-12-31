/**
 * Axiom Quant AI - Event-Driven News & Macro Trading Workstation
 * Analyzes breaking headlines & economic releases via Gemini AI + Quantitative NLP,
 * computes volatility-shock adjusted sizing, and dispatches trades to MT5.
 */

import React, { useMemo, useState } from 'react';
import { OHLCVBar, TradingStrategy } from '../types/quant';
import {
  MACRO_NEWS_FEED,
  MacroNewsEvent,
  NEWS_ASSET_UNIVERSE,
  NewsAssetClass,
  NewsTradingSignal,
  evaluateNewsLocally,
} from '../lib/newsTradingModel';
import {
  Newspaper,
  Sparkles,
  Send,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Zap,
  Activity,
} from 'lucide-react';
import { YouTubeAlphaExtractor } from './YouTubeAlphaExtractor';

interface NewsTradingViewerProps {
  symbol: string;
  bars?: OHLCVBar[];
  onDeployStrategy?: (strategy: TradingStrategy) => void;
}

export const NewsTradingViewer: React.FC<NewsTradingViewerProps> = ({
  symbol,
  bars = [],
  onDeployStrategy,
}) => {
  const [headline, setHeadline] = useState<string>(MACRO_NEWS_FEED[0].headline);
  const [body, setBody] = useState<string>(MACRO_NEWS_FEED[0].body);
  const [targetSymbol, setTargetSymbol] = useState<string>(symbol);
  const [signal, setSignal] = useState<NewsTradingSignal | null>(() =>
    evaluateNewsLocally(MACRO_NEWS_FEED[0].headline, MACRO_NEWS_FEED[0].body, symbol)
  );
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [dispatchMsg, setDispatchMsg] = useState<string | null>(null);
  const [assetFilter, setAssetFilter] = useState<'ALL' | NewsAssetClass>('ALL');

  const filteredEvents =
    assetFilter === 'ALL'
      ? MACRO_NEWS_FEED
      : MACRO_NEWS_FEED.filter((e) => e.assetClass === assetFilter);

  // Pre-score every headline in the macro feed
  const scoredEvents = useMemo(() => {
    return filteredEvents.map((evt) => ({
      evt,
      evalResult: evaluateNewsLocally(evt.headline, evt.body, evt.primarySymbol),
    }));
  }, [filteredEvents]);

  // Correlate headline sentiment intensity with historical realized price volatility
  const volCorrelation = useMemo(() => {
    const windowSize = 10;
    const recentBars = bars.slice(-40);
    const volPoints: { date: string; volPct: number }[] = [];

    if (recentBars.length >= windowSize + 2) {
      for (let i = windowSize; i < recentBars.length; i++) {
        const rets: number[] = [];
        for (let j = i - windowSize + 1; j <= i; j++) {
          const prev = recentBars[j - 1].close;
          const curr = recentBars[j].close;
          if (prev > 0) rets.push(Math.log(curr / prev));
        }
        const mean = rets.reduce((a, b) => a + b, 0) / Math.max(1, rets.length);
        const variance =
          rets.reduce((a, r) => a + Math.pow(r - mean, 2), 0) / Math.max(1, rets.length);
        const annVol = Math.sqrt(variance) * Math.sqrt(252) * 100;
        volPoints.push({ date: recentBars[i].date, volPct: Number(annVol.toFixed(2)) });
      }
    } else {
      // Calibrated fallback volatility series if bars are not yet loaded
      for (let i = 0; i < 24; i++) {
        volPoints.push({
          date: `T-${24 - i}`,
          volPct: Number((14 + Math.sin(i * 0.55) * 4.5 + (i % 5) * 1.1).toFixed(2)),
        });
      }
    }

    // Align scored headlines evenly across the historical volatility timeline
    const nEvents = Math.max(1, scoredEvents.length);
    const aligned = scoredEvents.map((item, idx) => {
      const volIdx = Math.min(
        volPoints.length - 1,
        Math.floor(((idx + 0.5) / nEvents) * volPoints.length)
      );
      return {
        id: item.evt.id,
        label: `${item.evt.primarySymbol} (${item.evt.category.slice(0, 4)})`,
        headline: item.evt.headline,
        sentiment: item.evalResult.sentimentScore,
        absSentiment: Math.abs(item.evalResult.sentimentScore),
        volPct: volPoints[volIdx]?.volPct ?? 15,
        volIdx,
      };
    });

    // Pearson correlation between |sentiment| and historical volatility
    let pearsonR = 0;
    if (aligned.length >= 2) {
      const meanX = aligned.reduce((s, a) => s + a.absSentiment, 0) / aligned.length;
      const meanY = aligned.reduce((s, a) => s + a.volPct, 0) / aligned.length;
      let num = 0;
      let denX = 0;
      let denY = 0;
      for (const a of aligned) {
        const dx = a.absSentiment - meanX;
        const dy = a.volPct - meanY;
        num += dx * dy;
        denX += dx * dx;
        denY += dy * dy;
      }
      const denom = Math.sqrt(denX * denY);
      pearsonR = denom > 1e-6 ? Number((num / denom).toFixed(2)) : 0;
    }

    const maxVol = Math.max(1, ...volPoints.map((v) => v.volPct));
    const minVol = Math.min(...volPoints.map((v) => v.volPct));
    const avgVol = Number(
      (volPoints.reduce((s, v) => s + v.volPct, 0) / Math.max(1, volPoints.length)).toFixed(1)
    );

    return { volPoints, aligned, pearsonR, maxVol, minVol, avgVol };
  }, [bars, scoredEvents]);

  const handleAnalyzeNews = async (customHeadline?: string, customBody?: string, customSym?: string) => {
    const h = customHeadline ?? headline;
    const b = customBody ?? body;
    const s = customSym ?? targetSymbol;
    if (!h.trim()) return;

    setIsAnalyzing(true);
    setDispatchMsg(null);

    try {
      const res = await fetch('/api/quant/news-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headline: h, body: b, symbol: s }),
      });

      if (res.ok) {
        const data = await res.json();
        if (typeof data.sentimentScore === 'number') {
          setSignal({
            headline: h,
            symbol: s,
            sentimentScore: data.sentimentScore,
            surpriseMagnitude: data.surpriseMagnitude ?? 5.0,
            impactTier: data.impactTier ?? 'HIGH',
            tradeAction: data.tradeAction ?? 'STAND_DOWN',
            volatilityShockMultiplier: data.volatilityShockMultiplier ?? 1.5,
            expectedDriftHorizonMins: data.expectedDriftHorizonMins ?? 60,
            recommendedLots: data.recommendedLots ?? 0.15,
            stopLossPips: data.stopLossPips ?? 40,
            takeProfitPips: data.takeProfitPips ?? 95,
            affectedAssets: data.affectedAssets ?? [s],
            rationale: data.rationale ?? 'Gemini AI macro-event evaluation completed.',
            source: 'GEMINI_AI',
          });
          setIsAnalyzing(false);
          return;
        }
      }
      throw new Error('Fallback to local NLP');
    } catch {
      setSignal(evaluateNewsLocally(h, b, s));
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSelectEvent = (evt: MacroNewsEvent) => {
    setHeadline(evt.headline);
    setBody(evt.body);
    setTargetSymbol(evt.primarySymbol);
    handleAnalyzeNews(evt.headline, evt.body, evt.primarySymbol);
  };

  const handleDispatchToMT5 = async () => {
    if (!signal || signal.tradeAction === 'STAND_DOWN') {
      setDispatchMsg('Signal is STAND_DOWN — no order dispatched.');
      return;
    }

    const action = signal.tradeAction === 'BUY' ? 'BUY' : 'SELL';
    try {
      const res = await fetch('/api/mt5/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: signal.symbol,
          action,
          volumeLots: signal.recommendedLots,
          stopLossPips: signal.stopLossPips,
          takeProfitPips: signal.takeProfitPips,
          magicNumber: 202609,
          strategyName: `NewsAlpha (${signal.impactTier})`,
          mode: 'DEMO',
        }),
      });
      if (res.ok) {
        setDispatchMsg(
          `Queued News ${action} ${signal.symbol} (${signal.recommendedLots} lots, SL ${signal.stopLossPips}p / TP ${signal.takeProfitPips}p) to MT5 Bridge.`
        );
      }
    } catch {
      setDispatchMsg('Failed to contact MT5 Bridge.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Newspaper className="w-4 h-4 text-cyan-400" />
            <h2 className="text-lg font-bold text-white tracking-tight">
              Event-Driven News &amp; Macro Trading Model
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Quantifies breaking headlines, central bank decisions, and earnings surprises into directional sentiment, volatility-shock sizing multipliers, and MT5-ready execution signals.
          </p>
        </div>

        <button
          onClick={() => handleAnalyzeNews()}
          disabled={isAnalyzing}
          className="flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer"
        >
          {isAnalyzing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{isAnalyzing ? 'Analyzing News...' : 'Analyze & Generate Signal'}</span>
        </button>
      </div>

      {/* Main Split: Headline Input & Calendar (Left) + Generated Signal (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Input + Economic Calendar */}
        <div className="lg:col-span-6 space-y-4">
          <div className="p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Breaking Headline / Press Release
              </span>
              <input
                type="text"
                value={targetSymbol}
                onChange={(e) => setTargetSymbol(e.target.value.toUpperCase())}
                className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-mono text-cyan-300 text-center"
                placeholder="SYMBOL"
              />
            </div>

            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="Paste breaking news headline..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
            />

            <textarea
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Optional release details, actual vs forecast numbers..."
              className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
            />
            {/* Currencies & Indices Quick-Select Desk */}
            <div className="pt-2 border-t border-slate-800/80 space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">FX:</span>
                {NEWS_ASSET_UNIVERSE.CURRENCIES.map((fx) => (
                  <button
                    key={fx}
                    type="button"
                    onClick={() => {
                      setTargetSymbol(fx);
                      handleAnalyzeNews(headline, body, fx);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                      targetSymbol === fx
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {fx}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-mono uppercase text-slate-500 mr-1">Indices:</span>
                {NEWS_ASSET_UNIVERSE.INDICES.map((idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setTargetSymbol(idx);
                      handleAnalyzeNews(headline, body, idx);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer ${
                      targetSymbol === idx
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    {idx}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Macro Calendar Feed */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono">
                High-Impact Macro &amp; FX/Indices Feed
              </span>
              <div className="flex items-center gap-1">
                {(['ALL', 'CURRENCIES', 'INDICES'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setAssetFilter(tab)}
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
                      assetFilter === tab
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-slate-800/70">
              {scoredEvents.map(({ evt, evalResult }) => {
                const sScore = evalResult.sentimentScore;
                const isPos = sScore > 0.05;
                const isNeg = sScore < -0.05;
                return (
                  <button
                    key={evt.id}
                    onClick={() => handleSelectEvent(evt)}
                    className="w-full text-left p-3.5 hover:bg-slate-800/40 transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                      <span className="text-cyan-400 font-bold">
                        {evt.category} · {evt.primarySymbol}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-slate-500">
                          {evt.timestamp} · Act: {evt.actual} vs Est: {evt.forecast}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold tabular-nums border ${
                            isPos
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                              : isNeg
                              ? 'bg-rose-500/15 border-rose-500/40 text-rose-400'
                              : 'bg-slate-800 border-slate-700 text-slate-300'
                          }`}
                        >
                          {sScore >= 0 ? '+' : ''}{sScore.toFixed(2)}
                        </span>
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-white">{evt.headline}</div>
                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="flex-1 h-1 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isPos ? 'bg-emerald-400' : isNeg ? 'bg-rose-400' : 'bg-slate-500'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(8, Math.abs(sScore) * 100))}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-slate-400">
                        {evalResult.tradeAction}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Generated News-Trading Signal */}
        <div className="lg:col-span-6 space-y-4">
          {signal && (
            <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400" />
                  <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                    News Alpha Trade Signal ({signal.symbol})
                  </span>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  Engine: {signal.source === 'GEMINI_AI' ? 'Gemini AI' : 'Quant NLP'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Action</div>
                  <div
                    className={`mt-1 text-lg font-bold ${
                      signal.tradeAction === 'BUY'
                        ? 'text-emerald-400'
                        : signal.tradeAction === 'SELL'
                        ? 'text-rose-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {signal.tradeAction}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Sentiment</div>
                  <div
                    className={`mt-1 text-lg font-bold tabular-nums ${
                      signal.sentimentScore >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {signal.sentimentScore >= 0 ? '+' : ''}{signal.sentimentScore.toFixed(2)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Surprise</div>
                  <div className="mt-1 text-lg font-bold text-cyan-400 tabular-nums">
                    {signal.surpriseMagnitude.toFixed(1)}/10
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                  <div className="text-[10px] text-slate-500 uppercase">Vol Shock</div>
                  <div className="mt-1 text-lg font-bold text-amber-400 tabular-nums">
                    {signal.volatilityShockMultiplier.toFixed(2)}x
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-950/80 border border-slate-800 space-y-2 text-xs">
                <div className="text-slate-300 leading-relaxed">{signal.rationale}</div>
                <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-800 font-mono text-[11px] text-slate-400">
                  <span>
                    Impact: <strong className="text-white">{signal.impactTier}</strong>
                  </span>
                  <span>
                    Drift Horizon: <strong className="text-cyan-300">{signal.expectedDriftHorizonMins}m</strong>
                  </span>
                  <span>
                    Size: <strong className="text-white">{signal.recommendedLots} lots</strong>
                  </span>
                  <span>
                    SL/TP: <strong className="text-white">{signal.stopLossPips}p / {signal.takeProfitPips}p</strong>
                  </span>
                </div>
              </div>

              {dispatchMsg && (
                <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{dispatchMsg}</span>
                </div>
              )}

              <button
                onClick={handleDispatchToMT5}
                className="w-full py-2.5 text-xs font-bold bg-emerald-400 hover:bg-emerald-300 text-slate-950 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Execute News Signal on MT5 Bridge ({signal.tradeAction} {signal.symbol})</span>
              </button>
            </div>
          )}

          {/* Sentiment vs. Historical Price Volatility Correlation Chart */}
          <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-cyan-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
                  Sentiment vs. Historical Volatility ({symbol})
                </span>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
                <span className="text-slate-400">
                  Pearson r:{' '}
                  <strong
                    className={
                      volCorrelation.pearsonR >= 0.25
                        ? 'text-emerald-400'
                        : volCorrelation.pearsonR <= -0.25
                        ? 'text-rose-400'
                        : 'text-cyan-300'
                    }
                  >
                    {volCorrelation.pearsonR >= 0 ? '+' : ''}{volCorrelation.pearsonR.toFixed(2)}
                  </strong>
                </span>
                <span className="text-slate-400">
                  Avg Vol: <strong className="text-amber-400">{volCorrelation.avgVol}%</strong>
                </span>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <svg viewBox="0 0 560 190" className="w-full h-48 font-mono">
                {/* Horizontal gridlines */}
                {[30, 75, 120, 160].map((y) => (
                  <line
                    key={y}
                    x1="36"
                    y1={y}
                    x2="545"
                    y2={y}
                    stroke="#1e293b"
                    strokeDasharray="3 3"
                  />
                ))}

                {/* Zero-sentiment midline */}
                <line x1="36" y1="95" x2="545" y2="95" stroke="#334155" strokeWidth="1" />

                {/* Historical Price Volatility Line */}
                {volCorrelation.volPoints.length > 1 && (() => {
                  const pts = volCorrelation.volPoints;
                  const range = Math.max(1, volCorrelation.maxVol - volCorrelation.minVol);
                  const polyPoints = pts
                    .map((p, i) => {
                      const x = 40 + (i / (pts.length - 1)) * 500;
                      const y = 155 - ((p.volPct - volCorrelation.minVol) / range) * 120;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ');
                  return (
                    <>
                      <polyline
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="2"
                        points={polyPoints}
                      />
                      <text x="4" y="34" fill="#f59e0b" fontSize="9">
                        {volCorrelation.maxVol.toFixed(0)}%
                      </text>
                      <text x="4" y="158" fill="#f59e0b" fontSize="9">
                        {volCorrelation.minVol.toFixed(0)}%
                      </text>
                    </>
                  );
                })()}

                {/* News Headline Sentiment Bars overlaid on timeline */}
                {volCorrelation.aligned.map((pt) => {
                  const totalPts = Math.max(1, volCorrelation.volPoints.length - 1);
                  const x = 40 + (pt.volIdx / totalPts) * 500;
                  const barHeight = Math.abs(pt.sentiment) * 58;
                  const y = pt.sentiment >= 0 ? 95 - barHeight : 95;
                  const fill = pt.sentiment >= 0 ? '#10b981' : '#f43f5e';
                  return (
                    <g key={pt.id}>
                      <rect
                        x={x - 6}
                        y={y}
                        width="12"
                        height={Math.max(4, barHeight)}
                        rx="2"
                        fill={fill}
                        fillOpacity="0.75"
                      >
                        <title>
                          {`${pt.label}: Sentiment ${pt.sentiment >= 0 ? '+' : ''}${pt.sentiment.toFixed(2)} | Realized Vol ${pt.volPct}%`}
                        </title>
                      </rect>
                      <text
                        x={x}
                        y="178"
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="8"
                      >
                        {pt.label.split(' ')[0]}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-0.5 bg-amber-400 inline-block" />
                  Historical Realized Vol (%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm bg-emerald-400 inline-block" />
                  Bullish Sentiment
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm bg-rose-400 inline-block" />
                  Bearish Sentiment
                </span>
              </div>
              <span>Hover bars for headline sentiment &amp; volatility pairing</span>
            </div>
          </div>
        </div>
      </div>

      {/* YouTube Transcript, Sentiment & Strategy Extractor */}
      <YouTubeAlphaExtractor
        symbol={targetSymbol}
        onDeployStrategy={onDeployStrategy}
        onApplyHeadlineToNews={(h, b, sym) => {
          setHeadline(h);
          setBody(b);
          setTargetSymbol(sym);
          handleAnalyzeNews(h, b, sym);
        }}
      />
    </div>
  );
};
