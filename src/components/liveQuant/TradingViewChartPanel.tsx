/**
 * AXIOM Live Quant — TradingView Lightweight Charts (v5.4.0)
 *
 * Renders actual observed trade ticks (1s/5s/15s/1m/5m/15m) or Binance historical
 * klines (1h/4h/1d) strictly without fabricating missing candles or interpolating gaps.
 *
 * Uses official Lightweight Charts v5 addSeries(...) API and performs incremental
 * series.update(...) ticks so live streaming preserves the user's zoom & scroll range.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarData,
  BarSeries,
  CandlestickData,
  CandlestickSeries,
  ColorType,
  createChart,
  CrosshairMode,
  HistogramData,
  HistogramSeries,
  IChartApi,
  ISeriesApi,
  LineData,
  LineSeries,
  MouseEventParams,
  UTCTimestamp,
} from 'lightweight-charts';
import { Maximize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  ChartIntervalSec,
  ChartMode,
  INTERVAL_OPTIONS,
  LiveInstrument,
  MarketType,
  NormalizedTradeTick,
  ReconstructedBar,
} from '../../lib/liveQuant/types';
import { parseJsonSafe } from '../../lib/authFetch';

type HistTimeframe = '1h' | '4h' | '1d';
export type ChartTimeframeSelection =
  | { kind: 'TICK'; sec: ChartIntervalSec; label: string }
  | { kind: 'HIST'; tf: HistTimeframe; label: string };

const HIST_TIMEFRAMES: { tf: HistTimeframe; label: string }[] = [
  { tf: '1h', label: '1h' },
  { tf: '4h', label: '4h' },
  { tf: '1d', label: '1d' },
];

interface LegendState {
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  deltaVolume: number;
  tickCount: number;
  source: string;
}

interface TradingViewChartPanelProps {
  instrument: LiveInstrument;
  marketType: MarketType;
  datasetKey: string;
  ticks: NormalizedTradeTick[];
  tickBars: ReconstructedBar[];
  chartMode: ChartMode;
  onChartModeChange: (mode: ChartMode) => void;
  intervalSec: ChartIntervalSec;
  onIntervalChange: (sec: ChartIntervalSec) => void;
  priceDecimals: number;
  qtyDecimals: number;
}

function formatUtcSeconds(sec: number): string {
  return new Date(sec * 1000).toISOString().slice(11, 19) + ' UTC';
}

function toUniqueSortedBars(bars: ReconstructedBar[]): ReconstructedBar[] {
  const map = new Map<number, ReconstructedBar>();
  for (const b of bars) {
    if (!Number.isFinite(b.bucketStartMs) || b.open <= 0 || b.high <= 0 || b.low <= 0 || b.close <= 0) {
      continue;
    }
    const sec = Math.floor(b.bucketStartMs / 1000);
    map.set(sec, b);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, b]) => b);
}

export const TradingViewChartPanel: React.FC<TradingViewChartPanelProps> = ({
  instrument,
  marketType,
  datasetKey,
  ticks,
  tickBars,
  chartMode,
  onChartModeChange,
  intervalSec,
  onIntervalChange,
  priceDecimals,
  qtyDecimals,
}) => {
  const [histTf, setHistTf] = useState<HistTimeframe | null>(null);
  const [histBars, setHistBars] = useState<ReconstructedBar[]>([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError] = useState<string | null>(null);
  const [showVolume, setShowVolume] = useState(true);
  const [showOrderFlow, setShowOrderFlow] = useState(false);
  const [hoverLegend, setHoverLegend] = useState<LegendState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<'Candlestick' | 'Bar' | 'Line'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const flowSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);

  const barBySecRef = useRef<Map<number, ReconstructedBar>>(new Map());
  const seriesKeyRef = useRef<string>('');
  const lastUpdatedSecRef = useRef<number | null>(null);
  const lastBarCountRef = useRef<number>(0);

  // Load historical klines when user selects 1h / 4h / 1d
  useEffect(() => {
    if (!histTf) {
      setHistBars([]);
      setHistError(null);
      return;
    }
    let cancelled = false;
    setHistLoading(true);
    setHistError(null);
    (async () => {
      try {
        const resp = await fetch(
          `/api/live-quant/klines?instrument=${instrument}&marketType=${marketType}&interval=${histTf}&limit=240`
        );
        const { data, errorMessage } = await parseJsonSafe<any>(resp);
        if (cancelled) return;
        if (!resp.ok || !Array.isArray(data?.bars)) {
          setHistError(errorMessage || 'Historical candles unavailable.');
          setHistBars([]);
        } else {
          setHistBars(data.bars);
        }
      } catch (err: any) {
        if (!cancelled) {
          setHistError(err?.message || 'Failed to load historical candles.');
          setHistBars([]);
        }
      } finally {
        if (!cancelled) setHistLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [histTf, instrument, marketType]);

  const activeBars = useMemo(
    () => toUniqueSortedBars(histTf ? histBars : tickBars),
    [histTf, histBars, tickBars]
  );

  const activeSourceLabel = histTf
    ? `BINANCE ${marketType} REST KLINES (${histTf})`
    : `TRADE TICKS (${intervalSec}s)`;

  const activeLineTicks = useMemo(() => {
    if (histTf || chartMode !== 'LINE') return null;
    // Use reconstructed bars' close series for guaranteed unique monotonic timestamps
    // while keeping actual trade price accuracy from ticks in bar summaries.
    return activeBars;
  }, [histTf, chartMode, activeBars]);

  // Keep bar lookup map updated for crosshair legend
  useEffect(() => {
    const map = new Map<number, ReconstructedBar>();
    for (const b of activeBars) {
      map.set(Math.floor(b.bucketStartMs / 1000), b);
    }
    barBySecRef.current = map;
  }, [activeBars]);

  // Initialize TradingView Lightweight Chart ONCE
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#020617' },
        textColor: '#94a3b8',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#0f172a' },
        horzLines: { color: '#0f172a' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#475569', width: 1, labelBackgroundColor: '#1e293b' },
        horzLine: { color: '#475569', width: 1, labelBackgroundColor: '#1e293b' },
      },
      rightPriceScale: {
        borderColor: '#1e293b',
        scaleMargins: { top: 0.08, bottom: 0.28 },
      },
      timeScale: {
        borderColor: '#1e293b',
        timeVisible: true,
        secondsVisible: true,
        rightOffset: 6,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
      width: el.clientWidth || 640,
      height: 390,
    });

    chartRef.current = chart;

    const handleCrosshair = (param: MouseEventParams) => {
      if (!param.time || typeof param.time !== 'number') {
        setHoverLegend(null);
        return;
      }
      const b = barBySecRef.current.get(param.time);
      if (!b) {
        setHoverLegend(null);
        return;
      }
      setHoverLegend({
        timeLabel: histTf
          ? new Date(param.time * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
          : formatUtcSeconds(param.time),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        deltaVolume: b.deltaVolume,
        tickCount: b.tickCount,
        source: b.source,
      });
    };

    chart.subscribeCrosshairMove(handleCrosshair);

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      if (w && w > 0) {
        chart.applyOptions({ width: Math.floor(w) });
      }
    });
    ro.observe(el);

    return () => {
      chart.unsubscribeCrosshairMove(handleCrosshair);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      priceSeriesRef.current = null;
      volumeSeriesRef.current = null;
      flowSeriesRef.current = null;
      seriesKeyRef.current = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update time-scale seconds visibility when toggling between tick vs historical timeframes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().applyOptions({ secondsVisible: !histTf && intervalSec < 60 });
  }, [histTf, intervalSec]);

  // Recreate series ONLY when chartMode / overlay toggles / dataset / timeframe changes
  const seriesConfigKey = `${datasetKey}|${histTf || `tick_${intervalSec}`}|${chartMode}|${showVolume}|${showOrderFlow}|${priceDecimals}`;

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    // Remove previous series cleanly
    if (priceSeriesRef.current) {
      chart.removeSeries(priceSeriesRef.current);
      priceSeriesRef.current = null;
    }
    if (volumeSeriesRef.current) {
      chart.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
    }
    if (flowSeriesRef.current) {
      chart.removeSeries(flowSeriesRef.current);
      flowSeriesRef.current = null;
    }

    const priceFormat = {
      type: 'price' as const,
      precision: priceDecimals,
      minMove: Math.pow(10, -priceDecimals),
    };

    if (chartMode === 'CANDLE') {
      priceSeriesRef.current = chart.addSeries(CandlestickSeries, {
        upColor: '#10b981',
        downColor: '#f43f5e',
        borderUpColor: '#10b981',
        borderDownColor: '#f43f5e',
        wickUpColor: '#10b981',
        wickDownColor: '#f43f5e',
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: '#22d3ee',
        priceFormat,
      });
    } else if (chartMode === 'OHLC_BAR') {
      priceSeriesRef.current = chart.addSeries(BarSeries, {
        upColor: '#10b981',
        downColor: '#f43f5e',
        thinBars: false,
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: '#22d3ee',
        priceFormat,
      });
    } else {
      priceSeriesRef.current = chart.addSeries(LineSeries, {
        color: '#22d3ee',
        lineWidth: 2,
        lastValueVisible: true,
        priceLineVisible: true,
        priceLineColor: '#22d3ee',
        priceFormat,
      });
    }

    if (showVolume) {
      const volSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'vol',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      volSeries.priceScale().applyOptions({
        scaleMargins: { top: showOrderFlow ? 0.68 : 0.78, bottom: showOrderFlow ? 0.16 : 0 },
      });
      volumeSeriesRef.current = volSeries;
    }

    if (showOrderFlow) {
      const flowSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'flow',
        lastValueVisible: false,
        priceLineVisible: false,
      });
      flowSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.85, bottom: 0 },
      });
      flowSeriesRef.current = flowSeries;
    }

    seriesKeyRef.current = '';
    lastUpdatedSecRef.current = null;
    lastBarCountRef.current = 0;
  }, [chartMode, showVolume, showOrderFlow, priceDecimals, datasetKey, histTf, intervalSec]);

  // Populate or incrementally update series WITHOUT resetting user zoom/pan
  useEffect(() => {
    const pSeries = priceSeriesRef.current;
    if (!pSeries) return;

    const bars = activeLineTicks || activeBars;
    if (bars.length === 0) {
      if (seriesKeyRef.current !== seriesConfigKey) {
        pSeries.setData([]);
        volumeSeriesRef.current?.setData([]);
        flowSeriesRef.current?.setData([]);
        seriesKeyRef.current = seriesConfigKey;
        lastUpdatedSecRef.current = null;
        lastBarCountRef.current = 0;
      }
      return;
    }

    const toPricePoint = (b: ReconstructedBar) => {
      const time = Math.floor(b.bucketStartMs / 1000) as UTCTimestamp;
      if (chartMode === 'LINE') {
        return { time, value: b.close } as LineData<UTCTimestamp>;
      }
      return {
        time,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
      } as CandlestickData<UTCTimestamp> | BarData<UTCTimestamp>;
    };

    const toVolPoint = (b: ReconstructedBar): HistogramData<UTCTimestamp> => ({
      time: Math.floor(b.bucketStartMs / 1000) as UTCTimestamp,
      value: b.volume,
      color: b.close >= b.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(244, 63, 94, 0.35)',
    });

    const toFlowPoint = (b: ReconstructedBar): HistogramData<UTCTimestamp> => ({
      time: Math.floor(b.bucketStartMs / 1000) as UTCTimestamp,
      value: b.deltaVolume,
      color: b.deltaVolume >= 0 ? 'rgba(34, 211, 238, 0.55)' : 'rgba(251, 113, 133, 0.55)',
    });

    const isFreshDataset = seriesKeyRef.current !== seriesConfigKey || lastUpdatedSecRef.current === null;
    const latestBar = bars[bars.length - 1];
    const latestSec = Math.floor(latestBar.bucketStartMs / 1000);
    const prevLastSec = lastUpdatedSecRef.current;

    // Only use incremental series.update() when strictly monotonic (sec >= prevLastSec).
    // Never slice by array index (lastBarCountRef - 1) because out-of-order backfills or
    // ring-buffer eviction can shift an older bar into that index and crash lightweight-charts.
    const tailBars =
      !isFreshDataset && !histTf && prevLastSec !== null && bars.length >= lastBarCountRef.current
        ? bars.filter((b) => Math.floor(b.bucketStartMs / 1000) >= prevLastSec)
        : [];

    const canIncremental =
      tailBars.length > 0 &&
      tailBars.length <= 5 &&
      Math.floor(tailBars[0].bucketStartMs / 1000) >= (prevLastSec ?? 0);

    if (canIncremental) {
      try {
        let currentSec = prevLastSec ?? 0;
        for (const b of tailBars) {
          const bSec = Math.floor(b.bucketStartMs / 1000);
          if (bSec < currentSec) {
            throw new Error('Non-monotonic tail timestamp detected.');
          }
          pSeries.update(toPricePoint(b) as any);
          volumeSeriesRef.current?.update(toVolPoint(b));
          flowSeriesRef.current?.update(toFlowPoint(b));
          currentSec = bSec;
        }
        lastUpdatedSecRef.current = currentSec;
        lastBarCountRef.current = bars.length;
        return;
      } catch {
        // Fall through safely to full setData() while preserving the user's visible range
      }
    }

    // Full sync (initial load, timeframe/dataset switch, out-of-order backfill, or buffer eviction).
    // Preserve visible range on non-fresh updates so user zoom/pan never jumps.
    const ts = chartRef.current?.timeScale();
    const prevVisibleRange = !isFreshDataset ? ts?.getVisibleLogicalRange() ?? null : null;

    pSeries.setData(bars.map(toPricePoint) as any);
    volumeSeriesRef.current?.setData(bars.map(toVolPoint));
    flowSeriesRef.current?.setData(bars.map(toFlowPoint));

    if (isFreshDataset) {
      ts?.fitContent();
    } else if (prevVisibleRange) {
      ts?.setVisibleLogicalRange(prevVisibleRange);
    }
    seriesKeyRef.current = seriesConfigKey;
    lastUpdatedSecRef.current = latestSec;
    lastBarCountRef.current = bars.length;
  }, [activeBars, activeLineTicks, seriesConfigKey, chartMode, histTf]);

  const handleZoom = (factor: number) => {
    const ts = chartRef.current?.timeScale();
    if (!ts) return;
    const range = ts.getVisibleLogicalRange();
    if (!range) return;
    const center = (range.from + range.to) / 2;
    const halfSpan = Math.max(5, ((range.to - range.from) / 2) * factor);
    ts.setVisibleLogicalRange({ from: center - halfSpan, to: center + halfSpan });
  };

  const handleResetZoom = () => {
    chartRef.current?.timeScale().resetTimeScale();
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  };

  const handleFitContent = () => {
    chartRef.current?.timeScale().fitContent();
  };

  const latestBar = activeBars.length > 0 ? activeBars[activeBars.length - 1] : null;
  const legend = hoverLegend || (latestBar
    ? {
        timeLabel: histTf
          ? new Date(latestBar.bucketStartMs).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
          : formatUtcSeconds(Math.floor(latestBar.bucketStartMs / 1000)),
        open: latestBar.open,
        high: latestBar.high,
        low: latestBar.low,
        close: latestBar.close,
        volume: latestBar.volume,
        deltaVolume: latestBar.deltaVolume,
        tickCount: latestBar.tickCount,
        source: latestBar.source,
      }
    : null);

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-lg overflow-hidden">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          {/* Chart Type */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded p-0.5 text-[11px]">
            {(
              [
                { id: 'CANDLE', label: 'Candles' },
                { id: 'OHLC_BAR', label: 'Bars' },
                { id: 'LINE', label: 'Line' },
              ] as { id: ChartMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChartModeChange(m.id)}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${
                  chartMode === m.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Tick Timeframes + Historical Klines */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded p-0.5 text-[11px] font-mono">
            {INTERVAL_OPTIONS.map((opt) => (
              <button
                key={opt.sec}
                type="button"
                onClick={() => {
                  setHistTf(null);
                  onIntervalChange(opt.sec);
                }}
                className={`px-2 py-1 rounded cursor-pointer ${
                  !histTf && intervalSec === opt.sec
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <span className="text-slate-700 px-1">|</span>
            {HIST_TIMEFRAMES.map((opt) => (
              <button
                key={opt.tf}
                type="button"
                onClick={() => setHistTf(opt.tf)}
                className={`px-2 py-1 rounded cursor-pointer ${
                  histTf === opt.tf
                    ? 'bg-slate-800 text-amber-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Load historical klines from Binance REST"
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Sub-pane toggles */}
          <div className="flex items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setShowVolume((v) => !v)}
              className={`px-2 py-1 rounded border cursor-pointer ${
                showVolume
                  ? 'bg-slate-800 border-slate-700 text-slate-100'
                  : 'bg-slate-950 border-slate-800 text-slate-500'
              }`}
            >
              Vol
            </button>
            <button
              type="button"
              onClick={() => setShowOrderFlow((v) => !v)}
              className={`px-2 py-1 rounded border cursor-pointer ${
                showOrderFlow
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-950 border-slate-800 text-slate-500'
              }`}
            >
              Order Flow
            </button>
          </div>
        </div>

        {/* Zoom / Reset / Fit Controls */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleZoom(0.75)}
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(1.35)}
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="Reset zoom"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitContent}
            className="p-1.5 rounded bg-slate-950 border border-slate-800 text-slate-300 hover:text-white cursor-pointer"
            title="Fit content"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive OHLC Legend Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-slate-950/80 border-b border-slate-800/70 text-[11px] font-mono">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-300">
          <span className="text-cyan-300 font-semibold">{datasetKey}</span>
          {legend ? (
            <>
              <span className="text-slate-500">{legend.timeLabel}</span>
              <span>O <span className="text-white">{legend.open.toFixed(priceDecimals)}</span></span>
              <span>H <span className="text-emerald-400">{legend.high.toFixed(priceDecimals)}</span></span>
              <span>L <span className="text-rose-400">{legend.low.toFixed(priceDecimals)}</span></span>
              <span>C <span className="text-white">{legend.close.toFixed(priceDecimals)}</span></span>
              <span>Vol <span className="text-slate-200">{legend.volume.toFixed(qtyDecimals)}</span></span>
              <span>
                Δ{' '}
                <span className={legend.deltaVolume >= 0 ? 'text-cyan-300' : 'text-rose-300'}>
                  {legend.deltaVolume >= 0 ? '+' : ''}
                  {legend.deltaVolume.toFixed(qtyDecimals)}
                </span>
              </span>
              <span className="text-slate-500">{legend.tickCount} trades</span>
            </>
          ) : (
            <span className="text-slate-500">
              {histLoading ? 'Loading historical candles...' : histError || 'Awaiting real trade observations...'}
            </span>
          )}
        </div>
        <div className="text-[10px] text-slate-500">
          TradingView Lightweight Charts · {activeSourceLabel} · No fabricated gaps
        </div>
      </div>

      {/* Chart Canvas Container */}
      <div className="relative bg-slate-950">
        <div ref={containerRef} className="w-full h-[390px]" />
        {activeBars.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-500">
            {histLoading
              ? `Loading ${histTf} candles for ${datasetKey}...`
              : histError || `Buffering live trades (${ticks.length} ticks) for ${datasetKey}...`}
          </div>
        )}
      </div>
    </div>
  );
};
