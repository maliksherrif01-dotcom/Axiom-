/**
 * Axiom Quant AI - Phase A Backend Security Middleware
 * Provides:
 * - Server-side Bearer token authentication (Firebase ID token ready + explicit dev session tokens)
 * - Role-Based Access Control (RESEARCH vs. OPERATOR)
 * - Sliding-window per-IP rate limiting
 * - Request payload validation
 * - Security event audit logging
 * - Centralized exception handling (no stack-trace/secret leakage)
 */

import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser, persistAuditEvent } from '../db/repository.ts';

export type AxiomRole = 'RESEARCH' | 'OPERATOR';

export interface AxiomPrincipal {
  uid: string;
  email: string;
  role: AxiomRole;
  authSource: 'DEV_SESSION' | 'FIREBASE_JWT';
}

export interface AuthenticatedRequest extends Request {
  principal?: AxiomPrincipal;
}

export interface SecurityEvent {
  id: string;
  timestampUtc: string;
  severity: 'INFO' | 'WARN' | 'CRITICAL';
  eventType: 'AUTH_SUCCESS' | 'AUTH_DENIED' | 'RBAC_FORBIDDEN' | 'RATE_LIMITED' | 'VALIDATION_ERROR' | 'SERVER_ERROR';
  ip: string;
  method: string;
  path: string;
  actor: string;
  detail: string;
}

const securityEvents: SecurityEvent[] = [];

export function logSecurityEvent(
  severity: SecurityEvent['severity'],
  eventType: SecurityEvent['eventType'],
  req: Request,
  detail: string,
  actor = 'ANONYMOUS'
) {
  const entry: SecurityEvent = {
    id: `sec_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestampUtc: new Date().toISOString(),
    severity,
    eventType,
    ip: req.ip || req.socket.remoteAddress || 'unknown',
    method: req.method,
    path: req.originalUrl || req.path,
    actor,
    detail,
  };
  securityEvents.unshift(entry);
  if (securityEvents.length > 200) securityEvents.length = 200;

  // Persist security audit event to PostgreSQL asynchronously
  void persistAuditEvent({
    eventId: entry.id,
    severity: entry.severity,
    eventType: entry.eventType,
    actor: entry.actor,
    route: `${entry.method} ${entry.path}`,
    detail: entry.detail,
  });
}

export function getSecurityEvents(limit = 50): SecurityEvent[] {
  return securityEvents.slice(0, limit);
}

// Ephemeral in-memory development session registry (only issued when NODE_ENV !== 'production')
interface DevSessionRecord {
  principal: AxiomPrincipal;
  expiresAt: number;
}
const devSessions = new Map<string, DevSessionRecord>();

export function issueDevSession(role: AxiomRole = 'OPERATOR', email = 'dev-operator@axiom.local'): {
  token: string;
  expiresAt: string;
  principal: AxiomPrincipal;
} {
  const token = `axdev_${crypto.randomBytes(24).toString('hex')}`;
  const expiresAtMs = Date.now() + 1000 * 60 * 60 * 8; // 8 hours
  const principal: AxiomPrincipal = {
    uid: role === 'OPERATOR' ? 'dev-operator-01' : 'dev-researcher-01',
    email,
    role,
    authSource: 'DEV_SESSION',
  };
  devSessions.set(token, { principal, expiresAt: expiresAtMs });
  return {
    token,
    expiresAt: new Date(expiresAtMs).toISOString(),
    principal,
  };
}

// Sliding-window per-IP rate limiter
const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.baseUrl || ''}`;
    const now = Date.now();
    const timestamps = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (timestamps.length >= maxRequests) {
      logSecurityEvent('WARN', 'RATE_LIMITED', req, `Exceeded ${maxRequests} requests per ${windowMs / 1000}s`);
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down.' });
    }
    timestamps.push(now);
    rateBuckets.set(key, timestamps);
    next();
  };
}

export const standardRateLimit = createRateLimiter(120, 60_000);
export const heavyRateLimit = createRateLimiter(30, 60_000);

// Server-side Bearer token verification (Firebase ID Token + Dev Session)
export const requireAuth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    logSecurityEvent('WARN', 'AUTH_DENIED', req, 'Missing or malformed Authorization Bearer header');
    return res.status(401).json({ error: 'Unauthorized: Missing Bearer token.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    logSecurityEvent('WARN', 'AUTH_DENIED', req, 'Empty Bearer token');
    return res.status(401).json({ error: 'Unauthorized: Empty Bearer token.' });
  }

  // 1. Check explicitly issued development session tokens (non-production only)
  if (process.env.NODE_ENV !== 'production') {
    const session = devSessions.get(token);
    if (session) {
      if (session.expiresAt > Date.now()) {
        req.principal = session.principal;
        return next();
      }
      // Explicitly evict expired token
      devSessions.delete(token);
      logSecurityEvent('WARN', 'AUTH_DENIED', req, 'Expired dev session token rejected', session.principal.email);
      return res.status(401).json({ error: 'Unauthorized: Token expired.' });
    }
  }

  // 2. Verify Firebase Auth ID Token via firebase-admin (server-side role from PostgreSQL)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@firebase.local`;
    // Least privilege: new Firebase users default to RESEARCH; OPERATOR must be assigned server-side in PostgreSQL
    const dbUser = await getOrCreateUser(decoded.uid, email, 'RESEARCH').catch(() => null);
    const role: AxiomRole = dbUser?.role === 'OPERATOR' ? 'OPERATOR' : 'RESEARCH';
    req.principal = {
      uid: decoded.uid,
      email,
      role,
      authSource: 'FIREBASE_JWT',
    };
    return next();
  } catch {
    logSecurityEvent('WARN', 'AUTH_DENIED', req, 'Invalid or expired Bearer token');
    return res.status(401).json({ error: 'Unauthorized: Invalid or expired token.' });
  }
};

// Role-Based Access Control (OPERATOR inherits RESEARCH permissions)
export const requireRole = (requiredRole: AxiomRole) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const principal = req.principal;
    if (!principal) {
      logSecurityEvent('WARN', 'AUTH_DENIED', req, 'RBAC check reached without authenticated principal');
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    const allowed =
      requiredRole === 'RESEARCH'
        ? principal.role === 'RESEARCH' || principal.role === 'OPERATOR'
        : principal.role === 'OPERATOR';

    if (!allowed) {
      logSecurityEvent(
        'CRITICAL',
        'RBAC_FORBIDDEN',
        req,
        `Role ${principal.role} attempted ${requiredRole}-only endpoint`,
        principal.email
      );
      return res.status(403).json({
        error: `Forbidden: ${requiredRole} role required.`,
      });
    }

    next();
  };
};

// Centralized exception handler (prevents stack-trace & secret leakage)
export const centralErrorHandler = (
  err: any,
  req: Request,
  res: Response,
  _next: NextFunction
) => {
  const status = typeof err?.status === 'number' ? err.status : 500;
  const safeMessage =
    status < 500 ? String(err?.message || 'Bad request') : 'Internal server error.';
  logSecurityEvent('CRITICAL', 'SERVER_ERROR', req, String(err?.message || 'Unhandled exception'));
  console.error('[AXIOM_SECURITY_ERROR]', req.method, req.originalUrl, err?.message || err);
  if (!res.headersSent) {
    res.status(status).json({ error: safeMessage });
  }
};
