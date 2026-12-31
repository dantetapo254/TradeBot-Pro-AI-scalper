export type Timeframe = '15s' | '1m' | '5m' | '15m';

export type OrderSide = 'BUY' | 'SELL';

export type StrategyId =
  | 'auto_adaptive'
  | 'smart_money_concepts'
  | 'bidirectional_adaptive'
  | 'autopilot_ladder'
  | 'multi_confluence'
  | 'ema_pullback'
  | 'vwap_breakout'
  | 'rsi_reversal'
  | 'bollinger_squeeze';

export type AutopilotBasketExitMode = 'money' | 'percent_equity';

export interface AutopilotLadderConfig {
  rawPriceWindow: number;        // lookback bars for raw price comparison (no indicators)
  signalTimeframe: Timeframe;    // e.g. '1m'
  freshGroupCooldownSec: number; // wait seconds before starting fresh group 0 after basket close
  tradeIntervalSec: number;      // wait seconds between each single trade inside a group
  tradesPerGroup: number;        // trades opened per ladder group (e.g. 4)
  group0Lot: number;             // starting lot size for group 0 (e.g. 0.01)
  lotIncrementPerGroup: number;  // linear lot added per subsequent group (e.g. 0.01)
  groupDistancePoints: number;   // adverse point distance before next group opens (e.g. 300)
  basketExitMode: AutopilotBasketExitMode; // 'money' | 'percent_equity'
  basketExitValue: number;       // target threshold (USD or % of equity)
  magicNumber: number;           // MT5 magic number identifier (e.g. 303400)
}

export interface AutopilotBasketStatus {
  symbol: string | null;
  direction: OrderSide | null;
  groupIndex: number;
  tradesInGroup: number;
  tradesPerGroup: number;
  totalBasketTrades: number;
  currentLot: number;
  basketPnl: number;
  basketTargetUsd: number;
  lastGroupAnchorPrice: number | null;
  nextGroupTriggerPrice: number | null;
  phase: 'idle' | 'cooldown' | 'filling_group' | 'waiting_distance';
  cooldownRemainingSec?: number;
}

export type ThreeSplitMode = 'split_total' | 'repeat_each';

export interface ThreeSplitConfig {
  enabled: boolean;                        // when true, each BUY/SELL signal opens 3 split orders
  mode: ThreeSplitMode;                    // 'split_total' divides lot into 3 legs; 'repeat_each' opens 3x lot
  tpMultipliers: [number, number, number]; // TP distance multipliers for leg 1, 2, 3
}

export type ExecutionMode = 'paper' | 'mt5_live';

export type AssetCategory = 'Stocks' | 'Indices' | 'Forex' | 'Commodities' | 'Crypto' | 'Synthetics';

export interface InstrumentConfig {
  symbol: string;
  name: string;
  category: AssetCategory;
  basePrice: number;
  digits: number;
  pointValue: number; // smallest price step / pip-like unit
  contractSize: number; // multiplier per 1.00 lot for PnL calculation
  spreadPoints: number;
  volatility: number; // per-tick fractional sigma
  avgVolume: number;
  mt5Symbol: string;
}

export interface Candle {
  time: number; // unix ms bucket start
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandlestickPattern {
  name: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  reliability: number; // 1-3
  candleIndex: number;
  time: number;
  description: string;
}

export interface IndicatorSnapshot {
  ema9: number;
  ema21: number;
  ema50: number;
  sma20: number;
  vwap: number;
  rsi14: number;
  atr14: number;
  bbUpper: number;
  bbMiddle: number;
  bbLower: number;
  bbWidthPct: number;
  isSqueeze: boolean;
  macdLine: number;
  macdSignal: number;
  macdHist: number;
  volumeRatio: number; // current volume vs 20-bar avg
  trendBias: 'Strong Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Strong Bearish';
  smc?: SmcSnapshot;
}

export interface SmcSnapshot {
  bias: 'Bullish' | 'Bearish' | 'Ranging';
  structureEvent: 'BOS Bull' | 'BOS Bear' | 'CHoCH Bull' | 'CHoCH Bear' | 'None';
  liquiditySweep: 'SSL Swept' | 'BSL Swept' | 'None';
  orderBlock: {
    type: 'bullish' | 'bearish';
    high: number;
    low: number;
  } | null;
  fairValueGap: {
    type: 'bullish' | 'bearish';
    top: number;
    bottom: number;
  } | null;
  zone: 'Discount' | 'Equilibrium' | 'Premium';
  rangeHigh: number;
  rangeLow: number;
  equilibrium: number;
}

export interface StrategyDecision {
  symbol: string;
  selectedStrategy: StrategyId;
  strategyLabel: string;
  regime: string;
  reason: string;
  confidence: number;
  decidedAt: number;
}

export interface LiveTick {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  spreadPoints: number;
  changePct: number;
  volume: number;
  timestamp: number;
  indicators: IndicatorSnapshot;
  latestPattern: CandlestickPattern | null;
}

export interface BreakoutSignal {
  id: string;
  symbol: string;
  side: OrderSide;
  strategy: StrategyId;
  strategyLabel: string;
  confidence: number; // 0-100
  triggerPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskReward: number;
  patternName: string | null;
  reason: string;
  rsi14: number;
  volumeRatio: number;
  spreadPoints: number;
  timestamp: number;
  status: 'active' | 'executed' | 'expired';
}

export interface OpenPosition {
  id: string;
  mt5Ticket: number | null;
  symbol: string;
  side: OrderSide;
  lotSize: number;
  entryPrice: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  initialRiskUsd: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  strategy: StrategyId;
  strategyLabel: string;
  openedAt: number;
  executionMode: ExecutionMode;
  executionLatencyMs: number;
  trailingActive: boolean;
  breakEvenMoved: boolean;
  peakPnl: number;
}

export interface ClosedTrade {
  id: string;
  mt5Ticket: number | null;
  symbol: string;
  side: OrderSide;
  lotSize: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  realizedPnl: number;
  commission: number;
  netPnl: number;
  returnPct: number;
  closeReason: 'TP' | 'SL' | 'TRAILING' | 'MANUAL' | 'REVERSAL' | 'CIRCUIT_BREAKER';
  strategy: StrategyId;
  strategyLabel: string;
  openedAt: number;
  closedAt: number;
  durationSec: number;
  executionMode: ExecutionMode;
  executionLatencyMs: number;
}

export interface RiskSettings {
  accountBalance: number;
  riskPerTradePct: number; // e.g., 1.0%
  fixedLotSize: number; // used when sizingMode === 'fixed'
  sizingMode: 'dynamic_risk' | 'fixed';
  slAtrMultiplier: number; // e.g., 1.5
  tpAtrMultiplier: number; // e.g., 2.4 (gives 1:1.6 R:R)
  trailingStopEnabled: boolean;
  trailingActivationR: number; // activate trailing at +1.0R
  trailingStepAtr: number; // trail behind by 0.9 ATR
  breakEvenEnabled: boolean;
  breakEvenTriggerR: number; // move SL to entry at +0.7R
  maxConcurrentTrades: number;
  lossGuardEnabled: boolean;
  maxDailyLossUsd: number;
  maxConsecutiveLosses: number;
  maxDrawdownPct: number;
  autoFlattenOnLossLimit: boolean;
  dailyProfitTargetUsd: number;
  maxSpreadMultiplier: number; // max allowed spread vs baseline
  minConfidence: number; // 55-95
  cooldownSec: number; // per-symbol cooldown
  activeStrategy: StrategyId;
  autoCloseOnReversal: boolean;
  allowHedging: boolean;
  quickProfitEnabled: boolean;
  quickProfitUsd: number;
  fastCycleEnabled: boolean;
  collectiveProfitEnabled: boolean;
  collectiveProfitTargetUsd: number;
  collectiveReopenOnClose: boolean;
  autopilotLadder?: AutopilotLadderConfig;
  threeSplitOrders?: ThreeSplitConfig;
  smcTradesAtOnce?: number;
  smcLotMode?: ThreeSplitMode;
  watchedSymbols: string[];
}

export interface StrategyMeta {
  id: StrategyId;
  name: string;
  shortName: string;
  description: string;
  idealRegime: string;
  targetRiskReward: string;
  avgHoldTime: string;
  winRateHint: string;
}

export interface AiAnalysisResponse {
  symbol: string;
  action: 'BUY' | 'SELL' | 'WAIT';
  confidence: number;
  strategyUsed: string;
  candlestickPattern: string;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskRewardRatio: number;
  trendBias: 'Strong Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Strong Bearish';
  marketSummary: string;
  keyLevels: {
    support: number;
    resistance: number;
  };
  invalidationReason: string;
  analyzedAt: number;
}

export interface Mt5OrderCommand {
  id: string;
  type: 'OPEN' | 'CLOSE' | 'MODIFY';
  symbol: string;
  side?: OrderSide;
  lotSize?: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  slDistance?: number;
  tpDistance?: number;
  positionId?: string;
  mt5Ticket?: number | null;
  strategy?: string;
  createdAt: number;
  status: 'queued' | 'dispatched' | 'filled' | 'rejected';
  brokerMessage?: string;
  filledAt?: number;
  latencyMs?: number;
}

export interface BrokerQuoteSnapshot {
  symbol: string;
  bid: number;
  ask: number;
  digits: number;
  point: number;
  stopsLevel: number;
  freezeLevel: number;
  volMin: number;
  volMax: number;
  volStep: number;
  tradeMode?: number;
  updatedAt: number;
}

export interface Mt5BridgeStatus {
  connected: boolean;
  mode: ExecutionMode;
  accountLogin: string | null;
  brokerServer: string | null;
  expectedAccountLogin: string | null;
  expectedBrokerServer: string | null;
  accountMatched: boolean | null;
  accountMismatchMessage: string | null;
  accountEquity: number | null;
  accountBalance: number | null;
  accountLeverage: string | null;
  lastHeartbeatAt: number | null;
  pingMs: number | null;
  tokenHint: string;
  pendingCommands: number;
  recentCommands: Mt5OrderCommand[];
  selectedBrokerId: string;
  selectedBrokerName: string;
  selectedBrokerServer: string;
  symbolSuffix: string;
  rejectedAttempts: number;
  lastRejectedAt: number | null;
  lastRejectedReason: string | null;
  usingEnvSecret: boolean;
  tokenLength: number;
  tokenSource: 'env' | 'generated' | 'rotated' | 'custom';
  tokenAvailable?: boolean;
  rotationGraceUntil: number | null;
  eaVersion?: string | null;
  quotesSyncedCount?: number;
  setupStatus?: 'none' | 'pending' | 'configured';
  setupRequestedAt?: number | null;
  adminSetupNote?: string | null;
}

export interface AccountSnapshot {
  startingBalance: number;
  balance: number;
  equity: number;
  realizedPnlToday: number;
  unrealizedPnl: number;
  netPnlToday: number;
  dailyLossUsedPct: number;
  dailyTargetReachedPct: number;
  winRate: number;
  profitFactor: number;
  totalTrades: number;
  wins: number;
  losses: number;
  avgWin: number;
  avgLoss: number;
  maxDrawdownUsd: number;
  avgExecutionLatencyMs: number;
  botRunning: boolean;
  botPaused: boolean;
  sessionStartedAt: number;
  marginUsed: number;
  freeMargin: number;
  marginLevelPct: number;
  consecutiveLosses: number;
  maxConsecutiveLossesHit: number;
  lastActionText: string | null;
  lastActionLatencyMs: number | null;
  activeStrategyDecision: StrategyDecision | null;
  autopilotBasket?: AutopilotBasketStatus | null;
  circuitBreakerTripped: boolean;
  circuitBreakerReason: string | null;
  executionMode: ExecutionMode;
}

export interface EquityPoint {
  time: number;
  equity: number;
  balance: number;
}

export interface BotSnapshot {
  account: AccountSnapshot;
  riskSettings: RiskSettings;
  ticks: LiveTick[];
  positions: OpenPosition[];
  recentTrades: ClosedTrade[];
  signals: BreakoutSignal[];
  equityCurve: EquityPoint[];
  mt5: Mt5BridgeStatus;
  instruments?: InstrumentConfig[];
  serverTime: number;
}

export interface SymbolChartPayload {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  patterns: CandlestickPattern[];
  indicators: IndicatorSnapshot;
  instrument: InstrumentConfig;
}

export interface BacktestResult {
  symbol: string;
  timeframe: Timeframe;
  strategy: StrategyId;
  strategyLabel: string;
  barsTested: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  returnPct: number;
  profitFactor: number;
  maxDrawdownUsd: number;
  sharpeEstimate: number;
  equityCurve: { index: number; time: number; equity: number }[];
}
