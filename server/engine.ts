import crypto from 'crypto';
import type {
  AccountSnapshot,
  AutopilotBasketStatus,
  AutopilotLadderConfig,
  BacktestResult,
  BotSnapshot,
  BreakoutSignal,
  BrokerQuoteSnapshot,
  Candle,
  CandlestickPattern,
  ClosedTrade,
  EquityPoint,
  ExecutionMode,
  IndicatorSnapshot,
  InstrumentConfig,
  LiveTick,
  Mt5BridgeStatus,
  Mt5OrderCommand,
  OpenPosition,
  OrderSide,
  RiskSettings,
  StrategyDecision,
  StrategyId,
  SymbolChartPayload,
  ThreeSplitConfig,
  ThreeSplitMode,
  Timeframe,
} from '../src/types/trading.ts';
import {
  DEFAULT_AUTOPILOT_LADDER,
  DEFAULT_RISK_SETTINGS,
  DEFAULT_SMC_TRADES_AT_ONCE,
  DEFAULT_THREE_SPLIT,
  INSTRUMENT_MAP,
  INSTRUMENTS,
  STRATEGY_MAP,
} from '../src/lib/instruments.ts';
import {
  calcLotSizeFromRisk,
  calcPositionPnl,
  chooseRegimeStrategy,
  computeIndicators,
  detectCandlestickPatterns,
  evaluateRawPriceDirection,
  evaluateScalpSignal,
  roundPrice,
} from '../src/lib/indicators.ts';
import { BROKER_MAP, MT5_BROKERS } from '../src/lib/brokers.ts';

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '15s': 15_000,
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
};

interface SymbolRuntimeState {
  config: InstrumentConfig;
  lastPrice: number;
  openDayPrice: number;
  bid: number;
  ask: number;
  spreadPoints: number;
  drift: number; // micro trend momentum state
  driftAge: number;
  candles: Record<Timeframe, Candle[]>;
  indicators1m: IndicatorSnapshot;
  patterns1m: CandlestickPattern[];
  lastSignalAt: number;
  lastTradeAt: number;
  cumulativeVolume: number;
}

type SnapshotListener = (event: { type: string; data: unknown }) => void;

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export interface PersistedWorkspaceState {
  version: 1;
  userId: string;
  riskSettings?: Partial<RiskSettings>;
  executionMode?: ExecutionMode;
  selectedBrokerId?: string;
  selectedBrokerName?: string;
  selectedBrokerServer?: string;
  symbolSuffix?: string;
  expectedAccountLogin?: string | null;
  expectedBrokerServer?: string | null;
  mt5TokenHashHex?: string;
  mt5TokenLen?: number;
  mt5TokenPrefix4?: string;
  mt5TokenSource?: 'generated' | 'rotated' | 'custom';
  previousTokenHashHex?: string | null;
  previousTokenGraceUntil?: number | null;
  botRunning?: boolean;
  balance?: number;
  startingBalance?: number;
  closedTrades?: ClosedTrade[];
  positions?: OpenPosition[];
  setupStatus?: 'none' | 'pending' | 'configured';
  setupRequestedAt?: number | null;
  adminSetupNote?: string | null;
  updatedAt?: number;
}

export interface EngineOptions {
  userId?: string;
  initialState?: PersistedWorkspaceState | null;
  onPersist?: (state: PersistedWorkspaceState) => void;
}

export class ScalpingEngine {
  public readonly userId: string;
  private onPersist?: (state: PersistedWorkspaceState) => void;
  private symbols = new Map<string, SymbolRuntimeState>();
  private riskSettings: RiskSettings = { ...DEFAULT_RISK_SETTINGS };
  private startingBalance = DEFAULT_RISK_SETTINGS.accountBalance;
  private balance = DEFAULT_RISK_SETTINGS.accountBalance;
  private positions: OpenPosition[] = [];
  private closedTrades: ClosedTrade[] = [];
  private signals: BreakoutSignal[] = [];
  private equityCurve: EquityPoint[] = [];
  private executionMode: ExecutionMode = 'mt5_live';
  private botRunning = false;
  private botPaused = false;
  private sessionStartedAt = Date.now();
  private consecutiveLosses = 0;
  private maxConsecutiveLossesHit = 0;
  private lastActionText: string | null = 'Bot idle — press Start Bot to trade';
  private lastActionLatencyMs: number | null = null;
  private lastCollectiveCycleAt = 0;
  private lastLossWarningAt = 0;
  private mt5SessionStartBalance: number | null = null;
  private activeStrategyDecision: StrategyDecision | null = null;
  private circuitBreakerTripped = false;
  private circuitBreakerReason: string | null = null;
  private latencies: number[] = [];

  // Autopilot v5 Ladder Basket runtime state
  private ladderState: {
    symbol: string | null;
    direction: OrderSide | null;
    groupIndex: number;
    tradesInGroup: number;
    lastGroupAnchorPrice: number | null;
    lastTradeOpenedAt: number;
    lastBasketClosedAt: number;
  } = {
    symbol: null,
    direction: null,
    groupIndex: 0,
    tradesInGroup: 0,
    lastGroupAnchorPrice: null,
    lastTradeOpenedAt: 0,
    lastBasketClosedAt: 0,
  };

  // Per-user private MT5 Bridge state (zero shared/hardcoded secrets, SHA-256 timing-safe auth)
  private mt5Token: string | null = null;
  private mt5TokenHash: Buffer;
  private mt5TokenLen = 40;
  private mt5TokenPrefix4 = '';
  private previousTokenHash: Buffer | null = null;
  private previousTokenGraceUntil: number | null = null;
  private mt5TokenSource: 'env' | 'generated' | 'rotated' | 'custom' = 'generated';
  private mt5LastHeartbeatAt: number | null = null;
  private mt5AccountLogin: string | null = null;
  private mt5BrokerServer: string | null = null;
  private expectedAccountLogin: string | null = null;
  private expectedBrokerServer: string | null = null;
  private mt5AccountEquity: number | null = null;
  private mt5AccountBalance: number | null = null;
  private mt5AccountLeverage: string | null = null;
  private mt5PingMs: number | null = null;
  private mt5Commands: Mt5OrderCommand[] = [];
  private nextPaperTicket = 842010;
  private selectedBrokerId = 'custom_mt5';
  private selectedBrokerName = 'Not Configured';
  private selectedBrokerServer = '';
  private symbolSuffix = '';
  private rejectedAttempts = 0;
  private lastRejectedAt: number | null = null;
  private lastRejectedReason: string | null = null;
  private usingEnvSecret = false;
  private eaVersion: string | null = null;
  private brokerQuotes = new Map<string, BrokerQuoteSnapshot>();
  private mt5ReportedOpenCount: number | null = null;
  private mt5ReportedPositionsAt: number | null = null;
  private mt5HasPositionsArraySync = false;
  private mt5ManualTickets = new Set<number>();
  private mt5MagicNumber: number | null = null;
  private lastPositionLimitHitAt = 0;
  private setupStatus: 'none' | 'pending' | 'configured' = 'none';
  private setupRequestedAt: number | null = null;
  private adminSetupNote: string | null = null;

  private listeners = new Set<SnapshotListener>();
  private tickTimer: NodeJS.Timeout | null = null;
  private tickCount = 0;

  constructor(options: EngineOptions = {}) {
    this.userId = options.userId || 'local';
    this.onPersist = options.onPersist;

    const init = options.initialState;
    if (init?.mt5TokenHashHex && /^[0-9a-f]{64}$/i.test(init.mt5TokenHashHex)) {
      this.mt5Token = null; // Raw token is never persisted plaintext to disk
      this.mt5TokenHash = Buffer.from(init.mt5TokenHashHex, 'hex');
      this.mt5TokenLen = typeof init.mt5TokenLen === 'number' && init.mt5TokenLen > 0 ? init.mt5TokenLen : 40;
      this.mt5TokenPrefix4 = typeof init.mt5TokenPrefix4 === 'string' ? init.mt5TokenPrefix4.slice(0, 4) : '';
      this.mt5TokenSource =
        init.mt5TokenSource === 'rotated' || init.mt5TokenSource === 'custom'
          ? init.mt5TokenSource
          : 'generated';
      if (
        init.previousTokenHashHex &&
        /^[0-9a-f]{64}$/i.test(init.previousTokenHashHex) &&
        typeof init.previousTokenGraceUntil === 'number' &&
        init.previousTokenGraceUntil > Date.now()
      ) {
        this.previousTokenHash = Buffer.from(init.previousTokenHashHex, 'hex');
        this.previousTokenGraceUntil = init.previousTokenGraceUntil;
      }
    } else {
      const fresh = crypto.randomBytes(20).toString('hex');
      this.mt5Token = fresh;
      this.mt5TokenHash = this.hashToken(fresh);
      this.mt5TokenLen = fresh.length;
      this.mt5TokenPrefix4 = fresh.slice(0, 4);
      this.mt5TokenSource = 'generated';
    }

    this.seedMarkets();

    if (init) {
      if (init.riskSettings) this.updateRiskSettings(init.riskSettings, false);
      if (init.executionMode === 'paper' || init.executionMode === 'mt5_live') {
        this.executionMode = init.executionMode;
      }
      if (typeof init.selectedBrokerId === 'string' && init.selectedBrokerId) {
        this.selectedBrokerId = init.selectedBrokerId;
      }
      if (typeof init.selectedBrokerName === 'string') {
        this.selectedBrokerName = init.selectedBrokerName;
      }
      if (typeof init.selectedBrokerServer === 'string') {
        this.selectedBrokerServer = init.selectedBrokerServer;
      }
      if (typeof init.symbolSuffix === 'string') {
        this.symbolSuffix = init.symbolSuffix;
      }
      this.expectedAccountLogin = init.expectedAccountLogin ?? null;
      this.expectedBrokerServer = init.expectedBrokerServer ?? null;
      // Always start stopped on boot so the user explicitly presses Start Bot
      this.botRunning = false;
      this.botPaused = false;
      if (typeof init.startingBalance === 'number' && Number.isFinite(init.startingBalance) && init.startingBalance > 0) {
        this.startingBalance = init.startingBalance;
      }
      if (typeof init.balance === 'number' && Number.isFinite(init.balance) && init.balance >= 0) {
        this.balance = init.balance;
      }
      if (Array.isArray(init.closedTrades)) this.closedTrades = init.closedTrades.slice(0, 120);
      if (Array.isArray(init.positions)) this.positions = init.positions.slice(0, 50);
      if (init.setupStatus === 'pending' || init.setupStatus === 'configured' || init.setupStatus === 'none') {
        this.setupStatus = init.setupStatus;
      }
      this.setupRequestedAt = typeof init.setupRequestedAt === 'number' ? init.setupRequestedAt : null;
      this.adminSetupNote = typeof init.adminSetupNote === 'string' ? init.adminSetupNote : null;
    }

    this.equityCurve = [{ time: Date.now() - 60_000, equity: this.balance, balance: this.balance }];
    this.persistState();
  }

  public getWorkspaceState(): PersistedWorkspaceState {
    return {
      version: 1,
      userId: this.userId,
      riskSettings: this.riskSettings,
      executionMode: this.executionMode,
      selectedBrokerId: this.selectedBrokerId,
      selectedBrokerName: this.selectedBrokerName,
      selectedBrokerServer: this.selectedBrokerServer,
      symbolSuffix: this.symbolSuffix,
      expectedAccountLogin: this.expectedAccountLogin,
      expectedBrokerServer: this.expectedBrokerServer,
      mt5TokenHashHex: this.mt5TokenHash.toString('hex'),
      mt5TokenLen: this.mt5TokenLen,
      mt5TokenPrefix4: this.mt5TokenPrefix4,
      mt5TokenSource: this.mt5TokenSource === 'env' ? 'generated' : this.mt5TokenSource,
      previousTokenHashHex: this.previousTokenHash ? this.previousTokenHash.toString('hex') : null,
      previousTokenGraceUntil: this.previousTokenGraceUntil,
      botRunning: this.botRunning,
      balance: this.balance,
      startingBalance: this.startingBalance,
      closedTrades: this.closedTrades.slice(0, 120),
      positions: this.positions.slice(0, 50),
      setupStatus: this.setupStatus,
      setupRequestedAt: this.setupRequestedAt,
      adminSetupNote: this.adminSetupNote,
      updatedAt: Date.now(),
    };
  }

  private persistState(): void {
    if (!this.onPersist) return;
    try {
      this.onPersist(this.getWorkspaceState());
    } catch {
      // Never crash trading ticks on disk write failure
    }
  }

  public start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.onTick(), 500);
  }

  public stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(type: string, data: unknown): void {
    for (const listener of this.listeners) {
      try {
        listener({ type, data });
      } catch {
        // Ignore broken SSE clients
      }
    }
  }

  private seedMarkets(): void {
    const now = Date.now();
    for (const cfg of INSTRUMENTS) {
      const candles1m: Candle[] = [];
      let price = cfg.basePrice * (1 + (Math.random() - 0.5) * 0.008);
      let drift = (Math.random() - 0.5) * cfg.volatility * 0.6;
      const num1m = 160;
      const startTs = Math.floor(now / 60_000) * 60_000 - num1m * 60_000;

      for (let i = 0; i < num1m; i++) {
        if (i % 14 === 0) {
          drift = (Math.random() - 0.5) * cfg.volatility * 0.9;
        }
        const open = price;
        const stepVol = cfg.volatility * (0.9 + Math.random() * 1.4);
        const closeDelta = drift * 3.5 + gaussianRandom() * stepVol * 2.1;
        const close = Math.max(cfg.pointValue * 10, open * (1 + closeDelta));
        const wickUp = Math.abs(gaussianRandom()) * stepVol * 1.5;
        const wickDn = Math.abs(gaussianRandom()) * stepVol * 1.5;
        const high = Math.max(open, close) * (1 + wickUp);
        const low = Math.max(cfg.pointValue * 5, Math.min(open, close) * (1 - wickDn));
        const volSpike = i % 19 === 0 ? 1.8 + Math.random() * 0.8 : 0.7 + Math.random() * 0.7;
        const volume = Math.round(cfg.avgVolume * volSpike);

        candles1m.push({
          time: startTs + i * 60_000,
          open: roundPrice(open, cfg),
          high: roundPrice(high, cfg),
          low: roundPrice(low, cfg),
          close: roundPrice(close, cfg),
          volume,
        });
        price = close;
      }

      const openDayPrice = candles1m[0].open;
      const spreadPrice = cfg.spreadPoints * cfg.pointValue;
      const bid = roundPrice(price - spreadPrice / 2, cfg);
      const ask = roundPrice(price + spreadPrice / 2, cfg);

      const candles15s = this.buildDerivedTimeframe(candles1m, '15s', cfg, now);
      const candles5m = this.aggregateCandles(candles1m, 5, TIMEFRAME_MS['5m']);
      const candles15m = this.aggregateCandles(candles1m, 15, TIMEFRAME_MS['15m']);

      const indicators1m = computeIndicators(candles1m);
      const patterns1m = detectCandlestickPatterns(candles1m);

      this.symbols.set(cfg.symbol, {
        config: cfg,
        lastPrice: roundPrice(price, cfg),
        openDayPrice,
        bid,
        ask,
        spreadPoints: cfg.spreadPoints,
        drift,
        driftAge: 0,
        candles: {
          '15s': candles15s,
          '1m': candles1m,
          '5m': candles5m,
          '15m': candles15m,
        },
        indicators1m,
        patterns1m,
        lastSignalAt: 0,
        lastTradeAt: 0,
        cumulativeVolume: candles1m.reduce((acc, c) => acc + c.volume, 0),
      });
    }
  }

  private buildDerivedTimeframe(base1m: Candle[], tf: Timeframe, cfg: InstrumentConfig, now: number): Candle[] {
    const bucketMs = TIMEFRAME_MS[tf];
    const recent = base1m.slice(-32);
    const out: Candle[] = [];
    const totalBars = 128;
    const startTs = Math.floor(now / bucketMs) * bucketMs - totalBars * bucketMs;
    let barIdx = 0;

    for (const m of recent) {
      const steps = 4;
      let prev = m.open;
      for (let s = 0; s < steps; s++) {
        const progress = (s + 1) / steps;
        const target = m.open + (m.close - m.open) * progress;
        const noise = s === steps - 1 ? 0 : gaussianRandom() * cfg.volatility * m.close * 0.45;
        const close = s === steps - 1 ? m.close : Math.max(m.low, Math.min(m.high, target + noise));
        const high = Math.min(m.high, Math.max(prev, close) + Math.abs(noise) * 0.6);
        const low = Math.max(m.low, Math.min(prev, close) - Math.abs(noise) * 0.6);
        out.push({
          time: startTs + barIdx * bucketMs,
          open: roundPrice(prev, cfg),
          high: roundPrice(high, cfg),
          low: roundPrice(low, cfg),
          close: roundPrice(close, cfg),
          volume: Math.max(100, Math.round(m.volume / steps)),
        });
        prev = close;
        barIdx++;
      }
    }
    return out;
  }

  private aggregateCandles(base1m: Candle[], factor: number, bucketMs: number): Candle[] {
    const map = new Map<number, Candle>();
    for (const c of base1m) {
      const bucket = Math.floor(c.time / bucketMs) * bucketMs;
      const existing = map.get(bucket);
      if (!existing) {
        map.set(bucket, { ...c, time: bucket });
      } else {
        existing.high = Math.max(existing.high, c.high);
        existing.low = Math.min(existing.low, c.low);
        existing.close = c.close;
        existing.volume += c.volume;
      }
    }
    return Array.from(map.values()).slice(-120);
  }

  /**
   * Computes authentic initial closed trades & equity curve directly from
   * running our real scalping strategies over the seeded historical candles.
   */
  private seedSessionHistoryFromRealStrategies(): void {
    const sampleSymbols = ['NVDA', 'TSLA', 'AAPL', 'SPY', 'QQQ', 'XAUUSD'];
    const seededTrades: ClosedTrade[] = [];

    for (const sym of sampleSymbols) {
      const state = this.symbols.get(sym);
      if (!state) continue;
      const candles = state.candles['1m'];
      let openSim: {
        side: OrderSide;
        entry: number;
        sl: number;
        tp: number;
        lots: number;
        openedAt: number;
        strategy: StrategyId;
        strategyLabel: string;
      } | null = null;

      for (let i = 55; i < candles.length - 2; i++) {
        const slice = candles.slice(0, i + 1);
        const bar = candles[i];

        if (openSim) {
          const hitTp = openSim.side === 'BUY' ? bar.high >= openSim.tp : bar.low <= openSim.tp;
          const hitSl = openSim.side === 'BUY' ? bar.low <= openSim.sl : bar.high >= openSim.sl;
          if (hitTp || hitSl) {
            const exit = hitTp ? openSim.tp : openSim.sl;
            const realized = calcPositionPnl(openSim.side, openSim.entry, exit, openSim.lots, state.config);
            const commission = Math.round(openSim.lots * 4.5 * 100) / 100;
            const net = Math.round((realized - commission) * 100) / 100;
            const lat = 6 + Math.round(Math.random() * 14);
            seededTrades.push({
              id: `TRD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
              mt5Ticket: this.nextPaperTicket++,
              symbol: sym,
              side: openSim.side,
              lotSize: openSim.lots,
              entryPrice: openSim.entry,
              exitPrice: exit,
              stopLoss: openSim.sl,
              takeProfit: openSim.tp,
              realizedPnl: Math.round(realized * 100) / 100,
              commission,
              netPnl: net,
              returnPct: Math.round((net / this.startingBalance) * 10000) / 100,
              closeReason: hitTp ? 'TP' : 'SL',
              strategy: openSim.strategy,
              strategyLabel: openSim.strategyLabel,
              openedAt: openSim.openedAt,
              closedAt: bar.time,
              durationSec: Math.max(15, Math.round((bar.time - openSim.openedAt) / 1000)),
              executionMode: 'paper',
              executionLatencyMs: lat,
            });
            openSim = null;
          }
          continue;
        }

        if (i % 6 !== 0) continue;
        const ind = computeIndicators(slice);
        const pats = detectCandlestickPatterns(slice);
        const signal = evaluateScalpSignal(slice, ind, pats, this.riskSettings.activeStrategy);
        if (!signal || signal.confidence < this.riskSettings.minConfidence) continue;

        const slDist = Math.max(ind.atr14 * this.riskSettings.slAtrMultiplier, state.config.pointValue * state.config.spreadPoints * 2.5);
        const tpDist = Math.max(ind.atr14 * this.riskSettings.tpAtrMultiplier, slDist * 1.4);
        const entry = bar.close;
        const sl = roundPrice(signal.side === 'BUY' ? entry - slDist : entry + slDist, state.config);
        const tp = roundPrice(signal.side === 'BUY' ? entry + tpDist : entry - tpDist, state.config);
        const lots = calcLotSizeFromRisk(this.startingBalance, this.riskSettings.riskPerTradePct, slDist, state.config);

        openSim = {
          side: signal.side,
          entry,
          sl,
          tp,
          lots,
          openedAt: bar.time,
          strategy: signal.strategy,
          strategyLabel: signal.strategyLabel,
        };
      }
    }

    seededTrades.sort((a, b) => a.closedAt - b.closedAt);
    const trimmed = seededTrades.slice(-12);

    // Keep seeded net PnL below the daily profit lock so auto-trading stays armed on boot
    let cumulativeCheck = 0;
    const balanced: ClosedTrade[] = [];
    for (const t of trimmed) {
      if (cumulativeCheck + t.netPnl > this.riskSettings.dailyProfitTargetUsd * 0.55) continue;
      if (cumulativeCheck + t.netPnl < -this.riskSettings.maxDailyLossUsd * 0.45) continue;
      balanced.push(t);
      cumulativeCheck += t.netPnl;
    }

    let running = this.startingBalance;
    const firstTs = balanced.length > 0 ? balanced[0].closedAt - 300_000 : Date.now() - 600_000;
    this.equityCurve = [{ time: firstTs, equity: running, balance: running }];
    for (const t of balanced) {
      running = Math.round((running + t.netPnl) * 100) / 100;
      this.latencies.push(t.executionLatencyMs);
      this.equityCurve.push({ time: t.closedAt, equity: running, balance: running });
    }
    this.balance = running;
    this.closedTrades = balanced.reverse();
  }

  private onTick(): void {
    const now = Date.now();
    this.tickCount++;

    for (const state of this.symbols.values()) {
      const cfg = state.config;
      state.driftAge++;
      if (state.driftAge > 24 + Math.floor(Math.random() * 30)) {
        // Regime shift: momentum bursts mixed with mean reversion
        const meanRev = (cfg.basePrice - state.lastPrice) / cfg.basePrice;
        state.drift = gaussianRandom() * cfg.volatility * 0.45 + meanRev * cfg.volatility * 0.35;
        state.driftAge = 0;
      }

      const shock = gaussianRandom() * cfg.volatility;
      const deltaPct = state.drift * 0.25 + shock;
      const nextPrice = Math.max(cfg.pointValue * 20, state.lastPrice * (1 + deltaPct));
      state.lastPrice = roundPrice(nextPrice, cfg);

      // Realistic dynamic spread fluctuation (avoid artificial spike blocking breakouts)
      const spreadJitter = 0.8 + Math.random() * 0.4 + (Math.abs(shock) > cfg.volatility * 1.8 ? 0.3 : 0);
      state.spreadPoints = Math.max(1, Math.round(cfg.spreadPoints * spreadJitter));
      const spreadPrice = state.spreadPoints * cfg.pointValue;
      state.bid = roundPrice(state.lastPrice - spreadPrice / 2, cfg);
      state.ask = roundPrice(state.lastPrice + spreadPrice / 2, cfg);

      const tickVol = Math.max(10, Math.round((cfg.avgVolume / 80) * (0.6 + Math.random() * 1.4)));
      state.cumulativeVolume += tickVol;

      // Update candles across all timeframes
      (['15s', '1m', '5m', '15m'] as Timeframe[]).forEach((tf) => {
        const list = state.candles[tf];
        const bucketMs = TIMEFRAME_MS[tf];
        const bucket = Math.floor(now / bucketMs) * bucketMs;
        const last = list[list.length - 1];
        if (!last || bucket > last.time) {
          list.push({
            time: bucket,
            open: state.lastPrice,
            high: state.lastPrice,
            low: state.lastPrice,
            close: state.lastPrice,
            volume: tickVol,
          });
          if (list.length > 180) list.shift();
        } else {
          last.high = Math.max(last.high, state.lastPrice);
          last.low = Math.min(last.low, state.lastPrice);
          last.close = state.lastPrice;
          last.volume += tickVol;
        }
      });

      // Recompute indicators every other tick for crisp CPU efficiency
      if (this.tickCount % 2 === 0 || state.indicators1m.ema9 === 0) {
        state.indicators1m = computeIndicators(state.candles['1m']);
        state.patterns1m = detectCandlestickPatterns(state.candles['1m']);
      }
    }

    // Update active positions (PnL, break-even stop, trailing stop, TP/SL/reversal auto-close)
    this.manageOpenPositions(now);

    // Scan live breakout signals every 2 seconds
    if (this.tickCount % 4 === 0) {
      this.scanBreakoutsAndAutoExecute(now);
    }

    // Record equity curve sample every 5 seconds
    if (this.tickCount % 10 === 0) {
      const equity = this.computeEquity();
      this.equityCurve.push({ time: now, equity, balance: this.balance });
      if (this.equityCurve.length > 240) this.equityCurve.shift();
    }

    // Expire old signals
    for (const s of this.signals) {
      if (s.status === 'active' && now - s.timestamp > 90_000) {
        s.status = 'expired';
      }
    }

    // Broadcast lightweight live snapshot to SSE clients
    this.emit('snapshot', this.getSnapshot());
  }

  private manageOpenPositions(now: number): void {
    const toClose: { pos: OpenPosition; reason: ClosedTrade['closeReason'] }[] = [];
    const hasFreshMt5Sync =
      this.mt5HasPositionsArraySync &&
      this.mt5ReportedPositionsAt !== null &&
      now - this.mt5ReportedPositionsAt < 20_000;

    const hasLadderMode = this.riskSettings.activeStrategy === 'autopilot_ladder';

    for (const pos of this.positions) {
      const state = this.symbols.get(pos.symbol);
      if (!state) continue;

      // Never run fake simulated TP/SL/reversal math against real MT5 live orders
      if (pos.executionMode === 'mt5_live') {
        if (pos.mt5Ticket === null || this.mt5ManualTickets.has(pos.mt5Ticket)) continue;
        if (hasLadderMode || pos.strategy === 'autopilot_ladder') continue;
        if (
          hasFreshMt5Sync &&
          this.riskSettings.quickProfitEnabled &&
          this.riskSettings.quickProfitUsd > 0 &&
          pos.unrealizedPnl >= this.riskSettings.quickProfitUsd
        ) {
          toClose.push({ pos, reason: 'TP' });
        }
        continue;
      }

      const exitQuote = pos.side === 'BUY' ? state.bid : state.ask;
      pos.currentPrice = exitQuote;
      const pnl = calcPositionPnl(pos.side, pos.entryPrice, exitQuote, pos.lotSize, state.config);
      pos.unrealizedPnl = Math.round(pnl * 100) / 100;
      pos.unrealizedPnlPct = Math.round((pnl / Math.max(this.balance, 1)) * 10000) / 100;
      if (pnl > pos.peakPnl) pos.peakPnl = pnl;

      // Autopilot v5 Ladder positions close strictly via basket exit (no individual SL/TP/reversal)
      if (hasLadderMode || pos.strategy === 'autopilot_ladder' || (pos.stopLoss === 0 && pos.takeProfit === 0)) {
        continue;
      }

      const rMultiple = pos.initialRiskUsd > 0 ? pnl / pos.initialRiskUsd : 0;

      // Break-even stop lock
      if (this.riskSettings.breakEvenEnabled && !pos.breakEvenMoved && rMultiple >= this.riskSettings.breakEvenTriggerR) {
        const buffer = state.config.pointValue * state.config.spreadPoints * 0.6;
        const bePrice = roundPrice(pos.side === 'BUY' ? pos.entryPrice + buffer : pos.entryPrice - buffer, state.config);
        const improves = pos.side === 'BUY' ? bePrice > pos.stopLoss : bePrice < pos.stopLoss;
        if (improves) {
          pos.stopLoss = bePrice;
          pos.breakEvenMoved = true;
          this.enqueueMt5Modify(pos);
        }
      }

      // Dynamic ATR trailing stop
      if (this.riskSettings.trailingStopEnabled && rMultiple >= this.riskSettings.trailingActivationR) {
        const trailDist = Math.max(state.indicators1m.atr14 * this.riskSettings.trailingStepAtr, state.config.pointValue * state.config.spreadPoints * 2);
        const candidateSl = roundPrice(pos.side === 'BUY' ? exitQuote - trailDist : exitQuote + trailDist, state.config);
        const improves = pos.side === 'BUY' ? candidateSl > pos.stopLoss : candidateSl < pos.stopLoss;
        if (improves) {
          pos.stopLoss = candidateSl;
          pos.trailingActive = true;
          this.enqueueMt5Modify(pos);
        }
      }

      // Fast Small-Profit Collector: bank small profit quickly and recycle immediately
      if (
        this.riskSettings.quickProfitEnabled &&
        this.riskSettings.quickProfitUsd > 0 &&
        pos.unrealizedPnl >= this.riskSettings.quickProfitUsd
      ) {
        toClose.push({ pos, reason: 'TP' });
        continue;
      }

      // Check TP / SL triggers
      const hitTp = pos.side === 'BUY' ? exitQuote >= pos.takeProfit : exitQuote <= pos.takeProfit;
      const hitSl = pos.side === 'BUY' ? exitQuote <= pos.stopLoss : exitQuote >= pos.stopLoss;

      if (hitTp) {
        toClose.push({ pos, reason: 'TP' });
        continue;
      }
      if (hitSl) {
        toClose.push({ pos, reason: pos.trailingActive ? 'TRAILING' : 'SL' });
        continue;
      }

      // Auto-close on strong opposing momentum reversal (only when in slight profit or small loss)
      if (this.riskSettings.autoCloseOnReversal && now - pos.openedAt > 20_000) {
        const ind = state.indicators1m;
        const strongFlip =
          (pos.side === 'BUY' && ind.ema9 < ind.ema21 && ind.macdHist < 0 && ind.trendBias === 'Strong Bearish') ||
          (pos.side === 'SELL' && ind.ema9 > ind.ema21 && ind.macdHist > 0 && ind.trendBias === 'Strong Bullish');
        if (strongFlip) {
          toClose.push({ pos, reason: 'REVERSAL' });
        }
      }
    }

    for (const { pos, reason } of toClose) {
      this.closePositionInternal(pos.id, reason);
      if (this.riskSettings.fastCycleEnabled && reason === 'TP') {
        const st = this.symbols.get(pos.symbol);
        if (st) {
          // Allow rapid re-entry on next clean signal after banking a quick profit
          st.lastTradeAt = Math.min(st.lastTradeAt, now - Math.max(0, (this.riskSettings.cooldownSec - 2) * 1000));
        }
      }
    }

    // Collective / Autopilot v5 Basket Exit
    const canEvaluateCollective = this.executionMode !== 'mt5_live' || hasFreshMt5Sync;
    const managedPositions = this.positions.filter((p) => this.isBotManagedPosition(p));

    if (hasLadderMode) {
      const cfg = this.getLadderConfig();
      const basketTargetUsd = this.computeLadderBasketTargetUsd(cfg);
      if (managedPositions.length === 0) {
        if (this.ladderState.symbol !== null || this.ladderState.tradesInGroup > 0 || this.ladderState.groupIndex > 0) {
          this.resetLadderState(this.ladderState.lastBasketClosedAt || now);
        }
      } else if (canEvaluateCollective && basketTargetUsd > 0 && now - this.lastCollectiveCycleAt > 1500) {
        const basketPnl = managedPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
        if (basketPnl > basketTargetUsd) {
          const closedCount = managedPositions.length;
          const closedGroup = this.ladderState.groupIndex;
          const roundedPnl = Math.round(basketPnl * 100) / 100;
          this.lastCollectiveCycleAt = now;
          for (const mp of managedPositions) {
            this.closePositionInternal(mp.id, 'TP');
          }
          this.resetLadderState(now);
          const actionMsg = `Autopilot Basket TP +$${roundedPnl.toFixed(2)} (> $${basketTargetUsd.toFixed(2)}) — closed ${closedCount} trade(s) through G${closedGroup}, cooling ${cfg.freshGroupCooldownSec}s`;
          this.lastActionText = actionMsg;
          this.emit('alert', {
            id: `AP-${now}`,
            severity: 'success',
            title: 'Autopilot v5 Basket Closed',
            message: actionMsg,
            timestamp: now,
          });
          this.persistState();
        }
      }
    } else if (
      canEvaluateCollective &&
      this.riskSettings.collectiveProfitEnabled &&
      this.riskSettings.collectiveProfitTargetUsd > 0 &&
      managedPositions.length > 0 &&
      now - this.lastCollectiveCycleAt > 2500
    ) {
      const collectivePnl = managedPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
      if (collectivePnl >= this.riskSettings.collectiveProfitTargetUsd) {
        const closedCount = managedPositions.length;
        const prevSymbols = Array.from(new Set(managedPositions.map((p) => p.symbol)));
        this.lastCollectiveCycleAt = now;
        for (const mp of managedPositions) {
          this.closePositionInternal(mp.id, 'TP');
        }
        for (const sym of prevSymbols) {
          const st = this.symbols.get(sym);
          if (st) st.lastTradeAt = 0;
        }
        const roundedPnl = Math.round(collectivePnl * 100) / 100;
        let reopenedCount = 0;
        if (
          this.riskSettings.collectiveReopenOnClose &&
          this.botRunning &&
          !this.botPaused &&
          !this.circuitBreakerTripped
        ) {
          reopenedCount = this.openFreshCyclePositions(
            Math.min(closedCount, this.riskSettings.maxConcurrentTrades),
            now
          );
        }
        const actionMsg =
          reopenedCount > 0
            ? `Collective TP +$${roundedPnl.toFixed(2)} — closed ${closedCount}, opened ${reopenedCount} new`
            : `Collective TP +$${roundedPnl.toFixed(2)} — closed all ${closedCount} trade(s)`;
        this.lastActionText = actionMsg;
        this.emit('alert', {
          id: `CT-${now}`,
          severity: 'success',
          title: 'Collective Profit Target Hit',
          message: actionMsg,
          timestamp: now,
        });
        this.persistState();
      }
    }

    // Prolonged-loss protection circuit breaker (user-configurable)
    if (this.botRunning && !this.circuitBreakerTripped) {
      this.evaluateLossGuard();
    }
  }

  private openFreshCyclePositions(targetCount: number, now: number): number {
    const count = Math.max(1, Math.min(targetCount, this.riskSettings.maxConcurrentTrades));
    const watched = this.riskSettings.watchedSymbols.length > 0
      ? this.riskSettings.watchedSymbols
      : Array.from(this.symbols.keys());

    // Build scored candidate list from live indicators / strategy signals
    const candidates: {
      symbol: string;
      side: OrderSide;
      confidence: number;
      strategy: StrategyId;
      strategyLabel: string;
    }[] = [];

    for (const sym of watched) {
      const state = this.symbols.get(sym);
      if (!state) continue;
      const evalResult = evaluateScalpSignal(
        state.candles['1m'],
        state.indicators1m,
        state.patterns1m,
        this.riskSettings.activeStrategy
      );
      if (evalResult) {
        candidates.push({
          symbol: sym,
          side: evalResult.side,
          confidence: evalResult.confidence,
          strategy: evalResult.strategy,
          strategyLabel: evalResult.strategyLabel,
        });
      } else {
        const ind = state.indicators1m;
        const smcBull = ind.smc?.bias === 'Bullish';
        const smcBear = ind.smc?.bias === 'Bearish';
        const side: OrderSide =
          smcBull && !smcBear ? 'BUY' : smcBear && !smcBull ? 'SELL' : ind.ema9 >= ind.ema21 ? 'BUY' : 'SELL';
        const chosen = chooseRegimeStrategy(ind, state.lastPrice);
        candidates.push({
          symbol: sym,
          side,
          confidence: 55,
          strategy: chosen.strategy,
          strategyLabel: `${chosen.label} (Cycle)`,
        });
      }
    }

    candidates.sort((a, b) => b.confidence - a.confidence);
    let opened = 0;

    for (const cand of candidates) {
      if (opened >= count) break;
      if (this.countActiveTrades() >= this.riskSettings.maxConcurrentTrades) break;
      const state = this.symbols.get(cand.symbol);
      if (!state) continue;
      if (this.hasActiveSymbolConflict(cand.symbol, cand.side)) continue;

      const cfg = state.config;
      const entry = cand.side === 'BUY' ? state.ask : state.bid;
      const safe = this.computeSafeStopDistances(
        cfg,
        state,
        entry,
        this.riskSettings.slAtrMultiplier,
        this.riskSettings.tpAtrMultiplier
      );
      const sl = roundPrice(cand.side === 'BUY' ? entry - safe.slDist : entry + safe.slDist, cfg);
      const tp = roundPrice(cand.side === 'BUY' ? entry + safe.tpDist : entry - safe.tpDist, cfg);
      const lots =
        this.riskSettings.sizingMode === 'fixed'
          ? this.riskSettings.fixedLotSize
          : calcLotSizeFromRisk(
              this.executionMode === 'mt5_live' && this.mt5AccountBalance !== null
                ? this.mt5AccountBalance
                : this.balance,
              this.riskSettings.riskPerTradePct,
              safe.slDist,
              cfg
            );

      try {
        if (this.executionMode === 'mt5_live') {
          const mt5Status = this.getMt5Status();
          if (mt5Status.connected && mt5Status.accountMatched !== false) {
            this.enqueueLiveMt5Order({
              symbol: cand.symbol,
              side: cand.side,
              lotSize: lots,
              stopLoss: sl,
              takeProfit: tp,
              strategyLabel: cand.strategyLabel,
            });
            opened++;
          }
        } else {
          this.openPositionInternal({
            symbol: cand.symbol,
            side: cand.side,
            lotSize: lots,
            stopLoss: sl,
            takeProfit: tp,
            strategy: cand.strategy,
            strategyLabel: cand.strategyLabel,
          });
          state.lastTradeAt = now;
          opened++;
        }
      } catch {
        // Skip invalid symbol and try next candidate
      }
    }

    return opened;
  }

  private evaluateLossGuard(): void {
    const rs = this.riskSettings;
    if (!rs.lossGuardEnabled) {
      this.circuitBreakerReason = null;
      return;
    }

    const netToday =
      this.executionMode === 'mt5_live' && this.mt5AccountBalance !== null && this.mt5AccountEquity !== null
        ? Math.round((this.mt5AccountEquity - (this.mt5SessionStartBalance ?? this.mt5AccountBalance)) * 100) / 100
        : Math.round((this.computeRealizedToday() + this.computeUnrealizedPnl()) * 100) / 100;
    const equity =
      this.executionMode === 'mt5_live' && this.mt5AccountEquity !== null
        ? this.mt5AccountEquity
        : this.computeEquity();
    const peak = Math.max(
      this.executionMode === 'mt5_live' && this.mt5SessionStartBalance !== null
        ? this.mt5SessionStartBalance
        : this.startingBalance,
      ...this.equityCurve.map((pt) => pt.equity)
    );
    const drawdownUsd = Math.max(0, peak - equity);
    const drawdownPct = peak > 0 ? (drawdownUsd / peak) * 100 : 0;

    let reason: string | null = null;

    if (rs.maxConsecutiveLosses > 0 && this.consecutiveLosses >= rs.maxConsecutiveLosses) {
      reason = `Warning: ${this.consecutiveLosses} consecutive losses reached your alert threshold (${rs.maxConsecutiveLosses}).`;
    } else if (rs.maxDailyLossUsd > 0 && netToday <= -Math.abs(rs.maxDailyLossUsd)) {
      reason = `Warning: Net loss $${Math.abs(netToday).toFixed(2)} reached your loss alert ($${rs.maxDailyLossUsd.toFixed(2)}).`;
    } else if (rs.maxDrawdownPct > 0 && drawdownPct >= rs.maxDrawdownPct && netToday < 0) {
      reason = `Warning: Drawdown ${drawdownPct.toFixed(1)}% hit your alert threshold (${rs.maxDrawdownPct.toFixed(1)}%).`;
    }

    if (!reason) {
      this.circuitBreakerReason = null;
      return;
    }

    // Pop-up warning only — never terminate the session or auto-close trades
    this.circuitBreakerTripped = false;
    this.circuitBreakerReason = reason;
    const now = Date.now();
    if (now - this.lastLossWarningAt >= 45_000) {
      this.lastLossWarningAt = now;
      this.emit('alert', {
        id: `LW-${now}`,
        severity: 'error',
        title: 'Loss Warning',
        message: reason,
        timestamp: now,
      });
    }
  }

  private scanBreakoutsAndAutoExecute(now: number): void {
    const watched = new Set(this.riskSettings.watchedSymbols);
    const signalCooldownMs = watched.size <= 2 ? 8_000 : 14_000;
    const isRunningActive = this.botRunning && !this.botPaused && !this.circuitBreakerTripped;
    const mt5Status = this.executionMode === 'mt5_live' ? this.getMt5Status() : null;

    if (isRunningActive && this.executionMode === 'mt5_live' && mt5Status) {
      if (!mt5Status.connected) {
        this.lastActionText = 'Waiting for MT5 EA heartbeat (attach EA or switch to Paper)';
      } else if (mt5Status.accountMatched === false) {
        this.lastActionText = mt5Status.accountMismatchMessage || 'MT5 account mismatch — check login & server';
      }
    }

    if (this.riskSettings.activeStrategy === 'autopilot_ladder') {
      this.runAutopilotLadderScheduler(now, isRunningActive, mt5Status);
      return;
    }

    for (const state of this.symbols.values()) {
      const sym = state.config.symbol;
      if (!watched.has(sym)) continue;
      if (now - state.lastSignalAt < signalCooldownMs) continue;

      const evalResult = evaluateScalpSignal(
        state.candles['1m'],
        state.indicators1m,
        state.patterns1m,
        this.riskSettings.activeStrategy
      );

      // Update live auto-strategy regime decision for watched symbols
      if (
        this.riskSettings.activeStrategy === 'auto_adaptive' &&
        (!this.activeStrategyDecision || now - this.activeStrategyDecision.decidedAt > 6_000 || evalResult)
      ) {
        const chosen = chooseRegimeStrategy(state.indicators1m, state.lastPrice);
        this.activeStrategyDecision = {
          symbol: sym,
          selectedStrategy: evalResult ? evalResult.strategy : chosen.strategy,
          strategyLabel: evalResult ? evalResult.strategyLabel : chosen.label,
          regime: chosen.regime,
          reason: evalResult ? evalResult.reason : chosen.reason,
          confidence: evalResult ? evalResult.confidence : 0,
          decidedAt: now,
        };
      }

      if (!evalResult) continue;

      const cfg = state.config;
      const spreadRatio = state.spreadPoints / Math.max(cfg.spreadPoints, 1);
      const entry = evalResult.side === 'BUY' ? state.ask : state.bid;
      const isBidirectional = evalResult.strategy === 'bidirectional_adaptive';
      const safe = this.computeSafeStopDistances(
        cfg,
        state,
        entry,
        isBidirectional ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier,
        isBidirectional ? Math.max(this.riskSettings.tpAtrMultiplier, 1.35) : this.riskSettings.tpAtrMultiplier
      );
      const slDist = safe.slDist;
      const tpDist = isBidirectional ? Math.max(safe.minBrokerFloor, state.indicators1m.atr14 * 1.15) : safe.tpDist;

      const sl = roundPrice(evalResult.side === 'BUY' ? entry - slDist : entry + slDist, cfg);
      const tp = roundPrice(evalResult.side === 'BUY' ? entry + tpDist : entry - tpDist, cfg);
      const rr = Math.round((tpDist / slDist) * 100) / 100;

      const signal: BreakoutSignal = {
        id: `SIG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        symbol: sym,
        side: evalResult.side,
        strategy: evalResult.strategy,
        strategyLabel: evalResult.strategyLabel,
        confidence: evalResult.confidence,
        triggerPrice: entry,
        stopLoss: sl,
        takeProfit: tp,
        riskReward: rr,
        patternName: evalResult.patternName,
        reason: evalResult.reason,
        rsi14: Math.round(state.indicators1m.rsi14 * 10) / 10,
        volumeRatio: Math.round(state.indicators1m.volumeRatio * 100) / 100,
        spreadPoints: state.spreadPoints,
        timestamp: now,
        status: 'active',
      };

      this.signals.unshift(signal);
      if (this.signals.length > 40) this.signals.pop();
      state.lastSignalAt = now;

      this.emit('signal', signal);

      // Prevent duplicate same-side stacking; allow opposite-side hedges when allowHedging is enabled
      const hasConflict = this.hasActiveSymbolConflict(sym, evalResult.side);
      const brokerLimitCooldown =
        this.executionMode === 'mt5_live' && now - this.lastPositionLimitHitAt < 30_000;

      // Check auto-execution eligibility strictly against active (tracked + MT5-reported + pending) count
      const activeCount = this.countActiveTrades();
      const cooldownRemainingMs = Math.max(0, this.riskSettings.cooldownSec * 1000 - (now - state.lastTradeAt));
      const canAutoTrade =
        isRunningActive &&
        !brokerLimitCooldown &&
        activeCount < this.riskSettings.maxConcurrentTrades &&
        !hasConflict &&
        evalResult.confidence >= this.riskSettings.minConfidence &&
        spreadRatio <= this.riskSettings.maxSpreadMultiplier &&
        cooldownRemainingMs === 0;

      if (canAutoTrade) {
        const lots =
          this.riskSettings.sizingMode === 'fixed'
            ? this.riskSettings.fixedLotSize
            : calcLotSizeFromRisk(
                this.executionMode === 'mt5_live' && this.mt5AccountBalance !== null
                  ? this.mt5AccountBalance
                  : this.balance,
                this.riskSettings.riskPerTradePct,
                slDist,
                cfg
              );

        const isSmcSignal = evalResult.strategy === 'smart_money_concepts';
        const smcCount = this.getSmcTradesAtOnce();
        const splitCfg = this.getThreeSplitConfig();
        const canSendLive = mt5Status && mt5Status.connected && mt5Status.accountMatched !== false;

        if (isSmcSignal && smcCount > 1) {
          if (this.executionMode !== 'mt5_live' || canSendLive) {
            const opened = this.openSplitOrders({
              symbol: sym,
              side: evalResult.side,
              totalLotSize: lots,
              entryPrice: entry,
              stopLoss: sl,
              tpDistance: tpDist,
              strategy: evalResult.strategy,
              strategyLabel: evalResult.strategyLabel,
              count: smcCount,
              mode: this.riskSettings.smcLotMode === 'split_total' ? 'split_total' : 'repeat_each',
              tpMultipliers: [0.5, 0.9, 1.35, 1.9],
            });
            if (opened > 0) signal.status = 'executed';
          }
        } else if (splitCfg.enabled) {
          if (this.executionMode !== 'mt5_live' || canSendLive) {
            const opened = this.openThreeSplitOrders({
              symbol: sym,
              side: evalResult.side,
              totalLotSize: lots,
              entryPrice: entry,
              stopLoss: sl,
              tpDistance: tpDist,
              strategy: evalResult.strategy,
              strategyLabel: evalResult.strategyLabel,
            });
            if (opened > 0) signal.status = 'executed';
          }
        } else if (this.executionMode === 'mt5_live') {
          if (mt5Status && mt5Status.connected && mt5Status.accountMatched !== false) {
            try {
              this.enqueueLiveMt5Order({
                symbol: sym,
                side: evalResult.side,
                lotSize: lots,
                stopLoss: sl,
                takeProfit: tp,
                strategyLabel: evalResult.strategyLabel,
              });
              signal.status = 'executed';
            } catch (err) {
              this.lastActionText = err instanceof Error ? err.message : 'Unable to queue MT5 order';
            }
          }
        } else {
          this.openPositionInternal({
            symbol: sym,
            side: evalResult.side,
            lotSize: lots,
            stopLoss: sl,
            takeProfit: tp,
            strategy: evalResult.strategy,
            strategyLabel: evalResult.strategyLabel,
          });
          signal.status = 'executed';
        }
      } else if (isRunningActive) {
        if (brokerLimitCooldown) {
          this.lastActionText = 'Broker position limit hit — cooling down 30s before retrying';
        } else if (activeCount >= this.riskSettings.maxConcurrentTrades) {
          this.lastActionText = `Max open trades reached (${activeCount}/${this.riskSettings.maxConcurrentTrades}) — monitoring`;
        } else if (hasConflict) {
          this.lastActionText = `${sym}: Active ${this.riskSettings.allowHedging ? evalResult.side : ''} position open — managing`;
        } else if (spreadRatio > this.riskSettings.maxSpreadMultiplier) {
          this.lastActionText = `${sym}: Waiting for tighter spread (${spreadRatio.toFixed(1)}x > ${this.riskSettings.maxSpreadMultiplier}x)`;
        } else if (evalResult.confidence < this.riskSettings.minConfidence) {
          this.lastActionText = `${sym}: Setup ${evalResult.confidence}% below min confidence ${this.riskSettings.minConfidence}%`;
        } else if (cooldownRemainingMs > 0) {
          this.lastActionText = `${sym}: Cooling down ${Math.ceil(cooldownRemainingMs / 1000)}s before next entry`;
        }
      }
    }
  }

  private getThreeSplitConfig(): ThreeSplitConfig {
    const raw = this.riskSettings.threeSplitOrders;
    if (!raw) {
      return { ...DEFAULT_THREE_SPLIT, tpMultipliers: [...DEFAULT_THREE_SPLIT.tpMultipliers] };
    }
    const mults = Array.isArray(raw.tpMultipliers) && raw.tpMultipliers.length === 3
      ? ([
          Math.max(0.1, Math.min(20, Number(raw.tpMultipliers[0]) || 0.6)),
          Math.max(0.1, Math.min(20, Number(raw.tpMultipliers[1]) || 1.0)),
          Math.max(0.1, Math.min(20, Number(raw.tpMultipliers[2]) || 1.6)),
        ] as [number, number, number])
      : ([...DEFAULT_THREE_SPLIT.tpMultipliers] as [number, number, number]);
    return {
      enabled: Boolean(raw.enabled),
      mode: raw.mode === 'repeat_each' ? 'repeat_each' : 'split_total',
      tpMultipliers: mults,
    };
  }

  private getSmcTradesAtOnce(): number {
    const raw = this.riskSettings.smcTradesAtOnce;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(1, Math.min(10, Math.round(raw)));
    }
    return DEFAULT_SMC_TRADES_AT_ONCE;
  }

  public openSplitOrders(params: {
    symbol: string;
    side: OrderSide;
    totalLotSize: number;
    entryPrice: number;
    stopLoss: number;
    tpDistance: number;
    strategy: StrategyId;
    strategyLabel: string;
    count: number;
    mode: ThreeSplitMode;
    tpMultipliers: number[];
    skipStops?: boolean;
  }): number {
    const state = this.symbols.get(params.symbol);
    if (!state) return 0;

    const count = Math.max(1, Math.min(10, Math.round(params.count)));
    const cleanTotal = Math.max(0.001, Math.min(500, Math.round(params.totalLotSize * 1000) / 1000));
    const legLots: number[] = [];

    if (params.mode === 'repeat_each') {
      for (let i = 0; i < count; i++) legLots.push(cleanTotal);
    } else {
      const base = Math.max(0.001, Math.floor((cleanTotal / count) * 1000) / 1000);
      let assigned = 0;
      for (let i = 0; i < count - 1; i++) {
        legLots.push(base);
        assigned += base;
      }
      legLots.push(Math.max(0.001, Math.round((cleanTotal - assigned) * 1000) / 1000));
    }

    let opened = 0;
    for (let i = 0; i < count; i++) {
      if (this.countActiveTrades() >= this.riskSettings.maxConcurrentTrades) {
        if (opened === 0) {
          this.lastActionText = `${count}-Split ${params.side} skipped — max open trades (${this.riskSettings.maxConcurrentTrades}) reached`;
        }
        break;
      }
      const mult =
        params.tpMultipliers[i] ??
        (count > 1 ? 0.5 + (i / (count - 1)) * 1.4 : 1.0);
      const legTp = params.skipStops
        ? 0
        : roundPrice(
            params.side === 'BUY'
              ? params.entryPrice + params.tpDistance * mult
              : params.entryPrice - params.tpDistance * mult,
            state.config
          );
      const legLabel = `${params.strategyLabel} (${i + 1}/${count})`;
      try {
        if (this.executionMode === 'mt5_live') {
          this.enqueueLiveMt5Order({
            symbol: params.symbol,
            side: params.side,
            lotSize: legLots[i],
            stopLoss: params.skipStops ? 0 : params.stopLoss,
            takeProfit: legTp,
            strategyLabel: legLabel,
            skipStops: params.skipStops,
          });
        } else {
          this.openPositionInternal({
            symbol: params.symbol,
            side: params.side,
            lotSize: legLots[i],
            stopLoss: params.skipStops ? 0 : params.stopLoss,
            takeProfit: legTp,
            strategy: params.strategy,
            strategyLabel: legLabel,
            skipStops: params.skipStops,
          });
        }
        opened++;
      } catch (err) {
        this.lastActionText = err instanceof Error ? err.message : `${count}-Split leg ${i + 1}/${count} failed`;
        break;
      }
    }

    if (opened > 0) {
      this.lastActionText = `${count}-Split ${params.side} ${params.symbol}: opened ${opened}/${count} legs (${legLots.slice(0, opened).map((l) => l.toFixed(2)).join(' + ')} lots)`;
      this.persistState();
    }
    return opened;
  }

  public openThreeSplitOrders(params: {
    symbol: string;
    side: OrderSide;
    totalLotSize: number;
    entryPrice: number;
    stopLoss: number;
    tpDistance: number;
    strategy: StrategyId;
    strategyLabel: string;
    skipStops?: boolean;
  }): number {
    const splitCfg = this.getThreeSplitConfig();
    return this.openSplitOrders({
      ...params,
      count: 3,
      mode: splitCfg.mode,
      tpMultipliers: splitCfg.tpMultipliers,
    });
  }

  private normalizeSymbolKey(raw: string): string {
    const clean = raw.trim().toUpperCase();
    if (this.symbolSuffix) {
      const suf = this.symbolSuffix.toUpperCase();
      if (clean.endsWith(suf) && clean.length > suf.length) {
        return clean.slice(0, -suf.length);
      }
    }
    return clean.split('.')[0];
  }

  private isBotManagedPosition(pos: OpenPosition): boolean {
    if (pos.executionMode !== this.executionMode) return false;
    if (this.executionMode === 'mt5_live' && pos.mt5Ticket !== null && this.mt5ManualTickets.has(pos.mt5Ticket)) {
      return false;
    }
    return true;
  }

  private countActiveTrades(): number {
    if (this.executionMode !== 'mt5_live') {
      return this.positions.filter((p) => p.executionMode === 'paper').length;
    }
    const now = Date.now();
    const liveTracked = this.positions.filter((p) => this.isBotManagedPosition(p));
    const trackedIds = new Set(liveTracked.map((p) => p.id));
    const unlinkedPending = this.mt5Commands.filter(
      (c) =>
        c.type === 'OPEN' &&
        (c.status === 'queued' || c.status === 'dispatched') &&
        now - c.createdAt < 35_000 &&
        (!c.positionId || !trackedIds.has(c.positionId))
    ).length;
    const freshReported =
      this.mt5ReportedPositionsAt !== null &&
      now - this.mt5ReportedPositionsAt < 25_000 &&
      this.mt5ReportedOpenCount !== null
        ? this.mt5ReportedOpenCount
        : 0;
    return Math.max(liveTracked.length, freshReported) + unlinkedPending;
  }

  private hasActiveSymbolConflict(symbol: string, side: OrderSide): boolean {
    const targetKey = this.normalizeSymbolKey(symbol);
    const now = Date.now();
    const relevant = this.positions.filter((p) => this.isBotManagedPosition(p));
    const posConflict = this.riskSettings.allowHedging
      ? relevant.some((p) => this.normalizeSymbolKey(p.symbol) === targetKey && p.side === side)
      : relevant.some((p) => this.normalizeSymbolKey(p.symbol) === targetKey);
    if (posConflict) return true;

    if (this.executionMode === 'mt5_live') {
      return this.mt5Commands.some((c) => {
        if (c.type !== 'OPEN') return false;
        if (c.status !== 'queued' && c.status !== 'dispatched') return false;
        if (now - c.createdAt >= 35_000) return false;
        if (this.normalizeSymbolKey(c.symbol) !== targetKey) return false;
        return this.riskSettings.allowHedging ? c.side === side : true;
      });
    }
    return false;
  }

  private getLadderConfig(): AutopilotLadderConfig {
    return {
      ...DEFAULT_AUTOPILOT_LADDER,
      ...(this.riskSettings.autopilotLadder || {}),
    };
  }

  private resetLadderState(lastBasketClosedAt = 0): void {
    this.ladderState = {
      symbol: null,
      direction: null,
      groupIndex: 0,
      tradesInGroup: 0,
      lastGroupAnchorPrice: null,
      lastTradeOpenedAt: 0,
      lastBasketClosedAt,
    };
  }

  private computeLadderLot(cfg: AutopilotLadderConfig, groupIndex: number): number {
    const raw = cfg.group0Lot + groupIndex * cfg.lotIncrementPerGroup;
    return Math.max(0.001, Math.min(500, Math.round(raw * 1000) / 1000));
  }

  private computeLadderBasketTargetUsd(cfg: AutopilotLadderConfig): number {
    if (cfg.basketExitMode === 'percent_equity') {
      const equity =
        this.executionMode === 'mt5_live' && this.mt5AccountEquity !== null
          ? this.mt5AccountEquity
          : this.computeEquity();
      return Math.max(0.01, Math.round(((equity * cfg.basketExitValue) / 100) * 100) / 100);
    }
    return Math.max(0.01, Math.round(cfg.basketExitValue * 100) / 100);
  }

  private getAutopilotBasketStatus(): AutopilotBasketStatus | null {
    if (this.riskSettings.activeStrategy !== 'autopilot_ladder') return null;
    const cfg = this.getLadderConfig();
    const managed = this.positions.filter((p) => this.isBotManagedPosition(p));
    const basketPnl = Math.round(managed.reduce((sum, p) => sum + p.unrealizedPnl, 0) * 100) / 100;
    const basketTargetUsd = this.computeLadderBasketTargetUsd(cfg);
    const now = Date.now();
    const activeSym = this.ladderState.symbol || this.riskSettings.watchedSymbols[0] || null;
    const symState = activeSym ? this.symbols.get(activeSym) : undefined;
    const liveQuote = symState ? this.findBrokerQuote(symState.config) : null;
    const point = liveQuote && liveQuote.point > 0 ? liveQuote.point : symState?.config.pointValue ?? 0.0001;
    const digits = liveQuote && liveQuote.digits >= 0 ? liveQuote.digits : symState?.config.digits ?? 5;
    const distPrice = cfg.groupDistancePoints * point;
    const factor = Math.pow(10, Math.min(8, Math.max(0, digits)));
    const nextGroupTriggerPrice =
      this.ladderState.lastGroupAnchorPrice !== null && this.ladderState.direction !== null
        ? Math.round(
            (this.ladderState.direction === 'BUY'
              ? this.ladderState.lastGroupAnchorPrice - distPrice
              : this.ladderState.lastGroupAnchorPrice + distPrice) * factor
          ) / factor
        : null;

    let phase: AutopilotBasketStatus['phase'] = 'idle';
    let cooldownRemainingSec = 0;
    if (managed.length === 0) {
      const elapsed = now - this.ladderState.lastBasketClosedAt;
      const waitMs = cfg.freshGroupCooldownSec * 1000;
      if (this.ladderState.lastBasketClosedAt > 0 && elapsed < waitMs) {
        phase = 'cooldown';
        cooldownRemainingSec = Math.ceil((waitMs - elapsed) / 1000);
      } else {
        phase = 'idle';
      }
    } else if (this.ladderState.tradesInGroup < cfg.tradesPerGroup) {
      phase = 'filling_group';
      const elapsed = now - this.ladderState.lastTradeOpenedAt;
      const waitMs = cfg.tradeIntervalSec * 1000;
      if (elapsed < waitMs) {
        cooldownRemainingSec = Math.ceil((waitMs - elapsed) / 1000);
      }
    } else {
      phase = 'waiting_distance';
    }

    return {
      symbol: this.ladderState.symbol || activeSym,
      direction: this.ladderState.direction,
      groupIndex: this.ladderState.groupIndex,
      tradesInGroup: this.ladderState.tradesInGroup,
      tradesPerGroup: cfg.tradesPerGroup,
      totalBasketTrades: managed.length,
      currentLot: this.computeLadderLot(cfg, this.ladderState.groupIndex),
      basketPnl,
      basketTargetUsd,
      lastGroupAnchorPrice: this.ladderState.lastGroupAnchorPrice,
      nextGroupTriggerPrice,
      phase,
      cooldownRemainingSec,
    };
  }

  private runAutopilotLadderScheduler(
    now: number,
    isRunningActive: boolean,
    mt5Status: Mt5BridgeStatus | null
  ): void {
    const cfg = this.getLadderConfig();
    const managed = this.positions.filter((p) => this.isBotManagedPosition(p));
    const preferredSymbol =
      (managed.length > 0 && this.ladderState.symbol ? this.ladderState.symbol : this.riskSettings.watchedSymbols[0]) ||
      Array.from(this.symbols.keys())[0];
    const state = preferredSymbol ? this.symbols.get(preferredSymbol) : undefined;
    if (!state) return;

    const sym = state.config.symbol;
    const tfCandles = state.candles[cfg.signalTimeframe] || state.candles['1m'];
    const liveQuote = this.findBrokerQuote(state.config);
    const useLiveQuote = Boolean(liveQuote && liveQuote.bid > 0 && liveQuote.ask > 0);
    const ask = useLiveQuote ? liveQuote!.ask : state.ask;
    const bid = useLiveQuote ? liveQuote!.bid : state.bid;
    const point = useLiveQuote && liveQuote!.point > 0 ? liveQuote!.point : state.config.pointValue;
    const distPrice = cfg.groupDistancePoints * point;

    // Emit raw-price direction status periodically for signals feed
    if (now - state.lastSignalAt >= 12_000) {
      const dir = evaluateRawPriceDirection(tfCandles, cfg.rawPriceWindow);
      if (dir) {
        this.signals.unshift({
          id: `SIG-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          symbol: sym,
          side: dir.side,
          strategy: 'autopilot_ladder',
          strategyLabel: `Autopilot v5 · G${this.ladderState.groupIndex}`,
          confidence: 80,
          triggerPrice: dir.side === 'BUY' ? ask : bid,
          stopLoss: 0,
          takeProfit: 0,
          riskReward: 0,
          patternName: null,
          reason: `Raw price ${dir.side === 'BUY' ? '>' : '<'} ${dir.windowUsed} bars ago on ${cfg.signalTimeframe} (no indicators)`,
          rsi14: Math.round(state.indicators1m.rsi14 * 10) / 10,
          volumeRatio: 1,
          spreadPoints: state.spreadPoints,
          timestamp: now,
          status: 'active',
        });
        if (this.signals.length > 40) this.signals.pop();
        state.lastSignalAt = now;
      }
    }

    if (!isRunningActive) return;
    if (this.executionMode === 'mt5_live' && (!mt5Status || !mt5Status.connected || mt5Status.accountMatched === false)) {
      return;
    }

    const activeCount = this.countActiveTrades();
    const canOpenMore = activeCount < this.riskSettings.maxConcurrentTrades;

    const executeLadderEntry = (side: OrderSide, groupIdx: number, tradeNumInGroup: number, entryPrice: number) => {
      const lotSize = this.computeLadderLot(cfg, groupIdx);
      const label = `Autopilot v5 G${groupIdx} #${tradeNumInGroup}/${cfg.tradesPerGroup}`;
      if (this.executionMode === 'mt5_live') {
        this.enqueueLiveMt5Order({
          symbol: sym,
          side,
          lotSize,
          strategyLabel: label,
          skipStops: true,
        });
      } else {
        this.openPositionInternal({
          symbol: sym,
          side,
          lotSize,
          strategy: 'autopilot_ladder',
          strategyLabel: label,
          skipStops: true,
        });
      }
      this.ladderState.symbol = sym;
      this.ladderState.direction = side;
      this.ladderState.groupIndex = groupIdx;
      this.ladderState.tradesInGroup = tradeNumInGroup;
      if (tradeNumInGroup === 1) {
        this.ladderState.lastGroupAnchorPrice = entryPrice;
      }
      this.ladderState.lastTradeOpenedAt = now;
      this.lastActionText = `Autopilot G${groupIdx} #${tradeNumInGroup}/${cfg.tradesPerGroup} ${side} ${lotSize.toFixed(2)} ${sym} @ ${entryPrice}`;
      this.persistState();
    };

    // Case 1: Fresh basket (no open bot trades)
    if (managed.length === 0) {
      const cooldownWaitMs = cfg.freshGroupCooldownSec * 1000;
      if (this.ladderState.lastBasketClosedAt > 0 && now - this.ladderState.lastBasketClosedAt < cooldownWaitMs) {
        const rem = Math.ceil((cooldownWaitMs - (now - this.ladderState.lastBasketClosedAt)) / 1000);
        this.lastActionText = `Autopilot Ladder: Fresh group cooldown ${rem}s`;
        return;
      }
      if (!canOpenMore) {
        this.lastActionText = `Autopilot Ladder: Max open trades (${activeCount}/${this.riskSettings.maxConcurrentTrades}) reached — raise Max Trades`;
        return;
      }
      const dir = evaluateRawPriceDirection(tfCandles, cfg.rawPriceWindow);
      if (!dir) {
        this.lastActionText = `Autopilot Ladder: Waiting for raw price movement on ${cfg.signalTimeframe}`;
        return;
      }
      try {
        executeLadderEntry(dir.side, 0, 1, dir.side === 'BUY' ? ask : bid);
      } catch (err) {
        this.lastActionText = err instanceof Error ? err.message : 'Unable to open Autopilot G0 trade';
      }
      return;
    }

    // Re-sync ladder state if positions exist after restart/hydration
    if (!this.ladderState.direction || !this.ladderState.symbol) {
      const oldest = managed[managed.length - 1];
      this.ladderState.symbol = oldest.symbol;
      this.ladderState.direction = oldest.side;
      this.ladderState.groupIndex = Math.floor((managed.length - 1) / cfg.tradesPerGroup);
      this.ladderState.tradesInGroup = ((managed.length - 1) % cfg.tradesPerGroup) + 1;
      this.ladderState.lastGroupAnchorPrice = managed[0].entryPrice;
      this.ladderState.lastTradeOpenedAt = managed[0].openedAt;
    }

    const dir = this.ladderState.direction;
    const entryPrice = dir === 'BUY' ? ask : bid;

    // Case 2: Filling current group (staggered wait between EACH single trade inside group)
    if (this.ladderState.tradesInGroup < cfg.tradesPerGroup) {
      const waitMs = cfg.tradeIntervalSec * 1000;
      const elapsed = now - this.ladderState.lastTradeOpenedAt;
      if (elapsed < waitMs) {
        const rem = Math.ceil((waitMs - elapsed) / 1000);
        this.lastActionText = `Autopilot G${this.ladderState.groupIndex} (${this.ladderState.tradesInGroup}/${cfg.tradesPerGroup}) — next trade in ${rem}s`;
        return;
      }
      if (!canOpenMore) {
        this.lastActionText = `Autopilot G${this.ladderState.groupIndex}: Max trades (${activeCount}/${this.riskSettings.maxConcurrentTrades}) reached — raise Max Trades for full group`;
        return;
      }
      try {
        executeLadderEntry(dir, this.ladderState.groupIndex, this.ladderState.tradesInGroup + 1, entryPrice);
      } catch (err) {
        this.lastActionText = err instanceof Error ? err.message : 'Unable to add Autopilot group trade';
      }
      return;
    }

    // Case 3: Current group full — wait for adverse distance (points) before opening next group
    const anchor = this.ladderState.lastGroupAnchorPrice ?? entryPrice;
    const movedAdverse = dir === 'BUY' ? entryPrice <= anchor - distPrice : entryPrice >= anchor + distPrice;
    if (movedAdverse) {
      if (!canOpenMore) {
        this.lastActionText = `Autopilot G${this.ladderState.groupIndex + 1} ready — Max trades (${activeCount}/${this.riskSettings.maxConcurrentTrades}) reached`;
        return;
      }
      try {
        executeLadderEntry(dir, this.ladderState.groupIndex + 1, 1, entryPrice);
      } catch (err) {
        this.lastActionText = err instanceof Error ? err.message : 'Unable to open next Autopilot group';
      }
    } else {
      const triggerPx = dir === 'BUY' ? anchor - distPrice : anchor + distPrice;
      const basketPnl = managed.reduce((sum, p) => sum + p.unrealizedPnl, 0);
      const targetUsd = this.computeLadderBasketTargetUsd(cfg);
      const factor = Math.pow(10, Math.min(6, state.config.digits));
      const shownTrigger = Math.round(triggerPx * factor) / factor;
      this.lastActionText = `Autopilot G${this.ladderState.groupIndex} full — Basket ${basketPnl >= 0 ? '+' : ''}$${basketPnl.toFixed(2)}/$${targetUsd.toFixed(2)}, G${this.ladderState.groupIndex + 1} @ ${shownTrigger}`;
    }
  }

  public enqueueLiveMt5Order(params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategyLabel?: string;
    skipStops?: boolean;
  }): Mt5OrderCommand {
    const state = this.symbols.get(params.symbol);
    if (!state) throw new Error(`Unsupported symbol: ${params.symbol}`);

    const mt5Status = this.getMt5Status();
    if (!mt5Status.connected) {
      throw new Error('MT5 EA is not connected yet. Attach VortexDesk_Bridge.mq5 in MT5 to send live orders.');
    }
    if (mt5Status.accountMatched === false) {
      throw new Error(mt5Status.accountMismatchMessage || 'Connected MT5 account does not match your linked login/server.');
    }

    const activeCount = this.countActiveTrades();
    if (activeCount >= this.riskSettings.maxConcurrentTrades) {
      throw new Error(
        `Max open trades limit reached (${activeCount}/${this.riskSettings.maxConcurrentTrades}). Close a trade or raise Max Open Trades in Bot Config.`
      );
    }

    const cfg = state.config;
    const brokerSym = this.formatBrokerSymbol(cfg);
    const liveQuote = this.findBrokerQuote(cfg);

    if (liveQuote && liveQuote.tradeMode === 0) {
      throw new Error(`Broker reports trading is disabled for ${brokerSym}.`);
    }

    const useLiveQuote = Boolean(liveQuote && liveQuote.bid > 0 && liveQuote.ask > 0);
    const entry = useLiveQuote
      ? params.side === 'BUY'
        ? liveQuote!.ask
        : liveQuote!.bid
      : params.side === 'BUY'
        ? state.ask
        : state.bid;
    const digits = useLiveQuote ? Math.max(0, Math.min(8, liveQuote!.digits)) : cfg.digits;
    const point = useLiveQuote && liveQuote!.point > 0 ? liveQuote!.point : cfg.pointValue;
    const factor = Math.pow(10, digits);
    const roundToDigits = (val: number) => Math.round(val * factor) / factor;

    const safe = this.computeSafeStopDistances(
      cfg,
      state,
      entry,
      this.riskSettings.slAtrMultiplier,
      this.riskSettings.tpAtrMultiplier,
      useLiveQuote ? liveQuote! : undefined
    );

    let stopLoss = 0;
    let takeProfit = 0;
    let slDistance = roundToDigits(safe.slDist);
    let tpDistance = roundToDigits(safe.tpDist);

    if (params.skipStops) {
      stopLoss = 0;
      takeProfit = 0;
      slDistance = 0;
      tpDistance = 0;
    } else if (useLiveQuote) {
      // Anchor strictly to the broker's real live Bid/Ask & directional rounding
      const floorDist = safe.minBrokerFloor;
      let rawSl =
        params.stopLoss && Number.isFinite(params.stopLoss) && params.stopLoss > 0
          ? params.stopLoss
          : params.side === 'BUY'
            ? liveQuote!.bid - safe.slDist
            : liveQuote!.ask + safe.slDist;
      let rawTp =
        params.takeProfit && Number.isFinite(params.takeProfit) && params.takeProfit > 0
          ? params.takeProfit
          : params.side === 'BUY'
            ? liveQuote!.ask + safe.tpDist
            : liveQuote!.bid - safe.tpDist;

      if (params.side === 'BUY') {
        if (rawSl > liveQuote!.bid - floorDist) rawSl = liveQuote!.bid - safe.slDist;
        if (rawTp < liveQuote!.ask + floorDist) rawTp = liveQuote!.ask + safe.tpDist;
        stopLoss = Math.floor(rawSl * factor) / factor;
        takeProfit = Math.ceil(rawTp * factor) / factor;
      } else {
        if (rawSl < liveQuote!.ask + floorDist) rawSl = liveQuote!.ask + safe.slDist;
        if (rawTp > liveQuote!.bid - floorDist) rawTp = liveQuote!.bid - safe.tpDist;
        stopLoss = Math.ceil(rawSl * factor) / factor;
        takeProfit = Math.floor(rawTp * factor) / factor;
      }
      if (stopLoss <= 0) stopLoss = 0;
      if (takeProfit <= 0) takeProfit = 0;
      slDistance = roundToDigits(Math.max(floorDist, Math.abs(entry - stopLoss)));
      tpDistance = roundToDigits(Math.max(floorDist, Math.abs(takeProfit - entry)));
    } else {
      // No live broker quote synced yet for this symbol:
      // Send stopLoss=0 & takeProfit=0 so older EAs never blast stale simulated prices
      // into a real MT5 market, while v2.50 anchors slDistance/tpDistance to live ticks.
      stopLoss = 0;
      takeProfit = 0;
      slDistance = roundToDigits(Math.max(safe.minBrokerFloor, safe.slDist));
      tpDistance = roundToDigits(Math.max(safe.minBrokerFloor, safe.tpDist));
    }

    let cleanLots = Math.max(0.001, Math.min(500, Math.round(params.lotSize * 1000) / 1000));
    if (useLiveQuote) {
      const vmin = liveQuote!.volMin > 0 ? liveQuote!.volMin : 0.01;
      const vmax = liveQuote!.volMax > 0 ? liveQuote!.volMax : 500;
      const vstep = liveQuote!.volStep > 0 ? liveQuote!.volStep : 0.01;
      cleanLots = Math.floor(cleanLots / vstep + 0.000001) * vstep;
      cleanLots = Math.min(vmax, Math.max(vmin, cleanLots));
      const vDigits = vstep >= 1 ? 0 : vstep >= 0.1 ? 1 : vstep >= 0.01 ? 2 : 3;
      cleanLots = Number(cleanLots.toFixed(vDigits));
    }
    if (!params.skipStops && point > 0 && slDistance < point * 10) {
      slDistance = roundToDigits(point * 25);
    }

    const now = Date.now();
    const position: OpenPosition = {
      id: `POS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      mt5Ticket: null,
      symbol: cfg.symbol,
      side: params.side,
      lotSize: cleanLots,
      entryPrice: useLiveQuote ? roundToDigits(entry) : entry,
      currentPrice: useLiveQuote ? roundToDigits(entry) : entry,
      stopLoss,
      takeProfit,
      initialRiskUsd: Math.round(slDistance * cleanLots * cfg.contractSize * 100) / 100,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
      strategy: this.riskSettings.activeStrategy,
      strategyLabel: params.strategyLabel || 'Live MT5 Order',
      openedAt: now,
      executionMode: 'mt5_live',
      executionLatencyMs: this.mt5PingMs ?? 20,
      trailingActive: false,
      breakEvenMoved: false,
      peakPnl: 0,
    };

    const cmd: Mt5OrderCommand = {
      id: `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      type: 'OPEN',
      symbol: brokerSym,
      side: params.side,
      lotSize: cleanLots,
      price: useLiveQuote ? roundToDigits(entry) : entry,
      stopLoss,
      takeProfit,
      slDistance,
      tpDistance,
      positionId: position.id,
      strategy: params.strategyLabel || 'Live MT5 Order',
      createdAt: now,
      status: 'queued',
    };
    this.positions.unshift(position);
    this.mt5Commands.unshift(cmd);
    if (this.mt5Commands.length > 100) this.mt5Commands.pop();
    state.lastTradeAt = now;
    this.lastActionText = `Queued MT5 ${cmd.side} ${cmd.lotSize?.toFixed(2)} ${cmd.symbol}`;
    this.lastActionLatencyMs = this.mt5PingMs ?? 20;
    this.persistState();
    this.emit('trade_open', position);
    this.emit('alert', {
      id: `ALT-${now}`,
      severity: 'success',
      title: `Queued MT5 ${cmd.side} ${cmd.symbol}`,
      message: `${cmd.lotSize?.toFixed(2)} lots dispatched (${this.countActiveTrades()}/${this.riskSettings.maxConcurrentTrades} active) to ${mt5Status.brokerServer || mt5Status.selectedBrokerName}.`,
      timestamp: now,
    });
    return cmd;
  }

  private findBrokerQuote(cfg: InstrumentConfig): BrokerQuoteSnapshot | null {
    const now = Date.now();
    const maxAgeMs = 5 * 60_000;
    const candidates = new Set<string>();
    const push = (s: string) => {
      const k = s.trim().toLowerCase();
      if (k) candidates.add(k);
    };
    push(this.formatBrokerSymbol(cfg));
    push(cfg.mt5Symbol);
    push(cfg.symbol);
    const dotBase = cfg.mt5Symbol.split('.')[0];
    push(dotBase);
    if (this.symbolSuffix) push(`${dotBase}${this.symbolSuffix}`);
    if (cfg.symbol === 'NAS100' || dotBase === 'USTEC') {
      ['USTEC', 'NAS100', 'US100', 'NDX100', 'USTEC_x100'].forEach(push);
    } else if (cfg.symbol === 'SPY') {
      ['SPY', 'SPY.US', 'US500', 'SPX500', 'SP500'].forEach(push);
    } else if (cfg.symbol === 'QQQ') {
      ['QQQ', 'QQQ.US', 'NAS100', 'USTEC', 'US100'].forEach(push);
    } else if (cfg.symbol === 'XAUUSD') {
      ['XAUUSD', 'GOLD', 'XAUUSDm'].forEach(push);
    } else if (cfg.symbol === 'V75') {
      ['Volatility 75 Index', 'R_75', 'V75'].forEach(push);
    } else if (cfg.symbol === 'V100') {
      ['Volatility 100 Index', 'R_100', 'V100'].forEach(push);
    }
    for (const key of candidates) {
      const q = this.brokerQuotes.get(key);
      if (q && now - q.updatedAt <= maxAgeMs) return q;
    }
    return null;
  }

  /**
   * Computes generous broker-safe SL/TP distances so stops pass MT5 StopsLevel,
   * FreezeLevel, spread, and tick-movement checks across Forex, Metals, Indices,
   * Crypto, Stocks, and Synthetics. Uses real broker quote specs when synced.
   */
  private computeSafeStopDistances(
    cfg: InstrumentConfig,
    state: SymbolRuntimeState,
    entry: number,
    slAtrMult: number,
    tpAtrMult: number,
    liveQuote?: BrokerQuoteSnapshot
  ): { slDist: number; tpDist: number; minBrokerFloor: number } {
    const point = liveQuote && liveQuote.point > 0 ? liveQuote.point : cfg.pointValue;
    const brokerSpread =
      liveQuote && liveQuote.ask > liveQuote.bid ? liveQuote.ask - liveQuote.bid : point * Math.max(state.spreadPoints, cfg.spreadPoints);
    const levelDist = liveQuote
      ? Math.max(liveQuote.stopsLevel || 0, liveQuote.freezeLevel || 0) * point
      : 0;
    const spreadFloor = brokerSpread * 3.5;
    const pctBase =
      cfg.category === 'Crypto'
        ? 0.004
        : cfg.category === 'Indices' || cfg.category === 'Commodities' || cfg.category === 'Synthetics'
          ? 0.0022
          : cfg.category === 'Stocks'
            ? 0.003
            : 0.0009;
    const pctFloor = entry * pctBase;
    const minBrokerFloor = Math.max(levelDist * 1.4 + brokerSpread * 2.5, spreadFloor, pctFloor, point * 30);
    const scaledAtr =
      liveQuote && state.lastPrice > 0
        ? state.indicators1m.atr14 * (entry / state.lastPrice)
        : state.indicators1m.atr14;
    const atr = Math.max(scaledAtr, minBrokerFloor * 0.7);
    const slDist = Math.max(atr * slAtrMult, minBrokerFloor * 1.3);
    const tpDist = Math.max(atr * tpAtrMult, slDist * 1.3, minBrokerFloor * 1.6);
    return { slDist, tpDist, minBrokerFloor };
  }

  public hasInstrument(symbol: string): boolean {
    return this.symbols.has(symbol.toUpperCase());
  }

  public getInstruments(): InstrumentConfig[] {
    return Array.from(this.symbols.values()).map((s) => s.config);
  }

  public addCustomInstrument(input: {
    symbol: string;
    name?: string;
    mt5Symbol?: string;
    category?: InstrumentConfig['category'];
    basePrice?: number;
    digits?: number;
  }): InstrumentConfig {
    const cleanSym = String(input.symbol || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9._-]/g, '')
      .slice(0, 14);
    if (!cleanSym || cleanSym.length < 2) {
      throw new Error('Symbol must be at least 2 characters (e.g. EURGBP, NZDUSD, XAGUSD).');
    }
    const existing = this.symbols.get(cleanSym);
    if (existing) {
      if (!this.riskSettings.watchedSymbols.includes(cleanSym)) {
        this.riskSettings.watchedSymbols = [...this.riskSettings.watchedSymbols, cleanSym];
      }
      return existing.config;
    }

    const isJpy = cleanSym.includes('JPY');
    const isFx = /^(EUR|GBP|USD|AUD|NZD|CAD|CHF|JPY){2}$/.test(cleanSym);
    const digits =
      typeof input.digits === 'number' && Number.isFinite(input.digits)
        ? Math.max(0, Math.min(5, Math.round(input.digits)))
        : isFx
          ? isJpy
            ? 3
            : 5
          : 2;
    const basePrice =
      typeof input.basePrice === 'number' && Number.isFinite(input.basePrice) && input.basePrice > 0
        ? input.basePrice
        : isFx
          ? isJpy
            ? 150.0
            : 1.1
          : 100.0;
    const pointValue = Math.pow(10, -digits);
    const cfg: InstrumentConfig = {
      symbol: cleanSym,
      name: (typeof input.name === 'string' && input.name.trim() ? input.name.trim() : `${cleanSym} Custom`).slice(0, 48),
      category: input.category || (isFx ? 'Forex' : 'Stocks'),
      basePrice,
      digits,
      pointValue,
      contractSize: isFx ? 100000 : 10,
      spreadPoints: isFx ? 10 : 12,
      volatility: isFx ? 0.00015 : 0.00045,
      avgVolume: 30000,
      mt5Symbol: (typeof input.mt5Symbol === 'string' && input.mt5Symbol.trim() ? input.mt5Symbol.trim() : cleanSym).slice(0, 32),
    };

    const now = Date.now();
    const candles1m: Candle[] = [];
    let price = cfg.basePrice;
    let drift = (Math.random() - 0.5) * cfg.volatility * 0.5;
    const num1m = 160;
    const startTs = Math.floor(now / 60_000) * 60_000 - num1m * 60_000;
    for (let i = 0; i < num1m; i++) {
      if (i % 14 === 0) drift = (Math.random() - 0.5) * cfg.volatility * 0.8;
      const open = price;
      const stepVol = cfg.volatility * (0.9 + Math.random() * 1.2);
      const close = Math.max(cfg.pointValue * 10, open * (1 + drift * 3.2 + gaussianRandom() * stepVol * 2));
      const high = Math.max(open, close) * (1 + Math.abs(gaussianRandom()) * stepVol * 1.4);
      const low = Math.max(cfg.pointValue * 5, Math.min(open, close) * (1 - Math.abs(gaussianRandom()) * stepVol * 1.4));
      candles1m.push({
        time: startTs + i * 60_000,
        open: roundPrice(open, cfg),
        high: roundPrice(high, cfg),
        low: roundPrice(low, cfg),
        close: roundPrice(close, cfg),
        volume: Math.round(cfg.avgVolume * (0.7 + Math.random() * 0.8)),
      });
      price = close;
    }
    const spreadPrice = cfg.spreadPoints * cfg.pointValue;
    this.symbols.set(cleanSym, {
      config: cfg,
      lastPrice: roundPrice(price, cfg),
      openDayPrice: candles1m[0].open,
      bid: roundPrice(price - spreadPrice / 2, cfg),
      ask: roundPrice(price + spreadPrice / 2, cfg),
      spreadPoints: cfg.spreadPoints,
      drift,
      driftAge: 0,
      candles: {
        '15s': this.buildDerivedTimeframe(candles1m, '15s', cfg, now),
        '1m': candles1m,
        '5m': this.aggregateCandles(candles1m, 5, TIMEFRAME_MS['5m']),
        '15m': this.aggregateCandles(candles1m, 15, TIMEFRAME_MS['15m']),
      },
      indicators1m: computeIndicators(candles1m),
      patterns1m: detectCandlestickPatterns(candles1m),
      lastSignalAt: 0,
      lastTradeAt: 0,
      cumulativeVolume: candles1m.reduce((acc, c) => acc + c.volume, 0),
    });

    if (!this.riskSettings.watchedSymbols.includes(cleanSym)) {
      this.riskSettings.watchedSymbols = [...this.riskSettings.watchedSymbols, cleanSym];
    }
    return cfg;
  }

  public openPositionInternal(params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategy?: StrategyId;
    strategyLabel?: string;
    skipStops?: boolean;
  }): OpenPosition {
    const startHr = performance.now();
    const state = this.symbols.get(params.symbol);
    if (!state) throw new Error(`Unsupported symbol: ${params.symbol}`);

    const cfg = state.config;
    const entry = params.side === 'BUY' ? state.ask : state.bid;
    const safe = this.computeSafeStopDistances(
      cfg,
      state,
      entry,
      this.riskSettings.slAtrMultiplier,
      this.riskSettings.tpAtrMultiplier
    );

    let stopLoss = 0;
    let takeProfit = 0;
    let initialRiskUsd = 0;
    if (!params.skipStops) {
      stopLoss =
        params.stopLoss && Number.isFinite(params.stopLoss) && params.stopLoss > 0
          ? roundPrice(params.stopLoss, cfg)
          : roundPrice(params.side === 'BUY' ? entry - safe.slDist : entry + safe.slDist, cfg);

      takeProfit =
        params.takeProfit && Number.isFinite(params.takeProfit) && params.takeProfit > 0
          ? roundPrice(params.takeProfit, cfg)
          : roundPrice(params.side === 'BUY' ? entry + safe.tpDist : entry - safe.tpDist, cfg);

      if (params.side === 'BUY') {
        if (stopLoss >= entry - safe.minBrokerFloor) stopLoss = roundPrice(entry - safe.slDist, cfg);
        if (takeProfit <= entry + safe.minBrokerFloor) takeProfit = roundPrice(entry + safe.tpDist, cfg);
      } else {
        if (stopLoss <= entry + safe.minBrokerFloor) stopLoss = roundPrice(entry + safe.slDist, cfg);
        if (takeProfit >= entry - safe.minBrokerFloor) takeProfit = roundPrice(entry - safe.tpDist, cfg);
      }

      const slDistance = Math.abs(entry - stopLoss);
      initialRiskUsd = Math.round(slDistance * params.lotSize * cfg.contractSize * 100) / 100;
    }
    const latencyMs = Math.max(1, Math.round((performance.now() - startHr) * 10 + 3 + Math.random() * 6));
    this.latencies.push(latencyMs);
    if (this.latencies.length > 60) this.latencies.shift();

    const strategyId = params.strategy ?? this.riskSettings.activeStrategy;
    const strategyLabel = params.strategyLabel ?? STRATEGY_MAP[strategyId]?.shortName ?? 'Manual';

    const position: OpenPosition = {
      id: `POS-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      mt5Ticket: this.executionMode === 'paper' ? this.nextPaperTicket++ : null,
      symbol: cfg.symbol,
      side: params.side,
      lotSize: Math.max(0.001, Math.min(500, Math.round(params.lotSize * 1000) / 1000)),
      entryPrice: entry,
      currentPrice: params.side === 'BUY' ? state.bid : state.ask,
      stopLoss,
      takeProfit,
      initialRiskUsd,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
      strategy: strategyId,
      strategyLabel,
      openedAt: Date.now(),
      executionMode: this.executionMode,
      executionLatencyMs: latencyMs,
      trailingActive: false,
      breakEvenMoved: false,
      peakPnl: 0,
    };

    this.positions.unshift(position);
    state.lastTradeAt = Date.now();
    this.persistState();

    if (this.executionMode === 'mt5_live') {
      const factor = Math.pow(10, cfg.digits);
      const cmd: Mt5OrderCommand = {
        id: `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        type: 'OPEN',
        symbol: this.formatBrokerSymbol(cfg),
        side: position.side,
        lotSize: position.lotSize,
        price: position.entryPrice,
        stopLoss: position.stopLoss,
        takeProfit: position.takeProfit,
        slDistance: Math.round(Math.max(safe.minBrokerFloor, Math.abs(position.entryPrice - position.stopLoss)) * factor) / factor,
        tpDistance: Math.round(Math.max(safe.minBrokerFloor, Math.abs(position.takeProfit - position.entryPrice)) * factor) / factor,
        positionId: position.id,
        strategy: strategyLabel,
        createdAt: Date.now(),
        status: 'queued',
      };
      this.mt5Commands.unshift(cmd);
      if (this.mt5Commands.length > 100) this.mt5Commands.pop();
    }

    this.lastActionText = `Opened ${position.side} ${position.lotSize.toFixed(2)} ${position.symbol} @ ${entry}`;
    this.lastActionLatencyMs = latencyMs;
    this.emit('trade_open', position);
    return position;
  }

  public closePositionInternal(positionId: string, reason: ClosedTrade['closeReason'] = 'MANUAL'): ClosedTrade | null {
    const idx = this.positions.findIndex((p) => p.id === positionId);
    if (idx === -1) return null;

    const pos = this.positions[idx];
    const state = this.symbols.get(pos.symbol);
    const exitPrice = state ? (pos.side === 'BUY' ? state.bid : state.ask) : pos.currentPrice;
    const realized = state ? calcPositionPnl(pos.side, pos.entryPrice, exitPrice, pos.lotSize, state.config) : pos.unrealizedPnl;
    const commission = Math.round(pos.lotSize * 4.5 * 100) / 100;
    const netPnl = Math.round((realized - commission) * 100) / 100;
    const closedAt = Date.now();

    const trade: ClosedTrade = {
      id: `TRD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      mt5Ticket: pos.mt5Ticket,
      symbol: pos.symbol,
      side: pos.side,
      lotSize: pos.lotSize,
      entryPrice: pos.entryPrice,
      exitPrice,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      realizedPnl: Math.round(realized * 100) / 100,
      commission,
      netPnl,
      returnPct: Math.round((netPnl / Math.max(this.balance, 1)) * 10000) / 100,
      closeReason: reason,
      strategy: pos.strategy,
      strategyLabel: pos.strategyLabel,
      openedAt: pos.openedAt,
      closedAt,
      durationSec: Math.max(1, Math.round((closedAt - pos.openedAt) / 1000)),
      executionMode: pos.executionMode,
      executionLatencyMs: pos.executionLatencyMs,
    };

    this.positions.splice(idx, 1);
    this.balance = Math.round((this.balance + netPnl) * 100) / 100;
    this.closedTrades.unshift(trade);
    if (this.closedTrades.length > 250) this.closedTrades.pop();

    this.equityCurve.push({ time: closedAt, equity: this.computeEquity(), balance: this.balance });
    if (this.equityCurve.length > 240) this.equityCurve.shift();

    if (pos.executionMode === 'mt5_live' && state) {
      this.mt5Commands.unshift({
        id: `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        type: 'CLOSE',
        symbol: this.formatBrokerSymbol(state.config),
        positionId: pos.id,
        mt5Ticket: pos.mt5Ticket,
        price: exitPrice,
        createdAt: closedAt,
        status: 'queued',
      });
    }

    if (netPnl < 0 && reason !== 'CIRCUIT_BREAKER') {
      this.consecutiveLosses += 1;
      if (this.consecutiveLosses > this.maxConsecutiveLossesHit) {
        this.maxConsecutiveLossesHit = this.consecutiveLosses;
      }
    } else if (netPnl >= 0) {
      this.consecutiveLosses = 0;
    }
    this.lastActionText = `Closed ${trade.side} ${trade.lotSize.toFixed(2)} ${trade.symbol} (${netPnl >= 0 ? '+' : ''}$${netPnl.toFixed(2)})`;
    this.lastActionLatencyMs = trade.executionLatencyMs;

    this.emit('trade_close', trade);
    this.persistState();
    return trade;
  }

  public flattenAll(reason: ClosedTrade['closeReason'] = 'MANUAL'): number {
    const ids = this.positions.map((p) => p.id);
    let closed = 0;
    for (const id of ids) {
      if (this.closePositionInternal(id, reason)) closed++;
    }
    return closed;
  }

  private enqueueMt5Modify(pos: OpenPosition): void {
    if (pos.executionMode !== 'mt5_live') return;
    const state = this.symbols.get(pos.symbol);
    if (!state) return;
    this.mt5Commands.unshift({
      id: `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      type: 'MODIFY',
      symbol: this.formatBrokerSymbol(state.config),
      positionId: pos.id,
      mt5Ticket: pos.mt5Ticket,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      createdAt: Date.now(),
      status: 'queued',
    });
  }

  public setBotRunning(running: boolean): AccountSnapshot {
    if (running) {
      if (this.circuitBreakerTripped) {
        this.circuitBreakerTripped = false;
        this.circuitBreakerReason = null;
        this.consecutiveLosses = 0;
      }
      this.botPaused = false;
      if (!this.botRunning) {
        this.sessionStartedAt = Date.now();
      }
      // Scan watched symbols immediately on the next tick
      for (const sym of this.riskSettings.watchedSymbols) {
        const st = this.symbols.get(sym);
        if (st) st.lastSignalAt = 0;
      }
    } else {
      this.botPaused = false;
    }
    this.botRunning = running;
    if (running && this.executionMode === 'mt5_live' && !this.getMt5Status().connected) {
      this.lastActionText = 'Waiting for MT5 EA heartbeat (attach EA or switch to Paper)';
    } else {
      this.lastActionText = running
        ? `Auto-scalping ${this.riskSettings.watchedSymbols.join(', ')}`
        : 'Bot stopped by user';
    }
    this.persistState();
    return this.computeAccountSnapshot();
  }

  public setBotPaused(paused: boolean): AccountSnapshot {
    if (!this.botRunning) {
      this.botPaused = false;
      return this.computeAccountSnapshot();
    }
    this.botPaused = paused;
    this.lastActionText = paused ? 'New entries paused (monitoring open trades)' : 'Bot resumed';
    this.persistState();
    return this.computeAccountSnapshot();
  }

  public resetSession(): BotSnapshot {
    this.flattenAll('MANUAL');
    this.balance = this.riskSettings.accountBalance;
    this.startingBalance = this.riskSettings.accountBalance;
    this.closedTrades = [];
    this.consecutiveLosses = 0;
    this.maxConsecutiveLossesHit = 0;
    this.lastCollectiveCycleAt = 0;
    this.lastLossWarningAt = 0;
    this.resetLadderState(0);
    this.mt5SessionStartBalance = this.mt5AccountBalance;
    this.botPaused = false;
    this.sessionStartedAt = Date.now();
    this.circuitBreakerTripped = false;
    this.circuitBreakerReason = null;
    this.lastActionText = 'Session reset and ready';
    this.equityCurve = [{ time: Date.now(), equity: this.balance, balance: this.balance }];
    this.persistState();
    return this.getSnapshot();
  }

  public updateRiskSettings(patch: Partial<RiskSettings>, persist = true): RiskSettings {
    const next = { ...this.riskSettings };
    if (typeof patch.accountBalance === 'number' && Number.isFinite(patch.accountBalance) && patch.accountBalance >= 1) {
      next.accountBalance = Math.min(100_000_000, patch.accountBalance);
    }
    if (typeof patch.riskPerTradePct === 'number' && Number.isFinite(patch.riskPerTradePct)) {
      next.riskPerTradePct = Math.max(0.01, Math.min(100, patch.riskPerTradePct));
    }
    if (typeof patch.fixedLotSize === 'number' && Number.isFinite(patch.fixedLotSize)) {
      next.fixedLotSize = Math.max(0.001, Math.min(500, patch.fixedLotSize));
    }
    if (patch.sizingMode === 'dynamic_risk' || patch.sizingMode === 'fixed') {
      next.sizingMode = patch.sizingMode;
    }
    if (typeof patch.slAtrMultiplier === 'number' && Number.isFinite(patch.slAtrMultiplier)) {
      next.slAtrMultiplier = Math.max(0.1, Math.min(50, patch.slAtrMultiplier));
    }
    if (typeof patch.tpAtrMultiplier === 'number' && Number.isFinite(patch.tpAtrMultiplier)) {
      next.tpAtrMultiplier = Math.max(0.1, Math.min(50, patch.tpAtrMultiplier));
    }
    if (typeof patch.trailingStopEnabled === 'boolean') next.trailingStopEnabled = patch.trailingStopEnabled;
    if (typeof patch.trailingActivationR === 'number' && Number.isFinite(patch.trailingActivationR)) {
      next.trailingActivationR = Math.max(0.05, Math.min(20, patch.trailingActivationR));
    }
    if (typeof patch.trailingStepAtr === 'number' && Number.isFinite(patch.trailingStepAtr)) {
      next.trailingStepAtr = Math.max(0.05, Math.min(20, patch.trailingStepAtr));
    }
    if (typeof patch.breakEvenEnabled === 'boolean') next.breakEvenEnabled = patch.breakEvenEnabled;
    if (typeof patch.breakEvenTriggerR === 'number' && Number.isFinite(patch.breakEvenTriggerR)) {
      next.breakEvenTriggerR = Math.max(0.05, Math.min(20, patch.breakEvenTriggerR));
    }
    if (typeof patch.maxConcurrentTrades === 'number' && Number.isFinite(patch.maxConcurrentTrades)) {
      next.maxConcurrentTrades = Math.max(1, Math.min(100, Math.round(patch.maxConcurrentTrades)));
    }
    if (typeof patch.lossGuardEnabled === 'boolean') next.lossGuardEnabled = patch.lossGuardEnabled;
    if (typeof patch.maxDailyLossUsd === 'number' && Number.isFinite(patch.maxDailyLossUsd)) {
      next.maxDailyLossUsd = Math.max(0, Math.min(10_000_000, Math.round(patch.maxDailyLossUsd * 100) / 100));
    }
    if (typeof patch.maxConsecutiveLosses === 'number' && Number.isFinite(patch.maxConsecutiveLosses)) {
      next.maxConsecutiveLosses = Math.max(0, Math.min(100, Math.round(patch.maxConsecutiveLosses)));
    }
    if (typeof patch.maxDrawdownPct === 'number' && Number.isFinite(patch.maxDrawdownPct)) {
      next.maxDrawdownPct = Math.max(0, Math.min(100, Math.round(patch.maxDrawdownPct * 10) / 10));
    }
    if (typeof patch.autoFlattenOnLossLimit === 'boolean') {
      next.autoFlattenOnLossLimit = patch.autoFlattenOnLossLimit;
    }
    if (typeof patch.dailyProfitTargetUsd === 'number' && Number.isFinite(patch.dailyProfitTargetUsd)) {
      next.dailyProfitTargetUsd = Math.max(0, Math.min(10_000_000, patch.dailyProfitTargetUsd));
    }
    if (typeof patch.maxSpreadMultiplier === 'number' && Number.isFinite(patch.maxSpreadMultiplier)) {
      next.maxSpreadMultiplier = Math.max(0.5, Math.min(50, patch.maxSpreadMultiplier));
    }
    if (typeof patch.minConfidence === 'number' && Number.isFinite(patch.minConfidence)) {
      next.minConfidence = Math.max(1, Math.min(100, Math.round(patch.minConfidence)));
    }
    if (typeof patch.cooldownSec === 'number' && Number.isFinite(patch.cooldownSec)) {
      next.cooldownSec = Math.max(0, Math.min(86_400, Math.round(patch.cooldownSec)));
    }
    if (patch.activeStrategy && STRATEGY_MAP[patch.activeStrategy]) {
      next.activeStrategy = patch.activeStrategy;
    }
    if (typeof patch.autoCloseOnReversal === 'boolean') next.autoCloseOnReversal = patch.autoCloseOnReversal;
    if (typeof patch.allowHedging === 'boolean') next.allowHedging = patch.allowHedging;
    if (typeof patch.quickProfitEnabled === 'boolean') next.quickProfitEnabled = patch.quickProfitEnabled;
    if (typeof patch.quickProfitUsd === 'number' && Number.isFinite(patch.quickProfitUsd)) {
      next.quickProfitUsd = Math.max(0.01, Math.min(1_000_000, Math.round(patch.quickProfitUsd * 100) / 100));
    }
    if (typeof patch.fastCycleEnabled === 'boolean') next.fastCycleEnabled = patch.fastCycleEnabled;
    if (typeof patch.collectiveProfitEnabled === 'boolean') {
      next.collectiveProfitEnabled = patch.collectiveProfitEnabled;
    }
    if (typeof patch.collectiveProfitTargetUsd === 'number' && Number.isFinite(patch.collectiveProfitTargetUsd)) {
      next.collectiveProfitTargetUsd = Math.max(0.1, Math.min(1_000_000, Math.round(patch.collectiveProfitTargetUsd * 100) / 100));
    }
    if (typeof patch.collectiveReopenOnClose === 'boolean') {
      next.collectiveReopenOnClose = patch.collectiveReopenOnClose;
    }
    if (patch.autopilotLadder && typeof patch.autopilotLadder === 'object') {
      const prev = this.riskSettings.autopilotLadder ?? DEFAULT_AUTOPILOT_LADDER;
      const incoming = patch.autopilotLadder;
      const validTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
      next.autopilotLadder = {
        rawPriceWindow:
          typeof incoming.rawPriceWindow === 'number' && Number.isFinite(incoming.rawPriceWindow)
            ? Math.max(1, Math.min(200, Math.round(incoming.rawPriceWindow)))
            : prev.rawPriceWindow,
        signalTimeframe:
          incoming.signalTimeframe && validTf.includes(incoming.signalTimeframe)
            ? incoming.signalTimeframe
            : prev.signalTimeframe,
        freshGroupCooldownSec:
          typeof incoming.freshGroupCooldownSec === 'number' && Number.isFinite(incoming.freshGroupCooldownSec)
            ? Math.max(0, Math.min(3600, Math.round(incoming.freshGroupCooldownSec)))
            : prev.freshGroupCooldownSec,
        tradeIntervalSec:
          typeof incoming.tradeIntervalSec === 'number' && Number.isFinite(incoming.tradeIntervalSec)
            ? Math.max(1, Math.min(3600, Math.round(incoming.tradeIntervalSec)))
            : prev.tradeIntervalSec,
        tradesPerGroup:
          typeof incoming.tradesPerGroup === 'number' && Number.isFinite(incoming.tradesPerGroup)
            ? Math.max(1, Math.min(25, Math.round(incoming.tradesPerGroup)))
            : prev.tradesPerGroup,
        group0Lot:
          typeof incoming.group0Lot === 'number' && Number.isFinite(incoming.group0Lot)
            ? Math.max(0.001, Math.min(100, Math.round(incoming.group0Lot * 1000) / 1000))
            : prev.group0Lot,
        lotIncrementPerGroup:
          typeof incoming.lotIncrementPerGroup === 'number' && Number.isFinite(incoming.lotIncrementPerGroup)
            ? Math.max(0, Math.min(100, Math.round(incoming.lotIncrementPerGroup * 1000) / 1000))
            : prev.lotIncrementPerGroup,
        groupDistancePoints:
          typeof incoming.groupDistancePoints === 'number' && Number.isFinite(incoming.groupDistancePoints)
            ? Math.max(1, Math.min(500_000, Math.round(incoming.groupDistancePoints * 10) / 10))
            : prev.groupDistancePoints,
        basketExitMode:
          incoming.basketExitMode === 'percent_equity' || incoming.basketExitMode === 'money'
            ? incoming.basketExitMode
            : prev.basketExitMode,
        basketExitValue:
          typeof incoming.basketExitValue === 'number' && Number.isFinite(incoming.basketExitValue)
            ? Math.max(0.01, Math.min(1_000_000, Math.round(incoming.basketExitValue * 100) / 100))
            : prev.basketExitValue,
        magicNumber:
          typeof incoming.magicNumber === 'number' && Number.isFinite(incoming.magicNumber)
            ? Math.max(1, Math.min(2_147_483_647, Math.round(incoming.magicNumber)))
            : prev.magicNumber,
      };
    } else if (!next.autopilotLadder) {
      next.autopilotLadder = { ...DEFAULT_AUTOPILOT_LADDER };
    }
    if (patch.threeSplitOrders && typeof patch.threeSplitOrders === 'object') {
      const prev = this.getThreeSplitConfig();
      const inc = patch.threeSplitOrders;
      const mults =
        Array.isArray(inc.tpMultipliers) && inc.tpMultipliers.length === 3
          ? ([
              typeof inc.tpMultipliers[0] === 'number' && Number.isFinite(inc.tpMultipliers[0])
                ? Math.max(0.1, Math.min(20, Math.round(inc.tpMultipliers[0] * 100) / 100))
                : prev.tpMultipliers[0],
              typeof inc.tpMultipliers[1] === 'number' && Number.isFinite(inc.tpMultipliers[1])
                ? Math.max(0.1, Math.min(20, Math.round(inc.tpMultipliers[1] * 100) / 100))
                : prev.tpMultipliers[1],
              typeof inc.tpMultipliers[2] === 'number' && Number.isFinite(inc.tpMultipliers[2])
                ? Math.max(0.1, Math.min(20, Math.round(inc.tpMultipliers[2] * 100) / 100))
                : prev.tpMultipliers[2],
            ] as [number, number, number])
          : prev.tpMultipliers;
      next.threeSplitOrders = {
        enabled: typeof inc.enabled === 'boolean' ? inc.enabled : prev.enabled,
        mode: inc.mode === 'repeat_each' || inc.mode === 'split_total' ? inc.mode : prev.mode,
        tpMultipliers: mults,
      };
    } else if (!next.threeSplitOrders) {
      next.threeSplitOrders = {
        ...DEFAULT_THREE_SPLIT,
        tpMultipliers: [...DEFAULT_THREE_SPLIT.tpMultipliers],
      };
    }
    if (typeof patch.smcTradesAtOnce === 'number' && Number.isFinite(patch.smcTradesAtOnce)) {
      next.smcTradesAtOnce = Math.max(1, Math.min(10, Math.round(patch.smcTradesAtOnce)));
    } else if (typeof next.smcTradesAtOnce !== 'number') {
      next.smcTradesAtOnce = DEFAULT_SMC_TRADES_AT_ONCE;
    }
    if (patch.smcLotMode === 'split_total' || patch.smcLotMode === 'repeat_each') {
      next.smcLotMode = patch.smcLotMode;
    } else if (!next.smcLotMode) {
      next.smcLotMode = 'repeat_each';
    }
    if (Array.isArray(patch.watchedSymbols)) {
      const valid = patch.watchedSymbols
        .filter((s): s is string => typeof s === 'string')
        .map((s) => s.toUpperCase())
        .filter((s) => this.symbols.has(s) || Boolean(INSTRUMENT_MAP[s]));
      if (valid.length > 0) next.watchedSymbols = Array.from(new Set(valid));
    }

    const prevStrategy = this.riskSettings.activeStrategy;
    const symbolOrStrategyChanged =
      next.activeStrategy !== prevStrategy ||
      next.watchedSymbols.join(',') !== this.riskSettings.watchedSymbols.join(',');
    this.riskSettings = next;
    if (prevStrategy === 'autopilot_ladder' && next.activeStrategy !== 'autopilot_ladder') {
      this.resetLadderState(0);
    }
    if (symbolOrStrategyChanged) {
      for (const sym of next.watchedSymbols) {
        const st = this.symbols.get(sym);
        if (st) st.lastSignalAt = 0;
      }
    }
    if (persist) this.persistState();
    return this.riskSettings;
  }

  private formatBrokerSymbol(cfg: InstrumentConfig): string {
    const base = cfg.mt5Symbol;
    if (!this.symbolSuffix) return base;
    return base.endsWith(this.symbolSuffix) ? base : `${base}${this.symbolSuffix}`;
  }

  public setBrokerConfig(payload: {
    brokerId: string;
    customName?: string;
    customServer?: string;
    symbolSuffix?: string;
  }): Mt5BridgeStatus {
    const profile = BROKER_MAP[payload.brokerId];
    if (!profile) {
      throw new Error('Unknown broker selection.');
    }
    this.selectedBrokerId = profile.id;
    if (profile.id === 'custom_mt5') {
      const cleanName = typeof payload.customName === 'string' ? payload.customName.trim().slice(0, 48) : '';
      const cleanServer = typeof payload.customServer === 'string' ? payload.customServer.trim().slice(0, 64) : '';
      this.selectedBrokerName = cleanName || profile.name;
      this.selectedBrokerServer = cleanServer || '';
    } else {
      this.selectedBrokerName = profile.name;
      const cleanServer = typeof payload.customServer === 'string' ? payload.customServer.trim().slice(0, 64) : '';
      this.selectedBrokerServer = cleanServer || profile.sampleServer;
    }
    if (typeof payload.symbolSuffix === 'string') {
      this.symbolSuffix = payload.symbolSuffix.trim().replace(/[^a-zA-Z0-9._+-]/g, '').slice(0, 12);
    } else {
      this.symbolSuffix = profile.symbolSuffix;
    }
    this.persistState();
    return this.getMt5Status();
  }

  public setExecutionMode(mode: ExecutionMode): Mt5BridgeStatus {
    this.executionMode = mode;
    this.persistState();
    return this.getMt5Status();
  }

  private normalizeTokenInput(raw: string | undefined): string {
    if (!raw || typeof raw !== 'string') return '';
    let s = raw.replace(/[\r\n\t]/g, '').trim();
    // Strip accidental matching outer quotes copied from terminals or .env files
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      s = s.slice(1, -1).trim();
    }
    return s;
  }

  private hashToken(token: string): Buffer {
    return crypto.createHash('sha256').update(token, 'utf8').digest();
  }

  public getMt5Token(): string {
    return this.mt5Token || '';
  }

  public hasTokenInMemory(): boolean {
    return this.mt5Token !== null && this.mt5Token.length > 0;
  }

  public rotateMt5Token(graceMs = 10 * 60_000): string {
    // Keep previous token hash valid for a grace window so active MT5 charts don't immediately break
    this.previousTokenHash = this.mt5TokenHash;
    this.previousTokenGraceUntil = Date.now() + Math.max(0, graceMs);
    const fresh = crypto.randomBytes(20).toString('hex');
    this.mt5Token = fresh;
    this.mt5TokenHash = this.hashToken(fresh);
    this.mt5TokenLen = fresh.length;
    this.mt5TokenPrefix4 = fresh.slice(0, 4);
    this.mt5TokenSource = 'rotated';
    this.usingEnvSecret = false;
    this.persistState();
    return fresh;
  }

  public setCustomMt5Token(rawToken: string, graceMs = 10 * 60_000): string {
    const clean = this.normalizeTokenInput(rawToken);
    if (clean.length < 12 || clean.length > 128) {
      throw new Error('Custom X-MT5-Token must be between 12 and 128 characters.');
    }
    this.previousTokenHash = this.mt5TokenHash;
    this.previousTokenGraceUntil = Date.now() + Math.max(0, graceMs);
    this.mt5Token = clean;
    this.mt5TokenHash = this.hashToken(clean);
    this.mt5TokenLen = clean.length;
    this.mt5TokenPrefix4 = clean.slice(0, 4);
    this.mt5TokenSource = 'custom';
    this.usingEnvSecret = false;
    this.persistState();
    return clean;
  }

  public verifyMt5TokenDetailed(provided: string | undefined): {
    ok: boolean;
    usedGraceToken: boolean;
    hasHeader: boolean;
    tokenLen: number;
    prefix4: string;
    expectedLen: number;
    graceActive: boolean;
    failureReason: string | null;
  } {
    const cleaned = this.normalizeTokenInput(provided);
    const hasHeader = Boolean(provided && typeof provided === 'string' && provided.length > 0);
    const graceActive =
      this.previousTokenHash !== null &&
      this.previousTokenGraceUntil !== null &&
      Date.now() < this.previousTokenGraceUntil;
    const prefix4 = cleaned.length > 0 ? cleaned.slice(0, Math.min(4, cleaned.length)) : '';
    const expectedLen = this.mt5TokenLen;

    if (!cleaned) {
      return {
        ok: false,
        usedGraceToken: false,
        hasHeader,
        tokenLen: 0,
        prefix4: '',
        expectedLen,
        graceActive,
        failureReason: 'Missing or empty X-MT5-Token header',
      };
    }

    const candidateHash = this.hashToken(cleaned);
    if (crypto.timingSafeEqual(candidateHash, this.mt5TokenHash)) {
      return {
        ok: true,
        usedGraceToken: false,
        hasHeader,
        tokenLen: cleaned.length,
        prefix4,
        expectedLen,
        graceActive,
        failureReason: null,
      };
    }

    if (graceActive && this.previousTokenHash && crypto.timingSafeEqual(candidateHash, this.previousTokenHash)) {
      return {
        ok: true,
        usedGraceToken: true,
        hasHeader,
        tokenLen: cleaned.length,
        prefix4,
        expectedLen,
        graceActive,
        failureReason: null,
      };
    }

    const hint =
      cleaned.length !== expectedLen
        ? `Token length mismatch (received ${cleaned.length} chars, server expects ${expectedLen} chars from ${this.mt5TokenSource} secret)`
        : `Token digest mismatch (prefix "${prefix4}..." does not match active ${this.mt5TokenSource} token)`;

    return {
      ok: false,
      usedGraceToken: false,
      hasHeader,
      tokenLen: cleaned.length,
      prefix4,
      expectedLen,
      graceActive,
      failureReason: hint,
    };
  }

  public verifyMt5Token(provided: string | undefined): boolean {
    return this.verifyMt5TokenDetailed(provided).ok;
  }

  public recordMt5Rejection(reason: string): void {
    this.rejectedAttempts++;
    this.lastRejectedAt = Date.now();
    this.lastRejectedReason = reason.slice(0, 120);
  }

  public recordMt5Heartbeat(payload: {
    eaVersion?: string;
    login?: string;
    server?: string;
    equity?: number;
    balance?: number;
    leverage?: string;
    pingMs?: number;
    magicNumber?: number;
    openPositions?: number;
    positions?: unknown[];
    quotes?: unknown[];
  }): void {
    const now = Date.now();
    this.mt5LastHeartbeatAt = now;
    if (typeof payload.eaVersion === 'string') {
      this.eaVersion = payload.eaVersion.replace(/[^0-9a-zA-Z._-]/g, '').slice(0, 16) || null;
    }
    if (typeof payload.login === 'string') this.mt5AccountLogin = payload.login.slice(0, 32);
    if (typeof payload.server === 'string') this.mt5BrokerServer = payload.server.slice(0, 64);
    if (typeof payload.equity === 'number' && Number.isFinite(payload.equity)) this.mt5AccountEquity = payload.equity;
    if (typeof payload.balance === 'number' && Number.isFinite(payload.balance)) {
      this.mt5AccountBalance = payload.balance;
      if (this.mt5SessionStartBalance === null) {
        this.mt5SessionStartBalance = payload.balance;
      }
    }
    if (typeof payload.leverage === 'string') this.mt5AccountLeverage = payload.leverage.slice(0, 16);
    if (typeof payload.pingMs === 'number' && Number.isFinite(payload.pingMs)) this.mt5PingMs = Math.max(0, Math.round(payload.pingMs));
    if (typeof payload.magicNumber === 'number' && Number.isFinite(payload.magicNumber) && payload.magicNumber > 0) {
      this.mt5MagicNumber = Math.round(payload.magicNumber);
    }
    if (typeof payload.openPositions === 'number' && Number.isFinite(payload.openPositions) && payload.openPositions >= 0) {
      this.mt5ReportedOpenCount = Math.round(payload.openPositions);
      this.mt5ReportedPositionsAt = now;
    }
    if (Array.isArray(payload.quotes)) {
      const cap = Math.min(payload.quotes.length, 64);
      for (let i = 0; i < cap; i++) {
        const q = payload.quotes[i] as Record<string, unknown>;
        if (!q || typeof q.symbol !== 'string') continue;
        const sym = q.symbol.trim().slice(0, 40);
        const bid = Number(q.bid);
        const ask = Number(q.ask);
        if (!sym || !Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0 || ask < bid) continue;
        const digits = Number.isFinite(Number(q.digits)) ? Math.max(0, Math.min(8, Math.round(Number(q.digits)))) : 5;
        const point = Number.isFinite(Number(q.point)) && Number(q.point) > 0 ? Number(q.point) : Math.pow(10, -digits);
        const entry: BrokerQuoteSnapshot = {
          symbol: sym,
          bid,
          ask,
          digits,
          point,
          stopsLevel: Number.isFinite(Number(q.stopsLevel)) ? Math.max(0, Number(q.stopsLevel)) : 0,
          freezeLevel: Number.isFinite(Number(q.freezeLevel)) ? Math.max(0, Number(q.freezeLevel)) : 0,
          volMin: Number.isFinite(Number(q.volMin)) && Number(q.volMin) > 0 ? Number(q.volMin) : 0.01,
          volMax: Number.isFinite(Number(q.volMax)) && Number(q.volMax) > 0 ? Number(q.volMax) : 100,
          volStep: Number.isFinite(Number(q.volStep)) && Number(q.volStep) > 0 ? Number(q.volStep) : 0.01,
          tradeMode: Number.isFinite(Number(q.tradeMode)) ? Number(q.tradeMode) : undefined,
          updatedAt: now,
        };
        this.brokerQuotes.set(sym.toLowerCase(), entry);
      }
    }
    if (Array.isArray(payload.positions)) {
      this.syncLiveMt5Positions(payload.positions, now);
    }
  }

  private resolveInstrumentByBrokerSymbol(rawSym: string): string {
    const key = this.normalizeSymbolKey(rawSym);
    for (const [sym, st] of this.symbols.entries()) {
      if (this.normalizeSymbolKey(sym) === key || this.normalizeSymbolKey(st.config.mt5Symbol) === key) {
        return sym;
      }
    }
    return rawSym.trim().toUpperCase();
  }

  private syncLiveMt5Positions(rawList: unknown[], now: number): void {
    this.mt5HasPositionsArraySync = true;
    this.mt5ReportedPositionsAt = now;
    const cap = Math.min(rawList.length, 100);
    const liveByTicket = new Map<number, OpenPosition>();
    const activeTickets = new Set<number>();

    for (const p of this.positions) {
      if (p.executionMode === 'mt5_live' && p.mt5Ticket !== null) {
        liveByTicket.set(p.mt5Ticket, p);
      }
    }

    const synced: OpenPosition[] = [];
    const nextManualTickets = new Set<number>();
    let botCountFromArray = 0;
    const expectedMagic = this.mt5MagicNumber ?? 778899;

    for (let i = 0; i < cap; i++) {
      const item = rawList[i] as Record<string, unknown>;
      if (!item) continue;
      const ticket = Number(item.ticket);
      const rawSym = typeof item.symbol === 'string' ? item.symbol.trim() : '';
      const side = item.side === 'BUY' || item.side === 'SELL' ? item.side : null;
      const volume = Number(item.volume);
      const openPrice = Number(item.openPrice);
      const currentPrice = Number(item.currentPrice);
      const sl = Number(item.sl);
      const tp = Number(item.tp);
      const profit = Number(item.profit);
      const hasMagic = item.magic !== undefined && item.magic !== null && Number.isFinite(Number(item.magic));
      const isBotPos = hasMagic ? Number(item.magic) === expectedMagic : true;
      if (!Number.isFinite(ticket) || ticket <= 0 || !rawSym || !side) continue;

      activeTickets.add(ticket);
      if (isBotPos) botCountFromArray++;
      else nextManualTickets.add(ticket);
      const existing = liveByTicket.get(ticket);
      const resolvedSym = this.resolveInstrumentByBrokerSymbol(rawSym);
      if (existing) {
        existing.symbol = resolvedSym;
        existing.side = side;
        if (!isBotPos) existing.strategyLabel = 'MT5 Manual';
        if (Number.isFinite(volume) && volume > 0) existing.lotSize = volume;
        if (Number.isFinite(openPrice) && openPrice > 0) existing.entryPrice = openPrice;
        if (Number.isFinite(currentPrice) && currentPrice > 0) existing.currentPrice = currentPrice;
        if (Number.isFinite(sl) && sl >= 0) existing.stopLoss = sl;
        if (Number.isFinite(tp) && tp >= 0) existing.takeProfit = tp;
        if (Number.isFinite(profit)) {
          existing.unrealizedPnl = Math.round(profit * 100) / 100;
          const baseBal = this.mt5AccountBalance && this.mt5AccountBalance > 0 ? this.mt5AccountBalance : this.balance;
          existing.unrealizedPnlPct = Math.round((existing.unrealizedPnl / Math.max(baseBal, 1)) * 10000) / 100;
          if (existing.unrealizedPnl > existing.peakPnl) existing.peakPnl = existing.unrealizedPnl;
        }
        synced.push(existing);
      } else {
        const baseBal = this.mt5AccountBalance && this.mt5AccountBalance > 0 ? this.mt5AccountBalance : this.balance;
        const cleanProfit = Number.isFinite(profit) ? Math.round(profit * 100) / 100 : 0;
        synced.push({
          id: `MT5-${ticket}`,
          mt5Ticket: ticket,
          symbol: resolvedSym,
          side,
          lotSize: Number.isFinite(volume) && volume > 0 ? volume : 0.01,
          entryPrice: Number.isFinite(openPrice) && openPrice > 0 ? openPrice : 0,
          currentPrice: Number.isFinite(currentPrice) && currentPrice > 0 ? currentPrice : (Number.isFinite(openPrice) ? openPrice : 0),
          stopLoss: Number.isFinite(sl) && sl >= 0 ? sl : 0,
          takeProfit: Number.isFinite(tp) && tp >= 0 ? tp : 0,
          initialRiskUsd: 0,
          unrealizedPnl: cleanProfit,
          unrealizedPnlPct: Math.round((cleanProfit / Math.max(baseBal, 1)) * 10000) / 100,
          strategy: this.riskSettings.activeStrategy,
          strategyLabel: isBotPos ? 'MT5 Live' : 'MT5 Manual',
          openedAt: now,
          executionMode: 'mt5_live',
          executionLatencyMs: this.mt5PingMs ?? 0,
          trailingActive: false,
          breakEvenMoved: false,
          peakPnl: Math.max(0, cleanProfit),
        });
      }
    }

    this.mt5ManualTickets = nextManualTickets;

    // Keep paper positions and brand-new unacknowledged live orders (< 25s old)
    const kept = this.positions.filter((p) => {
      if (p.executionMode !== 'mt5_live') return true;
      if (p.mt5Ticket === null && now - p.openedAt < 25_000) return true;
      return false;
    });

    this.positions = [...synced, ...kept];
    // Track strictly bot-owned positions for Max Open Trades cap when magic is synced
    if (rawList.length < 60 || this.mt5ReportedOpenCount === null || this.mt5ReportedOpenCount < botCountFromArray) {
      this.mt5ReportedOpenCount = botCountFromArray;
    }
  }

  public requestBridgeSetup(note?: string): Mt5BridgeStatus {
    this.setupStatus = 'pending';
    this.setupRequestedAt = Date.now();
    if (typeof note === 'string') {
      this.adminSetupNote = note.trim().slice(0, 200) || null;
    }
    this.persistState();
    return this.getMt5Status();
  }

  public markBridgeSetupConfigured(note?: string): Mt5BridgeStatus {
    this.setupStatus = 'configured';
    if (typeof note === 'string') {
      this.adminSetupNote = note.trim().slice(0, 200) || null;
    }
    this.persistState();
    return this.getMt5Status();
  }

  public setExpectedMt5Account(payload: { login?: string; server?: string }): Mt5BridgeStatus {
    const cleanLogin = typeof payload.login === 'string' ? payload.login.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) : '';
    const cleanServer = typeof payload.server === 'string' ? payload.server.trim().slice(0, 64) : '';
    this.expectedAccountLogin = cleanLogin || null;
    this.expectedBrokerServer = cleanServer || null;
    if (cleanServer) {
      this.selectedBrokerServer = cleanServer;
      // Auto-match broker preset from server string (e.g. "Deriv-Demo" -> Deriv)
      const lower = cleanServer.toLowerCase();
      const matchedBroker = MT5_BROKERS.find((b) => {
        if (b.id === 'custom_mt5') return false;
        const cleanName = b.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const cleanId = b.id.toLowerCase().replace(/[^a-z0-9]/g, '');
        const srvPrefix = b.sampleServer.toLowerCase().split(/[-_\s]/)[0];
        return (
          (srvPrefix.length >= 2 && lower.includes(srvPrefix)) ||
          (cleanId.length >= 3 && lower.includes(cleanId)) ||
          (cleanName.length >= 3 && lower.includes(cleanName))
        );
      });
      if (matchedBroker) {
        this.selectedBrokerId = matchedBroker.id;
        this.selectedBrokerName = matchedBroker.name;
      }
    }
    this.persistState();
    return this.getMt5Status();
  }

  private evaluateAccountMatch(): { matched: boolean | null; message: string | null } {
    if (!this.expectedAccountLogin && !this.expectedBrokerServer) {
      return { matched: null, message: null };
    }
    if (!this.mt5AccountLogin && !this.mt5BrokerServer) {
      return { matched: null, message: null };
    }
    const loginMismatch =
      this.expectedAccountLogin !== null &&
      (this.mt5AccountLogin ?? '').trim().toLowerCase() !== this.expectedAccountLogin.toLowerCase();
    const serverMismatch =
      this.expectedBrokerServer !== null &&
      (this.mt5BrokerServer ?? '').trim().toLowerCase() !== this.expectedBrokerServer.toLowerCase();

    if (loginMismatch || serverMismatch) {
      const actual = `${this.mt5AccountLogin ?? 'Unknown'} @ ${this.mt5BrokerServer ?? 'Unknown'}`;
      const expected = `${this.expectedAccountLogin ?? 'Any'} @ ${this.expectedBrokerServer ?? 'Any'}`;
      return {
        matched: false,
        message: `Connected EA reports ${actual}, expected ${expected}. Orders paused until matched.`,
      };
    }
    return { matched: true, message: null };
  }

  public dequeuePendingMt5Commands(): Mt5OrderCommand[] {
    const now = Date.now();
    // Polling confirms the EA is actively online even if broker market ticks are quiet
    this.mt5LastHeartbeatAt = now;

    // Expire stale unpicked OPEN commands (> 30s) so reconnecting never fires old orders
    for (const c of this.mt5Commands) {
      if (c.type === 'OPEN' && c.status === 'queued' && now - c.createdAt > 30_000) {
        c.status = 'rejected';
        c.filledAt = now;
        c.brokerMessage = 'Command expired before EA pickup';
        if (c.positionId) {
          this.positions = this.positions.filter((p) => p.id !== c.positionId);
        }
      }
    }

    const match = this.evaluateAccountMatch();
    if (match.matched === false) {
      return [];
    }
    const queued = this.mt5Commands.filter((c) => c.status === 'queued');
    for (const c of queued) c.status = 'dispatched';
    return queued;
  }

  public acknowledgeMt5Command(payload: {
    commandId: string;
    status: 'filled' | 'rejected';
    mt5Ticket?: number;
    fillPrice?: number;
    brokerMessage?: string;
    latencyMs?: number;
  }): Mt5OrderCommand | null {
    const now = Date.now();
    this.mt5LastHeartbeatAt = now;
    const cmd = this.mt5Commands.find((c) => c.id === payload.commandId);
    if (!cmd) return null;
    cmd.status = payload.status;
    cmd.filledAt = now;
    if (typeof payload.brokerMessage === 'string') cmd.brokerMessage = payload.brokerMessage.slice(0, 160);
    if (typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs)) cmd.latencyMs = payload.latencyMs;

    if (payload.status === 'rejected' && cmd.type === 'OPEN') {
      if (cmd.positionId) {
        this.positions = this.positions.filter((p) => p.id !== cmd.positionId);
      }
      const msgRaw = payload.brokerMessage || 'Order rejected by MT5';
      const msg = msgRaw.toLowerCase();
      this.lastActionText = `MT5 rejected ${cmd.symbol}: ${msgRaw.slice(0, 80)}`;
      if (
        msg.includes('limit positions') ||
        msg.includes('positions limit') ||
        msg.includes('volume limit') ||
        msg.includes('10033') ||
        msg.includes('10040')
      ) {
        this.lastPositionLimitHitAt = now;
        this.emit('alert', {
          id: `PL-${now}`,
          severity: 'error',
          title: 'MT5 Position Limit Reached',
          message: 'Your broker rejected an order with [limit positions]. Auto-entries paused for 30s — close old MT5 trades or check Max Open Trades.',
          timestamp: now,
        });
      } else {
        this.emit('alert', {
          id: `RJ-${now}`,
          severity: 'error',
          title: `MT5 Rejected ${cmd.symbol}`,
          message: msgRaw,
          timestamp: now,
        });
      }
      this.persistState();
      return cmd;
    }

    if (payload.status === 'filled' && cmd.type === 'OPEN') {
      this.lastActionText = `MT5 filled ${cmd.side} ${cmd.lotSize?.toFixed(2) ?? ''} ${cmd.symbol}`.trim();
      if (typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs)) {
        this.lastActionLatencyMs = payload.latencyMs;
      }
    }

    if (cmd.positionId && payload.status === 'filled' && typeof payload.mt5Ticket === 'number') {
      const pos = this.positions.find((p) => p.id === cmd.positionId);
      if (pos) {
        pos.mt5Ticket = payload.mt5Ticket;
        if (typeof payload.fillPrice === 'number' && Number.isFinite(payload.fillPrice) && payload.fillPrice > 0) {
          pos.entryPrice = payload.fillPrice;
        }
        if (typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs)) {
          pos.executionLatencyMs = payload.latencyMs;
        }
        this.persistState();
      }
    }
    return cmd;
  }

  public getQuickProfitTargetForMt5(): number {
    if (!this.riskSettings.quickProfitEnabled) return 0;
    return Math.max(0, Number(this.riskSettings.quickProfitUsd) || 0);
  }

  public getMaxConcurrentTradesForMt5(): number {
    return Math.max(1, Math.min(100, Math.round(this.riskSettings.maxConcurrentTrades || 1)));
  }

  public redactSnapshotForRole(snapshot: BotSnapshot, _role: 'admin' | 'trader'): BotSnapshot {
    // Each user now has a strictly isolated private engine, so their own snapshot is never cross-shared.
    return snapshot;
  }

  public getMt5Status(): Mt5BridgeStatus {
    const connected = this.mt5LastHeartbeatAt !== null && Date.now() - this.mt5LastHeartbeatAt < 25_000;
    const match = this.evaluateAccountMatch();
    const hint = this.mt5Token
      ? `${this.mt5Token.slice(0, 4)}••••${this.mt5Token.slice(-4)}`
      : this.mt5TokenPrefix4
        ? `${this.mt5TokenPrefix4}•••• (hashed)`
        : '•••• (hashed)';
    return {
      connected,
      mode: this.executionMode,
      accountLogin: this.mt5AccountLogin,
      brokerServer: this.mt5BrokerServer,
      expectedAccountLogin: this.expectedAccountLogin,
      expectedBrokerServer: this.expectedBrokerServer,
      accountMatched: connected ? match.matched : null,
      accountMismatchMessage: connected ? match.message : null,
      accountEquity: this.mt5AccountEquity,
      accountBalance: this.mt5AccountBalance,
      accountLeverage: this.mt5AccountLeverage,
      lastHeartbeatAt: this.mt5LastHeartbeatAt,
      pingMs: this.mt5PingMs,
      tokenHint: hint,
      pendingCommands: this.mt5Commands.filter((c) => c.status === 'queued' || c.status === 'dispatched').length,
      recentCommands: this.mt5Commands.slice(0, 20),
      selectedBrokerId: this.selectedBrokerId,
      selectedBrokerName: this.selectedBrokerName,
      selectedBrokerServer: this.selectedBrokerServer,
      symbolSuffix: this.symbolSuffix,
      rejectedAttempts: this.rejectedAttempts,
      lastRejectedAt: this.lastRejectedAt,
      lastRejectedReason: this.lastRejectedReason,
      usingEnvSecret: this.usingEnvSecret,
      tokenLength: this.mt5TokenLen,
      tokenSource: this.mt5TokenSource,
      tokenAvailable: this.hasTokenInMemory(),
      rotationGraceUntil:
        this.previousTokenGraceUntil && Date.now() < this.previousTokenGraceUntil
          ? this.previousTokenGraceUntil
          : null,
      eaVersion: this.eaVersion,
      quotesSyncedCount: this.brokerQuotes.size,
      setupStatus: this.setupStatus,
      setupRequestedAt: this.setupRequestedAt,
      adminSetupNote: this.adminSetupNote,
    };
  }

  public getSymbolChart(symbol: string, timeframe: Timeframe): SymbolChartPayload | null {
    const state = this.symbols.get(symbol);
    if (!state) return null;
    const candles = state.candles[timeframe] ?? state.candles['1m'];
    return {
      symbol: state.config.symbol,
      timeframe,
      candles: candles.slice(-110),
      patterns: detectCandlestickPatterns(candles.slice(-110)),
      indicators: computeIndicators(candles),
      instrument: state.config,
    };
  }

  public runBacktest(symbol: string, timeframe: Timeframe, strategy: StrategyId): BacktestResult {
    const state = this.symbols.get(symbol);
    if (!state) throw new Error(`Unsupported symbol: ${symbol}`);
    const candles = state.candles[timeframe];
    const cfg = state.config;
    const startBal = this.riskSettings.accountBalance;
    let bal = startBal;
    let peak = startBal;
    let maxDd = 0;
    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;
    const eqCurve: { index: number; time: number; equity: number }[] = [{ index: 0, time: candles[0]?.time ?? Date.now(), equity: bal }];
    const returns: number[] = [];

    let openPos: { side: OrderSide; entry: number; sl: number; tp: number; lots: number } | null = null;

    for (let i = 45; i < candles.length; i++) {
      const bar = candles[i];
      if (openPos) {
        const hitTp = openPos.side === 'BUY' ? bar.high >= openPos.tp : bar.low <= openPos.tp;
        const hitSl = openPos.side === 'BUY' ? bar.low <= openPos.sl : bar.high >= openPos.sl;
        if (hitTp || hitSl) {
          const exit = hitTp ? openPos.tp : openPos.sl;
          const net = calcPositionPnl(openPos.side, openPos.entry, exit, openPos.lots, cfg) - openPos.lots * 4.5;
          bal += net;
          returns.push(net / startBal);
          if (net >= 0) {
            wins++;
            grossWin += net;
          } else {
            losses++;
            grossLoss += Math.abs(net);
          }
          if (bal > peak) peak = bal;
          const dd = peak - bal;
          if (dd > maxDd) maxDd = dd;
          eqCurve.push({ index: i, time: bar.time, equity: Math.round(bal * 100) / 100 });
          openPos = null;
        }
        continue;
      }

      const slice = candles.slice(0, i + 1);
      const ind = computeIndicators(slice);
      const pats = detectCandlestickPatterns(slice);
      const sig = evaluateScalpSignal(
        slice,
        ind,
        pats,
        strategy,
        this.getLadderConfig().rawPriceWindow
      );
      if (sig && sig.confidence >= this.riskSettings.minConfidence - 5) {
        const isBi = strategy === 'bidirectional_adaptive';
        const isLadder = strategy === 'autopilot_ladder';
        const slDist = Math.max(
          ind.atr14 * (isBi ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier),
          cfg.pointValue * cfg.spreadPoints * 2
        );
        const tpDist = isBi
          ? Math.max(ind.atr14 * 1.05, cfg.pointValue * cfg.spreadPoints * 3.0)
          : Math.max(ind.atr14 * this.riskSettings.tpAtrMultiplier, slDist * 1.4);
        const entry = bar.close;
        const lots = isLadder
          ? this.getLadderConfig().group0Lot
          : calcLotSizeFromRisk(bal, this.riskSettings.riskPerTradePct, slDist, cfg);
        openPos = {
          side: sig.side,
          entry,
          sl: sig.side === 'BUY' ? entry - slDist : entry + slDist,
          tp: sig.side === 'BUY' ? entry + tpDist : entry - tpDist,
          lots,
        };
      }
    }

    const totalTrades = wins + losses;
    const netPnl = Math.round((bal - startBal) * 100) / 100;
    const profitFactor = grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : grossWin > 0 ? 3.5 : 0;
    const meanRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
    const stdRet =
      returns.length > 1
        ? Math.sqrt(returns.reduce((s, r) => s + Math.pow(r - meanRet, 2), 0) / (returns.length - 1))
        : 0;
    const sharpeEstimate = stdRet > 0 ? Math.round((meanRet / stdRet) * Math.sqrt(252) * 100) / 100 : 0;

    return {
      symbol,
      timeframe,
      strategy,
      strategyLabel: STRATEGY_MAP[strategy]?.name ?? strategy,
      barsTested: candles.length,
      totalTrades,
      wins,
      losses,
      winRate: totalTrades > 0 ? Math.round((wins / totalTrades) * 1000) / 10 : 0,
      netPnl,
      returnPct: Math.round((netPnl / startBal) * 10000) / 100,
      profitFactor,
      maxDrawdownUsd: Math.round(maxDd * 100) / 100,
      sharpeEstimate,
      equityCurve: eqCurve,
    };
  }

  private computeUnrealizedPnl(): number {
    return Math.round(this.positions.reduce((sum, p) => sum + p.unrealizedPnl, 0) * 100) / 100;
  }

  private computeRealizedToday(): number {
    return Math.round(this.closedTrades.reduce((sum, t) => sum + t.netPnl, 0) * 100) / 100;
  }

  private computeEquity(): number {
    return Math.round((this.balance + this.computeUnrealizedPnl()) * 100) / 100;
  }

  private computeAccountSnapshot(): AccountSnapshot {
    const unrealized = this.computeUnrealizedPnl();
    const realized = this.computeRealizedToday();
    const netToday = Math.round((realized + unrealized) * 100) / 100;
    const winsArr = this.closedTrades.filter((t) => t.netPnl >= 0);
    const lossArr = this.closedTrades.filter((t) => t.netPnl < 0);
    const grossWin = winsArr.reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(lossArr.reduce((s, t) => s + t.netPnl, 0));

    let peak = this.startingBalance;
    let maxDd = 0;
    for (const pt of this.equityCurve) {
      if (pt.equity > peak) peak = pt.equity;
      const dd = peak - pt.equity;
      if (dd > maxDd) maxDd = dd;
    }

    const avgLatency =
      this.latencies.length > 0
        ? Math.round((this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length) * 10) / 10
        : 6.2;

    const isLiveMt5 = this.executionMode === 'mt5_live' && this.mt5AccountBalance !== null;
    if (isLiveMt5 && this.mt5SessionStartBalance === null && this.mt5AccountBalance !== null) {
      this.mt5SessionStartBalance = this.mt5AccountBalance;
    }

    const displayBalance = isLiveMt5 && this.mt5AccountBalance !== null ? this.mt5AccountBalance : this.balance;
    const equity = isLiveMt5
      ? this.mt5AccountEquity !== null
        ? this.mt5AccountEquity
        : Math.round((displayBalance + unrealized) * 100) / 100
      : Math.round((this.balance + unrealized) * 100) / 100;
    const displayUnrealized = isLiveMt5 && this.mt5AccountEquity !== null
      ? Math.round((equity - displayBalance) * 100) / 100
      : unrealized;
    const displayStartBalance = isLiveMt5 && this.mt5SessionStartBalance !== null
      ? this.mt5SessionStartBalance
      : this.startingBalance;
    const displayNetToday = isLiveMt5
      ? Math.round((equity - displayStartBalance) * 100) / 100
      : netToday;

    // Approximate MT5 used margin (leverage ~1:500 across CFD/Forex/Gold notional exposure)
    const marginUsed = Math.round(
      this.positions.reduce((sum, p) => {
        const inst = this.symbols.get(p.symbol)?.config;
        const notional = p.entryPrice * p.lotSize * (inst?.contractSize ?? 100);
        const leverage = inst?.category === 'Crypto' ? 50 : inst?.category === 'Stocks' ? 20 : 500;
        return sum + notional / leverage;
      }, 0) * 100
    ) / 100;
    const freeMargin = Math.round(Math.max(0, equity - marginUsed) * 100) / 100;
    const marginLevelPct =
      marginUsed > 0 ? Math.round((equity / marginUsed) * 10000) / 100 : 0;

    return {
      startingBalance: displayStartBalance,
      balance: displayBalance,
      equity,
      realizedPnlToday: isLiveMt5
        ? Math.round((displayBalance - displayStartBalance) * 100) / 100
        : realized,
      unrealizedPnl: displayUnrealized,
      netPnlToday: displayNetToday,
      dailyLossUsedPct:
        displayNetToday < 0 && this.riskSettings.maxDailyLossUsd > 0
          ? Math.min(100, Math.round((Math.abs(displayNetToday) / this.riskSettings.maxDailyLossUsd) * 100))
          : 0,
      dailyTargetReachedPct:
        displayNetToday > 0 && this.riskSettings.dailyProfitTargetUsd > 0
          ? Math.min(100, Math.round((displayNetToday / this.riskSettings.dailyProfitTargetUsd) * 100))
          : 0,
      winRate: this.closedTrades.length > 0 ? Math.round((winsArr.length / this.closedTrades.length) * 1000) / 10 : 0,
      profitFactor: grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : grossWin > 0 ? 3.5 : 0,
      totalTrades: this.closedTrades.length,
      wins: winsArr.length,
      losses: lossArr.length,
      avgWin: winsArr.length > 0 ? Math.round((grossWin / winsArr.length) * 100) / 100 : 0,
      avgLoss: lossArr.length > 0 ? Math.round((grossLoss / lossArr.length) * 100) / 100 : 0,
      maxDrawdownUsd: Math.round(maxDd * 100) / 100,
      avgExecutionLatencyMs: avgLatency,
      botRunning: this.botRunning,
      botPaused: this.botPaused,
      sessionStartedAt: this.sessionStartedAt,
      marginUsed,
      freeMargin,
      marginLevelPct,
      consecutiveLosses: this.consecutiveLosses,
      maxConsecutiveLossesHit: this.maxConsecutiveLossesHit,
      lastActionText: this.lastActionText,
      lastActionLatencyMs: this.lastActionLatencyMs,
      activeStrategyDecision: this.activeStrategyDecision,
      autopilotBasket: this.getAutopilotBasketStatus(),
      circuitBreakerTripped: this.circuitBreakerTripped,
      circuitBreakerReason: this.circuitBreakerReason,
      executionMode: this.executionMode,
    };
  }

  public getTicks(): LiveTick[] {
    const now = Date.now();
    return Array.from(this.symbols.values()).map((s) => {
      const lastPat = s.patterns1m.length > 0 ? s.patterns1m[s.patterns1m.length - 1] : null;
      return {
        symbol: s.config.symbol,
        bid: s.bid,
        ask: s.ask,
        last: s.lastPrice,
        spreadPoints: s.spreadPoints,
        changePct: Math.round(((s.lastPrice - s.openDayPrice) / s.openDayPrice) * 10000) / 100,
        volume: s.cumulativeVolume,
        timestamp: now,
        indicators: s.indicators1m,
        latestPattern: lastPat,
      };
    });
  }

  public getSnapshot(): BotSnapshot {
    return {
      account: this.computeAccountSnapshot(),
      riskSettings: this.riskSettings,
      ticks: this.getTicks(),
      positions: this.positions,
      recentTrades: this.closedTrades.slice(0, 80),
      signals: this.signals.slice(0, 30),
      equityCurve: this.equityCurve.slice(-120),
      mt5: this.getMt5Status(),
      instruments: this.getInstruments(),
      serverTime: Date.now(),
    };
  }
}
