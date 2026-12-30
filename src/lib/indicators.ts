import type {
  Candle,
  CandlestickPattern,
  IndicatorSnapshot,
  InstrumentConfig,
  OrderSide,
  SmcSnapshot,
  StrategyId,
} from '../types/trading';

export function calcEMASeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    result.push(values[i] * k + result[i - 1] * (1 - k));
  }
  return result;
}

export function calcSMASeries(values: number[], period: number): number[] {
  const result: number[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    const count = Math.min(i + 1, period);
    result.push(sum / count);
  }
  return result;
}

export function calcVWAPSeries(candles: Candle[]): number[] {
  const result: number[] = [];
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

export function calcBollingerSeries(
  closes: number[],
  period = 20,
  mult = 2
): { upper: number[]; middle: number[]; lower: number[]; widthPct: number[] } {
  const middle = calcSMASeries(closes, period);
  const upper: number[] = [];
  const lower: number[] = [];
  const widthPct: number[] = [];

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
    widthPct.push(middle[i] > 0 ? ((u - l) / middle[i]) * 100 : 0);
  }
  return { upper, middle, lower, widthPct };
}

export function calcRSI(closes: number[], period = 14): number {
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

export function calcATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return candles[0] ? Math.max(candles[0].high - candles[0].low, candles[0].close * 0.001) : 0.1;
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
  return count > 0 ? trSum / count : candles[candles.length - 1].close * 0.001;
}

export function detectCandlestickPatterns(candles: Candle[]): CandlestickPattern[] {
  const patterns: CandlestickPattern[] = [];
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

    // Morning Star (3-bar bullish reversal)
    if (
      p2.close < p2.open &&
      Math.abs(p2.close - p2.open) > (p2.high - p2.low) * 0.55 &&
      pBody < pRange * 0.35 &&
      isBull &&
      c.close > (p2.open + p2.close) / 2
    ) {
      patterns.push({
        name: 'Morning Star',
        bias: 'bullish',
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: '3-candle bullish exhaustion reversal off local lows.',
      });
      continue;
    }

    // Evening Star (3-bar bearish reversal)
    if (
      p2.close > p2.open &&
      Math.abs(p2.close - p2.open) > (p2.high - p2.low) * 0.55 &&
      pBody < pRange * 0.35 &&
      isBear &&
      c.close < (p2.open + p2.close) / 2
    ) {
      patterns.push({
        name: 'Evening Star',
        bias: 'bearish',
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: '3-candle bearish distribution reversal off local highs.',
      });
      continue;
    }

    // Bullish Engulfing
    if (pIsBear && isBull && c.open <= p.close && c.close >= p.open && body > pBody * 1.15) {
      patterns.push({
        name: 'Bullish Engulfing',
        bias: 'bullish',
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: 'Buyers completely absorbed the prior bearish candle range.',
      });
      continue;
    }

    // Bearish Engulfing
    if (pIsBull && isBear && c.open >= p.close && c.close <= p.open && body > pBody * 1.15) {
      patterns.push({
        name: 'Bearish Engulfing',
        bias: 'bearish',
        reliability: 3,
        candleIndex: i,
        time: c.time,
        description: 'Sellers overwhelmed the prior bullish candle body.',
      });
      continue;
    }

    // Hammer (Bullish Pin Bar)
    if (lowerWick >= body * 2.1 && upperWick <= body * 0.65 && body / range >= 0.08 && body / range <= 0.38) {
      if (p.close <= p2.close) {
        patterns.push({
          name: 'Hammer',
          bias: 'bullish',
          reliability: 2,
          candleIndex: i,
          time: c.time,
          description: 'Strong lower-wick rejection signaling demand absorption.',
        });
        continue;
      }
    }

    // Shooting Star (Bearish Pin Bar)
    if (upperWick >= body * 2.1 && lowerWick <= body * 0.65 && body / range >= 0.08 && body / range <= 0.38) {
      if (p.close >= p2.close) {
        patterns.push({
          name: 'Shooting Star',
          bias: 'bearish',
          reliability: 2,
          candleIndex: i,
          time: c.time,
          description: 'Sharp upper-wick rejection hinting at buyer exhaustion.',
        });
        continue;
      }
    }

    // Bullish Marubozu (strong momentum candle)
    if (isBull && body / range >= 0.84 && range > pRange * 1.15) {
      patterns.push({
        name: 'Bullish Marubozu',
        bias: 'bullish',
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: 'Full-bodied conviction impulse favoring continuation higher.',
      });
      continue;
    }

    // Bearish Marubozu
    if (isBear && body / range >= 0.84 && range > pRange * 1.15) {
      patterns.push({
        name: 'Bearish Marubozu',
        bias: 'bearish',
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: 'Aggressive selling drive closing near session bar low.',
      });
      continue;
    }

    // Inside Bar Breakout (momentum expansion)
    if (c.high > p.high && p.high < p2.high && p.low > p2.low && isBull) {
      patterns.push({
        name: 'Inside Break ↑',
        bias: 'bullish',
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: 'Compression inside bar broke upward with active expansion.',
      });
      continue;
    }
    if (c.low < p.low && p.high < p2.high && p.low > p2.low && isBear) {
      patterns.push({
        name: 'Inside Break ↓',
        bias: 'bearish',
        reliability: 2,
        candleIndex: i,
        time: c.time,
        description: 'Compression inside bar resolved downward below prior low.',
      });
      continue;
    }

    // Doji (indecision)
    if (body / range <= 0.08 && i >= candles.length - 10) {
      patterns.push({
        name: 'Doji',
        bias: 'neutral',
        reliability: 1,
        candleIndex: i,
        time: c.time,
        description: 'Balanced auction indecision; watch next bar direction.',
      });
    }
  }

  return patterns;
}

export function computeIndicators(candles: Candle[]): IndicatorSnapshot {
  const closes = candles.map((c) => c.close);
  const lastIdx = closes.length - 1;
  const lastClose = closes[lastIdx] ?? 0;

  const ema9Arr = calcEMASeries(closes, 9);
  const ema21Arr = calcEMASeries(closes, 21);
  const ema50Arr = calcEMASeries(closes, 50);
  const sma20Arr = calcSMASeries(closes, 20);
  const vwapArr = calcVWAPSeries(candles);
  const bb = calcBollingerSeries(closes, 20, 2);

  // MACD (12, 26, 9)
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

  // Squeeze detection: current BB width < 78% of 30-bar average BB width
  const widthSlice = bb.widthPct.slice(Math.max(0, bb.widthPct.length - 30));
  const avgWidth = widthSlice.length > 0 ? widthSlice.reduce((a, b) => a + b, 0) / widthSlice.length : bbWidthPct;
  const isSqueeze = avgWidth > 0 && bbWidthPct < avgWidth * 0.82;

  const macdLine = macdLineArr[lastIdx] ?? 0;
  const macdSignal = macdSignalArr[lastIdx] ?? 0;
  const macdHist = macdLine - macdSignal;

  // Volume surge ratio vs 20-bar average (avoid distortion on brand-new forming candle)
  const volSlice = candles.slice(Math.max(0, candles.length - 22), Math.max(1, candles.length - 2));
  const avgVol = volSlice.length > 0 ? volSlice.reduce((s, c) => s + c.volume, 0) / volSlice.length : 1;
  const currVol = candles[lastIdx]?.volume ?? avgVol;
  const prevVol = candles[lastIdx - 1]?.volume ?? currVol;
  const effectiveVol = currVol < avgVol * 0.25 ? prevVol : currVol;
  const volumeRatio = avgVol > 0 ? effectiveVol / avgVol : 1;

  // Trend bias composite score (-4 to +4)
  let score = 0;
  if (lastClose > ema9) score += 1;
  else score -= 1;
  if (ema9 > ema21) score += 1;
  else score -= 1;
  if (ema21 > ema50) score += 1;
  else score -= 1;
  if (lastClose > vwap) score += 1;
  else score -= 1;

  let trendBias: IndicatorSnapshot['trendBias'] = 'Neutral';
  if (score >= 4) trendBias = 'Strong Bullish';
  else if (score >= 2) trendBias = 'Bullish';
  else if (score <= -4) trendBias = 'Strong Bearish';
  else if (score <= -2) trendBias = 'Bearish';

  const smc = analyzeSmartMoneyConcepts(candles);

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
    trendBias,
    smc,
  };
}

/**
 * Smart Money Concepts (SMC / ICT) structure analyzer:
 * Detects swing highs/lows, Break of Structure (BOS), Change of Character (CHoCH),
 * Buy/Sell-Side Liquidity Sweeps, Order Blocks (OB), Fair Value Gaps (FVG),
 * and Premium / Discount equilibrium zones.
 */
export function analyzeSmartMoneyConcepts(candles: Candle[]): SmcSnapshot {
  const fallbackPrice = candles[candles.length - 1]?.close ?? 0;
  if (candles.length < 18) {
    return {
      bias: 'Ranging',
      structureEvent: 'None',
      liquiditySweep: 'None',
      orderBlock: null,
      fairValueGap: null,
      zone: 'Equilibrium',
      rangeHigh: fallbackPrice,
      rangeLow: fallbackPrice,
      equilibrium: fallbackPrice,
    };
  }

  const recent = candles.slice(-40);
  const curr = recent[recent.length - 1];
  const prev = recent[recent.length - 2];

  // Dealing range over last 30 completed bars (excluding active candle for breakout/sweep checks)
  const lookback = recent.slice(Math.max(0, recent.length - 30), recent.length - 1);
  let rangeHigh = -Infinity;
  let rangeLow = Infinity;
  for (const c of lookback) {
    if (c.high > rangeHigh) rangeHigh = c.high;
    if (c.low < rangeLow) rangeLow = c.low;
  }
  if (!Number.isFinite(rangeHigh) || !Number.isFinite(rangeLow) || rangeHigh <= rangeLow) {
    rangeHigh = curr.high;
    rangeLow = curr.low;
  }
  const equilibrium = (rangeHigh + rangeLow) / 2;
  const rangeSpan = Math.max(rangeHigh - rangeLow, 1e-9);
  const posInRange = (curr.close - rangeLow) / rangeSpan;
  const zone: SmcSnapshot['zone'] =
    posInRange <= 0.42 ? 'Discount' : posInRange >= 0.58 ? 'Premium' : 'Equilibrium';

  // Detect 3-bar pivot swing highs and lows
  const swingHighs: { idx: number; price: number }[] = [];
  const swingLows: { idx: number; price: number }[] = [];
  for (let i = 2; i < recent.length - 2; i++) {
    const c = recent[i];
    if (
      c.high >= recent[i - 1].high &&
      c.high >= recent[i - 2].high &&
      c.high >= recent[i + 1].high &&
      c.high >= recent[i + 2].high
    ) {
      swingHighs.push({ idx: i, price: c.high });
    }
    if (
      c.low <= recent[i - 1].low &&
      c.low <= recent[i - 2].low &&
      c.low <= recent[i + 1].low &&
      c.low <= recent[i + 2].low
    ) {
      swingLows.push({ idx: i, price: c.low });
    }
  }

  const lastSwH = swingHighs[swingHighs.length - 1];
  const prevSwH = swingHighs[swingHighs.length - 2];
  const lastSwL = swingLows[swingLows.length - 1];
  const prevSwL = swingLows[swingLows.length - 2];

  // Prior trend bias from swing structure
  let priorBias: SmcSnapshot['bias'] = 'Ranging';
  if (lastSwH && prevSwH && lastSwL && prevSwL) {
    if (lastSwH.price > prevSwH.price && lastSwL.price > prevSwL.price) priorBias = 'Bullish';
    else if (lastSwH.price < prevSwH.price && lastSwL.price < prevSwL.price) priorBias = 'Bearish';
  } else {
    const midStart = recent[0].close;
    priorBias = curr.close > midStart * 1.0005 ? 'Bullish' : curr.close < midStart * 0.9995 ? 'Bearish' : 'Ranging';
  }

  // BOS / CHoCH detection
  let structureEvent: SmcSnapshot['structureEvent'] = 'None';
  const refHigh = lastSwH?.price ?? rangeHigh;
  const refLow = lastSwL?.price ?? rangeLow;

  if (curr.close > refHigh && prev.close <= refHigh) {
    structureEvent = priorBias === 'Bearish' ? 'CHoCH Bull' : 'BOS Bull';
  } else if (curr.close < refLow && prev.close >= refLow) {
    structureEvent = priorBias === 'Bullish' ? 'CHoCH Bear' : 'BOS Bear';
  } else if (curr.close > refHigh && curr.close > curr.open) {
    structureEvent = priorBias === 'Bearish' ? 'CHoCH Bull' : 'BOS Bull';
  } else if (curr.close < refLow && curr.close < curr.open) {
    structureEvent = priorBias === 'Bullish' ? 'CHoCH Bear' : 'BOS Bear';
  }

  // Liquidity Sweep detection (wick grabs beyond swing level then closes back inside)
  let liquiditySweep: SmcSnapshot['liquiditySweep'] = 'None';
  if (lastSwL && ((curr.low < lastSwL.price && curr.close > lastSwL.price) || (prev.low < lastSwL.price && prev.close > lastSwL.price))) {
    liquiditySweep = 'SSL Swept';
  } else if (lastSwH && ((curr.high > lastSwH.price && curr.close < lastSwH.price) || (prev.high > lastSwH.price && prev.close < lastSwH.price))) {
    liquiditySweep = 'BSL Swept';
  }

  // Latest unmitigated Fair Value Gap (FVG) in last 14 bars
  let fairValueGap: SmcSnapshot['fairValueGap'] = null;
  for (let i = recent.length - 1; i >= Math.max(2, recent.length - 14); i--) {
    const c1 = recent[i - 2];
    const c3 = recent[i];
    if (c3.low > c1.high) {
      fairValueGap = { type: 'bullish', top: c3.low, bottom: c1.high };
      break;
    }
    if (c3.high < c1.low) {
      fairValueGap = { type: 'bearish', top: c1.low, bottom: c3.high };
      break;
    }
  }

  // Latest Order Block (last opposing candle prior to strong displacement bar)
  let orderBlock: SmcSnapshot['orderBlock'] = null;
  const avgBody =
    recent.reduce((sum, c) => sum + Math.abs(c.close - c.open), 0) / Math.max(recent.length, 1);
  for (let i = recent.length - 2; i >= Math.max(1, recent.length - 18); i--) {
    const disp = recent[i];
    const ob = recent[i - 1];
    const dispBody = Math.abs(disp.close - disp.open);
    if (dispBody < avgBody * 1.35) continue;
    if (disp.close > disp.open && ob.close < ob.open) {
      orderBlock = { type: 'bullish', high: ob.high, low: ob.low };
      break;
    }
    if (disp.close < disp.open && ob.close > ob.open) {
      orderBlock = { type: 'bearish', high: ob.high, low: ob.low };
      break;
    }
  }

  let bias: SmcSnapshot['bias'] = priorBias;
  if (structureEvent === 'BOS Bull' || structureEvent === 'CHoCH Bull' || liquiditySweep === 'SSL Swept') {
    bias = 'Bullish';
  } else if (structureEvent === 'BOS Bear' || structureEvent === 'CHoCH Bear' || liquiditySweep === 'BSL Swept') {
    bias = 'Bearish';
  }

  return {
    bias,
    structureEvent,
    liquiditySweep,
    orderBlock,
    fairValueGap,
    zone,
    rangeHigh,
    rangeLow,
    equilibrium,
  };
}

export function chooseRegimeStrategy(
  indicators: IndicatorSnapshot,
  lastPrice: number
): { strategy: StrategyId; label: string; regime: string; reason: string } {
  const smc = indicators.smc;
  if (
    smc &&
    (smc.liquiditySweep !== 'None' ||
      smc.structureEvent !== 'None' ||
      (smc.fairValueGap && smc.orderBlock))
  ) {
    const parts: string[] = [];
    if (smc.liquiditySweep !== 'None') parts.push(smc.liquiditySweep);
    if (smc.structureEvent !== 'None') parts.push(smc.structureEvent);
    if (smc.orderBlock) parts.push(`${smc.orderBlock.type} OB`);
    if (smc.fairValueGap) parts.push(`${smc.fairValueGap.type} FVG`);
    return {
      strategy: 'smart_money_concepts',
      label: 'Smart Money (SMC)',
      regime: `${smc.bias} Structure (${smc.zone})`,
      reason: `Institutional setup detected: ${parts.join(' + ')}`,
    };
  }

  if (indicators.isSqueeze || indicators.bbWidthPct < 0.35) {
    return {
      strategy: 'bollinger_squeeze',
      label: 'BB Squeeze',
      regime: 'Volatility Compression',
      reason: `Bollinger bands compressed (${indicators.bbWidthPct.toFixed(2)}%) — priming breakout play`,
    };
  }

  if (indicators.rsi14 <= 31 || indicators.rsi14 >= 69) {
    return {
      strategy: 'rsi_reversal',
      label: 'RSI Reversal',
      regime: indicators.rsi14 <= 31 ? 'Oversold Exhaustion' : 'Overbought Exhaustion',
      reason: `Stretched RSI (${indicators.rsi14.toFixed(1)}) favoring mean-reversion scalp`,
    };
  }

  const alignedUp = indicators.ema9 > indicators.ema21 && indicators.ema21 > indicators.ema50;
  const alignedDown = indicators.ema9 < indicators.ema21 && indicators.ema21 < indicators.ema50;
  const emaGap = Math.abs(indicators.ema9 - indicators.ema21) / Math.max(lastPrice, 1e-6);

  if (indicators.volumeRatio >= 1.28) {
    return {
      strategy: 'vwap_breakout',
      label: 'VWAP Breakout',
      regime: 'Volume Expansion',
      reason: `Relative volume surged ${indicators.volumeRatio.toFixed(2)}x near VWAP`,
    };
  }

  if ((alignedUp || alignedDown) && emaGap > 0.0004) {
    return {
      strategy: 'ema_pullback',
      label: 'EMA Pullback',
      regime: alignedUp ? 'Clean Uptrend' : 'Clean Downtrend',
      reason: `EMA 9/21/50 ribbon aligned (${alignedUp ? 'bullish' : 'bearish'}) — tracking pullbacks`,
    };
  }

  return {
    strategy: 'bidirectional_adaptive',
    label: 'Dual-Side Adaptive',
    regime: 'Balanced Range',
    reason: 'Mixed ribbon flow — scanning both sides with tight break-even locks',
  };
}

export interface StrategyEvaluation {
  side: OrderSide;
  confidence: number;
  strategy: StrategyId;
  strategyLabel: string;
  reason: string;
  patternName: string | null;
}

export function evaluateRawPriceDirection(
  candles: Candle[],
  windowBars = 5
): { side: OrderSide; currentPrice: number; lookbackPrice: number; delta: number; windowUsed: number } | null {
  const safeWindow = Math.max(1, Math.round(windowBars));
  if (candles.length < 2) return null;
  const currIdx = candles.length - 1;
  const refIdx = Math.max(0, currIdx - safeWindow);
  if (currIdx === refIdx) return null;
  const currentPrice = candles[currIdx].close;
  const lookbackPrice = candles[refIdx].close;
  const delta = currentPrice - lookbackPrice;
  if (delta === 0) {
    const barDelta = candles[currIdx].close - candles[currIdx].open;
    if (barDelta === 0) return null;
    return {
      side: barDelta > 0 ? 'BUY' : 'SELL',
      currentPrice,
      lookbackPrice,
      delta: barDelta,
      windowUsed: currIdx - refIdx,
    };
  }
  return {
    side: delta > 0 ? 'BUY' : 'SELL',
    currentPrice,
    lookbackPrice,
    delta,
    windowUsed: currIdx - refIdx,
  };
}

export function evaluateScalpSignal(
  candles: Candle[],
  indicators: IndicatorSnapshot,
  patterns: CandlestickPattern[],
  activeStrategy: StrategyId,
  rawPriceWindow = 5
): StrategyEvaluation | null {
  if (activeStrategy === 'autopilot_ladder') {
    const dir = evaluateRawPriceDirection(candles, rawPriceWindow);
    if (!dir) return null;
    return {
      side: dir.side,
      confidence: 80,
      strategy: 'autopilot_ladder',
      strategyLabel: 'Autopilot v5 Ladder',
      patternName: null,
      reason: `Raw price ${dir.side === 'BUY' ? 'above' : 'below'} ${dir.windowUsed}-bar lookback (${dir.currentPrice.toFixed(5)} vs ${dir.lookbackPrice.toFixed(5)}) — no indicators`,
    };
  }

  if (candles.length < 30) return null;

  const curr = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const prev2 = candles[candles.length - 3];

  const closes = candles.map((c) => c.close);
  const ema9Series = calcEMASeries(closes, 9);
  const ema21Series = calcEMASeries(closes, 21);
  const prevEma9 = ema9Series[ema9Series.length - 2];
  const prevEma21 = ema21Series[ema21Series.length - 2];

  const recentPattern =
    patterns.length > 0 && patterns[patterns.length - 1].candleIndex >= candles.length - 2
      ? patterns[patterns.length - 1]
      : null;

  const candidates: StrategyEvaluation[] = [];
  const isAuto = activeStrategy === 'auto_adaptive';
  const smc = indicators.smc ?? analyzeSmartMoneyConcepts(candles);

  // -1. Smart Money Concepts (SMC / ICT): Liquidity Sweeps, BOS/CHoCH, Order Blocks, FVGs, Discount/Premium
  if (activeStrategy === 'smart_money_concepts' || activeStrategy === 'multi_confluence' || isAuto) {
    const bullObTouch =
      smc.orderBlock?.type === 'bullish' &&
      curr.low <= smc.orderBlock.high * 1.0012 &&
      curr.close >= smc.orderBlock.low * 0.9985 &&
      curr.close > curr.open;
    const bearObTouch =
      smc.orderBlock?.type === 'bearish' &&
      curr.high >= smc.orderBlock.low * 0.9988 &&
      curr.close <= smc.orderBlock.high * 1.0015 &&
      curr.close < curr.open;
    const bullFvgFill =
      smc.fairValueGap?.type === 'bullish' &&
      curr.low <= smc.fairValueGap.top &&
      curr.close > smc.fairValueGap.bottom &&
      curr.close > curr.open;
    const bearFvgFill =
      smc.fairValueGap?.type === 'bearish' &&
      curr.high >= smc.fairValueGap.bottom &&
      curr.close < smc.fairValueGap.top &&
      curr.close < curr.open;

    const bullStructure =
      smc.liquiditySweep === 'SSL Swept' ||
      smc.structureEvent === 'BOS Bull' ||
      smc.structureEvent === 'CHoCH Bull';
    const bearStructure =
      smc.liquiditySweep === 'BSL Swept' ||
      smc.structureEvent === 'BOS Bear' ||
      smc.structureEvent === 'CHoCH Bear';

    if ((bullStructure || bullObTouch || bullFvgFill) && smc.zone !== 'Premium' && curr.close >= curr.open) {
      let conf = 68;
      const tags: string[] = [];
      if (smc.liquiditySweep === 'SSL Swept') { conf += 10; tags.push('SSL sweep'); }
      if (smc.structureEvent === 'BOS Bull' || smc.structureEvent === 'CHoCH Bull') {
        conf += 9;
        tags.push(smc.structureEvent);
      }
      if (bullObTouch) { conf += 7; tags.push('Bull OB'); }
      if (bullFvgFill) { conf += 6; tags.push('FVG fill'); }
      if (smc.zone === 'Discount') { conf += 5; tags.push('Discount'); }
      if (recentPattern?.bias === 'bullish') conf += 4;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(97, conf),
        strategy: 'smart_money_concepts',
        strategyLabel: 'Smart Money (SMC)',
        patternName: recentPattern?.name ?? (tags[0] || null),
        reason: `SMC bullish entry: ${tags.length > 0 ? tags.join(' + ') : 'Demand structure'}`,
      });
    }

    if ((bearStructure || bearObTouch || bearFvgFill) && smc.zone !== 'Discount' && curr.close <= curr.open) {
      let conf = 68;
      const tags: string[] = [];
      if (smc.liquiditySweep === 'BSL Swept') { conf += 10; tags.push('BSL sweep'); }
      if (smc.structureEvent === 'BOS Bear' || smc.structureEvent === 'CHoCH Bear') {
        conf += 9;
        tags.push(smc.structureEvent);
      }
      if (bearObTouch) { conf += 7; tags.push('Bear OB'); }
      if (bearFvgFill) { conf += 6; tags.push('FVG fill'); }
      if (smc.zone === 'Premium') { conf += 5; tags.push('Premium'); }
      if (recentPattern?.bias === 'bearish') conf += 4;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(97, conf),
        strategy: 'smart_money_concepts',
        strategyLabel: 'Smart Money (SMC)',
        patternName: recentPattern?.name ?? (tags[0] || null),
        reason: `SMC bearish entry: ${tags.length > 0 ? tags.join(' + ') : 'Supply structure'}`,
      });
    }
  }

  // 0. Dual-Side Regime Adaptive (scalps both BUY & SELL depending on trend or range regime)
  if (activeStrategy === 'bidirectional_adaptive' || isAuto) {
    const spreadBand = Math.abs(indicators.ema9 - indicators.ema21) / Math.max(curr.close, 1);
    const isTrendingUp = indicators.ema9 > indicators.ema21 && indicators.ema21 > indicators.ema50;
    const isTrendingDown = indicators.ema9 < indicators.ema21 && indicators.ema21 < indicators.ema50;
    const isRangeRegime = !isTrendingUp && !isTrendingDown && spreadBand < 0.0022;

    // Trend-continuation BUY pullback
    if (
      isTrendingUp &&
      curr.close > indicators.vwap &&
      prev.low <= indicators.ema21 * 1.0015 &&
      curr.close > indicators.ema9 &&
      curr.close > curr.open &&
      indicators.rsi14 >= 44 &&
      indicators.rsi14 <= 68
    ) {
      let conf = 72;
      if (indicators.macdHist > 0) conf += 7;
      if (recentPattern?.bias === 'bullish') conf += 8;
      if (indicators.volumeRatio >= 1.1) conf += 5;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(96, conf),
        strategy: 'bidirectional_adaptive',
        strategyLabel: 'Dual-Side (Trend BUY)',
        patternName: recentPattern?.name ?? null,
        reason: 'Uptrend regime pullback reclaimed EMA 9 above VWAP with bullish confirmation',
      });
    }

    // Trend-continuation SELL rally
    if (
      isTrendingDown &&
      curr.close < indicators.vwap &&
      prev.high >= indicators.ema21 * 0.9985 &&
      curr.close < indicators.ema9 &&
      curr.close < curr.open &&
      indicators.rsi14 <= 56 &&
      indicators.rsi14 >= 32
    ) {
      let conf = 72;
      if (indicators.macdHist < 0) conf += 7;
      if (recentPattern?.bias === 'bearish') conf += 8;
      if (indicators.volumeRatio >= 1.1) conf += 5;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(96, conf),
        strategy: 'bidirectional_adaptive',
        strategyLabel: 'Dual-Side (Trend SELL)',
        patternName: recentPattern?.name ?? null,
        reason: 'Downtrend regime rally rejected EMA 9 below VWAP with bearish confirmation',
      });
    }

    // Range-bound mean reversion: BUY lower band oversold
    if (
      (isRangeRegime || indicators.rsi14 <= 34) &&
      curr.low <= indicators.bbLower * 1.0014 &&
      curr.close > curr.open &&
      indicators.rsi14 <= 40
    ) {
      let conf = 70;
      if (indicators.rsi14 <= 30) conf += 9;
      if (recentPattern?.bias === 'bullish') conf += 8;
      if (curr.close > prev.close) conf += 4;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(95, conf),
        strategy: 'bidirectional_adaptive',
        strategyLabel: 'Dual-Side (Range BUY)',
        patternName: recentPattern?.name ?? null,
        reason: `Range-bound oversold bounce off lower Bollinger band (RSI ${indicators.rsi14.toFixed(1)})`,
      });
    }

    // Range-bound mean reversion: SELL upper band overbought
    if (
      (isRangeRegime || indicators.rsi14 >= 66) &&
      curr.high >= indicators.bbUpper * 0.9986 &&
      curr.close < curr.open &&
      indicators.rsi14 >= 60
    ) {
      let conf = 70;
      if (indicators.rsi14 >= 70) conf += 9;
      if (recentPattern?.bias === 'bearish') conf += 8;
      if (curr.close < prev.close) conf += 4;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(95, conf),
        strategy: 'bidirectional_adaptive',
        strategyLabel: 'Dual-Side (Range SELL)',
        patternName: recentPattern?.name ?? null,
        reason: `Range-bound overbought rejection off upper Bollinger band (RSI ${indicators.rsi14.toFixed(1)})`,
      });
    }

    // Active micro-momentum fallback so bidirectional scalping stays responsive
    if (candidates.length === 0) {
      const bullMicro = curr.close > indicators.ema9 && curr.close > curr.open && indicators.macdHist > 0 && indicators.rsi14 < 70;
      const bearMicro = curr.close < indicators.ema9 && curr.close < curr.open && indicators.macdHist < 0 && indicators.rsi14 > 30;
      if (bullMicro && (curr.close > prev.high || recentPattern?.bias === 'bullish')) {
        candidates.push({
          side: 'BUY',
          confidence: 69,
          strategy: 'bidirectional_adaptive',
          strategyLabel: 'Dual-Side (Momentum BUY)',
          patternName: recentPattern?.name ?? null,
          reason: 'Bullish micro-channel break above EMA 9 with positive MACD histogram',
        });
      } else if (bearMicro && (curr.close < prev.low || recentPattern?.bias === 'bearish')) {
        candidates.push({
          side: 'SELL',
          confidence: 69,
          strategy: 'bidirectional_adaptive',
          strategyLabel: 'Dual-Side (Momentum SELL)',
          patternName: recentPattern?.name ?? null,
          reason: 'Bearish micro-channel break below EMA 9 with negative MACD histogram',
        });
      }
    }
  }

  // 1. EMA 9/21 Trend Pullback
  if (activeStrategy === 'ema_pullback' || activeStrategy === 'multi_confluence' || isAuto) {
    const bullishTrend = indicators.ema9 > indicators.ema21 && indicators.ema21 >= indicators.ema50 * 0.9994;
    const bearishTrend = indicators.ema9 < indicators.ema21 && indicators.ema21 <= indicators.ema50 * 1.0006;

    const freshCrossUp = prevEma9 <= prevEma21 && indicators.ema9 > indicators.ema21;
    const freshCrossDown = prevEma9 >= prevEma21 && indicators.ema9 < indicators.ema21;

    const bullPullback =
      bullishTrend &&
      (prev.low <= indicators.ema21 * 1.0012 || freshCrossUp) &&
      curr.close > indicators.ema9 &&
      curr.close > curr.open &&
      indicators.rsi14 > 42 &&
      indicators.rsi14 < 72;

    const bearPullback =
      bearishTrend &&
      (prev.high >= indicators.ema21 * 0.9988 || freshCrossDown) &&
      curr.close < indicators.ema9 &&
      curr.close < curr.open &&
      indicators.rsi14 < 58 &&
      indicators.rsi14 > 28;

    if (bullPullback) {
      let conf = 64;
      if (freshCrossUp) conf += 10;
      if (indicators.macdHist > 0) conf += 8;
      if (curr.close > indicators.vwap) conf += 6;
      if (recentPattern?.bias === 'bullish') conf += 7;
      if (indicators.volumeRatio > 1.15) conf += 5;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(96, conf),
        strategy: 'ema_pullback',
        strategyLabel: 'EMA 9/21 Pullback',
        patternName: recentPattern?.name ?? null,
        reason: freshCrossUp
          ? 'EMA 9 crossed above EMA 21 with trend confirmation'
          : 'Bullish pullback reclaimed EMA 9 ribbon inside uptrend',
      });
    } else if (bearPullback) {
      let conf = 64;
      if (freshCrossDown) conf += 10;
      if (indicators.macdHist < 0) conf += 8;
      if (curr.close < indicators.vwap) conf += 6;
      if (recentPattern?.bias === 'bearish') conf += 7;
      if (indicators.volumeRatio > 1.15) conf += 5;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(96, conf),
        strategy: 'ema_pullback',
        strategyLabel: 'EMA 9/21 Pullback',
        patternName: recentPattern?.name ?? null,
        reason: freshCrossDown
          ? 'EMA 9 crossed below EMA 21 confirming downside momentum'
          : 'Bearish pullback rejected EMA 9 ribbon inside downtrend',
      });
    }
  }

  // 2. VWAP Momentum Breakout (checks both session VWAP & rolling 24-bar VWAP)
  if (activeStrategy === 'vwap_breakout' || activeStrategy === 'multi_confluence' || isAuto) {
    const rollingSlice = candles.slice(Math.max(0, candles.length - 25), candles.length - 1);
    let rPV = 0;
    let rVol = 0;
    for (const bar of rollingSlice) {
      rPV += ((bar.high + bar.low + bar.close) / 3) * bar.volume;
      rVol += bar.volume;
    }
    const rollingVwap = rVol > 0 ? rPV / rVol : indicators.vwap;
    const anchorVwap =
      Math.abs(curr.close - indicators.vwap) / Math.max(indicators.vwap, 1e-9) < 0.003
        ? indicators.vwap
        : rollingVwap;

    const reclaimedVwap = prev.close <= anchorVwap && curr.close > anchorVwap;
    const lostVwap = prev.close >= anchorVwap && curr.close < anchorVwap;
    const bullVwapPush =
      curr.close > anchorVwap &&
      curr.close > curr.open &&
      (reclaimedVwap ||
        (prev.low <= anchorVwap * 1.001 && curr.close > prev.high * 0.9999) ||
        (indicators.macdHist > 0 && curr.close > indicators.ema9));
    const bearVwapPush =
      curr.close < anchorVwap &&
      curr.close < curr.open &&
      (lostVwap ||
        (prev.high >= anchorVwap * 0.999 && curr.close < prev.low * 1.0001) ||
        (indicators.macdHist < 0 && curr.close < indicators.ema9));
    const highVol = indicators.volumeRatio >= 1.02;

    if (bullVwapPush && highVol && (reclaimedVwap || curr.close > prev.close)) {
      let conf = 68 + (indicators.volumeRatio > 1.3 ? 9 : 4);
      if (reclaimedVwap) conf += 4;
      if (indicators.ema9 > indicators.ema21) conf += 7;
      if (recentPattern?.bias === 'bullish') conf += 6;
      if (indicators.rsi14 > 48 && indicators.rsi14 < 74) conf += 4;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(95, conf),
        strategy: 'vwap_breakout',
        strategyLabel: 'VWAP Breakout',
        patternName: recentPattern?.name ?? null,
        reason: reclaimedVwap
          ? `Price reclaimed VWAP on ${indicators.volumeRatio.toFixed(2)}x relative volume`
          : `Bullish VWAP continuation push on ${indicators.volumeRatio.toFixed(2)}x relative volume`,
      });
    } else if (bearVwapPush && highVol && (lostVwap || curr.close < prev.close)) {
      let conf = 68 + (indicators.volumeRatio > 1.3 ? 9 : 4);
      if (lostVwap) conf += 4;
      if (indicators.ema9 < indicators.ema21) conf += 7;
      if (recentPattern?.bias === 'bearish') conf += 6;
      if (indicators.rsi14 < 52 && indicators.rsi14 > 26) conf += 4;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(95, conf),
        strategy: 'vwap_breakout',
        strategyLabel: 'VWAP Breakout',
        patternName: recentPattern?.name ?? null,
        reason: lostVwap
          ? `Price broke below VWAP on ${indicators.volumeRatio.toFixed(2)}x relative volume`
          : `Bearish VWAP rejection push on ${indicators.volumeRatio.toFixed(2)}x relative volume`,
      });
    }
  }

  // 3. RSI Exhaustion & Reversal
  if (activeStrategy === 'rsi_reversal' || activeStrategy === 'multi_confluence' || isAuto) {
    const oversoldBounce =
      indicators.rsi14 <= 34 &&
      (curr.close > curr.open || recentPattern?.bias === 'bullish') &&
      curr.low <= indicators.bbLower * 1.0012;

    const overboughtReject =
      indicators.rsi14 >= 66 &&
      (curr.close < curr.open || recentPattern?.bias === 'bearish') &&
      curr.high >= indicators.bbUpper * 0.9988;

    if (oversoldBounce) {
      let conf = 62;
      if (indicators.rsi14 < 28) conf += 10;
      if (recentPattern?.bias === 'bullish') conf += 11;
      if (curr.low < prev.low && curr.close > prev.close) conf += 6;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(94, conf),
        strategy: 'rsi_reversal',
        strategyLabel: 'RSI Reversal',
        patternName: recentPattern?.name ?? null,
        reason: `Oversold RSI (${indicators.rsi14.toFixed(1)}) bouncing off lower Bollinger band`,
      });
    } else if (overboughtReject) {
      let conf = 62;
      if (indicators.rsi14 > 72) conf += 10;
      if (recentPattern?.bias === 'bearish') conf += 11;
      if (curr.high > prev.high && curr.close < prev.close) conf += 6;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(94, conf),
        strategy: 'rsi_reversal',
        strategyLabel: 'RSI Reversal',
        patternName: recentPattern?.name ?? null,
        reason: `Overbought RSI (${indicators.rsi14.toFixed(1)}) rejecting upper Bollinger band`,
      });
    }
  }

  // 4. Bollinger Volatility Squeeze Breakout
  if (activeStrategy === 'bollinger_squeeze' || activeStrategy === 'multi_confluence' || isAuto) {
    const recentHigh = Math.max(prev.high, prev2.high);
    const recentLow = Math.min(prev.low, prev2.low);
    const breakUp = curr.close > recentHigh && curr.close > indicators.bbMiddle;
    const breakDown = curr.close < recentLow && curr.close < indicators.bbMiddle;

    if ((indicators.isSqueeze || indicators.bbWidthPct < 0.45) && breakUp) {
      let conf = 68;
      if (indicators.volumeRatio > 1.2) conf += 9;
      if (indicators.ema9 > indicators.ema21) conf += 7;
      if (recentPattern?.bias === 'bullish') conf += 6;
      candidates.push({
        side: 'BUY',
        confidence: Math.min(96, conf),
        strategy: 'bollinger_squeeze',
        strategyLabel: 'Bollinger Squeeze',
        patternName: recentPattern?.name ?? null,
        reason: `Tight range breakout above ${recentHigh.toFixed(2)} expanding volatility`,
      });
    } else if ((indicators.isSqueeze || indicators.bbWidthPct < 0.45) && breakDown) {
      let conf = 68;
      if (indicators.volumeRatio > 1.2) conf += 9;
      if (indicators.ema9 < indicators.ema21) conf += 7;
      if (recentPattern?.bias === 'bearish') conf += 6;
      candidates.push({
        side: 'SELL',
        confidence: Math.min(96, conf),
        strategy: 'bollinger_squeeze',
        strategyLabel: 'Bollinger Squeeze',
        patternName: recentPattern?.name ?? null,
        reason: `Tight range breakdown below ${recentLow.toFixed(2)} expanding volatility`,
      });
    }
  }

  if (candidates.length === 0) return null;

  // In auto_adaptive mode, boost the candidate whose strategy matches the detected market regime
  if (isAuto) {
    const preferred = chooseRegimeStrategy(indicators, curr.close);
    for (const c of candidates) {
      if (c.strategy === preferred.strategy) {
        c.confidence = Math.min(98, c.confidence + 5);
      }
    }
  }

  // Pick strongest candidate; boost slightly for multi-confluence agreement
  candidates.sort((a, b) => b.confidence - a.confidence);
  const top = candidates[0];
  const sameDirectionCount = candidates.filter((c) => c.side === top.side).length;
  if ((activeStrategy === 'multi_confluence' || isAuto) && sameDirectionCount >= 2) {
    return {
      ...top,
      confidence: Math.min(97, top.confidence + 4),
      strategy: isAuto ? top.strategy : 'multi_confluence',
      strategyLabel: isAuto ? `Auto · ${top.strategyLabel}` : `Confluence (${sameDirectionCount}x)`,
      reason: `${top.reason} (${sameDirectionCount}x aligned)`,
    };
  }
  if (isAuto) {
    return {
      ...top,
      strategyLabel: `Auto · ${top.strategyLabel}`,
    };
  }
  return top;
}

export function roundPrice(price: number, instrument: InstrumentConfig): number {
  const factor = Math.pow(10, instrument.digits);
  return Math.round(price * factor) / factor;
}

export function calcPositionPnl(
  side: OrderSide,
  entryPrice: number,
  currentPrice: number,
  lotSize: number,
  instrument: InstrumentConfig
): number {
  const diff = side === 'BUY' ? currentPrice - entryPrice : entryPrice - currentPrice;
  return diff * lotSize * instrument.contractSize;
}

export function calcLotSizeFromRisk(
  accountBalance: number,
  riskPct: number,
  slDistancePrice: number,
  instrument: InstrumentConfig
): number {
  const riskUsd = Math.max(10, (accountBalance * riskPct) / 100);
  const lossPerLot = Math.max(slDistancePrice * instrument.contractSize, 1);
  const rawLots = riskUsd / lossPerLot;
  // Clamp to sensible MT5 lot sizing
  const clamped = Math.max(0.01, Math.min(25, Math.round(rawLots * 100) / 100));
  return clamped;
}
