/**
 * Axiom Quant AI - YouTube Transcript, Sentiment & Strategy Extractor
 * Takes a YouTube URL (or optional manual transcript), extracts captions,
 * scores directional sentiment, flags potential HMM regime shifts, and
 * reverse-engineers trading strategies discussed in the video.
 */

import React, { useState } from 'react';
import { TradingStrategy } from '../types/quant';
import { Youtube, Sparkles, RefreshCw, TrendingUp, Layers, FileText, ArrowRight, Play } from 'lucide-react';

interface YouTubeAnalysisResult {
  videoId: string;
  videoTitle: string;
  transcriptSource: 'YOUTUBE_VIDEO_WATCH' | 'YOUTUBE_CAPTIONS' | 'MANUAL_INPUT' | 'METADATA_FALLBACK';
  transcriptPreview: string;
  engine: 'GEMINI_VIDEO_WATCH' | 'GEMINI_AI' | 'QUANT_NLP';
  summary: string;
  visualChartObservations?: string[];
  sentimentScore: number;
  suggestedRegimeShift: string;
  alphaSignals: {
    symbol: string;
    action: string;
    rationale: string;
  }[];
  extractedStrategies: {
    name: string;
    indicators: string[];
    entryLogic: string;
    exitLogic: string;
    riskRule: string;
  }[];
}

interface YouTubeAlphaExtractorProps {
  symbol: string;
  onApplyHeadlineToNews?: (headline: string, body: string, sym: string) => void;
  onDeployStrategy?: (strategy: TradingStrategy) => void;
}

export const YouTubeAlphaExtractor: React.FC<YouTubeAlphaExtractorProps> = ({
  symbol,
  onApplyHeadlineToNews,
  onDeployStrategy,
}) => {
  const [url, setUrl] = useState<string>('');
  const [manualTranscript, setManualTranscript] = useState<string>('');
  const [showManual, setShowManual] = useState<boolean>(false);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<YouTubeAnalysisResult | null>(null);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim() && !manualTranscript.trim()) return;

    setIsAnalyzing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/quant/youtube-analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, manualTranscript, symbol }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setResult(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to analyze YouTube video.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  return (
    <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Youtube className="w-4 h-4 text-rose-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            YouTube Video Transcript, Sentiment &amp; Strategy Extractor
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowManual((p) => !p)}
          className="text-[10px] font-mono text-cyan-400 hover:text-cyan-300 cursor-pointer"
        >
          {showManual ? 'Hide Manual Transcript Box' : '+ Paste Transcript Manually'}
        </button>
      </div>

      <form onSubmit={handleAnalyze} className="space-y-3">
        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste YouTube URL (e.g., https://www.youtube.com/watch?v=...)"
            className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={isAnalyzing}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {isAnalyzing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{isAnalyzing ? 'Extracting...' : 'Extract & Analyze'}</span>
          </button>
        </div>

        {showManual && (
          <textarea
            rows={3}
            value={manualTranscript}
            onChange={(e) => setManualTranscript(e.target.value)}
            placeholder="Optional: Paste YouTube transcript here if captions are disabled on the video..."
            className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
          />
        )}
      </form>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-950/30 border border-rose-500/40 text-xs font-mono text-rose-300">
          {errorMsg}
        </div>
      )}

      {result && (
        <div className="space-y-4 pt-2 border-t border-slate-800/80">
          {/* Embedded Video Preview + Summary + Sentiment + Regime Shift */}
          {result.videoId && (
            <div className="aspect-video max-h-64 w-full rounded-lg overflow-hidden border border-slate-800 bg-black">
              <iframe
                src={`https://www.youtube.com/embed/${result.videoId}`}
                title={result.videoTitle}
                className="w-full h-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}

          {/* Summary + Sentiment + Regime Shift */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 font-mono">
            <div className="md:col-span-6 p-3.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>{result.videoTitle}</span>
                <span>{result.engine}</span>
              </div>
              <p className="text-xs text-slate-200 font-sans leading-relaxed">{result.summary}</p>
            </div>

            <div className="md:col-span-3 p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between">
              <span className="text-[10px] text-slate-500 uppercase">Video Sentiment</span>
              <span
                className={`text-2xl font-bold tabular-nums ${
                  result.sentimentScore >= 0.15
                    ? 'text-emerald-400'
                    : result.sentimentScore <= -0.15
                    ? 'text-rose-400'
                    : 'text-slate-300'
                }`}
              >
                {result.sentimentScore >= 0 ? '+' : ''}
                {result.sentimentScore.toFixed(2)}
              </span>
              <span className="text-[10px] text-slate-400">Source: {result.transcriptSource}</span>
            </div>

            <div className="md:col-span-3 p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between">
              <span className="text-[10px] text-slate-500 uppercase">Suggested Regime Shift</span>
              <span className="text-base font-bold text-amber-400">
                {result.suggestedRegimeShift}
              </span>
              <span className="text-[10px] text-slate-400">HMM Regime Advisory</span>
            </div>
          </div>

          {/* Visual Chart Observations Learned by Watching */}
          {result.visualChartObservations && result.visualChartObservations.length > 0 && (
            <div className="p-3.5 rounded-lg bg-slate-950/80 border border-cyan-500/30 space-y-2">
              <div className="text-[11px] font-mono font-bold uppercase text-cyan-300">
                Visual Chart &amp; On-Screen Observations (Learned by Watching)
              </div>
              <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                {result.visualChartObservations.map((obs, idx) => (
                  <li key={idx}>{obs}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Alpha Signals & Extracted Strategies */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Alpha Signals */}
            <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase text-cyan-400">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>News-Driven Alpha Signals</span>
              </div>
              <div className="space-y-2">
                {result.alphaSignals?.map((sig, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded bg-slate-900/70 border border-slate-800 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-white">
                        {sig.symbol} ·{' '}
                        <span
                          className={
                            sig.action === 'BUY'
                              ? 'text-emerald-400'
                              : sig.action === 'SELL'
                              ? 'text-rose-400'
                              : 'text-amber-400'
                          }
                        >
                          {sig.action}
                        </span>
                      </span>
                      {onApplyHeadlineToNews && (
                        <button
                          type="button"
                          onClick={() =>
                            onApplyHeadlineToNews(
                              `YouTube Alpha: ${result.videoTitle}`,
                              `${result.summary} ${sig.rationale}`,
                              sig.symbol || symbol
                            )
                          }
                          className="text-[10px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                        >
                          <span>Send to News Alpha</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-300">{sig.rationale}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Extracted Strategies */}
            <div className="p-3.5 rounded-lg bg-slate-950/70 border border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase text-emerald-400">
                <Layers className="w-3.5 h-3.5" />
                <span>Strategies Identified in Video</span>
              </div>
              <div className="space-y-2">
                {result.extractedStrategies?.map((strat, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded bg-slate-900/70 border border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-white font-mono">{strat.name}</div>
                      {onDeployStrategy && (
                        <button
                          type="button"
                          onClick={() =>
                            onDeployStrategy({
                              id: `yt-strat-${Date.now()}`,
                              name: strat.name,
                              description: `Extracted from YouTube video "${result.videoTitle}". ${strat.entryLogic}`,
                              assetClass: 'COMMODITIES',
                              direction: result.sentimentScore < -0.2 ? 'SHORT' : 'LONG',
                              entryLogic: 'ALL',
                              entryRules: [
                                {
                                  id: 'yt-r1',
                                  leftIndicator: 'RSI',
                                  leftPeriod: 14,
                                  operator: result.sentimentScore < -0.2 ? 'LESS_THAN' : 'GREATER_THAN',
                                  rightType: 'VALUE',
                                  rightValue: 50,
                                },
                                {
                                  id: 'yt-r2',
                                  leftIndicator: 'ATR',
                                  leftPeriod: 14,
                                  operator: 'GREATER_THAN',
                                  rightType: 'VALUE',
                                  rightValue: 0.0005,
                                },
                              ],
                              exitLogic: 'ANY',
                              exitRules: [
                                {
                                  id: 'yt-x1',
                                  leftIndicator: 'RSI',
                                  leftPeriod: 14,
                                  operator: result.sentimentScore < -0.2 ? 'GREATER_THAN' : 'LESS_THAN',
                                  rightType: 'VALUE',
                                  rightValue: 45,
                                },
                              ],
                              risk: {
                                stopLossType: 'PERCENT',
                                stopLossValue: 1.0,
                                takeProfitType: 'RISK_REWARD',
                                takeProfitValue: 2.2,
                                maxHoldingBars: 25,
                              },
                              sizing: {
                                type: 'PERCENT_EQUITY',
                                value: 25,
                              },
                              tags: ['YouTube Extracted', ...(strat.indicators || []).slice(0, 3)],
                            })
                          }
                          className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[10px] font-mono font-bold cursor-pointer shrink-0"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>Load Strategy</span>
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {strat.indicators?.map((ind) => (
                        <span
                          key={ind}
                          className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[10px] font-mono"
                        >
                          {ind}
                        </span>
                      ))}
                    </div>
                    <div className="text-[11px] text-slate-300 space-y-0.5">
                      <div>
                        <strong className="text-slate-400">Entry:</strong> {strat.entryLogic}
                      </div>
                      <div>
                        <strong className="text-slate-400">Exit:</strong> {strat.exitLogic}
                      </div>
                      <div>
                        <strong className="text-slate-400">Risk:</strong> {strat.riskRule}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {result.transcriptPreview && (
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
              <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase text-slate-400">
                <FileText className="w-3 h-3" />
                <span>Extracted Transcript Preview</span>
              </div>
              <p className="text-[11px] text-slate-400 line-clamp-3">{result.transcriptPreview}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
