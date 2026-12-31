/**
 * AXIOM Server-Side Resilient @google/genai Client
 *
 * Handles:
 *  - Official @google/genai SDK initialization with required 'aistudio-build' User-Agent header
 *  - Free-tier RPM rate-limit awareness (per-model cooldown window parsed from RetryInfo)
 *  - Automatic model fallback ('gemini-4-hydrogen' -> 'gemini-3.1-flash-lite') on 429 RESOURCE_EXHAUSTED
 *  - Bounded exponential-backoff retry for short transient limits or 503s
 */

import { GoogleGenAI, GenerateContentParameters, GenerateContentResponse } from '@google/genai';

export class GeminiConfigError extends Error {
  statusCode = 503;
  code = 'GEMINI_NOT_CONFIGURED';
  constructor(message = 'GEMINI_API_KEY is not configured on the server.') {
    super(message);
    this.name = 'GeminiConfigError';
  }
}

export class GeminiRateLimitError extends Error {
  statusCode = 429;
  code = 'RATE_LIMIT_EXHAUSTED';
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number, model: string) {
    super(
      `Gemini API rate limit reached for ${model}. Please wait ~${retryAfterSeconds}s or select a billing-enabled API key in Settings > Secrets.`
    );
    this.name = 'GeminiRateLimitError';
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

export function getServerGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

// Per-model cooldown deadline (ms epoch) when 429 RESOURCE_EXHAUSTED is returned
const cooldownUntilByModel = new Map<string, number>();

export function isRateLimitError(err: any): boolean {
  const status = err?.status ?? err?.statusCode ?? err?.error?.code;
  if (status === 429) return true;
  const msg = String(err?.message || '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota exceeded')
  );
}

export function extractRetryDelaySeconds(err: any): number {
  const msg = String(err?.message || '');
  // Match `"retryDelay":"18s"` or `Please retry in 18.413s`
  const retryInfoMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryInfoMatch) {
    return Math.max(5, Math.min(65, Math.ceil(Number(retryInfoMatch[1]))));
  }
  const textMatch = msg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (textMatch) {
    return Math.max(5, Math.min(65, Math.ceil(Number(textMatch[1]))));
  }
  return 20;
}

export function isTransientServerError(err: any): boolean {
  const status = err?.status ?? err?.statusCode ?? err?.error?.code;
  if (status === 500 || status === 502 || status === 503 || status === 504) return true;
  const msg = String(err?.message || '');
  return msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand');
}

function getModelCooldownRemainingSec(model: string): number {
  const until = cooldownUntilByModel.get(model) || 0;
  const remainingMs = until - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export interface ResilientGenerateOptions {
  preferredModel?: string;
  fallbackModels?: string[];
  contents: GenerateContentParameters['contents'];
  config?: GenerateContentParameters['config'];
  maxTransientRetries?: number;
}

export interface ResilientGenerateResult {
  response: GenerateContentResponse;
  modelUsed: string;
}

export async function generateContentResilient(
  options: ResilientGenerateOptions
): Promise<ResilientGenerateResult> {
  const ai = getServerGenAIClient();
  if (!ai) {
    throw new GeminiConfigError();
  }

  const preferred = options.preferredModel || 'gemini-4-hydrogen';
  const fallbacks = options.fallbackModels ?? ['gemini-3.1-flash-lite'];
  const candidateModels = Array.from(new Set([preferred, ...fallbacks]));
  const maxTransientRetries = options.maxTransientRetries ?? 1;

  let minCooldownRemainingSec = 20;
  let sawRateLimit = false;
  let lastError: any = null;

  for (const model of candidateModels) {
    const cooldownSec = getModelCooldownRemainingSec(model);
    if (cooldownSec > 0) {
      sawRateLimit = true;
      minCooldownRemainingSec = Math.min(minCooldownRemainingSec, cooldownSec);
      continue;
    }

    // Wait briefly between attempts on transient 503s
    for (let attempt = 0; attempt <= maxTransientRetries; attempt++) {
      try {
        // Strip thinkingConfig if falling back away from Gemini 4 series to 3.1-flash-lite cleanly,
        // while preserving all standard JSON / systemInstruction settings.
        let effectiveConfig = options.config;
        if (model === 'gemini-3.1-flash-lite' && effectiveConfig && 'thinkingConfig' in effectiveConfig) {
          const { thinkingConfig: _omit, ...rest } = effectiveConfig as any;
          effectiveConfig = rest;
        }

        const response = await ai.models.generateContent({
          model,
          contents: options.contents,
          config: effectiveConfig,
        });

        return { response, modelUsed: model };
      } catch (err: any) {
        lastError = err;

        if (isRateLimitError(err)) {
          const delaySec = extractRetryDelaySeconds(err);
          cooldownUntilByModel.set(model, Date.now() + delaySec * 1000);
          sawRateLimit = true;
          minCooldownRemainingSec = Math.min(minCooldownRemainingSec, delaySec);
          console.warn(
            `[Gemini] Rate limit (429) on ${model}; cooling down ${delaySec}s and checking fallback model.`
          );
          break; // Immediately move to fallback model rather than hammering same 429 model
        }

        if (isTransientServerError(err) && attempt < maxTransientRetries) {
          const backoffMs = 800 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, backoffMs));
          continue;
        }

        // Non-retryable error (or exhausted retries on this model): try next candidate if it's a 400/404 model issue, otherwise throw
        break;
      }
    }
  }

  if (sawRateLimit) {
    throw new GeminiRateLimitError(minCooldownRemainingSec, preferred);
  }

  throw lastError || new Error('Gemini API call failed.');
}

export function parseGeminiJson<T = any>(rawText: string | undefined, fallbackValue: T): T {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return fallbackValue;
  const cleaned = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}
