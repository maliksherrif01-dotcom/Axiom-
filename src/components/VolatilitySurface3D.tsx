/**
 * Axiom Quant AI - Interactive 3D Implied Volatility Surface & Heatmap (d3-3d)
 * Uses d3-3d gridPlanes3D projection to visualize implied volatility across
 * Strike (Moneyness) and Expiration (Tenor) for VIX & Synthetic Indices.
 */

import React, { useMemo, useState } from 'react';
import { gridPlanes3D } from 'd3-3d';
import { HMMRegimeState } from '../lib/hmmRegimeClassifier';
import { Layers, RotateCw } from 'lucide-react';

interface VolatilitySurface3DProps {
  symbol: string;
  spotPrice: number;
  baseVolPct: number;
  regime: HMMRegimeState;
}

const MONEYNESS_LEVELS = [0.85, 0.9, 0.95, 1.0, 1.05, 1.1, 1.15];
const EXPIRATIONS_DAYS = [7, 14, 30, 60, 90, 180];

function ivToColor(iv: number, minIv: number, maxIv: number): string {
  const t = Math.max(0, Math.min(1, (iv - minIv) / Math.max(1e-6, maxIv - minIv)));
  if (t < 0.33) {
    const k = t / 0.33;
    const r = Math.round(6 + k * (16 - 6));
    const g = Math.round(182 + k * (185 - 182));
    const b = Math.round(212 + k * (129 - 212));
    return `rgb(${r}, ${g}, ${b})`;
  }
  if (t < 0.66) {
    const k = (t - 0.33) / 0.33;
    const r = Math.round(16 + k * (245 - 16));
    const g = Math.round(185 + k * (158 - 185));
    const b = Math.round(129 + k * (11 - 129));
    return `rgb(${r}, ${g}, ${b})`;
  }
  const k = (t - 0.66) / 0.34;
  const r = Math.round(245 + k * (244 - 245));
  const g = Math.round(158 + k * (63 - 158));
  const b = Math.round(11 + k * (94 - 11));
  return `rgb(${r}, ${g}, ${b})`;
}

export const VolatilitySurface3D: React.FC<VolatilitySurface3DProps> = ({
  symbol,
  spotPrice,
  baseVolPct,
  regime,
}) => {
  const [yawDeg, setYawDeg] = useState<number>(38);
  const [pitchDeg, setPitchDeg] = useState<number>(26);
  const [hoveredCell, setHoveredCell] = useState<{
    strike: number;
    moneyness: number;
    expiry: number;
    iv: number;
  } | null>(null);

  const surface = useMemo(() => {
    const atmBase = Math.max(8, baseVolPct || 20);
    const skewFactor =
      regime === 'BEARISH'
        ? 0.42
        : regime === 'HIGH_VOLATILITY'
        ? 0.55
        : regime === 'SIDEWAYS'
        ? 0.18
        : 0.24;
    const termSlope = regime === 'HIGH_VOLATILITY' || regime === 'BEARISH' ? -0.18 : 0.14;

    const grid: number[][] = EXPIRATIONS_DAYS.map((days) => {
      const tYears = days / 365;
      const termAdj = 1 + termSlope * (Math.sqrt(tYears) - Math.sqrt(30 / 365));
      return MONEYNESS_LEVELS.map((m) => {
        const logM = Math.log(m);
        const smile =
          1 - skewFactor * logM + 1.85 * logM * logM * (1 / Math.pow(tYears + 0.08, 0.22));
        return Number(Math.max(5, atmBase * termAdj * smile).toFixed(1));
      });
    });

    const flat = grid.flat();
    const minIv = Math.min(...flat);
    const maxIv = Math.max(...flat);
    return { grid, minIv, maxIv };
  }, [baseVolPct, regime]);

  // Project 3D grid planes using d3-3d
  const projectedPlanes = useMemo(() => {
    const rows = EXPIRATIONS_DAYS.length;
    const cols = MONEYNESS_LEVELS.length;
    const points: { x: number; y: number; z: number; iv: number; strike: number; moneyness: number; expiry: number }[] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const iv = surface.grid[r][c];
        const normIv = (iv - surface.minIv) / Math.max(1e-6, surface.maxIv - surface.minIv);
        points.push({
          x: (c - (cols - 1) / 2) * 1.4,
          y: -normIv * 3.8 + 1.4, // d3-3d Y axis points downward
          z: (r - (rows - 1) / 2) * 1.5,
          iv,
          strike: Number((spotPrice * MONEYNESS_LEVELS[c]).toFixed(2)),
          moneyness: Math.round(MONEYNESS_LEVELS[c] * 100),
          expiry: EXPIRATIONS_DAYS[r],
        });
      }
    }

    const surface3d = gridPlanes3D()
      .rows(cols)
      .origin({ x: 260, y: 145 })
      .rotateY((yawDeg * Math.PI) / 180)
      .rotateX((-pitchDeg * Math.PI) / 180)
      .scale(26);

    const planes: any[] = surface3d.data(points);
    const draw = surface3d.draw;

    return planes
      .map((plane, idx) => {
        const avgIv =
          plane.reduce((s: number, pt: any) => s + (pt.iv ?? surface.minIv), 0) /
          Math.max(1, plane.length);
        const refPt = plane[0] || {};
        return {
          key: `plane-${idx}`,
          d: draw(plane) as string,
          color: ivToColor(avgIv, surface.minIv, surface.maxIv),
          avgIv: Number(avgIv.toFixed(1)),
          strike: refPt.strike ?? spotPrice,
          moneyness: refPt.moneyness ?? 100,
          expiry: refPt.expiry ?? 30,
          centroidZ: plane.centroid?.z ?? 0,
        };
      })
      .sort((a, b) => b.centroidZ - a.centroidZ);
  }, [surface, yawDeg, pitchDeg, spotPrice]);

  return (
    <div className="p-5 rounded-xl bg-slate-900/50 border border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-cyan-400" />
          <span className="text-xs font-bold uppercase tracking-wider text-white font-mono">
            3D Implied Volatility Surface (d3-3d · {symbol} · {regime.replace('_', ' ')})
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[10px] font-mono text-slate-400">
          <label className="flex items-center gap-1.5">
            <RotateCw className="w-3 h-3 text-cyan-400" />
            <span>Yaw {yawDeg}°</span>
            <input
              type="range"
              min="-75"
              max="75"
              value={yawDeg}
              onChange={(e) => setYawDeg(Number(e.target.value))}
              className="w-16 accent-cyan-400"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span>Tilt {pitchDeg}°</span>
            <input
              type="range"
              min="5"
              max="65"
              value={pitchDeg}
              onChange={(e) => setPitchDeg(Number(e.target.value))}
              className="w-16 accent-cyan-400"
            />
          </label>
          <span>
            IV Range:{' '}
            <strong className="text-cyan-300">{surface.minIv.toFixed(1)}%</strong> –{' '}
            <strong className="text-rose-400">{surface.maxIv.toFixed(1)}%</strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        {/* Left: d3-3d Projected Surface Mesh */}
        <div className="lg:col-span-6 bg-slate-950/70 border border-slate-800 rounded-lg p-3 relative">
          <svg viewBox="0 0 520 270" className="w-full h-64 font-mono">
            {projectedPlanes.map((p) => (
              <path
                key={p.key}
                d={p.d}
                fill={p.color}
                fillOpacity="0.86"
                stroke="#020617"
                strokeWidth="0.9"
                className="cursor-pointer transition-opacity hover:opacity-100"
                onMouseEnter={() =>
                  setHoveredCell({
                    strike: p.strike,
                    moneyness: p.moneyness,
                    expiry: p.expiry,
                    iv: p.avgIv,
                  })
                }
              >
                <title>{`Strike $${p.strike} (${p.moneyness}% ATM) | ${p.expiry}D Expiry | IV: ${p.avgIv}%`}</title>
              </path>
            ))}

            <text x="16" y="254" fill="#94a3b8" fontSize="9">
              ← Strike Moneyness (85% – 115%)
            </text>
            <text x="365" y="254" fill="#94a3b8" fontSize="9">
              Expiration (7D – 180D) →
            </text>
          </svg>

          {hoveredCell && (
            <div className="absolute top-3 left-3 px-2.5 py-1.5 rounded bg-slate-900/95 border border-cyan-500/40 text-[10px] font-mono text-slate-200 tabular-nums">
              Strike <strong className="text-white">${hoveredCell.strike}</strong> ({hoveredCell.moneyness}%) ·{' '}
              <strong className="text-cyan-300">{hoveredCell.expiry}D</strong> · IV:{' '}
              <strong className="text-amber-400">{hoveredCell.iv}%</strong>
            </div>
          )}
        </div>

        {/* Right: 2D Strike × Expiration IV Heatmap Matrix */}
        <div className="lg:col-span-6 overflow-x-auto">
          <table className="w-full text-[11px] font-mono tabular-nums">
            <thead>
              <tr className="text-[10px] text-slate-400 border-b border-slate-800">
                <th className="py-1.5 text-left">Exp \ Strike</th>
                {MONEYNESS_LEVELS.map((m) => (
                  <th key={m} className="py-1.5 text-center">
                    {Math.round(m * 100)}%
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {EXPIRATIONS_DAYS.map((days, rIdx) => (
                <tr key={days}>
                  <td className="py-1.5 font-bold text-slate-300">{days}D</td>
                  {surface.grid[rIdx].map((iv, cIdx) => {
                    const bg = ivToColor(iv, surface.minIv, surface.maxIv);
                    return (
                      <td key={cIdx} className="py-1 px-0.5 text-center">
                        <span
                          className="inline-block w-full py-1 rounded text-[10px] font-bold text-slate-950"
                          style={{ backgroundColor: bg }}
                        >
                          {iv.toFixed(1)}%
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
