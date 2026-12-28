import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Cable,
  History,
  LayoutDashboard,
  Menu,
  Moon,
  Pause,
  Play,
  Radar,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { ScannerView } from './components/ScannerView';
import { HistoryView } from './components/HistoryView';
import { StrategiesRiskView } from './components/StrategiesRiskView';
import { Mt5BridgeView } from './components/Mt5BridgeView';
import { formatUsd, playDeskTone, sendBrowserNotification } from './lib/format';
import type {
  AiAnalysisResponse,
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

type ViewId = 'dashboard' | 'scanner' | 'history' | 'strategies' | 'mt5';

interface ToastItem {
  id: string;
  title: string;
  message: string;
  tone: 'emerald' | 'rose' | 'amber' | 'sky';
}

const NAV_ITEMS: { id: ViewId; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Trading Desk', icon: LayoutDashboard },
  { id: 'scanner', label: 'Signal Scanner', icon: Radar },
  { id: 'history', label: 'Trade History', icon: History },
  { id: 'strategies', label: 'Strategies & Risk', icon: SlidersHorizontal },
  { id: 'mt5', label: 'MT5 Bridge', icon: Cable },
];

export default function App() {
  const [activeView, setActiveView] = useState<ViewId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof document !== 'undefined') return document.documentElement.classList.contains('dark');
    return true;
  });

  const [snapshot, setSnapshot] = useState<BotSnapshot | null>(null);
  const [streamConnected, setStreamConnected] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState('NVDA');
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [chart, setChart] = useState<SymbolChartPayload | null>(null);

  const [aiAnalysis, setAiAnalysis] = useState<AiAnalysisResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [soundEnabled, setSoundEnabled] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(
    () => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted'
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const pushRef = useRef(pushEnabled);
  pushRef.current = pushEnabled;

  const pushToast = useCallback((item: Omit<ToastItem, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...item, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Theme sync
  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('vortexdesk_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage restrictions
    }
  }, [darkMode]);

  // SSE live market & bot stream
  useEffect(() => {
    let es: EventSource | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      es = new EventSource('/api/stream');
      es.onopen = () => setStreamConnected(true);
      es.onerror = () => {
        setStreamConnected(false);
        es?.close();
        if (!disposed) {
          retryTimer = setTimeout(connect, 2000);
        }
      };

      es.addEventListener('snapshot', (e) => {
        try {
          setSnapshot(JSON.parse((e as MessageEvent).data) as BotSnapshot);
        } catch {
          // Ignore malformed packet
        }
      });

      es.addEventListener('signal', (e) => {
        try {
          const sig = JSON.parse((e as MessageEvent).data) as BreakoutSignal;
          if (sig.confidence >= 74) {
            if (soundRef.current) playDeskTone('signal');
            if (pushRef.current) {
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
          if (soundRef.current) playDeskTone('fill');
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
          if (soundRef.current) playDeskTone(win ? 'profit' : 'loss');
          if (pushRef.current && Math.abs(t.netPnl) >= 80) {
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
  }, [pushToast]);

  // Real-time chart polling synchronized with active symbol & timeframe
  const fetchChart = useCallback(async () => {
    try {
      const res = await fetch(`/api/chart/${encodeURIComponent(selectedSymbol)}?timeframe=${timeframe}`);
      if (res.ok) {
        setChart((await res.json()) as SymbolChartPayload);
      }
    } catch {
      // Transient failure; retried on next tick
    }
  }, [selectedSymbol, timeframe]);

  useEffect(() => {
    fetchChart();
    const timer = setInterval(fetchChart, 900);
    return () => clearInterval(timer);
  }, [fetchChart]);

  // API action handlers
  const handleToggleBot = async () => {
    if (!snapshot) return;
    const res = await fetch('/api/bot/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ running: !snapshot.account.botRunning }),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: data.account.botRunning ? 'Auto-Scalping Active' : 'Auto-Scalping Paused',
        message: data.account.botRunning
          ? 'Monitoring live setups and managing stops automatically.'
          : 'New automated entries paused; open positions remain monitored.',
        tone: data.account.botRunning ? 'emerald' : 'amber',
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
    const res = await fetch('/api/orders/manual', {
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
    const res = await fetch('/api/orders/close', {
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
    const res = await fetch('/api/orders/flatten', { method: 'POST' });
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
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: 'Risk Settings Saved',
        message: 'Strategy parameters and stops updated live.',
        tone: 'emerald',
      });
    }
  };

  const handleResetSession = async () => {
    const res = await fetch('/api/bot/reset-session', { method: 'POST' });
    if (res.ok) {
      setSnapshot((await res.json()) as BotSnapshot);
      pushToast({ title: 'Session Reset', message: 'Daily ledger and equity curve reset.', tone: 'sky' });
    }
  };

  const handleChangeMode = async (mode: ExecutionMode) => {
    const res = await fetch('/api/mt5/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    if (res.ok) {
      const data = await res.json();
      setSnapshot(data.snapshot);
      pushToast({
        title: mode === 'mt5_live' ? 'MT5 Live Bridge Selected' : 'Paper Sandbox Selected',
        message:
          mode === 'mt5_live'
            ? 'New orders are queued for your connected MT5 Expert Advisor.'
            : 'Orders execute instantly in the local sandbox engine.',
        tone: 'sky',
      });
    }
  };

  const handleRequestAiAnalysis = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/analyze', {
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

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeView)?.label ?? 'Trading Desk';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-[#0d121d] border-r border-slate-200 dark:border-slate-800">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
        <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
          VortexDesk
        </span>
        <button
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              onClick={() => {
                setActiveView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-900 text-white dark:bg-sky-600/20 dark:text-sky-300'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Live Stream & Daily Risk Gauge Footer */}
      {snapshot && (
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs">
          <div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              <span>Daily Risk Guard</span>
              <span className="font-mono tabular-nums">{snapshot.account.dailyLossUsedPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-transform origin-left ${
                  snapshot.account.dailyLossUsedPct > 70 ? 'bg-rose-500' : 'bg-sky-500'
                }`}
                style={{ width: `${Math.min(100, snapshot.account.dailyLossUsedPct)}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  streamConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {streamConnected ? 'Live Feed' : 'Reconnecting'}
            </span>
            <span>{snapshot.mt5.mode === 'mt5_live' ? 'MT5 Bridge' : 'Paper Mode'}</span>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100">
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
        {/* Clean Slim Top Bar */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-white/95 dark:bg-[#0d121d]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              {activeNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setSoundEnabled((v) => !v)}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={soundEnabled ? 'Mute alert tones' : 'Enable alert tones'}
              aria-label="Toggle sound alerts"
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setDarkMode((v) => !v)}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle dark mode"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {snapshot && (
              <button
                onClick={handleToggleBot}
                className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  snapshot.account.botRunning
                    ? 'bg-amber-600 hover:bg-amber-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
              >
                {snapshot.account.botRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    Pause Bot
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    Start Bot
                  </>
                )}
              </button>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {!snapshot ? (
            <div className="flex flex-col items-center justify-center py-24 text-slate-500 dark:text-slate-400 gap-3">
              <Activity className="w-6 h-6 animate-pulse text-sky-500" />
              <p className="text-sm">Connecting to live market stream...</p>
            </div>
          ) : activeView === 'dashboard' ? (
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
            />
          ) : activeView === 'scanner' ? (
            <ScannerView
              snapshot={snapshot}
              pushEnabled={pushEnabled}
              onTogglePush={handleTogglePush}
              onInspectSymbol={handleInspectSymbol}
              onExecuteSignal={handleExecuteManual}
            />
          ) : activeView === 'history' ? (
            <HistoryView snapshot={snapshot} onResetSession={handleResetSession} />
          ) : activeView === 'strategies' ? (
            <StrategiesRiskView snapshot={snapshot} onSaveSettings={handleSaveSettings} />
          ) : (
            <Mt5BridgeView snapshot={snapshot} onChangeMode={handleChangeMode} />
          )}
        </main>
      </div>

      {/* Live Toast Notifications Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
          {toasts.map((t) => {
            const borderCls =
              t.tone === 'emerald'
                ? 'border-emerald-500/40'
                : t.tone === 'rose'
                  ? 'border-rose-500/40'
                  : t.tone === 'amber'
                    ? 'border-amber-500/40'
                    : 'border-sky-500/40';
            return (
              <div
                key={t.id}
                className={`pointer-events-auto rounded-lg border ${borderCls} bg-white/95 dark:bg-[#111827]/95 backdrop-blur shadow-lg px-3.5 py-2.5 text-xs`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{t.title}</span>
                  <button
                    onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    aria-label="Dismiss notification"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-snug">{t.message}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
