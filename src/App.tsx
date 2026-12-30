import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  CandlestickChart as ChartIcon,
  CheckCheck,
  CreditCard,
  FileText,
  LogOut,
  Menu,
  Palette,
  Play,
  Radar,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BotControlView } from './components/BotControlView';
import { DashboardView } from './components/DashboardView';
import { ScannerView } from './components/ScannerView';
import { HistoryView } from './components/HistoryView';
import { StrategiesRiskView } from './components/StrategiesRiskView';
import { Mt5BridgeView } from './components/Mt5BridgeView';
import { AccessControlView } from './components/AccessControlView';
import { AuthGate } from './components/AuthGate';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ForexMotivationSplash } from './components/ForexMotivationSplash';
import { CloudSyncButton } from './components/CloudSyncButton';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth as firebaseAuth, googleProvider } from './lib/firebase';
import {
  ensureCloudUserProfile,
  loadCloudWorkspaceSettings,
  saveCloudClosedTrade,
  saveCloudWorkspaceSettings,
} from './lib/cloudSync';
import { formatUsd, playDeskTone, sendBrowserNotification } from './lib/format';
import {
  APP_THEMES,
  THEME_MAP,
  applyThemeToDocument,
  normalizeThemeId,
  type AppThemeId,
} from './lib/themes';
import type { AuthSessionPayload, AuthUserSummary } from './types/auth';
import type {
  AiAnalysisResponse,
  AssetCategory,
  BotSnapshot,
  BreakoutSignal,
  ClosedTrade,
  ExecutionMode,
  OpenPosition,
  OrderSide,
  RiskSettings,
  SymbolChartPayload,
  Timeframe,
} from './types/trading';

type ViewId = 'dashboard' | 'charts' | 'scanner' | 'history' | 'strategies' | 'mt5' | 'access';

interface ToastItem {
  id: string;
  title: string;
  message: string;
  tone: 'emerald' | 'rose' | 'amber' | 'sky';
  createdAt: number;
}

const NAV_ITEMS: { id: ViewId; label: string; subtitle?: string; icon: typeof Activity; adminOnly?: boolean }[] = [
  { id: 'dashboard', label: 'Bot', subtitle: 'Automated Scalping & MT5 Positions', icon: Activity },
  { id: 'charts', label: 'Trade', subtitle: 'Charts, Indicators & AI Analysis', icon: ChartIcon },
  { id: 'mt5', label: 'Account', subtitle: 'Broker & MT5 Terminal Bridge', icon: CreditCard },
  { id: 'history', label: 'Journal', subtitle: 'PnL Ledger & Equity Curve', icon: FileText },
  { id: 'strategies', label: 'Bot Config', subtitle: 'Strategies, Lots & Loss Limits', icon: SlidersHorizontal },
  { id: 'scanner', label: 'Scanner', subtitle: 'Live Breakout Signals', icon: Radar },
  { id: 'access', label: 'Admin', subtitle: 'Keys & User Access Control', icon: ShieldCheck, adminOnly: true },
];

const BOTTOM_TABS: { id: ViewId; label: string; icon: typeof Activity }[] = [
  { id: 'dashboard', label: 'Bot', icon: Activity },
  { id: 'charts', label: 'Trade', icon: ChartIcon },
  { id: 'mt5', label: 'Account', icon: CreditCard },
  { id: 'history', label: 'Journal', icon: FileText },
];

const VALID_VIEWS: ViewId[] = ['dashboard', 'charts', 'scanner', 'history', 'strategies', 'mt5', 'access'];
const VALID_TIMEFRAMES: Timeframe[] = ['15s', '1m', '5m', '15m'];

function readInitialView(): ViewId {
  try {
    const hashView = window.location.hash.replace(/^#\/?/, '').trim() as ViewId;
    if (VALID_VIEWS.includes(hashView)) return hashView;
    const saved = sessionStorage.getItem('vd_active_view') as ViewId | null;
    if (saved && VALID_VIEWS.includes(saved)) return saved;
  } catch {
    // Ignore storage restrictions
  }
  return 'dashboard';
}

function readInitialSymbol(): string {
  try {
    const saved = sessionStorage.getItem('vd_selected_symbol');
    if (saved && saved.trim()) return saved.trim().toUpperCase();
  } catch {
    // Ignore
  }
  return 'EURUSD';
}

function readInitialTimeframe(): Timeframe {
  try {
    const saved = sessionStorage.getItem('vd_timeframe') as Timeframe | null;
    if (saved && VALID_TIMEFRAMES.includes(saved)) return saved;
  } catch {
    // Ignore
  }
  return '1m';
}

export default function App() {
  // Session token stays strictly in JS memory when issued; reload restores via HttpOnly cookie (/api/auth/me)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUserSummary | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = sessionToken;
  const currentUserRef = useRef<AuthUserSummary | null>(null);
  currentUserRef.current = currentUser;

  const [activeView, setActiveView] = useState<ViewId>(readInitialView);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [motivationSplash, setMotivationSplash] = useState<{ awayMinutes: number } | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudLastSyncedAt, setCloudLastSyncedAt] = useState<number | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const cloudRestoredForUserRef = useRef<string | null>(null);
  const lastCloudSigRef = useRef<string>('');
  const snapshotRef = useRef<BotSnapshot | null>(null);
  const themeIdRef = useRef<AppThemeId>('stone');
  const [themeId, setThemeId] = useState<AppThemeId>(() => {
    try {
      return normalizeThemeId(localStorage.getItem('vortexdesk_theme'));
    } catch {
      return 'stone';
    }
  });
  const darkMode = THEME_MAP[themeId]?.isDark ?? false;

  const [snapshot, setSnapshot] = useState<BotSnapshot | null>(null);
  snapshotRef.current = snapshot;
  themeIdRef.current = themeId;
  const [streamConnected, setStreamConnected] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState(readInitialSymbol);
  const [timeframe, setTimeframe] = useState<Timeframe>(readInitialTimeframe);
  const [chart, setChart] = useState<SymbolChartPayload | null>(null);
  const settingsHydratedRef = useRef(false);

  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('vortexdesk_notifs_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const [pushEnabled, setPushEnabled] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted'
  );
  const [activeToast, setActiveToast] = useState<ToastItem | null>(null);
  const [notifications, setNotifications] = useState<ToastItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const notifsEnabledRef = useRef(notificationsEnabled);
  notifsEnabledRef.current = notificationsEnabled;
  const pushRef = useRef(pushEnabled);
  pushRef.current = pushEnabled;
  const notifOpenRef = useRef(notifOpen);
  notifOpenRef.current = notifOpen;
  const notifWrapRef = useRef<HTMLDivElement | null>(null);
  const toastQueueRef = useRef<ToastItem[]>([]);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeToastRef = useRef<ToastItem | null>(null);

  const showNextToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (!notifsEnabledRef.current) {
      toastQueueRef.current = [];
      activeToastRef.current = null;
      setActiveToast(null);
      return;
    }
    const next = toastQueueRef.current.shift() ?? null;
    activeToastRef.current = next;
    setActiveToast(next);
    if (next) {
      toastTimerRef.current = setTimeout(() => {
        activeToastRef.current = null;
        setActiveToast(null);
        toastTimerRef.current = setTimeout(() => {
          showNextToast();
        }, 220);
      }, 4200);
    }
  }, []);

  const dismissActiveToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    activeToastRef.current = null;
    setActiveToast(null);
    if (notifsEnabledRef.current && toastQueueRef.current.length > 0) {
      toastTimerRef.current = setTimeout(() => {
        showNextToast();
      }, 180);
    }
  }, [showNextToast]);

  const toggleNotifications = useCallback(() => {
    setNotificationsEnabled((prev) => {
      const next = !prev;
      notifsEnabledRef.current = next;
      try {
        localStorage.setItem('vortexdesk_notifs_enabled', String(next));
      } catch {
        // Ignore storage restrictions
      }
      if (!next) {
        if (toastTimerRef.current) {
          clearTimeout(toastTimerRef.current);
          toastTimerRef.current = null;
        }
        toastQueueRef.current = [];
        activeToastRef.current = null;
        setActiveToast(null);
        setUnreadCount(0);
      }
      return next;
    });
  }, []);

  const pushToast = useCallback(
    (item: Omit<ToastItem, 'id' | 'createdAt'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const entry: ToastItem = { ...item, id, createdAt: Date.now() };
      setNotifications((prev) => [entry, ...prev].slice(0, 20));
      if (!notifsEnabledRef.current) return;
      if (!notifOpenRef.current) {
        setUnreadCount((c) => Math.min(99, c + 1));
      }
      if (!activeToastRef.current) {
        toastQueueRef.current.push(entry);
        showNextToast();
      } else if (toastQueueRef.current.length < 6) {
        toastQueueRef.current.push(entry);
      }
    },
    [showNextToast]
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifWrapRef.current && !notifWrapRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [notifOpen]);

  useEffect(() => {
    if (!themeMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [themeMenuOpen]);

  // Multi-theme sync
  useEffect(() => {
    applyThemeToDocument(themeId);
    try {
      localStorage.setItem('vortexdesk_theme', themeId);
    } catch {
      // Ignore storage restrictions
    }
  }, [themeId]);

  // Firebase Auth listener for persistent cloud backup across app updates
  useEffect(() => {
    const unsub = onAuthStateChanged(firebaseAuth, (user) => {
      setFirebaseUser(user);
      setCloudAuthReady(true);
      if (!user) {
        cloudRestoredForUserRef.current = null;
        lastCloudSigRef.current = '';
        setCloudSyncError(null);
      }
    });
    return unsub;
  }, []);

  // Persist active route, symbol, and timeframe across reloads
  useEffect(() => {
    try {
      sessionStorage.setItem('vd_active_view', activeView);
      const nextHash = `#/${activeView}`;
      if (window.location.hash !== nextHash) {
        window.history.replaceState(null, '', nextHash);
      }
    } catch {
      // Ignore
    }
  }, [activeView]);

  useEffect(() => {
    try {
      sessionStorage.setItem('vd_selected_symbol', selectedSymbol);
    } catch {
      // Ignore
    }
  }, [selectedSymbol]);

  useEffect(() => {
    try {
      sessionStorage.setItem('vd_timeframe', timeframe);
    } catch {
      // Ignore
    }
  }, [timeframe]);

  const clearPrivateUiState = useCallback(() => {
    setSnapshot(null);
    setChart(null);
    setAiAnalysis(null);
    setAiError(null);
    setNotifications([]);
    setUnreadCount(0);
    toastQueueRef.current = [];
    activeToastRef.current = null;
    setActiveToast(null);
    setNotifOpen(false);
    setStreamConnected(false);
    setSelectedSymbol('EURUSD');
    settingsHydratedRef.current = false;
  }, []);

  const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
  const MIN_AWAY_SPLASH_MS = 3000;
  const LAST_ACTIVE_KEY = 'vd_last_active_at';
  const LEFT_AT_KEY = 'vd_left_at';

  const handleLogout = useCallback(
    (reasonMessage?: string) => {
      const tok = tokenRef.current;
      const headers: Record<string, string> = {};
      if (tok) headers.Authorization = `Bearer ${tok}`;
      fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers,
      }).catch(() => {});
      try {
        localStorage.removeItem(LAST_ACTIVE_KEY);
        localStorage.removeItem(LEFT_AT_KEY);
      } catch {
        // Ignore storage restrictions
      }
      tokenRef.current = null;
      currentUserRef.current = null;
      setSessionToken(null);
      setCurrentUser(null);
      setMotivationSplash(null);
      setSessionNotice(reasonMessage ?? null);
      clearPrivateUiState();
      setActiveView('dashboard');
    },
    [clearPrivateUiState]
  );

  const apiFetch = useCallback(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (tokenRef.current) {
        headers.set('Authorization', `Bearer ${tokenRef.current}`);
      }
      const res = await fetch(input, { ...init, credentials: 'include', headers });
      if (res.status === 401 && currentUserRef.current) {
        handleLogout('Your session expired due to inactivity. Please sign in again.');
      }
      return res;
    },
    [handleLogout]
  );

  // Restore session on browser reload via HttpOnly cookie ONLY if not idle >= 30 minutes
  useEffect(() => {
    let active = true;
    let expiredLocally = false;
    try {
      const raw = localStorage.getItem(LAST_ACTIVE_KEY);
      const lastActive = raw ? Number(raw) : NaN;
      if (Number.isFinite(lastActive) && Date.now() - lastActive >= INACTIVITY_LIMIT_MS) {
        expiredLocally = true;
      }
    } catch {
      // Ignore storage errors
    }

    if (expiredLocally) {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
      try {
        localStorage.removeItem(LAST_ACTIVE_KEY);
        localStorage.removeItem(LEFT_AT_KEY);
      } catch {
        // Ignore
      }
      if (active) {
        setSessionNotice('Signed out after 30 minutes of inactivity. Please sign in again.');
        setAuthChecked(true);
      }
      return () => {
        active = false;
      };
    }

    fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.user) return;
        const user = data.user as AuthUserSummary;
        currentUserRef.current = user;
        setCurrentUser(user);
        try {
          const now = Date.now();
          const leftRaw = localStorage.getItem(LEFT_AT_KEY);
          const leftAt = leftRaw ? Number(leftRaw) : NaN;
          if (Number.isFinite(leftAt)) {
            const elapsed = now - leftAt;
            localStorage.removeItem(LEFT_AT_KEY);
            if (elapsed >= MIN_AWAY_SPLASH_MS && elapsed < INACTIVITY_LIMIT_MS) {
              setMotivationSplash({ awayMinutes: Math.floor(elapsed / 60_000) });
            }
          }
          localStorage.setItem(LAST_ACTIVE_KEY, String(now));
        } catch {
          // Ignore
        }
        setActiveView((prev) => {
          if (prev === 'access' && user.role !== 'admin') return 'dashboard';
          return VALID_VIEWS.includes(prev) ? prev : user.role === 'admin' ? 'access' : 'dashboard';
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, [INACTIVITY_LIMIT_MS, MIN_AWAY_SPLASH_MS]);

  // Enforce 30-minute inactivity timeout while active or when returning to the app
  const activeSessionUserId = currentUser?.id ?? null;
  useEffect(() => {
    if (!activeSessionUserId) return;
    let lastPingAt = 0;

    const recordActivity = () => {
      const now = Date.now();
      try {
        const raw = localStorage.getItem(LAST_ACTIVE_KEY);
        const prev = raw ? Number(raw) : now;
        if (Number.isFinite(prev) && now - prev >= INACTIVITY_LIMIT_MS) {
          handleLogout('Signed out after 30 minutes of inactivity. Please sign in again.');
          return;
        }
        localStorage.setItem(LAST_ACTIVE_KEY, String(now));
      } catch {
        // Ignore
      }
      if (now - lastPingAt >= 60_000) {
        lastPingAt = now;
        const headers: Record<string, string> = {};
        if (tokenRef.current) headers.Authorization = `Bearer ${tokenRef.current}`;
        fetch('/api/auth/activity', {
          method: 'POST',
          credentials: 'include',
          headers,
        })
          .then((r) => {
            if (r.status === 401 && currentUserRef.current) {
              handleLogout('Signed out after 30 minutes of inactivity. Please sign in again.');
            }
          })
          .catch(() => {});
      }
    };

    const checkIdle = (): boolean => {
      try {
        const raw = localStorage.getItem(LAST_ACTIVE_KEY);
        const last = raw ? Number(raw) : NaN;
        if (Number.isFinite(last) && Date.now() - last >= INACTIVITY_LIMIT_MS) {
          handleLogout('Signed out after 30 minutes of inactivity. Please sign in again.');
          return true;
        }
      } catch {
        // Ignore
      }
      return false;
    };

    const markLeftAt = () => {
      try {
        localStorage.setItem(LEFT_AT_KEY, String(Date.now()));
      } catch {
        // Ignore
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        markLeftAt();
        return;
      }
      if (document.visibilityState === 'visible') {
        if (checkIdle()) return;
        try {
          const leftRaw = localStorage.getItem(LEFT_AT_KEY);
          const leftAt = leftRaw ? Number(leftRaw) : NaN;
          if (Number.isFinite(leftAt)) {
            const elapsed = Date.now() - leftAt;
            localStorage.removeItem(LEFT_AT_KEY);
            if (elapsed >= MIN_AWAY_SPLASH_MS && elapsed < INACTIVITY_LIMIT_MS) {
              setMotivationSplash({ awayMinutes: Math.floor(elapsed / 60_000) });
            }
          }
        } catch {
          // Ignore
        }
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'scroll'];
    for (const ev of events) {
      window.addEventListener(ev, recordActivity, { passive: true });
    }
    window.addEventListener('pagehide', markLeftAt);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = setInterval(checkIdle, 15_000);

    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, recordActivity);
      }
      window.removeEventListener('pagehide', markLeftAt);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(intervalId);
    };
  }, [activeSessionUserId, handleLogout, INACTIVITY_LIMIT_MS, MIN_AWAY_SPLASH_MS]);

  const handleAuthenticated = useCallback(
    (session: AuthSessionPayload, notice?: string) => {
      clearPrivateUiState();
      setSessionNotice(null);
      setMotivationSplash(null);
      try {
        localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
        localStorage.removeItem(LEFT_AT_KEY);
      } catch {
        // Ignore
      }
      tokenRef.current = session.sessionToken;
      currentUserRef.current = session.user;
      setSessionToken(session.sessionToken);
      setCurrentUser(session.user);
      const goAdmin = session.redirectTo === 'admin' || session.user.role === 'admin';
      setActiveView(goAdmin ? 'access' : 'dashboard');
      if (notice) {
        pushToast({
          title: goAdmin ? 'Admin Panel Ready' : 'User Panel Ready',
          message: notice,
          tone: 'emerald',
        });
      }
    },
    [clearPrivateUiState, pushToast]
  );

  // SSE live market & bot stream (supports HttpOnly cookie session or Bearer token)
  const activeUserId = currentUser?.id ?? null;
  useEffect(() => {
    if (!activeUserId) return;
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed || !currentUserRef.current) return;
      const streamUrl = tokenRef.current
        ? `/api/stream?token=${encodeURIComponent(tokenRef.current)}`
        : '/api/stream';
      es = new EventSource(streamUrl, { withCredentials: true });
      es.onopen = () => setStreamConnected(true);
      es.onerror = () => {
        setStreamConnected(false);
        es?.close();
        if (!disposed) {
          retryTimer = setTimeout(connect, 2500);
        }
      };

      es.addEventListener('snapshot', (e) => {
        try {
          const parsed = JSON.parse((e as MessageEvent).data) as BotSnapshot;
          setSnapshot(parsed);
        } catch {
          // Ignore malformed packet
        }
      });

      es.addEventListener('signal', (e) => {
        try {
          const sig = JSON.parse((e as MessageEvent).data) as BreakoutSignal;
          if (sig.confidence >= 74) {
            if (soundRef.current && notifsEnabledRef.current) playDeskTone('signal');
            if (pushRef.current && notifsEnabledRef.current) {
              sendBrowserNotification(
                `${sig.symbol} ${sig.side} Breakout (${sig.confidence}%)`,
                sig.reason
              );
            }
            pushToast({
              title: `${sig.symbol} ${sig.side} Breakout · ${sig.confidence}%`,
              message: sig.reason,
              tone: sig.side === 'BUY' ? 'emerald' : 'rose',
            });
          }
        } catch {
          // Ignore
        }
      });

      es.addEventListener('trade_open', (e) => {
        try {
          const pos = JSON.parse((e as MessageEvent).data) as OpenPosition;
          if (soundRef.current && notifsEnabledRef.current) playDeskTone('fill');
          pushToast({
            title: `Opened ${pos.side} ${pos.symbol} (${pos.lotSize.toFixed(2)}L)`,
            message: `${pos.strategyLabel} · Filled in ${pos.executionLatencyMs}ms`,
            tone: 'sky',
          });
        } catch {
          // Ignore
        }
      });

      es.addEventListener('trade_close', (e) => {
        try {
          const t = JSON.parse((e as MessageEvent).data) as ClosedTrade;
          const win = t.netPnl >= 0;
          if (soundRef.current && notifsEnabledRef.current) playDeskTone(win ? 'profit' : 'loss');
          if (pushRef.current && notifsEnabledRef.current && Math.abs(t.netPnl) >= 80) {
            sendBrowserNotification(
              `Closed ${t.symbol}: ${formatUsd(t.netPnl, true)}`,
              `Exit reason: ${t.closeReason}`
            );
          }
          pushToast({
            title: `Closed ${t.symbol} · ${formatUsd(t.netPnl, true)}`,
            message: `${t.closeReason} · Held ${t.durationSec}s`,
            tone: win ? 'emerald' : 'rose',
          });
          if (firebaseAuth.currentUser?.emailVerified) {
            saveCloudClosedTrade(t).catch(() => {});
          }
        } catch {
          // Ignore
        }
      });

      es.addEventListener('alert', (e) => {
        try {
          const alert = JSON.parse((e as MessageEvent).data) as {
            title: string;
            message: string;
            severity: 'success' | 'error';
          };
          pushToast({
            title: alert.title,
            message: alert.message,
            tone: alert.severity === 'success' ? 'emerald' : 'amber',
          });
        } catch {
          // Ignore
        }
      });
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      es?.close();
    };
  }, [pushToast, activeUserId, apiFetch]);

  // Real-time chart polling synchronized with active symbol & timeframe
  const fetchChart = useCallback(async () => {
    if (!currentUserRef.current) return;
    try {
      const res = await apiFetch(`/api/chart/${encodeURIComponent(selectedSymbol)}?timeframe=${timeframe}`);
      if (res.ok) {
        setChart((await res.json()) as SymbolChartPayload);
      }
    } catch {
      // Transient failure; retried on next tick
    }
  }, [selectedSymbol, timeframe, apiFetch]);

  useEffect(() => {
    if (!activeUserId) return;
    fetchChart();
    const timer = setInterval(fetchChart, 900);
    return () => clearInterval(timer);
  }, [fetchChart, activeUserId]);

  // API action handlers
  const handleToggleBot = async () => {
    if (!snapshot) return;
    const willRun = !snapshot.account.botRunning;
    if (willRun) {
      const ws = snapshot.riskSettings.watchedSymbols;
      if (ws.length !== 1 || ws[0] !== selectedSymbol) {
        await apiFetch('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ watchedSymbols: [selectedSymbol] }),
        });
      }
    }
    const res = await apiFetch('/api/bot/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ running: willRun }),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: data.account.botRunning ? `Auto-Scalping ${selectedSymbol}` : 'Auto-Scalping Stopped',
        message: data.account.botRunning
          ? `Monitoring and opening trades on ${selectedSymbol} only.`
          : 'New automated entries stopped; open positions remain monitored.',
        tone: data.account.botRunning ? 'emerald' : 'amber',
      });
    }
  };

  const handlePauseBot = async () => {
    if (!snapshot) return;
    const res = await apiFetch('/api/bot/pause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paused: !snapshot.account.botPaused }),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: data.account.botPaused ? 'Bot Paused' : 'Bot Resumed',
        message: data.account.botPaused
          ? 'New entries paused while open trades remain managed.'
          : 'Automated entry scanning resumed.',
        tone: data.account.botPaused ? 'amber' : 'emerald',
      });
    }
  };

  const handleExecuteManual = async (params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategyLabel?: string;
  }) => {
    const res = await apiFetch('/api/orders/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast({ title: 'Order Rejected', message: data.error || 'Unable to submit order.', tone: 'rose' });
      return;
    }
    setSnapshot(data.snapshot);
  };

  const handleClosePosition = async (positionId: string) => {
    const res = await apiFetch('/api/orders/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positionId }),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
    }
  };

  const handleFlattenAll = async () => {
    const res = await apiFetch('/api/orders/flatten', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: 'All Positions Closed',
        message: `Flattened ${data.closedCount} open trade(s).`,
        tone: 'amber',
      });
    }
  };

  const handleSaveSettings = async (patch: Partial<RiskSettings>) => {
    const res = await apiFetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: 'Settings Saved',
        message: 'Saved privately to your account workspace.',
        tone: 'emerald',
      });
    }
  };

  const handleAddCustomInstrument = async (payload: {
    symbol: string;
    name?: string;
    mt5Symbol?: string;
    category: AssetCategory;
  }) => {
    const res = await apiFetch('/api/instruments/custom', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast({
        title: 'Could Not Add Symbol',
        message: data.error || 'Check symbol format and try again.',
        tone: 'rose',
      });
      return;
    }
    setSnapshot(data.snapshot);
    setSelectedSymbol(data.instrument.symbol);
    pushToast({
      title: `Added ${data.instrument.symbol}`,
      message: 'Enabled for your private automated trading and chart analysis.',
      tone: 'emerald',
    });
  };

  const handleResetSession = async () => {
    const res = await apiFetch('/api/bot/reset-session', { method: 'POST' });
    if (res.ok) {
      setSnapshot((await res.json()) as BotSnapshot);
      pushToast({ title: 'Session Reset', message: 'Daily ledger and equity curve reset.', tone: 'sky' });
    }
  };

  const handleChangeMode = async (mode: ExecutionMode) => {
    const res = await apiFetch('/api/mt5/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushToast({ title: 'Mode Change Failed', message: data.error || 'Could not switch execution mode.', tone: 'rose' });
      return;
    }
    setSnapshot(data.snapshot);
    pushToast({
      title: mode === 'mt5_live' ? 'MT5 Live Bridge Selected' : 'Paper Sandbox Selected',
      message:
        mode === 'mt5_live'
          ? 'New orders are queued for your connected MT5 Expert Advisor.'
          : 'Orders execute instantly in the local sandbox engine.',
      tone: 'sky',
    });
  };

  const handleRequestAiAnalysis = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: selectedSymbol, timeframe }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI analysis failed.');
      setAiAnalysis(data as AiAnalysisResponse);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI analyst.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleTogglePush = async () => {
    if (pushEnabled) {
      setPushEnabled(false);
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      pushToast({
        title: 'Push Alerts Active In-App',
        message: 'Browser notifications are unavailable in this window; toast alerts stay enabled.',
        tone: 'sky',
      });
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        setPushEnabled(true);
        sendBrowserNotification('VortexDesk Alerts Active', 'You will receive real-time breakout notifications.');
      } else {
        pushToast({
          title: 'Notifications Blocked',
          message: 'Allow browser notifications in site settings to receive desktop push alerts.',
          tone: 'amber',
        });
      }
    } catch {
      pushToast({ title: 'Alerts Unavailable', message: 'Using in-app toast alerts instead.', tone: 'amber' });
    }
  };

  const handleInspectSymbol = (sym: string) => {
    setSelectedSymbol(sym);
    setActiveView('dashboard');
  };

  // Restore saved Firestore workspace config into a fresh engine after an update/restart
  const restoreFromCloudIfNeeded = useCallback(
    async (force = false) => {
      const fbUser = firebaseAuth.currentUser;
      const appUser = currentUserRef.current;
      const snap = snapshotRef.current;
      if (!fbUser || !fbUser.emailVerified || !appUser || !snap) return;
      const key = `${fbUser.uid}:${appUser.id}`;
      if (!force && cloudRestoredForUserRef.current === key) return;
      cloudRestoredForUserRef.current = key;
      setCloudSyncing(true);
      setCloudSyncError(null);
      try {
        await ensureCloudUserProfile(appUser.displayName);
        const saved = await loadCloudWorkspaceSettings();
        if (!saved) {
          await saveCloudWorkspaceSettings(snap, themeIdRef.current, appUser.displayName);
          setCloudLastSyncedAt(Date.now());
          return;
        }

        const isFreshServer =
          snap.mt5.selectedBrokerName === 'Not Configured' &&
          !snap.mt5.expectedAccountLogin &&
          !snap.mt5.expectedBrokerServer;

        if (force || isFreshServer) {
          if (saved.brokerId && saved.brokerName && saved.brokerName !== 'Not Configured') {
            await apiFetch('/api/mt5/broker', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                brokerId: saved.brokerId,
                customName: saved.brokerId === 'custom_mt5' ? saved.brokerName : undefined,
                customServer: saved.brokerServer || saved.expectedBrokerServer || '',
                symbolSuffix: saved.symbolSuffix || '',
              }),
            });
          }
          if (saved.expectedAccountLogin || saved.expectedBrokerServer) {
            await apiFetch('/api/mt5/account', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                login: saved.expectedAccountLogin || '',
                server: saved.expectedBrokerServer || '',
              }),
            });
          }
          if (saved.executionMode === 'paper' || saved.executionMode === 'mt5_live') {
            await apiFetch('/api/mt5/mode', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mode: saved.executionMode }),
            });
          }
          await apiFetch('/api/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              activeStrategy: saved.activeStrategy,
              sizingMode: saved.sizingMode === 'risk_pct' ? 'dynamic_risk' : 'fixed',
              fixedLotSize: saved.fixedLotSize,
              riskPerTradePct: saved.riskPerTradePct,
              maxConcurrentTrades: saved.maxConcurrentTrades,
              quickProfitEnabled: saved.quickProfitEnabled,
              quickProfitUsd: saved.quickProfitUsd,
              collectiveProfitEnabled: saved.collectiveProfitEnabled,
              collectiveProfitTargetUsd: saved.collectiveProfitTargetUsd,
              collectiveReopenOnClose: saved.collectiveReopenOnClose,
              lossGuardEnabled: saved.lossGuardEnabled,
              maxDailyLossUsd: saved.maxDailyLossUsd,
              maxConsecutiveLosses: saved.maxConsecutiveLosses,
              maxDrawdownPct: saved.maxDrawdownPct,
              watchedSymbols: saved.watchedSymbols,
            }),
          });
          if (saved.themeId) {
            setThemeId(normalizeThemeId(saved.themeId));
          }
          if (isFreshServer) {
            pushToast({
              title: 'Settings Restored from Cloud',
              message: `Recovered ${saved.brokerName !== 'Not Configured' ? saved.brokerName + ' · ' : ''}strategy, lot size & account preferences.`,
              tone: 'emerald',
            });
          }
        }
        setCloudLastSyncedAt(Date.now());
      } catch (err) {
        setCloudSyncError(err instanceof Error ? err.message : 'Cloud sync error');
      } finally {
        setCloudSyncing(false);
      }
    },
    [apiFetch, pushToast]
  );

  // Trigger cloud restore once both app auth, Firebase auth, and initial snapshot are ready
  const hasSnapshot = Boolean(snapshot);
  useEffect(() => {
    if (!cloudAuthReady || !firebaseUser || !currentUser || !hasSnapshot) return;
    restoreFromCloudIfNeeded(false);
  }, [cloudAuthReady, firebaseUser, currentUser, hasSnapshot, restoreFromCloudIfNeeded]);

  // Debounced auto-save whenever broker, MT5 account link, bot settings, or theme change
  const cloudConfigSig = snapshot
    ? JSON.stringify({
        brokerId: snapshot.mt5.selectedBrokerId,
        brokerName: snapshot.mt5.selectedBrokerName,
        brokerServer: snapshot.mt5.selectedBrokerServer,
        expectedAccountLogin: snapshot.mt5.expectedAccountLogin,
        expectedBrokerServer: snapshot.mt5.expectedBrokerServer,
        symbolSuffix: snapshot.mt5.symbolSuffix,
        mode: snapshot.mt5.mode,
        themeId,
        activeStrategy: snapshot.riskSettings.activeStrategy,
        sizingMode: snapshot.riskSettings.sizingMode,
        fixedLotSize: snapshot.riskSettings.fixedLotSize,
        riskPerTradePct: snapshot.riskSettings.riskPerTradePct,
        maxConcurrentTrades: snapshot.riskSettings.maxConcurrentTrades,
        quickProfitEnabled: snapshot.riskSettings.quickProfitEnabled,
        quickProfitUsd: snapshot.riskSettings.quickProfitUsd,
        collectiveProfitEnabled: snapshot.riskSettings.collectiveProfitEnabled,
        collectiveProfitTargetUsd: snapshot.riskSettings.collectiveProfitTargetUsd,
        collectiveReopenOnClose: snapshot.riskSettings.collectiveReopenOnClose,
        lossGuardEnabled: snapshot.riskSettings.lossGuardEnabled,
        maxDailyLossUsd: snapshot.riskSettings.maxDailyLossUsd,
        maxConsecutiveLosses: snapshot.riskSettings.maxConsecutiveLosses,
        maxDrawdownPct: snapshot.riskSettings.maxDrawdownPct,
        watchedSymbols: snapshot.riskSettings.watchedSymbols,
      })
    : '';

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified || !currentUser || !cloudConfigSig) return;
    if (!cloudRestoredForUserRef.current) return;
    if (cloudConfigSig === lastCloudSigRef.current) return;
    const timer = setTimeout(async () => {
      const latestSnap = snapshotRef.current;
      const appUser = currentUserRef.current;
      if (!latestSnap || !appUser) return;
      setCloudSyncing(true);
      setCloudSyncError(null);
      try {
        await saveCloudWorkspaceSettings(latestSnap, themeIdRef.current, appUser.displayName);
        lastCloudSigRef.current = cloudConfigSig;
        setCloudLastSyncedAt(Date.now());
      } catch (err) {
        setCloudSyncError(err instanceof Error ? err.message : 'Could not save to cloud');
      } finally {
        setCloudSyncing(false);
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [firebaseUser, currentUser, cloudConfigSig]);

  const handleConnectCloudBackup = async () => {
    if (currentUserRef.current?.role !== 'admin') return;
    try {
      setCloudSyncError(null);
      if (!firebaseAuth.currentUser) {
        await signInWithPopup(firebaseAuth, googleProvider);
      }
      cloudRestoredForUserRef.current = null;
      await restoreFromCloudIfNeeded(false);
      if (firebaseAuth.currentUser?.emailVerified) {
        pushToast({
          title: 'Cloud Backup Active',
          message: `Your profile, broker, MT5 link & bot settings are synced with ${firebaseAuth.currentUser.email}.`,
          tone: 'emerald',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not connect Google backup.';
      setCloudSyncError(msg);
      pushToast({ title: 'Cloud Backup Failed', message: msg, tone: 'rose' });
    }
  };

  const handleDisconnectCloudBackup = async () => {
    if (currentUserRef.current?.role !== 'admin') return;
    try {
      await signOut(firebaseAuth);
      pushToast({ title: 'Cloud Backup Disconnected', message: 'Local session continues normally.', tone: 'sky' });
    } catch {
      // Ignore
    }
  };

  const isAdmin = currentUser?.role === 'admin';
  const visibleNavItems = NAV_ITEMS.filter((n) => !n.adminOnly || isAdmin);
  const activeNavMeta = visibleNavItems.find((n) => n.id === activeView) ?? visibleNavItems[0];
  const activeNavLabel = activeNavMeta?.label ?? 'Bot';
  const userInitials = (currentUser?.displayName || 'VD')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#070b12] flex items-center justify-center">
        <Activity className="w-6 h-6 animate-pulse text-sky-500" />
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        onAuthenticated={handleAuthenticated}
        darkMode={darkMode}
        sessionNotice={sessionNotice}
      />
    );
  }

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#faf9f6] dark:bg-[#0d121d] border-r border-[#e3dfd7] dark:border-slate-800">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#e8e4dc] dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-[#27363b] text-white flex items-center justify-center text-xs font-bold shrink-0">
            {userInitials}
          </div>
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
            Tradepro-BOT
          </span>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {visibleNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-2xl text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white dark:bg-emerald-600/25 dark:text-emerald-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-[#efece6] dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {item.id === 'charts' && snapshot && snapshot.positions.length > 0 && (
                <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${active ? 'bg-emerald-500 text-white' : 'bg-[#e3dfd7] dark:bg-slate-800 text-slate-700 dark:text-slate-300'}`}>
                  {snapshot.positions.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Signed-in User Footer */}
      <div className="p-4 border-t border-[#e8e4dc] dark:border-slate-800 space-y-3 text-xs">
        {snapshot && (
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  streamConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {streamConnected ? 'Live' : 'Syncing'}
            </span>
            <span>{snapshot.mt5.mode === 'mt5_live' ? 'MT5 Live' : 'Paper'}</span>
          </div>
        )}

        <div className="pt-2.5 border-t border-[#ece8e1] dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">
              {currentUser.displayName}
            </div>
            <div className="text-[10px] capitalize text-slate-500 dark:text-slate-400">
              {currentUser.role}{currentUser.deviceBound ? ' · 1-Device Lock' : ''}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleLogout()}
            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-[#efece6] dark:hover:bg-slate-800 transition-colors shrink-0"
            title="Sign Out"
            aria-label="Sign Out"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#f2f0ec] dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">{SidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{SidebarContent}</div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Slim Top Bar matching Photos 2 & 3 */}
        <div className="sticky top-0 z-30">
          <header className="relative h-16 px-4 sm:px-6 bg-[#f2f0ec]/95 dark:bg-[#0d121d]/95 backdrop-blur border-b border-[#e3dfd7] dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-xl text-slate-700 dark:text-slate-300 hover:bg-[#e7e3db] dark:hover:bg-slate-800"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="hidden sm:flex w-9 h-9 rounded-xl bg-[#27363b] text-white items-center justify-center text-xs font-bold shrink-0">
                {userInitials}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {activeNavLabel}
                  </h1>
                  {activeView === 'dashboard' && snapshot && (
                    <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
                      {snapshot.mt5.selectedBrokerName !== 'Not Configured' ? snapshot.mt5.selectedBrokerName : 'Tradepro-BOT'}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {activeView === 'dashboard'
                    ? `${selectedSymbol}${snapshot?.mt5.accountLogin ? ` · #${snapshot.mt5.accountLogin}` : ''}`
                    : activeNavMeta?.subtitle || ''}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isAdmin && (
                <CloudSyncButton
                  firebaseUser={firebaseUser}
                  syncing={cloudSyncing}
                  lastSyncedAt={cloudLastSyncedAt}
                  syncError={cloudSyncError}
                  onConnect={handleConnectCloudBackup}
                  onDisconnect={handleDisconnectCloudBackup}
                />
              )}
              <PWAInstallButton compact />
              <div className="relative" ref={notifWrapRef}>
                <button
                  onClick={() => {
                    setNotifOpen((v) => {
                      const next = !v;
                      if (next) setUnreadCount(0);
                      return next;
                    });
                  }}
                  className={`relative p-2 rounded-md border transition-colors ${
                    notificationsEnabled
                      ? 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                  title={notificationsEnabled ? 'Notifications On' : 'Notifications Off'}
                  aria-label="Toggle notifications menu"
                  aria-expanded={notifOpen}
                >
                  {notificationsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                  {notificationsEnabled && unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#25D366] text-[10px] font-semibold leading-4 text-white text-center font-mono tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed inset-x-3 top-16 sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] shadow-2xl overflow-hidden z-50">
                    <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Alerts &amp; Activity
                      </span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={toggleNotifications}
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border transition-colors ${
                            notificationsEnabled
                              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {notificationsEnabled ? 'Popups On' : 'Popups Off'}
                        </button>
                        {notifications.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setNotifications([]);
                              setUnreadCount(0);
                            }}
                            className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                    {!notificationsEnabled && (
                      <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900/60 border-b border-slate-100 dark:border-slate-800/70 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                        <span>Popup notifications are muted.</span>
                        <button
                          type="button"
                          onClick={toggleNotifications}
                          className="font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                        >
                          Turn on
                        </button>
                      </div>
                    )}
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/70">
                      {notifications.length === 0 ? (
                        <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No notifications yet.
                        </div>
                      ) : (
                        notifications.map((n) => {
                          const dotCls =
                            n.tone === 'emerald'
                              ? 'bg-emerald-500'
                              : n.tone === 'rose'
                                ? 'bg-rose-500'
                                : n.tone === 'amber'
                                  ? 'bg-amber-500'
                                  : 'bg-sky-500';
                          return (
                            <div key={n.id} className="px-3.5 py-2.5 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} />
                                  {n.title}
                                </span>
                                <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                                  {new Date(n.createdAt).toLocaleTimeString([], {
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              </div>
                              <p className="mt-0.5 pl-3 text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                                {n.message}
                              </p>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                onClick={() => setSoundEnabled((v) => !v)}
                className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                title={soundEnabled ? 'Mute alert tones' : 'Enable alert tones'}
                aria-label="Toggle sound alerts"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <div className="relative" ref={themeMenuRef}>
                <button
                  type="button"
                  onClick={() => setThemeMenuOpen((v) => !v)}
                  className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  title={`Theme: ${THEME_MAP[themeId].label}`}
                  aria-label="Change color theme"
                  aria-expanded={themeMenuOpen}
                >
                  <Palette className="w-4 h-4" />
                </button>

                {themeMenuOpen && (
                  <div className="fixed right-3 top-16 sm:absolute sm:right-0 sm:top-full sm:mt-2 w-56 rounded-2xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] shadow-2xl p-2 z-50">
                    <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Terminal Theme
                    </div>
                    <div className="space-y-1">
                      {APP_THEMES.map((t) => {
                        const active = t.id === themeId;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setThemeId(t.id);
                              setThemeMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-left transition-colors ${
                              active
                                ? 'bg-[#efece6] dark:bg-slate-800 text-slate-900 dark:text-white'
                                : 'text-slate-600 dark:text-slate-300 hover:bg-[#f7f5f1] dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold truncate">{t.label}</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {t.description}
                              </div>
                            </div>
                            <div className="flex items-center -space-x-1 shrink-0">
                              {t.swatches.map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-3.5 h-3.5 rounded-full border border-black/15"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={fetchChart}
                className="hidden sm:inline-flex p-2 rounded-xl border border-[#ded9d0] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-[#f7f5f1] dark:hover:bg-slate-800 transition-colors"
                title="Refresh live chart"
                aria-label="Refresh live chart"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              {snapshot && (
                <button
                  type="button"
                  onClick={handleToggleBot}
                  title={snapshot.account.botRunning ? 'Stop Bot' : 'Start Bot'}
                  aria-label={snapshot.account.botRunning ? 'Stop Bot' : 'Start Bot'}
                  className={`px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold transition-all shrink-0 shadow-sm ${
                    snapshot.account.botRunning
                      ? 'bg-[#e8f4ec] text-[#15803d] border border-[#c3e2cd] dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                      : 'bg-[#ebe8e1] text-slate-700 border border-[#dad5cb] dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${snapshot.account.botRunning ? (snapshot.account.botPaused ? 'bg-amber-500' : 'bg-[#16a34a]') : 'bg-slate-400'}`} />
                  <span className="hidden sm:inline">
                    {snapshot.account.botRunning ? (snapshot.account.botPaused ? 'Paused' : 'Live') : 'Stopped'}
                  </span>
                  {snapshot.account.botRunning ? (
                    <Square className="w-2.5 h-2.5 fill-current sm:hidden" />
                  ) : (
                    <Play className="w-2.5 h-2.5 fill-current sm:hidden" />
                  )}
                </button>
              )}
            </div>
          </header>

          {/* Single Classic WhatsApp-Style Notification Banner (one at a time) */}
          {notificationsEnabled && activeToast && !notifOpen && (
            <div className="pointer-events-none absolute top-full left-0 right-0 z-40 px-3 sm:px-6 pt-2.5 flex justify-center sm:justify-end">
              {(() => {
                const t = activeToast;
                const avatarCls =
                  t.tone === 'emerald'
                    ? 'bg-[#25D366] text-white'
                    : t.tone === 'rose'
                      ? 'bg-rose-500 text-white'
                      : t.tone === 'amber'
                        ? 'bg-amber-500 text-white'
                        : 'bg-[#25D366] text-white';
                const showTicks = t.tone === 'emerald' || t.tone === 'sky';
                return (
                  <div
                    key={t.id}
                    role="status"
                    className="wa-notif-in pointer-events-auto w-[340px] max-w-full rounded-2xl border border-black/5 dark:border-white/10 bg-[#f0f2f5]/95 dark:bg-[#1f2c33]/95 backdrop-blur-md shadow-[0_12px_32px_rgba(0,0,0,0.22)] px-3.5 py-2.5 flex items-start gap-3"
                  >
                    <div className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center font-bold text-xs tracking-tight shadow-sm ${avatarCls}`}>
                      VD
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-bold text-slate-900 dark:text-slate-100 truncate">
                          VortexDesk
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[10px] font-medium text-slate-500 dark:text-[#8696a0]">
                            now
                          </span>
                          <button
                            type="button"
                            onClick={dismissActiveToast}
                            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                            aria-label="Dismiss notification"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[12px] font-semibold text-slate-800 dark:text-[#e9edef] leading-snug truncate">
                        {t.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#aebac1] leading-snug line-clamp-2 flex items-start gap-1">
                        {showTicks && (
                          <CheckCheck className="w-3.5 h-3.5 text-[#53bdeb] shrink-0 mt-[1px]" />
                        )}
                        <span className="min-w-0">{t.message}</span>
                      </p>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-[1440px] w-full mx-auto">
          {!snapshot ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400 gap-3">
              <Activity className="w-6 h-6 animate-pulse text-[#15803d]" />
              <p className="text-sm">Connecting to live market stream...</p>
            </div>
          ) : activeView === 'dashboard' ? (
            <BotControlView
              snapshot={snapshot}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              timeframe={timeframe}
              chart={chart}
              onToggleBot={handleToggleBot}
              onPauseBot={handlePauseBot}
              onRestartSession={handleResetSession}
              onExecuteManual={handleExecuteManual}
              onClosePosition={handleClosePosition}
              onFlattenAll={handleFlattenAll}
              onSaveSettings={handleSaveSettings}
              onChangeMode={handleChangeMode}
              onOpenFullChart={() => setActiveView('charts')}
              onOpenConfig={() => setActiveView('strategies')}
            />
          ) : activeView === 'charts' ? (
            <DashboardView
              snapshot={snapshot}
              selectedSymbol={selectedSymbol}
              onSelectSymbol={setSelectedSymbol}
              timeframe={timeframe}
              onChangeTimeframe={setTimeframe}
              chart={chart}
              darkMode={darkMode}
              aiAnalysis={aiAnalysis}
              aiLoading={aiLoading}
              aiError={aiError}
              onRequestAiAnalysis={handleRequestAiAnalysis}
              onExecuteManual={handleExecuteManual}
              onClosePosition={handleClosePosition}
              onFlattenAll={handleFlattenAll}
              onOpenScanner={() => setActiveView('scanner')}
              onOpenMt5={() => setActiveView('mt5')}
              onOpenStrategies={() => setActiveView('strategies')}
              onSaveSettings={handleSaveSettings}
            />
          ) : activeView === 'scanner' ? (
            <ScannerView
              snapshot={snapshot}
              pushEnabled={pushEnabled}
              onTogglePush={handleTogglePush}
              onInspectSymbol={handleInspectSymbol}
              onExecuteSignal={handleExecuteManual}
              apiFetch={apiFetch}
            />
          ) : activeView === 'history' ? (
            <HistoryView snapshot={snapshot} onResetSession={handleResetSession} />
          ) : activeView === 'strategies' ? (
            <StrategiesRiskView
              snapshot={snapshot}
              onSaveSettings={handleSaveSettings}
              onAddCustomInstrument={handleAddCustomInstrument}
              apiFetch={apiFetch}
            />
          ) : activeView === 'access' && isAdmin ? (
            <AccessControlView apiFetch={apiFetch} currentUserId={currentUser.id} />
          ) : (
            <Mt5BridgeView
              snapshot={snapshot}
              onChangeMode={handleChangeMode}
              apiFetch={apiFetch}
              userName={currentUser.displayName}
              isAdmin={isAdmin}
              onOpenAdminPanel={() => setActiveView('access')}
            />
          )}
        </main>
      </div>

      {/* Fixed Mobile Bottom Tab Bar matching Photos 2 & 3 */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-0 inset-x-0 z-40 lg:hidden bg-[#faf9f6]/95 dark:bg-[#0d121d]/95 backdrop-blur-md border-t border-[#e3dfd7] dark:border-slate-800 grid grid-cols-4 h-16 px-2"
      >
        {BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeView === tab.id;
          const showBadge = tab.id === 'charts' && snapshot && snapshot.positions.length > 0;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveView(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] transition-colors ${
                active
                  ? 'text-slate-900 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <span className="relative">
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                {showBadge && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-[#15803d] text-white text-[9px] font-bold font-mono tabular-nums flex items-center justify-center">
                    {snapshot.positions.length}
                  </span>
                )}
              </span>
              <span className={`text-[10px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                {tab.label}
              </span>
            </button>
          );
        })}
      </nav>
      {motivationSplash && (
        <ForexMotivationSplash
          returningViewLabel={activeNavLabel}
          awayMinutes={motivationSplash.awayMinutes}
          onContinue={() => {
            setMotivationSplash(null);
            try {
              localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
            } catch {
              // Ignore
            }
          }}
        />
      )}
      <OfflineIndicator />
    </div>
  );
}
