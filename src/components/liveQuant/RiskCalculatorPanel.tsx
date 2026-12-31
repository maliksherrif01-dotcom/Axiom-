/**
 * AXIOM Live Quant — Capital-Aware Risk Management Calculator
 *
 * Strictly separated from Signal Engine:
 *  - Signal strength NEVER increases risk percentage or leverage.
 *  - Server-side authoritative validation enforces portfolio governance limits.
 *  - Research-only: zero order execution.
 */

import React, { useState, useEffect } from 'react';
import { ShieldCheck, ShieldAlert, Calculator } from 'lucide-react';
import {
  calculateCapitalAwareRisk,
  GovernanceEvaluation,
  RiskCalculationResult,
} from '../../lib/liveQuant/riskEngine';
import { getInstrumentSpec, LiveInstrument, MarketType, TradingHorizon } from '../../lib/liveQuant/types';
import { parseJsonSafe } from '../../lib/authFetch';
import type { BrokerAccountSummary } from './BrokerAccountsPanel';

interface RiskCalculatorPanelProps {
  instrument: LiveInstrument;
  marketType: MarketType;
  horizon: TradingHorizon;
  livePrice: number | null;
  signalStrength: number;
  selectedBrokerAccount?: BrokerAccountSummary | null;
  onGovernanceUpdated?: () => void;
}

export const RiskCalculatorPanel: React.FC<RiskCalculatorPanelProps> = ({
  instrument,
  marketType,
  horizon,
  livePrice,
  signalStrength,
  selectedBrokerAccount = null,
  onGovernanceUpdated,
}) => {
  const spec = getInstrumentSpec('BINANCE', marketType, instrument);
  const canUseAccountFreeMargin = Boolean(
    selectedBrokerAccount &&
      selectedBrokerAccount.connectionStatus === 'CONNECTED' &&
      selectedBrokerAccount.freeMargin !== null &&
      selectedBrokerAccount.freeMargin > 0
  );
  const [capitalMode, setCapitalMode] = useState<'MANUAL' | 'ACCOUNT_FREE_MARGIN'>('MANUAL');

  const [accountCapital, setAccountCapital] = useState(10000);
  const [accountCurrency, setAccountCurrency] = useState('USDT');
  const [riskPercent, setRiskPercent] = useState(1.0);
  const [maxPermittedLeverage, setMaxPermittedLeverage] = useState(marketType === 'FUTURES' ? 10 : 1);
  const [actualAvailableLeverage, setActualAvailableLeverage] = useState(marketType === 'FUTURES' ? 10 : 1);
  const [entryPrice, setEntryPrice] = useState<string>(livePrice ? livePrice.toFixed(spec.priceDecimals) : '');
  const [stopPrice, setStopPrice] = useState<string>(
    livePrice ? (livePrice * 0.99).toFixed(spec.priceDecimals) : ''
  );
  const [targetPrice, setTargetPrice] = useState<string>(
    livePrice ? (livePrice * 1.02).toFixed(spec.priceDecimals) : ''
  );
  const [roundTripFeePct, setRoundTripFeePct] = useState((spec.defaultTakerFeeBps * 2) / 100);
  const [estimatedSlippagePct, setEstimatedSlippagePct] = useState(0.04);
  const [fundingCostPct, setFundingCostPct] = useState(marketType === 'FUTURES' ? 0.02 : 0);
  const [rejectWeakSignals, setRejectWeakSignals] = useState(false);
  const [minSignalStrength, setMinSignalStrength] = useState(30);

  const [serverRisk, setServerRisk] = useState<RiskCalculationResult | null>(null);
  const [governance, setGovernance] = useState<GovernanceEvaluation | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lastAssessmentId, setLastAssessmentId] = useState<string | null>(null);

  // Sync defaults when switching Spot vs Futures or instrument
  useEffect(() => {
    setMaxPermittedLeverage(marketType === 'FUTURES' ? 10 : 1);
    setActualAvailableLeverage(marketType === 'FUTURES' ? 10 : 1);
    setRoundTripFeePct((spec.defaultTakerFeeBps * 2) / 100);
    setFundingCostPct(marketType === 'FUTURES' ? 0.02 : 0);
    if (livePrice && livePrice > 0) {
      setEntryPrice(livePrice.toFixed(spec.priceDecimals));
      setStopPrice((livePrice * 0.99).toFixed(spec.priceDecimals));
      setTargetPrice((livePrice * 1.02).toFixed(spec.priceDecimals));
    }
  }, [instrument, marketType]);

  // Reset to Manual if selected account disconnects or lacks synced freeMargin
  useEffect(() => {
    if (capitalMode === 'ACCOUNT_FREE_MARGIN' && !canUseAccountFreeMargin) {
      setCapitalMode('MANUAL');
    } else if (capitalMode === 'ACCOUNT_FREE_MARGIN' && selectedBrokerAccount?.freeMargin) {
      setAccountCapital(selectedBrokerAccount.freeMargin);
      if (selectedBrokerAccount.currency) setAccountCurrency(selectedBrokerAccount.currency);
      setServerRisk(null);
    }
  }, [capitalMode, canUseAccountFreeMargin, selectedBrokerAccount?.accountId, selectedBrokerAccount?.freeMargin, selectedBrokerAccount?.currency]);

  // Fill empty entry/stop once first live price arrives
  useEffect(() => {
    if ((!entryPrice || Number(entryPrice) <= 0) && livePrice && livePrice > 0) {
      setEntryPrice(livePrice.toFixed(spec.priceDecimals));
      setStopPrice((livePrice * 0.99).toFixed(spec.priceDecimals));
      setTargetPrice((livePrice * 1.02).toFixed(spec.priceDecimals));
    }
  }, [livePrice]);

  // Instant local preview (strictly identical formula to server)
  const localPreview = calculateCapitalAwareRisk({
    exchange: 'BINANCE',
    marketType,
    instrument,
    horizon,
    accountCapital,
    accountCurrency,
    riskPercent,
    maxPermittedLeverage,
    actualAvailableLeverage,
    entryPrice: Number(entryPrice),
    stopPrice: Number(stopPrice),
    targetPrice: targetPrice.trim() ? Number(targetPrice) : null,
    roundTripFeePct,
    estimatedSlippagePct,
    fundingCostPct,
    signalStrength,
    rejectWeakSignals,
    minSignalStrength,
  });

  const displayRisk = serverRisk || localPreview;

  const handleValidateOnServer = async () => {
    setSubmitting(true);
    setStatusError(null);
    try {
      const resp = await fetch('/api/live-quant/risk/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instrument,
          marketType,
          horizon,
          accountCapital,
          accountCurrency,
          riskPercent,
          maxPermittedLeverage,
          actualAvailableLeverage,
          entryPrice: Number(entryPrice),
          stopPrice: Number(stopPrice),
          targetPrice: targetPrice.trim() ? Number(targetPrice) : null,
          roundTripFeePct,
          estimatedSlippagePct,
          fundingCostPct,
          signalStrength,
          rejectWeakSignals,
          minSignalStrength,
          capitalSource: capitalMode,
          brokerAccountId: selectedBrokerAccount?.accountId || null,
          persist: true,
        }),
      });
      const { data, errorMessage } = await parseJsonSafe<any>(resp);
      if (!resp.ok || !data) {
        throw new Error(errorMessage || 'Server validation failed.');
      }
      setServerRisk(data.risk);
      setGovernance(data.governance);
      setLastAssessmentId(data.assessmentId);
      onGovernanceUpdated?.();
    } catch (err: any) {
      setStatusError(err?.message || 'Failed to validate risk on server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">Capital-Aware Risk & Position Sizing</h3>
          <div className="text-[11px] text-slate-400">
            {spec.displayName} · Qty step {spec.qtyStepSize} · Signal strength ({signalStrength}/100) cannot increase risk budget
          </div>
        </div>
        <div className="flex items-center gap-2">
          {livePrice && livePrice > 0 && (
            <button
              type="button"
              onClick={() => {
                setEntryPrice(livePrice.toFixed(spec.priceDecimals));
                setStopPrice((livePrice * 0.99).toFixed(spec.priceDecimals));
                setTargetPrice((livePrice * 1.02).toFixed(spec.priceDecimals));
                setServerRisk(null);
              }}
              className="px-2.5 py-1.5 text-xs text-slate-300 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-md cursor-pointer"
            >
              Use Live Price
            </button>
          )}
          <button
            type="button"
            onClick={handleValidateOnServer}
            disabled={submitting}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-md cursor-pointer"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>{submitting ? 'Validating...' : 'Validate & Log Risk'}</span>
          </button>
        </div>
      </div>

      {/* Capital Source Selector (Manual vs Synced Account Free Margin) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-950/70 border border-slate-800/80 rounded px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500">Capital Source:</span>
          <button
            type="button"
            onClick={() => setCapitalMode('MANUAL')}
            className={`px-2 py-0.5 rounded cursor-pointer ${
              capitalMode === 'MANUAL' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Manual Research Capital
          </button>
          <button
            type="button"
            disabled={!canUseAccountFreeMargin}
            onClick={() => setCapitalMode('ACCOUNT_FREE_MARGIN')}
            className={`px-2 py-0.5 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              capitalMode === 'ACCOUNT_FREE_MARGIN'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title={
              canUseAccountFreeMargin
                ? 'Uses synced freeMargin (NOT balance)'
                : 'Requires a connected MetaApi account with synced free margin'
            }
          >
            {selectedBrokerAccount
              ? `Synced Free Margin (${selectedBrokerAccount.displayName})`
              : 'Synced Free Margin (No account)'}
          </button>
        </div>
        <span className="text-slate-500">
          {selectedBrokerAccount
            ? canUseAccountFreeMargin
              ? `Free Margin: ${selectedBrokerAccount.freeMargin?.toFixed(2)} ${selectedBrokerAccount.currency || ''} · Balance: ${selectedBrokerAccount.balance?.toFixed(2) ?? '—'} (balance ≠ available margin)`
              : `${selectedBrokerAccount.displayName}: ${selectedBrokerAccount.connectionStatus} (sync required before using capital)`
            : 'Using manual capital — balance is never assumed equal to available margin.'}
        </span>
      </div>

      {/* Inputs Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Account Capital</span>
          <input
            type="number"
            min="1"
            disabled={capitalMode === 'ACCOUNT_FREE_MARGIN'}
            value={accountCapital}
            onChange={(e) => {
              setAccountCapital(Number(e.target.value) || 0);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono disabled:opacity-60"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Currency</span>
          <input
            type="text"
            value={accountCurrency}
            onChange={(e) => setAccountCurrency(e.target.value.toUpperCase().slice(0, 6))}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Risk % / Position</span>
          <input
            type="number"
            step="0.1"
            min="0.05"
            max="20"
            value={riskPercent}
            onChange={(e) => {
              setRiskPercent(Number(e.target.value) || 0);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Max Leverage (x)</span>
          <input
            type="number"
            step="1"
            min="1"
            max={spec.maxExchangeLeverage}
            value={maxPermittedLeverage}
            onChange={(e) => {
              setMaxPermittedLeverage(Number(e.target.value) || 1);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Avail. Leverage (x)</span>
          <input
            type="number"
            step="1"
            min="1"
            max={spec.maxExchangeLeverage}
            value={actualAvailableLeverage}
            onChange={(e) => {
              setActualAvailableLeverage(Number(e.target.value) || 1);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Entry Price</span>
          <input
            type="number"
            step={spec.priceTickSize}
            value={entryPrice}
            onChange={(e) => {
              setEntryPrice(e.target.value);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Stop-Loss Price</span>
          <input
            type="number"
            step={spec.priceTickSize}
            value={stopPrice}
            onChange={(e) => {
              setStopPrice(e.target.value);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Target (optional)</span>
          <input
            type="number"
            step={spec.priceTickSize}
            value={targetPrice}
            onChange={(e) => {
              setTargetPrice(e.target.value);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Round-Trip Fee %</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={roundTripFeePct}
            onChange={(e) => {
              setRoundTripFeePct(Number(e.target.value) || 0);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Slippage Est. %</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={estimatedSlippagePct}
            onChange={(e) => {
              setEstimatedSlippagePct(Number(e.target.value) || 0);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono"
          />
        </label>
        <label className="flex flex-col gap-1 text-slate-400">
          <span>Funding Est. %</span>
          <input
            type="number"
            step="0.01"
            min="0"
            disabled={!spec.hasFundingRate}
            value={fundingCostPct}
            onChange={(e) => {
              setFundingCostPct(Number(e.target.value) || 0);
              setServerRisk(null);
            }}
            className="bg-slate-950 border border-slate-800 rounded px-2 py-1.5 text-slate-100 font-mono disabled:opacity-40"
          />
        </label>
        <div className="flex flex-col justify-end gap-1">
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={rejectWeakSignals}
              onChange={(e) => {
                setRejectWeakSignals(e.target.checked);
                setServerRisk(null);
              }}
              className="accent-cyan-400"
            />
            <span>Reject &lt;{minSignalStrength} strength</span>
          </label>
          {rejectWeakSignals && (
            <input
              type="number"
              min="5"
              max="95"
              value={minSignalStrength}
              onChange={(e) => setMinSignalStrength(Number(e.target.value) || 30)}
              className="bg-slate-950 border border-slate-800 rounded px-2 py-0.5 text-[11px] text-slate-100 font-mono"
            />
          )}
        </div>
      </div>

      {/* Output Summary Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-x-4 gap-y-3 py-3 border-y border-slate-800 text-xs">
        <div>
          <div className="text-slate-500">Risk Budget</div>
          <div className="font-mono text-sm text-white">
            {displayRisk.riskBudget.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Position Qty ({displayRisk.direction})</div>
          <div className="font-mono text-sm text-cyan-300">
            {displayRisk.finalQuantity.toFixed(spec.qtyDecimals)} {spec.baseAsset}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Position Notional</div>
          <div className="font-mono text-sm text-white">
            {displayRisk.notional.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Required Margin</div>
          <div className="font-mono text-sm text-white">
            {displayRisk.requiredMargin.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Effective Leverage</div>
          <div className="font-mono text-sm text-white">{displayRisk.effectiveLeverage.toFixed(2)}x</div>
        </div>
        <div>
          <div className="text-slate-500">Est. Loss at Stop</div>
          <div className="font-mono text-sm text-rose-400">
            {displayRisk.stopLossExposure.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Est. Tx Costs</div>
          <div className="font-mono text-slate-200">
            {displayRisk.estimatedTransactionCosts.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Remaining Capital</div>
          <div className="font-mono text-slate-200">
            {displayRisk.remainingCapitalAfterMargin.toFixed(2)} {displayRisk.accountCurrency}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Reward / Risk</div>
          <div className="font-mono text-slate-200">
            {displayRisk.rewardToRiskRatio !== null ? `${displayRisk.rewardToRiskRatio.toFixed(2)}R` : '—'}
          </div>
        </div>
        <div>
          <div className="text-slate-500">Limiting Factor</div>
          <div className="font-mono text-slate-200">
            {displayRisk.limitingFactor === 'LEVERAGE_CAP'
              ? 'Leverage Cap'
              : displayRisk.limitingFactor === 'RISK_BUDGET'
              ? 'Risk Budget'
              : '—'}
          </div>
        </div>
        {spec.hasFundingRate && (
          <div>
            <div className="text-slate-500">Est. Liq. Price</div>
            <div className="font-mono text-amber-300">
              {displayRisk.estimatedLiquidationPrice !== null ? displayRisk.estimatedLiquidationPrice : 'N/A (1x)'}
            </div>
          </div>
        )}
        <div>
          <div className="text-slate-500">Governance Status</div>
          <div
            className={`font-mono font-semibold flex items-center gap-1 ${
              governance?.status === 'APPROVED'
                ? 'text-emerald-400'
                : governance?.status === 'BLOCKED' || !displayRisk.valid
                ? 'text-rose-400'
                : 'text-slate-400'
            }`}
          >
            {governance?.status === 'APPROVED' ? (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>APPROVED</span>
              </>
            ) : governance?.status === 'BLOCKED' || !displayRisk.valid ? (
              <>
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>BLOCKED</span>
              </>
            ) : (
              <span>Preview only</span>
            )}
          </div>
        </div>
      </div>

      {/* Validation Errors, Breaches & Warnings */}
      {(statusError || displayRisk.validationErrors.length > 0 || (governance && governance.breaches.length > 0)) && (
        <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md p-3 space-y-1">
          {statusError && <div>{statusError}</div>}
          {displayRisk.validationErrors.map((e, i) => (
            <div key={`ve-${i}`}>{e}</div>
          ))}
          {governance?.breaches.map((b, i) => (
            <div key={`gb-${i}`}>Governance breach: {b}</div>
          ))}
        </div>
      )}

      {(displayRisk.warnings.length > 0 || (governance && governance.warnings.length > 0)) && (
        <div className="text-[11px] text-amber-300 space-y-0.5">
          {displayRisk.warnings.map((w, i) => (
            <div key={`w-${i}`}>Warning: {w}</div>
          ))}
          {governance?.warnings.map((w, i) => (
            <div key={`gw-${i}`}>Portfolio note: {w}</div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          Initial margin is not maximum loss · Leverage never reduces price risk · Stops do not guarantee execution price.
        </span>
        {lastAssessmentId && <span className="font-mono text-slate-400">Logged: {lastAssessmentId}</span>}
      </div>
    </div>
  );
};
