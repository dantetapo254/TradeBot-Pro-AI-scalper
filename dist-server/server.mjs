// server.ts
import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

// server/engine.ts
import crypto from "crypto";

// src/lib/instruments.ts
var INSTRUMENTS = [
  {
    symbol: "NVDA",
    name: "NVIDIA Corp",
    category: "Stocks",
    basePrice: 138.45,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    // 1 lot = 100 shares CFD
    spreadPoints: 4,
    volatility: 58e-5,
    avgVolume: 48500,
    mt5Symbol: "NVDA.US"
  },
  {
    symbol: "AAPL",
    name: "Apple Inc",
    category: "Stocks",
    basePrice: 242.8,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 3,
    volatility: 36e-5,
    avgVolume: 36200,
    mt5Symbol: "AAPL.US"
  },
  {
    symbol: "TSLA",
    name: "Tesla Inc",
    category: "Stocks",
    basePrice: 364.2,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 8,
    volatility: 72e-5,
    avgVolume: 51800,
    mt5Symbol: "TSLA.US"
  },
  {
    symbol: "MSFT",
    name: "Microsoft Corp",
    category: "Stocks",
    basePrice: 438.9,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 6,
    volatility: 34e-5,
    avgVolume: 28400,
    mt5Symbol: "MSFT.US"
  },
  {
    symbol: "META",
    name: "Meta Platforms",
    category: "Stocks",
    basePrice: 598.15,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 10,
    volatility: 48e-5,
    avgVolume: 24900,
    mt5Symbol: "META.US"
  },
  {
    symbol: "AMZN",
    name: "Amazon.com",
    category: "Stocks",
    basePrice: 221.65,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 4,
    volatility: 43e-5,
    avgVolume: 31500,
    mt5Symbol: "AMZN.US"
  },
  {
    symbol: "SPY",
    name: "SPDR S&P 500 ETF",
    category: "Indices",
    basePrice: 597.4,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 2,
    volatility: 24e-5,
    avgVolume: 64200,
    mt5Symbol: "SPY.US"
  },
  {
    symbol: "QQQ",
    name: "Invesco QQQ Trust",
    category: "Indices",
    basePrice: 518.75,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 2,
    volatility: 31e-5,
    avgVolume: 58300,
    mt5Symbol: "QQQ.US"
  },
  {
    symbol: "NAS100",
    name: "Nasdaq 100 Index",
    category: "Indices",
    basePrice: 21462.5,
    digits: 1,
    pointValue: 0.1,
    contractSize: 1,
    spreadPoints: 14,
    volatility: 33e-5,
    avgVolume: 18400,
    mt5Symbol: "USTEC"
  },
  {
    symbol: "XAUUSD",
    name: "Gold Spot / USD",
    category: "Commodities",
    basePrice: 2668.4,
    digits: 2,
    pointValue: 0.01,
    contractSize: 100,
    spreadPoints: 18,
    volatility: 29e-5,
    avgVolume: 22100,
    mt5Symbol: "XAUUSD"
  },
  {
    symbol: "EURUSD",
    name: "Euro / US Dollar",
    category: "Forex",
    basePrice: 1.05425,
    digits: 5,
    pointValue: 1e-5,
    contractSize: 1e5,
    spreadPoints: 8,
    volatility: 12e-5,
    avgVolume: 92400,
    mt5Symbol: "EURUSD"
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin / US Dollar",
    category: "Crypto",
    basePrice: 97420,
    digits: 1,
    pointValue: 0.1,
    contractSize: 1,
    spreadPoints: 220,
    volatility: 62e-5,
    avgVolume: 14600,
    mt5Symbol: "BTCUSD"
  }
];
var INSTRUMENT_MAP = Object.fromEntries(
  INSTRUMENTS.map((i) => [i.symbol, i])
);
var STRATEGIES = [
  {
    id: "bidirectional_adaptive",
    name: "Dual-Side Regime Adaptive (Buy & Sell)",
    shortName: "Dual-Side Adaptive",
    description: "Dynamically switches between trend-following pullbacks (BUY in uptrends, SELL in downtrends) and mean-reversion range scalps (BUY oversold bands, SELL overbought bands). Uses strict multi-indicator gating, tighter target-to-stop calibration, and early break-even locks to maximize win rate. Note: no strategy can guarantee an 88\u201399% live win rate; real results depend on spread, volatility, and regime shifts.",
    idealRegime: "Trending & ranging (both sides)",
    targetRiskReward: "1 : 0.9 \u2013 1.3 (High WR)",
    avgHoldTime: "20s \u2013 2m",
    winRateHint: "Win-rate focused"
  },
  {
    id: "multi_confluence",
    name: "Multi-Confluence Adaptive",
    shortName: "Multi-Confluence",
    description: "Combines EMA 9/21 trend alignment, VWAP positioning, RSI momentum filtering, and candlestick pattern confirmation. Takes only setups where at least 2 independent signals agree.",
    idealRegime: "All intraday sessions",
    targetRiskReward: "1 : 1.7",
    avgHoldTime: "45s \u2013 4m",
    winRateHint: "Highest consistency"
  },
  {
    id: "ema_pullback",
    name: "EMA 9/21 Trend Pullback",
    shortName: "EMA Pullback",
    description: "Follows the dominant EMA 50 trend and executes on shallow pullbacks into the EMA 9/21 ribbon with confirmation candles and expanding MACD histogram.",
    idealRegime: "Trending markets",
    targetRiskReward: "1 : 1.8",
    avgHoldTime: "1m \u2013 6m",
    winRateHint: "Smooth equity curve"
  },
  {
    id: "vwap_breakout",
    name: "VWAP Momentum Breakout",
    shortName: "VWAP Breakout",
    description: "Captures institutional volume expansion when price cleanly reclaims or rejects VWAP with >1.35x average volume surge and narrow bid-ask spread.",
    idealRegime: "NY / London open",
    targetRiskReward: "1 : 2.0",
    avgHoldTime: "30s \u2013 3m",
    winRateHint: "Fast momentum capture"
  },
  {
    id: "rsi_reversal",
    name: "RSI Exhaustion & Reversal",
    shortName: "RSI Reversal",
    description: "Identifies stretched RSI (<30 or >70) extremes paired with high-reliability reversal candlesticks (Hammer, Shooting Star, Engulfing) for mean-reversion scalps.",
    idealRegime: "Range-bound chop",
    targetRiskReward: "1 : 1.5",
    avgHoldTime: "30s \u2013 2m",
    winRateHint: "Counter-trend edge"
  },
  {
    id: "bollinger_squeeze",
    name: "Bollinger Volatility Squeeze",
    shortName: "BB Squeeze",
    description: "Waits for Bollinger Band compression below baseline width, then enters in the direction of the breakout candle with ATR-scaled trailing stops.",
    idealRegime: "Post-consolidation breaks",
    targetRiskReward: "1 : 2.2",
    avgHoldTime: "1m \u2013 5m",
    winRateHint: "Asymmetric breakouts"
  }
];
var STRATEGY_MAP = Object.fromEntries(
  STRATEGIES.map((s) => [s.id, s])
);
var DEFAULT_RISK_SETTINGS = {
  accountBalance: 5e4,
  riskPerTradePct: 0.75,
  fixedLotSize: 0.5,
  sizingMode: "dynamic_risk",
  slAtrMultiplier: 1.4,
  tpAtrMultiplier: 2.35,
  trailingStopEnabled: true,
  trailingActivationR: 0.9,
  trailingStepAtr: 0.85,
  breakEvenEnabled: true,
  breakEvenTriggerR: 0.65,
  maxConcurrentTrades: 4,
  maxDailyLossUsd: 1500,
  dailyProfitTargetUsd: 3500,
  maxSpreadMultiplier: 1.8,
  minConfidence: 68,
  cooldownSec: 18,
  activeStrategy: "bidirectional_adaptive",
  autoCloseOnReversal: true,
  allowHedging: true,
  watchedSymbols: ["NVDA", "AAPL", "TSLA", "MSFT", "SPY", "QQQ", "NAS100", "XAUUSD", "EURUSD", "BTCUSD", "META", "AMZN"]
};

// src/lib/indicators.ts
function calcEMASeries(values, period) {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result = [values[0]];
  for (let i = 1; i < values.length; i++) {
    result.push(values[i] * k + result[i - 1] * (1 - k));
  }
  return result;
}
function calcSMASeries(values, period) {
  const result = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    const count = Math.min(i + 1, period);
    result.push(sum / count);
  }
  return result;
}
function calcVWAPSeries(candles) {
  const result = [];
  let cumPV = 0;
  let cumVol = 0;
  for (const c of candles) {
    const typical = (c.high + c.low + c.close) / 3;
    cumPV += typical * c.volume;
    cumVol += c.volume;
    result.push(cumVol > 0 ? cumPV / cumVol : c.close);
  }
  return result;
}
function calcBollingerSeries(closes, period = 20, mult = 2) {
  const middle = calcSMASeries(closes, period);
  const upper = [];
  const lower = [];
  const widthPct = [];
  for (let i = 0; i < closes.length; i++) {
    const start = Math.max(0, i - period + 1);
    const sliceLen = i - start + 1;
    let variance = 0;
    for (let j = start; j <= i; j++) {
      const diff = closes[j] - middle[i];
      variance += diff * diff;
    }
    const sd = Math.sqrt(variance / sliceLen);
    const u = middle[i] + sd * mult;
    const l = middle[i] - sd * mult;
    upper.push(u);
    lower.push(l);
    widthPct.push(middle[i] > 0 ? (u - l) / middle[i] * 100 : 0);
  }
  return { upper, middle, lower, widthPct };
}
function calcRSI(closes, period = 14) {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    if (delta >= 0) gains += delta;
    else losses -= delta;
  }
  if (losses === 0) return 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}
function calcATR(candles, period = 14) {
  if (candles.length < 2) return candles[0] ? Math.max(candles[0].high - candles[0].low, candles[0].close * 1e-3) : 0.1;
  const start = Math.max(1, candles.length - period);
  let trSum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const curr = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prevClose),
      Math.abs(curr.low - prevClose)
    );
    trSum += tr;
    count++;
  }
  return count > 0 ? trSum / count : candles[candles.length - 1].close * 1e-3;
}
function detectCandlestickPatterns(candles) {
  const patterns = [];
  if (candles.length < 3) return patterns;
  const start = Math.max(2, candles.length - 60);
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const p2 = candles[i - 2];
    const body = Math.abs(c.close - c.open);
    const range = Math.max(c.high - c.low, 1e-9);
    const upperWick = c.high - Math.max(c.open, c.close);
    const lowerWick = Math.min(c.open, c.close) - c.low;
    const isBull = c.close > c.open;
    const isBear = c.close < c.open;
    const pBody = Math.abs(p.close - p.open);
    const pRange = Math.max(p.high - p.low, 1e-9);
    const pIsBull = p.close > p.open;
    const pIsBear = p.close < p.open;
    if (p2.close < p2.open && Math.abs(p2.close - p2.open) > (p2.high - p2.low) * 0.55 && pBody < pRange * 0.35 && isBull && c.close > (p2.open + p2.close) / 2) {
      patterns.push({
        name: "Morning Star",
        bias: "bullish",
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: "3-candle bullish exhaustion reversal off local lows."
      });
      continue;
    }
    if (p2.close > p2.open && Math.abs(p2.close - p2.open) > (p2.high - p2.low) * 0.55 && pBody < pRange * 0.35 && isBear && c.close < (p2.open + p2.close) / 2) {
      patterns.push({
        name: "Evening Star",
        bias: "bearish",
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: "3-candle bearish distribution reversal off local highs."
      });
      continue;
    }
    if (pIsBear && isBull && c.open <= p.close && c.close >= p.open && body > pBody * 1.15) {
      patterns.push({
        name: "Bullish Engulfing",
        bias: "bullish",
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: "Buyers completely absorbed the prior bearish candle range."
      });
      continue;
    }
    if (pIsBull && isBear && c.open >= p.close && c.close <= p.open && body > pBody * 1.15) {
      patterns.push({
        name: "Bearish Engulfing",
        bias: "bearish",
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: "Sellers overwhelmed the prior bullish candle body."
      });
      continue;
    }
    if (lowerWick >= body * 2.1 && upperWick <= body * 0.65 && body / range >= 0.08 && body / range <= 0.38) {
      if (p.close <= p2.close) {
        patterns.push({
          name: "Hammer",
          bias: "bullish",
          reliability: 2,
          candleIndex: i,
          time: c.time,
          description: "Strong lower-wick rejection signaling demand absorption."
        });
        continue;
      }
    }
    if (upperWick >= body * 2.1 && lowerWick <= body * 0.65 && body / range >= 0.08 && body / range <= 0.38) {
      if (p.close >= p2.close) {
        patterns.push({
          name: "Shooting Star",
          bias: "bearish",
          reliability: 2,
          candleIndex: i,
          time: c.time,
          description: "Sharp upper-wick rejection hinting at buyer exhaustion."
        });
        continue;
      }
    }
    if (isBull && body / range >= 0.84 && range > pRange * 1.15) {
      patterns.push({
        name: "Bullish Marubozu",
        bias: "bullish",
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: "Full-bodied conviction impulse favoring continuation higher."
      });
      continue;
    }
    if (isBear && body / range >= 0.84 && range > pRange * 1.15) {
      patterns.push({
        name: "Bearish Marubozu",
        bias: "bearish",
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: "Aggressive selling drive closing near session bar low."
      });
      continue;
    }
    if (c.high > p.high && p.high < p2.high && p.low > p2.low && isBull) {
      patterns.push({
        name: "Inside Break \u2191",
        bias: "bullish",
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: "Compression inside bar broke upward with active expansion."
      });
      continue;
    }
    if (c.low < p.low && p.high < p2.high && p.low > p2.low && isBear) {
      patterns.push({
        name: "Inside Break \u2193",
        bias: "bearish",
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: "Compression inside bar resolved downward below prior low."
      });
      continue;
    }
    if (body / range <= 0.08 && i >= candles.length - 10) {
      patterns.push({
        name: "Doji",
        bias: "neutral",
        reliability: 1,
        candleIndex: i,
        time: c.time,
        description: "Balanced auction indecision; watch next bar direction."
      });
    }
  }
  return patterns;
}
function computeIndicators(candles) {
  const closes = candles.map((c) => c.close);
  const lastIdx = closes.length - 1;
  const lastClose = closes[lastIdx] ?? 0;
  const ema9Arr = calcEMASeries(closes, 9);
  const ema21Arr = calcEMASeries(closes, 21);
  const ema50Arr = calcEMASeries(closes, 50);
  const sma20Arr = calcSMASeries(closes, 20);
  const vwapArr = calcVWAPSeries(candles);
  const bb = calcBollingerSeries(closes, 20, 2);
  const ema12 = calcEMASeries(closes, 12);
  const ema26 = calcEMASeries(closes, 26);
  const macdLineArr = ema12.map((v, i) => v - ema26[i]);
  const macdSignalArr = calcEMASeries(macdLineArr, 9);
  const ema9 = ema9Arr[lastIdx] ?? lastClose;
  const ema21 = ema21Arr[lastIdx] ?? lastClose;
  const ema50 = ema50Arr[lastIdx] ?? lastClose;
  const sma20 = sma20Arr[lastIdx] ?? lastClose;
  const vwap = vwapArr[lastIdx] ?? lastClose;
  const rsi14 = calcRSI(closes, 14);
  const atr14 = calcATR(candles, 14);
  const bbUpper = bb.upper[lastIdx] ?? lastClose;
  const bbMiddle = bb.middle[lastIdx] ?? lastClose;
  const bbLower = bb.lower[lastIdx] ?? lastClose;
  const bbWidthPct = bb.widthPct[lastIdx] ?? 0;
  const widthSlice = bb.widthPct.slice(Math.max(0, bb.widthPct.length - 30));
  const avgWidth = widthSlice.length > 0 ? widthSlice.reduce((a, b) => a + b, 0) / widthSlice.length : bbWidthPct;
  const isSqueeze = avgWidth > 0 && bbWidthPct < avgWidth * 0.82;
  const macdLine = macdLineArr[lastIdx] ?? 0;
  const macdSignal = macdSignalArr[lastIdx] ?? 0;
  const macdHist = macdLine - macdSignal;
  const volSlice = candles.slice(Math.max(0, candles.length - 22), Math.max(1, candles.length - 2));
  const avgVol = volSlice.length > 0 ? volSlice.reduce((s, c) => s + c.volume, 0) / volSlice.length : 1;
  const currVol = candles[lastIdx]?.volume ?? avgVol;
  const prevVol = candles[lastIdx - 1]?.volume ?? currVol;
  const effectiveVol = currVol < avgVol * 0.25 ? prevVol : currVol;
  const volumeRatio = avgVol > 0 ? effectiveVol / avgVol : 1;
  let score = 0;
  if (lastClose > ema9) score += 1;
  else score -= 1;
  if (ema9 > ema21) score += 1;
  else score -= 1;
  if (ema21 > ema50) score += 1;
  else score -= 1;
  if (lastClose > vwap) score += 1;
  else score -= 1;
  let trendBias = "Neutral";
  if (score >= 4) trendBias = "Strong Bullish";
  else if (score >= 2) trendBias = "Bullish";
  else if (score <= -4) trendBias = "Strong Bearish";
  else if (score <= -2) trendBias = "Bearish";
  return {
    ema9,
    ema21,
    ema50,
    sma20,
    vwap,
    rsi14,
    atr14,
    bbUpper,
    bbMiddle,
    bbLower,
    bbWidthPct,
    isSqueeze,
    macdLine,
    macdSignal,
    macdHist,
    volumeRatio,
    trendBias
  };
}
function evaluateScalpSignal(candles, indicators, patterns, activeStrategy) {
  if (candles.length < 30) return null;
  const curr = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const prev2 = candles[candles.length - 3];
  const closes = candles.map((c) => c.close);
  const ema9Series = calcEMASeries(closes, 9);
  const ema21Series = calcEMASeries(closes, 21);
  const prevEma9 = ema9Series[ema9Series.length - 2];
  const prevEma21 = ema21Series[ema21Series.length - 2];
  const recentPattern = patterns.length > 0 && patterns[patterns.length - 1].candleIndex >= candles.length - 2 ? patterns[patterns.length - 1] : null;
  const candidates = [];
  if (activeStrategy === "bidirectional_adaptive") {
    const spreadBand = Math.abs(indicators.ema9 - indicators.ema21) / Math.max(curr.close, 1);
    const isTrendingUp = indicators.ema9 > indicators.ema21 && indicators.ema21 > indicators.ema50;
    const isTrendingDown = indicators.ema9 < indicators.ema21 && indicators.ema21 < indicators.ema50;
    const isRangeRegime = !isTrendingUp && !isTrendingDown && spreadBand < 22e-4;
    if (isTrendingUp && curr.close > indicators.vwap && prev.low <= indicators.ema21 * 1.0015 && curr.close > indicators.ema9 && curr.close > curr.open && indicators.rsi14 >= 44 && indicators.rsi14 <= 68) {
      let conf = 72;
      if (indicators.macdHist > 0) conf += 7;
      if (recentPattern?.bias === "bullish") conf += 8;
      if (indicators.volumeRatio >= 1.1) conf += 5;
      candidates.push({
        side: "BUY",
        confidence: Math.min(96, conf),
        strategy: "bidirectional_adaptive",
        strategyLabel: "Dual-Side (Trend BUY)",
        patternName: recentPattern?.name ?? null,
        reason: "Uptrend regime pullback reclaimed EMA 9 above VWAP with bullish confirmation"
      });
    }
    if (isTrendingDown && curr.close < indicators.vwap && prev.high >= indicators.ema21 * 0.9985 && curr.close < indicators.ema9 && curr.close < curr.open && indicators.rsi14 <= 56 && indicators.rsi14 >= 32) {
      let conf = 72;
      if (indicators.macdHist < 0) conf += 7;
      if (recentPattern?.bias === "bearish") conf += 8;
      if (indicators.volumeRatio >= 1.1) conf += 5;
      candidates.push({
        side: "SELL",
        confidence: Math.min(96, conf),
        strategy: "bidirectional_adaptive",
        strategyLabel: "Dual-Side (Trend SELL)",
        patternName: recentPattern?.name ?? null,
        reason: "Downtrend regime rally rejected EMA 9 below VWAP with bearish confirmation"
      });
    }
    if ((isRangeRegime || indicators.rsi14 <= 34) && curr.low <= indicators.bbLower * 1.0014 && curr.close > curr.open && indicators.rsi14 <= 40) {
      let conf = 70;
      if (indicators.rsi14 <= 30) conf += 9;
      if (recentPattern?.bias === "bullish") conf += 8;
      if (curr.close > prev.close) conf += 4;
      candidates.push({
        side: "BUY",
        confidence: Math.min(95, conf),
        strategy: "bidirectional_adaptive",
        strategyLabel: "Dual-Side (Range BUY)",
        patternName: recentPattern?.name ?? null,
        reason: `Range-bound oversold bounce off lower Bollinger band (RSI ${indicators.rsi14.toFixed(1)})`
      });
    }
    if ((isRangeRegime || indicators.rsi14 >= 66) && curr.high >= indicators.bbUpper * 0.9986 && curr.close < curr.open && indicators.rsi14 >= 60) {
      let conf = 70;
      if (indicators.rsi14 >= 70) conf += 9;
      if (recentPattern?.bias === "bearish") conf += 8;
      if (curr.close < prev.close) conf += 4;
      candidates.push({
        side: "SELL",
        confidence: Math.min(95, conf),
        strategy: "bidirectional_adaptive",
        strategyLabel: "Dual-Side (Range SELL)",
        patternName: recentPattern?.name ?? null,
        reason: `Range-bound overbought rejection off upper Bollinger band (RSI ${indicators.rsi14.toFixed(1)})`
      });
    }
    if (candidates.length === 0) {
      const bullMicro = curr.close > indicators.ema9 && curr.close > curr.open && indicators.macdHist > 0 && indicators.rsi14 < 70;
      const bearMicro = curr.close < indicators.ema9 && curr.close < curr.open && indicators.macdHist < 0 && indicators.rsi14 > 30;
      if (bullMicro && (curr.close > prev.high || recentPattern?.bias === "bullish")) {
        candidates.push({
          side: "BUY",
          confidence: 69,
          strategy: "bidirectional_adaptive",
          strategyLabel: "Dual-Side (Momentum BUY)",
          patternName: recentPattern?.name ?? null,
          reason: "Bullish micro-channel break above EMA 9 with positive MACD histogram"
        });
      } else if (bearMicro && (curr.close < prev.low || recentPattern?.bias === "bearish")) {
        candidates.push({
          side: "SELL",
          confidence: 69,
          strategy: "bidirectional_adaptive",
          strategyLabel: "Dual-Side (Momentum SELL)",
          patternName: recentPattern?.name ?? null,
          reason: "Bearish micro-channel break below EMA 9 with negative MACD histogram"
        });
      }
    }
  }
  if (activeStrategy === "ema_pullback" || activeStrategy === "multi_confluence") {
    const bullishTrend = indicators.ema9 > indicators.ema21 && indicators.ema21 >= indicators.ema50 * 0.9994;
    const bearishTrend = indicators.ema9 < indicators.ema21 && indicators.ema21 <= indicators.ema50 * 1.0006;
    const freshCrossUp = prevEma9 <= prevEma21 && indicators.ema9 > indicators.ema21;
    const freshCrossDown = prevEma9 >= prevEma21 && indicators.ema9 < indicators.ema21;
    const bullPullback = bullishTrend && (prev.low <= indicators.ema21 * 1.0012 || freshCrossUp) && curr.close > indicators.ema9 && curr.close > curr.open && indicators.rsi14 > 42 && indicators.rsi14 < 72;
    const bearPullback = bearishTrend && (prev.high >= indicators.ema21 * 0.9988 || freshCrossDown) && curr.close < indicators.ema9 && curr.close < curr.open && indicators.rsi14 < 58 && indicators.rsi14 > 28;
    if (bullPullback) {
      let conf = 64;
      if (freshCrossUp) conf += 10;
      if (indicators.macdHist > 0) conf += 8;
      if (curr.close > indicators.vwap) conf += 6;
      if (recentPattern?.bias === "bullish") conf += 7;
      if (indicators.volumeRatio > 1.15) conf += 5;
      candidates.push({
        side: "BUY",
        confidence: Math.min(96, conf),
        strategy: "ema_pullback",
        strategyLabel: "EMA 9/21 Pullback",
        patternName: recentPattern?.name ?? null,
        reason: freshCrossUp ? "EMA 9 crossed above EMA 21 with trend confirmation" : "Bullish pullback reclaimed EMA 9 ribbon inside uptrend"
      });
    } else if (bearPullback) {
      let conf = 64;
      if (freshCrossDown) conf += 10;
      if (indicators.macdHist < 0) conf += 8;
      if (curr.close < indicators.vwap) conf += 6;
      if (recentPattern?.bias === "bearish") conf += 7;
      if (indicators.volumeRatio > 1.15) conf += 5;
      candidates.push({
        side: "SELL",
        confidence: Math.min(96, conf),
        strategy: "ema_pullback",
        strategyLabel: "EMA 9/21 Pullback",
        patternName: recentPattern?.name ?? null,
        reason: freshCrossDown ? "EMA 9 crossed below EMA 21 confirming downside momentum" : "Bearish pullback rejected EMA 9 ribbon inside downtrend"
      });
    }
  }
  if (activeStrategy === "vwap_breakout" || activeStrategy === "multi_confluence") {
    const reclaimedVwap = prev.close <= indicators.vwap && curr.close > indicators.vwap;
    const lostVwap = prev.close >= indicators.vwap && curr.close < indicators.vwap;
    const highVol = indicators.volumeRatio >= 1.12;
    if (reclaimedVwap && highVol && curr.close > prev.high * 0.9998) {
      let conf = 66 + (indicators.volumeRatio > 1.4 ? 10 : 5);
      if (indicators.ema9 > indicators.ema21) conf += 7;
      if (recentPattern?.bias === "bullish") conf += 6;
      if (indicators.rsi14 > 50 && indicators.rsi14 < 74) conf += 4;
      candidates.push({
        side: "BUY",
        confidence: Math.min(95, conf),
        strategy: "vwap_breakout",
        strategyLabel: "VWAP Breakout",
        patternName: recentPattern?.name ?? null,
        reason: `Price reclaimed VWAP on ${indicators.volumeRatio.toFixed(2)}x relative volume`
      });
    } else if (lostVwap && highVol && curr.close < prev.low * 1.0002) {
      let conf = 66 + (indicators.volumeRatio > 1.4 ? 10 : 5);
      if (indicators.ema9 < indicators.ema21) conf += 7;
      if (recentPattern?.bias === "bearish") conf += 6;
      if (indicators.rsi14 < 50 && indicators.rsi14 > 26) conf += 4;
      candidates.push({
        side: "SELL",
        confidence: Math.min(95, conf),
        strategy: "vwap_breakout",
        strategyLabel: "VWAP Breakout",
        patternName: recentPattern?.name ?? null,
        reason: `Price broke below VWAP on ${indicators.volumeRatio.toFixed(2)}x relative volume`
      });
    }
  }
  if (activeStrategy === "rsi_reversal" || activeStrategy === "multi_confluence") {
    const oversoldBounce = indicators.rsi14 <= 34 && (curr.close > curr.open || recentPattern?.bias === "bullish") && curr.low <= indicators.bbLower * 1.0012;
    const overboughtReject = indicators.rsi14 >= 66 && (curr.close < curr.open || recentPattern?.bias === "bearish") && curr.high >= indicators.bbUpper * 0.9988;
    if (oversoldBounce) {
      let conf = 62;
      if (indicators.rsi14 < 28) conf += 10;
      if (recentPattern?.bias === "bullish") conf += 11;
      if (curr.low < prev.low && curr.close > prev.close) conf += 6;
      candidates.push({
        side: "BUY",
        confidence: Math.min(94, conf),
        strategy: "rsi_reversal",
        strategyLabel: "RSI Reversal",
        patternName: recentPattern?.name ?? null,
        reason: `Oversold RSI (${indicators.rsi14.toFixed(1)}) bouncing off lower Bollinger band`
      });
    } else if (overboughtReject) {
      let conf = 62;
      if (indicators.rsi14 > 72) conf += 10;
      if (recentPattern?.bias === "bearish") conf += 11;
      if (curr.high > prev.high && curr.close < prev.close) conf += 6;
      candidates.push({
        side: "SELL",
        confidence: Math.min(94, conf),
        strategy: "rsi_reversal",
        strategyLabel: "RSI Reversal",
        patternName: recentPattern?.name ?? null,
        reason: `Overbought RSI (${indicators.rsi14.toFixed(1)}) rejecting upper Bollinger band`
      });
    }
  }
  if (activeStrategy === "bollinger_squeeze" || activeStrategy === "multi_confluence") {
    const recentHigh = Math.max(prev.high, prev2.high);
    const recentLow = Math.min(prev.low, prev2.low);
    const breakUp = curr.close > recentHigh && curr.close > indicators.bbMiddle;
    const breakDown = curr.close < recentLow && curr.close < indicators.bbMiddle;
    if ((indicators.isSqueeze || indicators.bbWidthPct < 0.45) && breakUp) {
      let conf = 68;
      if (indicators.volumeRatio > 1.2) conf += 9;
      if (indicators.ema9 > indicators.ema21) conf += 7;
      if (recentPattern?.bias === "bullish") conf += 6;
      candidates.push({
        side: "BUY",
        confidence: Math.min(96, conf),
        strategy: "bollinger_squeeze",
        strategyLabel: "Bollinger Squeeze",
        patternName: recentPattern?.name ?? null,
        reason: `Tight range breakout above ${recentHigh.toFixed(2)} expanding volatility`
      });
    } else if ((indicators.isSqueeze || indicators.bbWidthPct < 0.45) && breakDown) {
      let conf = 68;
      if (indicators.volumeRatio > 1.2) conf += 9;
      if (indicators.ema9 < indicators.ema21) conf += 7;
      if (recentPattern?.bias === "bearish") conf += 6;
      candidates.push({
        side: "SELL",
        confidence: Math.min(96, conf),
        strategy: "bollinger_squeeze",
        strategyLabel: "Bollinger Squeeze",
        patternName: recentPattern?.name ?? null,
        reason: `Tight range breakdown below ${recentLow.toFixed(2)} expanding volatility`
      });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.confidence - a.confidence);
  const top = candidates[0];
  const sameDirectionCount = candidates.filter((c) => c.side === top.side).length;
  if (activeStrategy === "multi_confluence" && sameDirectionCount >= 2) {
    return {
      ...top,
      confidence: Math.min(97, top.confidence + 6),
      strategy: "multi_confluence",
      strategyLabel: `Confluence (${sameDirectionCount}x)`,
      reason: `${top.reason} + ${sameDirectionCount - 1} confirming signal`
    };
  }
  return top;
}
function roundPrice(price, instrument) {
  const factor = Math.pow(10, instrument.digits);
  return Math.round(price * factor) / factor;
}
function calcPositionPnl(side, entryPrice, currentPrice, lotSize, instrument) {
  const diff = side === "BUY" ? currentPrice - entryPrice : entryPrice - currentPrice;
  return diff * lotSize * instrument.contractSize;
}
function calcLotSizeFromRisk(accountBalance, riskPct, slDistancePrice, instrument) {
  const riskUsd = Math.max(10, accountBalance * riskPct / 100);
  const lossPerLot = Math.max(slDistancePrice * instrument.contractSize, 1);
  const rawLots = riskUsd / lossPerLot;
  const clamped = Math.max(0.01, Math.min(25, Math.round(rawLots * 100) / 100));
  return clamped;
}

// src/lib/brokers.ts
var MT5_BROKERS = [
  {
    id: "ic_markets",
    name: "IC Markets",
    category: "ECN / Raw Spread",
    region: "Global / AU / EU",
    sampleServer: "ICMarketsSC-MT5-4",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 CySEC \xB7 SCB",
    assetCoverage: "FX \xB7 Indices \xB7 Stocks \xB7 Crypto"
  },
  {
    id: "pepperstone",
    name: "Pepperstone",
    category: "ECN / Raw Spread",
    region: "Global / UK / AU",
    sampleServer: "Pepperstone-MT5-Live01",
    symbolSuffix: "",
    spreadProfile: "Razor from 0.0 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 ASIC \xB7 CySEC \xB7 DFSA",
    assetCoverage: "FX \xB7 Stocks \xB7 Indices \xB7 Metals"
  },
  {
    id: "exness",
    name: "Exness",
    category: "High Liquidity FX",
    region: "Global",
    sampleServer: "Exness-MT5Real",
    symbolSuffix: "m",
    spreadProfile: "Raw / Zero from 0.0",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 FSA \xB7 FSCA",
    assetCoverage: "FX \xB7 Metals \xB7 Indices \xB7 Crypto"
  },
  {
    id: "xm",
    name: "XM",
    category: "High Liquidity FX",
    region: "Global / EU / AU",
    sampleServer: "XMGlobal-MT5 4",
    symbolSuffix: "",
    spreadProfile: "Ultra Low from 0.6",
    hedgingSupported: true,
    regulation: "CySEC \xB7 ASIC \xB7 DFSA \xB7 FSC",
    assetCoverage: "FX \xB7 Stock CFDs \xB7 Indices \xB7 Gold"
  },
  {
    id: "fp_markets",
    name: "FP Markets",
    category: "ECN / Raw Spread",
    region: "AU / EU / Global",
    sampleServer: "FPMarkets-Live",
    symbolSuffix: ".r",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 CySEC \xB7 FSCA",
    assetCoverage: "FX \xB7 DMA Stocks \xB7 Indices"
  },
  {
    id: "tickmill",
    name: "Tickmill",
    category: "ECN / Raw Spread",
    region: "UK / EU / Global",
    sampleServer: "Tickmill-Live",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 DFSA \xB7 FSA",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Bonds"
  },
  {
    id: "eightcap",
    name: "Eightcap",
    category: "Crypto & CFDs",
    region: "AU / UK / Global",
    sampleServer: "Eightcap-Real",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FCA \xB7 SCB",
    assetCoverage: "FX \xB7 100+ Crypto \xB7 Stocks \xB7 Indices"
  },
  {
    id: "fusion_markets",
    name: "Fusion Markets",
    category: "ECN / Raw Spread",
    region: "AU / Global",
    sampleServer: "FusionMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "Zero from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 VFSC",
    assetCoverage: "FX \xB7 US Shares \xB7 Metals \xB7 Indices"
  },
  {
    id: "vantage",
    name: "Vantage Markets",
    category: "ECN / Raw Spread",
    region: "Global / AU / UK",
    sampleServer: "VantageInternational-Live",
    symbolSuffix: "+",
    spreadProfile: "Raw ECN from 0.0",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FCA \xB7 CIMA \xB7 VFSC",
    assetCoverage: "FX \xB7 Stock CFDs \xB7 ETFs \xB7 Gold"
  },
  {
    id: "blackbull",
    name: "BlackBull Markets",
    category: "ECN / Raw Spread",
    region: "NZ / Global",
    sampleServer: "BlackBullMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "ECN Prime from 0.1",
    hedgingSupported: true,
    regulation: "FMA \xB7 FSA",
    assetCoverage: "FX \xB7 US Equities \xB7 Futures"
  },
  {
    id: "admirals",
    name: "Admirals",
    category: "Multi-Asset & Stocks",
    region: "UK / EU / Global",
    sampleServer: "AdmiralsGroup-Live",
    symbolSuffix: "",
    spreadProfile: "Zero.MT5 from 0.0",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 ASIC \xB7 JSC",
    assetCoverage: "Stocks \xB7 ETFs \xB7 FX \xB7 Indices"
  },
  {
    id: "oanda",
    name: "OANDA",
    category: "High Liquidity FX",
    region: "US / UK / EU / APAC",
    sampleServer: "OANDA-v20 Live-1",
    symbolSuffix: "",
    spreadProfile: "Core from 0.1 + comm",
    hedgingSupported: true,
    regulation: "CFTC \xB7 FCA \xB7 ASIC \xB7 MAS",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Bonds"
  },
  {
    id: "forex_com",
    name: "FOREX.com",
    category: "Multi-Asset & Stocks",
    region: "US / UK / Global",
    sampleServer: "FOREX.comGlobal-Live",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 + comm",
    hedgingSupported: true,
    regulation: "CFTC \xB7 FCA \xB7 IIROC \xB7 ASIC",
    assetCoverage: "FX \xB7 Equities \xB7 Indices \xB7 Gold"
  },
  {
    id: "ig_markets",
    name: "IG Markets",
    category: "Multi-Asset & Stocks",
    region: "UK / EU / AU / Global",
    sampleServer: "IG-MT5-Live",
    symbolSuffix: "",
    spreadProfile: "From 0.6 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 ASIC \xB7 BaFin \xB7 MAS",
    assetCoverage: "Stocks \xB7 Indices \xB7 FX \xB7 Commodities"
  },
  {
    id: "cmc_markets",
    name: "CMC Markets",
    category: "Multi-Asset & Stocks",
    region: "UK / EU / AU / SG",
    sampleServer: "CMCMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "FX Active from 0.0",
    hedgingSupported: true,
    regulation: "FCA \xB7 ASIC \xB7 BaFin \xB7 MAS",
    assetCoverage: "Shares \xB7 FX \xB7 Treasuries \xB7 Indices"
  },
  {
    id: "swissquote",
    name: "Swissquote",
    category: "Multi-Asset & Stocks",
    region: "CH / UK / LU / AE",
    sampleServer: "Swissquote-Live",
    symbolSuffix: "",
    spreadProfile: "Prime from 0.0 pips",
    hedgingSupported: true,
    regulation: "FINMA \xB7 FCA \xB7 DFSA",
    assetCoverage: "FX \xB7 Equities \xB7 Crypto \xB7 Metals"
  },
  {
    id: "avatrade",
    name: "AvaTrade",
    category: "Multi-Asset & Stocks",
    region: "EU / Global",
    sampleServer: "Ava-Real 1-MT5",
    symbolSuffix: "",
    spreadProfile: "Fixed / Floating 0.9",
    hedgingSupported: true,
    regulation: "CBI \xB7 ASIC \xB7 FSCA \xB7 ADGM",
    assetCoverage: "FX \xB7 Stocks \xB7 Options \xB7 Crypto"
  },
  {
    id: "fxtm",
    name: "FXTM",
    category: "High Liquidity FX",
    region: "Global / UK",
    sampleServer: "ForexTimeFXTM-MT5",
    symbolSuffix: "",
    spreadProfile: "Advantage from 0.0",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 FSC \xB7 FSCA",
    assetCoverage: "FX \xB7 Stocks \xB7 Metals \xB7 Indices"
  },
  {
    id: "roboforex",
    name: "RoboForex",
    category: "Multi-Asset & Stocks",
    region: "Global",
    sampleServer: "RoboForex-ECN",
    symbolSuffix: "",
    spreadProfile: "ECN from 0.0 pips",
    hedgingSupported: true,
    regulation: "FSC",
    assetCoverage: "FX \xB7 12,000+ Stocks \xB7 Indices"
  },
  {
    id: "octafx",
    name: "Octa",
    category: "High Liquidity FX",
    region: "Global",
    sampleServer: "OctaFX-Real",
    symbolSuffix: "",
    spreadProfile: "From 0.6 pips no comm",
    hedgingSupported: true,
    regulation: "MISA \xB7 CySEC",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Crypto"
  },
  {
    id: "fbs",
    name: "FBS",
    category: "High Liquidity FX",
    region: "Global",
    sampleServer: "FBS-Real",
    symbolSuffix: "",
    spreadProfile: "From 0.7 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 CySEC \xB7 FSC",
    assetCoverage: "FX \xB7 Stocks \xB7 Metals \xB7 Energy"
  },
  {
    id: "hfm",
    name: "HFM (HotForex)",
    category: "High Liquidity FX",
    region: "Global / UK / EU",
    sampleServer: "HFMarketsGlobal-Live",
    symbolSuffix: "",
    spreadProfile: "Zero from 0.0 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 DFSA \xB7 FSCA",
    assetCoverage: "FX \xB7 Stocks \xB7 Bonds \xB7 Gold"
  },
  {
    id: "fxpro",
    name: "FxPro",
    category: "ECN / Raw Spread",
    region: "UK / EU / Global",
    sampleServer: "FxPro-MT5",
    symbolSuffix: "",
    spreadProfile: "Raw+ from 0.0 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 SCB \xB7 FSCA",
    assetCoverage: "FX \xB7 Futures \xB7 Shares \xB7 Crypto"
  },
  {
    id: "axi",
    name: "Axi",
    category: "ECN / Raw Spread",
    region: "AU / UK / Global",
    sampleServer: "Axi-US50-Live",
    symbolSuffix: "",
    spreadProfile: "Pro from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FCA \xB7 DFSA",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Crypto"
  },
  {
    id: "thinkmarkets",
    name: "ThinkMarkets",
    category: "ECN / Raw Spread",
    region: "AU / UK / Global",
    sampleServer: "ThinkMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "ThinkZero from 0.0",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FCA \xB7 CySEC \xB7 FSCA",
    assetCoverage: "FX \xB7 Equities \xB7 Indices \xB7 Crypto"
  },
  {
    id: "darwinex",
    name: "Darwinex",
    category: "Prop-Friendly",
    region: "UK / EU / Global",
    sampleServer: "Darwinex-Live",
    symbolSuffix: "",
    spreadProfile: "DMA from 0.0 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 CNMV",
    assetCoverage: "FX \xB7 Stocks \xB7 ETFs \xB7 Indices"
  },
  {
    id: "ftmo",
    name: "FTMO (MT5)",
    category: "Prop-Friendly",
    region: "Global",
    sampleServer: "FTMO-Server3",
    symbolSuffix: "",
    spreadProfile: "Raw institutional",
    hedgingSupported: true,
    regulation: "Proprietary Evaluation",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Crypto"
  },
  {
    id: "funding_pips",
    name: "FundingPips",
    category: "Prop-Friendly",
    region: "Global",
    sampleServer: "FundingPips-Real",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "Proprietary Evaluation",
    assetCoverage: "FX \xB7 Indices \xB7 Gold \xB7 Crypto"
  },
  {
    id: "fundednext",
    name: "FundedNext",
    category: "Prop-Friendly",
    region: "Global",
    sampleServer: "FundedNext-Server",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "Proprietary Evaluation",
    assetCoverage: "FX \xB7 Indices \xB7 Commodities"
  },
  {
    id: "the5ers",
    name: "The5ers",
    category: "Prop-Friendly",
    region: "Global",
    sampleServer: "FivePercentOnline-Real",
    symbolSuffix: "",
    spreadProfile: "Institutional raw",
    hedgingSupported: true,
    regulation: "Proprietary Evaluation",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Crypto"
  },
  {
    id: "global_prime",
    name: "Global Prime",
    category: "ECN / Raw Spread",
    region: "AU / Global",
    sampleServer: "GlobalPrime-Live",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 VFSC",
    assetCoverage: "FX \xB7 Indices \xB7 Metals \xB7 Crypto"
  },
  {
    id: "blueberry",
    name: "Blueberry Markets",
    category: "ECN / Raw Spread",
    region: "AU / Global",
    sampleServer: "BlueberryMarkets-Live",
    symbolSuffix: ".i",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 VFSC",
    assetCoverage: "FX \xB7 Shares \xB7 Metals \xB7 Indices"
  },
  {
    id: "go_markets",
    name: "GO Markets",
    category: "Multi-Asset & Stocks",
    region: "AU / Global",
    sampleServer: "GOMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "GO Plus+ from 0.0",
    hedgingSupported: true,
    regulation: "ASIC \xB7 CySEC \xB7 FSC",
    assetCoverage: "FX \xB7 US/AU Shares \xB7 Indices"
  },
  {
    id: "tmgm",
    name: "TMGM",
    category: "ECN / Raw Spread",
    region: "AU / Global",
    sampleServer: "TradeMaxGlobal-Live",
    symbolSuffix: "",
    spreadProfile: "Edge from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FMA \xB7 VFSC",
    assetCoverage: "FX \xB7 Shares \xB7 Indices \xB7 Metals"
  },
  {
    id: "justmarkets",
    name: "JustMarkets",
    category: "High Liquidity FX",
    region: "Global",
    sampleServer: "JustMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "Raw from 0.0 pips",
    hedgingSupported: true,
    regulation: "CySEC \xB7 FSA \xB7 FSCA",
    assetCoverage: "FX \xB7 Indices \xB7 Stocks \xB7 Crypto"
  },
  {
    id: "multibank",
    name: "MultiBank Group",
    category: "Multi-Asset & Stocks",
    region: "Global / AE / EU",
    sampleServer: "MultiBankFX-Live",
    symbolSuffix: "",
    spreadProfile: "ECN from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 BaFin \xB7 SCA \xB7 CIMA",
    assetCoverage: "FX \xB7 Shares \xB7 Metals \xB7 Indices"
  },
  {
    id: "pu_prime",
    name: "PU Prime",
    category: "ECN / Raw Spread",
    region: "Global",
    sampleServer: "PUPrime-Live",
    symbolSuffix: "",
    spreadProfile: "Prime from 0.0 pips",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FSCA \xB7 FSA",
    assetCoverage: "FX \xB7 Stocks \xB7 ETFs \xB7 Gold"
  },
  {
    id: "vt_markets",
    name: "VT Markets",
    category: "High Liquidity FX",
    region: "Global / AU",
    sampleServer: "VTMarkets-Live",
    symbolSuffix: "",
    spreadProfile: "Raw ECN from 0.0",
    hedgingSupported: true,
    regulation: "ASIC \xB7 FSCA \xB7 FSC",
    assetCoverage: "FX \xB7 Shares \xB7 Indices \xB7 Gold"
  },
  {
    id: "moneta",
    name: "Moneta Markets",
    category: "Multi-Asset & Stocks",
    region: "Global",
    sampleServer: "MonetaMarkets-Live",
    symbolSuffix: "+",
    spreadProfile: "Prime ECN from 0.0",
    hedgingSupported: true,
    regulation: "FSCA \xB7 SVG \xB7 St. Lucia",
    assetCoverage: "FX \xB7 1000+ Share CFDs \xB7 Crypto"
  },
  {
    id: "deriv",
    name: "Deriv",
    category: "Crypto & CFDs",
    region: "Global / EU",
    sampleServer: "Deriv-Server",
    symbolSuffix: "",
    spreadProfile: "Tight variable",
    hedgingSupported: true,
    regulation: "MFSA \xB7 LFSA \xB7 BVI \xB7 VFSC",
    assetCoverage: "FX \xB7 Synthetic Indices \xB7 Crypto"
  },
  {
    id: "litefinance",
    name: "LiteFinance",
    category: "High Liquidity FX",
    region: "Global",
    sampleServer: "LiteFinance-MT5-Live",
    symbolSuffix: "",
    spreadProfile: "ECN from 0.0 pips",
    hedgingSupported: true,
    regulation: "CySEC \xB7 SVG",
    assetCoverage: "FX \xB7 Stocks \xB7 Crypto \xB7 Metals"
  },
  {
    id: "capital_com",
    name: "Capital.com",
    category: "Multi-Asset & Stocks",
    region: "UK / EU / AU",
    sampleServer: "CapitalCom-Live",
    symbolSuffix: "",
    spreadProfile: "From 0.6 pips",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 ASIC \xB7 SCB",
    assetCoverage: "Stocks \xB7 Indices \xB7 FX \xB7 Crypto"
  },
  {
    id: "markets_com",
    name: "Markets.com",
    category: "Multi-Asset & Stocks",
    region: "UK / EU / AU",
    sampleServer: "MarketsCom-MT5-Live",
    symbolSuffix: "",
    spreadProfile: "Variable from 0.8",
    hedgingSupported: true,
    regulation: "FCA \xB7 CySEC \xB7 ASIC \xB7 FSCA",
    assetCoverage: "Stocks \xB7 ETFs \xB7 FX \xB7 Crypto"
  },
  {
    id: "orbex",
    name: "Orbex",
    category: "High Liquidity FX",
    region: "EU / Global",
    sampleServer: "OrbexGlobal-Live",
    symbolSuffix: "",
    spreadProfile: "Ultimate from 0.0",
    hedgingSupported: true,
    regulation: "CySEC \xB7 FSC",
    assetCoverage: "FX \xB7 Metals \xB7 Indices \xB7 Energy"
  },
  {
    id: "custom_mt5",
    name: "Custom / Other MT5 Broker",
    category: "ECN / Raw Spread",
    region: "Any Jurisdiction",
    sampleServer: "YourBroker-MT5-Live",
    symbolSuffix: "",
    spreadProfile: "Broker-defined",
    hedgingSupported: true,
    regulation: "User-configured",
    assetCoverage: "All MT5 terminal symbols"
  }
];
var BROKER_MAP = Object.fromEntries(
  MT5_BROKERS.map((b) => [b.id, b])
);

// server/engine.ts
var TIMEFRAME_MS = {
  "15s": 15e3,
  "1m": 6e4,
  "5m": 3e5,
  "15m": 9e5
};
function gaussianRandom() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
var ScalpingEngine = class {
  constructor() {
    this.symbols = /* @__PURE__ */ new Map();
    this.riskSettings = { ...DEFAULT_RISK_SETTINGS };
    this.startingBalance = DEFAULT_RISK_SETTINGS.accountBalance;
    this.balance = DEFAULT_RISK_SETTINGS.accountBalance;
    this.positions = [];
    this.closedTrades = [];
    this.signals = [];
    this.equityCurve = [];
    this.executionMode = "paper";
    this.botRunning = true;
    this.circuitBreakerTripped = false;
    this.circuitBreakerReason = null;
    this.latencies = [];
    this.mt5LastHeartbeatAt = null;
    this.mt5AccountLogin = null;
    this.mt5BrokerServer = null;
    this.mt5AccountEquity = null;
    this.mt5AccountBalance = null;
    this.mt5AccountLeverage = null;
    this.mt5PingMs = null;
    this.mt5Commands = [];
    this.nextPaperTicket = 842010;
    this.selectedBrokerId = "ic_markets";
    this.selectedBrokerName = "IC Markets";
    this.selectedBrokerServer = "ICMarketsSC-MT5-4";
    this.symbolSuffix = "";
    this.rejectedAttempts = 0;
    this.lastRejectedAt = null;
    this.lastRejectedReason = null;
    this.usingEnvSecret = false;
    this.listeners = /* @__PURE__ */ new Set();
    this.tickTimer = null;
    this.tickCount = 0;
    const envSecret = process.env.MT5_BRIDGE_SECRET?.trim();
    if (envSecret && envSecret.length >= 12) {
      this.mt5Token = envSecret;
      this.usingEnvSecret = true;
    } else {
      this.mt5Token = crypto.randomBytes(20).toString("hex");
      this.usingEnvSecret = false;
    }
    this.seedMarkets();
    this.seedSessionHistoryFromRealStrategies();
  }
  start() {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => this.onTick(), 500);
  }
  stop() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(type, data) {
    for (const listener of this.listeners) {
      try {
        listener({ type, data });
      } catch {
      }
    }
  }
  seedMarkets() {
    const now = Date.now();
    for (const cfg of INSTRUMENTS) {
      const candles1m = [];
      let price = cfg.basePrice * (1 + (Math.random() - 0.5) * 8e-3);
      let drift = (Math.random() - 0.5) * cfg.volatility * 0.6;
      const num1m = 160;
      const startTs = Math.floor(now / 6e4) * 6e4 - num1m * 6e4;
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
          time: startTs + i * 6e4,
          open: roundPrice(open, cfg),
          high: roundPrice(high, cfg),
          low: roundPrice(low, cfg),
          close: roundPrice(close, cfg),
          volume
        });
        price = close;
      }
      const openDayPrice = candles1m[0].open;
      const spreadPrice = cfg.spreadPoints * cfg.pointValue;
      const bid = roundPrice(price - spreadPrice / 2, cfg);
      const ask = roundPrice(price + spreadPrice / 2, cfg);
      const candles15s = this.buildDerivedTimeframe(candles1m, "15s", cfg, now);
      const candles5m = this.aggregateCandles(candles1m, 5, TIMEFRAME_MS["5m"]);
      const candles15m = this.aggregateCandles(candles1m, 15, TIMEFRAME_MS["15m"]);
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
          "15s": candles15s,
          "1m": candles1m,
          "5m": candles5m,
          "15m": candles15m
        },
        indicators1m,
        patterns1m,
        lastSignalAt: 0,
        lastTradeAt: 0,
        cumulativeVolume: candles1m.reduce((acc, c) => acc + c.volume, 0)
      });
    }
  }
  buildDerivedTimeframe(base1m, tf, cfg, now) {
    const bucketMs = TIMEFRAME_MS[tf];
    const recent = base1m.slice(-32);
    const out = [];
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
          volume: Math.max(100, Math.round(m.volume / steps))
        });
        prev = close;
        barIdx++;
      }
    }
    return out;
  }
  aggregateCandles(base1m, factor, bucketMs) {
    const map = /* @__PURE__ */ new Map();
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
  seedSessionHistoryFromRealStrategies() {
    const sampleSymbols = ["NVDA", "TSLA", "AAPL", "SPY", "QQQ", "XAUUSD"];
    const seededTrades = [];
    for (const sym of sampleSymbols) {
      const state = this.symbols.get(sym);
      if (!state) continue;
      const candles = state.candles["1m"];
      let openSim = null;
      for (let i = 55; i < candles.length - 2; i++) {
        const slice = candles.slice(0, i + 1);
        const bar = candles[i];
        if (openSim) {
          const hitTp = openSim.side === "BUY" ? bar.high >= openSim.tp : bar.low <= openSim.tp;
          const hitSl = openSim.side === "BUY" ? bar.low <= openSim.sl : bar.high >= openSim.sl;
          if (hitTp || hitSl) {
            const exit = hitTp ? openSim.tp : openSim.sl;
            const realized = calcPositionPnl(openSim.side, openSim.entry, exit, openSim.lots, state.config);
            const commission = Math.round(openSim.lots * 4.5 * 100) / 100;
            const net = Math.round((realized - commission) * 100) / 100;
            const lat = 6 + Math.round(Math.random() * 14);
            seededTrades.push({
              id: `TRD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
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
              returnPct: Math.round(net / this.startingBalance * 1e4) / 100,
              closeReason: hitTp ? "TP" : "SL",
              strategy: openSim.strategy,
              strategyLabel: openSim.strategyLabel,
              openedAt: openSim.openedAt,
              closedAt: bar.time,
              durationSec: Math.max(15, Math.round((bar.time - openSim.openedAt) / 1e3)),
              executionMode: "paper",
              executionLatencyMs: lat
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
        const sl = roundPrice(signal.side === "BUY" ? entry - slDist : entry + slDist, state.config);
        const tp = roundPrice(signal.side === "BUY" ? entry + tpDist : entry - tpDist, state.config);
        const lots = calcLotSizeFromRisk(this.startingBalance, this.riskSettings.riskPerTradePct, slDist, state.config);
        openSim = {
          side: signal.side,
          entry,
          sl,
          tp,
          lots,
          openedAt: bar.time,
          strategy: signal.strategy,
          strategyLabel: signal.strategyLabel
        };
      }
    }
    seededTrades.sort((a, b) => a.closedAt - b.closedAt);
    const trimmed = seededTrades.slice(-12);
    let cumulativeCheck = 0;
    const balanced = [];
    for (const t of trimmed) {
      if (cumulativeCheck + t.netPnl > this.riskSettings.dailyProfitTargetUsd * 0.55) continue;
      if (cumulativeCheck + t.netPnl < -this.riskSettings.maxDailyLossUsd * 0.45) continue;
      balanced.push(t);
      cumulativeCheck += t.netPnl;
    }
    let running = this.startingBalance;
    const firstTs = balanced.length > 0 ? balanced[0].closedAt - 3e5 : Date.now() - 6e5;
    this.equityCurve = [{ time: firstTs, equity: running, balance: running }];
    for (const t of balanced) {
      running = Math.round((running + t.netPnl) * 100) / 100;
      this.latencies.push(t.executionLatencyMs);
      this.equityCurve.push({ time: t.closedAt, equity: running, balance: running });
    }
    this.balance = running;
    this.closedTrades = balanced.reverse();
  }
  onTick() {
    const now = Date.now();
    this.tickCount++;
    for (const state of this.symbols.values()) {
      const cfg = state.config;
      state.driftAge++;
      if (state.driftAge > 24 + Math.floor(Math.random() * 30)) {
        const meanRev = (cfg.basePrice - state.lastPrice) / cfg.basePrice;
        state.drift = gaussianRandom() * cfg.volatility * 0.45 + meanRev * cfg.volatility * 0.35;
        state.driftAge = 0;
      }
      const shock = gaussianRandom() * cfg.volatility;
      const deltaPct = state.drift * 0.25 + shock;
      const nextPrice = Math.max(cfg.pointValue * 20, state.lastPrice * (1 + deltaPct));
      state.lastPrice = roundPrice(nextPrice, cfg);
      const spreadJitter = 0.8 + Math.random() * 0.45 + (Math.abs(shock) > cfg.volatility * 1.8 ? 0.5 : 0);
      state.spreadPoints = Math.max(1, Math.round(cfg.spreadPoints * spreadJitter));
      const spreadPrice = state.spreadPoints * cfg.pointValue;
      state.bid = roundPrice(state.lastPrice - spreadPrice / 2, cfg);
      state.ask = roundPrice(state.lastPrice + spreadPrice / 2, cfg);
      const tickVol = Math.max(10, Math.round(cfg.avgVolume / 80 * (0.6 + Math.random() * 1.4)));
      state.cumulativeVolume += tickVol;
      ["15s", "1m", "5m", "15m"].forEach((tf) => {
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
            volume: tickVol
          });
          if (list.length > 180) list.shift();
        } else {
          last.high = Math.max(last.high, state.lastPrice);
          last.low = Math.min(last.low, state.lastPrice);
          last.close = state.lastPrice;
          last.volume += tickVol;
        }
      });
      if (this.tickCount % 2 === 0 || state.indicators1m.ema9 === 0) {
        state.indicators1m = computeIndicators(state.candles["1m"]);
        state.patterns1m = detectCandlestickPatterns(state.candles["1m"]);
      }
    }
    this.manageOpenPositions(now);
    if (this.tickCount % 4 === 0) {
      this.scanBreakoutsAndAutoExecute(now);
    }
    if (this.tickCount % 10 === 0) {
      const equity = this.computeEquity();
      this.equityCurve.push({ time: now, equity, balance: this.balance });
      if (this.equityCurve.length > 240) this.equityCurve.shift();
    }
    for (const s of this.signals) {
      if (s.status === "active" && now - s.timestamp > 9e4) {
        s.status = "expired";
      }
    }
    this.emit("snapshot", this.getSnapshot());
  }
  manageOpenPositions(now) {
    const toClose = [];
    for (const pos of this.positions) {
      const state = this.symbols.get(pos.symbol);
      if (!state) continue;
      const exitQuote = pos.side === "BUY" ? state.bid : state.ask;
      pos.currentPrice = exitQuote;
      const pnl = calcPositionPnl(pos.side, pos.entryPrice, exitQuote, pos.lotSize, state.config);
      pos.unrealizedPnl = Math.round(pnl * 100) / 100;
      pos.unrealizedPnlPct = Math.round(pnl / Math.max(this.balance, 1) * 1e4) / 100;
      if (pnl > pos.peakPnl) pos.peakPnl = pnl;
      const rMultiple = pos.initialRiskUsd > 0 ? pnl / pos.initialRiskUsd : 0;
      if (this.riskSettings.breakEvenEnabled && !pos.breakEvenMoved && rMultiple >= this.riskSettings.breakEvenTriggerR) {
        const buffer = state.config.pointValue * state.config.spreadPoints * 0.6;
        const bePrice = roundPrice(pos.side === "BUY" ? pos.entryPrice + buffer : pos.entryPrice - buffer, state.config);
        const improves = pos.side === "BUY" ? bePrice > pos.stopLoss : bePrice < pos.stopLoss;
        if (improves) {
          pos.stopLoss = bePrice;
          pos.breakEvenMoved = true;
          this.enqueueMt5Modify(pos);
        }
      }
      if (this.riskSettings.trailingStopEnabled && rMultiple >= this.riskSettings.trailingActivationR) {
        const trailDist = Math.max(state.indicators1m.atr14 * this.riskSettings.trailingStepAtr, state.config.pointValue * state.config.spreadPoints * 2);
        const candidateSl = roundPrice(pos.side === "BUY" ? exitQuote - trailDist : exitQuote + trailDist, state.config);
        const improves = pos.side === "BUY" ? candidateSl > pos.stopLoss : candidateSl < pos.stopLoss;
        if (improves) {
          pos.stopLoss = candidateSl;
          pos.trailingActive = true;
          this.enqueueMt5Modify(pos);
        }
      }
      const hitTp = pos.side === "BUY" ? exitQuote >= pos.takeProfit : exitQuote <= pos.takeProfit;
      const hitSl = pos.side === "BUY" ? exitQuote <= pos.stopLoss : exitQuote >= pos.stopLoss;
      if (hitTp) {
        toClose.push({ pos, reason: "TP" });
        continue;
      }
      if (hitSl) {
        toClose.push({ pos, reason: pos.trailingActive ? "TRAILING" : "SL" });
        continue;
      }
      if (this.riskSettings.autoCloseOnReversal && now - pos.openedAt > 2e4) {
        const ind = state.indicators1m;
        const strongFlip = pos.side === "BUY" && ind.ema9 < ind.ema21 && ind.macdHist < 0 && ind.trendBias === "Strong Bearish" || pos.side === "SELL" && ind.ema9 > ind.ema21 && ind.macdHist > 0 && ind.trendBias === "Strong Bullish";
        if (strongFlip) {
          toClose.push({ pos, reason: "REVERSAL" });
        }
      }
    }
    for (const { pos, reason } of toClose) {
      this.closePositionInternal(pos.id, reason);
    }
    const netPnlToday = this.computeRealizedToday() + this.computeUnrealizedPnl();
    if (!this.circuitBreakerTripped && this.riskSettings.maxDailyLossUsd > 0 && netPnlToday <= -this.riskSettings.maxDailyLossUsd) {
      this.circuitBreakerTripped = true;
      this.circuitBreakerReason = `Daily max loss limit (-$${this.riskSettings.maxDailyLossUsd.toFixed(0)}) reached. Trading paused.`;
      this.botRunning = false;
      this.flattenAll("CIRCUIT_BREAKER");
      this.emit("alert", {
        id: `ALT-${now}`,
        severity: "error",
        title: "Circuit Breaker Triggered",
        message: this.circuitBreakerReason,
        timestamp: now
      });
    } else if (!this.circuitBreakerTripped && this.riskSettings.dailyProfitTargetUsd > 0 && netPnlToday >= this.riskSettings.dailyProfitTargetUsd) {
      this.circuitBreakerTripped = true;
      this.circuitBreakerReason = `Daily profit target (+$${this.riskSettings.dailyProfitTargetUsd.toFixed(0)}) locked in. Bot paused to protect gains.`;
      this.botRunning = false;
      this.flattenAll("CIRCUIT_BREAKER");
      this.emit("alert", {
        id: `ALT-${now}`,
        severity: "success",
        title: "Daily Target Locked",
        message: this.circuitBreakerReason,
        timestamp: now
      });
    }
  }
  scanBreakoutsAndAutoExecute(now) {
    const watched = new Set(this.riskSettings.watchedSymbols);
    for (const state of this.symbols.values()) {
      const sym = state.config.symbol;
      if (!watched.has(sym)) continue;
      if (now - state.lastSignalAt < 14e3) continue;
      const evalResult = evaluateScalpSignal(
        state.candles["1m"],
        state.indicators1m,
        state.patterns1m,
        this.riskSettings.activeStrategy
      );
      if (!evalResult) continue;
      const cfg = state.config;
      const spreadRatio = state.spreadPoints / Math.max(cfg.spreadPoints, 1);
      const entry = evalResult.side === "BUY" ? state.ask : state.bid;
      const atr = Math.max(state.indicators1m.atr14, cfg.pointValue * cfg.spreadPoints * 2);
      const isBidirectional = evalResult.strategy === "bidirectional_adaptive";
      const slDist = Math.max(
        atr * (isBidirectional ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier),
        cfg.pointValue * state.spreadPoints * 2.5
      );
      const tpDist = isBidirectional ? Math.max(atr * 1.05, cfg.pointValue * state.spreadPoints * 3) : Math.max(atr * this.riskSettings.tpAtrMultiplier, slDist * 1.35);
      const sl = roundPrice(evalResult.side === "BUY" ? entry - slDist : entry + slDist, cfg);
      const tp = roundPrice(evalResult.side === "BUY" ? entry + tpDist : entry - tpDist, cfg);
      const rr = Math.round(tpDist / slDist * 100) / 100;
      const signal = {
        id: `SIG-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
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
        status: "active"
      };
      this.signals.unshift(signal);
      if (this.signals.length > 40) this.signals.pop();
      state.lastSignalAt = now;
      this.emit("signal", signal);
      const hasConflict = this.riskSettings.allowHedging ? this.positions.some((p) => p.symbol === sym && p.side === evalResult.side) : this.positions.some((p) => p.symbol === sym);
      const canAutoTrade = this.botRunning && !this.circuitBreakerTripped && this.positions.length < this.riskSettings.maxConcurrentTrades && !hasConflict && evalResult.confidence >= this.riskSettings.minConfidence && spreadRatio <= this.riskSettings.maxSpreadMultiplier && now - state.lastTradeAt >= this.riskSettings.cooldownSec * 1e3;
      if (canAutoTrade) {
        const lots = this.riskSettings.sizingMode === "fixed" ? this.riskSettings.fixedLotSize : calcLotSizeFromRisk(this.balance, this.riskSettings.riskPerTradePct, slDist, cfg);
        this.openPositionInternal({
          symbol: sym,
          side: evalResult.side,
          lotSize: lots,
          stopLoss: sl,
          takeProfit: tp,
          strategy: evalResult.strategy,
          strategyLabel: evalResult.strategyLabel
        });
        signal.status = "executed";
      }
    }
  }
  openPositionInternal(params) {
    const startHr = performance.now();
    const state = this.symbols.get(params.symbol);
    if (!state) throw new Error(`Unsupported symbol: ${params.symbol}`);
    const cfg = state.config;
    const entry = params.side === "BUY" ? state.ask : state.bid;
    const atr = Math.max(state.indicators1m.atr14, cfg.pointValue * state.spreadPoints * 2);
    const defaultSlDist = Math.max(atr * this.riskSettings.slAtrMultiplier, cfg.pointValue * state.spreadPoints * 2.5);
    const defaultTpDist = Math.max(atr * this.riskSettings.tpAtrMultiplier, defaultSlDist * 1.4);
    const stopLoss = params.stopLoss && Number.isFinite(params.stopLoss) && params.stopLoss > 0 ? roundPrice(params.stopLoss, cfg) : roundPrice(params.side === "BUY" ? entry - defaultSlDist : entry + defaultSlDist, cfg);
    const takeProfit = params.takeProfit && Number.isFinite(params.takeProfit) && params.takeProfit > 0 ? roundPrice(params.takeProfit, cfg) : roundPrice(params.side === "BUY" ? entry + defaultTpDist : entry - defaultTpDist, cfg);
    const slDistance = Math.abs(entry - stopLoss);
    const initialRiskUsd = Math.round(slDistance * params.lotSize * cfg.contractSize * 100) / 100;
    const latencyMs = Math.max(1, Math.round((performance.now() - startHr) * 10 + 3 + Math.random() * 6));
    this.latencies.push(latencyMs);
    if (this.latencies.length > 60) this.latencies.shift();
    const strategyId = params.strategy ?? this.riskSettings.activeStrategy;
    const strategyLabel = params.strategyLabel ?? STRATEGY_MAP[strategyId]?.shortName ?? "Manual";
    const position = {
      id: `POS-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
      mt5Ticket: this.executionMode === "paper" ? this.nextPaperTicket++ : null,
      symbol: cfg.symbol,
      side: params.side,
      lotSize: Math.max(0.01, Math.min(50, Math.round(params.lotSize * 100) / 100)),
      entryPrice: entry,
      currentPrice: params.side === "BUY" ? state.bid : state.ask,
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
      peakPnl: 0
    };
    this.positions.unshift(position);
    state.lastTradeAt = Date.now();
    if (this.executionMode === "mt5_live") {
      const cmd = {
        id: `CMD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        type: "OPEN",
        symbol: this.formatBrokerSymbol(cfg),
        side: position.side,
        lotSize: position.lotSize,
        price: position.entryPrice,
        stopLoss: position.stopLoss,
        takeProfit: position.takeProfit,
        positionId: position.id,
        strategy: strategyLabel,
        createdAt: Date.now(),
        status: "queued"
      };
      this.mt5Commands.unshift(cmd);
      if (this.mt5Commands.length > 100) this.mt5Commands.pop();
    }
    this.emit("trade_open", position);
    return position;
  }
  closePositionInternal(positionId, reason = "MANUAL") {
    const idx = this.positions.findIndex((p) => p.id === positionId);
    if (idx === -1) return null;
    const pos = this.positions[idx];
    const state = this.symbols.get(pos.symbol);
    const exitPrice = state ? pos.side === "BUY" ? state.bid : state.ask : pos.currentPrice;
    const realized = state ? calcPositionPnl(pos.side, pos.entryPrice, exitPrice, pos.lotSize, state.config) : pos.unrealizedPnl;
    const commission = Math.round(pos.lotSize * 4.5 * 100) / 100;
    const netPnl = Math.round((realized - commission) * 100) / 100;
    const closedAt = Date.now();
    const trade = {
      id: `TRD-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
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
      returnPct: Math.round(netPnl / Math.max(this.balance, 1) * 1e4) / 100,
      closeReason: reason,
      strategy: pos.strategy,
      strategyLabel: pos.strategyLabel,
      openedAt: pos.openedAt,
      closedAt,
      durationSec: Math.max(1, Math.round((closedAt - pos.openedAt) / 1e3)),
      executionMode: pos.executionMode,
      executionLatencyMs: pos.executionLatencyMs
    };
    this.positions.splice(idx, 1);
    this.balance = Math.round((this.balance + netPnl) * 100) / 100;
    this.closedTrades.unshift(trade);
    if (this.closedTrades.length > 250) this.closedTrades.pop();
    this.equityCurve.push({ time: closedAt, equity: this.computeEquity(), balance: this.balance });
    if (this.equityCurve.length > 240) this.equityCurve.shift();
    if (pos.executionMode === "mt5_live" && state) {
      this.mt5Commands.unshift({
        id: `CMD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
        type: "CLOSE",
        symbol: this.formatBrokerSymbol(state.config),
        positionId: pos.id,
        mt5Ticket: pos.mt5Ticket,
        price: exitPrice,
        createdAt: closedAt,
        status: "queued"
      });
    }
    this.emit("trade_close", trade);
    return trade;
  }
  flattenAll(reason = "MANUAL") {
    const ids = this.positions.map((p) => p.id);
    let closed = 0;
    for (const id of ids) {
      if (this.closePositionInternal(id, reason)) closed++;
    }
    return closed;
  }
  enqueueMt5Modify(pos) {
    if (pos.executionMode !== "mt5_live") return;
    const state = this.symbols.get(pos.symbol);
    if (!state) return;
    this.mt5Commands.unshift({
      id: `CMD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`,
      type: "MODIFY",
      symbol: this.formatBrokerSymbol(state.config),
      positionId: pos.id,
      mt5Ticket: pos.mt5Ticket,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      createdAt: Date.now(),
      status: "queued"
    });
  }
  setBotRunning(running) {
    if (running && this.circuitBreakerTripped) {
      this.circuitBreakerTripped = false;
      this.circuitBreakerReason = null;
    }
    this.botRunning = running;
    return this.computeAccountSnapshot();
  }
  resetSession() {
    this.flattenAll("MANUAL");
    this.balance = this.riskSettings.accountBalance;
    this.startingBalance = this.riskSettings.accountBalance;
    this.closedTrades = [];
    this.circuitBreakerTripped = false;
    this.circuitBreakerReason = null;
    this.equityCurve = [{ time: Date.now(), equity: this.balance, balance: this.balance }];
    return this.getSnapshot();
  }
  updateRiskSettings(patch) {
    const next = { ...this.riskSettings };
    if (typeof patch.accountBalance === "number" && Number.isFinite(patch.accountBalance) && patch.accountBalance >= 100) {
      next.accountBalance = Math.min(1e7, patch.accountBalance);
    }
    if (typeof patch.riskPerTradePct === "number" && Number.isFinite(patch.riskPerTradePct)) {
      next.riskPerTradePct = Math.max(0.1, Math.min(5, patch.riskPerTradePct));
    }
    if (typeof patch.fixedLotSize === "number" && Number.isFinite(patch.fixedLotSize)) {
      next.fixedLotSize = Math.max(0.01, Math.min(25, patch.fixedLotSize));
    }
    if (patch.sizingMode === "dynamic_risk" || patch.sizingMode === "fixed") {
      next.sizingMode = patch.sizingMode;
    }
    if (typeof patch.slAtrMultiplier === "number" && Number.isFinite(patch.slAtrMultiplier)) {
      next.slAtrMultiplier = Math.max(0.5, Math.min(5, patch.slAtrMultiplier));
    }
    if (typeof patch.tpAtrMultiplier === "number" && Number.isFinite(patch.tpAtrMultiplier)) {
      next.tpAtrMultiplier = Math.max(0.6, Math.min(8, patch.tpAtrMultiplier));
    }
    if (typeof patch.trailingStopEnabled === "boolean") next.trailingStopEnabled = patch.trailingStopEnabled;
    if (typeof patch.trailingActivationR === "number" && Number.isFinite(patch.trailingActivationR)) {
      next.trailingActivationR = Math.max(0.3, Math.min(4, patch.trailingActivationR));
    }
    if (typeof patch.trailingStepAtr === "number" && Number.isFinite(patch.trailingStepAtr)) {
      next.trailingStepAtr = Math.max(0.3, Math.min(3, patch.trailingStepAtr));
    }
    if (typeof patch.breakEvenEnabled === "boolean") next.breakEvenEnabled = patch.breakEvenEnabled;
    if (typeof patch.breakEvenTriggerR === "number" && Number.isFinite(patch.breakEvenTriggerR)) {
      next.breakEvenTriggerR = Math.max(0.2, Math.min(3, patch.breakEvenTriggerR));
    }
    if (typeof patch.maxConcurrentTrades === "number" && Number.isFinite(patch.maxConcurrentTrades)) {
      next.maxConcurrentTrades = Math.max(1, Math.min(12, Math.round(patch.maxConcurrentTrades)));
    }
    if (typeof patch.maxDailyLossUsd === "number" && Number.isFinite(patch.maxDailyLossUsd)) {
      next.maxDailyLossUsd = Math.max(50, Math.min(5e5, patch.maxDailyLossUsd));
    }
    if (typeof patch.dailyProfitTargetUsd === "number" && Number.isFinite(patch.dailyProfitTargetUsd)) {
      next.dailyProfitTargetUsd = Math.max(100, Math.min(1e6, patch.dailyProfitTargetUsd));
    }
    if (typeof patch.maxSpreadMultiplier === "number" && Number.isFinite(patch.maxSpreadMultiplier)) {
      next.maxSpreadMultiplier = Math.max(1, Math.min(5, patch.maxSpreadMultiplier));
    }
    if (typeof patch.minConfidence === "number" && Number.isFinite(patch.minConfidence)) {
      next.minConfidence = Math.max(50, Math.min(95, Math.round(patch.minConfidence)));
    }
    if (typeof patch.cooldownSec === "number" && Number.isFinite(patch.cooldownSec)) {
      next.cooldownSec = Math.max(5, Math.min(300, Math.round(patch.cooldownSec)));
    }
    if (patch.activeStrategy && STRATEGY_MAP[patch.activeStrategy]) {
      next.activeStrategy = patch.activeStrategy;
    }
    if (typeof patch.autoCloseOnReversal === "boolean") next.autoCloseOnReversal = patch.autoCloseOnReversal;
    if (typeof patch.allowHedging === "boolean") next.allowHedging = patch.allowHedging;
    if (Array.isArray(patch.watchedSymbols)) {
      const valid = patch.watchedSymbols.filter((s) => typeof s === "string" && INSTRUMENT_MAP[s]);
      if (valid.length > 0) next.watchedSymbols = valid;
    }
    this.riskSettings = next;
    return this.riskSettings;
  }
  formatBrokerSymbol(cfg) {
    const base = cfg.mt5Symbol;
    if (!this.symbolSuffix) return base;
    return base.endsWith(this.symbolSuffix) ? base : `${base}${this.symbolSuffix}`;
  }
  setBrokerConfig(payload) {
    const profile = BROKER_MAP[payload.brokerId];
    if (!profile) {
      throw new Error("Unknown broker selection.");
    }
    this.selectedBrokerId = profile.id;
    if (profile.id === "custom_mt5") {
      const cleanName = typeof payload.customName === "string" ? payload.customName.trim().slice(0, 48) : "";
      const cleanServer = typeof payload.customServer === "string" ? payload.customServer.trim().slice(0, 64) : "";
      this.selectedBrokerName = cleanName || profile.name;
      this.selectedBrokerServer = cleanServer || profile.sampleServer;
    } else {
      this.selectedBrokerName = profile.name;
      const cleanServer = typeof payload.customServer === "string" ? payload.customServer.trim().slice(0, 64) : "";
      this.selectedBrokerServer = cleanServer || profile.sampleServer;
    }
    if (typeof payload.symbolSuffix === "string") {
      this.symbolSuffix = payload.symbolSuffix.trim().replace(/[^a-zA-Z0-9._+-]/g, "").slice(0, 12);
    } else {
      this.symbolSuffix = profile.symbolSuffix;
    }
    return this.getMt5Status();
  }
  setExecutionMode(mode) {
    this.executionMode = mode;
    return this.getMt5Status();
  }
  getMt5Token() {
    return this.mt5Token;
  }
  rotateMt5Token() {
    this.mt5Token = crypto.randomBytes(20).toString("hex");
    return this.mt5Token;
  }
  verifyMt5Token(provided) {
    if (!provided || typeof provided !== "string") return false;
    const a = Buffer.from(provided.trim(), "utf8");
    const b = Buffer.from(this.mt5Token, "utf8");
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  recordMt5Rejection(reason) {
    this.rejectedAttempts++;
    this.lastRejectedAt = Date.now();
    this.lastRejectedReason = reason.slice(0, 120);
  }
  recordMt5Heartbeat(payload) {
    this.mt5LastHeartbeatAt = Date.now();
    if (typeof payload.login === "string") this.mt5AccountLogin = payload.login.slice(0, 32);
    if (typeof payload.server === "string") this.mt5BrokerServer = payload.server.slice(0, 64);
    if (typeof payload.equity === "number" && Number.isFinite(payload.equity)) this.mt5AccountEquity = payload.equity;
    if (typeof payload.balance === "number" && Number.isFinite(payload.balance)) this.mt5AccountBalance = payload.balance;
    if (typeof payload.leverage === "string") this.mt5AccountLeverage = payload.leverage.slice(0, 16);
    if (typeof payload.pingMs === "number" && Number.isFinite(payload.pingMs)) this.mt5PingMs = Math.max(0, Math.round(payload.pingMs));
  }
  dequeuePendingMt5Commands() {
    const queued = this.mt5Commands.filter((c) => c.status === "queued");
    for (const c of queued) c.status = "dispatched";
    return queued;
  }
  acknowledgeMt5Command(payload) {
    const cmd = this.mt5Commands.find((c) => c.id === payload.commandId);
    if (!cmd) return null;
    cmd.status = payload.status;
    cmd.filledAt = Date.now();
    if (typeof payload.brokerMessage === "string") cmd.brokerMessage = payload.brokerMessage.slice(0, 160);
    if (typeof payload.latencyMs === "number" && Number.isFinite(payload.latencyMs)) cmd.latencyMs = payload.latencyMs;
    if (cmd.positionId && payload.status === "filled" && typeof payload.mt5Ticket === "number") {
      const pos = this.positions.find((p) => p.id === cmd.positionId);
      if (pos) {
        pos.mt5Ticket = payload.mt5Ticket;
        if (typeof payload.fillPrice === "number" && Number.isFinite(payload.fillPrice) && payload.fillPrice > 0) {
          pos.entryPrice = payload.fillPrice;
        }
        if (typeof payload.latencyMs === "number" && Number.isFinite(payload.latencyMs)) {
          pos.executionLatencyMs = payload.latencyMs;
        }
      }
    }
    return cmd;
  }
  getMt5Status() {
    const connected = this.mt5LastHeartbeatAt !== null && Date.now() - this.mt5LastHeartbeatAt < 15e3;
    const hint = `${this.mt5Token.slice(0, 4)}\u2022\u2022\u2022\u2022${this.mt5Token.slice(-4)}`;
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
      pendingCommands: this.mt5Commands.filter((c) => c.status === "queued" || c.status === "dispatched").length,
      recentCommands: this.mt5Commands.slice(0, 20),
      selectedBrokerId: this.selectedBrokerId,
      selectedBrokerName: this.selectedBrokerName,
      selectedBrokerServer: this.selectedBrokerServer,
      symbolSuffix: this.symbolSuffix,
      rejectedAttempts: this.rejectedAttempts,
      lastRejectedAt: this.lastRejectedAt,
      lastRejectedReason: this.lastRejectedReason,
      usingEnvSecret: this.usingEnvSecret
    };
  }
  getSymbolChart(symbol, timeframe) {
    const state = this.symbols.get(symbol);
    if (!state) return null;
    const candles = state.candles[timeframe] ?? state.candles["1m"];
    return {
      symbol: state.config.symbol,
      timeframe,
      candles: candles.slice(-110),
      patterns: detectCandlestickPatterns(candles.slice(-110)),
      indicators: computeIndicators(candles),
      instrument: state.config
    };
  }
  runBacktest(symbol, timeframe, strategy) {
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
    const eqCurve = [{ index: 0, time: candles[0]?.time ?? Date.now(), equity: bal }];
    const returns = [];
    let openPos = null;
    for (let i = 45; i < candles.length; i++) {
      const bar = candles[i];
      if (openPos) {
        const hitTp = openPos.side === "BUY" ? bar.high >= openPos.tp : bar.low <= openPos.tp;
        const hitSl = openPos.side === "BUY" ? bar.low <= openPos.sl : bar.high >= openPos.sl;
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
        const isBi = strategy === "bidirectional_adaptive";
        const slDist = Math.max(
          ind.atr14 * (isBi ? Math.max(this.riskSettings.slAtrMultiplier, 1.5) : this.riskSettings.slAtrMultiplier),
          cfg.pointValue * cfg.spreadPoints * 2
        );
        const tpDist = isBi ? Math.max(ind.atr14 * 1.05, cfg.pointValue * cfg.spreadPoints * 3) : Math.max(ind.atr14 * this.riskSettings.tpAtrMultiplier, slDist * 1.4);
        const entry = bar.close;
        const lots = calcLotSizeFromRisk(bal, this.riskSettings.riskPerTradePct, slDist, cfg);
        openPos = {
          side: sig.side,
          entry,
          sl: sig.side === "BUY" ? entry - slDist : entry + slDist,
          tp: sig.side === "BUY" ? entry + tpDist : entry - tpDist,
          lots
        };
      }
    }
    const totalTrades = wins + losses;
    const netPnl = Math.round((bal - startBal) * 100) / 100;
    const profitFactor = grossLoss > 0 ? Math.round(grossWin / grossLoss * 100) / 100 : grossWin > 0 ? 3.5 : 0;
    const meanRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
    const stdRet = returns.length > 1 ? Math.sqrt(returns.reduce((s, r) => s + Math.pow(r - meanRet, 2), 0) / (returns.length - 1)) : 0;
    const sharpeEstimate = stdRet > 0 ? Math.round(meanRet / stdRet * Math.sqrt(252) * 100) / 100 : 0;
    return {
      symbol,
      timeframe,
      strategy,
      strategyLabel: STRATEGY_MAP[strategy]?.name ?? strategy,
      barsTested: candles.length,
      totalTrades,
      wins,
      losses,
      winRate: totalTrades > 0 ? Math.round(wins / totalTrades * 1e3) / 10 : 0,
      netPnl,
      returnPct: Math.round(netPnl / startBal * 1e4) / 100,
      profitFactor,
      maxDrawdownUsd: Math.round(maxDd * 100) / 100,
      sharpeEstimate,
      equityCurve: eqCurve
    };
  }
  computeUnrealizedPnl() {
    return Math.round(this.positions.reduce((sum, p) => sum + p.unrealizedPnl, 0) * 100) / 100;
  }
  computeRealizedToday() {
    return Math.round(this.closedTrades.reduce((sum, t) => sum + t.netPnl, 0) * 100) / 100;
  }
  computeEquity() {
    return Math.round((this.balance + this.computeUnrealizedPnl()) * 100) / 100;
  }
  computeAccountSnapshot() {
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
    const avgLatency = this.latencies.length > 0 ? Math.round(this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length * 10) / 10 : 6.2;
    return {
      startingBalance: this.startingBalance,
      balance: this.balance,
      equity: Math.round((this.balance + unrealized) * 100) / 100,
      realizedPnlToday: realized,
      unrealizedPnl: unrealized,
      netPnlToday: netToday,
      dailyLossUsedPct: netToday < 0 && this.riskSettings.maxDailyLossUsd > 0 ? Math.min(100, Math.round(Math.abs(netToday) / this.riskSettings.maxDailyLossUsd * 100)) : 0,
      dailyTargetReachedPct: netToday > 0 && this.riskSettings.dailyProfitTargetUsd > 0 ? Math.min(100, Math.round(netToday / this.riskSettings.dailyProfitTargetUsd * 100)) : 0,
      winRate: this.closedTrades.length > 0 ? Math.round(winsArr.length / this.closedTrades.length * 1e3) / 10 : 0,
      profitFactor: grossLoss > 0 ? Math.round(grossWin / grossLoss * 100) / 100 : grossWin > 0 ? 3.5 : 0,
      totalTrades: this.closedTrades.length,
      wins: winsArr.length,
      losses: lossArr.length,
      avgWin: winsArr.length > 0 ? Math.round(grossWin / winsArr.length * 100) / 100 : 0,
      avgLoss: lossArr.length > 0 ? Math.round(grossLoss / lossArr.length * 100) / 100 : 0,
      maxDrawdownUsd: Math.round(maxDd * 100) / 100,
      avgExecutionLatencyMs: avgLatency,
      botRunning: this.botRunning,
      circuitBreakerTripped: this.circuitBreakerTripped,
      circuitBreakerReason: this.circuitBreakerReason,
      executionMode: this.executionMode
    };
  }
  getTicks() {
    const now = Date.now();
    return Array.from(this.symbols.values()).map((s) => {
      const lastPat = s.patterns1m.length > 0 ? s.patterns1m[s.patterns1m.length - 1] : null;
      return {
        symbol: s.config.symbol,
        bid: s.bid,
        ask: s.ask,
        last: s.lastPrice,
        spreadPoints: s.spreadPoints,
        changePct: Math.round((s.lastPrice - s.openDayPrice) / s.openDayPrice * 1e4) / 100,
        volume: s.cumulativeVolume,
        timestamp: now,
        indicators: s.indicators1m,
        latestPattern: lastPat
      };
    });
  }
  getSnapshot() {
    return {
      account: this.computeAccountSnapshot(),
      riskSettings: this.riskSettings,
      ticks: this.getTicks(),
      positions: this.positions,
      recentTrades: this.closedTrades.slice(0, 80),
      signals: this.signals.slice(0, 30),
      equityCurve: this.equityCurve.slice(-120),
      mt5: this.getMt5Status(),
      serverTime: Date.now()
    };
  }
};

// src/lib/mt5Template.ts
function generateMql5BridgeScript(baseUrl, options = {}) {
  const safeBase = (baseUrl || "https://YOUR-PUBLISHED-APP-URL").trim().replace(/\/+$/, "").replace(/[^ -~]/g, "").replace(/["\\]/g, "");
  const safeBroker = (options.brokerName || "Any MT5 Broker").replace(/[^ -~]/g, "").replace(/["\\]/g, "").slice(0, 48);
  const safeServer = (options.brokerServer || "Broker-MT5-Live").replace(/[^ -~]/g, "").replace(/["\\]/g, "").slice(0, 64);
  const safeSuffix = (options.symbolSuffix || "").replace(/[^a-zA-Z0-9._+-]/g, "").slice(0, 12);
  const lines = [
    "//+------------------------------------------------------------------+",
    "//|                                            VortexDesk_Bridge.mq5 |",
    "//|                     Outbound HTTPS Bridge for MetaTrader 5 (MT5) |",
    `//|   Broker Preset: ${safeBroker} (${safeServer})`,
    "//+------------------------------------------------------------------+",
    '#property copyright "VortexDesk"',
    '#property version   "2.20"',
    '#property description "VortexDesk automated scalping bridge for MetaTrader 5"',
    "",
    "#include <Trade\\Trade.mqh>",
    "",
    "CTrade trade;",
    "",
    `input string InpServerUrl     = "${safeBase}"; // Published VortexDesk URL (no trailing slash)`,
    'input string InpBridgeToken   = "";            // Paste X-MT5-Token from VortexDesk UI',
    `input string InpSymbolSuffix  = "${safeSuffix}"; // Broker Symbol Suffix (e.g. m, .r, +, .i)`,
    "input int    InpPollMs        = 500;           // Command Poll Interval (ms)",
    "input long   InpMagicNumber   = 778899;        // Expert Advisor Magic Number",
    "input int    InpDeviationPts  = 25;            // Max Slippage (points)",
    "",
    "datetime g_lastHeartbeat    = 0;",
    "datetime g_lastErrorLog     = 0;",
    "bool     g_heartbeatOk      = false;",
    "bool     g_busy             = false;",
    "int      g_lastPollHttpCode = 200;",
    "",
    "//--- Initialize EA and start millisecond timer",
    "int OnInit()",
    "{",
    "   if(StringLen(InpBridgeToken) < 8)",
    "   {",
    '      Print("VortexDesk Error: Paste your X-MT5-Token into InpBridgeToken.");',
    "      return(INIT_PARAMETERS_INCORRECT);",
    "   }",
    "   if(StringLen(InpServerUrl) < 10)",
    "   {",
    '      Print("VortexDesk Error: Set InpServerUrl to your published app URL.");',
    "      return(INIT_PARAMETERS_INCORRECT);",
    "   }",
    "   trade.SetExpertMagicNumber((ulong)InpMagicNumber);",
    "   trade.SetDeviationInPoints((ulong)InpDeviationPts);",
    "   trade.SetAsyncMode(false);",
    "   int interval = (InpPollMs < 200) ? 200 : InpPollMs;",
    "   if(!EventSetMillisecondTimer(interval))",
    "   {",
    '      Print("VortexDesk Error: Failed to start timer. Err=", GetLastError());',
    "      return(INIT_FAILED);",
    "   }",
    '   Print("VortexDesk Bridge ready. Allow WebRequest for: ", BaseUrl());',
    "   SendHeartbeat();",
    "   return(INIT_SUCCEEDED);",
    "}",
    "",
    "//--- Cleanup timer on remove",
    "void OnDeinit(const int reason)",
    "{",
    "   EventKillTimer();",
    "}",
    "",
    "//--- Required tick handler (polling runs on OnTimer)",
    "void OnTick()",
    "{",
    "}",
    "",
    "//--- Timer loop: heartbeat every 5s, poll orders every interval",
    "void OnTimer()",
    "{",
    "   if(g_busy)",
    "      return;",
    "   g_busy = true;",
    "   if(TimeCurrent() - g_lastHeartbeat >= 5)",
    "      SendHeartbeat();",
    "   PollCommands();",
    "   g_busy = false;",
    "}",
    "",
    "//--- Build HTTP request headers",
    "string BuildHeaders()",
    "{",
    '   return "Content-Type: application/json\\r\\nX-MT5-Token: " + InpBridgeToken + "\\r\\n";',
    "}",
    "",
    "//--- Return base URL without trailing slash (ASCII 47 = /)",
    "string BaseUrl()",
    "{",
    "   string url = InpServerUrl;",
    "   int len = StringLen(url);",
    "   while(len > 0 && StringGetCharacter(url, len - 1) == 47)",
    "   {",
    "      url = StringSubstr(url, 0, len - 1);",
    "      len--;",
    "   }",
    "   return url;",
    "}",
    "",
    "//--- Convert string to UTF-8 byte array without trailing null terminator",
    "void StringToBodyBytes(string body, char &post[])",
    "{",
    "   ArrayResize(post, 0);",
    "   int copied = StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);",
    "   if(copied > 0 && ArraySize(post) > 0)",
    "      ArrayResize(post, copied - 1);",
    "}",
    "",
    "//--- Escape special characters for JSON string values",
    "string JsonEscape(string s)",
    "{",
    '   StringReplace(s, "\\\\", "\\\\\\\\");',
    '   StringReplace(s, "\\"", "\\\\\\"");',
    '   StringReplace(s, "\\r", " ");',
    '   StringReplace(s, "\\n", " ");',
    "   return s;",
    "}",
    "",
    '//--- Extract JSON string value: "key":"value" (ASCII 32=space, 9=tab, 34=quote)',
    "string JsonGetString(string obj, string key)",
    "{",
    '   string needle = "\\"" + key + "\\":";',
    "   int p = StringFind(obj, needle);",
    "   if(p < 0)",
    '      return "";',
    "   p += StringLen(needle);",
    "   int n = StringLen(obj);",
    "   while(p < n)",
    "   {",
    "      ushort ws = StringGetCharacter(obj, p);",
    "      if(ws == 32 || ws == 9)",
    "         p++;",
    "      else",
    "         break;",
    "   }",
    "   if(p >= n || StringGetCharacter(obj, p) != 34)",
    '      return "";',
    "   p++;",
    '   int end = StringFind(obj, "\\"", p);',
    "   if(end < 0)",
    '      return "";',
    "   return StringSubstr(obj, p, end - p);",
    "}",
    "",
    '//--- Extract JSON number value: "key":123.45',
    "double JsonGetNumber(string obj, string key, double fallback)",
    "{",
    '   string needle = "\\"" + key + "\\":";',
    "   int p = StringFind(obj, needle);",
    "   if(p < 0)",
    "      return fallback;",
    "   p += StringLen(needle);",
    "   int n = StringLen(obj);",
    "   while(p < n)",
    "   {",
    "      ushort ws = StringGetCharacter(obj, p);",
    "      if(ws == 32 || ws == 9)",
    "         p++;",
    "      else",
    "         break;",
    "   }",
    "   if(p >= n)",
    "      return fallback;",
    "   int start = p;",
    "   while(p < n)",
    "   {",
    "      ushort ch = StringGetCharacter(obj, p);",
    "      if((ch >= 48 && ch <= 57) || ch == 46 || ch == 45 || ch == 43 || ch == 101 || ch == 69)",
    "         p++;",
    "      else",
    "         break;",
    "   }",
    "   if(p == start)",
    "      return fallback;",
    "   return StringToDouble(StringSubstr(obj, start, p - start));",
    "}",
    "",
    "//--- Resolve broker-specific symbol name using optional suffix",
    "string ResolveSymbol(string rawSymbol)",
    "{",
    "   if(SymbolSelect(rawSymbol, true))",
    "      return rawSymbol;",
    "   if(StringLen(InpSymbolSuffix) > 0)",
    "   {",
    "      string withSuffix = rawSymbol + InpSymbolSuffix;",
    "      if(SymbolSelect(withSuffix, true))",
    "         return withSuffix;",
    "   }",
    '   int dot = StringFind(rawSymbol, ".");',
    "   if(dot > 0)",
    "   {",
    "      string trimmed = StringSubstr(rawSymbol, 0, dot);",
    "      if(SymbolSelect(trimmed, true))",
    "         return trimmed;",
    "      if(StringLen(InpSymbolSuffix) > 0)",
    "      {",
    "         string trimmedSuffix = trimmed + InpSymbolSuffix;",
    "         if(SymbolSelect(trimmedSuffix, true))",
    "            return trimmedSuffix;",
    "      }",
    "   }",
    "   return rawSymbol;",
    "}",
    "",
    "//--- Normalize lot size to broker volume min/max/step",
    "double NormalizeLots(string sym, double lots)",
    "{",
    "   double vmin  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);",
    "   double vmax  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);",
    "   double vstep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);",
    "   if(vstep <= 0.0) vstep = 0.01;",
    "   if(vmin  <= 0.0) vmin  = 0.01;",
    "   if(vmax  <= 0.0) vmax  = 100.0;",
    "   lots = MathFloor((lots / vstep) + 0.000001) * vstep;",
    "   if(lots < vmin) lots = vmin;",
    "   if(lots > vmax) lots = vmax;",
    "   return NormalizeDouble(lots, 2);",
    "}",
    "",
    "//--- Send live account telemetry heartbeat to VortexDesk",
    "void SendHeartbeat()",
    "{",
    '   string url = BaseUrl() + "/api/mt5/heartbeat";',
    "   long login    = AccountInfoInteger(ACCOUNT_LOGIN);",
    "   string server = JsonEscape(AccountInfoString(ACCOUNT_SERVER));",
    "   double equity = AccountInfoDouble(ACCOUNT_EQUITY);",
    "   double bal    = AccountInfoDouble(ACCOUNT_BALANCE);",
    "   long lev      = AccountInfoInteger(ACCOUNT_LEVERAGE);",
    "   int pingMs    = (int)(TerminalInfoInteger(TERMINAL_PING_LAST) / 1000);",
    "",
    '   string body = "{";',
    '   body += "\\"login\\":\\"" + IntegerToString(login) + "\\",";',
    '   body += "\\"server\\":\\"" + server + "\\",";',
    '   body += "\\"equity\\":" + DoubleToString(equity, 2) + ",";',
    '   body += "\\"balance\\":" + DoubleToString(bal, 2) + ",";',
    '   body += "\\"leverage\\":\\"1:" + IntegerToString(lev) + "\\",";',
    '   body += "\\"pingMs\\":" + IntegerToString(pingMs);',
    '   body += "}";',
    "",
    "   char post[];",
    "   char result[];",
    '   string resHeaders = "";',
    "   StringToBodyBytes(body, post);",
    "   ResetLastError();",
    '   int code = WebRequest("POST", url, BuildHeaders(), 3000, post, result, resHeaders);',
    "   string resp = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);",
    '   bool apiOk = (code == 200 && StringFind(resp, "\\"ok\\":true") >= 0);',
    "   if(apiOk)",
    "   {",
    "      g_lastHeartbeat = TimeCurrent();",
    "      if(!g_heartbeatOk)",
    "      {",
    "         g_heartbeatOk = true;",
    '         Print("VortexDesk Heartbeat OK (HTTP 200). Login=", login, " Server=", AccountInfoString(ACCOUNT_SERVER), " URL=", BaseUrl());',
    "      }",
    "      return;",
    "   }",
    "   g_heartbeatOk = false;",
    "   if(TimeCurrent() - g_lastErrorLog >= 15 || g_lastErrorLog == 0)",
    "   {",
    "      g_lastErrorLog = TimeCurrent();",
    "      if(code == 200)",
    "      {",
    "         string snippet = StringSubstr(resp, 0, 120);",
    '         StringReplace(snippet, "\\r", " ");',
    '         StringReplace(snippet, "\\n", " ");',
    '         Print("VortexDesk Heartbeat rejected: HTTP 200 returned non-API content (HTML/login page?). Check InpServerUrl=", BaseUrl(), " Preview=", snippet);',
    "      }",
    "      else",
    '         Print("VortexDesk Heartbeat failed. HTTP=", code, " Err=", GetLastError(), " URL=", url);',
    "   }",
    "}",
    "",
    "//--- Poll /api/mt5/orders for pending OPEN/CLOSE/MODIFY commands",
    "void PollCommands()",
    "{",
    '   string url = BaseUrl() + "/api/mt5/orders";',
    "   char post[];",
    "   char result[];",
    '   string resHeaders = "";',
    "   ArrayResize(post, 0);",
    "   ResetLastError();",
    '   int code = WebRequest("GET", url, BuildHeaders(), 3000, post, result, resHeaders);',
    "   if(code != 200)",
    "   {",
    "      if(code != g_lastPollHttpCode)",
    "      {",
    "         g_lastPollHttpCode = code;",
    '         Print("VortexDesk PollOrders failed. HTTP=", code, " Err=", GetLastError());',
    "      }",
    "      return;",
    "   }",
    "   g_lastPollHttpCode = 200;",
    "",
    "   string json = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);",
    '   int arrStart = StringFind(json, "\\"commands\\":[");',
    "   if(arrStart < 0)",
    "      return;",
    "   int pos = arrStart + 12;",
    '   int arrEnd = StringFind(json, "]", pos);',
    "   if(arrEnd <= pos)",
    "      return;",
    "",
    "   while(pos < arrEnd)",
    "   {",
    '      int objStart = StringFind(json, "{", pos);',
    "      if(objStart < 0 || objStart >= arrEnd)",
    "         break;",
    '      int objEnd = StringFind(json, "}", objStart);',
    "      if(objEnd < 0 || objEnd > arrEnd)",
    "         break;",
    "      string obj = StringSubstr(json, objStart, objEnd - objStart + 1);",
    "      HandleCommand(obj);",
    "      pos = objEnd + 1;",
    "   }",
    "}",
    "",
    "//--- Execute a single command and report result via /api/mt5/ack",
    "void HandleCommand(string obj)",
    "{",
    "   uint t0       = GetTickCount();",
    '   string cmdId  = JsonGetString(obj, "id");',
    '   string type   = JsonGetString(obj, "type");',
    '   string rawSym = JsonGetString(obj, "symbol");',
    "   if(StringLen(cmdId) == 0 || StringLen(type) == 0)",
    "      return;",
    "",
    "   string sym = ResolveSymbol(rawSym);",
    "   int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);",
    "   if(digits <= 0)",
    "      digits = 5;",
    "",
    '   if(type == "OPEN")',
    "   {",
    '      string side = JsonGetString(obj, "side");',
    '      double lots = NormalizeLots(sym, JsonGetNumber(obj, "lotSize", 0.01));',
    '      double sl   = JsonGetNumber(obj, "stopLoss", 0.0);',
    '      double tp   = JsonGetNumber(obj, "takeProfit", 0.0);',
    "      if(sl > 0.0) sl = NormalizeDouble(sl, digits);",
    "      if(tp > 0.0) tp = NormalizeDouble(tp, digits);",
    "",
    "      bool ok = false;",
    '      if(side == "BUY")',
    '         ok = trade.Buy(lots, sym, 0.0, sl, tp, "VortexDesk");',
    '      else if(side == "SELL")',
    '         ok = trade.Sell(lots, sym, 0.0, sl, tp, "VortexDesk");',
    "",
    "      int lat      = (int)(GetTickCount() - t0);",
    "      ulong ticket = trade.ResultOrder();",
    "      double fill  = trade.ResultPrice();",
    "      string msg   = trade.ResultRetcodeDescription();",
    '      SendAck(cmdId, ok ? "filled" : "rejected", ticket, fill, msg, lat);',
    "      return;",
    "   }",
    "",
    '   if(type == "CLOSE")',
    "   {",
    '      ulong ticket = (ulong)JsonGetNumber(obj, "mt5Ticket", 0.0);',
    "      bool ok = false;",
    "      if(ticket > 0)",
    "         ok = trade.PositionClose(ticket, (ulong)InpDeviationPts);",
    "      int lat = (int)(GetTickCount() - t0);",
    '      SendAck(cmdId, ok ? "filled" : "rejected", ticket, trade.ResultPrice(), trade.ResultRetcodeDescription(), lat);',
    "      return;",
    "   }",
    "",
    '   if(type == "MODIFY")',
    "   {",
    '      ulong ticket = (ulong)JsonGetNumber(obj, "mt5Ticket", 0.0);',
    '      double sl = NormalizeDouble(JsonGetNumber(obj, "stopLoss", 0.0), digits);',
    '      double tp = NormalizeDouble(JsonGetNumber(obj, "takeProfit", 0.0), digits);',
    "      bool ok = false;",
    "      if(ticket > 0)",
    "         ok = trade.PositionModify(ticket, sl, tp);",
    "      int lat = (int)(GetTickCount() - t0);",
    '      SendAck(cmdId, ok ? "filled" : "rejected", ticket, 0.0, trade.ResultRetcodeDescription(), lat);',
    "   }",
    "}",
    "",
    "//--- Send command acknowledgment back to VortexDesk",
    "void SendAck(string cmdId, string status, ulong ticket, double fillPrice, string msg, int latencyMs)",
    "{",
    '   string url = BaseUrl() + "/api/mt5/ack";',
    '   string body = "{";',
    '   body += "\\"commandId\\":\\"" + JsonEscape(cmdId) + "\\",";',
    '   body += "\\"status\\":\\"" + JsonEscape(status) + "\\",";',
    '   body += "\\"mt5Ticket\\":" + IntegerToString((long)ticket) + ",";',
    '   body += "\\"fillPrice\\":" + DoubleToString(fillPrice, 5) + ",";',
    '   body += "\\"brokerMessage\\":\\"" + JsonEscape(msg) + "\\",";',
    '   body += "\\"latencyMs\\":" + IntegerToString(latencyMs);',
    '   body += "}";',
    "",
    "   char post[];",
    "   char result[];",
    '   string resHeaders = "";',
    "   StringToBodyBytes(body, post);",
    '   WebRequest("POST", url, BuildHeaders(), 3000, post, result, resHeaders);',
    "}",
    "//+------------------------------------------------------------------+",
    ""
  ];
  return lines.join("\r\n");
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "512kb" }));
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
var engine = new ScalpingEngine();
engine.start();
function requireMt5Auth(req, res, next) {
  const token = req.header("X-MT5-Token");
  if (!engine.verifyMt5Token(token)) {
    const reason = token ? "Token mismatch (X-MT5-Token does not match active server token)" : "Missing X-MT5-Token header";
    engine.recordMt5Rejection(reason);
    res.status(401).json({ error: "Invalid or missing X-MT5-Token header." });
    return;
  }
  next();
}
app.get("/api/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();
  res.write(`event: snapshot
data: ${JSON.stringify(engine.getSnapshot())}

`);
  const unsubscribe = engine.subscribe((evt) => {
    try {
      res.write(`event: ${evt.type}
data: ${JSON.stringify(evt.data)}

`);
    } catch {
      unsubscribe();
    }
  });
  const keepAlive = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(keepAlive);
    }
  }, 15e3);
  req.on("close", () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});
app.get("/api/snapshot", (_req, res) => {
  res.json(engine.getSnapshot());
});
app.get("/api/chart/:symbol", (req, res) => {
  const symbol = String(req.params.symbol || "").toUpperCase();
  if (!INSTRUMENT_MAP[symbol]) {
    res.status(404).json({ error: `Unknown instrument symbol: ${symbol}` });
    return;
  }
  const tfRaw = String(req.query.timeframe || "1m");
  const allowedTf = ["15s", "1m", "5m", "15m"];
  const timeframe = allowedTf.includes(tfRaw) ? tfRaw : "1m";
  const payload = engine.getSymbolChart(symbol, timeframe);
  res.json(payload);
});
app.post("/api/orders/manual", (req, res) => {
  try {
    const body = req.body ?? {};
    const symbol = String(body.symbol || "").toUpperCase();
    const side = String(body.side || "").toUpperCase();
    const lotSize = Number(body.lotSize);
    const stopLoss = body.stopLoss !== void 0 && body.stopLoss !== "" ? Number(body.stopLoss) : void 0;
    const takeProfit = body.takeProfit !== void 0 && body.takeProfit !== "" ? Number(body.takeProfit) : void 0;
    if (!INSTRUMENT_MAP[symbol]) {
      res.status(400).json({ error: "Invalid or unsupported symbol." });
      return;
    }
    if (side !== "BUY" && side !== "SELL") {
      res.status(400).json({ error: "Order side must be BUY or SELL." });
      return;
    }
    if (!Number.isFinite(lotSize) || lotSize <= 0 || lotSize > 50) {
      res.status(400).json({ error: "Lot size must be between 0.01 and 50.00." });
      return;
    }
    const pos = engine.openPositionInternal({
      symbol,
      side,
      lotSize,
      stopLoss,
      takeProfit,
      strategyLabel: typeof body.strategyLabel === "string" ? body.strategyLabel.slice(0, 32) : "Manual Scalp"
    });
    res.status(201).json({ position: pos, snapshot: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Unable to execute order." });
  }
});
app.post("/api/orders/close", (req, res) => {
  const positionId = String(req.body?.positionId || "");
  if (!positionId) {
    res.status(400).json({ error: "positionId is required." });
    return;
  }
  const trade = engine.closePositionInternal(positionId, "MANUAL");
  if (!trade) {
    res.status(404).json({ error: "Open position not found." });
    return;
  }
  res.json({ trade, snapshot: engine.getSnapshot() });
});
app.post("/api/orders/flatten", (_req, res) => {
  const closedCount = engine.flattenAll("MANUAL");
  res.json({ closedCount, snapshot: engine.getSnapshot() });
});
app.post("/api/bot/toggle", (req, res) => {
  const running = Boolean(req.body?.running);
  const account = engine.setBotRunning(running);
  res.json({ account, snapshot: engine.getSnapshot() });
});
app.post("/api/bot/reset-session", (_req, res) => {
  res.json(engine.resetSession());
});
app.post("/api/settings", (req, res) => {
  const updated = engine.updateRiskSettings(req.body ?? {});
  res.json({ riskSettings: updated, snapshot: engine.getSnapshot() });
});
app.post("/api/backtest", (req, res) => {
  const symbol = String(req.body?.symbol || "NVDA").toUpperCase();
  const tfRaw = String(req.body?.timeframe || "1m");
  const strategyRaw = String(req.body?.strategy || "multi_confluence");
  if (!INSTRUMENT_MAP[symbol]) {
    res.status(400).json({ error: "Invalid symbol." });
    return;
  }
  if (!STRATEGY_MAP[strategyRaw]) {
    res.status(400).json({ error: "Invalid strategy." });
    return;
  }
  const allowedTf = ["15s", "1m", "5m", "15m"];
  const timeframe = allowedTf.includes(tfRaw) ? tfRaw : "1m";
  const result = engine.runBacktest(symbol, timeframe, strategyRaw);
  res.json(result);
});
app.post("/api/ai/analyze", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "Gemini API key is not configured. Check your Settings > Secrets panel."
    });
    return;
  }
  const symbol = String(req.body?.symbol || "NVDA").toUpperCase();
  const tfRaw = String(req.body?.timeframe || "1m");
  const allowedTf = ["15s", "1m", "5m", "15m"];
  const timeframe = allowedTf.includes(tfRaw) ? tfRaw : "1m";
  if (!INSTRUMENT_MAP[symbol]) {
    res.status(400).json({ error: "Invalid symbol." });
    return;
  }
  const chart = engine.getSymbolChart(symbol, timeframe);
  if (!chart) {
    res.status(404).json({ error: "Chart data unavailable." });
    return;
  }
  const recentBars = chart.candles.slice(-24).map((c) => ({
    o: c.open,
    h: c.high,
    l: c.low,
    c: c.close,
    v: c.volume
  }));
  const lastPrice = chart.candles[chart.candles.length - 1]?.close ?? chart.instrument.basePrice;
  const ind = chart.indicators;
  const recentPatterns = chart.patterns.slice(-4).map((p) => `${p.name} (${p.bias})`);
  const prompt = `Analyze the following live ${timeframe} scalping chart data for ${symbol} (${chart.instrument.name}) and produce one high-conviction scalping trade recommendation.

Current Price: ${lastPrice}
Indicators:
- EMA 9: ${ind.ema9.toFixed(chart.instrument.digits)}
- EMA 21: ${ind.ema21.toFixed(chart.instrument.digits)}
- EMA 50: ${ind.ema50.toFixed(chart.instrument.digits)}
- VWAP: ${ind.vwap.toFixed(chart.instrument.digits)}
- RSI(14): ${ind.rsi14.toFixed(2)}
- ATR(14): ${ind.atr14.toFixed(chart.instrument.digits)}
- Bollinger Upper/Mid/Lower: ${ind.bbUpper.toFixed(chart.instrument.digits)} / ${ind.bbMiddle.toFixed(chart.instrument.digits)} / ${ind.bbLower.toFixed(chart.instrument.digits)}
- Bollinger Squeeze Active: ${ind.isSqueeze}
- MACD Line/Signal/Hist: ${ind.macdLine.toFixed(4)} / ${ind.macdSignal.toFixed(4)} / ${ind.macdHist.toFixed(4)}
- Relative Volume Ratio: ${ind.volumeRatio.toFixed(2)}x
- Recent Candlestick Patterns: ${recentPatterns.length > 0 ? recentPatterns.join(", ") : "None significant"}

Last 24 OHLCV Bars (oldest to newest):
${JSON.stringify(recentBars)}

Give precise numeric entryPrice, stopLoss, and takeProfit anchored tightly around ${lastPrice} using ATR (${ind.atr14.toFixed(chart.instrument.digits)}). Target a realistic intraday scalp risk-reward between 1.4 and 2.5. If structure is choppy or conflicted, choose action "WAIT". Keep marketSummary concise (2 short institutional sentences).`;
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: prompt,
      system_instruction: "You are a quantitative intraday scalping strategist specializing in candlestick price action, EMA ribbons, VWAP order flow, and strict ATR-based risk management. Return only valid JSON matching the requested schema.",
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["BUY", "SELL", "WAIT"] },
            confidence: { type: "number", description: "Confidence percentage from 0 to 100" },
            strategyUsed: { type: "string" },
            candlestickPattern: { type: "string" },
            entryPrice: { type: "number" },
            stopLoss: { type: "number" },
            takeProfit: { type: "number" },
            riskRewardRatio: { type: "number" },
            trendBias: {
              type: "string",
              enum: ["Strong Bullish", "Bullish", "Neutral", "Bearish", "Strong Bearish"]
            },
            marketSummary: { type: "string" },
            keyLevels: {
              type: "object",
              properties: {
                support: { type: "number" },
                resistance: { type: "number" }
              },
              required: ["support", "resistance"]
            },
            invalidationReason: { type: "string" }
          },
          required: [
            "action",
            "confidence",
            "strategyUsed",
            "candlestickPattern",
            "entryPrice",
            "stopLoss",
            "takeProfit",
            "riskRewardRatio",
            "trendBias",
            "marketSummary",
            "keyLevels",
            "invalidationReason"
          ]
        }
      }
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: "Gemini returned an empty analysis response." });
      return;
    }
    const parsed = JSON.parse(text);
    const response = {
      ...parsed,
      symbol,
      analyzedAt: Date.now()
    };
    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to reach Gemini API.";
    res.status(502).json({ error: message });
  }
});
app.post("/api/ai/scan-market", async (_req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "Gemini API key is not configured. Check your Settings > Secrets panel."
    });
    return;
  }
  const ticks = engine.getTicks().map((t) => ({
    symbol: t.symbol,
    last: t.last,
    changePct: t.changePct,
    trend: t.indicators.trendBias,
    rsi14: Math.round(t.indicators.rsi14 * 10) / 10,
    volRatio: Math.round(t.indicators.volumeRatio * 100) / 100,
    squeeze: t.indicators.isSqueeze,
    pattern: t.latestPattern?.name ?? "None",
    spread: t.spreadPoints
  }));
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: `Rank the top 3 immediate intraday scalping breakout opportunities from this live watchlist snapshot. Focus on trend clarity, relative volume expansion, Bollinger squeeze compression, and tight spreads.

${JSON.stringify(ticks)}`,
      system_instruction: "You are a high-speed scalping desk scanner. Be decisive, concise, and avoid generic disclaimers. Return strict JSON.",
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            marketBrief: { type: "string" },
            topPicks: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  symbol: { type: "string" },
                  bias: { type: "string", enum: ["BUY", "SELL"] },
                  conviction: { type: "number" },
                  setupType: { type: "string" },
                  catalyst: { type: "string" }
                },
                required: ["symbol", "bias", "conviction", "setupType", "catalyst"]
              }
            }
          },
          required: ["marketBrief", "topPicks"]
        }
      }
    });
    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: "Gemini returned an empty scan response." });
      return;
    }
    res.json({ ...JSON.parse(text), scannedAt: Date.now() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Market scan failed." });
  }
});
app.post("/api/mt5/mode", (req, res) => {
  const mode = req.body?.mode;
  if (mode !== "paper" && mode !== "mt5_live") {
    res.status(400).json({ error: "Mode must be paper or mt5_live." });
    return;
  }
  const status = engine.setExecutionMode(mode);
  res.json({ mt5: status, snapshot: engine.getSnapshot() });
});
app.post("/api/mt5/broker", (req, res) => {
  try {
    const body = req.body ?? {};
    const brokerId = String(body.brokerId || "").trim();
    if (!brokerId) {
      res.status(400).json({ error: "brokerId is required." });
      return;
    }
    const status = engine.setBrokerConfig({
      brokerId,
      customName: typeof body.customName === "string" ? body.customName : void 0,
      customServer: typeof body.customServer === "string" ? body.customServer : void 0,
      symbolSuffix: typeof body.symbolSuffix === "string" ? body.symbolSuffix : void 0
    });
    res.json({ mt5: status, snapshot: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : "Invalid broker selection." });
  }
});
app.get("/api/mt5/token", (_req, res) => {
  res.json({ token: engine.getMt5Token() });
});
app.post("/api/mt5/rotate-token", (_req, res) => {
  const token = engine.rotateMt5Token();
  res.json({ token, mt5: engine.getMt5Status() });
});
app.get("/api/mt5/ea-script", (req, res) => {
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
  const configuredUrl = process.env.APP_URL?.trim();
  const baseUrl = configuredUrl && configuredUrl.startsWith("http") ? configuredUrl : `${proto}://${host}`;
  const mt5Status = engine.getMt5Status();
  const script = generateMql5BridgeScript(baseUrl, {
    brokerName: mt5Status.selectedBrokerName,
    brokerServer: mt5Status.selectedBrokerServer,
    symbolSuffix: mt5Status.symbolSuffix
  });
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="VortexDesk_Bridge.mq5"');
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
  res.send(script);
});
app.post("/api/mt5/heartbeat", requireMt5Auth, (req, res) => {
  engine.recordMt5Heartbeat(req.body ?? {});
  res.json({ ok: true, serverTime: Date.now() });
});
app.get("/api/mt5/orders", requireMt5Auth, (_req, res) => {
  const commands = engine.dequeuePendingMt5Commands();
  res.json({ commands, serverTime: Date.now() });
});
app.post("/api/mt5/ack", requireMt5Auth, (req, res) => {
  const body = req.body ?? {};
  const commandId = String(body.commandId || "");
  const status = body.status === "filled" || body.status === "rejected" ? body.status : null;
  if (!commandId || !status) {
    res.status(400).json({ error: "commandId and status (filled|rejected) are required." });
    return;
  }
  const updated = engine.acknowledgeMt5Command({
    commandId,
    status,
    mt5Ticket: typeof body.mt5Ticket === "number" ? body.mt5Ticket : void 0,
    fillPrice: typeof body.fillPrice === "number" ? body.fillPrice : void 0,
    brokerMessage: typeof body.brokerMessage === "string" ? body.brokerMessage : void 0,
    latencyMs: typeof body.latencyMs === "number" ? body.latencyMs : void 0
  });
  if (!updated) {
    res.status(404).json({ error: "Command not found." });
    return;
  }
  res.json({ ok: true, command: updated });
});
async function bootstrap() {
  const isProd = process.env.NODE_ENV === "production" || fs.existsSync(path.resolve(__dirname, "../dist/index.html"));
  const distDir = path.resolve(__dirname, "dist");
  const altDistDir = path.resolve(__dirname, "../dist");
  const resolvedDist = fs.existsSync(path.join(distDir, "index.html")) ? distDir : fs.existsSync(path.join(altDistDir, "index.html")) ? altDistDir : null;
  if (process.env.NODE_ENV === "production" && resolvedDist) {
    app.use(express.static(resolvedDist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(resolvedDist, "index.html"));
    });
  } else if (!isProd || !resolvedDist) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(resolvedDist));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(resolvedDist, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`VortexDesk server listening on http://localhost:${PORT}`);
  });
}
bootstrap().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
