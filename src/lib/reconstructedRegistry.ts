/**
 * Axiom Quant AI - Reconstructed Research Paper Registry
 * Persists reverse-engineered paper strategies and automatically registers them
 * into both the Institutional Quant Models Suite and the global Strategies list.
 */

import { TradingStrategy } from '../types/quant';
import { PRESET_STRATEGIES } from './presetStrategies';

export interface ReconstructedPaperModel {
  id: string;
  paperTitle: string;
  authors: string;
  signalMechanism: string;
  mathematicalFormulation: string;
  strategy: TradingStrategy;
  sharpeRatio: number;
  cagrPercent: number;
  maxDrawdownPercent: number;
  winRatePercent: number;
  passedAllTests: boolean;
  reconstructedAt: string;
}

const STORAGE_KEY = 'axiom_reconstructed_paper_models_v1';
export const RECONSTRUCTED_MODELS_EVENT = 'axiom:reconstructed-models-updated';

function syncIntoPresetStrategies(models: ReconstructedPaperModel[]): void {
  for (const model of models) {
    const idx = PRESET_STRATEGIES.findIndex((s) => s.id === model.strategy.id);
    if (idx >= 0) {
      PRESET_STRATEGIES[idx] = model.strategy;
    } else {
      PRESET_STRATEGIES.unshift(model.strategy);
    }
  }
}

export function getReconstructedModels(): ReconstructedPaperModel[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    syncIntoPresetStrategies(parsed);
    return parsed;
  } catch {
    return [];
  }
}

export function registerReconstructedPaper(
  model: ReconstructedPaperModel
): ReconstructedPaperModel[] {
  const existing = getReconstructedModels();
  const filtered = existing.filter(
    (m) => m.id !== model.id && m.strategy.id !== model.strategy.id
  );
  const updated = [model, ...filtered].slice(0, 25);

  syncIntoPresetStrategies(updated);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
    window.dispatchEvent(new CustomEvent(RECONSTRUCTED_MODELS_EVENT, { detail: updated }));
  }

  return updated;
}

// Hydrate PRESET_STRATEGIES on module load
getReconstructedModels();
