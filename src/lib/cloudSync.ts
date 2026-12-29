import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { BotSnapshot, ClosedTrade, ExecutionMode, RiskSettings } from '../types/trading';
import type { AppThemeId } from './themes';

export interface CloudWorkspacePayload {
  ownerId: string;
  displayName?: string;
  brokerId: string;
  brokerName: string;
  brokerServer?: string;
  expectedAccountLogin?: string;
  expectedBrokerServer?: string;
  symbolSuffix?: string;
  executionMode: ExecutionMode;
  themeId: AppThemeId;
  activeStrategy: string;
  sizingMode: 'fixed' | 'risk_pct';
  fixedLotSize: number;
  riskPerTradePct: number;
  maxConcurrentTrades: number;
  quickProfitEnabled?: boolean;
  quickProfitUsd?: number;
  collectiveProfitEnabled?: boolean;
  collectiveProfitTargetUsd?: number;
  collectiveReopenOnClose?: boolean;
  lossGuardEnabled?: boolean;
  maxDailyLossUsd?: number;
  maxConsecutiveLosses?: number;
  maxDrawdownPct?: number;
  watchedSymbols?: string[];
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function cleanId(raw: string, fallback: string, maxLen: number): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, maxLen);
  return cleaned || fallback;
}

export async function ensureCloudUserProfile(displayName?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeName = (displayName || user.displayName || user.email.split('@')[0] || 'Trader')
    .trim()
    .slice(0, 80);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        displayName: safeName,
        email: user.email.slice(0, 160),
        role: 'trader',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (safeName && snap.data().displayName !== safeName) {
      await setDoc(
        ref,
        {
          ownerId: user.uid,
          displayName: safeName,
          email: snap.data().email,
          role: snap.data().role,
          createdAt: snap.data().createdAt,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudWorkspaceSettings(): Promise<CloudWorkspacePayload | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const path = `users/${user.uid}/workspace/settings`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid, 'workspace', 'settings'));
    if (!snap.exists()) return null;
    return snap.data() as CloudWorkspacePayload;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudWorkspaceSettings(
  snapshot: BotSnapshot,
  themeId: AppThemeId,
  displayName?: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  await ensureCloudUserProfile(displayName);

  const rs: RiskSettings = snapshot.riskSettings;
  const mt5 = snapshot.mt5;
  const path = `users/${user.uid}/workspace/settings`;
  const payload = {
    ownerId: user.uid,
    displayName: (displayName || user.displayName || 'Trader').slice(0, 80),
    brokerId: cleanId(mt5.selectedBrokerId, 'custom_mt5', 64),
    brokerName: (mt5.selectedBrokerName || 'Not Configured').slice(0, 80),
    brokerServer: (mt5.selectedBrokerServer || '').slice(0, 100),
    expectedAccountLogin: (mt5.expectedAccountLogin || '').slice(0, 40),
    expectedBrokerServer: (mt5.expectedBrokerServer || '').slice(0, 100),
    symbolSuffix: (mt5.symbolSuffix || '').slice(0, 16),
    executionMode: mt5.mode === 'paper' ? 'paper' : 'mt5_live',
    themeId,
    activeStrategy: cleanId(rs.activeStrategy, 'auto_adaptive', 48),
    sizingMode: rs.sizingMode === 'dynamic_risk' ? 'risk_pct' : 'fixed',
    fixedLotSize: clamp(Number(rs.fixedLotSize ?? 0.01), 0.001, 500),
    riskPerTradePct: clamp(Number(rs.riskPerTradePct ?? 1), 0.01, 100),
    maxConcurrentTrades: Math.round(clamp(Number(rs.maxConcurrentTrades ?? 3), 1, 100)),
    quickProfitEnabled: Boolean(rs.quickProfitEnabled),
    quickProfitUsd: clamp(Number(rs.quickProfitUsd ?? 8), 0, 1_000_000),
    collectiveProfitEnabled: Boolean(rs.collectiveProfitEnabled),
    collectiveProfitTargetUsd: clamp(Number(rs.collectiveProfitTargetUsd ?? 5), 0, 1_000_000),
    collectiveReopenOnClose: Boolean(rs.collectiveReopenOnClose),
    lossGuardEnabled: Boolean(rs.lossGuardEnabled),
    maxDailyLossUsd: clamp(Number(rs.maxDailyLossUsd ?? 250), 0, 10_000_000),
    maxConsecutiveLosses: Math.round(clamp(Number(rs.maxConsecutiveLosses ?? 3), 0, 100)),
    maxDrawdownPct: clamp(Number(rs.maxDrawdownPct ?? 5), 0, 100),
    watchedSymbols: Array.isArray(rs.watchedSymbols)
      ? rs.watchedSymbols
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().toUpperCase().slice(0, 24))
          .slice(0, 60)
      : [],
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', user.uid, 'workspace', 'settings'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCloudClosedTrade(trade: ClosedTrade): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const tradeId = cleanId(trade.id, `TRD-${Date.now()}`, 64);
  const path = `users/${user.uid}/trades/${tradeId}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'trades', tradeId), {
      ownerId: user.uid,
      tradeId,
      symbol: (trade.symbol || 'UNKNOWN').slice(0, 32),
      side: trade.side === 'SELL' ? 'SELL' : 'BUY',
      lotSize: clamp(Number(trade.lotSize ?? 0.01), 0.001, 500),
      entryPrice: clamp(Number(trade.entryPrice ?? 0), 0, 100_000_000),
      exitPrice: clamp(Number(trade.exitPrice ?? 0), 0, 100_000_000),
      netPnl: clamp(Number(trade.netPnl ?? 0), -10_000_000, 10_000_000),
      closeReason: String(trade.closeReason || 'MANUAL').slice(0, 32),
      strategyLabel: String(trade.strategyLabel || 'Strategy').slice(0, 64),
      executionMode: trade.executionMode === 'paper' ? 'paper' : 'mt5_live',
      closedAtMs: Math.round(clamp(Number(trade.closedAt || Date.now()), 1, 9_999_999_999_999)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
