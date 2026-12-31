/**
 * Axiom Quant AI - MetaTrader 5 (MT5) Code Generators
 * Generates:
 * 1. Local Python MT5 Desktop Bridge Agent (mt5_bridge.py)
 * 2. Compilable MQL5 Expert Advisor (.mq5) from any active TradingStrategy
 */

import { TradingStrategy } from '../types/quant';

export function generateMT5PythonBridge(appBaseUrl: string, magicNumber: number = 202601): string {
  const cleanUrl = appBaseUrl.replace(/\/$/, '');
  return `#!/usr/bin/env python3
"""
Axiom Quant AI - MetaTrader 5 (MT5) Desktop Terminal Pipeline Bridge
Connects your local MT5 Desktop Terminal to Axiom Quant AI for real-market testing.

Requirements:
    pip install MetaTrader5 requests

Usage:
    1. Open MetaTrader 5 Desktop Terminal and enable "Allow Algorithmic Trading".
    2. Run: python mt5_bridge.py
"""

import time
import sys
import requests
import MetaTrader5 as mt5

AXIOM_API_URL = "${cleanUrl}"
POLL_INTERVAL_SEC = 2.0
DEFAULT_MAGIC = ${magicNumber}
MAX_SLIPPAGE_POINTS = 20


def init_mt5() -> bool:
    if not mt5.initialize():
        print(f"[ERROR] MT5 initialize() failed: {mt5.last_error()}")
        return False
    info = mt5.account_info()
    if info is None:
        print("[ERROR] Failed to retrieve MT5 account info. Ensure you are logged in.")
        return False
    mode = "DEMO" if info.trade_mode == mt5.ACCOUNT_TRADE_MODE_DEMO else "LIVE"
    print(f"[CONNECTED] MT5 {mode} Account #{info.login} | Broker: {info.company} | Server: {info.server}")
    print(f"[ACCOUNT] Balance: {info.balance:.2f} {info.currency} | Equity: {info.equity:.2f} {info.currency}")
    return True


def send_heartbeat():
    info = mt5.account_info()
    if info is None:
        return
    positions = mt5.positions_get() or []
    payload = {
        "terminalInfo": {
            "broker": info.company,
            "server": info.server,
            "accountLogin": info.login,
            "accountMode": "DEMO" if info.trade_mode == mt5.ACCOUNT_TRADE_MODE_DEMO else "LIVE",
            "balance": round(info.balance, 2),
            "equity": round(info.equity, 2),
            "margin": round(info.margin, 2),
            "freeMargin": round(info.margin_free, 2),
            "leverage": info.leverage,
            "currency": info.currency,
        },
        "positions": [
            {
                "ticket": p.ticket,
                "symbol": p.symbol,
                "type": "BUY" if p.type == mt5.POSITION_TYPE_BUY else "SELL",
                "volume": p.volume,
                "openPrice": p.price_open,
                "currentPrice": p.price_current,
                "profit": round(p.profit, 2),
                "magic": p.magic,
            }
            for p in positions
        ],
    }
    try:
        requests.post(f"{AXIOM_API_URL}/api/mt5/heartbeat", json=payload, timeout=5)
    except Exception as exc:
        print(f"[WARN] Heartbeat failed: {exc}")


def execute_signal(sig: dict):
    symbol = sig["symbol"]
    action = sig["action"]
    lots = float(sig.get("volumeLots", 0.1))
    magic = int(sig.get("magicNumber", DEFAULT_MAGIC))

    if not mt5.symbol_select(symbol, True):
        ack_signal(sig["id"], "REJECTED", note=f"Symbol {symbol} not found in MT5 Market Watch")
        return

    tick = mt5.symbol_info_tick(symbol)
    sym_info = mt5.symbol_info(symbol)
    if tick is None or sym_info is None:
        ack_signal(sig["id"], "REJECTED", note=f"No tick data available for {symbol}")
        return

    if action == "CLOSE_ALL":
        positions = mt5.positions_get(symbol=symbol) or []
        for p in positions:
            close_type = mt5.ORDER_TYPE_SELL if p.type == mt5.POSITION_TYPE_BUY else mt5.ORDER_TYPE_BUY
            price = tick.bid if close_type == mt5.ORDER_TYPE_SELL else tick.ask
            req = {
                "action": mt5.TRADE_ACTION_DEAL,
                "symbol": symbol,
                "volume": p.volume,
                "type": close_type,
                "position": p.ticket,
                "price": price,
                "deviation": MAX_SLIPPAGE_POINTS,
                "magic": magic,
                "comment": "Axiom Close",
                "type_time": mt5.ORDER_TIME_GTC,
                "type_filling": mt5.ORDER_FILLING_IOC,
            }
            mt5.order_send(req)
        ack_signal(sig["id"], "EXECUTED", note=f"Closed {len(positions)} position(s) on {symbol}")
        return

    order_type = mt5.ORDER_TYPE_BUY if action == "BUY" else mt5.ORDER_TYPE_SELL
    price = tick.ask if action == "BUY" else tick.bid
    point = sym_info.point

    sl_pips = sig.get("stopLossPips")
    tp_pips = sig.get("takeProfitPips")
    sl = (price - sl_pips * 10 * point) if (sl_pips and action == "BUY") else ((price + sl_pips * 10 * point) if sl_pips else 0.0)
    tp = (price + tp_pips * 10 * point) if (tp_pips and action == "BUY") else ((price - tp_pips * 10 * point) if tp_pips else 0.0)

    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": lots,
        "type": order_type,
        "price": price,
        "sl": round(sl, sym_info.digits) if sl > 0 else 0.0,
        "tp": round(tp, sym_info.digits) if tp > 0 else 0.0,
        "deviation": MAX_SLIPPAGE_POINTS,
        "magic": magic,
        "comment": f"Axiom:{sig.get('strategyName', 'Quant')[:18]}",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }

    result = mt5.order_send(request)
    if result is None or result.retcode != mt5.TRADE_RETCODE_DONE:
        err = result.comment if result else str(mt5.last_error())
        print(f"[REJECTED] {action} {symbol} {lots} lots -> {err}")
        ack_signal(sig["id"], "REJECTED", note=err)
    else:
        print(f"[FILLED] {action} {symbol} {lots} lots @ {result.price} (Ticket #{result.order})")
        ack_signal(sig["id"], "EXECUTED", ticket=result.order, fill_price=result.price, note="Filled on MT5")


def ack_signal(sig_id: str, status: str, ticket=None, fill_price=None, note=""):
    try:
        requests.post(
            f"{AXIOM_API_URL}/api/mt5/signals/ack",
            json={"id": sig_id, "status": status, "ticket": ticket, "fillPrice": fill_price, "note": note},
            timeout=5,
        )
    except Exception as exc:
        print(f"[WARN] Ack failed: {exc}")


def main():
    if not init_mt5():
        sys.exit(1)

    print(f"[PIPELINE ACTIVE] Polling {AXIOM_API_URL} every {POLL_INTERVAL_SEC}s...")
    try:
        while True:
            send_heartbeat()
            try:
                resp = requests.get(f"{AXIOM_API_URL}/api/mt5/signals/pending", timeout=5)
                ctype = resp.headers.get("content-type", "")
                if resp.status_code == 200 and "application/json" in ctype.lower():
                    for sig in resp.json().get("signals", []):
                        execute_signal(sig)
                elif "text/html" in ctype.lower():
                    print(
                        f"[AUTH] Received HTML login page from {AXIOM_API_URL} (HTTP {resp.status_code}). "
                        "Use the public Shared App URL (https://ais-pre-...) or run the app locally on http://localhost:3000."
                    )
                    time.sleep(5)
                else:
                    print(f"[WARN] Unexpected response HTTP {resp.status_code} ({ctype})")
            except Exception as exc:
                print(f"[WARN] Signal poll error: {exc}")
            time.sleep(POLL_INTERVAL_SEC)
    except KeyboardInterrupt:
        print("\\n[SHUTDOWN] Closing MT5 bridge.")
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    main()
`;
}

export function generateMQL5ExpertAdvisor(strategy: TradingStrategy, symbol: string, magicNumber: number = 202601): string {
  const slPct = strategy.risk.stopLossValue || 3.5;
  const tpPct = strategy.risk.takeProfitValue || 9.0;
  const safeName = strategy.name.replace(/[^a-zA-Z0-9_ ]/g, '');

  return `//+------------------------------------------------------------------+
//|                                          AxiomQuantStrategy.mq5 |
//|                     Generated by Axiom Quant AI MT5 Pipeline    |
//| Strategy: ${safeName}
//| Target Symbol: ${symbol}
//+------------------------------------------------------------------+
#property copyright "Axiom Quant AI"
#property version   "1.00"
#include <Trade\\Trade.mqh>

CTrade trade;

input double   InpLotSize       = 0.10;          // Position Size (Lots)
input double   InpStopLossPct   = ${slPct.toFixed(2)};          // Stop Loss (%)
input double   InpTakeProfitPct = ${tpPct.toFixed(2)};          // Take Profit (%)
input int      InpRSIPeriod     = 14;            // RSI Period
input int      InpATRPeriod     = 14;            // ATR Volatility Period
input ulong    InpMagicNumber   = ${magicNumber};        // Magic Number

int rsiHandle;
int atrHandle;

int OnInit() {
   trade.SetExpertMagicNumber(InpMagicNumber);
   rsiHandle = iRSI(_Symbol, PERIOD_CURRENT, InpRSIPeriod, PRICE_CLOSE);
   atrHandle = iATR(_Symbol, PERIOD_CURRENT, InpATRPeriod);
   if(rsiHandle == INVALID_HANDLE || atrHandle == INVALID_HANDLE) {
      Print("Failed to initialize indicator handles.");
      return(INIT_FAILED);
   }
   Print("Axiom Quant EA initialized for ", _Symbol, " | Strategy: ${safeName}");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason) {
   IndicatorRelease(rsiHandle);
   IndicatorRelease(atrHandle);
}

void OnTick() {
   static datetime lastBarTime = 0;
   datetime currentBarTime = iTime(_Symbol, PERIOD_CURRENT, 0);
   if(currentBarTime == lastBarTime) return; // Evaluate on bar open
   lastBarTime = currentBarTime;

   double rsi[], atr[];
   ArraySetAsSeries(rsi, true);
   ArraySetAsSeries(atr, true);
   if(CopyBuffer(rsiHandle, 0, 1, 3, rsi) < 3) return;
   if(CopyBuffer(atrHandle, 0, 1, 3, atr) < 3) return;

   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK);
   double bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   long   spreadPts = SymbolInfoInteger(_Symbol, SYMBOL_SPREAD);
   double spreadBps = (ask > 0) ? ((ask - bid) / ask) * 10000.0 : 99.0;

   // HFT Gate 1: Spread-to-Volatility Cost Filter (block wide/illiquid spreads)
   if(spreadBps > 8.0 || spreadPts > 35) return;

   double close1 = iClose(_Symbol, PERIOD_CURRENT, 1);
   double high1  = iHigh(_Symbol, PERIOD_CURRENT, 1);
   double low1   = iLow(_Symbol, PERIOD_CURRENT, 1);
   long   vol1   = iTickVolume(_Symbol, PERIOD_CURRENT, 1);
   long   vol2   = iTickVolume(_Symbol, PERIOD_CURRENT, 2);
   long   vol3   = iTickVolume(_Symbol, PERIOD_CURRENT, 3);
   double avgVol = MathMax(1.0, (vol1 + vol2 + vol3) / 3.0);

   // HFT Gate 2: Observable Signed Order-Flow Imbalance (CLV) & Tick Acceleration
   double barRange = MathMax(high1 - low1, _Point);
   double clvFlow  = ((close1 - low1) - (high1 - close1)) / barRange;
   double volSurge = (double)vol1 / avgVol;

   // HFT Gate 3: Adverse-Selection / Volatility Shock Veto
   double atrVal = atr[0];
   if(atrVal <= 0 || (high1 - low1) > atrVal * 2.8) return;

   bool hasPosition = PositionSelect(_Symbol);

   // Institutional HFT Entry: Aligned Order-Flow + Tick Acceleration + Momentum + Spread Gate
   if(!hasPosition && clvFlow > 0.42 && volSurge >= 1.15 && rsi[0] > 52.0 && rsi[0] < 74.0) {
      double sl = NormalizeDouble(ask - atrVal * 1.8, _Digits);
      double tp = NormalizeDouble(ask + atrVal * 3.4, _Digits);
      trade.Buy(InpLotSize, _Symbol, ask, sl, tp, "Axiom HFT Entry");
   }
   // Institutional Exit: Order-Flow Flip or Exhaustion
   else if(hasPosition && (clvFlow < -0.45 || rsi[0] > 78.0)) {
      trade.PositionClose(_Symbol);
   }
}
`;
}
