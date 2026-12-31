import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Square,
} from 'lucide-react';
import { LiveMiniChart } from './LiveMiniChart';
import { Mt5AccountLedger } from './Mt5AccountLedger';
import { STRATEGIES, STRATEGY_MAP } from '../lib/instruments';
import { formatUsd } from '../lib/format';
import type {
  BotSnapshot,
  ExecutionMode,
  OrderSide,
  RiskSettings,
  StrategyId,
  SymbolChartPayload,
  Timeframe,
} from '../types/trading';

interface BotControlViewProps {
  snapshot: BotSnapshot;
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  timeframe: Timeframe;
  chart: SymbolChartPayload | null;
  onToggleBot: () => Promise<void>;
  onPauseBot: () => Promise<void>;
  onRestartSession: () => Promise<void>;
  onExecuteManual: (params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    strategyLabel?: string;
  }) => Promise<void>;
  onClosePosition: (id: string) => Promise<void>;
  onFlattenAll: () => Promise<void>;
  onSaveSettings: (patch: Partial<RiskSettings>) => Promise<void>;
  onChangeMode: (mode: ExecutionMode) => Promise<void>;
  onOpenFullChart: () => void;
  onOpenConfig: () => void;
}

function formatTimer(startedAt: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function BotControlView({
  snapshot,
  selectedSymbol,
  onSelectSymbol,
  timeframe,
  chart,
  onToggleBot,
  onPauseBot,
  onRestartSession,
  onExecuteManual,
  onClosePosition,
  onFlattenAll,
  onSaveSettings,
  onChangeMode,
  onOpenFullChart,
  onOpenConfig,
}: BotControlViewProps) {
  const { account, ticks, positions, riskSettings, mt5 } = snapshot;
  const [nowTick, setNowTick] = useState(0);
  const [configOpen, setConfigOpen] = useState(false);
  const [dismissedWarning, setDismissedWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState<'toggle' | 'pause' | 'restart' | 'save' | 'mode' | 'strategy' | null>(null);

  // Quick inline configuration state (ONLY hydrated when opening panel, never wiped by SSE ticks)
  const [sizingModeInput, setSizingModeInput] = useState<'fixed' | 'dynamic_risk'>(riskSettings.sizingMode ?? 'fixed');
  const [lotInput, setLotInput] = useState(String(riskSettings.fixedLotSize ?? 0.05));
  const [riskPctInput, setRiskPctInput] = useState(String(riskSettings.riskPerTradePct ?? 0.75));
  const [maxTradesInput, setMaxTradesInput] = useState(String(riskSettings.maxConcurrentTrades ?? 3));
  const [strategyInput, setStrategyInput] = useState<StrategyId>(riskSettings.activeStrategy);
  const [lossGuardEnabled, setLossGuardEnabled] = useState(riskSettings.lossGuardEnabled ?? true);
  const [maxLossUsd, setMaxLossUsd] = useState(String(riskSettings.maxDailyLossUsd ?? 250));
  const [maxConsecLosses, setMaxConsecLosses] = useState(String(riskSettings.maxConsecutiveLosses ?? 3));
  const [quickProfitUsd, setQuickProfitUsd] = useState(String(riskSettings.quickProfitUsd ?? 8));
  const [collectiveEnabled, setCollectiveEnabled] = useState(riskSettings.collectiveProfitEnabled ?? true);
  const [collectiveTargetUsd, setCollectiveTargetUsd] = useState(String(riskSettings.collectiveProfitTargetUsd ?? 5));
  const [threeSplitEnabled, setThreeSplitEnabled] = useState(Boolean(riskSettings.threeSplitOrders?.enabled));

  useEffect(() => {
    const id = setInterval(() => setNowTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  const hydrateConfigFromSnapshot = () => {
    setSizingModeInput(riskSettings.sizingMode ?? 'fixed');
    setLotInput(String(riskSettings.fixedLotSize ?? 0.05));
    setRiskPctInput(String(riskSettings.riskPerTradePct ?? 0.75));
    setMaxTradesInput(String(riskSettings.maxConcurrentTrades ?? 3));
    setStrategyInput(riskSettings.activeStrategy);
    setLossGuardEnabled(riskSettings.lossGuardEnabled ?? true);
    setMaxLossUsd(String(riskSettings.maxDailyLossUsd ?? 250));
    setMaxConsecLosses(String(riskSettings.maxConsecutiveLosses ?? 3));
    setQuickProfitUsd(String(riskSettings.quickProfitUsd ?? 8));
    setCollectiveEnabled(riskSettings.collectiveProfitEnabled ?? true);
    setCollectiveTargetUsd(String(riskSettings.collectiveProfitTargetUsd ?? 5));
    setThreeSplitEnabled(Boolean(riskSettings.threeSplitOrders?.enabled));
  };

  const toggleConfigPanel = () => {
    setConfigOpen((prev) => {
      const next = !prev;
      if (next) hydrateConfigFromSnapshot();
      return next;
    });
  };

  const activeTick = ticks.find((t) => t.symbol === selectedSymbol) || ticks[0];
  const livePrice = activeTick?.last ?? chart?.candles[chart.candles.length - 1]?.close ?? 0;
  const candles = chart?.symbol === selectedSymbol ? chart.candles : [];
  const netPnl = account.netPnlToday;
  const netPct = account.startingBalance > 0 ? (netPnl / account.startingBalance) * 100 : 0;
  const isPositive = netPnl >= 0;
  const timerStr = formatTimer(account.sessionStartedAt || Date.now());
  void nowTick;

  const strategyDecision = account.activeStrategyDecision;
  const activeStrategyMeta = STRATEGY_MAP[riskSettings.activeStrategy];
  const lossLimitPct =
    riskSettings.lossGuardEnabled && riskSettings.maxDailyLossUsd > 0 && netPnl < 0
      ? Math.min(100, Math.round((Math.abs(netPnl) / riskSettings.maxDailyLossUsd) * 100))
      : 0;
  const collectivePnl = positions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  const collectiveTarget = riskSettings.collectiveProfitTargetUsd ?? 5;
  const collectivePct =
    riskSettings.collectiveProfitEnabled && collectiveTarget > 0 && collectivePnl > 0
      ? Math.min(100, Math.round((collectivePnl / collectiveTarget) * 100))
      : 0;

  const handleToggle = async () => {
    setBusy('toggle');
    try {
      await onToggleBot();
    } finally {
      setBusy(null);
    }
  };

  const handlePause = async () => {
    setBusy('pause');
    try {
      await onPauseBot();
    } finally {
      setBusy(null);
    }
  };

  const handleRestart = async () => {
    setBusy('restart');
    try {
      await onRestartSession();
    } finally {
      setBusy(null);
    }
  };

  const handleSwitchMode = async (mode: ExecutionMode) => {
    if (mode === mt5.mode) return;
    setBusy('mode');
    try {
      await onChangeMode(mode);
    } finally {
      setBusy(null);
    }
  };

  const handleQuickStrategyChange = async (strategyId: StrategyId) => {
    setBusy('strategy');
    try {
      setStrategyInput(strategyId);
      await onSaveSettings({ activeStrategy: strategyId });
    } finally {
      setBusy(null);
    }
  };

  const handleQuickSave = async () => {
    setBusy('save');
    try {
      const lot = Math.max(0.001, Math.min(500, Number(lotInput) || riskSettings.fixedLotSize));
      const riskPct = Math.max(0.01, Math.min(100, Number(riskPctInput) || riskSettings.riskPerTradePct));
      const maxTrades = Math.max(1, Math.min(100, Math.round(Number(maxTradesInput) || riskSettings.maxConcurrentTrades)));
      const maxLoss = Math.max(0, Math.min(10_000_000, Number(maxLossUsd) || 0));
      const maxConsec = Math.max(0, Math.min(100, Math.round(Number(maxConsecLosses) || 0)));
      const qp = Math.max(0.01, Math.min(1_000_000, Number(quickProfitUsd) || 8));
      const cpTarget = Math.max(0.1, Math.min(1_000_000, Number(collectiveTargetUsd) || 5));

      await onSaveSettings({
        sizingMode: sizingModeInput,
        fixedLotSize: lot,
        riskPerTradePct: riskPct,
        maxConcurrentTrades: maxTrades,
        activeStrategy: strategyInput,
        lossGuardEnabled,
        maxDailyLossUsd: maxLoss,
        maxConsecutiveLosses: maxConsec,
        quickProfitUsd: qp,
        collectiveProfitEnabled: collectiveEnabled,
        collectiveProfitTargetUsd: cpTarget,
        threeSplitOrders: {
          enabled: threeSplitEnabled,
          mode: riskSettings.threeSplitOrders?.mode ?? 'split_total',
          tpMultipliers: riskSettings.threeSplitOrders?.tpMultipliers ?? [0.6, 1.0, 1.6],
        },
      });
      setConfigOpen(false);
    } finally {
      setBusy(null);
    }
  };

  const isMt5Live = mt5.mode === 'mt5_live';
  const showLossWarningBanner =
    Boolean(account.circuitBreakerReason) && account.circuitBreakerReason !== dismissedWarning;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* LEFT PANE: Photo 3 Bot Control Center */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-3xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 shadow-sm space-y-5">
          {/* Execution Mode Switcher (MT5 Live Default ↔ Paper Sandbox) */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#efece6] dark:border-slate-800">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {isMt5Live ? (
                mt5.connected ? (
                  <span className="inline-flex items-center gap-1.5 text-[#15803d] dark:text-emerald-400 font-semibold">
                    <span className="w-2 h-2 rounded-full bg-[#16a34a]" />
                    MT5 Live Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-semibold">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    MT5 Live · Awaiting EA
                  </span>
                )
              ) : (
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-semibold">
                  <span className="w-2 h-2 rounded-full bg-sky-500" />
                  Paper Sandbox Mode
                </span>
              )}
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[#f2f0ec] dark:bg-slate-800 border border-[#e3dfd7] dark:border-slate-700 text-[11px]">
              <button
                type="button"
                disabled={busy === 'mode'}
                onClick={() => handleSwitchMode('mt5_live')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  isMt5Live
                    ? 'bg-slate-900 text-white dark:bg-emerald-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                MT5 Live
              </button>
              <button
                type="button"
                disabled={busy === 'mode'}
                onClick={() => handleSwitchMode('paper')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  !isMt5Live
                    ? 'bg-slate-900 text-white dark:bg-sky-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                }`}
              >
                Paper
              </button>
            </div>
          </div>

          {/* Pop-Up Warning Banner Only (Never Terminates Session) */}
          {showLossWarningBanner && (
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold">Loss Warning (Bot Continues)</div>
                <p className="mt-0.5 text-[11px] leading-snug opacity-90">
                  {account.circuitBreakerReason}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDismissedWarning(account.circuitBreakerReason)}
                className="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-700 text-[11px] font-semibold hover:bg-amber-100 dark:hover:bg-amber-900/50 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Session Net P/L Hero Row */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {isMt5Live
                  ? mt5.accountBalance !== null
                    ? 'MT5 Live Session P/L'
                    : 'MT5 Live P/L (Connect EA)'
                  : 'Paper Session Net P/L'}
              </div>
              <div className="mt-0.5 flex items-baseline gap-2.5 flex-wrap">
                <span
                  className={`text-3xl font-bold font-mono tabular-nums tracking-tight ${
                    isPositive
                      ? 'text-[#15803d] dark:text-emerald-400'
                      : 'text-[#dc2626] dark:text-rose-400'
                  }`}
                >
                  {formatUsd(netPnl, true)}
                </span>
                <span
                  className={`text-xs font-semibold font-mono tabular-nums ${
                    isPositive
                      ? 'text-[#16a34a] dark:text-emerald-400'
                      : 'text-[#dc2626] dark:text-rose-400'
                  }`}
                >
                  {netPct >= 0 ? '+' : ''}
                  {netPct.toFixed(2)}%
                </span>
              </div>
            </div>

            <div className="text-right shrink-0">
              <select
                value={selectedSymbol}
                onChange={(e) => {
                  const nextSym = e.target.value;
                  onSelectSymbol(nextSym);
                  void onSaveSettings({ watchedSymbols: [nextSym] });
                }}
                aria-label="Active symbol to trade"
                className="text-xs font-semibold text-slate-900 dark:text-white bg-transparent text-right cursor-pointer focus:outline-none"
              >
                {(ticks.length > 0
                  ? ticks.map((t) => t.symbol)
                  : (snapshot.instruments || []).map((i) => i.symbol)
                ).map((sym) => (
                  <option key={sym} value={sym} className="bg-white dark:bg-slate-900">
                    {sym}
                  </option>
                ))}
              </select>
              <div className="mt-0.5 text-[10px] font-medium text-[#15803d] dark:text-emerald-400">
                Trading {selectedSymbol} only
              </div>
              <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {timerStr}
              </div>
            </div>
          </div>

          {/* Dark Teal Live Mini Line Chart Card (matches Photo 3) */}
          <LiveMiniChart
            symbol={selectedSymbol}
            timeframe={timeframe}
            candles={candles}
            positions={positions}
            livePrice={livePrice}
            onExpandChart={onOpenFullChart}
          />

          {/* Big Tactile Circular Stop / Start Bot Button flanked by Pause & Restart */}
          <div className="pt-2 pb-1 flex items-center justify-center gap-7">
            <button
              type="button"
              disabled={!account.botRunning || busy !== null}
              onClick={handlePause}
              className="flex flex-col items-center gap-1.5 group disabled:opacity-45"
              title={account.botPaused ? 'Resume trading' : 'Pause new entries'}
            >
              <span
                className={`w-12 h-12 rounded-full flex items-center justify-center border transition-all ${
                  account.botPaused
                    ? 'bg-amber-100 border-amber-300 text-amber-700 dark:bg-amber-950/60 dark:border-amber-700 dark:text-amber-300'
                    : 'bg-[#efece7] border-[#e0dbd2] text-slate-700 hover:bg-[#e5e0d8] dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {account.botPaused ? (
                  <Play className="w-4 h-4 fill-current translate-x-[1px]" />
                ) : (
                  <Pause className="w-4 h-4 fill-current" />
                )}
              </span>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                {account.botPaused ? 'Resume' : 'Pause'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={handleToggle}
              className="flex flex-col items-center gap-2 focus:outline-none group"
              aria-label={account.botRunning ? 'Stop Bot' : 'Start Bot'}
            >
              <span
                className={`w-28 h-28 rounded-full flex items-center justify-center transition-transform duration-150 active:scale-95 ${
                  account.botRunning
                    ? 'bg-gradient-to-b from-[#f43f5e] to-[#dc2626] ring-[10px] ring-[#f43f5e]/15 shadow-xl shadow-rose-600/30 hover:from-[#fb7185] hover:to-[#e11d48]'
                    : 'bg-gradient-to-b from-[#22c55e] to-[#15803d] ring-[10px] ring-[#22c55e]/15 shadow-xl shadow-emerald-600/30 hover:from-[#4ade80] hover:to-[#16a34a]'
                }`}
              >
                {account.botRunning ? (
                  <Square className="w-7 h-7 text-white fill-white rounded-[4px]" />
                ) : (
                  <Play className="w-9 h-9 text-white fill-white translate-x-[2px]" />
                )}
              </span>
              <span className="text-sm font-semibold text-slate-900 dark:text-white">
                {account.botRunning
                  ? account.botPaused
                    ? 'Paused · Stop'
                    : 'Stop Bot'
                  : 'Start Bot'}
              </span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={handleRestart}
              className="flex flex-col items-center gap-1.5 group disabled:opacity-45"
              title="Reset session ledger and restart cleanly"
            >
              <span className="w-12 h-12 rounded-full flex items-center justify-center bg-[#efece7] border border-[#e0dbd2] text-slate-700 hover:bg-[#e5e0d8] dark:bg-slate-800 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-700 transition-all">
                <RotateCcw className="w-4 h-4" />
              </span>
              <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                Restart
              </span>
            </button>
          </div>

          {/* Last Action Feed Strip */}
          <div className="rounded-xl bg-[#f7f5f1] dark:bg-slate-900/60 border border-[#ebe7df] dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <BarChart3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {account.lastActionText ||
                  (account.botRunning ? 'Scanning live market setups...' : 'Bot idle — tap Start Bot to trade')}
              </span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
              {account.lastActionLatencyMs ?? Math.round(account.avgExecutionLatencyMs)} ms
            </span>
          </div>

          {/* Active Strategy Selector & Loss Alert Meter */}
          <div className="flex items-start justify-between gap-3 pt-1 text-xs border-t border-[#efece6] dark:border-slate-800">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Trading Strategy
              </div>
              <select
                value={riskSettings.activeStrategy}
                disabled={busy === 'strategy'}
                onChange={(e) => handleQuickStrategyChange(e.target.value as StrategyId)}
                aria-label="Select trading strategy"
                className="w-full max-w-[230px] rounded-lg border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {STRATEGIES.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.shortName}
                  </option>
                ))}
              </select>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                {riskSettings.activeStrategy === 'auto_adaptive' && strategyDecision
                  ? `${strategyDecision.symbol} (${strategyDecision.regime}): ${strategyDecision.strategyLabel}`
                  : activeStrategyMeta?.idealRegime || 'Active regime filter'}
              </div>
            </div>
            {riskSettings.lossGuardEnabled && (
              <div className="text-right shrink-0">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Loss Alert
                </div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {account.consecutiveLosses}/{riskSettings.maxConsecutiveLosses || '∞'} L
                </div>
                <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Warn ${riskSettings.maxDailyLossUsd || '∞'}
                </div>
              </div>
            )}
          </div>

          {/* Autopilot v5 Ladder Basket Live Status */}
          {riskSettings.activeStrategy === 'autopilot_ladder' && account.autopilotBasket && (() => {
            const b = account.autopilotBasket;
            const pct = b.basketTargetUsd > 0 && b.basketPnl > 0
              ? Math.min(100, Math.round((b.basketPnl / b.basketTargetUsd) * 100))
              : 0;
            const phaseLabel =
              b.phase === 'cooldown'
                ? `Cooldown ${b.cooldownRemainingSec ?? 0}s`
                : b.phase === 'filling_group'
                  ? b.cooldownRemainingSec && b.cooldownRemainingSec > 0
                    ? `Next trade in ${b.cooldownRemainingSec}s`
                    : 'Filling group'
                  : b.phase === 'waiting_distance'
                    ? b.nextGroupTriggerPrice !== null
                      ? `Next G${b.groupIndex + 1} @ ${b.nextGroupTriggerPrice}`
                      : 'Monitoring distance'
                    : 'Ready for G0';
            return (
              <div className="rounded-xl bg-[#f0f7f2] dark:bg-emerald-950/25 border border-[#cfe5d6] dark:border-emerald-900/60 p-3 space-y-2 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Autopilot v5 · G{b.groupIndex} ({b.tradesInGroup}/{b.tradesPerGroup}) {b.direction ? `· ${b.direction}` : ''}
                  </span>
                  <span className="font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                    Lot {b.currentLot.toFixed(2)} · {b.totalBasketTrades} open
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                  <span>{phaseLabel}</span>
                  <span className="font-mono tabular-nums">
                    {formatUsd(b.basketPnl, true)} / ${b.basketTargetUsd.toFixed(2)}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/80 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#15803d] dark:bg-emerald-500 transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })()}

          {/* Collective Profit Basket Progress Meter */}
          {riskSettings.activeStrategy !== 'autopilot_ladder' && riskSettings.collectiveProfitEnabled && collectiveTarget > 0 && positions.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  Collective Target (Close All &amp; Re-Open)
                </span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatUsd(collectivePnl, true)} / ${collectiveTarget.toFixed(2)}
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#ebe7df] dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#15803d] dark:bg-emerald-500 transition-all"
                  style={{ width: `${collectivePct}%` }}
                />
              </div>
            </div>
          )}

          {/* Loss Warning Meter (Pop-up alert only) */}
          {riskSettings.lossGuardEnabled && riskSettings.maxDailyLossUsd > 0 && netPnl < 0 && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                  <AlertTriangle className="w-3 h-3" />
                  Loss Warning Meter
                </span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {lossLimitPct}% of alert
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#ebe7df] dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    lossLimitPct >= 80 ? 'bg-amber-600' : 'bg-amber-400'
                  }`}
                  style={{ width: `${lossLimitPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Compact Balance / Equity / W-L / Open Strip (matches Photo 3) */}
          <div className="grid grid-cols-4 gap-2 pt-3 border-t border-[#efece6] dark:border-slate-800 text-xs">
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Balance</div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {formatUsd(account.balance)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Equity</div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5 truncate">
                {formatUsd(account.equity)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Win / Loss</div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {account.wins}W · {account.losses}L
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">Open</div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {positions.length}/{riskSettings.maxConcurrentTrades}
              </div>
            </div>
          </div>
        </div>

        {/* Inline Expandable Bot Configuration Card (matches Photo 3 bottom card) */}
        <div className="rounded-3xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] shadow-sm overflow-hidden">
          <button
            type="button"
            onClick={toggleConfigPanel}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#f9f7f3] dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Bot Configuration
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 truncate">
                {riskSettings.sizingMode === 'fixed' ? `Lot ${riskSettings.fixedLotSize.toFixed(2)}` : `Risk ${riskSettings.riskPerTradePct}%`} · Max {riskSettings.maxConcurrentTrades} · Cycle {riskSettings.collectiveProfitEnabled ? `$${riskSettings.collectiveProfitTargetUsd}` : 'Off'} · Alert {riskSettings.lossGuardEnabled ? `$${riskSettings.maxDailyLossUsd}` : 'Off'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-semibold text-[#15803d] dark:text-emerald-400">
                {riskSettings.watchedSymbols.length} Active
              </span>
              {configOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </div>
          </button>

          {configOpen && (
            <div className="px-5 pb-5 pt-2 border-t border-[#efece6] dark:border-slate-800 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#f7f5f1] dark:bg-slate-900/60 border border-[#ebe7df] dark:border-slate-800 p-2">
                <span className="text-slate-600 dark:text-slate-400 font-medium pl-1">Position Sizing</span>
                <div className="inline-flex p-0.5 rounded-lg bg-white dark:bg-slate-800 border border-[#dcd7ce] dark:border-slate-700 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSizingModeInput('fixed')}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      sizingModeInput === 'fixed' ? 'bg-slate-900 text-white dark:bg-emerald-600' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Fixed Lot
                  </button>
                  <button
                    type="button"
                    onClick={() => setSizingModeInput('dynamic_risk')}
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      sizingModeInput === 'dynamic_risk' ? 'bg-slate-900 text-white dark:bg-emerald-600' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Risk %
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {sizingModeInput === 'fixed' ? (
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Lot Size</span>
                    <input
                      type="number"
                      min="0.001"
                      max="500"
                      step="any"
                      value={lotInput}
                      onChange={(e) => setLotInput(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                ) : (
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Risk Per Trade (%)</span>
                    <input
                      type="number"
                      min="0.01"
                      max="100"
                      step="any"
                      value={riskPctInput}
                      onChange={(e) => setRiskPctInput(e.target.value)}
                      className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                )}
                <label className="block">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Max Open Trades</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    value={maxTradesInput}
                    onChange={(e) => setMaxTradesInput(e.target.value)}
                    className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">Trading Strategy</span>
                <select
                  value={strategyInput}
                  onChange={(e) => setStrategyInput(e.target.value as StrategyId)}
                  className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                >
                  {STRATEGIES.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="rounded-xl bg-[#fffbf2] dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/50 p-3 space-y-3">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="font-semibold text-amber-900 dark:text-amber-200">
                    Loss Warning Pop-Up Alert (No Auto-Stop)
                  </span>
                  <input
                    type="checkbox"
                    checked={lossGuardEnabled}
                    onChange={(e) => setLossGuardEnabled(e.target.checked)}
                    className="w-4 h-4 accent-amber-600"
                  />
                </label>

                {lossGuardEnabled && (
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Warn Loss ($)</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={maxLossUsd}
                        onChange={(e) => setMaxLossUsd(e.target.value)}
                        className="w-full rounded-lg border border-[#dcd7ce] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Loss Streak</span>
                      <input
                        type="number"
                        min="0"
                        max="50"
                        value={maxConsecLosses}
                        onChange={(e) => setMaxConsecLosses(e.target.value)}
                        className="w-full rounded-lg border border-[#dcd7ce] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Quick TP ($)</span>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        value={quickProfitUsd}
                        onChange={(e) => setQuickProfitUsd(e.target.value)}
                        className="w-full rounded-lg border border-[#dcd7ce] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-white"
                      />
                    </label>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#f0f7f2] dark:bg-emerald-950/30 border border-[#cfe5d6] dark:border-emerald-900/60 p-3 space-y-2.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Collective Profit Cycle (Close All &amp; Re-Open)
                  </span>
                  <input
                    type="checkbox"
                    checked={collectiveEnabled}
                    onChange={(e) => setCollectiveEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#15803d]"
                  />
                </label>
                {collectiveEnabled && (
                  <label className="block">
                    <span className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 block mb-1">
                      Close all trades &amp; open new ones when combined profit hits ($)
                    </span>
                    <input
                      type="number"
                      min="0.1"
                      step="1"
                      value={collectiveTargetUsd}
                      onChange={(e) => setCollectiveTargetUsd(e.target.value)}
                      className="w-full rounded-lg border border-[#c3dfc9] dark:border-emerald-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                )}
              </div>

              <label className="flex items-center justify-between gap-2 rounded-xl bg-[#f7f5f1] dark:bg-slate-900/60 border border-[#ebe7df] dark:border-slate-800 px-3 py-2.5 cursor-pointer">
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  3-Split Orders on Signal (BUY/SELL &rarr; 3 Legs)
                </span>
                <input
                  type="checkbox"
                  checked={threeSplitEnabled}
                  onChange={(e) => setThreeSplitEnabled(e.target.checked)}
                  className="w-4 h-4 accent-sky-600"
                />
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy === 'save'}
                  onClick={handleQuickSave}
                  className="flex-1 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white py-2.5 text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {busy === 'save' ? 'Saving...' : 'Apply Bot Settings'}
                </button>
                <button
                  type="button"
                  onClick={onOpenConfig}
                  className="px-3.5 py-2.5 rounded-xl border border-[#dcd7ce] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-[#f7f5f1] dark:hover:bg-slate-800 text-xs font-semibold whitespace-nowrap"
                >
                  All Settings
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT PANE: Photo 1 & 3 MT5 Account Metrics & Live Positions Ledger */}
      <div className="lg:col-span-7 space-y-4">
        <Mt5AccountLedger
          snapshot={snapshot}
          selectedSymbol={selectedSymbol}
          onSelectSymbol={onSelectSymbol}
          onExecuteManual={onExecuteManual}
          onClosePosition={onClosePosition}
          onFlattenAll={onFlattenAll}
        />

        {/* Compact Live Market Structure & SMC Snapshot Strip */}
        {activeTick?.indicators?.smc && (
          <div className="rounded-3xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#15803d] dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Smart Money Structure · {selectedSymbol}
                </h3>
              </div>
              <button
                type="button"
                onClick={onOpenFullChart}
                className="text-xs font-semibold text-[#1d6fe2] dark:text-sky-400 hover:underline"
              >
                Open Candlestick Chart
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Structure Bias</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeTick.indicators.smc.bias}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Event / Sweep</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeTick.indicators.smc.liquiditySweep !== 'None'
                    ? activeTick.indicators.smc.liquiditySweep
                    : activeTick.indicators.smc.structureEvent !== 'None'
                      ? activeTick.indicators.smc.structureEvent
                      : 'Consolidating'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Dealing Zone</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeTick.indicators.smc.zone}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Active OB / FVG</div>
                <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeTick.indicators.smc.orderBlock
                    ? `${activeTick.indicators.smc.orderBlock.type === 'bullish' ? 'Bull' : 'Bear'} OB`
                    : activeTick.indicators.smc.fairValueGap
                      ? `${activeTick.indicators.smc.fairValueGap.type === 'bullish' ? 'Bull' : 'Bear'} FVG`
                      : 'None'}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
