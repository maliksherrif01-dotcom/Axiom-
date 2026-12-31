/**
 * AXIOM — Live Quant Intelligence & Risk Engine Terminal
 *
 * Default homepage featuring:
 *  - Real-time Binance Spot & USD-M Futures WebSocket streaming (strictly separated)
 *  - REST snapshot backfill & automatic reconnect without fabricated ticks
 *  - Tick-reconstructed Line / Candlestick / OHLC Bar charts + Volume / Order Flow / Volatility
 *  - Deterministic explainable BUY / HOLD / SELL signal panel (Scalp / Intraday / Swing)
 *  - Capital-aware risk & portfolio governance engine (strictly separated from signal strength)
 *  - Chronological research validation & PostgreSQL audit trail
 *
 * Research-only operation: LIVE_TRADING=false, zero order-placement endpoints.
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import {
  ChartIntervalSec,
  ChartMode,
  ConnectionState,
  DataQualityStats,
  getInstrumentSpec,
  LiveInstrument,
  MarketType,
  NormalizedTradeTick,
  PROVIDER_ADAPTERS,
  QuoteSnapshot,
  ReconstructedBar,
  SignalClassification,
  TradingHorizon,
} from '../../lib/liveQuant/types';
import {
  BoundedTickBuffer,
  classifyAggressorFromBuyerMaker,
  computeOrderFlowSummary,
  computeWindowRealizedVolatilityPct,
  reconstructBarsFromTicks,
} from '../../lib/liveQuant/tickAggregator';
import {
  evaluateQuantSignal,
  HORIZON_PRESETS,
  SignalThresholds,
  SignalWeights,
} from '../../lib/liveQuant/signalEngine';
import { parseJsonSafe } from '../../lib/authFetch';
import { TradingViewChartPanel } from './TradingViewChartPanel';
import { BrokerAccountsPanel, BrokerAccountSummary } from './BrokerAccountsPanel';
import { ReferenceRatesPanel } from './ReferenceRatesPanel';
import { DataSourceRegistryPanel } from './DataSourceRegistryPanel';
import { SignalIntelligencePanel } from './SignalIntelligencePanel';
import { RiskCalculatorPanel } from './RiskCalculatorPanel';
import { PortfolioExposurePanel } from './PortfolioExposurePanel';
import { ResearchValidationPanel } from './ResearchValidationPanel';

type TerminalTab =
  | 'LIVE_MARKET'
  | 'SIGNAL_INTELLIGENCE'
  | 'RISK_MANAGEMENT'
  | 'PORTFOLIO_EXPOSURE'
  | 'RESEARCH_VALIDATION'
  | 'BROKER_ACCOUNTS'
  | 'REFERENCE_RATES'
  | 'DATA_REGISTRY'
  | 'DATA_QUALITY'
  | 'AUDIT_TRAIL'
  | 'SETTINGS';

const SUB_TABS: { id: TerminalTab; label: string }[] = [
  { id: 'LIVE_MARKET', label: 'Live Market' },
  { id: 'SIGNAL_INTELLIGENCE', label: 'Signal Intelligence' },
  { id: 'RISK_MANAGEMENT', label: 'Risk Management' },
  { id: 'PORTFOLIO_EXPOSURE', label: 'Portfolio Exposure' },
  { id: 'RESEARCH_VALIDATION', label: 'Research Validation' },
  { id: 'BROKER_ACCOUNTS', label: 'Broker Accounts' },
  { id: 'REFERENCE_RATES', label: 'Reference Rates' },
  { id: 'DATA_REGISTRY', label: 'Data Registry' },
  { id: 'DATA_QUALITY', label: 'Data Quality' },
  { id: 'AUDIT_TRAIL', label: 'Audit Trail' },
  { id: 'SETTINGS', label: 'Settings' },
];

export const LiveQuantTerminal: React.FC = () => {
  const [activeSubTab, setActiveSubTab] = useState<TerminalTab>('LIVE_MARKET');
  const [instrument, setInstrument] = useState<LiveInstrument>('BTCUSDT');
  const [marketType, setMarketType] = useState<MarketType>('SPOT');
  const [chartMode, setChartMode] = useState<ChartMode>('CANDLE');
  const [intervalSec, setIntervalSec] = useState<ChartIntervalSec>(5);
  const [horizon, setHorizon] = useState<TradingHorizon>('SCALP');
  const [maxBufferTicks, setMaxBufferTicks] = useState<number>(4000);
  const [weights, setWeights] = useState<SignalWeights>({ ...HORIZON_PRESETS.SCALP.weights });
  const [thresholds, setThresholds] = useState<SignalThresholds>({ ...HORIZON_PRESETS.SCALP.thresholds });

  const spec = getInstrumentSpec('BINANCE', marketType, instrument);
  const datasetKey = spec.datasetKey;

  const bufferRef = useRef<BoundedTickBuffer>(new BoundedTickBuffer(datasetKey, maxBufferTicks));
  const priorSignalsRef = useRef<SignalClassification[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectAttemptRef = useRef<number>(0);

  const [connState, setConnState] = useState<ConnectionState>('CONNECTING');
  const [connError, setConnError] = useState<string | null>(null);
  const [quote, setQuote] = useState<QuoteSnapshot | null>(null);
  const [ticks, setTicks] = useState<NormalizedTradeTick[]>([]);
  const [dqStats, setDqStats] = useState<DataQualityStats>(() => bufferRef.current.getStats());
  const [historicalBars, setHistoricalBars] = useState<ReconstructedBar[]>([]);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [recordingSignal, setRecordingSignal] = useState(false);
  const [recordMessage, setRecordMessage] = useState<string | null>(null);
  const [portfolioRefresh, setPortfolioRefresh] = useState(0);

  // Audit trail state
  const [auditSignals, setAuditSignals] = useState<any[]>([]);
  const [auditRisks, setAuditRisks] = useState<any[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);

  // Scoped read-only MetaApi broker account context
  const [brokerAccounts, setBrokerAccounts] = useState<BrokerAccountSummary[]>([]);
  const [activeBrokerAccount, setActiveBrokerAccount] = useState<BrokerAccountSummary | null>(null);

  const loadBrokerAccountList = useCallback(async () => {
    try {
      const resp = await fetch('/api/integrations/metaapi/accounts');
      const { data } = await parseJsonSafe<any>(resp);
      if (resp.ok && Array.isArray(data?.accounts)) {
        setBrokerAccounts(data.accounts);
        setActiveBrokerAccount((prev) =>
          prev ? data.accounts.find((a: BrokerAccountSummary) => a.accountId === prev.accountId) || null : null
        );
      }
    } catch {
      // Optional enrichment; never block terminal streaming
    }
  }, []);

  useEffect(() => {
    void loadBrokerAccountList();
  }, [loadBrokerAccountList]);

  // Switch horizon preset defaults cleanly
  const handleHorizonChange = (h: TradingHorizon) => {
    setHorizon(h);
    setWeights({ ...HORIZON_PRESETS[h].weights });
    setThresholds({ ...HORIZON_PRESETS[h].thresholds });
  };

  // Update bounded buffer capacity dynamically
  useEffect(() => {
    bufferRef.current.setMaxTicks(maxBufferTicks);
    setDqStats(bufferRef.current.getStats());
  }, [maxBufferTicks]);

  // Periodic UI clock for live freshness & signal age (never fabricates prices)
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load historical klines when horizon requires them (INTRADAY / SWING)
  const loadHistoricalBars = useCallback(async () => {
    if (horizon === 'SCALP') {
      setHistoricalBars([]);
      return;
    }
    const klineInterval = horizon === 'SWING' ? '1h' : '5m';
    try {
      const resp = await fetch(
        `/api/live-quant/klines?instrument=${instrument}&marketType=${marketType}&interval=${klineInterval}&limit=160`
      );
      const { data } = await parseJsonSafe<any>(resp);
      if (resp.ok && Array.isArray(data?.bars)) {
        setHistoricalBars(data.bars);
      }
    } catch {
      // Leave historicalBars empty so signal engine honestly forces HOLD if insufficient
    }
  }, [instrument, marketType, horizon]);

  useEffect(() => {
    void loadHistoricalBars();
  }, [loadHistoricalBars]);

  // Fetch server-side REST snapshot backfill
  const fetchSnapshot = useCallback(
    async (keySnapshot: string, inst: LiveInstrument, mkt: MarketType) => {
      try {
        const resp = await fetch(
          `/api/live-quant/snapshot?instrument=${inst}&marketType=${mkt}&limit=400`
        );
        const { data, errorMessage } = await parseJsonSafe<any>(resp);
        if (bufferRef.current && keySnapshot !== `${getInstrumentSpec('BINANCE', mkt, inst).datasetKey}`) {
          return;
        }
        if (!resp.ok || !data) {
          setConnError(errorMessage || 'REST snapshot unavailable.');
          return;
        }
        if (data.quote) setQuote(data.quote);
        if (Array.isArray(data.recentTicks)) {
          bufferRef.current.ingestBatch(data.recentTicks);
          setTicks(bufferRef.current.getTicks());
          setDqStats(bufferRef.current.getStats());
        }
        setConnError(null);
      } catch (err: any) {
        setConnError(err?.message || 'Snapshot request failed.');
      }
    },
    []
  );

  // Strictly separated WebSocket + REST lifecycle per datasetKey
  useEffect(() => {
    let cancelled = false;
    const currentSpec = getInstrumentSpec('BINANCE', marketType, instrument);
    const currentKey = currentSpec.datasetKey;

    // Reset isolated buffer when switching instrument or Spot <-> Futures
    bufferRef.current = new BoundedTickBuffer(currentKey, maxBufferTicks);
    priorSignalsRef.current = [];
    setTicks([]);
    setQuote(null);
    setDqStats(bufferRef.current.getStats());
    setConnState('CONNECTING');
    setConnError(null);
    reconnectAttemptRef.current = 0;

    // Flush buffer snapshots to React state at ~4Hz to keep UI crisp under heavy BTC bursts
    let dirty = false;
    const uiFlushTimer = setInterval(() => {
      if (!cancelled && dirty) {
        dirty = false;
        setTicks(bufferRef.current.getTicks());
        setDqStats(bufferRef.current.getStats());
      }
    }, 250);

    // Initial REST backfill
    void fetchSnapshot(currentKey, instrument, marketType);

    const stopPoll = () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    const startPollFallback = () => {
      if (pollTimerRef.current || cancelled) return;
      setConnState('POLL_FALLBACK');
      pollTimerRef.current = setInterval(() => {
        if (!cancelled) void fetchSnapshot(currentKey, instrument, marketType);
      }, 3000);
    };

    const connectWs = () => {
      if (cancelled) return;
      try {
        const lowerSym = currentSpec.symbol.toLowerCase();
        const streamUrl =
          currentSpec.marketType === 'SPOT'
            ? `wss://stream.binance.com:9443/stream?streams=${lowerSym}@aggTrade/${lowerSym}@bookTicker`
            : `wss://fstream.binance.com/stream?streams=${lowerSym}@aggTrade/${lowerSym}@bookTicker`;

        const ws = new WebSocket(streamUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (cancelled) return;
          stopPoll();
          setConnState('CONNECTED');
          setConnError(null);
          if (reconnectAttemptRef.current > 0) {
            bufferRef.current.recordReconnect();
            // Backfill recent trades on reconnect without fabricating gaps
            void fetchSnapshot(currentKey, instrument, marketType);
          }
          reconnectAttemptRef.current = 0;
        };

        ws.onmessage = (evt) => {
          if (cancelled) return;
          try {
            const msg = JSON.parse(evt.data);
            const streamName = String(msg?.stream || '');
            const payload = msg?.data;
            if (!payload) return;

            if (streamName.endsWith('@aggTrade') && payload.e === 'aggTrade') {
              const tick: NormalizedTradeTick = {
                instrument: currentSpec.symbol,
                exchange: 'BINANCE',
                marketType: currentSpec.marketType,
                datasetKey: currentKey,
                tradeId: `${currentSpec.marketType}:${payload.a}`,
                price: Number(payload.p),
                quantity: Number(payload.q),
                exchangeTimestamp: Number(payload.T),
                localReceiveTimestamp: Date.now(),
                buyerIsMaker: Boolean(payload.m),
                aggressorSide: classifyAggressorFromBuyerMaker(Boolean(payload.m)),
                dataSource: 'LIVE_WS',
              };
              const res = bufferRef.current.ingest(tick);
              if (res.accepted) {
                dirty = true;
                setQuote((prev) =>
                  prev
                    ? { ...prev, lastPrice: tick.price, timestampMs: tick.exchangeTimestamp }
                    : {
                        datasetKey: currentKey,
                        instrument: currentSpec.symbol,
                        exchange: 'BINANCE',
                        marketType: currentSpec.marketType,
                        lastPrice: tick.price,
                        bidPrice: null,
                        bidQty: null,
                        askPrice: null,
                        askQty: null,
                        spreadAbs: null,
                        spreadBps: null,
                        priceChange24h: null,
                        priceChangePct24h: null,
                        high24h: null,
                        low24h: null,
                        volume24h: null,
                        quoteVolume24h: null,
                        markPrice: null,
                        indexPrice: null,
                        fundingRate: null,
                        nextFundingTime: null,
                        timestampMs: tick.exchangeTimestamp,
                        source: 'BINANCE_WS',
                      }
                );
              }
            } else if (streamName.endsWith('@bookTicker')) {
              const bid = Number(payload.b);
              const ask = Number(payload.a);
              if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid) {
                const mid = (bid + ask) / 2;
                const spreadAbs = ask - bid;
                const spreadBps = (spreadAbs / mid) * 10_000;
                setQuote((prev) =>
                  prev
                    ? {
                        ...prev,
                        bidPrice: bid,
                        bidQty: Number(payload.B) || prev.bidQty,
                        askPrice: ask,
                        askQty: Number(payload.A) || prev.askQty,
                        spreadAbs,
                        spreadBps,
                      }
                    : prev
                );
              }
            }
          } catch {
            // Ignore malformed WS frame safely
          }
        };

        ws.onerror = () => {
          if (cancelled) return;
          setConnError('WebSocket interrupted — switching to REST fallback while reconnecting.');
        };

        ws.onclose = () => {
          if (cancelled) return;
          reconnectAttemptRef.current += 1;
          setConnState('RECONNECTING');
          startPollFallback();
          if (reconnectAttemptRef.current <= 8) {
            const delayMs = Math.min(20_000, 1200 * Math.pow(1.6, reconnectAttemptRef.current));
            reconnectTimerRef.current = setTimeout(connectWs, delayMs);
          }
        };
      } catch {
        startPollFallback();
      }
    };

    connectWs();

    return () => {
      cancelled = true;
      clearInterval(uiFlushTimer);
      stopPoll();
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }
    };
  }, [instrument, marketType, fetchSnapshot]);

  // Reconstruct OHLCV + Order Flow bars strictly from actual received ticks
  const reconstructedBars = useMemo(
    () => reconstructBarsFromTicks(ticks, intervalSec, nowTick),
    [ticks, intervalSec, nowTick]
  );

  // Compute live flow & volatility summary
  const flowSummary = useMemo(() => computeOrderFlowSummary(ticks.slice(-200)), [ticks]);
  const liveVolatilityPct = useMemo(
    () => computeWindowRealizedVolatilityPct(ticks.slice(-120).map((t) => t.price)),
    [ticks]
  );

  // Deterministic Signal Engine evaluation
  const signal = useMemo(() => {
    const res = evaluateQuantSignal({
      datasetKey,
      instrument,
      marketType,
      horizon,
      ticks,
      historicalBars,
      spreadBps: quote?.spreadBps ?? null,
      lastEventTimestampMs: dqStats.newestTimestampMs,
      nowMs: nowTick,
      integrityOk: dqStats.integrityOk,
      priorClassifications: priorSignalsRef.current,
      weightsOverride: weights,
      thresholdsOverride: thresholds,
    });
    return res;
  }, [datasetKey, instrument, marketType, horizon, ticks, historicalBars, quote?.spreadBps, dqStats.newestTimestampMs, dqStats.integrityOk, nowTick, weights, thresholds]);

  useEffect(() => {
    priorSignalsRef.current = [...priorSignalsRef.current.slice(-4), signal.classification];
  }, [signal.classification, Math.floor(nowTick / 5000)]);

  // Record signal snapshot to PostgreSQL audit trail
  const handleRecordSignal = async () => {
    setRecordingSignal(true);
    setRecordMessage(null);
    try {
      const resp = await fetch('/api/live-quant/signal/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          signal,
          riskParams: {
            sourceProvider: marketType === 'SPOT' ? 'BINANCE_SPOT' : 'BINANCE_FUTURES',
            dataFreshnessSec:
              dqStats.newestTimestampMs !== null
                ? Number(((nowTick - dqStats.newestTimestampMs) / 1000).toFixed(1))
                : null,
            activeBrokerAccountId: activeBrokerAccount?.accountId || null,
            activeBrokerAccountName: activeBrokerAccount?.displayName || null,
          },
        }),
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok || !data?.record) throw new Error(errorMessage || 'Failed to persist signal.');
      setRecordMessage(`Recorded ${data.record.signalId}`);
    } catch (err: any) {
      setRecordMessage(`Error: ${err?.message || 'Record failed'}`);
    } finally {
      setRecordingSignal(false);
    }
  };

  // Load Audit Trail tab data
  const loadAuditTrail = useCallback(async () => {
    setAuditLoading(true);
    try {
      const [sigResp, rskResp] = await Promise.all([
        fetch('/api/live-quant/signals?limit=40'),
        fetch('/api/live-quant/risk/history?limit=40'),
      ]);
      const [sigJson, rskJson] = await Promise.all([parseJsonSafe<any>(sigResp), parseJsonSafe<any>(rskResp)]);
      if (sigResp.ok && Array.isArray(sigJson.data?.signals)) setAuditSignals(sigJson.data.signals);
      if (rskResp.ok && Array.isArray(rskJson.data?.assessments)) setAuditRisks(rskJson.data.assessments);
    } finally {
      setAuditLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSubTab === 'AUDIT_TRAIL') void loadAuditTrail();
  }, [activeSubTab, loadAuditTrail]);

  const lastAgeSec =
    dqStats.newestTimestampMs !== null ? Math.max(0, (nowTick - dqStats.newestTimestampMs) / 1000) : null;
  const isFresh = lastAgeSec !== null && lastAgeSec <= 15;
  const isConnected = connState === 'CONNECTED';

  return (
    <div className="space-y-4">
      {/* Top Market Control & Live Telemetry Strip */}
      <section className="bg-slate-900/70 border border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Instrument & Market selectors */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
              {(['BTCUSDT', 'ETHUSDT'] as LiveInstrument[]).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setInstrument(sym)}
                  className={`px-3 py-1.5 text-xs font-semibold font-mono rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    instrument === sym ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sym}
                </button>
              ))}
            </div>

            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
              {(['SPOT', 'FUTURES'] as MarketType[]).map((mkt) => (
                <button
                  key={mkt}
                  type="button"
                  onClick={() => setMarketType(mkt)}
                  className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 cursor-pointer ${
                    marketType === mkt ? 'bg-slate-800 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {mkt === 'SPOT' ? 'Binance Spot' : 'USD-M Futures'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void fetchSnapshot(datasetKey, instrument, marketType)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white bg-slate-950 border border-slate-800 rounded-md cursor-pointer"
              title="Refresh REST snapshot backfill"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync</span>
            </button>

            <select
              aria-label="Active read-only broker account"
              value={activeBrokerAccount?.accountId || ''}
              onChange={(e) => {
                const chosen = brokerAccounts.find((a) => a.accountId === e.target.value) || null;
                setActiveBrokerAccount(chosen);
              }}
              className="bg-slate-950 border border-slate-800 rounded-md px-2.5 py-1.5 text-xs text-slate-200 max-w-[210px]"
            >
              <option value="">Standalone Research (No Broker)</option>
              {brokerAccounts.map((acc) => (
                <option key={acc.accountId} value={acc.accountId}>
                  {acc.displayName} ({acc.platform} · {acc.connectionStatus})
                </option>
              ))}
            </select>
          </div>

          {/* Connection status (real streaming telemetry only) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono">
            <span className="flex items-center gap-1.5 text-slate-300">
              {isConnected ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span className={isConnected ? 'text-emerald-400' : 'text-amber-300'}>
                {connState === 'CONNECTED'
                  ? 'Live Stream'
                  : connState === 'POLL_FALLBACK'
                  ? 'REST Fallback'
                  : connState}
              </span>
            </span>
            <span className="text-slate-600">·</span>
            <span className={isFresh ? 'text-slate-300' : 'text-amber-400'}>
              {lastAgeSec !== null ? `${lastAgeSec.toFixed(1)}s ago` : 'Awaiting tick'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-slate-400">Research Only (LIVE=false)</span>
          </div>
        </div>

        {/* Live Quote Metrics Row (clean unboxed tabular layout) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-x-4 gap-y-2 pt-2 border-t border-slate-800/80 text-xs">
          <div>
            <div className="text-slate-500">Live Price</div>
            <div className="font-mono text-base font-bold text-white">
              {quote?.lastPrice ? quote.lastPrice.toFixed(spec.priceDecimals) : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">24h Change</div>
            <div
              className={`font-mono text-sm font-semibold ${
                quote?.priceChangePct24h === null || quote?.priceChangePct24h === undefined
                  ? 'text-slate-400'
                  : quote.priceChangePct24h >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {quote?.priceChangePct24h !== null && quote?.priceChangePct24h !== undefined
                ? `${quote.priceChangePct24h >= 0 ? '+' : ''}${quote.priceChangePct24h.toFixed(2)}%`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Bid / Ask</div>
            <div className="font-mono text-slate-200">
              {quote?.bidPrice && quote?.askPrice
                ? `${quote.bidPrice.toFixed(spec.priceDecimals)} / ${quote.askPrice.toFixed(spec.priceDecimals)}`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Spread</div>
            <div className="font-mono text-slate-200">
              {quote?.spreadBps !== null && quote?.spreadBps !== undefined
                ? `${quote.spreadBps.toFixed(2)} bps`
                : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Tick Activity</div>
            <div className="font-mono text-slate-200">
              {dqStats.bufferedCount} / {dqStats.maxCapacity}
            </div>
          </div>
          <div>
            <div className="text-slate-500">Aggressor Buy / Sell</div>
            <div className="font-mono">
              <span className="text-emerald-400">{flowSummary.buyVolume.toFixed(spec.qtyDecimals)}</span>
              <span className="text-slate-600"> / </span>
              <span className="text-rose-400">{flowSummary.sellVolume.toFixed(spec.qtyDecimals)}</span>
            </div>
          </div>
          <div>
            <div className="text-slate-500">Realized Vol.</div>
            <div className="font-mono text-slate-200">
              {liveVolatilityPct !== null ? `${liveVolatilityPct.toFixed(4)}%` : 'Warming up'}
            </div>
          </div>
          <div>
            <div className="text-slate-500">{marketType === 'FUTURES' ? 'Funding Rate' : 'Dataset Key'}</div>
            <div className="font-mono text-slate-300 truncate">
              {marketType === 'FUTURES'
                ? quote?.fundingRate !== null && quote?.fundingRate !== undefined
                  ? `${(quote.fundingRate * 100).toFixed(4)}%`
                  : '—'
                : 'SPOT (1x)'}
            </div>
          </div>
        </div>

        {connError && <div className="text-xs text-amber-300">{connError}</div>}
      </section>

      {/* Sub-tab Navigation */}
      <nav className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-slate-800">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveSubTab(t.id)}
            className={`px-3 py-2 text-xs font-medium rounded-t-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeSubTab === t.id
                ? 'bg-slate-900 text-cyan-300 border-b-2 border-cyan-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* 1. LIVE MARKET (Default Composite Terminal Layout) */}
      {activeSubTab === 'LIVE_MARKET' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            <div className="xl:col-span-8 min-w-0">
              <TradingViewChartPanel
                instrument={instrument}
                marketType={marketType}
                datasetKey={datasetKey}
                ticks={ticks}
                tickBars={reconstructedBars}
                chartMode={chartMode}
                onChartModeChange={setChartMode}
                intervalSec={intervalSec}
                onIntervalChange={setIntervalSec}
                priceDecimals={spec.priceDecimals}
                qtyDecimals={spec.qtyDecimals}
              />
            </div>
            <div className="xl:col-span-4 min-w-0">
              <SignalIntelligencePanel
                signal={signal}
                horizon={horizon}
                onHorizonChange={handleHorizonChange}
                weights={weights}
                thresholds={thresholds}
                onWeightsChange={setWeights}
                onThresholdsChange={setThresholds}
                onResetDefaults={() => {
                  setWeights({ ...HORIZON_PRESETS[horizon].weights });
                  setThresholds({ ...HORIZON_PRESETS[horizon].thresholds });
                }}
                onRecordSignal={handleRecordSignal}
                recording={recordingSignal}
                recordMessage={recordMessage}
                compact
              />
            </div>
          </div>

          <RiskCalculatorPanel
            instrument={instrument}
            marketType={marketType}
            horizon={horizon}
            livePrice={quote?.lastPrice ?? null}
            signalStrength={signal.signalStrength}
            selectedBrokerAccount={activeBrokerAccount}
            onGovernanceUpdated={() => setPortfolioRefresh((n) => n + 1)}
          />
        </div>
      )}

      {/* 2. SIGNAL INTELLIGENCE */}
      {activeSubTab === 'SIGNAL_INTELLIGENCE' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7">
            <SignalIntelligencePanel
              signal={signal}
              horizon={horizon}
              onHorizonChange={handleHorizonChange}
              weights={weights}
              thresholds={thresholds}
              onWeightsChange={setWeights}
              onThresholdsChange={setThresholds}
              onResetDefaults={() => {
                setWeights({ ...HORIZON_PRESETS[horizon].weights });
                setThresholds({ ...HORIZON_PRESETS[horizon].thresholds });
              }}
              onRecordSignal={handleRecordSignal}
              recording={recordingSignal}
              recordMessage={recordMessage}
            />
          </div>
          <div className="lg:col-span-5 bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
            <h3 className="text-sm font-semibold text-white">Composite Formula & Horizons</h3>
            <div className="font-mono text-[11px] bg-slate-950 border border-slate-800 rounded p-3 text-slate-300 leading-relaxed">
              SignalScore = wMomS·MomShort + wMomM·MomMed + wOfi·OrderFlow + wTrend·Persistence + wAccel·Accel + wStab·Stability − (wRev·Reversal + wMq·MarketQuality)
            </div>
            <div className="space-y-2.5 pt-2">
              {(['SCALP', 'INTRADAY', 'SWING'] as TradingHorizon[]).map((h) => {
                const p = HORIZON_PRESETS[h];
                return (
                  <div key={h} className="border-t border-slate-800 pt-2">
                    <div className="font-semibold text-slate-200">
                      {p.label} · {p.defaultIntervalLabel} · Cost assumption {p.costAssumptionBps} bps
                    </div>
                    <p className="text-slate-400 mt-0.5">{p.description}</p>
                    {p.requiresHistoricalBars && (
                      <div className="text-amber-300/90 mt-0.5">
                        Requires ≥{p.thresholds.minObservations} historical bars (never substitutes short tick buffer).
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 3. RISK MANAGEMENT */}
      {activeSubTab === 'RISK_MANAGEMENT' && (
        <RiskCalculatorPanel
          instrument={instrument}
          marketType={marketType}
          horizon={horizon}
          livePrice={quote?.lastPrice ?? null}
          signalStrength={signal.signalStrength}
          selectedBrokerAccount={activeBrokerAccount}
          onGovernanceUpdated={() => setPortfolioRefresh((n) => n + 1)}
        />
      )}

      {/* 4. PORTFOLIO EXPOSURE */}
      {activeSubTab === 'PORTFOLIO_EXPOSURE' && <PortfolioExposurePanel refreshSignal={portfolioRefresh} />}

      {/* 5. RESEARCH VALIDATION */}
      {activeSubTab === 'RESEARCH_VALIDATION' && (
        <ResearchValidationPanel
          instrument={instrument}
          marketType={marketType}
          horizon={horizon}
          weights={weights}
          thresholds={thresholds}
        />
      )}

      {/* 5b. BROKER ACCOUNTS (MetaApi MT4/MT5 Read-Only + Distinct IBKR Card) */}
      {activeSubTab === 'BROKER_ACCOUNTS' && (
        <BrokerAccountsPanel
          selectedAccountId={activeBrokerAccount?.accountId || null}
          onSelectAccount={(acc) => setActiveBrokerAccount(acc)}
          onAccountsChanged={(list) => setBrokerAccounts(list)}
        />
      )}

      {/* 5c. REFERENCE RATES (Frankfurter MCP + fawazahmed0 + Cross-Check) */}
      {activeSubTab === 'REFERENCE_RATES' && <ReferenceRatesPanel />}

      {/* 5d. CENTRAL DATA SOURCE REGISTRY */}
      {activeSubTab === 'DATA_REGISTRY' && <DataSourceRegistryPanel />}

      {/* 6. DATA QUALITY */}
      {activeSubTab === 'DATA_QUALITY' && (
        <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-white">Live Feed Data Quality & Integrity</h3>
            <p className="text-xs text-slate-400">
              Dataset key: <span className="font-mono text-slate-200">{datasetKey}</span> · Spot and Futures streams are strictly isolated.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-800 text-xs font-mono">
            <div>
              <div className="font-sans text-slate-500">Integrity Status</div>
              <div className={dqStats.integrityOk ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {dqStats.integrityOk ? 'OK (monotonic)' : 'FAILED'}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Total Accepted</div>
              <div className="text-white">{dqStats.totalAccepted}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Duplicates Blocked</div>
              <div className="text-amber-300">{dqStats.duplicateRejected}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Out-of-Order Reordered</div>
              <div className="text-slate-200">{dqStats.outOfOrderReordered}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Invalid Rejected</div>
              <div className="text-rose-300">{dqStats.invalidRejected}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Gaps (&gt;30s) Detected</div>
              <div className="text-amber-300">{dqStats.gapEventsDetected}</div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Live WS / REST Backfill</div>
              <div className="text-slate-200">
                {dqStats.liveWsTicks} / {dqStats.backfillTicks}
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-500">Reconnects</div>
              <div className="text-slate-200">{dqStats.reconnectCount}</div>
            </div>
          </div>
          {dqStats.integrityNotes.length > 0 && (
            <ul className="text-xs text-slate-300 space-y-1">
              {dqStats.integrityNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          <div className="text-xs text-slate-500">
            Last event timestamp:{' '}
            <span className="font-mono text-slate-300">
              {dqStats.newestTimestampMs ? new Date(dqStats.newestTimestampMs).toISOString() : 'None yet'}
            </span>
          </div>
        </div>
      )}

      {/* 7. AUDIT TRAIL */}
      {activeSubTab === 'AUDIT_TRAIL' && (
        <div className="space-y-4">
          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Persisted Signal Audit Trail</h3>
              <button
                type="button"
                onClick={loadAuditTrail}
                className="text-xs text-cyan-300 hover:text-cyan-200 cursor-pointer"
              >
                Refresh
              </button>
            </div>
            {auditLoading ? (
              <div className="text-xs text-slate-400">Loading PostgreSQL audit records...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-slate-500 border-b border-slate-800">
                    <tr>
                      <th className="py-2 text-left font-medium">Timestamp (UTC)</th>
                      <th className="py-2 text-left font-medium">Instrument</th>
                      <th className="py-2 text-left font-medium">Horizon</th>
                      <th className="py-2 text-left font-medium">Class.</th>
                      <th className="py-2 text-right font-medium">Score</th>
                      <th className="py-2 text-right font-medium">Strength</th>
                      <th className="py-2 text-right font-medium">Obs.</th>
                      <th className="py-2 text-left font-medium pl-3">Note / Forced Hold</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {auditSignals.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 text-center font-sans text-slate-500">
                          No recorded signals yet. Click &quot;Record to Audit Trail&quot; in the signal panel.
                        </td>
                      </tr>
                    ) : (
                      auditSignals.map((s) => (
                        <tr key={s.signalId}>
                          <td className="py-2 text-slate-300">{String(s.signalTimestamp).slice(0, 19).replace('T', ' ')}</td>
                          <td className="py-2 text-white">
                            {s.instrument} · {s.marketType}
                          </td>
                          <td className="py-2 text-slate-300">{s.horizon}</td>
                          <td
                            className={`py-2 font-semibold ${
                              s.classification === 'BUY'
                                ? 'text-emerald-400'
                                : s.classification === 'SELL'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                            }`}
                          >
                            {s.classification}
                          </td>
                          <td className="py-2 text-right text-slate-200">{Number(s.compositeScore).toFixed(3)}</td>
                          <td className="py-2 text-right text-slate-200">{Number(s.signalStrength).toFixed(0)}</td>
                          <td className="py-2 text-right text-slate-400">{s.observationCount}</td>
                          <td className="py-2 pl-3 font-sans text-slate-400 max-w-xs truncate">
                            {s.forcedHoldReason || (Array.isArray(s.reasonsJson) ? s.reasonsJson[0] : '—')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Persisted Risk Assessments</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-800">
                  <tr>
                    <th className="py-2 text-left font-medium">ID</th>
                    <th className="py-2 text-left font-medium">Instrument</th>
                    <th className="py-2 text-right font-medium">Capital</th>
                    <th className="py-2 text-right font-medium">Qty</th>
                    <th className="py-2 text-right font-medium">Notional</th>
                    <th className="py-2 text-right font-medium">Stop Exposure</th>
                    <th className="py-2 text-left font-medium pl-3">Governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {auditRisks.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center font-sans text-slate-500">
                        No risk assessments logged yet. Run &quot;Validate &amp; Log Risk&quot; in the risk calculator.
                      </td>
                    </tr>
                  ) : (
                    auditRisks.map((r) => (
                      <tr key={r.assessmentId}>
                        <td className="py-2 text-slate-400">{r.assessmentId}</td>
                        <td className="py-2 text-white">
                          {r.instrument} · {r.marketType}
                        </td>
                        <td className="py-2 text-right text-slate-300">
                          {Number(r.accountCapital).toFixed(0)} {r.accountCurrency}
                        </td>
                        <td className="py-2 text-right text-cyan-300">{Number(r.finalQuantity).toFixed(4)}</td>
                        <td className="py-2 text-right text-slate-200">${Number(r.notional).toFixed(2)}</td>
                        <td className="py-2 text-right text-rose-300">${Number(r.stopLossExposure).toFixed(2)}</td>
                        <td
                          className={`py-2 pl-3 font-semibold ${
                            r.governanceStatus === 'APPROVED' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {r.governanceStatus}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 8. SETTINGS & PROVIDER ADAPTERS */}
      {activeSubTab === 'SETTINGS' && (
        <div className="space-y-4">
          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Retention & Buffer Configuration</h3>
            <label className="flex flex-col gap-1 max-w-xs text-xs text-slate-400">
              <span>Max In-Browser Tick Buffer (100 – 25,000)</span>
              <input
                type="number"
                min="100"
                max="25000"
                step="500"
                value={maxBufferTicks}
                onChange={(e) => setMaxBufferTicks(Math.max(100, Math.min(25000, Number(e.target.value) || 4000)))}
                className="bg-slate-950 border border-slate-800 rounded px-2.5 py-1.5 text-slate-100 font-mono"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              Live tick retention is strictly bounded in browser memory. Persistent historical archives remain separated in PostgreSQL &amp; NEON Data Engine disk storage.
            </p>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Market Data Adapter Registry</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 border-b border-slate-800">
                  <tr>
                    <th className="py-2 text-left font-medium">Exchange / Adapter</th>
                    <th className="py-2 text-left font-medium">Market</th>
                    <th className="py-2 text-left font-medium">Status</th>
                    <th className="py-2 text-left font-medium">Instruments</th>
                    <th className="py-2 text-left font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {PROVIDER_ADAPTERS.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 font-mono text-white">{a.exchange}</td>
                      <td className="py-2 font-mono text-slate-300">{a.marketType}</td>
                      <td
                        className={`py-2 font-mono ${
                          a.status === 'CONNECTED_PUBLIC' ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {a.status === 'CONNECTED_PUBLIC' ? 'Connected (Public)' : 'Planned (Not Connected)'}
                      </td>
                      <td className="py-2 font-mono text-slate-300">{a.instruments.join(', ')}</td>
                      <td className="py-2 text-slate-400">{a.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
