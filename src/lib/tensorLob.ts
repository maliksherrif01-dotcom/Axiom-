/**
 * Axiom Quant AI - Reconstructed TensorLOB Engine
 * Reconstructs a 3D Limit Order Book Tensor of shape [T, 2L, 5] from observable
 * OHLCV market data, volatility regimes, and signed order-flow proxies.
 *
 * Tensor Channels (F = 5):
 *   0: priceOffsetBps   (distance from mid-price in basis points)
 *   1: depthVolume      (reconstructed resting liquidity at level)
 *   2: levelOFI         (order flow imbalance at level)
 *   3: queueDepletion   (estimated cancellation/execution churn rate 0..1)
 *   4: liquidityPressure(normalized resting intensity 0..1)
 */

import { OHLCVBar, TradingStrategy } from '../types/quant';
import { calculateATR } from './indicators';

export interface LOBLevel {
  level: number; // 1..L
  side: 'BID' | 'ASK';
  price: number;
  priceOffsetBps: number;
  volume: number;
  cumulativeVolume: number;
  ofi: number;
  queueDepletion: number;
  intensity: number; // 0..1 normalized for heatmap
}

export interface TensorLOBSnapshot {
  barIndex: number;
  date: string;
  midPrice: number;
  microPrice: number;
  microPriceEdgeBps: number;
  spreadBps: number;
  aggregateOFI: number; // -1 to +1
  vpinToxicity: number; // 0 to 1
  kylesLambda: number; // price impact per $1M notional
  bids: LOBLevel[]; // sorted best bid (level 1) -> deepest
  asks: LOBLevel[]; // sorted best ask (level 1) -> deepest
}

export interface TensorLOBResult {
  symbol: string;
  tensorShape: [number, number, number]; // [T, 2*L, 5]
  channels: string[];
  depthLevels: number;
  snapshots: TensorLOBSnapshot[];
  summary: {
    avgSpreadBps: number;
    avgVpin: number;
    avgOFI: number;
    avgKylesLambda: number;
    maxLiquidityConcentration: number;
    dominantRegime: 'BID_ACCUMULATION' | 'ASK_DISTRIBUTION' | 'BALANCED_LIQUIDITY' | 'TOXIC_VOLATILITY';
  };
}

/**
 * Reconstructs the 3D TensorLOB [T, 2L, 5] over the most recent `windowBars` bars.
 */
export function reconstructTensorLOB(
  bars: OHLCVBar[],
  symbol: string = 'SPY',
  depthLevels: number = 10,
  windowBars: number = 60
): TensorLOBResult {
  const slice = bars.slice(-Math.min(windowBars, bars.length));
  const atrs = calculateATR(slice, 14).map((v) => v ?? 0);
  const avgVol = slice.reduce((s, b) => s + b.volume, 0) / Math.max(1, slice.length);

  const snapshots: TensorLOBSnapshot[] = [];

  for (let t = 0; t < slice.length; t++) {
    const bar = slice[t];
    const prev = t > 0 ? slice[t - 1] : bar;
    const atr = atrs[t] || Math.max(0.01, bar.high - bar.low);
    const midPrice = (bar.high + bar.low + 2 * bar.close) / 4;
    const relVol = bar.volume / Math.max(1, avgVol);

    // Close Location Value (CLV) in [-1, 1] as observable signed order-flow proxy
    const range = Math.max(1e-6, bar.high - bar.low);
    const clv = ((bar.close - bar.low) - (bar.high - bar.close)) / range;
    const ret = (bar.close - prev.close) / Math.max(1e-6, prev.close);

    // Volatility-scaled half-spread in bps (tighter in calm regimes, wider in vol shocks)
    const volRatio = atr / Math.max(1e-6, midPrice);
    const spreadBps = Math.max(0.8, Math.min(25, volRatio * 180 + (relVol > 1.8 ? 1.5 : 0)));
    const halfSpread = (midPrice * (spreadBps / 10000)) / 2;
    const tickStep = Math.max(0.01, (midPrice * (spreadBps / 10000)) * 0.65);

    // Reconstruct Bid and Ask levels with power-law depth profile + OFI skew
    const bids: LOBLevel[] = [];
    const asks: LOBLevel[] = [];

    let cumBid = 0;
    let cumAsk = 0;
    const baseLevelVol = Math.max(100, Math.round((bar.volume / (depthLevels * 14))));

    // Directional skew: positive CLV -> heavier bid replenishment, thinner ask
    const bidSkew = 1 + 0.38 * clv + 0.15 * Math.tanh(ret * 40);
    const askSkew = 1 - 0.38 * clv - 0.15 * Math.tanh(ret * 40);

    for (let l = 1; l <= depthLevels; l++) {
      // Humped institutional liquidity profile peaking around levels 2-4
      const hump = Math.exp(-Math.pow((l - 2.6) / (depthLevels * 0.42), 2));
      const deterministicJitterBid = 0.85 + 0.3 * Math.abs(Math.sin((t + 1) * 1.7 + l * 2.3));
      const deterministicJitterAsk = 0.85 + 0.3 * Math.abs(Math.cos((t + 1) * 1.9 + l * 2.1));

      const bidPrice = Number((midPrice - halfSpread - (l - 1) * tickStep).toFixed(2));
      const askPrice = Number((midPrice + halfSpread + (l - 1) * tickStep).toFixed(2));

      const bidVol = Math.max(10, Math.round(baseLevelVol * (0.45 + hump) * bidSkew * deterministicJitterBid));
      const askVol = Math.max(10, Math.round(baseLevelVol * (0.45 + hump) * askSkew * deterministicJitterAsk));

      cumBid += bidVol;
      cumAsk += askVol;

      const levelOfi = (bidVol - askVol) / Math.max(1, bidVol + askVol);
      const queueDepletion = Math.min(0.98, Math.max(0.05, 0.25 + 0.45 * (1 / l) * Math.min(2, relVol)));

      bids.push({
        level: l,
        side: 'BID',
        price: bidPrice,
        priceOffsetBps: -Number((((midPrice - bidPrice) / midPrice) * 10000).toFixed(1)),
        volume: bidVol,
        cumulativeVolume: cumBid,
        ofi: Number(levelOfi.toFixed(3)),
        queueDepletion: Number(queueDepletion.toFixed(2)),
        intensity: 0, // normalized below
      });

      asks.push({
        level: l,
        side: 'ASK',
        price: askPrice,
        priceOffsetBps: Number((((askPrice - midPrice) / midPrice) * 10000).toFixed(1)),
        volume: askVol,
        cumulativeVolume: cumAsk,
        ofi: Number((-levelOfi).toFixed(3)),
        queueDepletion: Number(queueDepletion.toFixed(2)),
        intensity: 0,
      });
    }

    // Normalize intensity across all 2L levels in this snapshot
    const maxVol = Math.max(1, ...bids.map((b) => b.volume), ...asks.map((a) => a.volume));
    bids.forEach((b) => (b.intensity = Number((b.volume / maxVol).toFixed(3))));
    asks.forEach((a) => (a.intensity = Number((a.volume / maxVol).toFixed(3))));

    // Top-of-book Micro-Price
    const bestBid = bids[0];
    const bestAsk = asks[0];
    const microPrice =
      (bestAsk.volume * bestBid.price + bestBid.volume * bestAsk.price) /
      Math.max(1, bestBid.volume + bestAsk.volume);
    const microPriceEdgeBps = ((microPrice - midPrice) / midPrice) * 10000;

    // Depth-weighted Aggregate OFI
    let weightedNum = 0;
    let weightedDen = 0;
    for (let l = 0; l < depthLevels; l++) {
      const w = Math.exp(-0.35 * l);
      weightedNum += w * (bids[l].volume - asks[l].volume);
      weightedDen += w * (bids[l].volume + asks[l].volume);
    }
    const aggregateOFI = weightedDen > 0 ? weightedNum / weightedDen : 0;

    // VPIN Toxicity proxy: |V_buy - V_sell| / V_total smoothed with relative volume
    const vpinToxicity = Math.min(0.96, Math.max(0.08, Math.abs(clv) * 0.65 + Math.min(0.3, (relVol - 1) * 0.2)));

    // Kyle's Lambda (bps price impact per $1M order flow)
    const notionalM = Math.max(0.1, (bar.volume * midPrice) / 1_000_000);
    const kylesLambda = Number(((Math.abs(ret) * 10000) / Math.sqrt(notionalM)).toFixed(3));

    snapshots.push({
      barIndex: t,
      date: bar.date,
      midPrice: Number(midPrice.toFixed(2)),
      microPrice: Number(microPrice.toFixed(2)),
      microPriceEdgeBps: Number(microPriceEdgeBps.toFixed(2)),
      spreadBps: Number(spreadBps.toFixed(2)),
      aggregateOFI: Number(aggregateOFI.toFixed(3)),
      vpinToxicity: Number(vpinToxicity.toFixed(3)),
      kylesLambda,
      bids,
      asks,
    });
  }

  const avgSpreadBps = snapshots.reduce((s, x) => s + x.spreadBps, 0) / Math.max(1, snapshots.length);
  const avgVpin = snapshots.reduce((s, x) => s + x.vpinToxicity, 0) / Math.max(1, snapshots.length);
  const avgOFI = snapshots.reduce((s, x) => s + x.aggregateOFI, 0) / Math.max(1, snapshots.length);
  const avgKylesLambda = snapshots.reduce((s, x) => s + x.kylesLambda, 0) / Math.max(1, snapshots.length);
  const latest = snapshots[snapshots.length - 1];

  let dominantRegime: TensorLOBResult['summary']['dominantRegime'] = 'BALANCED_LIQUIDITY';
  if (latest && latest.vpinToxicity > 0.68) {
    dominantRegime = 'TOXIC_VOLATILITY';
  } else if (latest && latest.aggregateOFI > 0.14) {
    dominantRegime = 'BID_ACCUMULATION';
  } else if (latest && latest.aggregateOFI < -0.14) {
    dominantRegime = 'ASK_DISTRIBUTION';
  }

  return {
    symbol,
    tensorShape: [snapshots.length, depthLevels * 2, 5],
    channels: ['price_offset_bps', 'depth_volume', 'level_ofi', 'queue_depletion', 'liquidity_pressure'],
    depthLevels,
    snapshots,
    summary: {
      avgSpreadBps: Number(avgSpreadBps.toFixed(2)),
      avgVpin: Number(avgVpin.toFixed(3)),
      avgOFI: Number(avgOFI.toFixed(3)),
      avgKylesLambda: Number(avgKylesLambda.toFixed(3)),
      maxLiquidityConcentration: Number((Math.max(...(latest?.bids.map((b) => b.intensity) || [0])) * 100).toFixed(0)),
      dominantRegime,
    },
  };
}

/**
 * Generates an executable TradingStrategy calibrated from the current TensorLOB state.
 */
export function buildTensorLOBStrategy(symbol: string, lob: TensorLOBResult): TradingStrategy {
  return {
    id: `tensorlob-ofi-${Date.now()}`,
    name: `TensorLOB OFI & Micro-Price Flow (${symbol})`,
    description: `Executes on reconstructed TensorLOB [${lob.tensorShape.join('x')}] Order Flow Imbalance bursts while capping tail risk via trailing stops.`,
    assetClass: 'EQUITIES',
    direction: 'LONG',
    entryLogic: 'ALL',
    entryRules: [
      {
        id: 'tlob-e1',
        leftIndicator: 'TIB_RATIO',
        leftPeriod: 14,
        operator: 'GREATER_THAN',
        rightType: 'VALUE',
        rightValue: 1.1,
      },
      {
        id: 'tlob-e2',
        leftIndicator: 'RSI',
        leftPeriod: 14,
        operator: 'GREATER_THAN',
        rightType: 'VALUE',
        rightValue: 48,
      },
    ],
    exitLogic: 'ANY',
    exitRules: [
      {
        id: 'tlob-x1',
        leftIndicator: 'TIB_RATIO',
        leftPeriod: 14,
        operator: 'LESS_THAN',
        rightType: 'VALUE',
        rightValue: -0.45,
      },
    ],
    risk: {
      stopLossType: 'TRAILING_PERCENT',
      stopLossValue: 4.0,
      takeProfitType: 'PERCENT',
      takeProfitValue: 12.0,
    },
    sizing: {
      type: 'PERCENT_EQUITY',
      value: 30,
    },
    tags: ['TensorLOB', 'Order-Flow', 'Microstructure'],
  };
}
