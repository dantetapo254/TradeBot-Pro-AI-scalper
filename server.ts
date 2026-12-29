import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { EngineRegistry } from './server/engineRegistry.ts';
import type { ScalpingEngine } from './server/engine.ts';
import { AuthManager, type ActiveSession } from './server/auth.ts';
import { generateMql5BridgeScript } from './server/mt5Template.ts';
import { STRATEGY_MAP } from './src/lib/instruments.ts';
import type { AiAnalysisResponse, ExecutionMode, OrderSide, StrategyId, Timeframe } from './src/types/trading.ts';
import type { UserRole } from './src/types/auth.ts';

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

const engineRegistry = new EngineRegistry();
const authManager = new AuthManager();

interface AuthedRequest extends Request {
  authSession?: ActiveSession;
  userEngine?: ScalpingEngine;
  mt5Engine?: ScalpingEngine;
}

function getUserEngine(req: AuthedRequest): ScalpingEngine {
  if (!req.userEngine) {
    req.userEngine = engineRegistry.getOrCreate(req.authSession!.userId);
  }
  return req.userEngine;
}

const SESSION_COOKIE_NAME = 'vd_session';

function parseCookies(rawCookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawCookieHeader) return out;
  for (const part of rawCookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const fwd = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || fwd === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string, expiresAt: number): void {
  const maxAgeSec = Math.max(60, Math.floor((expiresAt - Date.now()) / 1000));
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return undefined;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractBearerToken(req);
  const session = authManager.verifySession(rawToken);
  if (!session) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  // Only refresh idle timeout on explicit mutating requests (never passive GET/SSE polls)
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    authManager.touchSession(rawToken);
  }
  req.authSession = session;
  req.userEngine = engineRegistry.getOrCreate(session.userId);
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractBearerToken(req);
  const session = authManager.verifySession(rawToken);
  if (!session) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (session.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required for this action.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    authManager.touchSession(rawToken);
  }
  req.authSession = session;
  next();
}

const serverStartedAt = Date.now();

// Case-insensitive header extraction returning trimmed raw token string
function extractMt5Token(req: Request): string | undefined {
  for (const [key, value] of Object.entries(req.headers)) {
    if (key.toLowerCase() === 'x-mt5-token') {
      if (Array.isArray(value)) return value[0]?.trim();
      return typeof value === 'string' ? value.trim() : undefined;
    }
  }
  return undefined;
}

// Public liveness endpoint (reveals zero user account, broker, or token metadata)
app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    ok: true,
    status: 'healthy',
    uptimeSec: Math.round((Date.now() - serverStartedAt) / 1000),
    timestamp: Date.now(),
  });
});

// Shared auth middleware routing each EA request strictly to its owning user workspace
function requireMt5Auth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const rawToken = extractMt5Token(req);
  const resolved = engineRegistry.resolveEngineByMt5Token(rawToken);
  if (!resolved.engine) {
    console.warn('[MT5 Auth 401]', {
      method: req.method,
      path: req.path,
      hasHeader: resolved.hasHeader,
      tokenLen: resolved.tokenLen,
      prefix4: resolved.prefix4 || '(none)',
      failureReason: resolved.failureReason,
    });
    res.status(401).json({ error: 'Invalid or missing X-MT5-Token header.' });
    return;
  }
  req.mt5Engine = resolved.engine;
  next();
}

// ---------------------------------------------------------------------------
// Multi-User Auth, Secret Keys & Single-Device Biometrics
// ---------------------------------------------------------------------------
app.get('/api/auth/status', (_req: Request, res: Response) => {
  res.json(authManager.getStatus());
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const s = req.authSession!;
  res.json({
    sessionToken: null,
    redirectTo: s.role === 'admin' ? 'admin' : 'user',
    user: {
      id: s.userId,
      displayName: s.displayName,
      role: s.role,
      active: true,
      authMethod: s.authMethod,
      deviceLabel: s.deviceLabel,
      deviceBound: s.deviceBound,
      biometricType:
        s.authMethod === 'webauthn' || s.authMethod === 'device_key' ? s.authMethod : null,
      createdAt: Date.now(),
      lastLoginAt: Date.now(),
      secretKeyId: null,
    },
    expiresAt: s.expiresAt,
  });
});

app.post('/api/auth/activity', (req: Request, res: Response) => {
  const session = authManager.touchSession(extractBearerToken(req));
  if (!session) {
    res.status(401).json({ error: 'Session expired due to inactivity. Please sign in again.' });
    return;
  }
  res.json({ ok: true, lastActiveAt: session.lastActiveAt });
});

app.post('/api/auth/bootstrap-admin', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const session = authManager.bootstrapAdmin(String(body.displayName || ''), String(body.password || ''));
    engineRegistry.getOrCreate(session.user.id).setBotRunning(false);
    setSessionCookie(req, res, session.sessionToken, session.expiresAt);
    res.status(201).json(session);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to claim admin account.' });
  }
});

app.post('/api/auth/admin-login', (req: Request, res: Response) => {
  try {
    const session = authManager.adminLogin(String(req.body?.password || ''));
    engineRegistry.getOrCreate(session.user.id).setBotRunning(false);
    setSessionCookie(req, res, session.sessionToken, session.expiresAt);
    res.json(session);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Invalid admin credentials.' });
  }
});

app.post('/api/auth/passcode-login', (req: Request, res: Response) => {
  try {
    const session = authManager.passcodeLogin(String(req.body?.passcode || ''));
    engineRegistry.getOrCreate(session.user.id).setBotRunning(false);
    setSessionCookie(req, res, session.sessionToken, session.expiresAt);
    res.json(session);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Invalid passcode.';
    const status = msg.toLowerCase().includes('suspended') || msg.toLowerCase().includes('revoked') ? 403 : 401;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/auth/register-key/challenge', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const out = authManager.createRegistrationChallenge({
      secretKey: String(body.secretKey || ''),
      displayName: String(body.displayName || ''),
      deviceId: String(body.deviceId || ''),
      deviceLabel: String(body.deviceLabel || ''),
    });
    res.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to verify secret key.';
    const status = msg.toLowerCase().includes('another device') ? 403 : 400;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/auth/register-key/verify', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const session = authManager.verifyRegistration({
      challengeId: String(body.challengeId || ''),
      deviceId: String(body.deviceId || ''),
      biometricType: body.biometricType === 'webauthn' ? 'webauthn' : 'device_key',
      webauthnCredId: typeof body.webauthnCredId === 'string' ? body.webauthnCredId : undefined,
      devicePublicKeySpkiBase64:
        typeof body.devicePublicKeySpkiBase64 === 'string' ? body.devicePublicKeySpkiBase64 : undefined,
      signatureBase64Url: typeof body.signatureBase64Url === 'string' ? body.signatureBase64Url : undefined,
    });
    engineRegistry.getOrCreate(session.user.id).setBotRunning(false);
    setSessionCookie(req, res, session.sessionToken, session.expiresAt);
    res.status(201).json(session);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Biometric registration failed.' });
  }
});

app.post('/api/auth/biometric-login/challenge', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const out = authManager.createLoginChallenge({
      secretKey: String(body.secretKey || ''),
      deviceId: String(body.deviceId || ''),
    });
    res.json(out);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to start biometric sign-in.';
    const status = msg.toLowerCase().includes('different device') || msg.toLowerCase().includes('revoked') || msg.toLowerCase().includes('suspended') ? 403 : 400;
    res.status(status).json({ error: msg });
  }
});

app.post('/api/auth/biometric-login/verify', (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const session = authManager.verifyLogin({
      challengeId: String(body.challengeId || ''),
      deviceId: String(body.deviceId || ''),
      webauthnCredId: typeof body.webauthnCredId === 'string' ? body.webauthnCredId : undefined,
      signatureBase64Url: typeof body.signatureBase64Url === 'string' ? body.signatureBase64Url : undefined,
    });
    engineRegistry.getOrCreate(session.user.id).setBotRunning(false);
    setSessionCookie(req, res, session.sessionToken, session.expiresAt);
    res.json(session);
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Biometric sign-in failed.' });
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const rawToken = extractBearerToken(req);
  const session = authManager.verifySession(rawToken);
  if (session) {
    engineRegistry.getOrCreate(session.userId).setBotRunning(false);
  }
  authManager.revokeSession(rawToken);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

// Admin-only RBAC Management Routes
app.get('/api/admin/keys', requireAdmin, (_req: Request, res: Response) => {
  res.json({ keys: authManager.listSecretKeys() });
});

app.post('/api/admin/keys', requireAdmin, (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const role: UserRole = body.role === 'admin' ? 'admin' : 'trader';
    const created = authManager.createSecretKey(String(body.label || 'Trader Key'), role);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create key.' });
  }
});

app.post('/api/admin/keys/:id/revoke', requireAdmin, (req: Request, res: Response) => {
  try {
    const summary = authManager.revokeSecretKey(String(req.params.id || ''));
    res.json({ summary });
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Key not found.' });
  }
});

app.post('/api/admin/keys/:id/reset-device', requireAdmin, (req: Request, res: Response) => {
  try {
    const summary = authManager.resetKeyDeviceLock(String(req.params.id || ''));
    res.json({ summary });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not reset device lock.' });
  }
});

app.get('/api/admin/users', requireAdmin, (_req: Request, res: Response) => {
  res.json({ users: authManager.listUsers() });
});

app.post('/api/admin/users', requireAdmin, (req: Request, res: Response) => {
  try {
    const body = req.body ?? {};
    const role: UserRole = body.role === 'admin' ? 'admin' : 'trader';
    const passcode = String(body.passcode || '').trim();
    const user = authManager.createPasscodeUser({
      displayName: String(body.displayName || ''),
      passcode,
      role,
    });
    res.status(201).json({ user, rawPasscode: passcode });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not create user.' });
  }
});

app.post('/api/admin/users/:id/passcode', requireAdmin, (req: Request, res: Response) => {
  try {
    const passcode = String(req.body?.passcode || '').trim();
    const user = authManager.setUserPasscode(String(req.params.id || ''), passcode);
    res.json({ user, rawPasscode: passcode });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update passcode.' });
  }
});

app.delete('/api/admin/users/:id', requireAdmin, (req: Request, res: Response) => {
  try {
    const userId = String(req.params.id || '');
    authManager.deleteUser(userId);
    engineRegistry.deleteWorkspace(userId);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not delete user.' });
  }
});

app.post('/api/admin/users/:id/role', requireAdmin, (req: Request, res: Response) => {
  try {
    const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'trader';
    const user = authManager.updateUserRole(String(req.params.id || ''), role);
    res.json({ user });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update role.' });
  }
});

app.post('/api/admin/users/:id/toggle', requireAdmin, (req: Request, res: Response) => {
  try {
    const user = authManager.toggleUserActive(String(req.params.id || ''), Boolean(req.body?.active));
    res.json({ user });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update user status.' });
  }
});

function resolveTargetBridgeEngine(userId: string): { displayName: string; role: UserRole; engine: ScalpingEngine } | null {
  const users = authManager.listUsers();
  const matched = users.find((u) => u.id === userId);
  if (!matched) return null;
  return {
    displayName: matched.displayName,
    role: matched.role,
    engine: engineRegistry.getOrCreate(matched.id),
  };
}

function getBaseUrl(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  const configuredUrl = process.env.APP_URL?.trim();
  return configuredUrl && configuredUrl.startsWith('http') ? configuredUrl : `${proto}://${host}`;
}

app.get('/api/admin/bridge-requests', requireAdmin, (_req: Request, res: Response) => {
  const users = authManager.listUsers();
  const requests = users.map((u) => {
    const bridge = engineRegistry.getBridgeSummaryForUser(u.id);
    return {
      ...bridge,
      displayName: u.displayName,
      role: u.role,
      active: u.active,
    };
  });
  // Sort pending requests first, then connected, then admin-root
  requests.sort((a, b) => {
    const rank = (r: typeof a) =>
      r.setupStatus === 'pending' ? 0 : r.connected ? 1 : r.setupStatus === 'configured' ? 2 : 3;
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return (b.setupRequestedAt ?? 0) - (a.setupRequestedAt ?? 0);
  });
  res.json({ requests });
});

app.get('/api/admin/users/:id/bridge/token', requireAdmin, (req: Request, res: Response) => {
  const target = resolveTargetBridgeEngine(String(req.params.id || ''));
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const mt5 = target.engine.getMt5Status();
  res.json({
    userId: target.engine.userId,
    displayName: target.displayName,
    token: target.engine.getMt5Token(),
    tokenAvailable: target.engine.hasTokenInMemory(),
    tokenLength: mt5.tokenLength,
    tokenSource: mt5.tokenSource,
    rotationGraceUntil: mt5.rotationGraceUntil,
  });
});

app.post('/api/admin/users/:id/bridge/rotate-token', requireAdmin, (req: Request, res: Response) => {
  const target = resolveTargetBridgeEngine(String(req.params.id || ''));
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const token = target.engine.rotateMt5Token(10 * 60_000);
  const mt5 = target.engine.getMt5Status();
  res.json({
    userId: target.engine.userId,
    token,
    tokenAvailable: true,
    tokenLength: mt5.tokenLength,
    tokenSource: mt5.tokenSource,
    rotationGraceUntil: mt5.rotationGraceUntil,
    graceWindowMinutes: 10,
  });
});

app.post('/api/admin/users/:id/bridge/custom-token', requireAdmin, (req: Request, res: Response) => {
  try {
    const target = resolveTargetBridgeEngine(String(req.params.id || ''));
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const cleaned = rawToken.replace(/[\r\n\t]/g, '').trim();
    if (cleaned.length < 12 || cleaned.length > 128) {
      res.status(400).json({ error: 'Custom X-MT5-Token must be between 12 and 128 characters.' });
      return;
    }
    engineRegistry.assertTokenUniqueForUser(target.engine.userId, cleaned);
    const token = target.engine.setCustomMt5Token(cleaned, 10 * 60_000);
    const mt5 = target.engine.getMt5Status();
    res.json({
      userId: target.engine.userId,
      token,
      tokenAvailable: true,
      tokenLength: mt5.tokenLength,
      tokenSource: mt5.tokenSource,
      rotationGraceUntil: mt5.rotationGraceUntil,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save custom token.' });
  }
});

app.post('/api/admin/users/:id/bridge/configure', requireAdmin, (req: Request, res: Response) => {
  try {
    const target = resolveTargetBridgeEngine(String(req.params.id || ''));
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const body = req.body ?? {};
    if (typeof body.brokerId === 'string' && body.brokerId.trim()) {
      target.engine.setBrokerConfig({
        brokerId: body.brokerId.trim(),
        customName: typeof body.customName === 'string' ? body.customName : undefined,
        customServer: typeof body.customServer === 'string' ? body.customServer : undefined,
        symbolSuffix: typeof body.symbolSuffix === 'string' ? body.symbolSuffix : undefined,
      });
    }
    if (typeof body.login === 'string' || typeof body.server === 'string') {
      const login = typeof body.login === 'string' ? body.login.trim() : '';
      const server = typeof body.server === 'string' ? body.server.trim() : '';
      if (login && !/^[a-zA-Z0-9_-]{3,32}$/.test(login)) {
        res.status(400).json({ error: 'Account login must be 3 to 32 letters or digits.' });
        return;
      }
      target.engine.setExpectedMt5Account({ login, server });
    }
    const mt5 = target.engine.markBridgeSetupConfigured(
      typeof body.adminSetupNote === 'string' ? body.adminSetupNote : undefined
    );
    res.json({
      ok: true,
      userId: target.engine.userId,
      bridge: engineRegistry.getBridgeSummaryForUser(target.engine.userId),
      mt5,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not update bridge configuration.' });
  }
});

app.get('/api/admin/users/:id/bridge/ea-script', requireAdmin, (req: Request, res: Response) => {
  const target = resolveTargetBridgeEngine(String(req.params.id || ''));
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const mt5Status = target.engine.getMt5Status();
  const script = generateMql5BridgeScript(getBaseUrl(req), {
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

// ---------------------------------------------------------------------------
// Live Market & Bot SSE Stream (strictly private per signed-in user)
// ---------------------------------------------------------------------------
app.get('/api/stream', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: snapshot\ndata: ${JSON.stringify(userEngine.getSnapshot())}\n\n`);

  const unsubscribe = userEngine.subscribe((evt) => {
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
// Core Trading & Snapshot Endpoints (strictly isolated per signed-in user)
// ---------------------------------------------------------------------------
app.get('/api/snapshot', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json(getUserEngine(req).getSnapshot());
});

app.get('/api/chart/:symbol', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const symbol = String(req.params.symbol || '').toUpperCase();
  if (!userEngine.hasInstrument(symbol)) {
    res.status(404).json({ error: `Unknown instrument symbol: ${symbol}` });
    return;
  }
  const tfRaw = String(req.query.timeframe || '1m');
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';
  const payload = userEngine.getSymbolChart(symbol, timeframe);
  res.json(payload);
});

app.post('/api/orders/manual', requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const userEngine = getUserEngine(req);
    const body = req.body ?? {};
    const symbol = String(body.symbol || '').toUpperCase();
    const side = String(body.side || '').toUpperCase() as OrderSide;
    const lotSize = Number(body.lotSize);
    const stopLoss = body.stopLoss !== undefined && body.stopLoss !== '' ? Number(body.stopLoss) : undefined;
    const takeProfit = body.takeProfit !== undefined && body.takeProfit !== '' ? Number(body.takeProfit) : undefined;

    if (!userEngine.hasInstrument(symbol)) {
      res.status(400).json({ error: 'Invalid or unsupported symbol.' });
      return;
    }
    if (side !== 'BUY' && side !== 'SELL') {
      res.status(400).json({ error: 'Order side must be BUY or SELL.' });
      return;
    }
    if (!Number.isFinite(lotSize) || lotSize < 0.001 || lotSize > 500) {
      res.status(400).json({ error: 'Lot size must be between 0.001 and 500.00.' });
      return;
    }

    const snap = userEngine.getSnapshot();
    if (snap.mt5.mode === 'mt5_live') {
      const command = userEngine.enqueueLiveMt5Order({
        symbol,
        side,
        lotSize,
        stopLoss,
        takeProfit,
        strategyLabel: typeof body.strategyLabel === 'string' ? body.strategyLabel.slice(0, 32) : 'Manual MT5',
      });
      res.status(201).json({ command, snapshot: userEngine.getSnapshot() });
      return;
    }

    const pos = userEngine.openPositionInternal({
      symbol,
      side,
      lotSize,
      stopLoss,
      takeProfit,
      strategyLabel: typeof body.strategyLabel === 'string' ? body.strategyLabel.slice(0, 32) : 'Manual Scalp',
    });

    res.status(201).json({ position: pos, snapshot: userEngine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to execute order.' });
  }
});

app.post('/api/orders/close', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const positionId = String(req.body?.positionId || '');
  if (!positionId) {
    res.status(400).json({ error: 'positionId is required.' });
    return;
  }
  const trade = userEngine.closePositionInternal(positionId, 'MANUAL');
  if (!trade) {
    res.status(404).json({ error: 'Open position not found.' });
    return;
  }
  res.json({ trade, snapshot: userEngine.getSnapshot() });
});

app.post('/api/orders/flatten', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const closedCount = userEngine.flattenAll('MANUAL');
  res.json({ closedCount, snapshot: userEngine.getSnapshot() });
});

app.post('/api/bot/toggle', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const running = Boolean(req.body?.running);
  const account = userEngine.setBotRunning(running);
  res.json({ account, snapshot: userEngine.getSnapshot() });
});

app.post('/api/bot/pause', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const paused = Boolean(req.body?.paused);
  const account = userEngine.setBotPaused(paused);
  res.json({ account, snapshot: userEngine.getSnapshot() });
});

app.post('/api/bot/reset-session', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json(getUserEngine(req).resetSession());
});

app.post('/api/settings', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const updated = userEngine.updateRiskSettings(req.body ?? {});
  res.json({ riskSettings: updated, snapshot: userEngine.getSnapshot() });
});

app.post('/api/instruments/custom', requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const userEngine = getUserEngine(req);
    const body = req.body ?? {};
    const inst = userEngine.addCustomInstrument({
      symbol: String(body.symbol || ''),
      name: typeof body.name === 'string' ? body.name : undefined,
      mt5Symbol: typeof body.mt5Symbol === 'string' ? body.mt5Symbol : undefined,
      category: body.category,
      basePrice: body.basePrice !== undefined && body.basePrice !== '' ? Number(body.basePrice) : undefined,
      digits: body.digits !== undefined && body.digits !== '' ? Number(body.digits) : undefined,
    });
    res.status(201).json({ instrument: inst, snapshot: userEngine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to add custom symbol.' });
  }
});

app.post('/api/backtest', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const symbol = String(req.body?.symbol || 'NVDA').toUpperCase();
  const tfRaw = String(req.body?.timeframe || '1m');
  const strategyRaw = String(req.body?.strategy || 'multi_confluence');

  if (!userEngine.hasInstrument(symbol)) {
    res.status(400).json({ error: 'Invalid symbol.' });
    return;
  }
  if (!STRATEGY_MAP[strategyRaw]) {
    res.status(400).json({ error: 'Invalid strategy.' });
    return;
  }
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';

  const result = userEngine.runBacktest(symbol, timeframe, strategyRaw as StrategyId);
  res.json(result);
});

// ---------------------------------------------------------------------------
// Real AI Scalping Analysis via Gemini Interactions API
// ---------------------------------------------------------------------------
app.post('/api/ai/analyze', requireAuth, async (req: AuthedRequest, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured. Check your Settings > Secrets panel.',
    });
    return;
  }

  const userEngine = getUserEngine(req);
  const symbol = String(req.body?.symbol || 'NVDA').toUpperCase();
  const tfRaw = String(req.body?.timeframe || '1m');
  const allowedTf: Timeframe[] = ['15s', '1m', '5m', '15m'];
  const timeframe: Timeframe = allowedTf.includes(tfRaw as Timeframe) ? (tfRaw as Timeframe) : '1m';

  if (!userEngine.hasInstrument(symbol)) {
    res.status(400).json({ error: 'Invalid symbol.' });
    return;
  }

  const chart = userEngine.getSymbolChart(symbol, timeframe);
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
app.post('/api/ai/scan-market', requireAuth, async (req: AuthedRequest, res: Response) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'Gemini API key is not configured. Check your Settings > Secrets panel.',
    });
    return;
  }

  const ticks = getUserEngine(req).getTicks().map((t) => ({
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
// MetaTrader 5 (MT5) Private Per-User Bridge (every user manages their own)
// ---------------------------------------------------------------------------
app.post('/api/mt5/mode', requireAuth, (req: AuthedRequest, res: Response) => {
  const mode = req.body?.mode as ExecutionMode;
  if (mode !== 'paper' && mode !== 'mt5_live') {
    res.status(400).json({ error: 'Mode must be paper or mt5_live.' });
    return;
  }
  const userEngine = getUserEngine(req);
  const status = userEngine.setExecutionMode(mode);
  res.json({ mt5: status, snapshot: userEngine.getSnapshot() });
});

app.post('/api/mt5/broker', requireAuth, (req: AuthedRequest, res: Response) => {
  try {
    const userEngine = getUserEngine(req);
    const body = req.body ?? {};
    const brokerId = String(body.brokerId || '').trim();
    if (!brokerId) {
      res.status(400).json({ error: 'brokerId is required.' });
      return;
    }
    const status = userEngine.setBrokerConfig({
      brokerId,
      customName: typeof body.customName === 'string' ? body.customName : undefined,
      customServer: typeof body.customServer === 'string' ? body.customServer : undefined,
      symbolSuffix: typeof body.symbolSuffix === 'string' ? body.symbolSuffix : undefined,
    });
    res.json({ mt5: status, snapshot: userEngine.getSnapshot() });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid broker selection.' });
  }
});

app.post('/api/mt5/account', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const body = req.body ?? {};
  const login = typeof body.login === 'string' ? body.login.trim() : '';
  const server = typeof body.server === 'string' ? body.server.trim() : '';
  if (login && !/^[a-zA-Z0-9_-]{3,32}$/.test(login)) {
    res.status(400).json({ error: 'Account login must be 3 to 32 letters or digits.' });
    return;
  }
  const status = userEngine.setExpectedMt5Account({ login, server });
  res.json({ mt5: status, snapshot: userEngine.getSnapshot() });
});

app.post('/api/mt5/request-setup', requireAuth, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const note = typeof req.body?.note === 'string' ? req.body.note.slice(0, 200) : undefined;
  const status = userEngine.requestBridgeSetup(note);
  res.json({ ok: true, mt5: status, snapshot: userEngine.getSnapshot() });
});

app.get('/api/mt5/token', requireAdmin, (req: AuthedRequest, res: Response) => {
  // Raw bridge token credentials are restricted strictly to administrators
  const userEngine = getUserEngine(req);
  const mt5 = userEngine.getMt5Status();
  res.json({
    token: userEngine.getMt5Token(),
    tokenAvailable: userEngine.hasTokenInMemory(),
    tokenLength: mt5.tokenLength,
    tokenSource: mt5.tokenSource,
    usingEnvSecret: false,
    rotationGraceUntil: mt5.rotationGraceUntil,
  });
});

app.post('/api/mt5/rotate-token', requireAdmin, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const token = userEngine.rotateMt5Token(10 * 60_000);
  const mt5 = userEngine.getMt5Status();
  res.json({
    token,
    tokenAvailable: true,
    tokenLength: mt5.tokenLength,
    tokenSource: mt5.tokenSource,
    usingEnvSecret: false,
    rotationGraceUntil: mt5.rotationGraceUntil,
    mt5,
    graceWindowMinutes: 10,
  });
});

app.post('/api/mt5/custom-token', requireAdmin, (req: AuthedRequest, res: Response) => {
  try {
    const userEngine = getUserEngine(req);
    const rawToken = typeof req.body?.token === 'string' ? req.body.token : '';
    const cleaned = rawToken.replace(/[\r\n\t]/g, '').trim();
    if (cleaned.length < 12 || cleaned.length > 128) {
      res.status(400).json({ error: 'Custom X-MT5-Token must be between 12 and 128 characters.' });
      return;
    }
    engineRegistry.assertTokenUniqueForUser(req.authSession!.userId, cleaned);
    const token = userEngine.setCustomMt5Token(cleaned, 10 * 60_000);
    const mt5 = userEngine.getMt5Status();
    res.json({
      token,
      tokenAvailable: true,
      tokenLength: mt5.tokenLength,
      tokenSource: mt5.tokenSource,
      usingEnvSecret: false,
      rotationGraceUntil: mt5.rotationGraceUntil,
      mt5,
      snapshot: userEngine.getSnapshot(),
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to save custom token.' });
  }
});

app.get('/api/mt5/ea-script', requireAdmin, (req: AuthedRequest, res: Response) => {
  const userEngine = getUserEngine(req);
  const mt5Status = userEngine.getMt5Status();
  const script = generateMql5BridgeScript(getBaseUrl(req), {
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

app.post('/api/mt5/heartbeat', requireMt5Auth, (req: AuthedRequest, res: Response) => {
  req.mt5Engine!.recordMt5Heartbeat(req.body ?? {});
  res.json({ ok: true, serverTime: Date.now() });
});

app.get('/api/mt5/orders', requireMt5Auth, (req: AuthedRequest, res: Response) => {
  const mt5Engine = req.mt5Engine!;
  const commands = mt5Engine.dequeuePendingMt5Commands();
  res.json({
    commands,
    quickProfitUsd: mt5Engine.getQuickProfitTargetForMt5(),
    maxOpenTrades: mt5Engine.getMaxConcurrentTradesForMt5(),
    serverTime: Date.now(),
  });
});

app.post('/api/mt5/ack', requireMt5Auth, (req: AuthedRequest, res: Response) => {
  const mt5Engine = req.mt5Engine!;
  const body = req.body ?? {};
  const commandId = String(body.commandId || '');
  const status = body.status === 'filled' || body.status === 'rejected' ? body.status : null;
  if (!commandId || !status) {
    res.status(400).json({ error: 'commandId and status (filled|rejected) are required.' });
    return;
  }
  const updated = mt5Engine.acknowledgeMt5Command({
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
  const httpServer = http.createServer(app);
  const enableHmr = process.env.ENABLE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
  const disableHmr = !enableHmr;
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(__dirname, 'dist');
  const altDistDir = path.resolve(__dirname, '../dist');
  const resolvedDist = fs.existsSync(path.join(distDir, 'index.html'))
    ? distDir
    : fs.existsSync(path.join(altDistDir, 'index.html'))
      ? altDistDir
      : null;

  if (isProd && resolvedDist) {
    app.use(express.static(resolvedDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(resolvedDist, 'index.html'));
    });
  } else if (!isProd) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: enableHmr
          ? {
              server: httpServer,
              protocol: 'wss',
              clientPort: 443,
            }
          : false,
        ws: enableHmr
          ? {
              server: httpServer,
              protocol: 'wss',
              clientPort: 443,
            }
          : false,
        watch: enableHmr ? {} : null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (resolvedDist) {
    app.use(express.static(resolvedDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(resolvedDist, 'index.html'));
    });
  }

  // Prevent benign WebSocket/proxy disconnects from silently killing the API server
  httpServer.on('clientError', (err, socket) => {
    if (socket.writable && !socket.destroyed) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    }
    if ((err as NodeJS.ErrnoException).code !== 'ECONNRESET') {
      console.warn('[HTTP clientError]', err.message);
    }
  });

  process.on('unhandledRejection', (reason) => {
    console.warn('[UnhandledRejection]', reason instanceof Error ? reason.message : String(reason));
  });

  process.on('uncaughtException', (err) => {
    console.error('[UncaughtException]', err.message);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VortexDesk server listening on http://localhost:${PORT} (mode=${isProd ? 'prod' : 'dev'}, hmr=${disableHmr ? 'off' : 'wss:443'})`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
