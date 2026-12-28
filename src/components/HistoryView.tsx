import { useMemo, useState } from 'react';
import { Download, RotateCcw, Search } from 'lucide-react';
import { EquityCurveChart } from './EquityCurveChart';
import { exportTradesCsv, formatDuration, formatPrice, formatTime, formatUsd } from '../lib/format';
import type { BotSnapshot } from '../types/trading';

interface HistoryViewProps {
  snapshot: BotSnapshot;
  onResetSession: () => Promise<void>;
}

export function HistoryView({ snapshot, onResetSession }: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');
  const [confirmReset, setConfirmReset] = useState(false);

  const { account, recentTrades, equityCurve } = snapshot;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recentTrades.filter((t) => {
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (outcomeFilter === 'WIN' && t.netPnl < 0) return false;
      if (outcomeFilter === 'LOSS' && t.netPnl >= 0) return false;
      if (
        q &&
        !t.symbol.toLowerCase().includes(q) &&
        !t.strategyLabel.toLowerCase().includes(q) &&
        !t.closeReason.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [recentTrades, search, sideFilter, outcomeFilter]);

  const handleReset = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      setTimeout(() => setConfirmReset(false), 4000);
      return;
    }
    setConfirmReset(false);
    await onResetSession();
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">PnL &amp; Trade History</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Complete execution ledger, realized profit distribution, and equity performance curve.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleReset}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              confirmReset
                ? 'border-rose-500 bg-rose-600 text-white'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f141f] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {confirmReset ? 'Confirm Reset' : 'Reset Session'}
          </button>

          <button
            onClick={() => exportTradesCsv(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 text-white px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Performance Summary Grid */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Net Realized PnL</div>
          <div
            className={`mt-1 text-lg font-semibold font-mono tabular-nums ${
              account.realizedPnlToday >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatUsd(account.realizedPnlToday, true)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Win Rate</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {account.winRate.toFixed(1)}%
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Profit Factor</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {account.profitFactor.toFixed(2)}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Avg Win / Loss</div>
          <div className="mt-1 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            <span className="text-emerald-600 dark:text-emerald-400">{formatUsd(account.avgWin)}</span>
            <span className="text-slate-400 mx-1">/</span>
            <span className="text-rose-600 dark:text-rose-400">-{formatUsd(account.avgLoss)}</span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4 col-span-2 md:col-span-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">Max Drawdown</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatUsd(account.maxDrawdownUsd)}
          </div>
        </div>
      </div>

      {/* Full Equity Curve */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Cumulative Equity Curve</h3>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Start {formatUsd(account.startingBalance)} → Now {formatUsd(account.equity)}
          </span>
        </div>
        <EquityCurveChart points={equityCurve} height={210} baseline={account.startingBalance} />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80">
            {(['ALL', 'BUY', 'SELL'] as const).map((s) => (
              <button
                key={s}
                onClick={() => setSideFilter(s)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  sideFilter === s
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s === 'ALL' ? 'All Sides' : s}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80">
            {(['ALL', 'WIN', 'LOSS'] as const).map((o) => (
              <button
                key={o}
                onClick={() => setOutcomeFilter(o)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  outcomeFilter === o
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {o === 'ALL' ? 'All Results' : o === 'WIN' ? 'Winners' : 'Losers'}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Filter symbol, strategy..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-52 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f141f] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
        </div>
      </div>

      {/* Closed Trades Ledger */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-3 font-medium">Closed</th>
                <th className="px-3 py-3 font-medium">Symbol</th>
                <th className="px-3 py-3 font-medium">Side</th>
                <th className="px-3 py-3 font-medium">Strategy</th>
                <th className="px-3 py-3 font-medium text-right">Lots</th>
                <th className="px-3 py-3 font-medium text-right">Entry → Exit</th>
                <th className="px-3 py-3 font-medium">Reason</th>
                <th className="px-3 py-3 font-medium text-right">Duration</th>
                <th className="px-3 py-3 font-medium text-right">Speed</th>
                <th className="px-4 py-3 font-medium text-right">Net PnL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    No closed trades match the current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((t) => {
                  const win = t.netPnl >= 0;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatTime(t.closedAt)}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                        {t.symbol}
                        {t.mt5Ticket && (
                          <span className="ml-1.5 text-[10px] font-mono font-normal text-slate-400">
                            #{t.mt5Ticket}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2.5 font-semibold ${
                          t.side === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {t.side}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {t.strategyLabel}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {t.lotSize.toFixed(2)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatPrice(t.entryPrice, t.symbol)} → {formatPrice(t.exitPrice, t.symbol)}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        {t.closeReason}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDuration(t.durationSec)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {t.executionLatencyMs}ms
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                          win
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatUsd(t.netPnl, true)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
