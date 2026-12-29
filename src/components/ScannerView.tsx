import { useMemo, useState } from 'react';
import { Bell, BellOff, Brain, Loader2, Search } from 'lucide-react';
import { INSTRUMENT_MAP } from '../lib/instruments';
import { formatAgo, formatPrice } from '../lib/format';
import type { AssetCategory, BotSnapshot, BreakoutSignal, OrderSide } from '../types/trading';

interface AiScanResult {
  marketBrief: string;
  topPicks: {
    symbol: string;
    bias: 'BUY' | 'SELL';
    conviction: number;
    setupType: string;
    catalyst: string;
  }[];
  scannedAt: number;
}

interface ScannerViewProps {
  snapshot: BotSnapshot;
  pushEnabled: boolean;
  onTogglePush: () => void;
  onInspectSymbol: (sym: string) => void;
  onExecuteSignal: (params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategyLabel?: string;
  }) => Promise<void>;
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const CATEGORIES: Array<'All' | AssetCategory> = ['All', 'Stocks', 'Indices', 'Forex', 'Commodities', 'Crypto'];

export function ScannerView({
  snapshot,
  pushEnabled,
  onTogglePush,
  onInspectSymbol,
  onExecuteSignal,
  apiFetch,
}: ScannerViewProps) {
  const [category, setCategory] = useState<'All' | AssetCategory>('All');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'vol' | 'rsi' | 'change'>('vol');
  const [scanLoading, setScanLoading] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [aiScan, setAiScan] = useState<AiScanResult | null>(null);

  const filteredTicks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.ticks
      .filter((t) => {
        const cfg = INSTRUMENT_MAP[t.symbol];
        if (!cfg) return false;
        if (category !== 'All' && cfg.category !== category) return false;
        if (q && !t.symbol.toLowerCase().includes(q) && !cfg.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'rsi') return Math.abs(b.indicators.rsi14 - 50) - Math.abs(a.indicators.rsi14 - 50);
        if (sortBy === 'change') return Math.abs(b.changePct) - Math.abs(a.changePct);
        return b.indicators.volumeRatio - a.indicators.volumeRatio;
      });
  }, [snapshot.ticks, category, search, sortBy]);

  const handleRunAiScan = async () => {
    setScanLoading(true);
    setScanError(null);
    try {
      const res = await apiFetch('/api/ai/scan-market', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI scan failed.');
      setAiScan(data as AiScanResult);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to complete AI market scan.');
    } finally {
      setScanLoading(false);
    }
  };

  const tradeSignal = (sig: BreakoutSignal) =>
    onExecuteSignal({
      symbol: sig.symbol,
      side: sig.side,
      lotSize: snapshot.riskSettings.fixedLotSize,
      stopLoss: sig.stopLoss,
      takeProfit: sig.takeProfit,
      strategyLabel: sig.strategyLabel,
    });

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Live Signal Scanner</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Real-time breakout detection across stocks, indices, gold, forex, and crypto.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onTogglePush}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              pushEnabled
                ? 'border-emerald-500/60 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f141f] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {pushEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
            {pushEnabled ? 'Push Alerts On' : 'Enable Push Alerts'}
          </button>

          <button
            onClick={handleRunAiScan}
            disabled={scanLoading}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {scanLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
            {scanLoading ? 'Ranking...' : 'AI Rank Top Breakouts'}
          </button>
        </div>
      </div>

      {/* AI Market-Wide Ranking Strip */}
      {scanError && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
          {scanError}
        </div>
      )}

      {aiScan && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">AI Top 3 Breakout Picks</h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{aiScan.marketBrief}</p>
            </div>
            <span className="text-[11px] text-slate-400">{formatAgo(aiScan.scannedAt)}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {aiScan.topPicks.map((pick) => (
              <div
                key={pick.symbol}
                className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 flex flex-col justify-between gap-2"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => onInspectSymbol(pick.symbol)}
                      className="text-sm font-semibold text-slate-900 dark:text-white hover:underline"
                    >
                      {pick.symbol}
                    </button>
                    <span
                      className={`text-xs font-semibold ${
                        pick.bias === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {pick.bias} · {Math.round(pick.conviction)}%
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                    {pick.setupType}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-snug">{pick.catalyst}</p>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <button
                    onClick={() => onInspectSymbol(pick.symbol)}
                    className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:underline"
                  >
                    Open Chart
                  </button>
                  <button
                    onClick={() =>
                      onExecuteSignal({
                        symbol: pick.symbol,
                        side: pick.bias,
                        lotSize: snapshot.riskSettings.fixedLotSize,
                        strategyLabel: pick.setupType,
                      })
                    }
                    className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Execute {pick.bias}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                category === cat
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search symbol..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-44 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f141f] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'vol' | 'rsi' | 'change')}
            className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0f141f] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            <option value="vol">Sort: Relative Volume</option>
            <option value="rsi">Sort: RSI Extremes</option>
            <option value="change">Sort: Intraday Move</option>
          </select>
        </div>
      </div>

      {/* Real-Time Market Scanner Matrix */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-3 font-medium">Instrument</th>
                <th className="px-3 py-3 font-medium text-right">Last Price</th>
                <th className="px-3 py-3 font-medium text-right">Session %</th>
                <th className="px-3 py-3 font-medium">Trend Bias</th>
                <th className="px-3 py-3 font-medium text-right">RSI (14)</th>
                <th className="px-3 py-3 font-medium text-right">Rel. Vol</th>
                <th className="px-3 py-3 font-medium">Pattern / Setup</th>
                <th className="px-3 py-3 font-medium text-right">Spread</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filteredTicks.map((t) => {
                const cfg = INSTRUMENT_MAP[t.symbol];
                const up = t.changePct >= 0;
                const rsiColor =
                  t.indicators.rsi14 >= 68
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : t.indicators.rsi14 <= 32
                      ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      : 'text-slate-700 dark:text-slate-300';
                return (
                  <tr key={t.symbol} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    <td className="px-4 py-2.5">
                      <button
                        onClick={() => onInspectSymbol(t.symbol)}
                        className="font-semibold text-slate-900 dark:text-white hover:underline text-left"
                      >
                        {t.symbol}
                      </button>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {cfg?.name} · {cfg?.mt5Symbol}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-white">
                      {formatPrice(t.last, t.symbol)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium ${
                        up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {up ? '+' : ''}
                      {t.changePct.toFixed(2)}%
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-medium ${
                          t.indicators.trendBias.includes('Bullish')
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : t.indicators.trendBias.includes('Bearish')
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {t.indicators.trendBias}
                      </span>
                    </td>
                    <td className={`px-3 py-2.5 text-right font-mono tabular-nums ${rsiColor}`}>
                      {t.indicators.rsi14.toFixed(1)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {t.indicators.volumeRatio.toFixed(2)}x
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      {t.latestPattern ? t.latestPattern.name : '—'}
                      {t.indicators.isSqueeze && (
                        <span className="ml-1.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                          · BB Squeeze
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {t.spreadPoints}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => onInspectSymbol(t.symbol)}
                        className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline mr-3"
                      >
                        Chart
                      </button>
                      <button
                        onClick={() =>
                          onExecuteSignal({
                            symbol: t.symbol,
                            side: t.indicators.ema9 >= t.indicators.ema21 ? 'BUY' : 'SELL',
                            lotSize: snapshot.riskSettings.fixedLotSize,
                            strategyLabel: 'Scanner Entry',
                          })
                        }
                        className="text-xs font-medium text-slate-700 dark:text-slate-200 hover:underline"
                      >
                        Scalp
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Triggered Signals Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Triggered Breakout Log</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-2.5 font-medium">Time</th>
                <th className="px-3 py-2.5 font-medium">Symbol</th>
                <th className="px-3 py-2.5 font-medium">Direction</th>
                <th className="px-3 py-2.5 font-medium">Strategy</th>
                <th className="px-3 py-2.5 font-medium text-right">Confidence</th>
                <th className="px-3 py-2.5 font-medium text-right">Trigger / SL / TP</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {snapshot.signals.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    Waiting for new breakout triggers...
                  </td>
                </tr>
              ) : (
                snapshot.signals.map((sig) => (
                  <tr key={sig.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/35">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatAgo(sig.timestamp)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">{sig.symbol}</td>
                    <td
                      className={`px-3 py-2.5 font-semibold ${
                        sig.side === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {sig.side}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">{sig.strategyLabel}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {sig.confidence}%
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {formatPrice(sig.triggerPrice, sig.symbol)} / {formatPrice(sig.stopLoss, sig.symbol)} /{' '}
                      {formatPrice(sig.takeProfit, sig.symbol)}
                    </td>
                    <td className="px-3 py-2.5 capitalize text-slate-600 dark:text-slate-400">{sig.status}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => tradeSignal(sig)}
                        className="text-sky-600 dark:text-sky-400 font-medium hover:underline"
                      >
                        Execute
                      </button>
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
