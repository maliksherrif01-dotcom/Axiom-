/**
 * AXIOM Live Quant — Interactive Tick-Reconstructed Chart Stack
 *
 * Modes:
 *  - LINE: Actual observed trade prices in exchange event-time order (no interpolation)
 *  - CANDLE: Reconstructed OHLC candlesticks from actual trade ticks
 *  - OHLC_BAR: Reconstructed OHLC bars from actual trade ticks
 *
 * Synchronized lower panels:
 *  - Volume (total actual traded quantity)
 *  - Order Flow (aggressive buy vs sell volume + net delta imbalance)
 *  - Realized Volatility (%)
 *
 * Empty intervals are explicitly left as visual gaps (never fabricated).
 */

import React, { useMemo, useState } from 'react';
import {
  ChartIntervalSec,
  ChartMode,
  INTERVAL_OPTIONS,
  NormalizedTradeTick,
  ReconstructedBar,
} from '../../lib/liveQuant/types';

interface LiveQuantChartProps {
  ticks: NormalizedTradeTick[];
  bars: ReconstructedBar[];
  chartMode: ChartMode;
  onChartModeChange: (mode: ChartMode) => void;
  intervalSec: ChartIntervalSec;
  onIntervalChange: (sec: ChartIntervalSec) => void;
  priceDecimals: number;
  qtyDecimals: number;
  datasetKey: string;
}

function formatUtcTime(ms: number, showSec: boolean): string {
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  if (!showSec) return `${hh}:${mm}`;
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const LiveQuantChart: React.FC<LiveQuantChartProps> = ({
  ticks,
  bars,
  chartMode,
  onChartModeChange,
  intervalSec,
  onIntervalChange,
  priceDecimals,
  qtyDecimals,
  datasetKey,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverTickIdx, setHoverTickIdx] = useState<number | null>(null);

  const visibleBars = useMemo(() => bars.slice(-90), [bars]);
  const visibleTicks = useMemo(() => ticks.slice(-240), [ticks]);

  const width = 960;
  const mainH = 290;
  const subH = 82;
  const padL = 12;
  const padR = 76;
  const padT = 18;
  const padB = 22;
  const plotW = width - padL - padR;

  // Price bounds for main panel
  const priceBounds = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    if (chartMode === 'LINE') {
      for (const t of visibleTicks) {
        if (t.price < min) min = t.price;
        if (t.price > max) max = t.price;
      }
    } else {
      for (const b of visibleBars) {
        if (b.low < min) min = b.low;
        if (b.high > max) max = b.high;
      }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return { min: 0, max: 1, span: 1 };
    }
    const pad = Math.max((max - min) * 0.08, min * 0.00015 || 0.01);
    return { min: min - pad, max: max + pad, span: max - min + pad * 2 };
  }, [chartMode, visibleBars, visibleTicks]);

  const maxVol = useMemo(
    () => Math.max(...visibleBars.map((b) => b.volume), 1e-9),
    [visibleBars]
  );

  const maxFlow = useMemo(
    () => Math.max(...visibleBars.map((b) => Math.max(b.buyVolume, b.sellVolume)), 1e-9),
    [visibleBars]
  );

  const maxVolPct = useMemo(
    () => Math.max(...visibleBars.map((b) => b.realizedVolatilityPct || 0), 0.001),
    [visibleBars]
  );

  const yPrice = (p: number) =>
    padT + ((priceBounds.max - p) / priceBounds.span) * (mainH - padT - padB);

  const barStep = visibleBars.length > 0 ? plotW / Math.max(visibleBars.length, 1) : plotW;
  const barW = Math.max(2.5, Math.min(14, barStep * 0.66));

  // Detect real time gaps between adjacent observed bars (> 1.5x intervalSec)
  const gapIndices = useMemo(() => {
    const gaps = new Set<number>();
    for (let i = 1; i < visibleBars.length; i++) {
      if (visibleBars[i].bucketStartMs - visibleBars[i - 1].bucketStartMs > intervalSec * 1500) {
        gaps.add(i);
      }
    }
    return gaps;
  }, [visibleBars, intervalSec]);

  const activeBar =
    chartMode !== 'LINE' && hoverIdx !== null && visibleBars[hoverIdx]
      ? visibleBars[hoverIdx]
      : visibleBars.length > 0
      ? visibleBars[visibleBars.length - 1]
      : null;

  const activeTick =
    chartMode === 'LINE' && hoverTickIdx !== null && visibleTicks[hoverTickIdx]
      ? visibleTicks[hoverTickIdx]
      : visibleTicks.length > 0
      ? visibleTicks[visibleTicks.length - 1]
      : null;

  const gridTicks = [0, 0.25, 0.5, 0.75, 1].map((frac) => ({
    price: priceBounds.max - frac * priceBounds.span,
    y: padT + frac * (mainH - padT - padB),
  }));

  const tickLinePath = useMemo(() => {
    if (visibleTicks.length < 2) return '';
    return visibleTicks
      .map((t, i) => {
        const x = padL + (i / Math.max(visibleTicks.length - 1, 1)) * plotW;
        const y = yPrice(t.price);
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [visibleTicks, plotW, priceBounds]);

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-lg overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
            {(
              [
                { id: 'CANDLE', label: 'Candles' },
                { id: 'OHLC_BAR', label: 'OHLC Bars' },
                { id: 'LINE', label: 'Tick Line' },
              ] as { id: ChartMode; label: string }[]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onChartModeChange(m.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  chartMode === m.id
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
            {INTERVAL_OPTIONS.map((opt) => (
              <button
                key={opt.sec}
                type="button"
                onClick={() => onIntervalChange(opt.sec)}
                className={`px-2 py-1 text-xs font-mono rounded whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  intervalSec === opt.sec
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active Hover / Latest Readout */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
          {chartMode === 'LINE' && activeTick ? (
            <>
              <span className="text-slate-200">{formatUtcTime(activeTick.exchangeTimestamp, true)} UTC</span>
              <span>Px {activeTick.price.toFixed(priceDecimals)}</span>
              <span>Qty {activeTick.quantity.toFixed(qtyDecimals)}</span>
              <span className={activeTick.aggressorSide === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}>
                {activeTick.aggressorSide} Taker
              </span>
              <span className="text-slate-500">{activeTick.dataSource}</span>
            </>
          ) : activeBar ? (
            <>
              <span className="text-slate-200">{formatUtcTime(activeBar.bucketStartMs, intervalSec < 60)} UTC</span>
              <span>O {activeBar.open.toFixed(priceDecimals)}</span>
              <span>H {activeBar.high.toFixed(priceDecimals)}</span>
              <span>L {activeBar.low.toFixed(priceDecimals)}</span>
              <span className="text-slate-100">C {activeBar.close.toFixed(priceDecimals)}</span>
              <span>V {activeBar.volume.toFixed(qtyDecimals)}</span>
              <span>{activeBar.tickCount} ticks</span>
              <span className={activeBar.isComplete ? 'text-slate-400' : 'text-amber-400'}>
                {activeBar.isComplete ? activeBar.source : 'LIVE (incomplete)'}
              </span>
            </>
          ) : (
            <span>Awaiting real trade ticks from {datasetKey}...</span>
          )}
        </div>
      </div>

      {/* Main Price Chart */}
      <div className="relative w-full">
        {chartMode === 'LINE' && visibleTicks.length === 0 ? (
          <div className="h-[290px] flex items-center justify-center text-sm text-slate-500">
            Waiting for actual trade events — no artificial prices generated.
          </div>
        ) : chartMode !== 'LINE' && visibleBars.length === 0 ? (
          <div className="h-[290px] flex items-center justify-center text-sm text-slate-500">
            Waiting for trade ticks to reconstruct {intervalSec}s OHLC bars...
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${width} ${mainH}`}
            className="w-full h-[260px] sm:h-[290px] block select-none"
            onMouseLeave={() => {
              setHoverIdx(null);
              setHoverTickIdx(null);
            }}
          >
            {/* Horizontal gridlines */}
            {gridTicks.map((g, i) => (
              <g key={i}>
                <line
                  x1={padL}
                  y1={g.y}
                  x2={width - padR}
                  y2={g.y}
                  stroke="#1e293b"
                  strokeWidth="1"
                />
                <text
                  x={width - padR + 6}
                  y={g.y + 4}
                  fill="#94a3b8"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {g.price.toFixed(priceDecimals)}
                </text>
              </g>
            ))}

            {/* Tick Line Mode */}
            {chartMode === 'LINE' && (
              <>
                <path
                  d={tickLinePath}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                />
                {visibleTicks.map((t, i) => {
                  const x = padL + (i / Math.max(visibleTicks.length - 1, 1)) * plotW;
                  const y = yPrice(t.price);
                  return (
                    <rect
                      key={t.tradeId}
                      x={x - 3}
                      y={padT}
                      width={6}
                      height={mainH - padT - padB}
                      fill="transparent"
                      onMouseEnter={() => setHoverTickIdx(i)}
                    />
                  );
                })}
                {hoverTickIdx !== null && visibleTicks[hoverTickIdx] && (
                  <g>
                    <line
                      x1={padL + (hoverTickIdx / Math.max(visibleTicks.length - 1, 1)) * plotW}
                      y1={padT}
                      x2={padL + (hoverTickIdx / Math.max(visibleTicks.length - 1, 1)) * plotW}
                      y2={mainH - padB}
                      stroke="#475569"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx={padL + (hoverTickIdx / Math.max(visibleTicks.length - 1, 1)) * plotW}
                      cy={yPrice(visibleTicks[hoverTickIdx].price)}
                      r="3.5"
                      fill="#22d3ee"
                    />
                  </g>
                )}
              </>
            )}

            {/* Candle / OHLC Bar Modes */}
            {chartMode !== 'LINE' &&
              visibleBars.map((b, i) => {
                const cx = padL + i * barStep + barStep / 2;
                const yO = yPrice(b.open);
                const yH = yPrice(b.high);
                const yL = yPrice(b.low);
                const yC = yPrice(b.close);
                const up = b.close >= b.open;
                const color = b.isComplete
                  ? up
                    ? '#10b981'
                    : '#f43f5e'
                  : up
                  ? '#34d399'
                  : '#fb7185';
                const bodyTop = Math.min(yO, yC);
                const bodyH = Math.max(1.5, Math.abs(yC - yO));

                return (
                  <g key={b.bucketStartMs}>
                    {/* Explicit gap marker when interval had zero observed trades */}
                    {gapIndices.has(i) && (
                      <line
                        x1={padL + i * barStep}
                        y1={padT}
                        x2={padL + i * barStep}
                        y2={mainH - padB}
                        stroke="#f59e0b"
                        strokeOpacity="0.45"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                    )}
                    {hoverIdx === i && (
                      <rect
                        x={padL + i * barStep}
                        y={padT}
                        width={barStep}
                        height={mainH - padT - padB}
                        fill="#334155"
                        fillOpacity="0.28"
                      />
                    )}
                    {chartMode === 'CANDLE' ? (
                      <>
                        <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={color} strokeWidth="1.2" />
                        <rect
                          x={cx - barW / 2}
                          y={bodyTop}
                          width={barW}
                          height={bodyH}
                          fill={b.isComplete ? color : 'none'}
                          stroke={color}
                          strokeWidth="1.2"
                          strokeDasharray={b.isComplete ? undefined : '2 1'}
                        />
                      </>
                    ) : (
                      <>
                        <line x1={cx} y1={yH} x2={cx} y2={yL} stroke={color} strokeWidth="1.5" />
                        <line x1={cx - barW / 2} y1={yO} x2={cx} y2={yO} stroke={color} strokeWidth="1.5" />
                        <line x1={cx} y1={yC} x2={cx + barW / 2} y2={yC} stroke={color} strokeWidth="1.5" />
                      </>
                    )}
                    <rect
                      x={padL + i * barStep}
                      y={padT}
                      width={barStep}
                      height={mainH - padT - padB}
                      fill="transparent"
                      onMouseEnter={() => setHoverIdx(i)}
                    />
                  </g>
                );
              })}

            {/* Time axis ticks */}
            {visibleBars.length > 0 &&
              chartMode !== 'LINE' &&
              [0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                const i = Math.min(visibleBars.length - 1, Math.round(frac * (visibleBars.length - 1)));
                const x = padL + i * barStep + barStep / 2;
                return (
                  <text
                    key={idx}
                    x={x}
                    y={mainH - 6}
                    textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                    fill="#64748b"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatUtcTime(visibleBars[i].bucketStartMs, intervalSec < 60)}
                  </text>
                );
              })}
            {visibleTicks.length > 1 &&
              chartMode === 'LINE' &&
              [0, 0.5, 1].map((frac, idx) => {
                const i = Math.min(visibleTicks.length - 1, Math.round(frac * (visibleTicks.length - 1)));
                const x = padL + (i / Math.max(visibleTicks.length - 1, 1)) * plotW;
                return (
                  <text
                    key={idx}
                    x={x}
                    y={mainH - 6}
                    textAnchor={idx === 0 ? 'start' : idx === 2 ? 'end' : 'middle'}
                    fill="#64748b"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {formatUtcTime(visibleTicks[i].exchangeTimestamp, true)}
                  </text>
                );
              })}
          </svg>
        )}
      </div>

      {/* Synchronized Sub-Panels: Volume, Order Flow, Volatility */}
      <div className="border-t border-slate-800 grid grid-cols-1 divide-y divide-slate-800/80">
        {/* Panel 1: Actual Traded Volume */}
        <div className="px-4 py-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
            <span>Traded Volume (actual sum of trade quantities — not order-book depth)</span>
            <span className="font-mono text-slate-300">
              Max: {maxVol > 1e-8 ? maxVol.toFixed(qtyDecimals) : '0'}
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${subH}`} className="w-full h-[64px] block">
            {visibleBars.map((b, i) => {
              const h = (b.volume / maxVol) * (subH - 10);
              const x = padL + i * barStep + (barStep - barW) / 2;
              return (
                <rect
                  key={b.bucketStartMs}
                  x={x}
                  y={subH - h - 2}
                  width={barW}
                  height={Math.max(1, h)}
                  fill={b.close >= b.open ? '#10b981' : '#f43f5e'}
                  fillOpacity={b.isComplete ? 0.65 : 0.35}
                />
              );
            })}
          </svg>
        </div>

        {/* Panel 2: Order Flow Aggressor Buy vs Sell */}
        <div className="px-4 py-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
            <span>Order Flow (Aggressive Buy taker above · Aggressive Sell taker below)</span>
            <span className="font-mono text-slate-300">
              {activeBar
                ? `Delta: ${activeBar.deltaVolume >= 0 ? '+' : ''}${activeBar.deltaVolume.toFixed(qtyDecimals)}`
                : 'Delta: —'}
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${subH}`} className="w-full h-[68px] block">
            <line x1={padL} y1={subH / 2} x2={width - padR} y2={subH / 2} stroke="#334155" strokeWidth="1" />
            {visibleBars.map((b, i) => {
              const halfH = subH / 2 - 4;
              const buyH = (b.buyVolume / maxFlow) * halfH;
              const sellH = (b.sellVolume / maxFlow) * halfH;
              const x = padL + i * barStep + (barStep - barW) / 2;
              return (
                <g key={b.bucketStartMs}>
                  <rect x={x} y={subH / 2 - buyH} width={barW} height={Math.max(0.5, buyH)} fill="#10b981" fillOpacity="0.8" />
                  <rect x={x} y={subH / 2} width={barW} height={Math.max(0.5, sellH)} fill="#f43f5e" fillOpacity="0.8" />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Panel 3: Realized Volatility (%) */}
        <div className="px-4 py-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
            <span>Realized Volatility (rolling log-return stddev, %)</span>
            <span className="font-mono text-slate-300">
              {activeBar && activeBar.realizedVolatilityPct !== null
                ? `${activeBar.realizedVolatilityPct.toFixed(4)}%`
                : 'Warming up'}
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${subH - 18}`} className="w-full h-[50px] block">
            {(() => {
              const pts = visibleBars
                .map((b, i) => ({ b, i }))
                .filter((x) => x.b.realizedVolatilityPct !== null);
              if (pts.length < 2) return null;
              const d = pts
                .map((p, idx) => {
                  const x = padL + p.i * barStep + barStep / 2;
                  const y = subH - 22 - ((p.b.realizedVolatilityPct || 0) / maxVolPct) * (subH - 30);
                  return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return <path d={d} fill="none" stroke="#f59e0b" strokeWidth="1.4" />;
            })()}
          </svg>
        </div>
      </div>

      {/* Footer integrity note */}
      <div className="px-4 py-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Source: {datasetKey} · Exchange event-time aggregation · {visibleBars.length} bars ·{' '}
          {gapIndices.size > 0 ? `${gapIndices.size} amber dashed gap(s) shown` : 'No gaps in visible window'}
        </span>
        <span>Dashed candles indicate incomplete live buckets</span>
      </div>
    </div>
  );
};
