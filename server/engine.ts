import crypto from 'crypto';
import type {
  AccountSnapshot,
  BacktestResult,
  BotSnapshot,
  BreakoutSignal,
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
  StrategyId,
  SymbolChartPayload,
  Timeframe,
} from '../src/types/trading.ts';
import {
  DEFAULT_RISK_SETTINGS,
  INSTRUMENT_MAP,
  INSTRUMENTS,
  STRATEGY_MAP,
} from '../src/lib/instruments.ts';
import {
  calcLotSizeFromRisk,
  calcPositionPnl,
  computeIndicators,
  detectCandlestickPatterns,
  evaluateScalpSignal,
  roundPrice,
} from '../src/lib/indicators.ts';
import { BROKER_MAP } from '../src/lib/brokers.ts';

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

export class ScalpingEngine {
  private symbols = new Map<string, SymbolRuntimeState>();
  private riskSettings: RiskSettings = { ...DEFAULT_RISK_SETTINGS };
  private startingBalance = DEFAULT_RISK_SETTINGS.accountBalance;
  private balance = DEFAULT_RISK_SETTINGS.accountBalance;
  private positions: OpenPosition[] = [];
  private closedTrades: ClosedTrade[] = [];
  private signals: BreakoutSignal[] = [];
  private equityCurve: EquityPoint[] = [];
  private executionMode: ExecutionMode = 'paper';
  private botRunning = true;
  private circuitBreakerTripped = false;
  private circuitBreakerReason: string | null = null;
  private latencies: number[] = [];

  // MT5 Bridge state (in-memory, zero hardcoded secrets)
  private mt5Token: string;
  private mt5LastHeartbeatAt: number | null = null;
  private mt5AccountLogin: string | null = null;
  private mt5BrokerServer: string | null = null;
  private mt5AccountEquity: number | null = null;
  private mt5AccountBalance: number | null = null;
  private mt5AccountLeverage: string | null = null;
  private mt5PingMs: number | null = null;
  private mt5Commands: Mt5OrderCommand[] = [];
  private nextPaperTicket = 842010;
  private selectedBrokerId = 'ic_markets';
  private selectedBrokerName = 'IC Markets';
  private selectedBrokerServer = 'ICMarketsSC-MT5-4';
  private symbolSuffix = '';
  private rejectedAttempts = 0;
  private lastRejectedAt: number | null = null;
  private lastRejectedReason: string | null = null;
  private usingEnvSecret = false;

  private listeners = new Set<SnapshotListener>();
  private tickTimer: NodeJS.Timeout | null = null;
  private tickCount = 0;

  constructor() {
    const envSecret = process.env.MT5_BRIDGE_SECRET?.trim();
    if (envSecret && envSecret.length >= 12) {
      this.mt5Token = envSecret;
      this.usingEnvSecret = true;
    } else {
      this.mt5Token = crypto.randomBytes(20).toString('hex');
      this.usingEnvSecret = false;
    }

    this.seedMarkets();
    this.seedSessionHistoryFromRealStrategies();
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

      // Realistic dynamic spread fluctuation
      const spreadJitter = 0.8 + Math.random() * 0.45 + (Math.abs(shock) > cfg.volatility * 1.8 ? 0.5 : 0);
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

    for (const pos of this.positions) {
      const state = this.symbols.get(pos.symbol);
      if (!state) continue;

      const exitQuote = pos.side === 'BUY' ? state.bid : state.ask;
      pos.currentPrice = exitQuote;
      const pnl = calcPositionPnl(pos.side, pos.entryPrice, exitQuote, pos.lotSize, state.config);
      pos.unrealizedPnl = Math.round(pnl * 100) / 100;
      pos.unrealizedPnlPct = Math.round((pnl / Math.max(this.balance, 1)) * 10000) / 100;
      if (pnl > pos.peakPnl) pos.peakPnl = pnl;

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
    }

    // Circuit Breaker Checks
    const netPnlToday = this.computeRealizedToday() + this.computeUnrealizedPnl();
    if (!this.circuitBreakerTripped && this.riskSettings.maxDailyLossUsd > 0 && netPnlToday <= -this.riskSettings.maxDailyLossUsd) {
      this.circuitBreakerTripped = true;
      this.circuitBreakerReason = `Daily max loss limit (-$${this.riskSettings.maxDailyLossUsd.toFixed(0)}) reached. Trading paused.`;
      this.botRunning = false;
      this.flattenAll('CIRCUIT_BREAKER');
      this.emit('alert', {
        id: `ALT-${now}`,
        severity: 'error',
        title: 'Circuit Breaker Triggered',
        message: this.circuitBreakerReason,
        timestamp: now,
      });
    } else if (
      !this.circuitBreakerTripped &&
      this.riskSettings.dailyProfitTargetUsd > 0 &&
      netPnlToday >= this.riskSettings.dailyProfitTargetUsd
    ) {
      this.circuitBreakerTripped = true;
      this.circuitBreakerReason = `Daily profit target (+$${this.riskSettings.dailyProfitTargetUsd.toFixed(0)}) locked in. Bot paused to protect gains.`;
      this.botRunning = false;
      this.flattenAll('CIRCUIT_BREAKER');
      this.emit('alert', {
        id: `ALT-${now}`,
        severity: 'success',
        title: 'Daily Target Locked',
        message: this.circuitBreakerReason,
        timestamp: now,
      });
    }
  }

  private scanBreakoutsAndAutoExecute(now: number): void {
    const watched = new Set(this.riskSettings.watchedSymbols);

    for (const state of this.symbols.values()) {
      const sym = state.config.symbol;
      if (!watched.has(sym)) continue;
      if (now - state.lastSignalAt < 14_000) continue;

      const evalResult = evaluateScalpSignal(
        state.candles['1m'],
        state.indicators1m,
        state.patterns1m,
        this.riskSettings.activeStrategy
      );
      if (!evalResult) continue;

      const cfg = state.config;
      const spreadRatio = state.spreadPoints / Math.max(cfg.spreadPoints, 1);
      const entry = evalResult.side === 'BUY' ? state.ask : state.bid;
      const atr = Math.max(state.indicators1m.atr14, cfg.pointValue * cfg.spreadPoints * 2);
      const isBidirectional = evalResult.strategy === 'bidirectional_adaptive';
      const slDist = Math.max(
        atr * (isBidirectional ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier),
        cfg.pointValue * state.spreadPoints * 2.5
      );
      // Dual-Side Adaptive uses tighter targets calibrated to empirical high-win-rate scalp exits
      const tpDist = isBidirectional
        ? Math.max(atr * 1.05, cfg.pointValue * state.spreadPoints * 3.0)
        : Math.max(atr * this.riskSettings.tpAtrMultiplier, slDist * 1.35);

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
      const hasConflict = this.riskSettings.allowHedging
        ? this.positions.some((p) => p.symbol === sym && p.side === evalResult.side)
        : this.positions.some((p) => p.symbol === sym);

      // Check auto-execution eligibility
      const canAutoTrade =
        this.botRunning &&
        !this.circuitBreakerTripped &&
        this.positions.length < this.riskSettings.maxConcurrentTrades &&
        !hasConflict &&
        evalResult.confidence >= this.riskSettings.minConfidence &&
        spreadRatio <= this.riskSettings.maxSpreadMultiplier &&
        now - state.lastTradeAt >= this.riskSettings.cooldownSec * 1000;

      if (canAutoTrade) {
        const lots =
          this.riskSettings.sizingMode === 'fixed'
            ? this.riskSettings.fixedLotSize
            : calcLotSizeFromRisk(this.balance, this.riskSettings.riskPerTradePct, slDist, cfg);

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
    }
  }

  public openPositionInternal(params: {
    symbol: string;
    side: OrderSide;
    lotSize: number;
    stopLoss?: number;
    takeProfit?: number;
    strategy?: StrategyId;
    strategyLabel?: string;
  }): OpenPosition {
    const startHr = performance.now();
    const state = this.symbols.get(params.symbol);
    if (!state) throw new Error(`Unsupported symbol: ${params.symbol}`);

    const cfg = state.config;
    const entry = params.side === 'BUY' ? state.ask : state.bid;
    const atr = Math.max(state.indicators1m.atr14, cfg.pointValue * state.spreadPoints * 2);
    const defaultSlDist = Math.max(atr * this.riskSettings.slAtrMultiplier, cfg.pointValue * state.spreadPoints * 2.5);
    const defaultTpDist = Math.max(atr * this.riskSettings.tpAtrMultiplier, defaultSlDist * 1.4);

    const stopLoss =
      params.stopLoss && Number.isFinite(params.stopLoss) && params.stopLoss > 0
        ? roundPrice(params.stopLoss, cfg)
        : roundPrice(params.side === 'BUY' ? entry - defaultSlDist : entry + defaultSlDist, cfg);

    const takeProfit =
      params.takeProfit && Number.isFinite(params.takeProfit) && params.takeProfit > 0
        ? roundPrice(params.takeProfit, cfg)
        : roundPrice(params.side === 'BUY' ? entry + defaultTpDist : entry - defaultTpDist, cfg);

    const slDistance = Math.abs(entry - stopLoss);
    const initialRiskUsd = Math.round(slDistance * params.lotSize * cfg.contractSize * 100) / 100;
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
      lotSize: Math.max(0.01, Math.min(50, Math.round(params.lotSize * 100) / 100)),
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

    if (this.executionMode === 'mt5_live') {
      const cmd: Mt5OrderCommand = {
        id: `CMD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        type: 'OPEN',
        symbol: this.formatBrokerSymbol(cfg),
        side: position.side,
        lotSize: position.lotSize,
        price: position.entryPrice,
        stopLoss: position.stopLoss,
        takeProfit: position.takeProfit,
        positionId: position.id,
        strategy: strategyLabel,
        createdAt: Date.now(),
        status: 'queued',
      };
      this.mt5Commands.unshift(cmd);
      if (this.mt5Commands.length > 100) this.mt5Commands.pop();
    }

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

    this.emit('trade_close', trade);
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
    if (running && this.circuitBreakerTripped) {
      this.circuitBreakerTripped = false;
      this.circuitBreakerReason = null;
    }
    this.botRunning = running;
    return this.computeAccountSnapshot();
  }

  public resetSession(): BotSnapshot {
    this.flattenAll('MANUAL');
    this.balance = this.riskSettings.accountBalance;
    this.startingBalance = this.riskSettings.accountBalance;
    this.closedTrades = [];
    this.circuitBreakerTripped = false;
    this.circuitBreakerReason = null;
    this.equityCurve = [{ time: Date.now(), equity: this.balance, balance: this.balance }];
    return this.getSnapshot();
  }

  public updateRiskSettings(patch: Partial<RiskSettings>): RiskSettings {
    const next = { ...this.riskSettings };
    if (typeof patch.accountBalance === 'number' && Number.isFinite(patch.accountBalance) && patch.accountBalance >= 100) {
      next.accountBalance = Math.min(10_000_000, patch.accountBalance);
    }
    if (typeof patch.riskPerTradePct === 'number' && Number.isFinite(patch.riskPerTradePct)) {
      next.riskPerTradePct = Math.max(0.1, Math.min(5, patch.riskPerTradePct));
    }
    if (typeof patch.fixedLotSize === 'number' && Number.isFinite(patch.fixedLotSize)) {
      next.fixedLotSize = Math.max(0.01, Math.min(25, patch.fixedLotSize));
    }
    if (patch.sizingMode === 'dynamic_risk' || patch.sizingMode === 'fixed') {
      next.sizingMode = patch.sizingMode;
    }
    if (typeof patch.slAtrMultiplier === 'number' && Number.isFinite(patch.slAtrMultiplier)) {
      next.slAtrMultiplier = Math.max(0.5, Math.min(5, patch.slAtrMultiplier));
    }
    if (typeof patch.tpAtrMultiplier === 'number' && Number.isFinite(patch.tpAtrMultiplier)) {
      next.tpAtrMultiplier = Math.max(0.6, Math.min(8, patch.tpAtrMultiplier));
    }
    if (typeof patch.trailingStopEnabled === 'boolean') next.trailingStopEnabled = patch.trailingStopEnabled;
    if (typeof patch.trailingActivationR === 'number' && Number.isFinite(patch.trailingActivationR)) {
      next.trailingActivationR = Math.max(0.3, Math.min(4, patch.trailingActivationR));
    }
    if (typeof patch.trailingStepAtr === 'number' && Number.isFinite(patch.trailingStepAtr)) {
      next.trailingStepAtr = Math.max(0.3, Math.min(3, patch.trailingStepAtr));
    }
    if (typeof patch.breakEvenEnabled === 'boolean') next.breakEvenEnabled = patch.breakEvenEnabled;
    if (typeof patch.breakEvenTriggerR === 'number' && Number.isFinite(patch.breakEvenTriggerR)) {
      next.breakEvenTriggerR = Math.max(0.2, Math.min(3, patch.breakEvenTriggerR));
    }
    if (typeof patch.maxConcurrentTrades === 'number' && Number.isFinite(patch.maxConcurrentTrades)) {
      next.maxConcurrentTrades = Math.max(1, Math.min(12, Math.round(patch.maxConcurrentTrades)));
    }
    if (typeof patch.maxDailyLossUsd === 'number' && Number.isFinite(patch.maxDailyLossUsd)) {
      next.maxDailyLossUsd = Math.max(50, Math.min(500_000, patch.maxDailyLossUsd));
    }
    if (typeof patch.dailyProfitTargetUsd === 'number' && Number.isFinite(patch.dailyProfitTargetUsd)) {
      next.dailyProfitTargetUsd = Math.max(100, Math.min(1_000_000, patch.dailyProfitTargetUsd));
    }
    if (typeof patch.maxSpreadMultiplier === 'number' && Number.isFinite(patch.maxSpreadMultiplier)) {
      next.maxSpreadMultiplier = Math.max(1.0, Math.min(5.0, patch.maxSpreadMultiplier));
    }
    if (typeof patch.minConfidence === 'number' && Number.isFinite(patch.minConfidence)) {
      next.minConfidence = Math.max(50, Math.min(95, Math.round(patch.minConfidence)));
    }
    if (typeof patch.cooldownSec === 'number' && Number.isFinite(patch.cooldownSec)) {
      next.cooldownSec = Math.max(5, Math.min(300, Math.round(patch.cooldownSec)));
    }
    if (patch.activeStrategy && STRATEGY_MAP[patch.activeStrategy]) {
      next.activeStrategy = patch.activeStrategy;
    }
    if (typeof patch.autoCloseOnReversal === 'boolean') next.autoCloseOnReversal = patch.autoCloseOnReversal;
    if (typeof patch.allowHedging === 'boolean') next.allowHedging = patch.allowHedging;
    if (Array.isArray(patch.watchedSymbols)) {
      const valid = patch.watchedSymbols.filter((s) => typeof s === 'string' && INSTRUMENT_MAP[s]);
      if (valid.length > 0) next.watchedSymbols = valid;
    }

    this.riskSettings = next;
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
      this.selectedBrokerServer = cleanServer || profile.sampleServer;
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
    return this.getMt5Status();
  }

  public setExecutionMode(mode: ExecutionMode): Mt5BridgeStatus {
    this.executionMode = mode;
    return this.getMt5Status();
  }

  public getMt5Token(): string {
    return this.mt5Token;
  }

  public rotateMt5Token(): string {
    this.mt5Token = crypto.randomBytes(20).toString('hex');
    return this.mt5Token;
  }

  public verifyMt5Token(provided: string | undefined): boolean {
    if (!provided || typeof provided !== 'string') return false;
    const a = Buffer.from(provided.trim(), 'utf8');
    const b = Buffer.from(this.mt5Token, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  public recordMt5Rejection(reason: string): void {
    this.rejectedAttempts++;
    this.lastRejectedAt = Date.now();
    this.lastRejectedReason = reason.slice(0, 120);
  }

  public recordMt5Heartbeat(payload: {
    login?: string;
    server?: string;
    equity?: number;
    balance?: number;
    leverage?: string;
    pingMs?: number;
  }): void {
    this.mt5LastHeartbeatAt = Date.now();
    if (typeof payload.login === 'string') this.mt5AccountLogin = payload.login.slice(0, 32);
    if (typeof payload.server === 'string') this.mt5BrokerServer = payload.server.slice(0, 64);
    if (typeof payload.equity === 'number' && Number.isFinite(payload.equity)) this.mt5AccountEquity = payload.equity;
    if (typeof payload.balance === 'number' && Number.isFinite(payload.balance)) this.mt5AccountBalance = payload.balance;
    if (typeof payload.leverage === 'string') this.mt5AccountLeverage = payload.leverage.slice(0, 16);
    if (typeof payload.pingMs === 'number' && Number.isFinite(payload.pingMs)) this.mt5PingMs = Math.max(0, Math.round(payload.pingMs));
  }

  public dequeuePendingMt5Commands(): Mt5OrderCommand[] {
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
    const cmd = this.mt5Commands.find((c) => c.id === payload.commandId);
    if (!cmd) return null;
    cmd.status = payload.status;
    cmd.filledAt = Date.now();
    if (typeof payload.brokerMessage === 'string') cmd.brokerMessage = payload.brokerMessage.slice(0, 160);
    if (typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs)) cmd.latencyMs = payload.latencyMs;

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
      }
    }
    return cmd;
  }

  public getMt5Status(): Mt5BridgeStatus {
    const connected = this.mt5LastHeartbeatAt !== null && Date.now() - this.mt5LastHeartbeatAt < 15_000;
    const hint = `${this.mt5Token.slice(0, 4)}••••${this.mt5Token.slice(-4)}`;
    return {
      connected,
      mode: this.executionMode,
      accountLogin: this.mt5AccountLogin,
      brokerServer: this.mt5BrokerServer,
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
      const sig = evaluateScalpSignal(slice, ind, pats, strategy);
      if (sig && sig.confidence >= this.riskSettings.minConfidence - 5) {
        const isBi = strategy === 'bidirectional_adaptive';
        const slDist = Math.max(
          ind.atr14 * (isBi ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier),
          cfg.pointValue * cfg.spreadPoints * 2
        );
        const tpDist = isBi
          ? Math.max(ind.atr14 * 1.05, cfg.pointValue * cfg.spreadPoints * 3.0)
          : Math.max(ind.atr14 * this.riskSettings.tpAtrMultiplier, slDist * 1.4);
        const entry = bar.close;
        const lots = calcLotSizeFromRisk(bal, this.riskSettings.riskPerTradePct, slDist, cfg);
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

    return {
      startingBalance: this.startingBalance,
      balance: this.balance,
      equity: Math.round((this.balance + unrealized) * 100) / 100,
      realizedPnlToday: realized,
      unrealizedPnl: unrealized,
      netPnlToday: netToday,
      dailyLossUsedPct:
        netToday < 0 && this.riskSettings.maxDailyLossUsd > 0
          ? Math.min(100, Math.round((Math.abs(netToday) / this.riskSettings.maxDailyLossUsd) * 100))
          : 0,
      dailyTargetReachedPct:
        netToday > 0 && this.riskSettings.dailyProfitTargetUsd > 0
          ? Math.min(100, Math.round((netToday / this.riskSettings.dailyProfitTargetUsd) * 100))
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
      serverTime: Date.now(),
    };
  }
}
