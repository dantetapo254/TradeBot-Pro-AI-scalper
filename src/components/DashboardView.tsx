import { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Brain,
  Cable,
  Loader2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CandlestickChart } from './CandlestickChart';
import { EquityCurveChart } from './EquityCurveChart';
import { BrokerLogo } from './BrokerLogo';
import { INSTRUMENT_MAP, STRATEGY_MAP } from '../lib/instruments';
import { formatAgo, formatPrice, formatTime, formatUsd } from '../lib/format';
import type {
  AiAnalysisResponse,
  BotSnapshot,
  BreakoutSignal,
  OrderSide,
  RiskSettings,
  SymbolChartPayload,
  Timeframe,
} from '../types/trading';

interface DashboardViewProps {
  snapshot: BotSnapshot;
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  timeframe: Timeframe;
  onChangeTimeframe: (tf: Timeframe) => void;
  chart: SymbolChartPayload | null;
  darkMode: boolean;
  aiAnalysis: AiAnalysisResponse | null;
  aiLoading: boolean;
  aiError: string | null;
  onRequestAiAnalysis: () => void;
  onExecuteManual: (params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategyLabel?: string;
  }) => Promise<void>;
  onClosePosition: (id: string) => Promise<void>;
  onFlattenAll: () => Promise<void>;
  onOpenScanner: () => void;
  onOpenMt5: () => void;
  onOpenStrategies: () => void;
  onSaveSettings?: (patch: Partial<RiskSettings>) => Promise<void>;
}

const TIMEFRAMES: Timeframe[] = ['15s', '1m', '5m', '15m'];

export function DashboardView({
  snapshot,
  selectedSymbol,
  onSelectSymbol,
  timeframe,
  onChangeTimeframe,
  chart,
  darkMode,
  aiAnalysis,
  aiLoading,
  aiError,
  onRequestAiAnalysis,
  onExecuteManual,
  onClosePosition,
  onFlattenAll,
  onOpenScanner,
  onOpenMt5,
  onOpenStrategies,
  onSaveSettings,
}: DashboardViewProps) {
  const { account, ticks, positions, signals, riskSettings, equityCurve, mt5 } = snapshot;
  const [lotSize, setLotSize] = useState(() => Number(riskSettings.fixedLotSize || 0.1).toFixed(2));
  const [maxTradesInput, setMaxTradesInput] = useState(() => String(riskSettings.maxConcurrentTrades || 3));
  const [savingQuickRisk, setSavingQuickRisk] = useState(false);
  const [customSl, setCustomSl] = useState('');
  const [customTp, setCustomTp] = useState('');
  const [executing, setExecuting] = useState<OrderSide | null>(null);

  useEffect(() => {
    setLotSize(Number(riskSettings.fixedLotSize || 0.1).toFixed(2));
  }, [riskSettings.fixedLotSize]);

  useEffect(() => {
    setMaxTradesInput(String(riskSettings.maxConcurrentTrades || 3));
  }, [riskSettings.maxConcurrentTrades]);

  const handleSaveQuickRisk = async () => {
    if (!onSaveSettings) return;
    const lots = Number(lotSize);
    const maxTrades = Math.max(1, Math.min(50, Math.round(Number(maxTradesInput) || 1)));
    const patch: Partial<RiskSettings> = { maxConcurrentTrades: maxTrades };
    if (Number.isFinite(lots) && lots >= 0.001 && lots <= 500) {
      patch.sizingMode = 'fixed';
      patch.fixedLotSize = lots;
    }
    setSavingQuickRisk(true);
    try {
      await onSaveSettings(patch);
    } finally {
      setSavingQuickRisk(false);
    }
  };

  // Indicator toggles
  const [showEma9, setShowEma9] = useState(true);
  const [showEma21, setShowEma21] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [showVwap, setShowVwap] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showPatterns, setShowPatterns] = useState(true);

  const activeTick = ticks.find((t) => t.symbol === selectedSymbol) || ticks[0];
  const dynamicInst = snapshot.instruments?.find((i) => i.symbol === selectedSymbol);
  const inst = dynamicInst || INSTRUMENT_MAP[selectedSymbol];
  const strategyMeta = STRATEGY_MAP[riskSettings.activeStrategy];
  const watchedSet = new Set(riskSettings.watchedSymbols);
  const switcherTicks = ticks.filter((t) => watchedSet.has(t.symbol));
  const visibleTicks = switcherTicks.length > 0 ? switcherTicks : ticks.slice(0, 10);

  const handleManual = async (side: OrderSide) => {
    const lots = Number(lotSize);
    if (!Number.isFinite(lots) || lots <= 0) return;
    setExecuting(side);
    try {
      await onExecuteManual({
        symbol: selectedSymbol,
        side,
        lotSize: lots,
        stopLoss: customSl ? Number(customSl) : undefined,
        takeProfit: customTp ? Number(customTp) : undefined,
      });
      setCustomSl('');
      setCustomTp('');
    } finally {
      setExecuting(null);
    }
  };

  const handleFollowAi = async () => {
    if (!aiAnalysis || aiAnalysis.action === 'WAIT') return;
    const lots = Number(lotSize) || 0.5;
    setExecuting(aiAnalysis.action);
    try {
      await onExecuteManual({
        symbol: aiAnalysis.symbol,
        side: aiAnalysis.action,
        lotSize: lots,
        stopLoss: aiAnalysis.stopLoss,
        takeProfit: aiAnalysis.takeProfit,
        strategyLabel: 'AI Recommendation',
      });
    } finally {
      setExecuting(null);
    }
  };

  const handleSignalTrade = async (sig: BreakoutSignal) => {
    const lots = Number(lotSize) || 0.5;
    await onExecuteManual({
      symbol: sig.symbol,
      side: sig.side,
      lotSize: lots,
      stopLoss: sig.stopLoss,
      takeProfit: sig.takeProfit,
      strategyLabel: sig.strategyLabel,
    });
  };

  const matchingAi = aiAnalysis && aiAnalysis.symbol === selectedSymbol ? aiAnalysis : null;

  // Clean, simplified LIVE-ONLY MT5 Terminal (no sandbox PnL, no simulated trades, no clutter)
  if (account.executionMode === 'mt5_live') {
    const canSendLive = mt5.connected && mt5.accountMatched !== false;
    return (
      <div className="space-y-4">
        {/* Live Broker Account Bar */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <BrokerLogo brokerId={mt5.selectedBrokerId} name={mt5.selectedBrokerName} size="lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  {mt5.selectedBrokerName}
                </span>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {mt5.accountLogin || mt5.expectedAccountLogin || 'No login linked'} ·{' '}
                  {mt5.brokerServer || mt5.expectedBrokerServer || mt5.selectedBrokerServer}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                    canSendLive
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${canSendLive ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  {mt5.accountMatched === false
                    ? 'Account Mismatch'
                    : mt5.connected
                      ? 'Live MT5 Ready'
                      : 'Awaiting EA Heartbeat'}
                </span>
              </div>
              <div className="mt-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 flex flex-wrap gap-x-4 gap-y-0.5">
                <span>Balance: {mt5.accountBalance !== null ? formatUsd(mt5.accountBalance) : '—'}</span>
                <span>Equity: {mt5.accountEquity !== null ? formatUsd(mt5.accountEquity) : '—'}</span>
                <span>Leverage: {mt5.accountLeverage || '—'}</span>
                <span>
                  Sizing: {riskSettings.sizingMode === 'fixed' ? `${Number(riskSettings.fixedLotSize).toFixed(2)} lots` : `${riskSettings.riskPerTradePct}% risk`} · Max {riskSettings.maxConcurrentTrades} open
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-xs">
            <button
              onClick={onOpenStrategies}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Lots &amp; Pairs
            </button>
            <button
              onClick={onOpenMt5}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <Cable className="w-3.5 h-3.5" />
              Bridge Setup
            </button>
          </div>
        </div>

        {/* Outdated EA Warning Banner */}
        {mt5.connected && mt5.eaVersion !== '2.50' && (
          <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong>Outdated MT5 EA detected ({mt5.eaVersion ? `v${mt5.eaVersion}` : 'pre-v2.50'}):</strong> Compile and attach <strong>VortexDesk_Bridge.mq5 v2.50</strong> to sync live broker quotes &amp; stops levels and fix <em>invalid stops / invalid order</em> rejections.
            </span>
            <button
              type="button"
              onClick={onOpenMt5}
              className="font-semibold underline whitespace-nowrap"
            >
              Open Bridge
            </button>
          </div>
        )}

        {/* User's Auto-Traded Symbol Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {visibleTicks.map((t) => {
            const active = t.symbol === selectedSymbol;
            return (
              <button
                key={t.symbol}
                onClick={() => onSelectSymbol(t.symbol)}
                className={`px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors ${
                  active
                    ? 'border-emerald-500 bg-emerald-50 text-slate-900 dark:bg-emerald-950/35 dark:text-white'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] text-slate-600 dark:text-slate-300'
                }`}
              >
                <span className="font-semibold">{t.symbol}</span>
                <span className="font-mono tabular-nums">{formatPrice(t.last, t.symbol)}</span>
              </button>
            );
          })}
        </div>

        {/* Simple Live Chart + Direct MT5 Order Ticket */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
          <div className="xl:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{selectedSymbol}</span>
                {activeTick && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {formatPrice(activeTick.last, selectedSymbol)} · {activeTick.indicators.trendBias}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 p-0.5 rounded bg-slate-100 dark:bg-slate-800">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => onChangeTimeframe(tf)}
                    className={`px-2 py-1 text-[11px] font-medium rounded ${
                      timeframe === tf ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white' : 'text-slate-500'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 min-h-[340px]">
              {chart && chart.candles.length > 0 ? (
                <CandlestickChart
                  candles={chart.candles}
                  patterns={chart.patterns}
                  digits={chart.instrument.digits}
                  symbol={selectedSymbol}
                  positions={[]}
                  aiAnalysis={aiAnalysis}
                  darkMode={darkMode}
                  showEma9={showEma9}
                  showEma21={showEma21}
                  showEma50={showEma50}
                  showVwap={showVwap}
                  showBollinger={showBollinger}
                  showPatterns={showPatterns}
                />
              ) : (
                <div className="h-[340px] flex items-center justify-center text-xs text-slate-500">
                  Loading {selectedSymbol}...
                </div>
              )}
            </div>
          </div>

          <div className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Direct MT5 Order</h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Routes straight to <span className="font-mono">{mt5.selectedBrokerName}</span>. Zero sandbox simulation.
                </p>
              </div>

              {activeTick && (
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 py-2">
                    <div className="text-[10px] text-slate-500">Bid (Sell)</div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                      {formatPrice(activeTick.bid, selectedSymbol)}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 py-2">
                    <div className="text-[10px] text-slate-500">Ask (Buy)</div>
                    <div className="text-sm font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatPrice(activeTick.ask, selectedSymbol)}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <label className="block">
                  <span className="text-[11px] text-slate-500 block mb-1">Lots</span>
                  <input
                    type="number"
                    min="0.001"
                    max="500"
                    step="any"
                    value={lotSize}
                    onChange={(e) => setLotSize(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-500 block mb-1">Max Trades</span>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    step="1"
                    value={maxTradesInput}
                    onChange={(e) => setMaxTradesInput(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-500 block mb-1">SL</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="Auto"
                    value={customSl}
                    onChange={(e) => setCustomSl(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-500 block mb-1">TP</span>
                  <input
                    type="number"
                    step="any"
                    placeholder="Auto"
                    value={customTp}
                    onChange={(e) => setCustomTp(e.target.value)}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                  />
                </label>
              </div>
              {onSaveSettings && (
                <button
                  type="button"
                  onClick={handleSaveQuickRisk}
                  disabled={savingQuickRisk}
                  className="w-full rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {savingQuickRisk ? 'Saving...' : `Apply Auto Bot Defaults (${lotSize} lots · Max ${maxTradesInput} trades)`}
                </button>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleManual('SELL')}
                  disabled={executing !== null || !canSendLive}
                  className="flex items-center justify-center gap-1.5 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-45 text-white py-2.5 px-3 text-xs font-semibold transition-colors"
                >
                  <ArrowDownRight className="w-4 h-4" />
                  Sell Live
                </button>
                <button
                  onClick={() => handleManual('BUY')}
                  disabled={executing !== null || !canSendLive}
                  className="flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white py-2.5 px-3 text-xs font-semibold transition-colors"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  Buy Live
                </button>
              </div>

              {!canSendLive && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded px-2.5 py-2">
                  {mt5.accountMatched === false
                    ? mt5.accountMismatchMessage || 'Connected EA does not match your linked account.'
                    : 'Waiting for your MT5 Expert Advisor heartbeat before sending live orders.'}
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              Auto Strategy: <strong className="text-slate-800 dark:text-slate-200">{strategyMeta?.shortName}</strong> ·{' '}
              {visibleTicks.length} pair(s) enabled
            </div>
          </div>
        </div>

        {/* Live MT5 Command Log (No fake sandbox trades) */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Live MT5 Orders &amp; Queue</h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {mt5.pendingCommands} pending
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 text-left">
                  <th className="px-4 py-2 font-medium">Time</th>
                  <th className="px-3 py-2 font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Symbol</th>
                  <th className="px-3 py-2 font-medium">Lots</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium text-right">Broker Reply</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {mt5.recentCommands.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      No live orders sent yet. Connect your MT5 EA to execute orders straight on your brokerage account.
                    </td>
                  </tr>
                ) : (
                  mt5.recentCommands.map((cmd) => (
                    <tr key={cmd.id}>
                      <td className="px-4 py-2 font-mono tabular-nums text-slate-500">{formatTime(cmd.createdAt)}</td>
                      <td className={`px-3 py-2 font-semibold ${cmd.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : cmd.side === 'SELL' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'}`}>
                        {cmd.type} {cmd.side || ''}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-800 dark:text-slate-200">{cmd.symbol}</td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {cmd.lotSize ? cmd.lotSize.toFixed(2) : '—'}
                      </td>
                      <td className="px-3 py-2 capitalize font-medium text-slate-700 dark:text-slate-200">{cmd.status}</td>
                      <td className="px-4 py-2 text-right text-slate-500 dark:text-slate-400">
                        {cmd.brokerMessage || (cmd.mt5Ticket ? `#${cmd.mt5Ticket}` : 'Waiting')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* KPI Strip — 4 crisp flat stat panels */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Account Equity</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatUsd(account.equity)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Balance {formatUsd(account.balance)} · Paper Sandbox
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Session Net PnL</div>
          <div
            className={`mt-1.5 text-xl font-semibold font-mono tabular-nums ${
              account.netPnlToday >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatUsd(account.netPnlToday, true)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Open {formatUsd(account.unrealizedPnl, true)} · Realized {formatUsd(account.realizedPnlToday, true)}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Win Rate / Profit Factor</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {account.winRate.toFixed(1)}%
            <span className="ml-2 text-sm font-medium text-slate-500 dark:text-slate-400">
              PF {account.profitFactor.toFixed(2)}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {account.wins}W · {account.losses}L · {account.totalTrades} closed trades
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Execution Speed &amp; Strategy</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {account.avgExecutionLatencyMs.toFixed(1)} ms
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {strategyMeta?.shortName ?? 'Multi-Confluence'} · Max {riskSettings.maxConcurrentTrades} open
          </div>
        </div>
      </div>

      {/* Horizontal Symbol Switcher Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {visibleTicks.map((t) => {
          const active = t.symbol === selectedSymbol;
          const up = t.changePct >= 0;
          return (
            <button
              key={t.symbol}
              onClick={() => onSelectSymbol(t.symbol)}
              className={`px-3 py-1.5 rounded-md border text-left transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 ${
                active
                  ? 'border-sky-500 bg-sky-50 text-slate-900 dark:bg-sky-950/40 dark:border-sky-500/80 dark:text-white'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
              }`}
            >
              <span className="text-xs font-semibold">{t.symbol}</span>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                {formatPrice(t.last, t.symbol)}
              </span>
              <span
                className={`text-[11px] font-mono tabular-nums ${
                  up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {up ? '+' : ''}
                {t.changePct.toFixed(2)}%
              </span>
            </button>
          );
        })}
      </div>

      {/* Main Split: Live Candlestick Chart + Execution / AI Analyst */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
        {/* Chart Panel */}
        <div className="xl:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] flex flex-col overflow-hidden">
          {/* Chart Toolbar */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">{selectedSymbol}</h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">
                {inst?.name} · {inst?.category}
              </span>
              {activeTick && (
                <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {formatPrice(activeTick.last, selectedSymbol)}
                </span>
              )}
              {activeTick && (
                <span
                  className={`text-xs font-medium ${
                    activeTick.indicators.trendBias.includes('Bullish')
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : activeTick.indicators.trendBias.includes('Bearish')
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {activeTick.indicators.trendBias}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  onClick={() => onChangeTimeframe(tf)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    timeframe === tf
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          {/* Indicator Overlay Toggles */}
          <div className="px-4 py-2 border-b border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'EMA 9', active: showEma9, toggle: () => setShowEma9((v) => !v), color: 'text-sky-600 dark:text-sky-400' },
                { label: 'EMA 21', active: showEma21, toggle: () => setShowEma21((v) => !v), color: 'text-orange-600 dark:text-orange-400' },
                { label: 'EMA 50', active: showEma50, toggle: () => setShowEma50((v) => !v), color: 'text-violet-600 dark:text-violet-400' },
                { label: 'VWAP', active: showVwap, toggle: () => setShowVwap((v) => !v), color: 'text-amber-600 dark:text-amber-400' },
                { label: 'Bollinger', active: showBollinger, toggle: () => setShowBollinger((v) => !v), color: 'text-blue-600 dark:text-blue-400' },
                { label: 'Patterns', active: showPatterns, toggle: () => setShowPatterns((v) => !v), color: 'text-emerald-600 dark:text-emerald-400' },
              ].map((item) => (
                <button
                  key={item.label}
                  onClick={item.toggle}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 border ${
                    item.active
                      ? `border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 ${item.color}`
                      : 'border-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {activeTick && (
              <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>RSI {activeTick.indicators.rsi14.toFixed(1)}</span>
                <span>ATR {activeTick.indicators.atr14.toFixed(inst?.digits ?? 2)}</span>
                <span>Vol {activeTick.indicators.volumeRatio.toFixed(2)}x</span>
                <span>Sprd {activeTick.spreadPoints}</span>
              </div>
            )}
          </div>

          {/* Chart Canvas */}
          <div className="flex-1 min-h-[380px]">
            {chart && chart.candles.length > 0 ? (
              <CandlestickChart
                candles={chart.candles}
                patterns={chart.patterns}
                digits={chart.instrument.digits}
                symbol={selectedSymbol}
                positions={positions}
                aiAnalysis={aiAnalysis}
                darkMode={darkMode}
                showEma9={showEma9}
                showEma21={showEma21}
                showEma50={showEma50}
                showVwap={showVwap}
                showBollinger={showBollinger}
                showPatterns={showPatterns}
              />
            ) : (
              <div className="h-[380px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Loading {selectedSymbol} chart data...
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Instant Execution + Real Gemini AI Analyst */}
        <div className="xl:col-span-4 flex flex-col gap-4">
          {/* Quick Order Execution */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Quick Execution</h3>
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {inst?.mt5Symbol} · Paper Sim
              </span>
            </div>

            {activeTick && (
              <div className="grid grid-cols-2 gap-2 mb-3 text-center">
                <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Bid (Sell)</div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                    {formatPrice(activeTick.bid, selectedSymbol)}
                  </div>
                </div>
                <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 py-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Ask (Buy)</div>
                  <div className="text-sm font-mono font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {formatPrice(activeTick.ask, selectedSymbol)}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2.5">
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Lots</span>
                <input
                  type="number"
                  min="0.001"
                  max="500"
                  step="any"
                  value={lotSize}
                  onChange={(e) => setLotSize(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Max Trades</span>
                <input
                  type="number"
                  min="1"
                  max="50"
                  step="1"
                  value={maxTradesInput}
                  onChange={(e) => setMaxTradesInput(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Stop Loss</span>
                <input
                  type="number"
                  step="any"
                  placeholder="Auto ATR"
                  value={customSl}
                  onChange={(e) => setCustomSl(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Take Profit</span>
                <input
                  type="number"
                  step="any"
                  placeholder="Auto ATR"
                  value={customTp}
                  onChange={(e) => setCustomTp(e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
            </div>
            {onSaveSettings && (
              <button
                type="button"
                onClick={handleSaveQuickRisk}
                disabled={savingQuickRisk}
                className="w-full mb-3 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition-colors"
              >
                {savingQuickRisk ? 'Saving...' : `Save Defaults (${lotSize} lots · Max ${maxTradesInput} trades)`}
              </button>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleManual('SELL')}
                disabled={executing !== null}
                className="flex items-center justify-center gap-1.5 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white py-2.5 px-3 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowDownRight className="w-4 h-4" />
                {executing === 'SELL' ? 'Sending...' : 'Sell Market'}
              </button>
              <button
                onClick={() => handleManual('BUY')}
                disabled={executing !== null}
                className="flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-2.5 px-3 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <ArrowUpRight className="w-4 h-4" />
                {executing === 'BUY' ? 'Sending...' : 'Buy Market'}
              </button>
            </div>
          </div>

          {/* AI Scalping Analyst Panel */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">AI Trend Analyst</h3>
              <button
                onClick={onRequestAiAnalysis}
                disabled={aiLoading}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
                {aiLoading ? 'Analyzing...' : `Analyze ${selectedSymbol}`}
              </button>
            </div>

            {aiError && (
              <div className="rounded border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                {aiError}
              </div>
            )}

            {!aiError && matchingAi ? (
              <div className="space-y-3 flex-1 flex flex-col">
                <div className="flex items-baseline justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                  <div>
                    <span
                      className={`text-lg font-bold tracking-tight ${
                        matchingAi.action === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : matchingAi.action === 'SELL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {matchingAi.action}
                    </span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      {matchingAi.trendBias} · {Math.round(matchingAi.confidence)}% confidence
                    </span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    R:R {matchingAi.riskRewardRatio.toFixed(2)}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {matchingAi.marketSummary}
                </p>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums border-y border-slate-100 dark:border-slate-800 py-2.5">
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Entry</div>
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {formatPrice(matchingAi.entryPrice, matchingAi.symbol)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Stop Loss</div>
                    <div className="font-semibold text-rose-600 dark:text-rose-400">
                      {formatPrice(matchingAi.stopLoss, matchingAi.symbol)}
                    </div>
                  </div>
                  <div>
                    <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400">Take Profit</div>
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatPrice(matchingAi.takeProfit, matchingAi.symbol)}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  <div>
                    <strong className="font-medium text-slate-700 dark:text-slate-300">Pattern:</strong>{' '}
                    {matchingAi.candlestickPattern}
                  </div>
                  <div>
                    <strong className="font-medium text-slate-700 dark:text-slate-300">Levels:</strong>{' '}
                    <span className="font-mono tabular-nums">
                      S {formatPrice(matchingAi.keyLevels.support, matchingAi.symbol)} / R{' '}
                      {formatPrice(matchingAi.keyLevels.resistance, matchingAi.symbol)}
                    </span>
                  </div>
                  <div>
                    <strong className="font-medium text-slate-700 dark:text-slate-300">Invalidation:</strong>{' '}
                    {matchingAi.invalidationReason}
                  </div>
                </div>

                {matchingAi.action !== 'WAIT' && (
                  <button
                    onClick={handleFollowAi}
                    disabled={executing !== null}
                    className={`mt-auto w-full rounded-md py-2 px-3 text-xs font-semibold text-white transition-colors ${
                      matchingAi.action === 'BUY'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-rose-600 hover:bg-rose-700'
                    }`}
                  >
                    Execute {matchingAi.action} at AI Levels ({lotSize} lots)
                  </button>
                )}
              </div>
            ) : !aiError ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-6 text-xs text-slate-500 dark:text-slate-400">
                <p className="max-w-[260px] leading-relaxed">
                  Analyze live {timeframe} candlestick structure, EMA 9/21/50 alignment, VWAP, RSI, and ATR volatility to get an instant scalping setup.
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Bottom Split: Active Positions Table + Equity Curve & Signal Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Open Positions Table */}
        <div className="xl:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-baseline gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Open Positions</h3>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {positions.length} active · {formatUsd(account.unrealizedPnl, true)}
              </span>
            </div>
            {positions.length > 0 && (
              <button
                onClick={onFlattenAll}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
              >
                Close All
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800/80 text-slate-500 dark:text-slate-400 text-left">
                  <th className="px-4 py-2.5 font-medium">Symbol</th>
                  <th className="px-3 py-2.5 font-medium">Side</th>
                  <th className="px-3 py-2.5 font-medium text-right">Lots</th>
                  <th className="px-3 py-2.5 font-medium text-right">Entry</th>
                  <th className="px-3 py-2.5 font-medium text-right">Current</th>
                  <th className="px-3 py-2.5 font-medium text-right">SL / TP</th>
                  <th className="px-3 py-2.5 font-medium text-right">PnL</th>
                  <th className="px-3 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {positions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      {account.botRunning
                        ? 'Scanning live markets for high-probability scalping breakouts...'
                        : 'No open positions. Resume the bot or place a manual market order.'}
                    </td>
                  </tr>
                ) : (
                  positions.map((pos) => {
                    const positive = pos.unrealizedPnl >= 0;
                    return (
                      <tr
                        key={pos.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        onClick={() => onSelectSymbol(pos.symbol)}
                      >
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900 dark:text-white">{pos.symbol}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {pos.strategyLabel}
                            {pos.trailingActive ? ' · Trailing' : pos.breakEvenMoved ? ' · BE Locked' : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`font-semibold ${
                              pos.side === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {pos.side}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {pos.lotSize.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatPrice(pos.entryPrice, pos.symbol)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                          {formatPrice(pos.currentPrice, pos.symbol)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                          {formatPrice(pos.stopLoss, pos.symbol)} / {formatPrice(pos.takeProfit, pos.symbol)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            positive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatUsd(pos.unrealizedPnl, true)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onClosePosition(pos.id);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                          >
                            <X className="w-3 h-3" />
                            Close
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Intraday Equity Curve Strip */}
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Session Equity Curve</span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Max DD {formatUsd(account.maxDrawdownUsd)}
              </span>
            </div>
            <EquityCurveChart points={equityCurve} height={110} baseline={account.startingBalance} />
          </div>
        </div>

        {/* Live Breakout Signals Feed */}
        <div className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Live Breakout Alerts</h3>
            <button
              onClick={onOpenScanner}
              className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
            >
              Open Scanner
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/60 max-h-[380px] overflow-y-auto">
            {signals.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                Monitoring 12 instruments for breakouts...
              </div>
            ) : (
              signals.slice(0, 8).map((sig) => (
                <div key={sig.id} className="px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <button
                        onClick={() => onSelectSymbol(sig.symbol)}
                        className="text-xs font-semibold text-slate-900 dark:text-white hover:underline"
                      >
                        {sig.symbol}
                      </button>
                      <span
                        className={`text-xs font-semibold ${
                          sig.side === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {sig.side}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {sig.confidence}% · {sig.status}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                      {formatAgo(sig.timestamp)}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                    {sig.reason}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <span>
                      R:R {sig.riskReward.toFixed(2)} · RSI {sig.rsi14}
                    </span>
                    <button
                      onClick={() => handleSignalTrade(sig)}
                      className="font-sans text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                    >
                      Trade Now
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
