import assert from 'node:assert/strict';
import {
  isRateLimitError,
  extractRetryDelaySeconds,
  parseGeminiJson,
  GeminiRateLimitError,
} from '../src/lib/geminiClient';

let passed = 0;

// 1. Detect 429 RESOURCE_EXHAUSTED errors cleanly
{
  const api429 = new Error(
    'ApiError: {"error":{"code":429,"message":"You exceeded your current quota... Please retry in 18.413466755s.","status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"18s"}]}}'
  );
  assert.equal(isRateLimitError(api429), true);
  assert.equal(extractRetryDelaySeconds(api429), 18);
  passed++;
  console.log('✓ Test 1 passed: 429 RESOURCE_EXHAUSTED detection & retryDelay parsing');
}

// 2. Fallback retryDelay parsing from prose
{
  const prose429 = new Error('Quota exceeded. Please retry in 24.7s.');
  assert.equal(isRateLimitError(prose429), true);
  assert.equal(extractRetryDelaySeconds(prose429), 25);
  passed++;
  console.log('✓ Test 2 passed: Prose retryDelay extraction rounds up safely');
}

// 3. Non-429 errors are not misclassified
{
  const err500 = new Error('Internal server failure');
  assert.equal(isRateLimitError(err500), false);
  const rlErr = new GeminiRateLimitError(18, 'gemini-4-hydrogen');
  assert.equal(rlErr.statusCode, 429);
  assert.equal(rlErr.retryAfterSeconds, 18);
  passed++;
  console.log('✓ Test 3 passed: Non-429 classification & GeminiRateLimitError fields');
}

// 4. parseGeminiJson strips markdown fences cleanly
{
  const parsed = parseGeminiJson('```json\n{"diagnosis":"tighten SL","ok":true}\n```', {});
  assert.deepEqual(parsed, { diagnosis: 'tighten SL', ok: true });
  passed++;
  console.log('✓ Test 4 passed: parseGeminiJson strips markdown fences');
}

console.log(`ALL ${passed}/4 GEMINI RESILIENCE TESTS PASSED.`);
