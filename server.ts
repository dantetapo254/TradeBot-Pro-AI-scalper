import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { ScalpingEngine } from './server/engine.ts';
import { generateMql5BridgeScript } from './server/mt5Template.ts';
import { INSTRUMENT_MAP, STRATEGY_MAP } from './src/lib/instruments.ts';
import type { AiAnalysisResponse, ExecutionMode, OrderSide, StrategyId, Timeframe } from './src/types/trading.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));

// Shared server-side Gemini client (API key remains strictly on server)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const engine = new ScalpingEngine();
engine.start();

// Middleware verifying MT5 Expert Advisor outbound token
function requireMt5Auth(req: Request, res: Response, next: NextFunction): void {
  const token = req.header('X-MT5-Token');
  if (!engine.verifyMt5Token(token)) {
    const reason = token ? 'Token mismatch (X-MT5-Token does not match active server token)' : 'Missing X-MT5-Token header';
    engine.recordMt5Rejection(reason);
    res.status(401).json({ error: 'Invalid or missing X-MT5-Token header.' });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Live Market & Bot SSE Stream
// ---------------------------------------------------------------------------
app.get('/api/stream', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Send immediate initial snapshot
  res.write(`event: snapshot\ndata: ${JSON.stringify(engine.getSnapshot())}\n\n`);

  const unsubscribe = engine.subscribe((evt) => {
    try {
      res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt.data)}\n\n`);
    } catch {
      unsubscribe();
    }
  });

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 15_000);

  req.on('close', () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
});

// ---------------------------------------------------------------------------
// Core Trading & Snapshot Endpoints
// ---------------------------------------------------------------------------
app.get('/api/snapshot', (_req: Request, res: Response) => {
  res.json(engine.getSnapshot());
});

app.get('/api/chart/:symbol', (req: Request, res: Response) => {
  const symbol = String(req.params.symbol || '').toUpperCase();
  if (!INSTRUMENT_MAP[symbol]) {
    res.status(404).json({ error: `Unknown instrument symbol: ${symbol}` });
    return;
  }
  const tfRaw = String(req.query.timeframe || '1m');
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';
  const payload = engine.getSymbolChart(symbol, timeframe);
  res.json(payload);
});

app.post('/api/orders/manual', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const symbol = String(body.symbol || '').toUpperCase();
    const side = String(body.side || '').toUpperCase() as OrderSide;
    const lotSize = Number(body.lotSize);
    const stopLoss = body.stopLoss !== undefined && body.stopLoss !== '' ? Number(body.stopLoss) : undefined;
    const takeProfit = body.takeProfit !== undefined && body.takeProfit !== '' ? Number(body.takeProfit) : undefined;

    if (!INSTRUMENT_MAP[symbol]) {
      res.status(400).json({ error: 'Invalid or unsupported symbol.' });
      return;
    }
    if (side !== 'BUY' && side !== 'SELL') {
      res.status(400).json({ error: 'Order side must be BUY or SELL.' });
      return;
    }
    if (!Number.isFinite(lotSize) || lotSize <= 0 || lotSize > 50) {
      res.status(400).json({ error: 'Lot size must be between 0.01 and 50.00.' });
      return;
    }

    const pos = engine.openPositionInternal({
      symbol,
      side,
      lotSize,
      stopLoss,
      takeProfit,
      strategyLabel: typeof body.strategyLabel === 'string' ? body.strategyLabel.slice(0, 32) : 'Manual Scalp',
    });

    res.status(201).json({ position: pos, snapshot: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to execute order.' });
  }
});

app.post('/api/orders/close', (req: Request, res: Response) => {
  const positionId = String(req.body?.positionId || '');
  if (!positionId) {
    res.status(400).json({ error: 'positionId is required.' });
    return;
  }
  const trade = engine.closePositionInternal(positionId, 'MANUAL');
  if (!trade) {
    res.status(404).json({ error: 'Open position not found.' });
    return;
  }
  res.json({ trade, snapshot: engine.getSnapshot() });
});

app.post('/api/orders/flatten', (_req: Request, res: Response) => {
  const closedCount = engine.flattenAll('MANUAL');
  res.json({ closedCount, snapshot: engine.getSnapshot() });
});

app.post('/api/bot/toggle', (req: Request, res: Response) => {
  const running = Boolean(req.body?.running);
  const account = engine.setBotRunning(running);
  res.json({ account, snapshot: engine.getSnapshot() });
});

app.post('/api/bot/reset-session', (_req: Request, res: Response) => {
  res.json(engine.resetSession());
});

app.post('/api/settings', (req: Request, res: Response) => {
  const updated = engine.updateRiskSettings(req.body ?? {});
  res.json({ riskSettings: updated, snapshot: engine.getSnapshot() });
});

app.post('/api/backtest', (req: Request, res: Response) => {
  const symbol = String(req.body?.symbol || 'NVDA').toUpperCase();
  const tfRaw = String(req.body?.timeframe || '1m');
  const strategyRaw = String(req.body?.strategy || 'multi_confluence');

  if (!INSTRUMENT_MAP[symbol]) {
    res.status(400).json({ error: 'Invalid symbol.' });
    return;
  }
  if (!STRATEGY_MAP[strategyRaw]) {
    res.status(400).json({ error: 'Invalid strategy.' });
    return;
  }
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';

  const result = engine.runBacktest(symbol, timeframe, strategyRaw as StrategyId);
  res.json(result);
});

// ---------------------------------------------------------------------------
// Real AI Scalping Analysis via Gemini Interactions API
// ---------------------------------------------------------------------------
app.post('/api/ai/analyze', async (req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured. Check your Settings > Secrets panel.',
    });
    return;
  }

  const symbol = String(req.body?.symbol || 'NVDA').toUpperCase();
  const tfRaw = String(req.body?.timeframe || '1m');
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';

  if (!INSTRUMENT_MAP[symbol]) {
    res.status(400).json({ error: 'Invalid symbol.' });
    return;
  }

  const chart = engine.getSymbolChart(symbol, timeframe);
  if (!chart) {
    res.status(404).json({ error: 'Chart data unavailable.' });
    return;
  }

  const recentBars = chart.candles.slice(-24).map((c) => ({
    o: c.open,
    h: c.high,
    l: c.low,
    c: c.close,
    v: c.volume,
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
- Recent Candlestick Patterns: ${recentPatterns.length > 0 ? recentPatterns.join(', ') : 'None significant'}

Last 24 OHLCV Bars (oldest to newest):
${JSON.stringify(recentBars)}

Give precise numeric entryPrice, stopLoss, and takeProfit anchored tightly around ${lastPrice} using ATR (${ind.atr14.toFixed(chart.instrument.digits)}). Target a realistic intraday scalp risk-reward between 1.4 and 2.5. If structure is choppy or conflicted, choose action "WAIT". Keep marketSummary concise (2 short institutional sentences).`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'You are a quantitative intraday scalping strategist specializing in candlestick price action, EMA ribbons, VWAP order flow, and strict ATR-based risk management. Return only valid JSON matching the requested schema.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            action: { type: 'string', enum: ['BUY', 'SELL', 'WAIT'] },
            confidence: { type: 'number', description: 'Confidence percentage from 0 to 100' },
            strategyUsed: { type: 'string' },
            candlestickPattern: { type: 'string' },
            entryPrice: { type: 'number' },
            stopLoss: { type: 'number' },
            takeProfit: { type: 'number' },
            riskRewardRatio: { type: 'number' },
            trendBias: {
              type: 'string',
              enum: ['Strong Bullish', 'Bullish', 'Neutral', 'Bearish', 'Strong Bearish'],
            },
            marketSummary: { type: 'string' },
            keyLevels: {
              type: 'object',
              properties: {
                support: { type: 'number' },
                resistance: { type: 'number' },
              },
              required: ['support', 'resistance'],
            },
            invalidationReason: { type: 'string' },
          },
          required: [
            'action',
            'confidence',
            'strategyUsed',
            'candlestickPattern',
            'entryPrice',
            'stopLoss',
            'takeProfit',
            'riskRewardRatio',
            'trendBias',
            'marketSummary',
            'keyLevels',
            'invalidationReason',
          ],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: 'Gemini returned an empty analysis response.' });
      return;
    }

    const parsed = JSON.parse(text) as Omit<AiAnalysisResponse, 'symbol' | 'analyzedAt'>;
    const response: AiAnalysisResponse = {
      ...parsed,
      symbol,
      analyzedAt: Date.now(),
    };
    res.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reach Gemini API.';
    res.status(502).json({ error: message });
  }
});

// Market-wide AI breakout ranking
app.post('/api/ai/scan-market', async (_req: Request, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured. Check your Settings > Secrets panel.',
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
    pattern: t.latestPattern?.name ?? 'None',
    spread: t.spreadPoints,
  }));

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Rank the top 3 immediate intraday scalping breakout opportunities from this live watchlist snapshot. Focus on trend clarity, relative volume expansion, Bollinger squeeze compression, and tight spreads.\n\n${JSON.stringify(ticks)}`,
      system_instruction:
        'You are a high-speed scalping desk scanner. Be decisive, concise, and avoid generic disclaimers. Return strict JSON.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            marketBrief: { type: 'string' },
            topPicks: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  symbol: { type: 'string' },
                  bias: { type: 'string', enum: ['BUY', 'SELL'] },
                  conviction: { type: 'number' },
                  setupType: { type: 'string' },
                  catalyst: { type: 'string' },
                },
                required: ['symbol', 'bias', 'conviction', 'setupType', 'catalyst'],
              },
            },
          },
          required: ['marketBrief', 'topPicks'],
        },
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) {
      res.status(502).json({ error: 'Gemini returned an empty scan response.' });
      return;
    }
    res.json({ ...JSON.parse(text), scannedAt: Date.now() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Market scan failed.' });
  }
});

// ---------------------------------------------------------------------------
// MetaTrader 5 (MT5) Secure Outbound EA Bridge
// ---------------------------------------------------------------------------
app.post('/api/mt5/mode', (req: Request, res: Response) => {
  const mode = req.body?.mode as ExecutionMode;
  if (mode !== 'paper' && mode !== 'mt5_live') {
    res.status(400).json({ error: 'Mode must be paper or mt5_live.' });
    return;
  }
  const status = engine.setExecutionMode(mode);
  res.json({ mt5: status, snapshot: engine.getSnapshot() });
});

app.post('/api/mt5/broker', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const brokerId = String(body.brokerId || '').trim();
    if (!brokerId) {
      res.status(400).json({ error: 'brokerId is required.' });
      return;
    }
    const status = engine.setBrokerConfig({
      brokerId,
      customName: typeof body.customName === 'string' ? body.customName : undefined,
      customServer: typeof body.customServer === 'string' ? body.customServer : undefined,
      symbolSuffix: typeof body.symbolSuffix === 'string' ? body.symbolSuffix : undefined,
    });
    res.json({ mt5: status, snapshot: engine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid broker selection.' });
  }
});

app.get('/api/mt5/token', (_req: Request, res: Response) => {
  // Returns the in-memory session bridge token for copy/paste into the user's MT5 EA inputs
  res.json({ token: engine.getMt5Token() });
});

app.post('/api/mt5/rotate-token', (_req: Request, res: Response) => {
  const token = engine.rotateMt5Token();
  res.json({ token, mt5: engine.getMt5Status() });
});

app.get('/api/mt5/ea-script', (req: Request, res: Response) => {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const configuredUrl = process.env.APP_URL?.trim();
  const baseUrl = configuredUrl && configuredUrl.startsWith('http') ? configuredUrl : `${proto}://${host}`;
  const mt5Status = engine.getMt5Status();
  const script = generateMql5BridgeScript(baseUrl, {
    brokerName: mt5Status.selectedBrokerName,
    brokerServer: mt5Status.selectedBrokerServer,
    symbolSuffix: mt5Status.symbolSuffix,
  });
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="VortexDesk_Bridge.mq5"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  res.send(script);
});

app.post('/api/mt5/heartbeat', requireMt5Auth, (req: Request, res: Response) => {
  engine.recordMt5Heartbeat(req.body ?? {});
  res.json({ ok: true, serverTime: Date.now() });
});

app.get('/api/mt5/orders', requireMt5Auth, (_req: Request, res: Response) => {
  const commands = engine.dequeuePendingMt5Commands();
  res.json({ commands, serverTime: Date.now() });
});

app.post('/api/mt5/ack', requireMt5Auth, (req: Request, res: Response) => {
  const body = req.body ?? {};
  const commandId = String(body.commandId || '');
  const status = body.status === 'filled' || body.status === 'rejected' ? body.status : null;
  if (!commandId || !status) {
    res.status(400).json({ error: 'commandId and status (filled|rejected) are required.' });
    return;
  }
  const updated = engine.acknowledgeMt5Command({
    commandId,
    status,
    mt5Ticket: typeof body.mt5Ticket === 'number' ? body.mt5Ticket : undefined,
    fillPrice: typeof body.fillPrice === 'number' ? body.fillPrice : undefined,
    brokerMessage: typeof body.brokerMessage === 'string' ? body.brokerMessage : undefined,
    latencyMs: typeof body.latencyMs === 'number' ? body.latencyMs : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Command not found.' });
    return;
  }
  res.json({ ok: true, command: updated });
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite in dev, dist/ in production)
// ---------------------------------------------------------------------------
async function bootstrap() {
  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(__dirname, '../dist/index.html'));
  const distDir = path.resolve(__dirname, 'dist');
  const altDistDir = path.resolve(__dirname, '../dist');
  const resolvedDist = fs.existsSync(path.join(distDir, 'index.html'))
    ? distDir
    : fs.existsSync(path.join(altDistDir, 'index.html'))
      ? altDistDir
      : null;

  if (process.env.NODE_ENV === 'production' && resolvedDist) {
    app.use(express.static(resolvedDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(resolvedDist, 'index.html'));
    });
  } else if (!isProd || !resolvedDist) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(resolvedDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(resolvedDist, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VortexDesk server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
