import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ScalpingEngine, type PersistedWorkspaceState } from './engine.ts';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const WORKSPACES_DIR = path.resolve(DATA_DIR, 'workspaces');

function sanitizeUserId(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned || cleaned.length > 64) {
    throw new Error('Invalid user workspace identifier.');
  }
  return cleaned;
}

function resolveWorkspacePath(safeUserId: string): string {
  const target = path.resolve(WORKSPACES_DIR, `${safeUserId}.json`);
  if (!target.startsWith(WORKSPACES_DIR + path.sep)) {
    throw new Error('Invalid workspace path.');
  }
  return target;
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Manages strictly isolated per-user trading engines and private workspaces.
 * User A can never view or modify User B's MT5 credentials, tokens, broker,
 * positions, trades, or risk settings. Every X-MT5-Token maps uniquely to its
 * owning user workspace via timing-safe SHA-256 hash lookup.
 */
export class EngineRegistry {
  private engines = new Map<string, ScalpingEngine>();

  constructor() {
    this.ensureDir();
  }

  private ensureDir(): void {
    try {
      if (!fs.existsSync(WORKSPACES_DIR)) {
        fs.mkdirSync(WORKSPACES_DIR, { recursive: true, mode: 0o700 });
      }
    } catch {
      // Ignore if read-only; engines stay isolated in memory
    }
  }

  private loadWorkspace(safeUserId: string): PersistedWorkspaceState | null {
    try {
      const filePath = resolveWorkspacePath(safeUserId);
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as PersistedWorkspaceState;
      if (parsed && parsed.version === 1) return parsed;
      return null;
    } catch {
      return null;
    }
  }

  private saveWorkspace(safeUserId: string, state: PersistedWorkspaceState): void {
    try {
      this.ensureDir();
      const filePath = resolveWorkspacePath(safeUserId);
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, filePath);
    } catch {
      // Non-fatal persistence error
    }
  }

  public getOrCreate(userId: string): ScalpingEngine {
    const safeId = sanitizeUserId(userId);
    const existing = this.engines.get(safeId);
    if (existing) return existing;

    const initialState = this.loadWorkspace(safeId);
    const engine = new ScalpingEngine({
      userId: safeId,
      initialState,
      onPersist: (state) => this.saveWorkspace(safeId, state),
    });
    engine.start();
    this.engines.set(safeId, engine);
    return engine;
  }

  public deleteWorkspace(userId: string): void {
    const safeId = sanitizeUserId(userId);
    const engine = this.engines.get(safeId);
    if (engine) {
      engine.stop();
      this.engines.delete(safeId);
    }
    try {
      const filePath = resolveWorkspacePath(safeId);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup error
    }
  }

  /**
   * Lists all known persisted userIds so MT5 EA requests can route to a user's
   * workspace even right after a server restart before they open the web UI.
   */
  public listPersistedUserIds(): string[] {
    try {
      if (!fs.existsSync(WORKSPACES_DIR)) return [];
      return fs
        .readdirSync(WORKSPACES_DIR)
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5))
        .filter((id) => /^[a-zA-Z0-9_-]{3,64}$/.test(id));
    } catch {
      return [];
    }
  }

  public getAllKnownUserIds(): string[] {
    const ids = new Set<string>(this.engines.keys());
    for (const id of this.listPersistedUserIds()) {
      ids.add(id);
    }
    return Array.from(ids);
  }

  public getBridgeSummaryForUser(userId: string): {
    userId: string;
    selectedBrokerId: string;
    selectedBrokerName: string;
    selectedBrokerServer: string;
    expectedAccountLogin: string | null;
    expectedBrokerServer: string | null;
    symbolSuffix: string;
    connected: boolean;
    eaVersion: string | null;
    quotesSyncedCount: number;
    setupStatus: 'none' | 'pending' | 'configured';
    setupRequestedAt: number | null;
    adminSetupNote: string | null;
    tokenSource: 'env' | 'generated' | 'rotated' | 'custom';
    tokenLength: number;
    tokenAvailable: boolean;
    rotationGraceUntil: number | null;
    mode: 'paper' | 'mt5_live';
    accountLogin: string | null;
    brokerServer: string | null;
    lastHeartbeatAt: number | null;
    pingMs: number | null;
    rejectedCount: number;
  } {
    const safeId = sanitizeUserId(userId);
    const active = this.engines.get(safeId);
    if (active) {
      const m = active.getMt5Status();
      const rejectedCount = m.recentCommands.filter((c) => c.status === 'rejected').length;
      return {
        userId: safeId,
        selectedBrokerId: m.selectedBrokerId,
        selectedBrokerName: m.selectedBrokerName,
        selectedBrokerServer: m.selectedBrokerServer,
        expectedAccountLogin: m.expectedAccountLogin,
        expectedBrokerServer: m.expectedBrokerServer,
        symbolSuffix: m.symbolSuffix,
        connected: m.connected,
        eaVersion: m.eaVersion ?? null,
        quotesSyncedCount: m.quotesSyncedCount ?? 0,
        setupStatus: m.setupStatus ?? 'none',
        setupRequestedAt: m.setupRequestedAt ?? null,
        adminSetupNote: m.adminSetupNote ?? null,
        tokenSource: m.tokenSource,
        tokenLength: m.tokenLength,
        tokenAvailable: active.hasTokenInMemory(),
        rotationGraceUntil: m.rotationGraceUntil,
        mode: m.mode,
        accountLogin: m.accountLogin,
        brokerServer: m.brokerServer,
        lastHeartbeatAt: m.lastHeartbeatAt,
        pingMs: m.pingMs,
        rejectedCount,
      };
    }

    const ws = this.loadWorkspace(safeId);
    return {
      userId: safeId,
      selectedBrokerId: ws?.selectedBrokerId || 'custom',
      selectedBrokerName: ws?.selectedBrokerName || 'Not Configured',
      selectedBrokerServer: ws?.selectedBrokerServer || '',
      expectedAccountLogin: ws?.expectedAccountLogin ?? null,
      expectedBrokerServer: ws?.expectedBrokerServer ?? null,
      symbolSuffix: ws?.symbolSuffix || '',
      connected: false,
      eaVersion: null,
      quotesSyncedCount: 0,
      setupStatus: ws?.setupStatus ?? 'none',
      setupRequestedAt: ws?.setupRequestedAt ?? null,
      adminSetupNote: ws?.adminSetupNote ?? null,
      tokenSource: ws?.mt5TokenSource || 'generated',
      tokenLength: ws?.mt5TokenLen || 0,
      tokenAvailable: false,
      rotationGraceUntil: ws?.previousTokenGraceUntil ?? null,
      mode: ws?.executionMode || 'mt5_live',
      accountLogin: null,
      brokerServer: null,
      lastHeartbeatAt: null,
      pingMs: null,
      rejectedCount: 0,
    };
  }

  /**
   * Prevents two different users from binding the same X-MT5-Token.
   */
  public assertTokenUniqueForUser(userId: string, rawToken: string): void {
    const safeId = sanitizeUserId(userId);
    const clean = String(rawToken || '').replace(/[\r\n\t]/g, '').trim();
    const candidateHex = crypto.createHash('sha256').update(clean, 'utf8').digest('hex');

    for (const [id, eng] of this.engines.entries()) {
      if (id === safeId) continue;
      const ws = eng.getWorkspaceState();
      if (ws.mt5TokenHashHex && timingSafeHexEqual(candidateHex, ws.mt5TokenHashHex)) {
        throw new Error('This token is already linked to another user workspace. Use a unique token.');
      }
      if (
        ws.previousTokenHashHex &&
        ws.previousTokenGraceUntil &&
        Date.now() < ws.previousTokenGraceUntil &&
        timingSafeHexEqual(candidateHex, ws.previousTokenHashHex)
      ) {
        throw new Error('This token is already linked to another user workspace. Use a unique token.');
      }
    }

    for (const id of this.listPersistedUserIds()) {
      if (id === safeId || this.engines.has(id)) continue;
      const ws = this.loadWorkspace(id);
      if (!ws) continue;
      if (ws.mt5TokenHashHex && timingSafeHexEqual(candidateHex, ws.mt5TokenHashHex)) {
        throw new Error('This token is already linked to another user workspace. Use a unique token.');
      }
    }
  }

  /**
   * Routes an outbound MT5 EA request strictly to the owning user's private engine.
   */
  public resolveEngineByMt5Token(rawToken: string | undefined): {
    engine: ScalpingEngine | null;
    hasHeader: boolean;
    tokenLen: number;
    prefix4: string;
    failureReason: string | null;
  } {
    const hasHeader = Boolean(rawToken && typeof rawToken === 'string' && rawToken.length > 0);
    const cleaned = String(rawToken || '').replace(/[\r\n\t]/g, '').trim();
    const stripped =
      (cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))
        ? cleaned.slice(1, -1).trim()
        : cleaned;
    const prefix4 = stripped.length > 0 ? stripped.slice(0, Math.min(4, stripped.length)) : '';

    if (!stripped) {
      return {
        engine: null,
        hasHeader,
        tokenLen: 0,
        prefix4: '',
        failureReason: 'Missing or empty X-MT5-Token header',
      };
    }

    // 1. Check active in-memory engines
    for (const eng of this.engines.values()) {
      if (eng.verifyMt5TokenDetailed(stripped).ok) {
        return {
          engine: eng,
          hasHeader,
          tokenLen: stripped.length,
          prefix4,
          failureReason: null,
        };
      }
    }

    // 2. Check persisted workspaces on disk (survives server restarts)
    const candidateHex = crypto.createHash('sha256').update(stripped, 'utf8').digest('hex');
    const now = Date.now();
    for (const id of this.listPersistedUserIds()) {
      if (this.engines.has(id)) continue;
      const ws = this.loadWorkspace(id);
      if (!ws) continue;
      const matchesCurrent = Boolean(ws.mt5TokenHashHex && timingSafeHexEqual(candidateHex, ws.mt5TokenHashHex));
      const matchesGrace = Boolean(
        ws.previousTokenHashHex &&
          ws.previousTokenGraceUntil &&
          now < ws.previousTokenGraceUntil &&
          timingSafeHexEqual(candidateHex, ws.previousTokenHashHex)
      );
      if (matchesCurrent || matchesGrace) {
        const eng = this.getOrCreate(id);
        return {
          engine: eng,
          hasHeader,
          tokenLen: stripped.length,
          prefix4,
          failureReason: null,
        };
      }
    }

    return {
      engine: null,
      hasHeader,
      tokenLen: stripped.length,
      prefix4,
      failureReason: `Token not matched to any user workspace (len=${stripped.length}, prefix="${prefix4}...")`,
    };
  }
}
