import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Play, Plus, ShieldAlert, Zap } from 'lucide-react';
import {
  DEFAULT_AUTOPILOT_LADDER,
  DEFAULT_SMC_TRADES_AT_ONCE,
  DEFAULT_THREE_SPLIT,
  INSTRUMENTS,
  STRATEGIES,
} from '../lib/instruments';
import { formatUsd } from '../lib/format';
import { EquityCurveChart } from './EquityCurveChart';
import type {
  AssetCategory,
  AutopilotBasketExitMode,
  AutopilotLadderConfig,
  BacktestResult,
  BotSnapshot,
  RiskSettings,
  StrategyId,
  ThreeSplitConfig,
  ThreeSplitMode,
  Timeframe,
} from '../types/trading';

interface StrategiesRiskViewProps {
  snapshot: BotSnapshot;
  onSaveSettings: (patch: Partial<RiskSettings>) => Promise<void>;
  onAddCustomInstrument: (payload: {
    symbol: string;
    name?: string;
    mt5Symbol?: string;
    category: AssetCategory;
  }) => Promise<void>;
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const LOT_PRESETS = [0.01, 0.02, 0.05, 0.09, 0.1, 0.25, 0.5, 1.0];
const RISK_PCT_PRESETS = [0.25, 0.5, 1.0, 2.0];
const QUICK_PROFIT_PRESETS = [2, 5, 8, 15, 25];
const MAX_LOSS_PRESETS = [50, 100, 250, 500, 1000];
const STREAK_PRESETS = [2, 3, 4, 5];
const ASSET_FILTERS: ('All' | AssetCategory)[] = [
  'All',
  'Forex',
  'Synthetics',
  'Commodities',
  'Indices',
  'Stocks',
  'Crypto',
];

type NumericFieldKey =
  | 'quickProfitUsd'
  | 'collectiveProfitTargetUsd'
  | 'accountBalance'
  | 'fixedLotSize'
  | 'riskPerTradePct'
  | 'slAtrMultiplier'
  | 'tpAtrMultiplier'
  | 'maxConcurrentTrades'
  | 'breakEvenTriggerR'
  | 'trailingActivationR'
  | 'trailingStepAtr'
  | 'maxDailyLossUsd'
  | 'maxConsecutiveLosses'
  | 'maxDrawdownPct'
  | 'dailyProfitTargetUsd'
  | 'minConfidence'
  | 'cooldownSec'
  | 'maxSpreadMultiplier'
  | 'ap_rawPriceWindow'
  | 'ap_freshGroupCooldownSec'
  | 'ap_tradeIntervalSec'
  | 'ap_tradesPerGroup'
  | 'ap_group0Lot'
  | 'ap_lotIncrementPerGroup'
  | 'ap_groupDistancePoints'
  | 'ap_basketExitValue'
  | 'ap_magicNumber'
  | 'sp_tp1'
  | 'sp_tp2'
  | 'sp_tp3'
  | 'smcTradesAtOnce';

function toNumericStrings(rs: RiskSettings): Record<NumericFieldKey, string> {
  const ap: AutopilotLadderConfig = { ...DEFAULT_AUTOPILOT_LADDER, ...(rs.autopilotLadder || {}) };
  const sp: ThreeSplitConfig = rs.threeSplitOrders
    ? { ...DEFAULT_THREE_SPLIT, ...rs.threeSplitOrders, tpMultipliers: rs.threeSplitOrders.tpMultipliers ?? [...DEFAULT_THREE_SPLIT.tpMultipliers] }
    : { ...DEFAULT_THREE_SPLIT, tpMultipliers: [...DEFAULT_THREE_SPLIT.tpMultipliers] };
  return {
    quickProfitUsd: String(rs.quickProfitUsd ?? ''),
    collectiveProfitTargetUsd: String(rs.collectiveProfitTargetUsd ?? 5),
    accountBalance: String(rs.accountBalance ?? ''),
    fixedLotSize: String(rs.fixedLotSize ?? ''),
    riskPerTradePct: String(rs.riskPerTradePct ?? ''),
    slAtrMultiplier: String(rs.slAtrMultiplier ?? ''),
    tpAtrMultiplier: String(rs.tpAtrMultiplier ?? ''),
    maxConcurrentTrades: String(rs.maxConcurrentTrades ?? ''),
    breakEvenTriggerR: String(rs.breakEvenTriggerR ?? ''),
    trailingActivationR: String(rs.trailingActivationR ?? ''),
    trailingStepAtr: String(rs.trailingStepAtr ?? ''),
    maxDailyLossUsd: String(rs.maxDailyLossUsd ?? 250),
    maxConsecutiveLosses: String(rs.maxConsecutiveLosses ?? 3),
    maxDrawdownPct: String(rs.maxDrawdownPct ?? 5),
    dailyProfitTargetUsd: String(rs.dailyProfitTargetUsd ?? ''),
    minConfidence: String(rs.minConfidence ?? ''),
    cooldownSec: String(rs.cooldownSec ?? ''),
    maxSpreadMultiplier: String(rs.maxSpreadMultiplier ?? ''),
    ap_rawPriceWindow: String(ap.rawPriceWindow),
    ap_freshGroupCooldownSec: String(ap.freshGroupCooldownSec),
    ap_tradeIntervalSec: String(ap.tradeIntervalSec),
    ap_tradesPerGroup: String(ap.tradesPerGroup),
    ap_group0Lot: String(ap.group0Lot),
    ap_lotIncrementPerGroup: String(ap.lotIncrementPerGroup),
    ap_groupDistancePoints: String(ap.groupDistancePoints),
    ap_basketExitValue: String(ap.basketExitValue),
    ap_magicNumber: String(ap.magicNumber),
    sp_tp1: String(sp.tpMultipliers[0]),
    sp_tp2: String(sp.tpMultipliers[1]),
    sp_tp3: String(sp.tpMultipliers[2]),
    smcTradesAtOnce: String(rs.smcTradesAtOnce ?? DEFAULT_SMC_TRADES_AT_ONCE),
  };
}

function clampOrFallback(raw: string, fallback: number, min: number, max: number, roundInt = false): number {
  const parsed = raw.trim() === '' ? fallback : Number(raw);
  const base = Number.isFinite(parsed) ? parsed : fallback;
  const clamped = Math.min(max, Math.max(min, base));
  return roundInt ? Math.round(clamped) : clamped;
}

export function StrategiesRiskView({
  snapshot,
  onSaveSettings,
  onAddCustomInstrument,
  apiFetch,
}: StrategiesRiskViewProps) {
  const [draft, setDraftRaw] = useState<RiskSettings>(snapshot.riskSettings);
  const [numInputs, setNumInputs] = useState<Record<NumericFieldKey, string>>(() =>
    toNumericStrings(snapshot.riskSettings)
  );
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const dirtyRef = useRef(false);
  const lastSyncedJsonRef = useRef<string>(JSON.stringify(snapshot.riskSettings));

  const setDraft: typeof setDraftRaw = (value) => {
    dirtyRef.current = true;
    setIsDirty(true);
    setDraftRaw(value);
  };

  // Symbol selection & custom currency/symbol form
  const [assetFilter, setAssetFilter] = useState<'All' | AssetCategory>('All');
  const [newSym, setNewSym] = useState('');
  const [newMt5Sym, setNewMt5Sym] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('Forex');
  const [addingSym, setAddingSym] = useState(false);

  // Backtest controls
  const availableInstruments = snapshot.instruments && snapshot.instruments.length > 0
    ? snapshot.instruments
    : INSTRUMENTS;

  const [btSymbol, setBtSymbol] = useState(availableInstruments[0]?.symbol || 'EURUSD');
  const [btTimeframe, setBtTimeframe] = useState<Timeframe>('1m');
  const [btStrategy, setBtStrategy] = useState<StrategyId>(snapshot.riskSettings.activeStrategy);
  const [btLoading, setBtLoading] = useState(false);
  const [btResult, setBtResult] = useState<BacktestResult | null>(null);

  const patchDraft = (updater: (prev: RiskSettings) => RiskSettings) => {
    dirtyRef.current = true;
    setIsDirty(true);
    setDraft(updater);
  };

  useEffect(() => {
    const serialized = JSON.stringify(snapshot.riskSettings);
    if (!dirtyRef.current && serialized !== lastSyncedJsonRef.current) {
      lastSyncedJsonRef.current = serialized;
      setDraftRaw(snapshot.riskSettings);
      setNumInputs(toNumericStrings(snapshot.riskSettings));
    }
  }, [snapshot.riskSettings]);

  const setNumField = (key: NumericFieldKey, value: string) => {
    dirtyRef.current = true;
    setIsDirty(true);
    setNumInputs((prev) => ({ ...prev, [key]: value }));
    const parsed = Number(value);
    if (value.trim() !== '' && Number.isFinite(parsed)) {
      setDraft((prev) => ({ ...prev, [key]: parsed }));
    }
  };

  const filteredInstruments = useMemo(() => {
    if (assetFilter === 'All') return availableInstruments;
    return availableInstruments.filter((i) => i.category === assetFilter);
  }, [availableInstruments, assetFilter]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: RiskSettings = {
        ...draft,
        quickProfitUsd: clampOrFallback(numInputs.quickProfitUsd, draft.quickProfitUsd, 0.01, 1_000_000),
        collectiveProfitEnabled: Boolean(draft.collectiveProfitEnabled),
        collectiveProfitTargetUsd: clampOrFallback(
          numInputs.collectiveProfitTargetUsd,
          draft.collectiveProfitTargetUsd ?? 5,
          0.1,
          1_000_000
        ),
        collectiveReopenOnClose: Boolean(draft.collectiveReopenOnClose),
        accountBalance: clampOrFallback(numInputs.accountBalance, draft.accountBalance, 1, 100_000_000),
        fixedLotSize: clampOrFallback(numInputs.fixedLotSize, draft.fixedLotSize, 0.001, 500),
        riskPerTradePct: clampOrFallback(numInputs.riskPerTradePct, draft.riskPerTradePct, 0.01, 100),
        slAtrMultiplier: clampOrFallback(numInputs.slAtrMultiplier, draft.slAtrMultiplier, 0.1, 50),
        tpAtrMultiplier: clampOrFallback(numInputs.tpAtrMultiplier, draft.tpAtrMultiplier, 0.1, 50),
        maxConcurrentTrades: clampOrFallback(numInputs.maxConcurrentTrades, draft.maxConcurrentTrades, 1, 100, true),
        breakEvenTriggerR: clampOrFallback(numInputs.breakEvenTriggerR, draft.breakEvenTriggerR, 0.05, 20),
        trailingActivationR: clampOrFallback(numInputs.trailingActivationR, draft.trailingActivationR, 0.05, 20),
        trailingStepAtr: clampOrFallback(numInputs.trailingStepAtr, draft.trailingStepAtr, 0.05, 20),
        lossGuardEnabled: Boolean(draft.lossGuardEnabled),
        maxDailyLossUsd: clampOrFallback(numInputs.maxDailyLossUsd, draft.maxDailyLossUsd, 0, 10_000_000),
        maxConsecutiveLosses: clampOrFallback(numInputs.maxConsecutiveLosses, draft.maxConsecutiveLosses, 0, 100, true),
        maxDrawdownPct: clampOrFallback(numInputs.maxDrawdownPct, draft.maxDrawdownPct, 0, 100),
        autoFlattenOnLossLimit: false,
        dailyProfitTargetUsd: clampOrFallback(numInputs.dailyProfitTargetUsd, draft.dailyProfitTargetUsd, 0, 10_000_000),
        minConfidence: clampOrFallback(numInputs.minConfidence, draft.minConfidence, 1, 100),
        cooldownSec: clampOrFallback(numInputs.cooldownSec, draft.cooldownSec, 0, 86_400),
        maxSpreadMultiplier: clampOrFallback(numInputs.maxSpreadMultiplier, draft.maxSpreadMultiplier, 0.5, 50),
        autopilotLadder: {
          ...DEFAULT_AUTOPILOT_LADDER,
          ...(draft.autopilotLadder || {}),
          rawPriceWindow: clampOrFallback(numInputs.ap_rawPriceWindow, draft.autopilotLadder?.rawPriceWindow ?? 5, 1, 200, true),
          signalTimeframe: draft.autopilotLadder?.signalTimeframe ?? '1m',
          freshGroupCooldownSec: clampOrFallback(numInputs.ap_freshGroupCooldownSec, draft.autopilotLadder?.freshGroupCooldownSec ?? 5, 0, 3600, true),
          tradeIntervalSec: clampOrFallback(numInputs.ap_tradeIntervalSec, draft.autopilotLadder?.tradeIntervalSec ?? 30, 1, 3600, true),
          tradesPerGroup: clampOrFallback(numInputs.ap_tradesPerGroup, draft.autopilotLadder?.tradesPerGroup ?? 4, 1, 25, true),
          group0Lot: clampOrFallback(numInputs.ap_group0Lot, draft.autopilotLadder?.group0Lot ?? 0.01, 0.001, 100),
          lotIncrementPerGroup: clampOrFallback(numInputs.ap_lotIncrementPerGroup, draft.autopilotLadder?.lotIncrementPerGroup ?? 0.01, 0, 100),
          groupDistancePoints: clampOrFallback(numInputs.ap_groupDistancePoints, draft.autopilotLadder?.groupDistancePoints ?? 300, 1, 500_000),
          basketExitMode: draft.autopilotLadder?.basketExitMode ?? 'money',
          basketExitValue: clampOrFallback(numInputs.ap_basketExitValue, draft.autopilotLadder?.basketExitValue ?? 2.0, 0.01, 1_000_000),
          magicNumber: clampOrFallback(numInputs.ap_magicNumber, draft.autopilotLadder?.magicNumber ?? 303400, 1, 2_147_483_647, true),
        },
        threeSplitOrders: {
          enabled: Boolean(draft.threeSplitOrders?.enabled),
          mode: draft.threeSplitOrders?.mode === 'repeat_each' ? 'repeat_each' : 'split_total',
          tpMultipliers: [
            clampOrFallback(numInputs.sp_tp1, draft.threeSplitOrders?.tpMultipliers?.[0] ?? 0.6, 0.1, 20),
            clampOrFallback(numInputs.sp_tp2, draft.threeSplitOrders?.tpMultipliers?.[1] ?? 1.0, 0.1, 20),
            clampOrFallback(numInputs.sp_tp3, draft.threeSplitOrders?.tpMultipliers?.[2] ?? 1.6, 0.1, 20),
          ],
        },
        smcTradesAtOnce: clampOrFallback(
          numInputs.smcTradesAtOnce,
          draft.smcTradesAtOnce ?? DEFAULT_SMC_TRADES_AT_ONCE,
          1,
          10,
          true
        ),
        smcLotMode: draft.smcLotMode === 'split_total' ? 'split_total' : 'repeat_each',
      };
      await onSaveSettings(payload);
      lastSyncedJsonRef.current = JSON.stringify(payload);
      dirtyRef.current = false;
      setIsDirty(false);
      setDraftRaw(payload);
      setNumInputs(toNumericStrings(payload));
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

  const selectCategoryGroup = (cat: AssetCategory) => {
    const group = availableInstruments.filter((i) => i.category === cat).map((i) => i.symbol);
    if (group.length === 0) return;
    setDraft((prev) => ({
      ...prev,
      watchedSymbols: group,
    }));
  };

  const handleAddSymbol = async () => {
    if (!newSym.trim()) return;
    setAddingSym(true);
    try {
      await onAddCustomInstrument({
        symbol: newSym.trim().toUpperCase(),
        mt5Symbol: newMt5Sym.trim() || newSym.trim().toUpperCase(),
        category: newCategory,
      });
      setNewSym('');
      setNewMt5Sym('');
    } finally {
      setAddingSym(false);
    }
  };

  const runBacktest = async () => {
    setBtLoading(true);
    try {
      const res = await apiFetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: btSymbol, timeframe: btTimeframe, strategy: btStrategy }),
      });
      if (res.ok) {
        setBtResult((await res.json()) as BacktestResult);
      }
    } finally {
      setBtLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Strategies, Lots &amp; Symbols
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure your own lot size, risk rules, strategy, and exact currency pairs or indices to trade automatically.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                dirtyRef.current = false;
                setIsDirty(false);
                setDraftRaw(snapshot.riskSettings);
                setNumInputs(toNumericStrings(snapshot.riskSettings));
              }}
              className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Discard
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {savedToast ? <Check className="w-3.5 h-3.5" /> : null}
            {saving ? 'Saving...' : savedToast ? 'Settings Saved' : isDirty ? 'Save Changes' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Fast Small-Profit Scalping Cycle Card */}
      <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-[#0f141f] p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Zap className="w-5 h-5 mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Fast Small-Profit Cycle
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Closes trades the moment a small profit target is reached (both locally and on live MT5 charts), then cycles immediately into the next setup.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(draft.quickProfitEnabled)}
              onChange={(e) => setDraft((p) => ({ ...p, quickProfitEnabled: e.target.checked }))}
              className="w-4 h-4 accent-emerald-600"
            />
            {draft.quickProfitEnabled ? 'Collector Active' : 'Disabled'}
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs">
          <label className="sm:col-span-4 block">
            <span className="text-slate-600 dark:text-slate-400 block mb-1">Quick Profit Target per Trade ($)</span>
            <input
              type="number"
              min="0.01"
              max="1000000"
              step="any"
              value={numInputs.quickProfitUsd}
              onChange={(e) => setNumField('quickProfitUsd', e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </label>
          <div className="sm:col-span-5 flex flex-wrap gap-1.5">
            {QUICK_PROFIT_PRESETS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => {
                  setDraft((p) => ({ ...p, quickProfitEnabled: true, quickProfitUsd: amt }));
                  setNumInputs((p) => ({ ...p, quickProfitUsd: String(amt) }));
                }}
                className={`px-2.5 py-2 rounded text-[11px] font-mono border transition-colors ${
                  Number(numInputs.quickProfitUsd) === amt && draft.quickProfitEnabled
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                +${amt}
              </button>
            ))}
          </div>
          <label className="sm:col-span-3 flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
            <span className="text-slate-700 dark:text-slate-300 font-medium">Rapid Re-Entry</span>
            <input
              type="checkbox"
              checked={Boolean(draft.fastCycleEnabled)}
              onChange={(e) => setDraft((p) => ({ ...p, fastCycleEnabled: e.target.checked }))}
              className="w-4 h-4 accent-emerald-600"
            />
          </label>
        </div>

        {/* Collective Profit Basket Close-All & Re-Open */}
        <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                Collective Profit Target (Close All &amp; Open New Trades)
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                When the combined floating profit of all open trades reaches this amount (e.g. $5), close every open position and automatically open fresh ones.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(draft.collectiveProfitEnabled)}
                onChange={(e) => setDraft((p) => ({ ...p, collectiveProfitEnabled: e.target.checked }))}
                className="w-4 h-4 accent-emerald-600"
              />
              {draft.collectiveProfitEnabled ? 'Active' : 'Off'}
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs">
            <label className="sm:col-span-4 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Combined Profit Target ($)</span>
              <input
                type="number"
                min="0.1"
                max="1000000"
                step="any"
                disabled={!draft.collectiveProfitEnabled}
                value={numInputs.collectiveProfitTargetUsd}
                onChange={(e) => setNumField('collectiveProfitTargetUsd', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-50"
              />
            </label>
            <div className="sm:col-span-5 flex flex-wrap gap-1.5">
              {[2, 5, 10, 25, 50].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={!draft.collectiveProfitEnabled}
                  onClick={() => {
                    setDraft((p) => ({ ...p, collectiveProfitEnabled: true, collectiveProfitTargetUsd: amt }));
                    setNumInputs((p) => ({ ...p, collectiveProfitTargetUsd: String(amt) }));
                  }}
                  className={`px-2.5 py-2 rounded text-[11px] font-mono border transition-colors disabled:opacity-50 ${
                    Number(numInputs.collectiveProfitTargetUsd) === amt && draft.collectiveProfitEnabled
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  +${amt}
                </button>
              ))}
            </div>
            <label className="sm:col-span-3 flex items-center justify-between gap-2 rounded border border-slate-200 dark:border-slate-700 px-3 py-2 cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300 font-medium">Open New Trades</span>
              <input
                type="checkbox"
                disabled={!draft.collectiveProfitEnabled}
                checked={Boolean(draft.collectiveReopenOnClose)}
                onChange={(e) => setDraft((p) => ({ ...p, collectiveReopenOnClose: e.target.checked }))}
                className="w-4 h-4 accent-emerald-600"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Loss Warning Alert (Pop-Up Only) Card */}
      <div className="rounded-3xl border border-amber-200/90 dark:border-amber-900/60 bg-white dark:bg-[#0f141f] p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 mt-0.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Loss Warning Alerts (Pop-Up Only)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Receive a pop-up warning when your loss, losing streak, or drawdown hits these thresholds. Your session keeps running.
              </p>
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(draft.lossGuardEnabled)}
              onChange={(e) => patchDraft((p) => ({ ...p, lossGuardEnabled: e.target.checked }))}
              className="w-4 h-4 accent-amber-600"
            />
            {draft.lossGuardEnabled ? 'Warnings On' : 'Off'}
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="space-y-2">
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">
                Max Session Loss ($) <span className="text-slate-400">(0 = off)</span>
              </span>
              <input
                type="number"
                min="0"
                max="10000000"
                step="10"
                disabled={!draft.lossGuardEnabled}
                value={numInputs.maxDailyLossUsd}
                onChange={(e) => setNumField('maxDailyLossUsd', e.target.value)}
                className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-50"
              />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {MAX_LOSS_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  disabled={!draft.lossGuardEnabled}
                  onClick={() => {
                    setDraft((p) => ({ ...p, maxDailyLossUsd: amt }));
                    setNumInputs((p) => ({ ...p, maxDailyLossUsd: String(amt) }));
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                    Number(numInputs.maxDailyLossUsd) === amt && draft.lossGuardEnabled
                      ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-[#e0dbd2] dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">
                Max Consecutive Losses <span className="text-slate-400">(0 = off)</span>
              </span>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                disabled={!draft.lossGuardEnabled}
                value={numInputs.maxConsecutiveLosses}
                onChange={(e) => setNumField('maxConsecutiveLosses', e.target.value)}
                className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-50"
              />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {STREAK_PRESETS.map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  disabled={!draft.lossGuardEnabled}
                  onClick={() => {
                    setDraft((p) => ({ ...p, maxConsecutiveLosses: cnt }));
                    setNumInputs((p) => ({ ...p, maxConsecutiveLosses: String(cnt) }));
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition-colors ${
                    Number(numInputs.maxConsecutiveLosses) === cnt && draft.lossGuardEnabled
                      ? 'border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                      : 'border-[#e0dbd2] dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {cnt} losses
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">
                Max Drawdown (%) <span className="text-slate-400">(0 = off)</span>
              </span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                disabled={!draft.lossGuardEnabled}
                value={numInputs.maxDrawdownPct}
                onChange={(e) => setNumField('maxDrawdownPct', e.target.value)}
                className="w-full rounded-xl border border-[#dcd7ce] dark:border-slate-700 bg-[#f9f7f3] dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white disabled:opacity-50"
              />
            </label>
            <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
              Pop-up notification only — open trades are never closed automatically.
            </div>
          </div>
        </div>
      </div>

      {/* Auto-Trade Currencies & Custom Symbols Card */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Currencies &amp; Symbols to Auto-Trade ({draft.watchedSymbols.length} enabled)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select the exact Forex pairs, synthetics, metals, indices, stocks, or crypto the bot is allowed to trade.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => selectCategoryGroup('Forex')}
              className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              Forex Only
            </button>
            <button
              type="button"
              onClick={() => selectCategoryGroup('Synthetics')}
              className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              Deriv Synthetics
            </button>
            <button
              type="button"
              onClick={() =>
                setDraft((p) => ({ ...p, watchedSymbols: availableInstruments.map((i) => i.symbol) }))
              }
              className="rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
            >
              Select All
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {ASSET_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setAssetFilter(cat)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                assetFilter === cat
                  ? 'bg-slate-900 text-white dark:bg-sky-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filteredInstruments.map((inst) => {
            const on = draft.watchedSymbols.includes(inst.symbol);
            return (
              <button
                key={inst.symbol}
                type="button"
                onClick={() => toggleWatched(inst.symbol)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                  on
                    ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="font-mono font-semibold">{inst.symbol}</span>
                {on && <Check className="w-3 h-3" />}
              </button>
            );
          })}
        </div>

        {/* Add Custom Symbol Row */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs">
          <label className="sm:col-span-3 block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">Add Custom Pair / Symbol</span>
            <input
              type="text"
              placeholder="e.g. EURGBP, NZDUSD, XAGUSD"
              value={newSym}
              onChange={(e) => setNewSym(e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>
          <label className="sm:col-span-4 block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">Exact MT5 Broker Symbol (optional)</span>
            <input
              type="text"
              placeholder="e.g. Volatility 50 Index or EURGBP.r"
              value={newMt5Sym}
              onChange={(e) => setNewMt5Sym(e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>
          <label className="sm:col-span-3 block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">Category</span>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as AssetCategory)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-900 dark:text-white"
            >
              <option value="Forex">Forex</option>
              <option value="Synthetics">Synthetics</option>
              <option value="Commodities">Commodities</option>
              <option value="Indices">Indices</option>
              <option value="Stocks">Stocks</option>
              <option value="Crypto">Crypto</option>
            </select>
          </label>
          <button
            type="button"
            onClick={handleAddSymbol}
            disabled={addingSym || !newSym.trim()}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 text-white px-3 py-1.5 font-semibold whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {addingSym ? 'Adding...' : 'Add'}
          </button>
        </div>
      </div>

      {/* Risk Controls Form */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Position Sizing &amp; Lot Controls
          </h3>

          <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 w-fit">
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
          </div>

          <label className="block text-xs">
            <span className="text-slate-600 dark:text-slate-400 block mb-1">
              Account Balance ($) <span className="text-slate-400">(used for % risk calculation)</span>
            </span>
            <input
              type="number"
              min="1"
              max="100000000"
              step="any"
              value={numInputs.accountBalance}
              onChange={(e) => setNumField('accountBalance', e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          {draft.sizingMode === 'fixed' ? (
            <div className="space-y-2 text-xs">
              <label className="block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">
                  Your Fixed Lot Size (used for both auto &amp; quick manual orders)
                </span>
                <input
                  type="number"
                  min="0.001"
                  max="500"
                  step="any"
                  value={numInputs.fixedLotSize}
                  onChange={(e) => setNumField('fixedLotSize', e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {LOT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setNumField('fixedLotSize', String(preset))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border ${
                      Number(numInputs.fixedLotSize) === preset
                        ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {preset.toFixed(2)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              <label className="block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">Risk per Trade (%)</span>
                <input
                  type="number"
                  min="0.01"
                  max="100"
                  step="any"
                  value={numInputs.riskPerTradePct}
                  onChange={(e) => setNumField('riskPerTradePct', e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {RISK_PCT_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setNumField('riskPerTradePct', String(pct))}
                    className={`px-2 py-1 rounded text-[11px] font-mono border ${
                      Number(numInputs.riskPerTradePct) === pct
                        ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {pct.toFixed(pct < 1 ? 2 : 1)}%
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">SL (ATR ×)</span>
              <input
                type="number"
                min="0.1"
                max="50"
                step="any"
                value={numInputs.slAtrMultiplier}
                onChange={(e) => setNumField('slAtrMultiplier', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">TP (ATR ×)</span>
              <input
                type="number"
                min="0.1"
                max="50"
                step="any"
                value={numInputs.tpAtrMultiplier}
                onChange={(e) => setNumField('tpAtrMultiplier', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Max Trades</span>
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                value={numInputs.maxConcurrentTrades}
                onChange={(e) => setNumField('maxConcurrentTrades', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">BE Trigger (R)</span>
              <input
                type="number"
                min="0.05"
                max="20"
                step="any"
                value={numInputs.breakEvenTriggerR}
                onChange={(e) => setNumField('breakEvenTriggerR', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Trail Start (R)</span>
              <input
                type="number"
                min="0.05"
                max="20"
                step="any"
                value={numInputs.trailingActivationR}
                onChange={(e) => setNumField('trailingActivationR', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Trail Step (ATR)</span>
              <input
                type="number"
                min="0.05"
                max="20"
                step="any"
                value={numInputs.trailingStepAtr}
                onChange={(e) => setNumField('trailingStepAtr', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Entry Filters &amp; Trade Management</h3>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="block col-span-2">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">
                Daily Profit Lock ($) <span className="text-slate-400">(0 = no limit)</span>
              </span>
              <input
                type="number"
                min="0"
                max="10000000"
                step="any"
                value={numInputs.dailyProfitTargetUsd}
                onChange={(e) => setNumField('dailyProfitTargetUsd', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Min Confidence (%)</span>
              <input
                type="number"
                min="1"
                max="100"
                step="any"
                value={numInputs.minConfidence}
                onChange={(e) => setNumField('minConfidence', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Symbol Cooldown (sec)</span>
              <input
                type="number"
                min="0"
                max="86400"
                step="any"
                value={numInputs.cooldownSec}
                onChange={(e) => setNumField('cooldownSec', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Max Spread Multiplier (× baseline)</span>
              <input
                type="number"
                min="0.5"
                max="50"
                step="any"
                value={numInputs.maxSpreadMultiplier}
                onChange={(e) => setNumField('maxSpreadMultiplier', e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
              />
            </label>
          </div>

          <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Auto Break-Even Lock</span>
              <input
                type="checkbox"
                checked={draft.breakEvenEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, breakEvenEnabled: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Dynamic ATR Trailing Stop</span>
              <input
                type="checkbox"
                checked={draft.trailingStopEnabled}
                onChange={(e) => setDraft((p) => ({ ...p, trailingStopEnabled: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Auto-Close on Trend Reversal</span>
              <input
                type="checkbox"
                checked={draft.autoCloseOnReversal}
                onChange={(e) => setDraft((p) => ({ ...p, autoCloseOnReversal: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-700 dark:text-slate-300">Allow Dual-Side Hedging (Buy &amp; Sell)</span>
              <input
                type="checkbox"
                checked={draft.allowHedging}
                onChange={(e) => setDraft((p) => ({ ...p, allowHedging: e.target.checked }))}
                className="w-4 h-4 accent-sky-600"
              />
            </label>
          </div>
        </div>
      </div>

      {/* 3-Split Orders on Signal Card */}
      {(() => {
        const sp: ThreeSplitConfig = draft.threeSplitOrders
          ? {
              ...DEFAULT_THREE_SPLIT,
              ...draft.threeSplitOrders,
              tpMultipliers: draft.threeSplitOrders.tpMultipliers ?? [...DEFAULT_THREE_SPLIT.tpMultipliers],
            }
          : { ...DEFAULT_THREE_SPLIT, tpMultipliers: [...DEFAULT_THREE_SPLIT.tpMultipliers] };
        const baseLot = clampOrFallback(numInputs.fixedLotSize, draft.fixedLotSize, 0.001, 500);
        const legBase = Math.max(0.001, Math.floor((baseLot / 3) * 1000) / 1000);
        const leg3 = Math.max(0.001, Math.round((baseLot - legBase * 2) * 1000) / 1000);
        const previewLots =
          sp.mode === 'repeat_each'
            ? [baseLot, baseLot, baseLot]
            : [legBase, legBase, leg3];
        const previewMaxTrades = clampOrFallback(numInputs.maxConcurrentTrades, draft.maxConcurrentTrades, 1, 100, true);

        const setSplitTp = (index: 0 | 1 | 2, key: 'sp_tp1' | 'sp_tp2' | 'sp_tp3', val: string) => {
          dirtyRef.current = true;
          setIsDirty(true);
          setNumInputs((prev) => ({ ...prev, [key]: val }));
          const parsed = Number(val);
          if (val.trim() !== '' && Number.isFinite(parsed)) {
            setDraft((prev) => {
              const cur = prev.threeSplitOrders?.tpMultipliers ?? [...DEFAULT_THREE_SPLIT.tpMultipliers];
              const nextMults: [number, number, number] = [cur[0], cur[1], cur[2]];
              nextMults[index] = parsed;
              return {
                ...prev,
                threeSplitOrders: {
                  ...DEFAULT_THREE_SPLIT,
                  ...(prev.threeSplitOrders || {}),
                  tpMultipliers: nextMults,
                },
              };
            });
          }
        };

        return (
          <div className="rounded-lg border border-sky-200/80 dark:border-sky-900/60 bg-white dark:bg-[#0f141f] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  3-Split Orders on Signal (BUY / SELL &rarr; 3 Legs)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  When a BUY or SELL signal triggers, automatically open 3 split orders with staggered TP targets (also built into the downloadable MT5 EA as <span className="font-mono">OpenThreeSplitOrders</span>).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sp.enabled}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      threeSplitOrders: {
                        ...DEFAULT_THREE_SPLIT,
                        ...(p.threeSplitOrders || {}),
                        enabled: e.target.checked,
                      },
                    }))
                  }
                  className="w-4 h-4 accent-sky-600"
                />
                {sp.enabled ? '3-Split Active' : 'Off'}
              </label>
            </div>

            {sp.enabled && previewMaxTrades < 3 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                <span>
                  Max Open Trades ({previewMaxTrades}) is below 3. Raise it so all 3 split orders can open together.
                </span>
                <button
                  type="button"
                  onClick={() => setNumField('maxConcurrentTrades', '3')}
                  className="rounded bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                >
                  Set Max to 3
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs">
              <label className="sm:col-span-3 block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">Lot Split Mode</span>
                <select
                  value={sp.mode}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      threeSplitOrders: {
                        ...DEFAULT_THREE_SPLIT,
                        ...(p.threeSplitOrders || {}),
                        mode: e.target.value as ThreeSplitMode,
                      },
                    }))
                  }
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                >
                  <option value="split_total">Divide total lot by 3</option>
                  <option value="repeat_each">3× full lot per signal</option>
                </select>
              </label>
              <label className="sm:col-span-2 block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">TP1 Mult (×)</span>
                <input
                  type="number"
                  min="0.1"
                  max="20"
                  step="any"
                  value={numInputs.sp_tp1}
                  onChange={(e) => setSplitTp(0, 'sp_tp1', e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">TP2 Mult (×)</span>
                <input
                  type="number"
                  min="0.1"
                  max="20"
                  step="any"
                  value={numInputs.sp_tp2}
                  onChange={(e) => setSplitTp(1, 'sp_tp2', e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                />
              </label>
              <label className="sm:col-span-2 block">
                <span className="text-slate-600 dark:text-slate-400 block mb-1">TP3 Mult (×)</span>
                <input
                  type="number"
                  min="0.1"
                  max="20"
                  step="any"
                  value={numInputs.sp_tp3}
                  onChange={(e) => setSplitTp(2, 'sp_tp3', e.target.value)}
                  className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                />
              </label>
              <div className="sm:col-span-3 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                Legs: {previewLots.map((l) => l.toFixed(2)).join(' / ')}
              </div>
            </div>

            {/* Smart Money Concepts (SMC) Multi-Trade Entry */}
            {(() => {
              const smcCount = clampOrFallback(
                numInputs.smcTradesAtOnce,
                draft.smcTradesAtOnce ?? DEFAULT_SMC_TRADES_AT_ONCE,
                1,
                10,
                true
              );
              const smcMode: ThreeSplitMode = draft.smcLotMode === 'split_total' ? 'split_total' : 'repeat_each';
              return (
                <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-slate-900 dark:text-white">
                        Smart Money Concepts (SMC) — Trades at Once
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Opens {smcCount} simultaneous staggered orders on every SMC signal (default: 4 trades with TP multipliers 0.5× / 0.9× / 1.35× / 1.9×).
                      </p>
                    </div>
                  </div>
                  {draft.activeStrategy === 'smart_money_concepts' && previewMaxTrades < smcCount && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                      <span>
                        Max Open Trades ({previewMaxTrades}) is below SMC trades at once ({smcCount}).
                      </span>
                      <button
                        type="button"
                        onClick={() => setNumField('maxConcurrentTrades', String(smcCount))}
                        className="rounded bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                      >
                        Set Max to {smcCount}
                      </button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <label className="sm:col-span-3 block">
                      <span className="text-slate-600 dark:text-slate-400 block mb-1">SMC Trades per Signal</span>
                      <input
                        type="number"
                        min="1"
                        max="10"
                        step="1"
                        value={numInputs.smcTradesAtOnce}
                        onChange={(e) => setNumField('smcTradesAtOnce', e.target.value)}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                      />
                    </label>
                    <label className="sm:col-span-4 block">
                      <span className="text-slate-600 dark:text-slate-400 block mb-1">SMC Lot Mode</span>
                      <select
                        value={smcMode}
                        onChange={(e) => setDraft((p) => ({ ...p, smcLotMode: e.target.value as ThreeSplitMode }))}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                      >
                        <option value="repeat_each">{smcCount}× configured lot (safe at 0.01)</option>
                        <option value="split_total">Divide total lot by {smcCount}</option>
                      </select>
                    </label>
                    <div className="sm:col-span-5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {smcCount} × {smcMode === 'repeat_each' ? baseLot.toFixed(2) : Math.max(0.001, baseLot / smcCount).toFixed(3)} lots on SMC signal
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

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
                className={`text-left rounded-lg border p-4 transition-colors flex flex-col justify-between gap-2.5 ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/25 dark:border-sky-500'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{st.name}</span>
                    {active && <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">Active</span>}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{st.description}</p>
                </div>
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2">
                  <span>{st.targetRiskReward}</span>
                  <span>·</span>
                  <span>{st.avgHoldTime}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Autopilot v5 Ladder Basket Strategy Configuration */}
      {(() => {
        const ap: AutopilotLadderConfig = { ...DEFAULT_AUTOPILOT_LADDER, ...(draft.autopilotLadder || {}) };
        const previewG0 = clampOrFallback(numInputs.ap_group0Lot, ap.group0Lot, 0.001, 100);
        const previewInc = clampOrFallback(numInputs.ap_lotIncrementPerGroup, ap.lotIncrementPerGroup, 0, 100);
        const previewPerGroup = clampOrFallback(numInputs.ap_tradesPerGroup, ap.tradesPerGroup, 1, 25, true);
        const previewMaxTrades = clampOrFallback(numInputs.maxConcurrentTrades, draft.maxConcurrentTrades, 1, 100, true);
        const setApNum = (
          inputKey: NumericFieldKey,
          cfgKey: keyof AutopilotLadderConfig,
          val: string
        ) => {
          dirtyRef.current = true;
          setIsDirty(true);
          setNumInputs((prev) => ({ ...prev, [inputKey]: val }));
          const parsed = Number(val);
          if (val.trim() !== '' && Number.isFinite(parsed)) {
            setDraft((prev) => ({
              ...prev,
              autopilotLadder: {
                ...DEFAULT_AUTOPILOT_LADDER,
                ...(prev.autopilotLadder || {}),
                [cfgKey]: parsed,
              },
            }));
          }
        };

        return (
          <div className={`rounded-lg border p-5 space-y-4 ${
            draft.activeStrategy === 'autopilot_ladder'
              ? 'border-sky-500/80 bg-white dark:bg-[#0f141f] ring-1 ring-sky-500/20'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f]'
          }`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Autopilot v5 Ladder Basket Inputs (No-Indicator)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Matches your MT5 EA inputs: raw price lookback, HFT timing, linear lot ladder, and money / % equity basket exit.
                </p>
              </div>
              {draft.activeStrategy !== 'autopilot_ladder' ? (
                <button
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, activeStrategy: 'autopilot_ladder' }))}
                  className="rounded-md border border-sky-500 text-sky-700 dark:text-sky-300 px-3 py-1.5 text-xs font-semibold hover:bg-sky-50 dark:hover:bg-sky-950/30 whitespace-nowrap"
                >
                  Activate Strategy
                </button>
              ) : (
                <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-400">Active Strategy</span>
              )}
            </div>

            {draft.activeStrategy === 'autopilot_ladder' && previewMaxTrades < previewPerGroup && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                <span>
                  Max Open Trades ({previewMaxTrades}) is below trades per group ({previewPerGroup}). Raise Max Open Trades so the full ladder can fill.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const suggested = Math.min(100, previewPerGroup * 3);
                    setNumField('maxConcurrentTrades', String(suggested));
                  }}
                  className="rounded bg-amber-600 hover:bg-amber-500 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap"
                >
                  Set Max to {Math.min(100, previewPerGroup * 3)}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* No-Indicator Direction Logic */}
              <div className="space-y-3 rounded-md border border-slate-200/80 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  No-Indicator Direction Logic
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Price Lookback Window</span>
                    <input
                      type="number"
                      min="1"
                      max="200"
                      step="1"
                      value={numInputs.ap_rawPriceWindow}
                      onChange={(e) => setApNum('ap_rawPriceWindow', 'rawPriceWindow', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Signal Timeframe</span>
                    <select
                      value={ap.signalTimeframe}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          autopilotLadder: {
                            ...DEFAULT_AUTOPILOT_LADDER,
                            ...(p.autopilotLadder || {}),
                            signalTimeframe: e.target.value as Timeframe,
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="15s">15 Seconds</option>
                      <option value="1m">1 Minute</option>
                      <option value="5m">5 Minutes</option>
                      <option value="15m">15 Minutes</option>
                    </select>
                  </label>
                </div>
              </div>

              {/* HFT Timing */}
              <div className="space-y-3 rounded-md border border-slate-200/80 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  HFT Timing
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Fresh Group Wait (s)</span>
                    <input
                      type="number"
                      min="0"
                      max="3600"
                      step="1"
                      value={numInputs.ap_freshGroupCooldownSec}
                      onChange={(e) => setApNum('ap_freshGroupCooldownSec', 'freshGroupCooldownSec', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Wait Per Trade (s)</span>
                    <input
                      type="number"
                      min="1"
                      max="3600"
                      step="1"
                      value={numInputs.ap_tradeIntervalSec}
                      onChange={(e) => setApNum('ap_tradeIntervalSec', 'tradeIntervalSec', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
              </div>

              {/* Ladder */}
              <div className="space-y-3 rounded-md border border-slate-200/80 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Ladder Sizing
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Trades per Group</span>
                    <input
                      type="number"
                      min="1"
                      max="25"
                      step="1"
                      value={numInputs.ap_tradesPerGroup}
                      onChange={(e) => setApNum('ap_tradesPerGroup', 'tradesPerGroup', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Group 0 Lot</span>
                    <input
                      type="number"
                      min="0.001"
                      max="100"
                      step="any"
                      value={numInputs.ap_group0Lot}
                      onChange={(e) => setApNum('ap_group0Lot', 'group0Lot', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Increment per Group</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      value={numInputs.ap_lotIncrementPerGroup}
                      onChange={(e) => setApNum('ap_lotIncrementPerGroup', 'lotIncrementPerGroup', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Distance (Points)</span>
                    <input
                      type="number"
                      min="1"
                      max="500000"
                      step="any"
                      value={numInputs.ap_groupDistancePoints}
                      onChange={(e) => setApNum('ap_groupDistancePoints', 'groupDistancePoints', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
                <div className="pt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Preview: {[0, 1, 2, 3].map((g) => `G${g}=${(previewG0 + g * previewInc).toFixed(2)}`).join(' · ')} ({previewPerGroup} trades/group)
                </div>
              </div>

              {/* Basket Exit & Magic Number */}
              <div className="space-y-3 rounded-md border border-slate-200/80 dark:border-slate-800 p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Basket Exit &amp; Identifier
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Exit Mode</span>
                    <select
                      value={ap.basketExitMode}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          autopilotLadder: {
                            ...DEFAULT_AUTOPILOT_LADDER,
                            ...(p.autopilotLadder || {}),
                            basketExitMode: e.target.value as AutopilotBasketExitMode,
                          },
                        }))
                      }
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
                    >
                      <option value="money">money ($)</option>
                      <option value="percent_equity">percent_equity (%)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">
                      Close When Exceeded ({ap.basketExitMode === 'percent_equity' ? '%' : '$'})
                    </span>
                    <input
                      type="number"
                      min="0.01"
                      max="1000000"
                      step="any"
                      value={numInputs.ap_basketExitValue}
                      onChange={(e) => setApNum('ap_basketExitValue', 'basketExitValue', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                  <label className="block col-span-2">
                    <span className="text-slate-600 dark:text-slate-400 block mb-1">Magic Number</span>
                    <input
                      type="number"
                      min="1"
                      max="2147483647"
                      step="1"
                      value={numInputs.ap_magicNumber}
                      onChange={(e) => setApNum('ap_magicNumber', 'magicNumber', e.target.value)}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tabular-nums text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Live Strategy Backtester */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Rapid Candle Backtester</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Test any strategy using your own configured risk settings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={btSymbol}
              onChange={(e) => setBtSymbol(e.target.value)}
              className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-slate-800 dark:text-slate-200"
            >
              {availableInstruments.map((i) => (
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
                <div className={`text-base font-semibold ${btResult.netPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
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
                <div className="text-base font-semibold text-slate-900 dark:text-white">{btResult.profitFactor.toFixed(2)}</div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Max Drawdown</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">{formatUsd(btResult.maxDrawdownUsd)}</div>
              </div>
              <div>
                <div className="font-sans text-slate-500 dark:text-slate-400">Bars Tested</div>
                <div className="text-base font-semibold text-slate-900 dark:text-white">{btResult.barsTested} · {btResult.timeframe}</div>
              </div>
            </div>
            <EquityCurveChart points={btResult.equityCurve} height={150} baseline={draft.accountBalance} />
          </div>
        )}
      </div>
    </div>
  );
}
