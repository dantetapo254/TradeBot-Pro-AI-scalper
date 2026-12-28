import { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Brain,
  Loader2,
  X,
} from 'lucide-react';
import { CandlestickChart } from './CandlestickChart';
import { EquityCurveChart } from './EquityCurveChart';
import { INSTRUMENT_MAP, STRATEGY_MAP } from '../lib/instruments';
import { formatAgo, formatPrice, formatUsd } from '../lib/format';
import type {
  AiAnalysisResponse,
  BotSnapshot,
  BreakoutSignal,
  OrderSide,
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
}: DashboardViewProps) {
  const [lotSize, setLotSize] = useState('0.50');
  const [customSl, setCustomSl] = useState('');
  const [customTp, setCustomTp] = useState('');
  const [executing, setExecuting] = useState<OrderSide | null>(null);

  // Indicator toggles
  const [showEma9, setShowEma9] = useState(true);
  const [showEma21, setShowEma21] = useState(true);
  const [showEma50, setShowEma50] = useState(false);
  const [showVwap, setShowVwap] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showPatterns, setShowPatterns] = useState(true);

  const { account, ticks, positions, signals, riskSettings, equityCurve } = snapshot;
  const activeTick = ticks.find((t) => t.symbol === selectedSymbol);
  const inst = INSTRUMENT_MAP[selectedSymbol];
  const strategyMeta = STRATEGY_MAP[riskSettings.activeStrategy];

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

  return (
    <div className="space-y-5">
      {/* Circuit Breaker Alert Banner */}
      {account.circuitBreakerTripped && account.circuitBreakerReason && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200 flex items-center justify-between gap-4">
          <span>
            <strong className="font-semibold">Protection Triggered:</strong> {account.circuitBreakerReason}
          </span>
          <span className="text-xs font-mono text-amber-700 dark:text-amber-300 whitespace-nowrap shrink-0">
            Click Resume Bot to re-arm
          </span>
        </div>
      )}

      {/* KPI Strip — 4 crisp flat stat panels */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Account Equity</div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {formatUsd(account.equity)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Balance {formatUsd(account.balance)} · {account.executionMode === 'mt5_live' ? 'MT5 Live' : 'Paper'}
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
        {ticks.slice(0, 10).map((t) => {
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
                {inst?.mt5Symbol} · {account.executionMode === 'mt5_live' ? 'MT5 Route' : 'Instant Sim'}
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

            <div className="grid grid-cols-3 gap-2 mb-3">
              <label className="block">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Lots</span>
                <input
                  type="number"
                  min="0.01"
                  max="50"
                  step="0.05"
                  value={lotSize}
                  onChange={(e) => setLotSize(e.target.value)}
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
