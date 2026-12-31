/**
 * Axiom Quant AI - Client-Side In-Memory Auth Token Interceptor
 * Prioritizes real Firebase Auth ID tokens (user.getIdToken()) stored strictly in memory.
 * Falls back to ephemeral RESEARCH-scoped dev session only in non-production preview
 * when no Firebase user is signed in yet. Never stores tokens in localStorage.
 */

import { auth } from './firebase';

let inMemoryDevToken: string | null = null;
let pendingDevTokenPromise: Promise<string | null> | null = null;

async function ensureBearerToken(nativeFetch: typeof window.fetch): Promise<string | null> {
  // 1. Prefer real Firebase Auth ID token whenever signed in
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    try {
      return await firebaseUser.getIdToken();
    } catch {
      return null;
    }
  }

  // 2. Fallback to ephemeral dev preview session (server-capped to RESEARCH role)
  if (inMemoryDevToken) return inMemoryDevToken;
  if (pendingDevTokenPromise) return pendingDevTokenPromise;

  pendingDevTokenPromise = (async () => {
    try {
      const resp = await nativeFetch('/api/auth/dev-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (typeof data?.token === 'string') {
        inMemoryDevToken = data.token;
        return inMemoryDevToken;
      }
      return null;
    } catch {
      return null;
    } finally {
      pendingDevTokenPromise = null;
    }
  })();

  return pendingDevTokenPromise;
}

export function clearInMemoryAuthToken() {
  inMemoryDevToken = null;
}

const originalFetch: typeof window.fetch =
  typeof window !== 'undefined' ? window.fetch.bind(window) : fetch;

export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const nativeFetch = originalFetch;
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const isProtectedApi =
    url.startsWith('/api/') &&
    !url.startsWith('/api/health') &&
    !url.startsWith('/api/auth/dev-session');

  if (!isProtectedApi) {
    return nativeFetch(input, init);
  }

  const token = await ensureBearerToken(nativeFetch);
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response = await nativeFetch(input, { ...init, headers });

  if (response.status === 401) {
    inMemoryDevToken = null;
    const refreshed = auth.currentUser
      ? await auth.currentUser.getIdToken(true).catch(() => null)
      : await ensureBearerToken(nativeFetch);
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      response = await nativeFetch(input, { ...init, headers });
    }
  }

  return response;
}

export async function parseJsonSafe<T = any>(
  response: Response
): Promise<{ data: T | null; errorMessage: string | null; rawText: string }> {
  const rawText = await response.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      data: null,
      errorMessage: response.ok
        ? null
        : `Server returned empty HTTP ${response.status} response.`,
      rawText,
    };
  }
  try {
    const parsed = JSON.parse(trimmed) as T;
    return {
      data: parsed,
      errorMessage:
        !response.ok && typeof (parsed as any)?.error === 'string'
          ? (parsed as any).error
          : null,
      rawText,
    };
  } catch {
    const stripped = trimmed
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 180);
    return {
      data: null,
      errorMessage: `HTTP ${response.status} non-JSON response: ${stripped || 'Invalid payload'}`,
      rawText,
    };
  }
}

export function installAuthFetchInterceptor() {
  if (typeof window === 'undefined' || (window as any).__axiomAuthFetchInstalled) return;
  (window as any).__axiomAuthFetchInstalled = true;

  try {
    Object.defineProperty(window, 'fetch', {
      value: authFetch,
      configurable: true,
      writable: true,
    });
  } catch {
    try {
      (globalThis as any).fetch = authFetch;
    } catch {
      // Non-fatal: components can call authFetch() directly
    }
  }
}
