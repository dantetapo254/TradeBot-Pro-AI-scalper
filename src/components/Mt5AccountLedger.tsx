import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Loader2, X } from 'lucide-react';
import { formatPrice } from '../lib/format';
import type { BotSnapshot, OrderSide } from '../types/trading';

interface Mt5AccountLedgerProps {
  snapshot: BotSnapshot;
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  onExecuteManual: (params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    strategyLabel?: string;
  }) => Promise<void>;
  onClosePosition: (id: string) => Promise<void>;
  onFlattenAll: () => Promise<void>;
  compact?: boolean;
}

function formatMt5Number(value: number): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).replace(/,/g, ' ');
}

export function Mt5AccountLedger({
  snapshot,
  selectedSymbol,
  onSelectSymbol,
  onExecuteManual,
  onClosePosition,
  onFlattenAll,
  compact = false,
}: Mt5AccountLedgerProps) {
  const { account, positions, riskSettings, mt5 } = snapshot;
  const [executing, setExecuting] = useState<OrderSide | null>(null);
  const [lotOverride, setLotOverride] = useState<string>('');
  const [showQuickTicket, setShowQuickTicket] = useState(false);

  const effectiveLot = lotOverride.trim()
    ? Number(lotOverride)
    : Number(riskSettings.fixedLotSize || 0.05);

  const displayBalance =
    account.executionMode === 'mt5_live' && mt5.accountBalance !== null
      ? mt5.accountBalance
      : account.balance;
  const displayEquity =
    account.executionMode === 'mt5_live' && mt5.accountEquity !== null
      ? mt5.accountEquity
      : account.equity;
  const floatingPnl = account.unrealizedPnl;
  const marginUsed = account.marginUsed ?? 0;
  const freeMargin = account.freeMargin ?? Math.max(0, displayEquity - marginUsed);
  const marginLevel = account.marginLevelPct ?? (marginUsed > 0 ? (displayEquity / marginUsed) * 100 : 0);

  const handleOrder = async (side: OrderSide) => {
    const lot = Number.isFinite(effectiveLot) && effectiveLot >= 0.001 ? effectiveLot : 0.05;
    setExecuting(side);
    try {
      await onExecuteManual({
        symbol: selectedSymbol,
        side,
        lotSize: lot,
        strategyLabel: 'Manual Order',
      });
    } finally {
      setExecuting(null);
    }
  };

  return (
    <div className="rounded-3xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden shadow-sm">
      {/* Top MT5-style Floating PnL header (matches Photos 1 & 3 right pane) */}
      <div className="px-5 py-3.5 border-b border-[#ece8e1] dark:border-slate-800 flex items-center justify-between gap-2">
        <div
          className={`text-lg font-bold font-mono tabular-nums tracking-tight ${
            floatingPnl >= 0
              ? 'text-[#1d6fe2] dark:text-sky-400'
              : 'text-[#dc2626] dark:text-rose-400'
          }`}
        >
          {formatMt5Number(floatingPnl)} USD
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowQuickTicket((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-[#ded9d0] dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-[#f5f3ef] dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {showQuickTicket ? 'Hide Trade' : 'New Order'}
          </button>
          {positions.length > 0 && (
            <button
              type="button"
              onClick={onFlattenAll}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors whitespace-nowrap"
            >
              Close All
            </button>
          )}
        </div>
      </div>

      {/* Dotted-leader MT5 Account Metrics */}
      <div className="px-5 py-3.5 space-y-2 text-[13px] border-b border-[#ece8e1] dark:border-slate-800">
        {[
          { label: 'Balance:', value: formatMt5Number(displayBalance) },
          { label: 'Equity:', value: formatMt5Number(displayEquity) },
          { label: 'Margin:', value: formatMt5Number(marginUsed) },
          { label: 'Free margin:', value: formatMt5Number(freeMargin) },
          {
            label: 'Margin Level (%):',
            value: marginLevel > 0 ? formatMt5Number(marginLevel) : '—',
          },
        ].map((row) => (
          <div key={row.label} className="flex items-baseline gap-1.5">
            <span className="font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {row.label}
            </span>
            <span
              className="flex-1 border-b border-dotted border-slate-300 dark:border-slate-700 translate-y-[-3px]"
              aria-hidden="true"
            />
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {/* Optional compact Quick Manual Order strip */}
      {showQuickTicket && (
        <div className="px-5 py-3 bg-[#f7f5f1] dark:bg-slate-900/60 border-b border-[#ece8e1] dark:border-slate-800 flex flex-wrap items-center gap-2">
          <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200">
            {selectedSymbol}
          </span>
          <input
            type="number"
            min="0.001"
            max="500"
            step="0.01"
            value={lotOverride}
            onChange={(e) => setLotOverride(e.target.value)}
            placeholder={Number(riskSettings.fixedLotSize || 0.05).toFixed(2)}
            className="w-20 rounded-lg border border-[#d6d1c7] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
            aria-label="Order lot size"
          />
          <button
            type="button"
            disabled={executing !== null}
            onClick={() => handleOrder('SELL')}
            className="flex-1 min-w-[78px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-semibold py-2 px-3 transition-colors disabled:opacity-60"
          >
            {executing === 'SELL' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
            Sell
          </button>
          <button
            type="button"
            disabled={executing !== null}
            onClick={() => handleOrder('BUY')}
            className="flex-1 min-w-[78px] inline-flex items-center justify-center gap-1 rounded-lg bg-[#1d6fe2] hover:bg-[#1558b8] text-white text-xs font-semibold py-2 px-3 transition-colors disabled:opacity-60"
          >
            {executing === 'BUY' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
            Buy
          </button>
        </div>
      )}

      {/* Positions Section Header */}
      <div className="px-5 py-2.5 bg-[#f7f5f1]/70 dark:bg-slate-900/40 border-b border-[#ece8e1] dark:border-slate-800 flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-700 dark:text-slate-300">
          Positions {positions.length > 0 ? `(${positions.length}/${riskSettings.maxConcurrentTrades})` : ''}
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          Lot {riskSettings.fixedLotSize.toFixed(2)}
        </span>
      </div>

      {/* Positions List (MT5 style matching Photos 1 & 3) */}
      <div className={`divide-y divide-[#efece6] dark:divide-slate-800/80 ${compact ? 'max-h-[360px] overflow-y-auto' : ''}`}>
        {positions.length === 0 ? (
          <div className="px-5 py-10 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No open positions
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {account.botRunning
                ? account.botPaused
                  ? 'Bot is paused. Resume to open new trades.'
                  : 'Scanning markets for the next high-probability entry.'
                : 'Press Start on the Bot panel or open a manual order above.'}
            </p>
          </div>
        ) : (
          positions.map((pos) => {
            const isBuy = pos.side === 'BUY';
            const isProfit = pos.unrealizedPnl >= 0;
            return (
              <div
                key={pos.id}
                onClick={() => onSelectSymbol(pos.symbol)}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#f9f7f3] dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5 text-[14px]">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {pos.symbol},
                    </span>
                    <span
                      className={`font-medium font-mono tabular-nums ${
                        isBuy
                          ? 'text-[#1d6fe2] dark:text-sky-400'
                          : 'text-[#dc2626] dark:text-rose-400'
                      }`}
                    >
                      {pos.side.toLowerCase()} {pos.lotSize.toFixed(2)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[12px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                    {formatPrice(pos.entryPrice, pos.symbol)} → {formatPrice(pos.currentPrice, pos.symbol)}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span
                    className={`text-[15px] font-semibold font-mono tabular-nums ${
                      isProfit
                        ? 'text-[#1d6fe2] dark:text-sky-400'
                        : 'text-[#dc2626] dark:text-rose-400'
                    }`}
                  >
                    {formatMt5Number(pos.unrealizedPnl)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClosePosition(pos.id);
                    }}
                    title="Close position"
                    aria-label={`Close ${pos.symbol} position`}
                    className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
