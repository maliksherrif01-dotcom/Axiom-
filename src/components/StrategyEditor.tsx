/**
 * Axiom Quant AI - Strategy Formulation & Rule Builder Lab
 * Allows interactive configuration of systematic entry/exit rules,
 * risk management stops, position sizing models, and execution parameters.
 */

import React, { useState } from 'react';
import {
  TradingStrategy,
  RuleCondition,
  IndicatorType,
  ComparisonOperator,
  BacktestParameters,
} from '../types/quant';
import { PRESET_STRATEGIES } from '../lib/presetStrategies';
import {
  buildStrategyJsonExport,
  buildStrategyPythonExport,
  triggerFileDownload,
} from '../lib/strategyExporter';
import { Plus, Trash2, Sliders, Shield, DollarSign, Code, Check, Download, FileCode } from 'lucide-react';

interface StrategyEditorProps {
  strategy: TradingStrategy;
  onUpdateStrategy: (updated: TradingStrategy) => void;
  parameters: BacktestParameters;
  onUpdateParameters: (updated: BacktestParameters) => void;
  onRunBacktest: () => void;
  isRunning: boolean;
}

export const StrategyEditor: React.FC<StrategyEditorProps> = ({
  strategy,
  onUpdateStrategy,
  parameters,
  onUpdateParameters,
  onRunBacktest,
  isRunning,
}) => {
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState(JSON.stringify(strategy, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleExportJson = () => {
    const { filename, content } = buildStrategyJsonExport(strategy, parameters);
    triggerFileDownload(content, filename, 'application/json');
    setExportNotice(`Exported ${filename}`);
    setTimeout(() => setExportNotice(null), 3000);
  };

  const handleExportPython = () => {
    const { filename, content } = buildStrategyPythonExport(strategy, parameters);
    triggerFileDownload(content, filename, 'text/x-python');
    setExportNotice(`Exported ${filename} (Backtrader / pandas)`);
    setTimeout(() => setExportNotice(null), 3000);
  };

  const availableIndicators: { value: IndicatorType; label: string }[] = [
    { value: 'PRICE_CLOSE', label: 'Close Price' },
    { value: 'SMA', label: 'Simple Moving Average (SMA)' },
    { value: 'EMA', label: 'Exponential Moving Average (EMA)' },
    { value: 'RSI', label: 'Relative Strength Index (RSI)' },
    { value: 'BOLLINGER_UPPER', label: 'Bollinger Band Upper' },
    { value: 'BOLLINGER_MID', label: 'Bollinger Band Middle' },
    { value: 'BOLLINGER_LOWER', label: 'Bollinger Band Lower' },
    { value: 'MACD', label: 'MACD Line' },
    { value: 'MACD_SIGNAL', label: 'MACD Signal Line' },
    { value: 'MACD_HIST', label: 'MACD Histogram' },
    { value: 'ATR', label: 'Average True Range (ATR)' },
    { value: 'ZSCORE', label: 'Rolling Z-Score' },
    { value: 'ROC', label: 'Rate of Change / Momentum' },
    { value: 'STOCH_K', label: 'Stochastic %K' },
    { value: 'SMMA', label: 'Smoothed MA (SMMA)' },
    { value: 'SMMA_SMA', label: 'SMA on SMMA-15 (First Indicator)' },
    { value: 'STOCH_D', label: 'Stochastic %D' },
    { value: 'VOLUME_SMA', label: 'Volume SMA' },
  ];

  const operators: { value: ComparisonOperator; label: string }[] = [
    { value: 'GREATER_THAN', label: '> (Greater Than)' },
    { value: 'LESS_THAN', label: '< (Less Than)' },
    { value: 'CROSS_OVER', label: 'Crosses Above (Bullish Cross)' },
    { value: 'CROSS_UNDER', label: 'Crosses Below (Bearish Cross)' },
    { value: 'EQUALS', label: '== (Equals)' },
  ];

  // Load a preset
  const handleSelectPreset = (id: string) => {
    const found = PRESET_STRATEGIES.find((s) => s.id === id);
    if (found) {
      onUpdateStrategy(JSON.parse(JSON.stringify(found)));
      setJsonText(JSON.stringify(found, null, 2));
    }
  };

  // Add rule condition
  const handleAddRule = (type: 'entry' | 'exit') => {
    const newRule: RuleCondition = {
      id: `rule_${Date.now()}`,
      leftIndicator: 'RSI',
      leftPeriod: 14,
      operator: 'LESS_THAN',
      rightType: 'VALUE',
      rightValue: 30,
    };

    if (type === 'entry') {
      onUpdateStrategy({
        ...strategy,
        entryRules: [...strategy.entryRules, newRule],
      });
    } else {
      onUpdateStrategy({
        ...strategy,
        exitRules: [...strategy.exitRules, newRule],
      });
    }
  };

  // Remove rule condition
  const handleRemoveRule = (type: 'entry' | 'exit', id: string) => {
    if (type === 'entry') {
      onUpdateStrategy({
        ...strategy,
        entryRules: strategy.entryRules.filter((r) => r.id !== id),
      });
    } else {
      onUpdateStrategy({
        ...strategy,
        exitRules: strategy.exitRules.filter((r) => r.id !== id),
      });
    }
  };

  // Update rule condition field
  const handleUpdateRule = (
    type: 'entry' | 'exit',
    id: string,
    updates: Partial<RuleCondition>
  ) => {
    const rules = type === 'entry' ? strategy.entryRules : strategy.exitRules;
    const updatedRules = rules.map((r) => (r.id === id ? { ...r, ...updates } : r));

    if (type === 'entry') {
      onUpdateStrategy({ ...strategy, entryRules: updatedRules });
    } else {
      onUpdateStrategy({ ...strategy, exitRules: updatedRules });
    }
  };

  // Save raw JSON
  const handleApplyJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed.entryRules || !parsed.risk || !parsed.sizing) {
        throw new Error('Strategy must include entryRules, risk, and sizing objects');
      }
      onUpdateStrategy(parsed);
      setJsonError(null);
      setJsonMode(false);
    } catch (err: any) {
      setJsonError(err.message || 'Invalid JSON format');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Presets & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-lg bg-slate-900/70 border border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-medium text-slate-400">Institutional Template:</label>
          <select
            value={strategy.id}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-950 border border-slate-700 rounded-md text-slate-200 focus:outline-none focus:border-cyan-500 cursor-pointer"
          >
            {PRESET_STRATEGIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {exportNotice && (
            <span className="text-[11px] font-mono text-emerald-400 mr-1">{exportNotice}</span>
          )}
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportPython}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-md transition-colors cursor-pointer"
          >
            <FileCode className="w-3.5 h-3.5" />
            <span>Export Python (.py)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setJsonText(JSON.stringify(strategy, null, 2));
              setJsonMode(!jsonMode);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md transition-colors cursor-pointer"
          >
            <Code className="w-3.5 h-3.5" />
            <span>{jsonMode ? 'Visual Builder' : 'Raw JSON View'}</span>
          </button>
        </div>
      </div>

      {jsonMode ? (
        <div className="p-4 rounded-lg bg-slate-900/60 border border-slate-800 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Raw Strategy Schema (JSON)</span>
            <button
              onClick={handleApplyJson}
              className="flex items-center gap-1 px-3 py-1 text-xs font-medium bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded-md transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply Changes</span>
            </button>
          </div>
          {jsonError && (
            <div className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800 p-2 rounded">
              {jsonError}
            </div>
          )}
          <textarea
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            className="w-full h-96 p-3 bg-slate-950 border border-slate-800 rounded-md text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500 leading-relaxed"
          />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Strategy Identity & Narrative */}
          <div className="p-4 rounded-lg bg-slate-900/50 border border-slate-800 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2">
                <label className="text-[11px] font-medium text-slate-400 block mb-1">Strategy Name</label>
                <input
                  type="text"
                  value={strategy.name}
                  onChange={(e) => onUpdateStrategy({ ...strategy, name: e.target.value })}
                  className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-md text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">Direction</label>
                <select
                  value={strategy.direction}
                  onChange={(e) => onUpdateStrategy({ ...strategy, direction: e.target.value as any })}
                  className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-md text-xs text-slate-100 focus:outline-none focus:border-cyan-500 cursor-pointer"
                >
                  <option value="LONG">Long Only</option>
                  <option value="SHORT">Short Only</option>
                  <option value="LONG_SHORT">Long / Short</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-[11px] font-medium text-slate-400 block mb-1">Economic Hypothesis & Edge Description</label>
              <textarea
                rows={2}
                value={strategy.description}
                onChange={(e) => onUpdateStrategy({ ...strategy, description: e.target.value })}
                className="w-full px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-md text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Section: Entry Rules */}
          <div className="p-4 rounded-lg bg-slate-900/50 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 text-xs font-bold">
                  IN
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-200">Trade Entry Rules</h3>
                  <div className="text-[11px] text-slate-400">Conditions that must be met to open a new position</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800 text-[11px]">
                  <button
                    onClick={() => onUpdateStrategy({ ...strategy, entryLogic: 'ALL' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${strategy.entryLogic === 'ALL' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400'}`}
                  >
                    Match ALL (AND)
                  </button>
                  <button
                    onClick={() => onUpdateStrategy({ ...strategy, entryLogic: 'ANY' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${strategy.entryLogic === 'ANY' ? 'bg-emerald-500 text-slate-950 font-bold' : 'text-slate-400'}`}
                  >
                    Match ANY (OR)
                  </button>
                </div>

                <button
                  onClick={() => handleAddRule('entry')}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Add Condition</span>
                </button>
              </div>
            </div>

            {/* List of Entry Rules */}
            <div className="space-y-2">
              {strategy.entryRules.map((rule, idx) => (
                <div key={rule.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-md bg-slate-950/80 border border-slate-800/80 text-xs font-mono">
                  <span className="text-slate-500 text-[10px] w-5">#{idx + 1}</span>

                  {/* Left Indicator */}
                  <select
                    value={rule.leftIndicator}
                    onChange={(e) => handleUpdateRule('entry', rule.id, { leftIndicator: e.target.value as IndicatorType })}
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200"
                  >
                    {availableIndicators.map((ind) => (
                      <option key={ind.value} value={ind.value}>
                        {ind.label}
                      </option>
                    ))}
                  </select>

                  {/* Left Period (if applicable) */}
                  {rule.leftIndicator !== 'PRICE_CLOSE' && (
                    <div className="flex items-center gap-1">
                      <span className="text-slate-500 text-[11px]">Period:</span>
                      <input
                        type="number"
                        value={rule.leftPeriod ?? 14}
                        onChange={(e) => handleUpdateRule('entry', rule.id, { leftPeriod: parseInt(e.target.value) || 14 })}
                        className="w-14 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 text-center"
                        min={1}
                        max={300}
                      />
                    </div>
                  )}

                  {/* Operator */}
                  <select
                    value={rule.operator}
                    onChange={(e) => handleUpdateRule('entry', rule.id, { operator: e.target.value as ComparisonOperator })}
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-cyan-400 font-semibold"
                  >
                    {operators.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>

                  {/* Right Type (Static Value vs Indicator) */}
                  <select
                    value={rule.rightType}
                    onChange={(e) =>
                      handleUpdateRule('entry', rule.id, {
                        rightType: e.target.value as 'VALUE' | 'INDICATOR',
                        rightIndicator: e.target.value === 'INDICATOR' ? 'EMA' : undefined,
                        rightPeriod: 50,
                      })
                    }
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400"
                  >
                    <option value="VALUE">Static Value</option>
                    <option value="INDICATOR">Another Indicator</option>
                  </select>

                  {/* Right Operand */}
                  {rule.rightType === 'VALUE' ? (
                    <input
                      type="number"
                      step="any"
                      value={rule.rightValue ?? 0}
                      onChange={(e) => handleUpdateRule('entry', rule.id, { rightValue: parseFloat(e.target.value) || 0 })}
                      className="w-20 px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono"
                    />
                  ) : (
                    <div className="flex items-center gap-1">
                      <select
                        value={rule.rightIndicator || 'SMA'}
                        onChange={(e) => handleUpdateRule('entry', rule.id, { rightIndicator: e.target.value as IndicatorType })}
                        className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200"
                      >
                        {availableIndicators.map((ind) => (
                          <option key={ind.value} value={ind.value}>
                            {ind.label}
                          </option>
                        ))}
                      </select>
                      {rule.rightIndicator !== 'PRICE_CLOSE' && (
                        <input
                          type="number"
                          value={rule.rightPeriod ?? 50}
                          onChange={(e) => handleUpdateRule('entry', rule.id, { rightPeriod: parseInt(e.target.value) || 50 })}
                          className="w-14 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 text-center"
                          min={1}
                          max={300}
                        />
                      )}
                    </div>
                  )}

                  {/* Delete button */}
                  <button
                    onClick={() => handleRemoveRule('entry', rule.id)}
                    className="ml-auto p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                    title="Remove Rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {strategy.entryRules.length === 0 && (
                <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded">
                  No entry rules specified. Click "Add Condition" above.
                </div>
              )}
            </div>
          </div>

          {/* Section: Exit Rules */}
          <div className="p-4 rounded-lg bg-slate-900/50 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-6 h-6 rounded bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400 text-xs font-bold">
                  OUT
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-200">Trade Exit Rules (Technical Signals)</h3>
                  <div className="text-[11px] text-slate-400">Technical indicator triggers to liquidate open positions</div>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1 bg-slate-950 p-0.5 rounded border border-slate-800 text-[11px]">
                  <button
                    onClick={() => onUpdateStrategy({ ...strategy, exitLogic: 'ALL' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${strategy.exitLogic === 'ALL' ? 'bg-rose-500 text-white font-bold' : 'text-slate-400'}`}
                  >
                    Match ALL (AND)
                  </button>
                  <button
                    onClick={() => onUpdateStrategy({ ...strategy, exitLogic: 'ANY' })}
                    className={`px-2 py-0.5 rounded cursor-pointer ${strategy.exitLogic === 'ANY' ? 'bg-rose-500 text-white font-bold' : 'text-slate-400'}`}
                  >
                    Match ANY (OR)
                  </button>
                </div>

                <button
                  onClick={() => handleAddRule('exit')}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-rose-400" />
                  <span>Add Condition</span>
                </button>
              </div>
            </div>

            {/* List of Exit Rules */}
            <div className="space-y-2">
              {strategy.exitRules.map((rule, idx) => (
                <div key={rule.id} className="flex flex-wrap items-center gap-2 p-2.5 rounded-md bg-slate-950/80 border border-slate-800/80 text-xs font-mono">
                  <span className="text-slate-500 text-[10px] w-5">#{idx + 1}</span>

                  <select
                    value={rule.leftIndicator}
                    onChange={(e) => handleUpdateRule('exit', rule.id, { leftIndicator: e.target.value as IndicatorType })}
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200"
                  >
                    {availableIndicators.map((ind) => (
                      <option key={ind.value} value={ind.value}>
                        {ind.label}
                      </option>
                    ))}
                  </select>

                  {rule.leftIndicator !== 'PRICE_CLOSE' && (
                    <div className="flex items-center gap-1">
                      <span className="text-slate-500 text-[11px]">Period:</span>
                      <input
                        type="number"
                        value={rule.leftPeriod ?? 14}
                        onChange={(e) => handleUpdateRule('exit', rule.id, { leftPeriod: parseInt(e.target.value) || 14 })}
                        className="w-14 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 text-center"
                        min={1}
                        max={300}
                      />
                    </div>
                  )}

                  <select
                    value={rule.operator}
                    onChange={(e) => handleUpdateRule('exit', rule.id, { operator: e.target.value as ComparisonOperator })}
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-rose-400 font-semibold"
                  >
                    {operators.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={rule.rightType}
                    onChange={(e) =>
                      handleUpdateRule('exit', rule.id, {
                        rightType: e.target.value as 'VALUE' | 'INDICATOR',
                        rightIndicator: e.target.value === 'INDICATOR' ? 'EMA' : undefined,
                        rightPeriod: 50,
                      })
                    }
                    className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-400"
                  >
                    <option value="VALUE">Static Value</option>
                    <option value="INDICATOR">Another Indicator</option>
                  </select>

                  {rule.rightType === 'VALUE' ? (
                    <input
                      type="number"
                      step="any"
                      value={rule.rightValue ?? 0}
                      onChange={(e) => handleUpdateRule('exit', rule.id, { rightValue: parseFloat(e.target.value) || 0 })}
                      className="w-20 px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 font-mono"
                    />
                  ) : (
                    <div className="flex items-center gap-1">
                      <select
                        value={rule.rightIndicator || 'SMA'}
                        onChange={(e) => handleUpdateRule('exit', rule.id, { rightIndicator: e.target.value as IndicatorType })}
                        className="px-2 py-1 bg-slate-900 border border-slate-800 rounded text-slate-200"
                      >
                        {availableIndicators.map((ind) => (
                          <option key={ind.value} value={ind.value}>
                            {ind.label}
                          </option>
                        ))}
                      </select>
                      {rule.rightIndicator !== 'PRICE_CLOSE' && (
                        <input
                          type="number"
                          value={rule.rightPeriod ?? 50}
                          onChange={(e) => handleUpdateRule('exit', rule.id, { rightPeriod: parseInt(e.target.value) || 50 })}
                          className="w-14 px-1.5 py-1 bg-slate-900 border border-slate-800 rounded text-slate-100 text-center"
                          min={1}
                          max={300}
                        />
                      )}
                    </div>
                  )}

                  <button
                    onClick={() => handleRemoveRule('exit', rule.id)}
                    className="ml-auto p-1.5 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                    title="Remove Rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {strategy.exitRules.length === 0 && (
                <div className="text-xs text-slate-500 py-3 text-center border border-dashed border-slate-800 rounded">
                  No technical exit rules. Position exits via Stop-Loss, Take-Profit, or Max Holding.
                </div>
              )}
            </div>
          </div>

          {/* Section: Risk Limits & Position Sizing Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Risk Stops */}
            <div className="p-4 rounded-lg bg-slate-900/50 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                <Shield className="w-4 h-4 text-cyan-400" />
                <span>Risk Management & Execution Stops</span>
              </div>

              <div className="space-y-3 text-xs">
                {/* Stop Loss */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Stop-Loss Model</label>
                    <select
                      value={strategy.risk.stopLossType}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          risk: { ...strategy.risk, stopLossType: e.target.value as any },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200"
                    >
                      <option value="NONE">Disabled</option>
                      <option value="PERCENT">Fixed % Loss</option>
                      <option value="ATR">ATR Multiple (Volatility Stop)</option>
                      <option value="TRAILING_PERCENT">Trailing % Highwater</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      {strategy.risk.stopLossType === 'ATR' ? 'ATR Multiplier (e.g. 2.0x)' : 'Loss Threshold (%)'}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={strategy.risk.stopLossValue}
                      disabled={strategy.risk.stopLossType === 'NONE'}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          risk: { ...strategy.risk, stopLossValue: parseFloat(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 disabled:opacity-40"
                    />
                  </div>
                </div>

                {/* Take Profit */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Take-Profit Model</label>
                    <select
                      value={strategy.risk.takeProfitType}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          risk: { ...strategy.risk, takeProfitType: e.target.value as any },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200"
                    >
                      <option value="NONE">Disabled (Ride Trend)</option>
                      <option value="PERCENT">Fixed % Profit Target</option>
                      <option value="ATR">ATR Multiple</option>
                      <option value="RISK_REWARD">Risk-Reward Ratio (e.g. 2.5:1)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Target Threshold</label>
                    <input
                      type="number"
                      step="0.1"
                      value={strategy.risk.takeProfitValue}
                      disabled={strategy.risk.takeProfitType === 'NONE'}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          risk: { ...strategy.risk, takeProfitValue: parseFloat(e.target.value) || 0 },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 disabled:opacity-40"
                    />
                  </div>
                </div>

                {/* Max Holding Bars */}
                <div>
                  <label className="text-[11px] text-slate-400 block mb-1">Max Holding Period (Bars/Days Time Stop)</label>
                  <input
                    type="number"
                    value={strategy.risk.maxHoldingBars ?? 0}
                    onChange={(e) =>
                      onUpdateStrategy({
                        ...strategy,
                        risk: { ...strategy.risk, maxHoldingBars: parseInt(e.target.value) || undefined },
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100"
                    placeholder="e.g. 60 (0 for unlimited)"
                  />
                </div>
              </div>
            </div>

            {/* Position Sizing & Portfolio Parameters */}
            <div className="p-4 rounded-lg bg-slate-900/50 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                <DollarSign className="w-4 h-4 text-cyan-400" />
                <span>Capital Allocation & Backtest Friction</span>
              </div>

              <div className="space-y-3 text-xs">
                {/* Sizing Model */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Sizing Model</label>
                    <select
                      value={strategy.sizing.type}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          sizing: { ...strategy.sizing, type: e.target.value as any },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200"
                    >
                      <option value="PERCENT_EQUITY">% of Available Equity</option>
                      <option value="FIXED_CASH">Fixed Dollar Notional</option>
                      <option value="VOLATILITY_TARGET">Volatility-Targeted (Risk 1% via ATR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Allocation Value</label>
                    <input
                      type="number"
                      value={strategy.sizing.value}
                      onChange={(e) =>
                        onUpdateStrategy({
                          ...strategy,
                          sizing: { ...strategy.sizing, value: parseFloat(e.target.value) || 10 },
                        })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100"
                    />
                  </div>
                </div>

                {/* Initial Capital & Execution Timing */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Initial Capital ($)</label>
                    <input
                      type="number"
                      value={parameters.initialCapital}
                      onChange={(e) =>
                        onUpdateParameters({ ...parameters, initialCapital: parseFloat(e.target.value) || 100000 })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Execution Timing</label>
                    <select
                      value={parameters.executionTiming}
                      onChange={(e) =>
                        onUpdateParameters({ ...parameters, executionTiming: e.target.value as any })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-200"
                    >
                      <option value="NEXT_BAR_OPEN">Next Bar Open (Realistic / Zero Lookahead)</option>
                      <option value="BAR_CLOSE">Bar Close (Immediate Fill)</option>
                    </select>
                  </div>
                </div>

                {/* Commission & Slippage */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Commissions (bps / $1 fixed)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={parameters.commissionBps}
                      onChange={(e) =>
                        onUpdateParameters({ ...parameters, commissionBps: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">Slippage (Basis Points)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={parameters.slippageBps}
                      onChange={(e) =>
                        onUpdateParameters({ ...parameters, slippageBps: parseFloat(e.target.value) || 0 })
                      }
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded text-slate-100 font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
