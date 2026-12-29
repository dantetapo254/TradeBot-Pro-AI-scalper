import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuthStatusPayload,
  AuthUserSummary,
  SecretKeySummary,
  UserRole,
} from '../src/types/auth.ts';

interface StoredAdmin {
  id: string;
  displayName: string;
  saltHex: string;
  passwordHashHex: string;
  createdAt: number;
  lastLoginAt: number | null;
}

interface StoredUser {
  id: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  secretKeyId: string | null;
  deviceIdHashHex: string | null;
  deviceLabel: string | null;
  biometricType: 'webauthn' | 'device_key' | null;
  // For WebAuthn platform credentials
  webauthnCredId: string | null;
  // For Web Crypto non-extractable ECDSA P-256 device key fallback (when iframe blocks WebAuthn)
  devicePublicKeySpkiBase64: string | null;
  // Optional salted scrypt passcode hash for direct passcode sign-in
  passcodeSaltHex?: string | null;
  passcodeHashHex?: string | null;
  createdAt: number;
  lastLoginAt: number | null;
}

interface StoredSecretKey {
  id: string;
  keyHashHex: string;
  prefixHint: string;
  label: string;
  role: UserRole;
  status: 'unused' | 'bound' | 'revoked';
  createdAt: number;
  boundUserId: string | null;
  boundUserName: string | null;
  boundDeviceIdHashHex: string | null;
  boundDeviceLabel: string | null;
  boundAt: number | null;
  lastUsedAt: number | null;
}

interface PersistedAuthStore {
  version: number;
  admin: StoredAdmin | null;
  users: StoredUser[];
  secretKeys: StoredSecretKey[];
  sessions?: ActiveSession[];
}

export interface ActiveSession {
  tokenHashHex: string;
  userId: string;
  displayName: string;
  role: UserRole;
  authMethod: 'admin_password' | 'user_passcode' | 'webauthn' | 'device_key';
  deviceLabel: string | null;
  deviceBound: boolean;
  expiresAt: number;
  lastActiveAt: number;
}

interface PendingChallenge {
  id: string;
  challenge: string; // base64url
  purpose: 'register' | 'login';
  secretKeyId?: string;
  userId?: string;
  displayName?: string;
  deviceIdHashHex: string;
  deviceLabel: string;
  expiresAt: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
export const SESSION_INACTIVITY_MS = 30 * 60 * 1000; // 30 minutes idle timeout
const CHALLENGE_TTL_MS = 2 * 60 * 1000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'auth-store.json');

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(aHex, 'hex'), Buffer.from(bHex, 'hex'));
  } catch {
    return false;
  }
}

function normalizeSecretKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

function formatGeneratedSecretKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) {
    raw += alphabet[bytes[i] % alphabet.length];
  }
  return `VD-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function hashPasswordScrypt(password: string, saltHex: string): string {
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function sanitizeLabel(raw: string, fallback: string, maxLen = 48): string {
  const cleaned = String(raw || '').replace(/[\r\n\t<>]/g, ' ').trim();
  return (cleaned || fallback).slice(0, maxLen);
}

function fromBase64Url(str: string): Buffer {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

export class AuthManager {
  private store: PersistedAuthStore = {
    version: 1,
    admin: null,
    users: [],
    secretKeys: [],
  };
  private sessions = new Map<string, ActiveSession>();
  private challenges = new Map<string, PendingChallenge>();
  private envAdminPasscodeHash: string | null = null;

  constructor() {
    const envPass = process.env.ADMIN_PASSCODE?.trim();
    if (envPass && envPass.length >= 6) {
      this.envAdminPasscodeHash = sha256Hex(envPass);
    }
    this.loadStore();
  }

  private loadStore(): void {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const resolved = path.resolve(STORE_PATH);
      if (!resolved.startsWith(DATA_DIR + path.sep)) return;
      const raw = fs.readFileSync(resolved, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedAuthStore>;
      this.store = {
        version: 1,
        admin: parsed.admin ?? null,
        users: Array.isArray(parsed.users) ? parsed.users : [],
        secretKeys: Array.isArray(parsed.secretKeys) ? parsed.secretKeys : [],
        sessions: [],
      };
      const now = Date.now();
      if (Array.isArray(parsed.sessions)) {
        for (const s of parsed.sessions) {
          if (
            s &&
            typeof s.tokenHashHex === 'string' &&
            s.tokenHashHex.length === 64 &&
            typeof s.userId === 'string' &&
            typeof s.expiresAt === 'number' &&
            s.expiresAt > now
          ) {
            const lastActive = typeof s.lastActiveAt === 'number' ? s.lastActiveAt : now;
            if (now - lastActive < SESSION_INACTIVITY_MS) {
              this.sessions.set(s.tokenHashHex, { ...s, lastActiveAt: lastActive });
            }
          }
        }
      }
      this.store.sessions = Array.from(this.sessions.values());
    } catch {
      // Fall back to clean store if unreadable
    }
  }

  private persistSessions(): void {
    this.store.sessions = Array.from(this.sessions.values());
    this.saveStore();
  }

  private saveStore(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
      }
      const resolved = path.resolve(STORE_PATH);
      if (!resolved.startsWith(DATA_DIR + path.sep)) return;
      const tmp = `${resolved}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.store, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, resolved);
    } catch (err) {
      console.warn('[AuthStore] Failed to persist hashed store:', err instanceof Error ? err.message : 'error');
    }
  }

  private cleanupExpired(): void {
    const now = Date.now();
    let sessionsChanged = false;
    for (const [k, v] of this.sessions.entries()) {
      if (v.expiresAt <= now || now - (v.lastActiveAt ?? 0) >= SESSION_INACTIVITY_MS) {
        this.sessions.delete(k);
        sessionsChanged = true;
      }
    }
    for (const [k, v] of this.challenges.entries()) {
      if (v.expiresAt <= now) this.challenges.delete(k);
    }
    if (sessionsChanged) {
      this.persistSessions();
    }
  }

  private issueSession(params: {
    userId: string;
    displayName: string;
    role: UserRole;
    authMethod: ActiveSession['authMethod'];
    deviceLabel: string | null;
    deviceBound: boolean;
  }): { sessionToken: string; user: AuthUserSummary; expiresAt: number; redirectTo: 'admin' | 'user' } {
    this.cleanupExpired();
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const tokenHashHex = sha256Hex(sessionToken);
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;
    const session: ActiveSession = {
      tokenHashHex,
      userId: params.userId,
      displayName: params.displayName,
      role: params.role,
      authMethod: params.authMethod,
      deviceLabel: params.deviceLabel,
      deviceBound: params.deviceBound,
      expiresAt,
      lastActiveAt: now,
    };
    this.sessions.set(tokenHashHex, session);
    this.persistSessions();
    return {
      sessionToken,
      expiresAt,
      redirectTo: params.role === 'admin' ? 'admin' : 'user',
      user: {
        id: params.userId,
        displayName: params.displayName,
        role: params.role,
        active: true,
        authMethod: params.authMethod,
        deviceLabel: params.deviceLabel,
        deviceBound: params.deviceBound,
        biometricType:
          params.authMethod === 'webauthn' || params.authMethod === 'device_key'
            ? params.authMethod
            : null,
        createdAt: Date.now(),
        lastLoginAt: Date.now(),
        secretKeyId: null,
      },
    };
  }

  public getStatus(): AuthStatusPayload {
    const needsAdminBootstrap = !this.envAdminPasscodeHash && !this.store.admin;
    return {
      needsAdminBootstrap,
      usingEnvAdminPasscode: Boolean(this.envAdminPasscodeHash),
      totalUsers: this.store.users.length + (this.store.admin || this.envAdminPasscodeHash ? 1 : 0),
      totalActiveKeys: this.store.secretKeys.filter((k) => k.status !== 'revoked').length,
    };
  }

  public verifySession(rawToken: string | undefined): ActiveSession | null {
    if (!rawToken || typeof rawToken !== 'string') return null;
    const trimmed = rawToken.trim();
    if (trimmed.length < 16) return null;
    const candidateHash = sha256Hex(trimmed);
    const now = Date.now();
    for (const [storedHash, session] of this.sessions.entries()) {
      if (session.expiresAt <= now || now - (session.lastActiveAt ?? 0) >= SESSION_INACTIVITY_MS) {
        this.sessions.delete(storedHash);
        this.persistSessions();
        if (timingSafeHexEqual(candidateHash, storedHash)) return null;
        continue;
      }
      if (timingSafeHexEqual(candidateHash, storedHash)) {
        // Re-check user active status & role on every request for instant revocation
        if (session.userId !== 'admin-root') {
          const user = this.store.users.find((u) => u.id === session.userId);
          if (!user || !user.active) {
            this.sessions.delete(storedHash);
            return null;
          }
          if (user.secretKeyId) {
            const key = this.store.secretKeys.find((k) => k.id === user.secretKeyId);
            if (key && key.status === 'revoked') {
              this.sessions.delete(storedHash);
              return null;
            }
          }
          session.role = user.role;
          session.displayName = user.displayName;
        }
        return session;
      }
    }
    return null;
  }

  public touchSession(rawToken: string | undefined): ActiveSession | null {
    const session = this.verifySession(rawToken);
    if (!session) return null;
    const now = Date.now();
    const shouldPersist = now - (session.lastActiveAt ?? 0) >= 60_000;
    session.lastActiveAt = now;
    if (shouldPersist) {
      this.persistSessions();
    }
    return session;
  }

  public revokeSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    const hash = sha256Hex(rawToken.trim());
    if (this.sessions.delete(hash)) {
      this.persistSessions();
    }
  }

  public revokeUserSessions(userId: string): void {
    let changed = false;
    for (const [k, s] of this.sessions.entries()) {
      if (s.userId === userId) {
        this.sessions.delete(k);
        changed = true;
      }
    }
    if (changed) {
      this.persistSessions();
    }
  }

  // First-run atomic admin claim (locked once claimed or when ADMIN_PASSCODE is set)
  public bootstrapAdmin(displayName: string, password: string) {
    if (this.envAdminPasscodeHash) {
      throw new Error('Admin passcode is already managed by server environment configuration.');
    }
    if (this.store.admin) {
      throw new Error('Admin account has already been claimed. Please sign in.');
    }
    if (!password || password.length < 6) {
      throw new Error('Admin passcode must be at least 6 characters.');
    }
    const saltHex = crypto.randomBytes(16).toString('hex');
    const passwordHashHex = hashPasswordScrypt(password, saltHex);
    const now = Date.now();
    this.store.admin = {
      id: 'admin-root',
      displayName: sanitizeLabel(displayName, 'Administrator', 40),
      saltHex,
      passwordHashHex,
      createdAt: now,
      lastLoginAt: now,
    };
    this.saveStore();
    return this.issueSession({
      userId: this.store.admin.id,
      displayName: this.store.admin.displayName,
      role: 'admin',
      authMethod: 'admin_password',
      deviceLabel: 'Admin Console',
      deviceBound: false,
    });
  }

  public adminLogin(password: string) {
    const clean = typeof password === 'string' ? password : '';
    if (!clean) {
      throw new Error('Passcode is required.');
    }

    // Environment passcode always takes precedence when configured
    if (this.envAdminPasscodeHash) {
      const candidateHash = sha256Hex(clean);
      if (!timingSafeHexEqual(candidateHash, this.envAdminPasscodeHash)) {
        throw new Error('Invalid admin passcode.');
      }
      return this.issueSession({
        userId: 'admin-root',
        displayName: this.store.admin?.displayName || 'Administrator',
        role: 'admin',
        authMethod: 'admin_password',
        deviceLabel: 'Admin Console',
        deviceBound: false,
      });
    }

    if (!this.store.admin) {
      throw new Error('No admin account configured yet. Complete first-run setup.');
    }

    const candidateHash = hashPasswordScrypt(clean, this.store.admin.saltHex);
    if (!timingSafeHexEqual(candidateHash, this.store.admin.passwordHashHex)) {
      throw new Error('Invalid admin passcode.');
    }
    this.store.admin.lastLoginAt = Date.now();
    this.saveStore();
    return this.issueSession({
      userId: this.store.admin.id,
      displayName: this.store.admin.displayName,
      role: 'admin',
      authMethod: 'admin_password',
      deviceLabel: 'Admin Console',
      deviceBound: false,
    });
  }

  // Unified passcode sign-in: routes admin passcode -> admin panel, user passcode -> user panel
  public passcodeLogin(passcode: string) {
    const clean = typeof passcode === 'string' ? passcode.trim() : '';
    if (!clean) {
      throw new Error('Enter your passcode.');
    }

    // 1. Check Admin passcode first (env override takes precedence)
    if (this.envAdminPasscodeHash) {
      if (timingSafeHexEqual(sha256Hex(clean), this.envAdminPasscodeHash)) {
        return this.issueSession({
          userId: 'admin-root',
          displayName: this.store.admin?.displayName || 'Administrator',
          role: 'admin',
          authMethod: 'admin_password',
          deviceLabel: 'Admin Console',
          deviceBound: false,
        });
      }
    } else if (this.store.admin) {
      const adminCandidate = hashPasswordScrypt(clean, this.store.admin.saltHex);
      if (timingSafeHexEqual(adminCandidate, this.store.admin.passwordHashHex)) {
        this.store.admin.lastLoginAt = Date.now();
        this.saveStore();
        return this.issueSession({
          userId: this.store.admin.id,
          displayName: this.store.admin.displayName,
          role: 'admin',
          authMethod: 'admin_password',
          deviceLabel: 'Admin Console',
          deviceBound: false,
        });
      }
    }

    // 2. Check saved users with configured passcodes
    for (const user of this.store.users) {
      if (!user.passcodeSaltHex || !user.passcodeHashHex) continue;
      const candidateHash = hashPasswordScrypt(clean, user.passcodeSaltHex);
      if (timingSafeHexEqual(candidateHash, user.passcodeHashHex)) {
        if (!user.active) {
          throw new Error('This user account has been suspended by an administrator.');
        }
        if (user.secretKeyId) {
          const key = this.store.secretKeys.find((k) => k.id === user.secretKeyId);
          if (key && key.status === 'revoked') {
            throw new Error('This user account has been revoked by an administrator.');
          }
        }
        user.lastLoginAt = Date.now();
        this.saveStore();
        return this.issueSession({
          userId: user.id,
          displayName: user.displayName,
          role: user.role,
          authMethod: 'user_passcode',
          deviceLabel: user.deviceLabel || 'Passcode Login',
          deviceBound: Boolean(user.deviceIdHashHex),
        });
      }
    }

    throw new Error('Invalid passcode. Check your admin or user passcode and try again.');
  }

  private assertUniquePasscode(clean: string, excludeUserId?: string): void {
    if (this.envAdminPasscodeHash && timingSafeHexEqual(sha256Hex(clean), this.envAdminPasscodeHash)) {
      throw new Error('User passcode cannot match the admin passcode.');
    }
    if (this.store.admin) {
      const adminHash = hashPasswordScrypt(clean, this.store.admin.saltHex);
      if (timingSafeHexEqual(adminHash, this.store.admin.passwordHashHex)) {
        throw new Error('User passcode cannot match the admin passcode.');
      }
    }
    for (const u of this.store.users) {
      if (u.id === excludeUserId || !u.passcodeSaltHex || !u.passcodeHashHex) continue;
      if (timingSafeHexEqual(hashPasswordScrypt(clean, u.passcodeSaltHex), u.passcodeHashHex)) {
        throw new Error('This passcode is already assigned to another saved user. Choose a unique passcode.');
      }
    }
  }

  // Admin: generate a new secret key (raw key returned ONCE)
  public createSecretKey(label: string, role: UserRole): { rawKey: string; summary: SecretKeySummary } {
    const rawKey = formatGeneratedSecretKey();
    const keyHashHex = sha256Hex(rawKey);
    const id = `KEY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const entry: StoredSecretKey = {
      id,
      keyHashHex,
      prefixHint: `${rawKey.slice(0, 7)}-••••-••••`,
      label: sanitizeLabel(label, 'Trader Key', 48),
      role: role === 'admin' ? 'admin' : 'trader',
      status: 'unused',
      createdAt: Date.now(),
      boundUserId: null,
      boundUserName: null,
      boundDeviceIdHashHex: null,
      boundDeviceLabel: null,
      boundAt: null,
      lastUsedAt: null,
    };
    this.store.secretKeys.unshift(entry);
    this.saveStore();
    return { rawKey, summary: this.toKeySummary(entry) };
  }

  public listSecretKeys(): SecretKeySummary[] {
    return this.store.secretKeys.map((k) => this.toKeySummary(k));
  }

  public revokeSecretKey(keyId: string): SecretKeySummary {
    const key = this.store.secretKeys.find((k) => k.id === keyId);
    if (!key) throw new Error('Secret key not found.');
    key.status = 'revoked';
    if (key.boundUserId) {
      const user = this.store.users.find((u) => u.id === key.boundUserId);
      if (user) user.active = false;
      this.revokeUserSessions(key.boundUserId);
    }
    this.saveStore();
    return this.toKeySummary(key);
  }

  public resetKeyDeviceLock(keyId: string): SecretKeySummary {
    const key = this.store.secretKeys.find((k) => k.id === keyId);
    if (!key) throw new Error('Secret key not found.');
    if (key.status === 'revoked') {
      throw new Error('Revoked keys cannot be reset. Generate a new key instead.');
    }
    if (key.boundUserId) {
      this.revokeUserSessions(key.boundUserId);
      this.store.users = this.store.users.filter((u) => u.id !== key.boundUserId);
    }
    key.status = 'unused';
    key.boundUserId = null;
    key.boundUserName = null;
    key.boundDeviceIdHashHex = null;
    key.boundDeviceLabel = null;
    key.boundAt = null;
    this.saveStore();
    return this.toKeySummary(key);
  }

  private toUserSummary(u: StoredUser): AuthUserSummary {
    return {
      id: u.id,
      displayName: u.displayName,
      role: u.role,
      active: u.active,
      authMethod: u.biometricType ?? 'user_passcode',
      deviceLabel: u.deviceLabel,
      deviceBound: Boolean(u.deviceIdHashHex),
      biometricType: u.biometricType,
      hasPasscode: Boolean(u.passcodeHashHex),
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      secretKeyId: u.secretKeyId,
    };
  }

  public createPasscodeUser(params: {
    displayName: string;
    passcode: string;
    role: UserRole;
  }): AuthUserSummary {
    const cleanName = sanitizeLabel(params.displayName, '', 40);
    if (!cleanName) {
      throw new Error('Enter a name for the user.');
    }
    const cleanPasscode = typeof params.passcode === 'string' ? params.passcode.trim() : '';
    if (cleanPasscode.length < 4) {
      throw new Error('User passcode must be at least 4 characters.');
    }
    this.assertUniquePasscode(cleanPasscode);
    const saltHex = crypto.randomBytes(16).toString('hex');
    const passcodeHashHex = hashPasswordScrypt(cleanPasscode, saltHex);
    const now = Date.now();
    const user: StoredUser = {
      id: `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      displayName: cleanName,
      role: params.role === 'admin' ? 'admin' : 'trader',
      active: true,
      secretKeyId: null,
      deviceIdHashHex: null,
      deviceLabel: 'Passcode Access',
      biometricType: null,
      webauthnCredId: null,
      devicePublicKeySpkiBase64: null,
      passcodeSaltHex: saltHex,
      passcodeHashHex,
      createdAt: now,
      lastLoginAt: null,
    };
    this.store.users.unshift(user);
    this.saveStore();
    return this.toUserSummary(user);
  }

  public setUserPasscode(userId: string, passcode: string): AuthUserSummary {
    if (userId === 'admin-root') {
      throw new Error('Root admin passcode cannot be changed here.');
    }
    const user = this.store.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found.');
    const cleanPasscode = typeof passcode === 'string' ? passcode.trim() : '';
    if (cleanPasscode.length < 4) {
      throw new Error('User passcode must be at least 4 characters.');
    }
    this.assertUniquePasscode(cleanPasscode, userId);
    const saltHex = crypto.randomBytes(16).toString('hex');
    user.passcodeSaltHex = saltHex;
    user.passcodeHashHex = hashPasswordScrypt(cleanPasscode, saltHex);
    this.saveStore();
    return this.toUserSummary(user);
  }

  public deleteUser(userId: string): void {
    if (userId === 'admin-root') {
      throw new Error('Root admin cannot be deleted.');
    }
    const idx = this.store.users.findIndex((u) => u.id === userId);
    if (idx === -1) throw new Error('User not found.');
    const [removed] = this.store.users.splice(idx, 1);
    this.revokeUserSessions(userId);
    if (removed.secretKeyId) {
      const key = this.store.secretKeys.find((k) => k.id === removed.secretKeyId);
      if (key && key.status === 'bound') {
        key.status = 'unused';
        key.boundUserId = null;
        key.boundUserName = null;
        key.boundDeviceIdHashHex = null;
        key.boundDeviceLabel = null;
        key.boundAt = null;
      }
    }
    this.saveStore();
  }

  public listUsers(): AuthUserSummary[] {
    const list: AuthUserSummary[] = [];
    if (this.store.admin || this.envAdminPasscodeHash) {
      list.push({
        id: 'admin-root',
        displayName: this.store.admin?.displayName || 'Administrator',
        role: 'admin',
        active: true,
        authMethod: 'admin_password',
        deviceLabel: 'Primary Admin',
        deviceBound: false,
        biometricType: null,
        hasPasscode: true,
        createdAt: this.store.admin?.createdAt || Date.now(),
        lastLoginAt: this.store.admin?.lastLoginAt || null,
        secretKeyId: null,
      });
    }
    for (const u of this.store.users) {
      list.push(this.toUserSummary(u));
    }
    return list;
  }

  public updateUserRole(userId: string, role: UserRole): AuthUserSummary {
    if (userId === 'admin-root') throw new Error('Root admin role cannot be changed.');
    const user = this.store.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found.');
    user.role = role === 'admin' ? 'admin' : 'trader';
    if (user.secretKeyId) {
      const key = this.store.secretKeys.find((k) => k.id === user.secretKeyId);
      if (key) key.role = user.role;
    }
    this.saveStore();
    return this.toUserSummary(user);
  }

  public toggleUserActive(userId: string, active: boolean): AuthUserSummary {
    if (userId === 'admin-root') throw new Error('Root admin cannot be suspended.');
    const user = this.store.users.find((u) => u.id === userId);
    if (!user) throw new Error('User not found.');
    user.active = Boolean(active);
    if (!user.active) this.revokeUserSessions(userId);
    this.saveStore();
    return this.toUserSummary(user);
  }

  // Step 1 of Secret Key + Biometric Registration (bound strictly to 1 device)
  public createRegistrationChallenge(params: {
    secretKey: string;
    displayName: string;
    deviceId: string;
    deviceLabel: string;
  }): { challengeId: string; challenge: string; role: UserRole; userIdHint: string } {
    this.cleanupExpired();
    const normalized = normalizeSecretKey(params.secretKey);
    if (normalized.length < 10) {
      throw new Error('Enter a valid admin-generated secret key (e.g. VD-XXXX-XXXX-XXXX).');
    }
    const cleanDeviceId = String(params.deviceId || '').trim();
    if (cleanDeviceId.length < 16) {
      throw new Error('Device identifier is missing. Enable browser storage and retry.');
    }
    const keyHash = sha256Hex(normalized);
    const key = this.store.secretKeys.find((k) => timingSafeHexEqual(k.keyHashHex, keyHash));
    if (!key) {
      throw new Error('Secret key not recognized. Ask your admin to generate one.');
    }
    if (key.status === 'revoked') {
      throw new Error('This secret key has been revoked by an administrator.');
    }
    const deviceIdHashHex = sha256Hex(cleanDeviceId);
    if (key.status === 'bound' && key.boundDeviceIdHashHex) {
      if (!timingSafeHexEqual(key.boundDeviceIdHashHex, deviceIdHashHex)) {
        throw new Error('This secret key is already bound to another device. Ask an admin to reset its device lock.');
      }
      throw new Error('This secret key is already registered on this device. Use Biometric Sign-In instead.');
    }

    const challengeId = crypto.randomBytes(12).toString('base64url');
    const challenge = crypto.randomBytes(32).toString('base64url');
    this.challenges.set(challengeId, {
      id: challengeId,
      challenge,
      purpose: 'register',
      secretKeyId: key.id,
      displayName: sanitizeLabel(params.displayName, 'Trader', 40),
      deviceIdHashHex,
      deviceLabel: sanitizeLabel(params.deviceLabel, 'Registered Device', 48),
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });
    return {
      challengeId,
      challenge,
      role: key.role,
      userIdHint: `vd-${key.id.toLowerCase()}`,
    };
  }

  // Step 2: Finish registration — permanently locks Secret Key + Biometric to this 1 device
  public verifyRegistration(params: {
    challengeId: string;
    deviceId: string;
    biometricType: 'webauthn' | 'device_key';
    webauthnCredId?: string;
    devicePublicKeySpkiBase64?: string;
    signatureBase64Url?: string;
  }) {
    this.cleanupExpired();
    const pending = this.challenges.get(params.challengeId);
    this.challenges.delete(params.challengeId);
    if (!pending || pending.purpose !== 'register' || !pending.secretKeyId) {
      throw new Error('Registration challenge expired or invalid. Try again.');
    }
    const deviceIdHashHex = sha256Hex(String(params.deviceId || '').trim());
    if (!timingSafeHexEqual(deviceIdHashHex, pending.deviceIdHashHex)) {
      throw new Error('Device mismatch during registration.');
    }
    const key = this.store.secretKeys.find((k) => k.id === pending.secretKeyId);
    if (!key || key.status !== 'unused') {
      throw new Error('Secret key is no longer available for registration.');
    }

    if (params.biometricType === 'webauthn') {
      if (!params.webauthnCredId || params.webauthnCredId.length < 16) {
        throw new Error('Missing WebAuthn biometric credential ID.');
      }
      // Prevent duplicating the same credential across users
      if (this.store.users.some((u) => u.webauthnCredId === params.webauthnCredId)) {
        throw new Error('This biometric credential is already bound to another account.');
      }
    } else if (params.biometricType === 'device_key') {
      if (!params.devicePublicKeySpkiBase64 || !params.signatureBase64Url) {
        throw new Error('Missing device cryptographic signature.');
      }
      const verified = this.verifyEcdsaChallenge(
        params.devicePublicKeySpkiBase64,
        pending.challenge,
        params.signatureBase64Url
      );
      if (!verified) {
        throw new Error('Device biometric key signature verification failed.');
      }
    } else {
      throw new Error('Unsupported biometric method.');
    }

    const now = Date.now();
    const userId = `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const newUser: StoredUser = {
      id: userId,
      displayName: pending.displayName || 'Trader',
      role: key.role,
      active: true,
      secretKeyId: key.id,
      deviceIdHashHex,
      deviceLabel: pending.deviceLabel,
      biometricType: params.biometricType,
      webauthnCredId: params.biometricType === 'webauthn' ? params.webauthnCredId! : null,
      devicePublicKeySpkiBase64:
        params.biometricType === 'device_key' ? params.devicePublicKeySpkiBase64! : null,
      createdAt: now,
      lastLoginAt: now,
    };

    key.status = 'bound';
    key.boundUserId = userId;
    key.boundUserName = newUser.displayName;
    key.boundDeviceIdHashHex = deviceIdHashHex;
    key.boundDeviceLabel = newUser.deviceLabel;
    key.boundAt = now;
    key.lastUsedAt = now;

    this.store.users.unshift(newUser);
    this.saveStore();

    return this.issueSession({
      userId: newUser.id,
      displayName: newUser.displayName,
      role: newUser.role,
      authMethod: params.biometricType,
      deviceLabel: newUser.deviceLabel,
      deviceBound: true,
    });
  }

  // Step 1 of Biometric Sign-In (verifies secret key belongs to THIS device)
  public createLoginChallenge(params: { secretKey: string; deviceId: string }): {
    challengeId: string;
    challenge: string;
    biometricType: 'webauthn' | 'device_key';
    webauthnCredId: string | null;
    displayName: string;
  } {
    this.cleanupExpired();
    const normalized = normalizeSecretKey(params.secretKey);
    const cleanDeviceId = String(params.deviceId || '').trim();
    if (!normalized || cleanDeviceId.length < 16) {
      throw new Error('Enter your registered secret key on the bound device.');
    }
    const keyHash = sha256Hex(normalized);
    const key = this.store.secretKeys.find((k) => timingSafeHexEqual(k.keyHashHex, keyHash));
    if (!key) {
      throw new Error('Secret key not found.');
    }
    if (key.status === 'revoked') {
      throw new Error('This secret key has been revoked by an administrator.');
    }
    if (key.status !== 'bound' || !key.boundUserId || !key.boundDeviceIdHashHex) {
      throw new Error('This secret key is not registered yet. Complete Biometric Registration first.');
    }

    const deviceIdHashHex = sha256Hex(cleanDeviceId);
    if (!timingSafeHexEqual(deviceIdHashHex, key.boundDeviceIdHashHex)) {
      throw new Error('Access denied: this secret key and biometric are locked to a different device.');
    }

    const user = this.store.users.find((u) => u.id === key.boundUserId);
    if (!user || !user.active || !user.biometricType) {
      throw new Error('This account has been suspended or does not have a biometric credential.');
    }

    const challengeId = crypto.randomBytes(12).toString('base64url');
    const challenge = crypto.randomBytes(32).toString('base64url');
    this.challenges.set(challengeId, {
      id: challengeId,
      challenge,
      purpose: 'login',
      secretKeyId: key.id,
      userId: user.id,
      deviceIdHashHex,
      deviceLabel: user.deviceLabel || 'Registered Device',
      expiresAt: Date.now() + CHALLENGE_TTL_MS,
    });

    return {
      challengeId,
      challenge,
      biometricType: user.biometricType,
      webauthnCredId: user.webauthnCredId,
      displayName: user.displayName,
    };
  }

  public verifyLogin(params: {
    challengeId: string;
    deviceId: string;
    webauthnCredId?: string;
    signatureBase64Url?: string;
  }) {
    this.cleanupExpired();
    const pending = this.challenges.get(params.challengeId);
    this.challenges.delete(params.challengeId);
    if (!pending || pending.purpose !== 'login' || !pending.userId) {
      throw new Error('Sign-in challenge expired or invalid. Try again.');
    }
    const deviceIdHashHex = sha256Hex(String(params.deviceId || '').trim());
    if (!timingSafeHexEqual(deviceIdHashHex, pending.deviceIdHashHex)) {
      throw new Error('Device binding mismatch.');
    }
    const user = this.store.users.find((u) => u.id === pending.userId);
    if (!user || !user.active || !user.biometricType) {
      throw new Error('Account is inactive or removed.');
    }
    const key = this.store.secretKeys.find((k) => k.id === user.secretKeyId);
    if (!key || key.status !== 'bound') {
      throw new Error('Secret key is no longer active.');
    }

    if (user.biometricType === 'webauthn') {
      if (!params.webauthnCredId || params.webauthnCredId !== user.webauthnCredId) {
        throw new Error('Biometric credential does not match the registered device.');
      }
    } else {
      if (!user.devicePublicKeySpkiBase64 || !params.signatureBase64Url) {
        throw new Error('Missing device cryptographic signature.');
      }
      const verified = this.verifyEcdsaChallenge(
        user.devicePublicKeySpkiBase64,
        pending.challenge,
        params.signatureBase64Url
      );
      if (!verified) {
        throw new Error('Device biometric key verification failed.');
      }
    }

    const now = Date.now();
    user.lastLoginAt = now;
    key.lastUsedAt = now;
    this.saveStore();

    return this.issueSession({
      userId: user.id,
      displayName: user.displayName,
      role: user.role,
      authMethod: user.biometricType,
      deviceLabel: user.deviceLabel,
      deviceBound: true,
    });
  }

  private verifyEcdsaChallenge(spkiBase64: string, challenge: string, sigBase64Url: string): boolean {
    try {
      const der = Buffer.from(spkiBase64, 'base64');
      const publicKey = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
      const sig = fromBase64Url(sigBase64Url);
      const data = Buffer.from(challenge, 'utf8');
      // Web Crypto ECDSA produces IEEE P1363 (raw r||s) 64-byte signature
      return crypto.verify('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, sig);
    } catch {
      return false;
    }
  }

  private toKeySummary(k: StoredSecretKey): SecretKeySummary {
    return {
      id: k.id,
      prefixHint: k.prefixHint,
      label: k.label,
      role: k.role,
      status: k.status,
      createdAt: k.createdAt,
      boundUserId: k.boundUserId,
      boundUserName: k.boundUserName,
      boundDeviceLabel: k.boundDeviceLabel,
      boundAt: k.boundAt,
      lastUsedAt: k.lastUsedAt,
    };
  }
}
