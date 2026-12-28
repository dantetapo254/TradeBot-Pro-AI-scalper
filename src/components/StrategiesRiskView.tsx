import { useEffect, useState } from 'react';
import { Check, Loader2, Play } from 'lucide-react';
import { INSTRUMENTS, STRATEGIES } from '../lib/instruments';
import { formatUsd } from '../lib/format';
import { EquityCurveChart } from './EquityCurveChart';
import type { BacktestResult, BotSnapshot, RiskSettings, StrategyId, Timeframe } from '../types/trading';

interface StrategiesRiskViewProps {
  snapshot: BotSnapshot;
  onSaveSettings: (patch: Partial<RiskSettings>) => Promise<void>;
}

export function StrategiesRiskView({ snapshot, onSaveSettings }: StrategiesRiskViewProps) {
  const [draft, setDraft] = useState<RiskSettings>(snapshot.riskSettings);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // Backtest controls
  const [btSymbol, setBtSymbol] = useState('NVDA');
  const [btTimeframe, setBtTimeframe] = useState<Timeframe>('1m');
  const [btStrategy, setBtStrategy] = useState<StrategyId>(snapshot.riskSettings.activeStrategy);
  const [btLoading, setBtLoading] = useState(false);
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);

  useEffect(() => {
    setDraft(snapshot.riskSettings);
  }, [snapshot.riskSettings]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveSettings(draft);
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const toggleWatched = (symbol: string) => {
    setDraft((prev) => {
      const exists = prev.watchedSymbols.includes(symbol);
      if (exists && prev.watchedSymbols.length <= 1) return prev;
      return {
        ...prev,
        watchedSymbols: exists
          ? prev.watchedSymbols.filter((s) => s !== symbol)
          : [...prev.watchedSymbols, symbol],
      };
    });
  };

  const runBacktest = async () => {
    setBtLoading(true);
    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: btSymbol, timeframe: btTimeframe, strategy: btStrategy }),
      });
      if (res.ok) {
        const data = (await res.json()) as BacktestResult;
        setBtResult(data);
      }
    } finally {
      setBtLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Strategies &amp; Risk Management</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select the active automated scalping algorithm, tune dynamic risk rules, and validate on live candles.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          {savedToast ? <Check className="w-3.5 h-3.5" /> : null}
          {saving ? 'Saving...' : savedToast ? 'Settings Applied' : 'Save Risk Settings'}
        </button>
      </div>

      {/* Strategy Selection Grid */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Active Scalping Strategy</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {STRATEGIES.map((st) => {
            const active = draft.activeStrategy === st.id;
            return (
              <button
                key={st.id}
                onClick={() => setDraft((prev) => ({ ...prev, activeStrategy: st.id }))}
                className={`text-left rounded-lg border p-4 transition-colors flex flex-col justify-between gap-3 ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/25 dark:border-sky-500'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{st.name}</span>
                    {active && (
                      <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">Active</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {st.description}
                  </p>
                </div>
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2">
                  <span>{st.targetRiskReward}</span>
                  <span>·</span>
                  <span>{st.avgHoldTime}</span>
                  <span>·</span>
                  <span>{st.idealRegime}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Risk Controls Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Position Sizing &amp; Profit Protection</h3>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 w-fit">
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, sizingMode: 'dynamic_risk' }))}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                draft.sizingMode === 'dynamic_risk'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Dynamic Risk %
            </button>
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, sizingMode: 'fixed' }))}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors ${
                draft.sizingMode === 'fixed'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Fixed Lot Size
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            {draft.sizingMode === 'dynamic_risk' ? (
              <label className="block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">Risk per Trade (%)</span>
                <input
                  type="number"
                  min="0.1"
                  max="5"
                  step="0.05"
                  value={draft.riskPerTradePct}
                  onChange={(e) => setDraft((p) => ({ ...p, riskPerTradePct: Number(e.target.value) }))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
            ) : (
              <label className="block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">Fixed Lot Size</span>
                <input
                  type="number"
                  min="0.01"
                  max="25"
                  step="0.05"
                  value={draft.fixedLotSize}
                  onChange={(e) => setDraft((p) => ({ ...p, fixedLotSize: Number(e.target.value) }))}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
            )}

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Max Concurrent Trades</span>
              <input
                type="number"
                min="1"
                max="12"
                step="1"
                value={draft.maxConcurrentTrades}
                onChange={(e) => setDraft((p) => ({ ...p, maxConcurrentTrades: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Stop Loss (ATR ×)</span>
              <input
                type="number"
                min="0.5"
                max="5"
                step="0.1"
                value={draft.slAtrMultiplier}
                onChange={(e) => setDraft((p) => ({ ...p, slAtrMultiplier: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Take Profit (ATR ×)</span>
              <input
                type="number"
                min="0.6"
                max="8"
                step="0.1"
                value={draft.tpAtrMultiplier}
                onChange={(e) => setDraft((p) => ({ ...p, tpAtrMultiplier: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          </div>

          <div className="pt-2 space-y-2.5 border-t border-slate-100 dark:border-slate-800 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Auto Break-Even Lock (+{draft.breakEvenTriggerR}R)</span>
              <input
                type="checkbox"
                checked={draft.breakEvenEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, breakEvenEnabled: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Dynamic ATR Trailing Stop (+{draft.trailingActivationR}R)</span>
              <input
                type="checkbox"
                checked={draft.trailingStopEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, trailingStopEnabled: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Auto-Close on Strong Trend Reversal</span>
              <input
                type="checkbox"
                checked={draft.autoCloseOnReversal}
                onChange={(e) => setDraft((p) => ({ ...p, autoCloseOnReversal: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">
                Allow Dual-Side Hedging (Simultaneous Buy &amp; Sell)
              </span>
              <input
                type="checkbox"
                checked={draft.allowHedging}
                onChange={(e) => setDraft((p) => ({ ...p, allowHedging: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Circuit Breakers &amp; Entry Filters</h3>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Max Daily Loss ($)</span>
              <input
                type="number"
                min="50"
                step="100"
                value={draft.maxDailyLossUsd}
                onChange={(e) => setDraft((p) => ({ ...p, maxDailyLossUsd: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Daily Profit Lock ($)</span>
              <input
                type="number"
                min="100"
                step="100"
                value={draft.dailyProfitTargetUsd}
                onChange={(e) => setDraft((p) => ({ ...p, dailyProfitTargetUsd: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Min Signal Confidence (%)</span>
              <input
                type="number"
                min="50"
                max="95"
                step="1"
                value={draft.minConfidence}
                onChange={(e) => setDraft((p) => ({ ...p, minConfidence: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>

            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Symbol Cooldown (sec)</span>
              <input
                type="number"
                min="5"
                max="300"
                step="5"
                value={draft.cooldownSec}
                onChange={(e) => setDraft((p) => ({ ...p, cooldownSec: Number(e.target.value) }))}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs text-slate-600 dark:text-slate-400 block mb-2">
              Auto-Trade Watchlist ({draft.watchedSymbols.length} selected)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {INSTRUMENTS.map((inst) => {
                const on = draft.watchedSymbols.includes(inst.symbol);
                return (
                  <button
                    key={inst.symbol}
                    type="button"
                    onClick={() => toggleWatched(inst.symbol)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                      on
                        ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {inst.symbol}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Live Strategy Backtester */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Rapid Candle Backtester</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Test any strategy against the live buffered candle history using your current ATR stop/target multipliers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={btSymbol}
              onChange={(e) => setBtSymbol(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
            >
              {INSTRUMENTS.map((i) => (
                <option key={i.symbol} value={i.symbol}>
                  {i.symbol}
                </option>
              ))}
            </select>

            <select
              value={btTimeframe}
              onChange={(e) => setBtTimeframe(e.target.value as Timeframe)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
            >
              <option value="15s">15s</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="15m">15m</option>
            </select>

            <select
              value={btStrategy}
              onChange={(e) => setBtStrategy(e.target.value as StrategyId)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
            >
              {STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>

            <button
              onClick={runBacktest}
              disabled={btLoading}
              className="inline-flex items-center gap-1.5 rounded bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-3.5 py-1.5 font-medium whitespace-nowrap"
            >
              {btLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Run Test
            </button>
          </div>
        </div>

        {btResult && (
          <div className="space-y-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Net PnL</div>
                <div
                  className={`text-base font-semibold ${
                    btResult.netPnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatUsd(btResult.netPnl, true)}
                </div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Win Rate</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">
                  {btResult.winRate}% ({btResult.wins}W/{btResult.losses}L)
                </div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Profit Factor</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">
                  {btResult.profitFactor.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Max Drawdown</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">
                  {formatUsd(btResult.maxDrawdownUsd)}
                </div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Bars Tested</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">
                  {btResult.barsTested} · {btResult.timeframe}
                </div>
              </div>
            </div>
            <EquityCurveChart points={btResult.equityCurve} height={150} baseline={draft.accountBalance} />
          </div>
        )}
      </div>
    </div>
  );
}
