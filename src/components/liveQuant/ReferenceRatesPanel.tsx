/**
 * AXIOM — Reference Exchange Rates Panel
 *
 * Strictly separates:
 *  - Frankfurter Official MCP (https://mcp.frankfurter.dev/) — daily central-bank reference rates
 *  - fawazahmed0/exchange-api — daily fiat, precious metals & crypto reference rates
 *
 * Neither provider is an executable live tick quote; both are labeled honestly
 * and compared side-by-side without overwriting either observation.
 */

import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, GitCompare, Search } from 'lucide-react';
import { parseJsonSafe } from '../../lib/authFetch';

export const ReferenceRatesPanel: React.FC = () => {
  // Frankfurter MCP state
  const [ffBase, setFfBase] = useState('EUR');
  const [ffQuotes, setFfQuotes] = useState('USD,GBP,JPY,CHF');
  const [ffDate, setFfDate] = useState('');
  const [ffExpand, setFfExpand] = useState(true);
  const [ffData, setFfData] = useState<any>(null);
  const [ffLoading, setFfLoading] = useState(false);
  const [ffError, setFfError] = useState<string | null>(null);

  // Frankfurter Converter
  const [convAmount, setConvAmount] = useState('1000');
  const [convFrom, setConvFrom] = useState('EUR');
  const [convTo, setConvTo] = useState('USD');
  const [convResult, setConvResult] = useState<any>(null);

  // Historical series
  const [seriesQuote, setSeriesQuote] = useState('USD');
  const [seriesPoints, setSeriesPoints] = useState<any[]>([]);

  // fawazahmed0 state
  const [fzBase, setFzBase] = useState('usd');
  const [fzQuotes, setFzQuotes] = useState('eur,gbp,xau,xag,btc,eth');
  const [fzDate, setFzDate] = useState('');
  const [fzData, setFzData] = useState<any>(null);
  const [fzLoading, setFzLoading] = useState(false);
  const [fzError, setFzError] = useState<string | null>(null);
  const [symbolClass, setSymbolClass] = useState<'ALL' | 'FIAT' | 'METAL' | 'CRYPTO'>('ALL');
  const [symbolQuery, setSymbolQuery] = useState('');
  const [symbolCatalog, setSymbolCatalog] = useState<any>(null);

  // Cross-check state
  const [ccBase, setCcBase] = useState('EUR');
  const [ccQuote, setCcQuote] = useState('USD');
  const [ccData, setCcData] = useState<any>(null);

  const fetchFrankfurter = async () => {
    setFfLoading(true);
    setFfError(null);
    try {
      const qs = new URLSearchParams({
        base: ffBase.trim().toUpperCase(),
        quotes: ffQuotes.trim().toUpperCase(),
        ...(ffDate ? { date: ffDate } : {}),
        ...(ffExpand ? { expand: 'providers' } : {}),
      });
      const resp = await fetch(`/api/integrations/frankfurter/rates?${qs.toString()}`);
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok) throw new Error(errorMessage || 'Frankfurter MCP fetch failed.');
      setFfData(data);
    } catch (err: any) {
      setFfError(err?.message || 'Failed to load Frankfurter rates.');
    } finally {
      setFfLoading(false);
    }
  };

  const runConvert = async () => {
    const qs = new URLSearchParams({
      amount: convAmount || '100',
      from: convFrom.trim().toUpperCase(),
      to: convTo.trim().toUpperCase(),
      ...(ffDate ? { date: ffDate } : {}),
    });
    const resp = await fetch(`/api/integrations/frankfurter/convert?${qs.toString()}`);
    const { data, errorMessage } = await parseJsonSafe<any>(resp);
    if (resp.ok) setConvResult(data);
    else setFfError(errorMessage || 'Conversion failed.');
  };

  const fetchSeries = async () => {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 21 * 86_400_000).toISOString().slice(0, 10);
    const qs = new URLSearchParams({
      base: ffBase.trim().toUpperCase(),
      quote: seriesQuote.trim().toUpperCase(),
      startDate: start,
      endDate: end,
    });
    const resp = await fetch(`/api/integrations/frankfurter/timeseries?${qs.toString()}`);
    const { data } = await parseJsonSafe<any>(resp);
    if (resp.ok && Array.isArray(data?.points)) setSeriesPoints(data.points);
  };

  const fetchFawaz = async () => {
    setFzLoading(true);
    setFzError(null);
    try {
      const qs = new URLSearchParams({
        base: fzBase.trim().toLowerCase(),
        quotes: fzQuotes.trim().toLowerCase(),
        ...(fzDate ? { date: fzDate } : {}),
      });
      const resp = await fetch(`/api/integrations/fawaz/rates?${qs.toString()}`);
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok) throw new Error(errorMessage || 'fawazahmed0 fetch failed.');
      setFzData(data);
    } catch (err: any) {
      setFzError(err?.message || 'Failed to load fawazahmed0 rates.');
    } finally {
      setFzLoading(false);
    }
  };

  const fetchSymbols = async () => {
    const qs = new URLSearchParams({
      ...(symbolClass !== 'ALL' ? { assetClass: symbolClass } : {}),
      ...(symbolQuery.trim() ? { query: symbolQuery.trim() } : {}),
    });
    const resp = await fetch(`/api/integrations/fawaz/symbols?${qs.toString()}`);
    const { data } = await parseJsonSafe<any>(resp);
    if (resp.ok) setSymbolCatalog(data);
  };

  const runCrossCheck = async () => {
    const qs = new URLSearchParams({
      base: ccBase.trim().toUpperCase(),
      quote: ccQuote.trim().toUpperCase(),
      ...(ffDate ? { date: ffDate } : {}),
    });
    const resp = await fetch(`/api/integrations/cross-check?${qs.toString()}`);
    const { data } = await parseJsonSafe<any>(resp);
    if (resp.ok) setCcData(data);
  };

  useEffect(() => {
    void fetchFrankfurter();
    void fetchFawaz();
    void fetchSymbols();
    void runCrossCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      {/* Cross-Check Discrepancy Bar */}
      <div className="bg-slate-900/70 border border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitCompare className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">Dual-Provider Reference Cross-Check</h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              value={ccBase}
              onChange={(e) => setCcBase(e.target.value.toUpperCase().slice(0, 5))}
              className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
            />
            <span className="text-slate-500">/</span>
            <input
              value={ccQuote}
              onChange={(e) => setCcQuote(e.target.value.toUpperCase().slice(0, 5))}
              className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
            />
            <button
              type="button"
              onClick={runCrossCheck}
              className="px-3 py-1 rounded bg-cyan-400 text-slate-950 font-semibold cursor-pointer"
            >
              Compare
            </button>
          </div>
        </div>
        {ccData?.comparison && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono pt-2 border-t border-slate-800">
            <div>
              <div className="font-sans text-[10px] text-slate-500">Frankfurter MCP</div>
              <div className="text-white">
                {ccData.comparison.frankfurterRate ?? '—'}{' '}
                <span className="text-slate-500">{ccData.comparison.frankfurterDate || ''}</span>
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] text-slate-500">fawazahmed0 API</div>
              <div className="text-white">
                {ccData.comparison.fawazRate ?? '—'}{' '}
                <span className="text-slate-500">{ccData.comparison.fawazDate || ''}</span>
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] text-slate-500">Abs / % Discrepancy</div>
              <div className="text-amber-300">
                {ccData.comparison.absDiff !== null
                  ? `${ccData.comparison.absDiff} (${ccData.comparison.pctDiff}%)`
                  : '—'}
              </div>
            </div>
            <div className="font-sans text-[11px] text-slate-400 self-center">
              {ccData.comparison.note}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* 1. Frankfurter Official MCP */}
        <section className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">Frankfurter Official MCP</h3>
              <p className="text-[11px] text-slate-400">
                mcp.frankfurter.dev · Reference rates only — NOT executable trading quotes
              </p>
            </div>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-emerald-400">
              MCP 2024-11-05
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={ffBase}
              onChange={(e) => setFfBase(e.target.value.toUpperCase().slice(0, 5))}
              className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              placeholder="Base"
            />
            <input
              value={ffQuotes}
              onChange={(e) => setFfQuotes(e.target.value.toUpperCase())}
              className="flex-1 min-w-[140px] bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              placeholder="USD,GBP,JPY"
            />
            <input
              type="date"
              value={ffDate}
              onChange={(e) => setFfDate(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-slate-200"
            />
            <label className="flex items-center gap-1 text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={ffExpand}
                onChange={(e) => setFfExpand(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>Providers</span>
            </label>
            <button
              type="button"
              onClick={fetchFrankfurter}
              disabled={ffLoading}
              className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 font-medium cursor-pointer"
            >
              {ffLoading ? 'Loading...' : 'Fetch'}
            </button>
          </div>

          {ffError && <div className="text-rose-300">{ffError}</div>}

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="text-slate-500 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 text-left">Pair</th>
                  <th className="py-1.5 text-right">Reference Rate</th>
                  <th className="py-1.5 text-left pl-3">Obs. Date</th>
                  <th className="py-1.5 text-left">Provider(s)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {(ffData?.rates || []).map((r: any) => (
                  <tr key={`${r.base}-${r.quote}-${r.date}`}>
                    <td className="py-1.5 text-white">{r.base}/{r.quote}</td>
                    <td className="py-1.5 text-right text-cyan-300">{r.rate}</td>
                    <td className="py-1.5 pl-3 text-slate-400">{r.date}</td>
                    <td className="py-1.5 font-sans text-[11px] text-slate-400">
                      {Array.isArray(r.providers) && r.providers.length > 0
                        ? r.providers.map((p: any) => p.key).join(', ')
                        : 'ECB/Default'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Currency Conversion */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ArrowLeftRight className="w-3.5 h-3.5 text-slate-500" />
              <input
                type="number"
                value={convAmount}
                onChange={(e) => setConvAmount(e.target.value)}
                className="w-24 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              />
              <input
                value={convFrom}
                onChange={(e) => setConvFrom(e.target.value.toUpperCase())}
                className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              />
              <span className="text-slate-500">→</span>
              <input
                value={convTo}
                onChange={(e) => setConvTo(e.target.value.toUpperCase())}
                className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              />
              <button
                type="button"
                onClick={runConvert}
                className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:text-white cursor-pointer"
              >
                Convert
              </button>
              {convResult?.amount !== undefined && (
                <span className="font-mono text-emerald-400">
                  {convResult.amount} {convResult.currency} ({convResult.date || 'latest'})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-500">3-Week Sampled Series:</span>
              <input
                value={seriesQuote}
                onChange={(e) => setSeriesQuote(e.target.value.toUpperCase().slice(0, 5))}
                className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-0.5 font-mono text-white"
              />
              <button
                type="button"
                onClick={fetchSeries}
                className="px-2.5 py-0.5 rounded bg-slate-800 text-slate-200 hover:text-white cursor-pointer"
              >
                Load Series
              </button>
            </div>
            {seriesPoints.length > 0 && (
              <div className="flex flex-wrap gap-2 font-mono text-[11px] text-slate-300">
                {seriesPoints.map((p) => (
                  <span key={p.date} className="bg-slate-950 border border-slate-800 px-2 py-0.5 rounded">
                    {p.date}: <span className="text-cyan-300">{p.rate}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 2. fawazahmed0/exchange-api */}
        <section className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">fawazahmed0 Exchange API</h3>
              <p className="text-[11px] text-slate-400">
                Daily updated fiat, metals &amp; crypto — NOT a real-time streaming tick feed
              </p>
            </div>
            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-800 text-amber-300">
              DAILY EOD
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={fzBase}
              onChange={(e) => setFzBase(e.target.value.toLowerCase().slice(0, 6))}
              className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              placeholder="usd"
            />
            <input
              value={fzQuotes}
              onChange={(e) => setFzQuotes(e.target.value.toLowerCase())}
              className="flex-1 min-w-[140px] bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-white"
              placeholder="eur,xau,btc"
            />
            <input
              type="date"
              value={fzDate}
              onChange={(e) => setFzDate(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono text-slate-200"
            />
            <button
              type="button"
              onClick={fetchFawaz}
              disabled={fzLoading}
              className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 font-medium cursor-pointer"
            >
              {fzLoading ? 'Loading...' : 'Fetch'}
            </button>
          </div>

          {fzError && <div className="text-rose-300">{fzError}</div>}

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="text-slate-500 border-b border-slate-800">
                <tr>
                  <th className="py-1.5 text-left">Pair</th>
                  <th className="py-1.5 text-left">Class</th>
                  <th className="py-1.5 text-right">Rate</th>
                  <th className="py-1.5 text-left pl-3">Date / Freshness</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-mono">
                {(fzData?.rates || []).map((r: any) => (
                  <tr key={`${r.baseAsset}-${r.quoteAsset}-${r.observationDate}`}>
                    <td className="py-1.5 text-white">
                      {r.baseAsset}/{r.quoteAsset}
                    </td>
                    <td className="py-1.5 text-slate-400">{r.assetClass}</td>
                    <td className="py-1.5 text-right text-cyan-300">{r.rate}</td>
                    <td className="py-1.5 pl-3 text-slate-400">
                      {r.observationDate}{' '}
                      <span
                        className={
                          r.dataFreshness === 'FRESH_DAILY' ? 'text-emerald-400' : 'text-amber-300'
                        }
                      >
                        ({r.dataFreshness})
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Dynamic Symbol Discovery */}
          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Search className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={symbolClass}
                onChange={(e) => setSymbolClass(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100"
              >
                <option value="ALL">All ({symbolCatalog?.totalSymbols ?? '—'})</option>
                <option value="FIAT">Fiat ({symbolCatalog?.countsByClass?.FIAT ?? '—'})</option>
                <option value="METAL">Metals ({symbolCatalog?.countsByClass?.METAL ?? '—'})</option>
                <option value="CRYPTO">Crypto ({symbolCatalog?.countsByClass?.CRYPTO ?? '—'})</option>
              </select>
              <input
                value={symbolQuery}
                onChange={(e) => setSymbolQuery(e.target.value)}
                placeholder="Search symbol..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-100"
              />
              <button
                type="button"
                onClick={fetchSymbols}
                className="px-2.5 py-1 rounded bg-slate-800 text-slate-200 hover:text-white cursor-pointer"
              >
                Discover
              </button>
            </div>
            <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 font-mono text-[11px]">
              {(symbolCatalog?.symbols || []).slice(0, 60).map((s: any) => (
                <span
                  key={s.code}
                  className="bg-slate-950 border border-slate-800 px-2 py-0.5 rounded text-slate-300"
                  title={`${s.name} (${s.assetClass})`}
                >
                  {s.code.toUpperCase()} <span className="text-slate-600">{s.assetClass[0]}</span>
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
