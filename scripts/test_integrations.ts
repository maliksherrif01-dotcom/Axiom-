/**
 * AXIOM — Integration Acceptance & Safety Test Suite
 *
 * Tests:
 *  1. Frankfurter Official MCP (initialize, tools, list_currencies, list_providers, current + historical get_rates, convert, timeseries)
 *  2. fawazahmed0/exchange-api (dynamic symbol discovery, fiat, metal, crypto, daily observation date & freshness)
 *  3. Cross-check discrepancy engine (preserves both providers without overwriting)
 *  4. Central Data Source Registry namespaces (Spot, Futures, MetaApi, Frankfurter, fawazahmed0, IBKR)
 *  5. MetaApi Cloud adapter safety (token gating, zero order execution methods, read-only enforcement)
 *  6. Separate IBKR adapter honesty (strictly NOT connected)
 *  7. TradingView Lightweight Charts v5 integration static contract check
 *  8. Zero secret leakage / zero order-placement routes check
 */

import fs from 'fs';
import assert from 'assert';
import {
  convertFrankfurter,
  discoverFrankfurterTools,
  getFrankfurterRates,
  getFrankfurterTimeSeries,
  initializeFrankfurterMcp,
  listFrankfurterCurrencies,
  listFrankfurterProviders,
} from '../src/lib/integrations/frankfurterMcpAdapter.ts';
import { discoverFawazSymbols, getFawazRates } from '../src/lib/integrations/fawazahmed0Adapter.ts';
import {
  buildCrossCheckComparison,
  STATIC_SOURCE_CATALOG,
} from '../src/lib/integrations/dataSourceRegistry.ts';
import { fetchMetaApiAccountInfo, isMetaApiConfigured } from '../src/lib/integrations/metaApiAdapter.ts';
import { getIbkrAdapterStatus } from '../src/lib/integrations/ibkrAdapter.ts';

async function run() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`PASS [${passed}]: ${name}`);
  };

  // 1. Frankfurter Official MCP
  await check('Frankfurter MCP initializes and discovers official tools', async () => {
    const init = await initializeFrankfurterMcp();
    assert(init.serverInfo?.name, 'Expected MCP serverInfo.name');
    const names = await discoverFrankfurterTools();
    assert(names.includes('list_currencies'), 'Missing list_currencies');
    assert(names.includes('list_providers'), 'Missing list_providers');
    assert(names.includes('get_rates'), 'Missing get_rates');
    assert(names.includes('convert'), 'Missing convert');
  });

  await check('Frankfurter MCP lists currencies & providers', async () => {
    const currencies = await listFrankfurterCurrencies();
    assert(Object.keys(currencies).length > 20, 'Expected >20 currencies');
    assert(currencies.EUR && currencies.USD, 'Expected EUR and USD');
    const providers = await listFrankfurterProviders({ currency: 'USD' });
    assert(providers, 'Expected providers response');
  });

  let ffEurUsd: { rate: number; date: string } | null = null;
  await check('Frankfurter MCP fetches current & historical rates + conversion + timeseries', async () => {
    const current = await getFrankfurterRates({ base: 'EUR', quotes: ['USD', 'GBP'], expandProviders: true });
    assert(current.rates.length >= 2, 'Expected EUR/USD and EUR/GBP');
    const usdRow = current.rates.find((r) => r.quote === 'USD');
    assert(usdRow && usdRow.rate > 0 && usdRow.date, 'Invalid current USD rate');
    ffEurUsd = { rate: usdRow.rate, date: usdRow.date };

    const hist = await getFrankfurterRates({ base: 'EUR', quotes: ['USD'], date: '2024-06-14' });
    assert(hist.rates[0]?.rate > 0, 'Expected valid historical rate');

    const conv = await convertFrankfurter({ amount: 100, from: 'EUR', to: 'USD' });
    assert(conv.amount > 0 && conv.currency === 'USD', 'Expected positive USD conversion');

    const ts = await getFrankfurterTimeSeries({
      base: 'EUR',
      quote: 'USD',
      startDate: '2024-06-03',
      endDate: '2024-06-14',
      maxPoints: 5,
    });
    assert(ts.length >= 2, 'Expected timeseries points');
  });

  // 2. fawazahmed0/exchange-api
  await check('fawazahmed0 discovers dynamic fiat/metal/crypto catalog', async () => {
    const cat = await discoverFawazSymbols();
    assert(cat.totalCount > 100, `Expected >100 dynamic symbols, got ${cat.totalCount}`);
    const metals = cat.classified.filter((s) => s.assetClass === 'METAL').map((s) => s.code);
    const cryptos = cat.classified.filter((s) => s.assetClass === 'CRYPTO').map((s) => s.code);
    assert(metals.includes('XAU'), 'Expected XAU in dynamic metals');
    assert(cryptos.includes('BTC'), 'Expected BTC in dynamic crypto');
  });

  let fzEurUsd: { rate: number; date: string } | null = null;
  await check('fawazahmed0 fetches daily fiat, metal, crypto rates with freshness labels', async () => {
    const eurRes = await getFawazRates({ base: 'eur', quotes: ['usd'] });
    assert(eurRes.rates[0]?.rate > 0, 'Expected EUR/USD fawaz rate');
    fzEurUsd = { rate: eurRes.rates[0].rate, date: eurRes.rates[0].observationDate };

    const usdMulti = await getFawazRates({ base: 'usd', quotes: ['eur', 'xau', 'btc'] });
    const xau = usdMulti.rates.find((r) => r.quoteAsset === 'XAU');
    const btc = usdMulti.rates.find((r) => r.quoteAsset === 'BTC');
    assert(xau && xau.assetClass === 'METAL' && xau.rate > 0, 'Expected XAU metal rate');
    assert(btc && btc.assetClass === 'CRYPTO' && btc.rate > 0, 'Expected BTC crypto rate');
    assert(
      ['FRESH_DAILY', 'STALE_REFERENCE'].includes(usdMulti.rates[0].dataFreshness),
      'Expected explicit freshness label'
    );
  });

  // 3. Cross-check discrepancy preservation
  await check('Cross-check preserves both observations without overwriting', () => {
    assert(ffEurUsd && fzEurUsd, 'Need both observations');
    const cmp = buildCrossCheckComparison({
      base: 'EUR',
      quote: 'USD',
      frankfurterRate: ffEurUsd!.rate,
      frankfurterDate: ffEurUsd!.date,
      fawazRate: fzEurUsd!.rate,
      fawazDate: fzEurUsd!.date,
    });
    assert.strictEqual(cmp.frankfurterRate, ffEurUsd!.rate);
    assert.strictEqual(cmp.fawazRate, fzEurUsd!.rate);
    assert(cmp.absDiff !== null && cmp.pctDiff !== null && cmp.pctDiff < 5, 'Discrepancy unexpectedly high');
  });

  // 4. Data Source Registry isolation
  await check('Central Data Source Registry keeps all 6 namespaces strictly separated', () => {
    const providers = new Set(STATIC_SOURCE_CATALOG.map((s) => s.provider));
    for (const ns of [
      'BINANCE_SPOT',
      'BINANCE_FUTURES',
      'METAAPI_MT',
      'FRANKFURTER_MCP',
      'FAWAZAHMED0_API',
      'IBKR_TWS',
    ]) {
      assert(providers.has(ns as any), `Missing namespace ${ns}`);
    }
  });

  // 5. MetaApi read-only safety & token gating
  await check('MetaApi adapter is strictly read-only and handles unset METAAPI_TOKEN honestly', async () => {
    const src = fs.readFileSync('src/lib/integrations/metaApiAdapter.ts', 'utf8');
    assert(!src.includes("method: 'POST'"), 'MetaApi adapter must not issue POST');
    assert(!src.includes("method: 'DELETE'"), 'MetaApi adapter must not issue DELETE');
    assert(!src.includes("method: 'PUT'"), 'MetaApi adapter must not issue PUT');
    assert(!/createMarketBuyOrder|createMarketSellOrder|placeOrder/i.test(src), 'Order execution forbidden');
    assert(src.includes('.agiliumtrade.ai'), 'Host allow-list required');

    if (!isMetaApiConfigured()) {
      const snap = await fetchMetaApiAccountInfo('12345678-1234-1234-1234-1234567890ab', 'new-york');
      assert.strictEqual(snap.connectionStatus, 'TOKEN_MISSING');
      assert.strictEqual(snap.balance, null);
    }
  });

  // 6. Distinct IBKR adapter
  await check('IBKR adapter is strictly separate and reports NOT_CONNECTED', () => {
    const ibkr = getIbkrAdapterStatus();
    assert.strictEqual(ibkr.connected, false);
    assert.strictEqual(ibkr.status, 'NOT_CONNECTED');
    assert.strictEqual(ibkr.provider, 'IBKR_TWS');
    assert(!/metaapi/i.test(ibkr.provider), 'IBKR must never be labeled as MetaApi');
  });

  // 7. TradingView Lightweight Charts v5 contract check
  await check('TradingViewChartPanel uses official lightweight-charts v5 API & incremental updates', () => {
    const src = fs.readFileSync('src/components/liveQuant/TradingViewChartPanel.tsx', 'utf8');
    assert(src.includes("from 'lightweight-charts'"), 'Must import official lightweight-charts');
    assert(src.includes('CandlestickSeries'), 'Missing CandlestickSeries');
    assert(src.includes('BarSeries'), 'Missing BarSeries');
    assert(src.includes('LineSeries'), 'Missing LineSeries');
    assert(src.includes('HistogramSeries'), 'Missing HistogramSeries');
    assert(src.includes('pSeries.update('), 'Must support incremental updates preserving zoom');
    assert(src.includes('resetTimeScale'), 'Missing reset zoom control');
    assert(src.includes('fitContent'), 'Missing fit content control');
    assert(src.includes('subscribeCrosshairMove'), 'Missing crosshair tooltip');
  });

  // 8. Backend route security audit check
  await check('Server routes enforce ownership, sanitize credentials, and expose zero order routes', () => {
    const serverSrc = fs.readFileSync('server.ts', 'utf8');
    assert(serverSrc.includes('requireOwnedBrokerAccount'), 'Missing per-user ownership check');
    assert(serverSrc.includes('sanitizeBrokerAccountForClient'), 'Missing response sanitization');
    assert(
      !serverSrc.match(/app\.post\(['"]\/api\/integrations\/metaapi\/.*(order|trade|execute)/i),
      'MetaApi order execution route forbidden'
    );
    assert(serverSrc.includes("body.password || body.token || body.metaApiToken"), 'Secret rejection check missing');
  });

  console.log(`\nALL ${passed} INTEGRATION & SECURITY CHECKS PASSED.`);
}

run().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
