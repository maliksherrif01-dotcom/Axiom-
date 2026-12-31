/**
 * Axiom Quant AI - Reconstructed TensorLOB Workstation
 * Interactive 3D Limit Order Book Tensor [T x 2L x 5] heatmap,
 * live L2/L3 Depth-of-Market (DOM) ladder scrubber, Micro-Price vs Mid-Price
 * divergence, VPIN toxicity, Kyle's Lambda impact, and 1-click strategy deployment.
 */

import React, { useState, useMemo } from 'react';
import { OHLCVBar, TradingStrategy } from '../types/quant';
import { reconstructTensorLOB, buildTensorLOBStrategy } from '../lib/tensorLob';
import {
  Layers,
  Activity,
  Terminal,
  Zap,
  ShieldAlert,
  ArrowRight,
  Download,
} from 'lucide-react';

interface TensorLOBViewerProps {
  symbol: string;
  bars: OHLCVBar[];
  onDeployStrategy: (strategy: TradingStrategy) => void;
}

export const TensorLOBViewer: React.FC<TensorLOBViewerProps> = ({
  symbol,
  bars,
  onDeployStrategy,
}) => {
  const [depthLevels, setDepthLevels] = useState<number>(10);
  const [windowBars, setWindowBars] = useState<number>(60);
  const [sweepSide, setSweepSide] = useState<'BUY' | 'SELL'>('BUY');
  const [sweepSize, setSweepSize] = useState<number>(50);

  const tensorLob = useMemo(
    () => reconstructTensorLOB(bars, symbol, depthLevels, windowBars),
    [bars, symbol, depthLevels, windowBars]
  );

  const [selectedSlice, setSelectedSlice] = useState<number>(Math.max(0, tensorLob.snapshots.length - 1));

  // Clamp selectedSlice if windowBars changes
  const safeSliceIdx = Math.min(selectedSlice, Math.max(0, tensorLob.snapshots.length - 1));
  const snapshot = tensorLob.snapshots[safeSliceIdx];

  const handleExportL2Csv = () => {
    if (!snapshot) return;
    const rows = [
      'side,level,price,volume,ofi',
      ...snapshot.asks.map((a, i) => `ASK,${i + 1},${a.price.toFixed(4)},${a.volume.toFixed(2)},${a.ofi.toFixed(4)}`),
      ...snapshot.bids.map((b, i) => `BID,${i + 1},${b.price.toFixed(4)},${b.volume.toFixed(2)},${b.ofi.toFixed(4)}`),
    ].join('\n');
    const blob = new Blob([rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `l2_orderbook_${symbol.toLowerCase()}_bar${safeSliceIdx}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Walk the reconstructed L2 ladder level-by-level to compute VWAP & slippage
  const sweepResult = useMemo(() => {
    if (!snapshot) return null;
    const ladder = sweepSide === 'BUY' ? snapshot.asks : snapshot.bids;
    let remaining = Math.max(0.1, sweepSize);
    let filled = 0;
    let notional = 0;
    let levelsConsumed = 0;
    for (const lvl of ladder) {
      if (remaining <= 0) break;
      const take = Math.min(remaining, Math.max(0.01, lvl.volume));
      notional += take * lvl.price;
      filled += take;
      remaining -= take;
      levelsConsumed += 1;
    }
    const vwap = filled > 0 ? notional / filled : snapshot.midPrice;
    const impactBps =
      snapshot.midPrice > 0
        ? (Math.abs(vwap - snapshot.midPrice) / snapshot.midPrice) * 10000
        : 0;
    return {
      vwap,
      filled,
      unfilled: Math.max(0, remaining),
      levelsConsumed,
      impactBps,
    };
  }, [snapshot, sweepSide, sweepSize]);

  const handleExportTensorJSON = () => {
    const payload = {
      symbol: tensorLob.symbol,
      shape: tensorLob.tensorShape,
      channels: tensorLob.channels,
      summary: tensorLob.summary,
      latestSnapshot: snapshot,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tensorlob_${symbol.toLowerCase()}_${tensorLob.tensorShape.join('x')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTensorLobPython = () => {
    if (!snapshot) return;
    const pyScript = `"""
Axiom Quant AI - Reconstructed TensorLOB & L2 Order Book Scalping Engine
Symbol: ${symbol} | Depth Levels: L=${depthLevels} (2L=${depthLevels * 2}) | Window: T=${windowBars}
Tensor Shape: [${tensorLob.tensorShape.join(', ')}]
Channels: ${tensorLob.channels.join(', ')}

Self-contained Python script reconstructing a 3D Limit Order Book Tensor [T x 2L x 5],
computing Micro-Price, level-wise Order Flow Imbalance (OFI), VPIN toxicity,
Kyle's Lambda price impact, and L2 market-order sweep VWAP/slippage.
"""

import numpy as np
import pandas as pd

SYMBOL = "${symbol}"
DEPTH_LEVELS = ${depthLevels}
WINDOW_BARS = ${windowBars}


def reconstruct_l2_snapshot(mid_price: float, spread: float, volume: float, imbalance: float, levels: int = DEPTH_LEVELS):
    """Reconstruct synthetic L2 Bid/Ask ladder from bar microstructure."""
    tick = max(spread * 0.25, mid_price * 1e-5)
    bids, asks = [], []
    for lvl in range(1, levels + 1):
        decay = np.exp(-0.28 * (lvl - 1))
        bid_px = mid_price - (spread * 0.5) - (lvl - 1) * tick
        ask_px = mid_price + (spread * 0.5) + (lvl - 1) * tick
        bid_vol = max(0.01, (volume / (2.0 * levels)) * decay * (1.0 + 0.35 * imbalance))
        ask_vol = max(0.01, (volume / (2.0 * levels)) * decay * (1.0 - 0.35 * imbalance))
        bids.append({"level": lvl, "price": bid_px, "volume": bid_vol})
        asks.append({"level": lvl, "price": ask_px, "volume": ask_vol})
    return bids, asks


def build_tensor_lob(df: pd.DataFrame, levels: int = DEPTH_LEVELS) -> np.ndarray:
    """
    Build 3D TensorLOB array of shape [T, 2*L, 5].
    Channels: [price_offset_bps, volume, ofi, queue_depletion, liquidity_pressure]
    """
    closes = df["close"].values
    opens = df["open"].values
    highs = df["high"].values
    lows = df["low"].values
    vols = df["volume"].values
    n = len(df)
    tensor = np.zeros((n, 2 * levels, 5), dtype=np.float64)

    for t in range(n):
        mid = closes[t]
        bar_range = max(highs[t] - lows[t], mid * 1e-4)
        spread = bar_range * 0.08
        imbalance = np.clip((closes[t] - opens[t]) / bar_range, -1.0, 1.0)
        bids, asks = reconstruct_l2_snapshot(mid, spread, vols[t], imbalance, levels)

        for i, b in enumerate(bids):
            offset_bps = ((b["price"] - mid) / mid) * 1e4
            ofi = b["volume"] * imbalance
            depletion = max(0.0, -imbalance) * (1.0 / (i + 1))
            pressure = b["volume"] / (vols[t] + 1e-9)
            tensor[t, i] = [offset_bps, b["volume"], ofi, depletion, pressure]

        for i, a in enumerate(asks):
            offset_bps = ((a["price"] - mid) / mid) * 1e4
            ofi = -a["volume"] * imbalance
            depletion = max(0.0, imbalance) * (1.0 / (i + 1))
            pressure = a["volume"] / (vols[t] + 1e-9)
            tensor[t, levels + i] = [offset_bps, a["volume"], ofi, depletion, pressure]

    return tensor


def simulate_l2_sweep(ladder: list, order_size: float, mid_price: float) -> dict:
    """Walk the L2 ladder level-by-level to compute execution VWAP and impact (bps)."""
    remaining = max(0.01, order_size)
    filled, notional, levels_hit = 0.0, 0.0, 0
    for lvl in ladder:
        if remaining <= 0:
            break
        take = min(remaining, lvl["volume"])
        notional += take * lvl["price"]
        filled += take
        remaining -= take
        levels_hit += 1
    vwap = notional / filled if filled > 0 else mid_price
    impact_bps = (abs(vwap - mid_price) / mid_price) * 1e4 if mid_price > 0 else 0.0
    return {"vwap": vwap, "filled": filled, "unfilled": max(0.0, remaining), "levels_hit": levels_hit, "impact_bps": impact_bps}


def generate_tensorlob_signals(df: pd.DataFrame) -> pd.DataFrame:
    """Generate scalping signals from Top-of-Book OFI & Micro-Price divergence."""
    tensor = build_tensor_lob(df, DEPTH_LEVELS)
    net_ofi = tensor[:, :, 2].sum(axis=1)
    ofi_z = (net_ofi - pd.Series(net_ofi).rolling(20, min_periods=5).mean()) / (
        pd.Series(net_ofi).rolling(20, min_periods=5).std().replace(0, np.nan)
    )
    out = df.copy()
    out["net_ofi"] = net_ofi
    out["ofi_zscore"] = ofi_z.fillna(0.0)
    out["signal"] = np.where(out["ofi_zscore"] > 1.25, 1, np.where(out["ofi_zscore"] < -1.25, -1, 0))
    return out


if __name__ == "__main__":
    np.random.seed(42)
    base_px = ${snapshot.midPrice.toFixed(4)}
    n_bars = 200
    rets = np.random.normal(0, 0.0006, n_bars)
    close = base_px * np.cumprod(1 + rets)
    sample = pd.DataFrame({
        "open": np.roll(close, 1),
        "high": close * (1 + np.abs(np.random.normal(0, 0.0004, n_bars))),
        "low": close * (1 - np.abs(np.random.normal(0, 0.0004, n_bars))),
        "close": close,
        "volume": np.random.uniform(500, 3500, n_bars),
    })
    sample.iloc[0, sample.columns.get_loc("open")] = base_px
    res = generate_tensorlob_signals(sample)
    print(f"[{SYMBOL}] TensorLOB ready | Shape: ({len(sample)}, {DEPTH_LEVELS * 2}, 5) | Signals: {(res['signal'] != 0).sum()}")
    print(res[["close", "net_ofi", "ofi_zscore", "signal"]].tail(5))
`;
    const blob = new Blob([pyScript], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tensorlob_orderbook_${symbol.toLowerCase()}.py`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!snapshot) {
    return (
      <div className="p-8 text-center text-slate-400 text-sm">
        Insufficient market bars to reconstruct TensorLOB.
      </div>
    );
  }

  const maxLadderVol = Math.max(
    1,
    ...snapshot.bids.map((b) => b.volume),
    ...snapshot.asks.map((a) => a.volume)
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Controls */}
      <div className="p-5 rounded-xl bg-slate-900/60 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Layers className="w-4 h-4 text-cyan-400" />
              <h2 className="text-lg font-bold text-white tracking-tight">
                Reconstructed TensorLOB — 3D Limit Order Book Engine
              </h2>
              <span className="text-xs font-mono text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 rounded">
                Tensor [{tensorLob.tensorShape.join(' × ')}]
              </span>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              Reconstructs a 3D Limit Order Book Tensor (<code className="text-cyan-300">T × 2L × 5</code>) encoding price offset, resting depth volume, level-wise Order Flow Imbalance (OFI), queue depletion, and liquidity pressure across {depthLevels} Bid &amp; {depthLevels} Ask levels.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={depthLevels}
              onChange={(e) => setDepthLevels(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 text-xs font-mono text-white rounded-lg px-2.5 py-2"
            >
              <option value={5}>Depth: L=5 (10 Levels)</option>
              <option value={10}>Depth: L=10 (20 Levels)</option>
              <option value={15}>Depth: L=15 (30 Levels)</option>
            </select>

            <select
              value={windowBars}
              onChange={(e) => {
                const next = Number(e.target.value);
                setWindowBars(next);
                setSelectedSlice(next - 1);
              }}
              className="bg-slate-950 border border-slate-700 text-xs font-mono text-white rounded-lg px-2.5 py-2"
            >
              <option value={30}>Window: T=30 Bars</option>
              <option value={60}>Window: T=60 Bars</option>
              <option value={90}>Window: T=90 Bars</option>
            </select>

            <button
              onClick={handleExportTensorJSON}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-cyan-400" />
              <span>Export Tensor</span>
            </button>

            <button
              onClick={handleExportL2Csv}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Export L2 CSV</span>
            </button>

            <button
              onClick={handleDownloadTensorLobPython}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-amber-400" />
              <span>Download Python (.py)</span>
            </button>

            <button
              onClick={() => onDeployStrategy(buildTensorLOBStrategy(symbol, tensorLob))}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 text-slate-950 rounded-lg transition-colors cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>Deploy TensorLOB Strategy</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* L2 Market-Order Sweep & Slippage Simulator */}
        {sweepResult && (
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs font-mono">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400 uppercase text-[10px]">L2 Sweep Simulator:</span>
              <select
                value={sweepSide}
                onChange={(e) => setSweepSide(e.target.value as 'BUY' | 'SELL')}
                className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-cyan-300"
              >
                <option value="BUY">BUY (Sweep Asks)</option>
                <option value="SELL">SELL (Sweep Bids)</option>
              </select>
              <input
                type="number"
                min={1}
                step={10}
                value={sweepSize}
                onChange={(e) => setSweepSize(Math.max(1, Number(e.target.value) || 1))}
                className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
              />
              <span className="text-slate-500 text-[10px]">units</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px]">
              <span>
                VWAP Fill: <strong className="text-white">{sweepResult.vwap.toFixed(4)}</strong>
              </span>
              <span>
                Levels Walked: <strong className="text-cyan-300">{sweepResult.levelsConsumed}/{depthLevels}</strong>
              </span>
              <span>
                Est. Slippage:{' '}
                <strong className={sweepResult.impactBps > 15 ? 'text-rose-400' : 'text-emerald-400'}>
                  {sweepResult.impactBps.toFixed(2)} bps
                </strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Microstructure KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 font-mono">
        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Mid / Micro-Price</div>
          <div className="mt-1 text-base font-bold text-white tabular-nums">
            ${snapshot.midPrice.toFixed(2)}
            <span className="text-xs text-cyan-400 ml-1.5">(${snapshot.microPrice.toFixed(2)})</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
            Edge: {snapshot.microPriceEdgeBps >= 0 ? '+' : ''}{snapshot.microPriceEdgeBps.toFixed(2)} bps
          </div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Aggregate OFI</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              snapshot.aggregateOFI >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {snapshot.aggregateOFI >= 0 ? '+' : ''}{(snapshot.aggregateOFI * 100).toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Depth-weighted flow</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Quoted Spread</div>
          <div className="mt-1 text-xl font-bold text-amber-400 tabular-nums">
            {snapshot.spreadBps.toFixed(2)} bps
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Avg: {tensorLob.summary.avgSpreadBps} bps</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">VPIN Toxicity</div>
          <div
            className={`mt-1 text-xl font-bold tabular-nums ${
              snapshot.vpinToxicity > 0.65 ? 'text-rose-400' : 'text-cyan-400'
            }`}
          >
            {(snapshot.vpinToxicity * 100).toFixed(1)}%
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Informed flow risk</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">Kyle&apos;s Lambda</div>
          <div className="mt-1 text-xl font-bold text-purple-400 tabular-nums">
            {snapshot.kylesLambda.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">bps / $1M impact</div>
        </div>

        <div className="p-3.5 rounded-lg bg-slate-900/40 border border-slate-800">
          <div className="text-[10px] text-slate-400 uppercase">LOB Regime</div>
          <div className="mt-1 text-xs font-bold text-white uppercase tracking-tight">
            {tensorLob.summary.dominantRegime.replace(/_/g, ' ')}
          </div>
          <div className="text-[10px] text-slate-500 mt-1">Slice: {snapshot.date}</div>
        </div>
      </div>

      {/* Main Split: Temporal TensorLOB Heatmap (Left) + Depth Ladder DOM (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 2D Temporal Heatmap Slice of the 3D Tensor */}
        <div className="lg:col-span-8 p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">
                Temporal Liquidity Tensor Heatmap ({symbol} · T={tensorLob.snapshots.length} × 2L={depthLevels * 2})
              </h3>
              <p className="text-xs text-slate-400">
                Click any column or drag the time scrubber to inspect the full L2/L3 order book snapshot at time <span className="font-mono text-cyan-400">t={safeSliceIdx}</span> ({snapshot.date}).
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-mono">
              <span className="flex items-center gap-1.5 text-rose-400">
                <span className="w-2.5 h-2.5 bg-rose-500/70 rounded-sm inline-block" />
                Ask Depth
              </span>
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="w-2.5 h-2.5 bg-emerald-500/70 rounded-sm inline-block" />
                Bid Depth
              </span>
            </div>
          </div>

          {/* Interactive SVG Heatmap */}
          <div className="w-full h-80 bg-slate-950 rounded-lg border border-slate-800 overflow-hidden relative">
            <svg className="w-full h-full" viewBox={`0 0 ${tensorLob.snapshots.length * 10} ${depthLevels * 2 * 10}`} preserveAspectRatio="none">
              {tensorLob.snapshots.map((snap, tIdx) => {
                const x = tIdx * 10;
                return (
                  <g
                    key={tIdx}
                    className="cursor-pointer"
                    onClick={() => setSelectedSlice(tIdx)}
                  >
                    {/* Ask Levels (Top half: deepest ask at y=0 down to best ask at middle) */}
                    {snap.asks.map((ask, lIdx) => {
                      const row = depthLevels - 1 - lIdx;
                      const alpha = Math.max(0.08, Math.min(0.95, ask.intensity));
                      return (
                        <rect
                          key={`a-${lIdx}`}
                          x={x}
                          y={row * 10}
                          width={9.4}
                          height={9.2}
                          fill={`rgba(244, 63, 94, ${alpha})`}
                        />
                      );
                    })}

                    {/* Bid Levels (Bottom half: best bid at middle down to deepest bid) */}
                    {snap.bids.map((bid, lIdx) => {
                      const row = depthLevels + lIdx;
                      const alpha = Math.max(0.08, Math.min(0.95, bid.intensity));
                      return (
                        <rect
                          key={`b-${lIdx}`}
                          x={x}
                          y={row * 10}
                          width={9.4}
                          height={9.2}
                          fill={`rgba(16, 185, 129, ${alpha})`}
                        />
                      );
                    })}

                    {/* Selected Time-Slice Highlight Cursor */}
                    {tIdx === safeSliceIdx && (
                      <rect
                        x={x}
                        y={0}
                        width={9.4}
                        height={depthLevels * 2 * 10}
                        fill="none"
                        stroke="#22d3ee"
                        strokeWidth={1.6}
                      />
                    )}
                  </g>
                );
              })}

              {/* Mid-Price Divider Line */}
              <line
                x1={0}
                y1={depthLevels * 10}
                x2={tensorLob.snapshots.length * 10}
                y2={depthLevels * 10}
                stroke="#f8fafc"
                strokeWidth={1}
                strokeDasharray="3 3"
                strokeOpacity={0.7}
              />
            </svg>
          </div>

          {/* Time Scrubber */}
          <div className="flex items-center gap-3 text-xs font-mono">
            <span className="text-slate-400 shrink-0">Time Slice t:</span>
            <input
              type="range"
              min={0}
              max={Math.max(0, tensorLob.snapshots.length - 1)}
              value={safeSliceIdx}
              onChange={(e) => setSelectedSlice(Number(e.target.value))}
              className="w-full accent-cyan-400 cursor-pointer"
            />
            <span className="text-cyan-400 font-bold shrink-0 tabular-nums">
              {snapshot.date} ({safeSliceIdx + 1}/{tensorLob.snapshots.length})
            </span>
          </div>
        </div>

        {/* Right: Reconstructed L2/L3 Depth Ladder (DOM) at Time Slice t */}
        <div className="lg:col-span-4 p-4 rounded-xl bg-slate-900/50 border border-slate-800 space-y-3 font-mono">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              Order Book Snapshot (DOM)
            </span>
            <span className="text-[11px] text-slate-400">{snapshot.date}</span>
          </div>

          <div className="grid grid-cols-4 text-[10px] text-slate-500 uppercase px-1">
            <span>Price</span>
            <span className="text-right">Offset</span>
            <span className="text-right">Size</span>
            <span className="text-right">Cumul.</span>
          </div>

          {/* Ask Ladder (Deepest -> Best Ask) */}
          <div className="space-y-0.5">
            {[...snapshot.asks].reverse().map((ask) => {
              const barPct = (ask.volume / maxLadderVol) * 100;
              return (
                <div
                  key={`ask-${ask.level}`}
                  className="relative grid grid-cols-4 items-center text-[11px] px-1.5 py-0.5 rounded overflow-hidden"
                >
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-rose-500/15"
                    style={{ width: `${barPct}%` }}
                  />
                  <span className="text-rose-400 font-semibold relative z-10 tabular-nums">
                    ${ask.price.toFixed(2)}
                  </span>
                  <span className="text-right text-slate-500 relative z-10 tabular-nums">
                    +{ask.priceOffsetBps}
                  </span>
                  <span className="text-right text-slate-200 relative z-10 tabular-nums">
                    {ask.volume.toLocaleString()}
                  </span>
                  <span className="text-right text-slate-400 relative z-10 tabular-nums">
                    {(ask.cumulativeVolume / 1000).toFixed(1)}k
                  </span>
                </div>
              );
            })}
          </div>

          {/* Spread / Mid-Price Divider */}
          <div className="py-1.5 px-2 rounded bg-slate-950 border border-slate-800 flex items-center justify-between text-[11px]">
            <span className="text-white font-bold tabular-nums">MID ${snapshot.midPrice.toFixed(2)}</span>
            <span className="text-amber-400 tabular-nums">SPREAD {snapshot.spreadBps.toFixed(2)} bps</span>
          </div>

          {/* Bid Ladder (Best Bid -> Deepest) */}
          <div className="space-y-0.5">
            {snapshot.bids.map((bid) => {
              const barPct = (bid.volume / maxLadderVol) * 100;
              return (
                <div
                  key={`bid-${bid.level}`}
                  className="relative grid grid-cols-4 items-center text-[11px] px-1.5 py-0.5 rounded overflow-hidden"
                >
                  <div
                    className="absolute right-0 top-0 bottom-0 bg-emerald-500/15"
                    style={{ width: `${barPct}%` }}
                  />
                  <span className="text-emerald-400 font-semibold relative z-10 tabular-nums">
                    ${bid.price.toFixed(2)}
                  </span>
                  <span className="text-right text-slate-500 relative z-10 tabular-nums">
                    {bid.priceOffsetBps}
                  </span>
                  <span className="text-right text-slate-200 relative z-10 tabular-nums">
                    {bid.volume.toLocaleString()}
                  </span>
                  <span className="text-right text-slate-400 relative z-10 tabular-nums">
                    {(bid.cumulativeVolume / 1000).toFixed(1)}k
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom: Tensor Channel Specification */}
      <div className="p-4 rounded-xl bg-slate-900/40 border border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
        <div className="flex items-center gap-2 text-slate-300">
          <Activity className="w-4 h-4 text-cyan-400" />
          <span className="font-bold text-white">Tensor Channels (F=5):</span>
          <span className="text-cyan-300">{tensorLob.channels.join(' · ')}</span>
        </div>
        <div className="text-slate-400">
          Avg VPIN: <strong className="text-white">{(tensorLob.summary.avgVpin * 100).toFixed(1)}%</strong> · Avg OFI:{' '}
          <strong className={tensorLob.summary.avgOFI >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {(tensorLob.summary.avgOFI * 100).toFixed(1)}%
          </strong>
        </div>
      </div>
    </div>
  );
};
