/**
 * Axiom Quant AI - Simplified Everyday Navigation Header
 * 5 clear plain-English primary views + organized "More Tools" dropdown
 * for advanced quant, research, and broker modules.
 */

import React, { useState, useRef, useEffect } from 'react';
import { Play, Activity, ChevronDown, LogIn, LogOut } from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase';
import { clearInMemoryAuthToken } from '../lib/authFetch';

export type QuantTab =
  | 'live_market'
  | 'terminal'
  | 'execution'
  | 'learning'
  | 'regime'
  | 'models'
  | 'news'
  | 'portfolio'
  | 'paper'
  | 'tensorlob'
  | 'mt5'
  | 'reconstruction'
  | 'edge'
  | 'tibs'
  | 'grid'
  | 'feeds'
  | 'workbench'
  | 'strategy'
  | 'optimizer'
  | 'correlations'
  | 'trades'
  | 'audit'
  | 'hft'
  | 'infra'
  | 'neon_data'
  | 'mathscalp'
  | 'math_scalping_lab';

interface HeaderProps {
  activeTab: QuantTab;
  setActiveTab: (tab: QuantTab) => void;
  onRunBacktest: () => void;
  isRunning: boolean;
}

const PRIMARY_TABS: { id: QuantTab; label: string }[] = [
  { id: 'live_market', label: 'Live Market' },
  { id: 'terminal', label: 'Overview' },
  { id: 'portfolio', label: 'Portfolio Intelligence' },
  { id: 'strategy', label: 'Strategies' },
  { id: 'regime', label: 'Market Mood' },
];

const MORE_TOOL_GROUPS: { group: string; items: { id: QuantTab; label: string; desc: string }[] }[] = [
  {
    group: 'Broker & Data',
    items: [
      { id: 'neon_data', label: 'NEON DATA ENGINE', desc: 'Dukascopy historical tick/OHLC pipeline, audit & archive' },
      { id: 'mt5', label: 'MT5 Bridge', desc: 'Connect MetaTrader 5 & run diagnostics' },
      { id: 'execution', label: 'Demo Execution Console', desc: 'Paper & demo order staging (LIVE=false)' },
      { id: 'feeds', label: 'Data Feeds & Intelligence', desc: 'Source-aware registry, audits & extraction tests' },
      { id: 'infra', label: 'Infrastructure Intelligence', desc: 'Monotonic latency benchmarks & host telemetry' },
    ],
  },
  {
    group: 'Research & Models',
    items: [
      { id: 'models', label: 'Quant Models', desc: 'Black-Scholes, Stat-Arb, Factors & Kalman' },
      { id: 'paper', label: 'Paper Lab (arXiv / SSRN)', desc: 'Search & turn papers into strategies' },
      { id: 'math_scalping_lab', label: 'Math Scalping Lab', desc: 'Structured math scalping workspace & architecture' },
      { id: 'mathscalp', label: 'Math Scalping AI Lab', desc: 'Online AI research for math-based scalping + Python export' },
      { id: 'news', label: 'News & YouTube', desc: 'Event-driven news & video alpha extraction' },
      { id: 'portfolio', label: 'Portfolio Optimizer', desc: 'Balance strategies across regimes' },
      { id: 'learning', label: 'Self-Learning Log', desc: 'See how models adapt from past trades' },
    ],
  },
  {
    group: 'Backtest & Microstructure',
    items: [
      { id: 'workbench', label: 'Backtest Results', desc: 'Equity curve, Sharpe & drawdown' },
      { id: 'trades', label: 'Trade History', desc: 'Full list of simulated trades' },
      { id: 'optimizer', label: 'Parameter Optimizer', desc: 'Tune strategy settings automatically' },
      { id: 'reconstruction', label: 'Market Structure', desc: 'Supply, demand & liquidity zones' },
      { id: 'tensorlob', label: 'Order Book (TensorLOB)', desc: 'Order flow depth reconstruction' },
      { id: 'hft', label: 'HFT Scalping & Compounding', desc: 'Separated scalping edge gate & 3-way compounding' },
      { id: 'audit', label: 'AI Strategy Review', desc: 'Check for overfitting & risks' },
    ],
  },
];

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  onRunBacktest,
  isRunning,
}) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [serverRole, setServerRole] = useState<'RESEARCH' | 'OPERATOR' | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setAuthUser(u);
      setAuthLoading(false);
      if (u) {
        try {
          const resp = await fetch('/api/auth/me');
          if (resp.ok) {
            const data = await resp.json();
            if (data?.principal?.role) setServerRole(data.principal.role);
          }
        } catch {
          setServerRole(null);
        }
      } else {
        setServerRole(null);
      }
    });
    return () => unsub();
  }, []);

  const handleGoogleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        console.warn('Google Sign-In popup was blocked by the browser. Allow popups for this site and try again.');
        return;
      }
      console.error('Google Sign-In failed:', err);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      clearInMemoryAuthToken();
    } catch (err) {
      console.error('Sign-Out failed:', err);
    }
  };

  const isSecondaryActive = !PRIMARY_TABS.some((t) => t.id === activeTab);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-slate-950/95 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        {/* Brand */}
        <button
          type="button"
          onClick={() => setActiveTab('live_market')}
          className="flex items-center gap-2.5 shrink-0 cursor-pointer group"
        >
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Activity className="w-4 h-4" />
          </div>
          <span className="text-base font-bold tracking-tight text-white group-hover:text-cyan-300 transition-colors">
            Axiom
          </span>
        </button>

        {/* Clean 5-Item Primary Navigation + More Tools Dropdown */}
        <div className="flex items-center gap-1 sm:gap-2 min-w-0">
          <nav className="flex items-center gap-1 sm:gap-2 overflow-x-auto min-w-0">
            {PRIMARY_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setMoreOpen(false);
                  }}
                  className={`px-3 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'text-white bg-slate-800/80'
                      : 'text-slate-400 hover:text-white hover:bg-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* More Tools Dropdown (outside overflow-x-auto so it is never clipped on desktop) */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              className={`px-3 py-2 text-sm font-medium rounded-lg whitespace-nowrap flex items-center gap-1.5 transition-colors cursor-pointer ${
                isSecondaryActive || moreOpen
                  ? 'text-cyan-300 bg-slate-800/80'
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
            >
              <span>More Tools</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${moreOpen ? 'rotate-180' : ''}`} />
            </button>

            {moreOpen && (
              <div className="fixed sm:absolute right-4 sm:right-0 top-16 sm:top-full mt-1 sm:mt-2 w-80 max-w-[calc(100vw-2rem)] max-h-[75vh] overflow-y-auto rounded-xl bg-slate-900 border border-slate-700/80 shadow-2xl p-3 space-y-3 z-50">
                {MORE_TOOL_GROUPS.map((grp) => (
                  <div key={grp.group} className="space-y-1">
                    <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {grp.group}
                    </div>
                    {grp.items.map((item) => {
                      const active = activeTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveTab(item.id);
                            setMoreOpen(false);
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors cursor-pointer ${
                            active
                              ? 'bg-cyan-500/15 text-cyan-300'
                              : 'hover:bg-slate-800/70 text-slate-200'
                          }`}
                        >
                          <div className="text-xs font-semibold">{item.label}</div>
                          <div className="text-[11px] text-slate-400">{item.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Actions: Firebase Auth + Primary Run Backtest */}
        <div className="flex items-center gap-2 shrink-0">
          {authLoading ? (
            <span className="px-2.5 py-2 text-xs font-mono text-slate-500">Auth...</span>
          ) : authUser ? (
            <button
              type="button"
              onClick={handleSignOut}
              title={`Signed in as ${authUser.email || authUser.uid} (${serverRole || 'RESEARCH'}) — click to sign out`}
              className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-mono text-slate-300 hover:text-white bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              {serverRole && (
                <span className="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-bold">
                  {serverRole}
                </span>
              )}
              <span className="hidden md:inline max-w-[120px] truncate">{authUser.email}</span>
              <LogOut className="w-3.5 h-3.5 text-slate-400" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className="flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-200 hover:text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 border border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-cyan-400" />
              <span className="hidden md:inline">{signingIn ? 'Signing In...' : 'Sign In'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRunBacktest}
            disabled={isRunning}
            className="flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-cyan-400 hover:bg-cyan-300 disabled:opacity-50 text-slate-950 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span className="hidden sm:inline">{isRunning ? 'Testing...' : 'Run Backtest'}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
