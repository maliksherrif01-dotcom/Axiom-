import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import {
  extractTextContent,
  extractArchiveOrFileBuffer,
  extractMultipleFileBuffers,
} from '../src/lib/universalFileExtractor';
import { analyzeExtractedDataset } from '../src/lib/universalDataAnalyzer';

function runTest(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`PASS: ${name}`))
    .catch((err) => {
      console.error(`FAIL: ${name}`, err);
      process.exitCode = 1;
    });
}

async function main() {
  await runTest('1. CSV, TSV/semicolon TXT & MT5 dotted date extraction', () => {
    const csv = [
      'Date,Open,High,Low,Close,Volume',
      '2024-01-02,100.0,102.5,99.5,101.2,12000',
      '2024-01-03,101.2,103.0,100.8,102.6,15500',
    ].join('\n');
    const csvEntry = extractTextContent(csv, 'AAPL_daily.csv', 'AAPL');
    assert.equal(csvEntry.format, 'CSV');
    assert.equal(csvEntry.schema, 'OHLCV_BARS');
    assert.equal(csvEntry.bars.length, 2);
    assert.equal(csvEntry.bars[1].close, 102.6);

    const mt5Txt = [
      '2024.02.05\t14:00\t1.0740\t1.0750\t1.0735\t1.0748\t420',
      '2024.02.05\t14:01\t1.0748\t1.0755\t1.0742\t1.0751\t390',
    ].join('\n');
    const mt5Entry = extractTextContent(mt5Txt, 'EURUSD_M1.txt', 'EURUSD');
    assert.equal(mt5Entry.format, 'TXT');
    assert.equal(mt5Entry.bars.length, 2);
    assert.equal(mt5Entry.bars[0].date, '2024-02-05T14:00:00.000Z');
  });

  await runTest('2. JSON, JSONL & Binance Klines array extraction', () => {
    const klines = JSON.stringify([
      [1707141600000, '42800.0', '42950.0', '42780.0', '42910.5', '125.4', 1707145199999],
      [1707145200000, '42910.5', '43100.0', '42890.0', '43050.0', '210.8', 1707148799999],
    ]);
    const binEntry = extractTextContent(klines, 'btcusdt_1h.json', 'BTCUSDT');
    assert.equal(binEntry.format, 'JSON');
    assert.equal(binEntry.schema, 'BINANCE_KLINES');
    assert.equal(binEntry.bars.length, 2);
    assert.equal(binEntry.bars[1].close, 43050);

    const jsonl = [
      JSON.stringify({ timestamp: '2024-02-05T14:00:00Z', open: 2025, high: 2028, low: 2024, close: 2027, volume: 800 }),
      JSON.stringify({ timestamp: '2024-02-05T14:05:00Z', open: 2027, high: 2030, low: 2026, close: 2029, volume: 910 }),
    ].join('\n');
    const jsonlEntry = extractTextContent(jsonl, 'xauusd_m5.jsonl', 'XAUUSD');
    assert.equal(jsonlEntry.format, 'JSONL');
    assert.equal(jsonlEntry.bars.length, 2);
  });

  await runTest('3. Real ZIP archive extraction filtering macOS metadata & merging ticks/bars chronologically', async () => {
    const part2Csv = [
      'Timestamp;Bid;Ask;BidVolume;AskVolume',
      '2024-02-05T14:02:05.000Z;1.07500;1.07510;3.0;2.0',
      '2024-02-05T14:02:35.000Z;1.07520;1.07530;2.5;1.5',
    ].join('\n');

    const part1Csv = [
      'Timestamp,Bid,Ask,BidVolume,AskVolume',
      '2024-02-05T14:00:10.000Z,1.07400,1.07410,4.0,1.0',
      '2024-02-05T14:01:15.000Z,1.07450,1.07460,5.0,2.0',
    ].join('\n');

    const zipBytes = zipSync({
      '__MACOSX/._eurusd_part1.csv': strToU8('junk'),
      'eurusd_ticks_part2.csv': strToU8(part2Csv),
      'eurusd_ticks_part1.csv': strToU8(part1Csv),
    });

    const extracted = await extractArchiveOrFileBuffer(zipBytes, 'EURUSD_batch.zip', {
      symbolHint: 'EURUSD',
      timeframeMinutes: 1,
    });

    assert.equal(extracted.totalFilesScanned, 2);
    assert.equal(extracted.entries.length, 2);
    assert.equal(extracted.mergedTicks.length, 4);
    assert.equal(extracted.mergedBars.length, 3);
    assert.equal(extracted.datasetInfo.dataOrigin, 'MARKET_FEED');
    assert.equal(extracted.datasetInfo.isSynthetic, false);
    assert.equal(extracted.datasetInfo.qualifiesForRealMarketValidation, true);
    assert.equal(extracted.mergedTicks[0].timestamp, '2024-02-05T14:00:10.000Z');
    assert.equal(extracted.mergedTicks[3].timestamp, '2024-02-05T14:02:35.000Z');
  });

  await runTest('4. Batch multi-file extraction & Data Analyser quality/microstructure audit', async () => {
    const rowsA: string[] = ['Date,Open,High,Low,Close,Volume'];
    const rowsB: string[] = ['Date,Open,High,Low,Close,Volume'];
    let px = 100;
    const baseMs = Date.parse('2024-03-01T09:30:00Z');
    for (let i = 0; i < 30; i++) {
      // Alternating mean-reverting moves
      const nextPx = Number((px + (i % 2 === 0 ? 0.5 : -0.45)).toFixed(4));
      const ts = new Date(baseMs + i * 60_000).toISOString();
      const line = `${ts},${px},${Math.max(px, nextPx) + 0.1},${Math.min(px, nextPx) - 0.1},${nextPx},${1000 + i * 10}`;
      if (i < 15) rowsA.push(line);
      else rowsB.push(line);
      px = nextPx;
    }

    const batch = await extractMultipleFileBuffers(
      [
        { fileName: 'session_a.csv', bytes: strToU8(rowsA.join('\n')) },
        { fileName: 'session_b.csv', bytes: strToU8(rowsB.join('\n')) },
      ],
      { symbolHint: 'SPY' }
    );

    assert.equal(batch.mergedBars.length, 30);
    assert.equal(batch.datasetInfo.dataOrigin, 'HISTORICAL_CSV');

    const report = analyzeExtractedDataset(batch.mergedBars);
    assert.equal(report.totalBars, 30);
    assert.equal(report.inferredCadence, 'M1');
    assert.equal(report.readiness, 'VALIDATED_FOR_BACKTEST');
    assert.equal(report.integrity.invalidOhlcRows, 0);
    assert.equal(report.integrity.duplicateTimestamps, 0);
    assert.equal(report.statistics.regime, 'MEAN_REVERTING');
    assert.ok(report.statistics.lag1Autocorrelation < -0.2);

    // Also audit tick microstructure
    const tickRes = extractTextContent(
      [
        'Timestamp,Bid,Ask,BidVolume,AskVolume',
        '2024-03-01T10:00:00Z,100.00,100.02,10,5',
        '2024-03-01T10:00:30Z,100.01,100.05,10,5',
      ].join('\n'),
      'ticks.csv',
      'TEST'
    );
    const tickReport = analyzeExtractedDataset(tickRes.bars, tickRes.ticks);
    assert.ok(tickReport.microstructure);
    assert.equal(tickReport.microstructure!.tickCount, 2);
    assert.equal(tickReport.microstructure!.totalBidVolume, 20);
    assert.equal(tickReport.microstructure!.totalAskVolume, 10);
    assert.ok(tickReport.microstructure!.avgSpreadBps > 0);
    assert.ok(Math.abs(tickReport.microstructure!.volumeImbalancePct - 33.33) < 0.05);
  });
}

main();
