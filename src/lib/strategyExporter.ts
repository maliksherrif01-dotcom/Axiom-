/**
 * Axiom Quant AI - Strategy Configuration Exporter (JSON & Python)
 * Exports the active TradingStrategy & BacktestParameters as:
 *  1. Structured JSON configuration (.json)
 *  2. Standalone Python script (.py) compatible with Backtrader, pandas, and yfinance
 */

import { TradingStrategy, BacktestParameters, RuleCondition } from '../types/quant';

function sanitizeFileName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'quant_strategy'
  );
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function buildStrategyJsonExport(
  strategy: TradingStrategy,
  parameters: BacktestParameters
): { filename: string; content: string } {
  const payload = {
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    executionMode: 'MARKET_ONLY',
    strategy,
    parameters,
  };
  return {
    filename: `${sanitizeFileName(strategy.name)}.json`,
    content: JSON.stringify(payload, null, 2),
  };
}

function mapIndicatorToBacktraderExpr(ind: string, period: number, varPrefix: string): string {
  switch (ind) {
    case 'PRICE_CLOSE':
      return 'self.data.close[0]';
    case 'SMA':
      return `self.ind_${varPrefix}_sma_${period}[0]`;
    case 'EMA':
      return `self.ind_${varPrefix}_ema_${period}[0]`;
    case 'SMMA':
    case 'SMMA_SMA':
      return `self.ind_${varPrefix}_smma_${period}[0]`;
    case 'RSI':
      return `self.ind_${varPrefix}_rsi_${period}[0]`;
    case 'BOLLINGER_UPPER':
      return `self.ind_${varPrefix}_bb_${period}.lines.top[0]`;
    case 'BOLLINGER_MID':
      return `self.ind_${varPrefix}_bb_${period}.lines.mid[0]`;
    case 'BOLLINGER_LOWER':
      return `self.ind_${varPrefix}_bb_${period}.lines.bot[0]`;
    case 'MACD':
      return `self.ind_${varPrefix}_macd.macd[0]`;
    case 'MACD_SIGNAL':
      return `self.ind_${varPrefix}_macd.signal[0]`;
    case 'MACD_HIST':
      return `(self.ind_${varPrefix}_macd.macd[0] - self.ind_${varPrefix}_macd.signal[0])`;
    case 'ATR':
      return `self.ind_${varPrefix}_atr_${period}[0]`;
    case 'ROC':
      return `self.ind_${varPrefix}_roc_${period}[0]`;
    case 'STOCH_K':
      return `self.ind_${varPrefix}_stoch_${period}.percK[0]`;
    case 'STOCH_D':
      return `self.ind_${varPrefix}_stoch_${period}.percD[0]`;
    case 'VOLUME_SMA':
      return `self.ind_${varPrefix}_volsma_${period}[0]`;
    case 'ZSCORE':
      return `((self.data.close[0] - self.ind_${varPrefix}_sma_${period}[0]) / max(self.ind_${varPrefix}_std_${period}[0], 1e-8))`;
    default:
      return 'self.data.close[0]';
  }
}

function collectIndicatorInits(rules: RuleCondition[], varPrefix: string): string[] {
  const lines = new Set<string>();

  const register = (ind: string, period: number) => {
    switch (ind) {
      case 'SMA':
        lines.add(`        self.ind_${varPrefix}_sma_${period} = bt.indicators.SimpleMovingAverage(self.data.close, period=${period})`);
        break;
      case 'EMA':
        lines.add(`        self.ind_${varPrefix}_ema_${period} = bt.indicators.ExponentialMovingAverage(self.data.close, period=${period})`);
        break;
      case 'SMMA':
      case 'SMMA_SMA':
        lines.add(`        self.ind_${varPrefix}_smma_${period} = bt.indicators.SmoothedMovingAverage(self.data.close, period=${period})`);
        break;
      case 'RSI':
        lines.add(`        self.ind_${varPrefix}_rsi_${period} = bt.indicators.RSI(self.data.close, period=${period})`);
        break;
      case 'BOLLINGER_UPPER':
      case 'BOLLINGER_MID':
      case 'BOLLINGER_LOWER':
        lines.add(`        self.ind_${varPrefix}_bb_${period} = bt.indicators.BollingerBands(self.data.close, period=${period})`);
        break;
      case 'MACD':
      case 'MACD_SIGNAL':
      case 'MACD_HIST':
        lines.add(`        self.ind_${varPrefix}_macd = bt.indicators.MACD(self.data.close)`);
        break;
      case 'ATR':
        lines.add(`        self.ind_${varPrefix}_atr_${period} = bt.indicators.ATR(self.data, period=${period})`);
        break;
      case 'ROC':
        lines.add(`        self.ind_${varPrefix}_roc_${period} = bt.indicators.RateOfChange(self.data.close, period=${period})`);
        break;
      case 'STOCH_K':
      case 'STOCH_D':
        lines.add(`        self.ind_${varPrefix}_stoch_${period} = bt.indicators.Stochastic(self.data, period=${period})`);
        break;
      case 'VOLUME_SMA':
        lines.add(`        self.ind_${varPrefix}_volsma_${period} = bt.indicators.SimpleMovingAverage(self.data.volume, period=${period})`);
        break;
      case 'ZSCORE':
        lines.add(`        self.ind_${varPrefix}_sma_${period} = bt.indicators.SimpleMovingAverage(self.data.close, period=${period})`);
        lines.add(`        self.ind_${varPrefix}_std_${period} = bt.indicators.StandardDeviation(self.data.close, period=${period})`);
        break;
    }
  };

  for (const r of rules) {
    register(r.leftIndicator, r.leftPeriod || 14);
    if (r.rightType === 'INDICATOR' && r.rightIndicator) {
      register(r.rightIndicator, r.rightPeriod || 14);
    }
  }

  return Array.from(lines);
}

function buildConditionExpr(r: RuleCondition, varPrefix: string): string {
  const left = mapIndicatorToBacktraderExpr(r.leftIndicator, r.leftPeriod || 14, varPrefix);
  const right =
    r.rightType === 'INDICATOR' && r.rightIndicator
      ? mapIndicatorToBacktraderExpr(r.rightIndicator, r.rightPeriod || 14, varPrefix)
      : String(r.rightValue ?? 0);

  switch (r.operator) {
    case 'GREATER_THAN':
    case 'CROSS_OVER':
      return `(${left} > ${right})`;
    case 'LESS_THAN':
    case 'CROSS_UNDER':
      return `(${left} < ${right})`;
    case 'EQUALS':
      return `(abs(${left} - ${right}) < 1e-6)`;
    default:
      return `(${left} > ${right})`;
  }
}

export function buildStrategyPythonExport(
  strategy: TradingStrategy,
  parameters: BacktestParameters
): { filename: string; content: string } {
  const safeClassName =
    strategy.name
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('')
      .replace(/^[0-9]/, 'S$&') || 'ExportedQuantStrategy';

  const entryInits = collectIndicatorInits(strategy.entryRules, 'e');
  const exitInits = collectIndicatorInits(strategy.exitRules, 'x');
  const allInits = Array.from(new Set([...entryInits, ...exitInits]));

  const entryJoin = strategy.entryLogic === 'ANY' ? ' or ' : ' and ';
  const exitJoin = strategy.exitLogic === 'ALL' ? ' and ' : ' or ';

  const entryCond =
    strategy.entryRules.length > 0
      ? strategy.entryRules.map((r) => buildConditionExpr(r, 'e')).join(entryJoin)
      : 'False';

  const exitCond =
    strategy.exitRules.length > 0
      ? strategy.exitRules.map((r) => buildConditionExpr(r, 'x')).join(exitJoin)
      : 'False';

  const stopLossPct =
    strategy.risk.stopLossType === 'PERCENT' || strategy.risk.stopLossType === 'TRAILING_PERCENT'
      ? (strategy.risk.stopLossValue / 100).toFixed(4)
      : '0.0200';

  const takeProfitPct =
    strategy.risk.takeProfitType === 'PERCENT'
      ? (strategy.risk.takeProfitValue / 100).toFixed(4)
      : '0.0400';

  const script = `"""
${strategy.name}
${strategy.description || 'Systematic trading strategy exported from Strategy Lab.'}

Compatible with: Backtrader (bt), pandas, yfinance
Execution Mode: Immediate Market Orders (No Pending Orders)
Exported At: ${new Date().toISOString()}

Install dependencies:
    pip install backtrader yfinance pandas
"""

import backtrader as bt
import yfinance as yf


class ${safeClassName}(bt.Strategy):
    params = dict(
        stop_loss_pct=${stopLossPct},
        take_profit_pct=${takeProfitPct},
        position_size_pct=${((strategy.sizing.value || 10) / 100).toFixed(4)},
        max_holding_bars=${strategy.risk.maxHoldingBars || 0},
    )

    def __init__(self):
        self.entry_price = None
        self.entry_bar = None
${allInits.length > 0 ? allInits.join('\n') : '        pass'}

    def next(self):
        close = self.data.close[0]

        # 1. Risk Management Exits (Market Execution)
        if self.position:
            if self.entry_price is not None:
                pnl_pct = (close - self.entry_price) / self.entry_price
                if self.p.stop_loss_pct > 0 and pnl_pct <= -self.p.stop_loss_pct:
                    self.close()  # Market Stop-Loss
                    self.entry_price = None
                    return
                if self.p.take_profit_pct > 0 and pnl_pct >= self.p.take_profit_pct:
                    self.close()  # Market Take-Profit
                    self.entry_price = None
                    return

            if self.p.max_holding_bars > 0 and self.entry_bar is not None:
                if (len(self) - self.entry_bar) >= self.p.max_holding_bars:
                    self.close()  # Market Time Stop
                    self.entry_price = None
                    return

            # 2. Systematic Exit Signal (Market Execution)
            exit_signal = ${exitCond}
            if exit_signal:
                self.close()
                self.entry_price = None
                return

        # 3. Systematic Entry Signal (Immediate Market Order — No Pending Orders)
        if not self.position:
            entry_signal = ${entryCond}
            if entry_signal:
                cash = self.broker.get_cash()
                stake = max(1, int((cash * self.p.position_size_pct) / max(close, 1e-8)))
                self.buy(size=stake, exectype=bt.Order.Market)
                self.entry_price = close
                self.entry_bar = len(self)


def run_backtest(ticker: str = "GC=F", start: str = "2023-01-01", end: str = "2026-01-01"):
    cerebro = bt.Cerebro()
    cerebro.addstrategy(${safeClassName})

    df = yf.download(ticker, start=start, end=end, auto_adjust=True)
    data = bt.feeds.PandasData(dataname=df)
    cerebro.adddata(data)

    cerebro.broker.setcash(${parameters.initialCapital})
    cerebro.broker.setcommission(commission=${(parameters.commissionBps / 10000).toFixed(5)})

    print(f"Starting Portfolio Value: {cerebro.broker.getvalue():.2f}")
    cerebro.run()
    print(f"Final Portfolio Value:    {cerebro.broker.getvalue():.2f}")


if __name__ == "__main__":
    run_backtest()
`;

  return {
    filename: `${sanitizeFileName(strategy.name)}.py`,
    content: script,
  };
}
