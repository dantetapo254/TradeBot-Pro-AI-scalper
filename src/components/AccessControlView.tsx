import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Copy,
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatAgo } from '../lib/format';
import { getBrokerServers } from '../lib/brokers';
import type { AuthUserSummary, SecretKeySummary, UserRole } from '../types/auth';

interface AccessControlViewProps {
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  currentUserId: string;
}

interface BridgeRequestRow {
  userId: string;
  displayName: string;
  role: UserRole;
  active: boolean;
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
}

function generateRandomPasscode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => chars[b % chars.length]).join('');
}

export function AccessControlView({ apiFetch, currentUserId }: AccessControlViewProps) {
  const [keys, setKeys] = useState<SecretKeySummary[]>([]);
  const [users, setUsers] = useState<AuthUserSummary[]>([]);
  const [bridgeRequests, setBridgeRequests] = useState<BridgeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Per-user bridge configuration drawer state
  const [selectedBridgeUserId, setSelectedBridgeUserId] = useState<string | null>(null);
  const [cfgLogin, setCfgLogin] = useState('');
  const [cfgServer, setCfgServer] = useState('');
  const [cfgSuffix, setCfgSuffix] = useState('');
  const [cfgNote, setCfgNote] = useState('');
  const [cfgToken, setCfgToken] = useState('');
  const [cfgTokenMeta, setCfgTokenMeta] = useState<{ tokenLength: number; tokenAvailable: boolean; tokenSource: string } | null>(null);
  const [cfgCustomToken, setCfgCustomToken] = useState('');
  const [cfgShowToken, setCfgShowToken] = useState(false);
  const [cfgSaving, setCfgSaving] = useState(false);
  const [cfgMsg, setCfgMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [cfgCopied, setCfgCopied] = useState(false);

  // Create saved user with passcode state
  const [userDisplayName, setUserDisplayName] = useState('');
  const [userPasscode, setUserPasscode] = useState('');
  const [userRole, setUserRole] = useState<UserRole>('trader');
  const [savingUser, setSavingUser] = useState(false);
  const [issuedUser, setIssuedUser] = useState<{
    displayName: string;
    passcode: string;
    role: UserRole;
  } | null>(null);
  const [copiedUserPass, setCopiedUserPass] = useState(false);

  // Inline passcode reset & delete confirmation
  const [resettingUserId, setResettingUserId] = useState<string | null>(null);
  const [resetPasscodeInput, setResetPasscodeInput] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // Secret key generation state
  const [newLabel, setNewLabel] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('trader');
  const [creating, setCreating] = useState(false);
  const [issuedKey, setIssuedKey] = useState<{ rawKey: string; label: string; role: UserRole } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [kRes, uRes, bRes] = await Promise.all([
        apiFetch('/api/admin/keys'),
        apiFetch('/api/admin/users'),
        apiFetch('/api/admin/bridge-requests'),
      ]);
      if (!kRes.ok || !uRes.ok) {
        throw new Error('Administrator privileges required.');
      }
      const kData = await kRes.json();
      const uData = await uRes.json();
      setKeys(kData.keys || []);
      setUsers(uData.users || []);
      if (bRes.ok) {
        const bData = await bRes.json();
        setBridgeRequests(bData.requests || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load access records.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setSavingUser(true);
    setError(null);
    try {
      const passcodeToSend = userPasscode.trim() || generateRandomPasscode();
      const res = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: userDisplayName.trim(),
          passcode: passcodeToSend,
          role: userRole,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not create saved user.');
      setIssuedUser({
        displayName: data.user.displayName,
        passcode: data.rawPasscode,
        role: data.user.role,
      });
      setUserDisplayName('');
      setUserPasscode('');
      setCopiedUserPass(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleSaveResetPasscode = async (userId: string) => {
    if (!resetPasscodeInput.trim()) return;
    setError(null);
    const res = await apiFetch(`/api/admin/users/${userId}/passcode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: resetPasscodeInput.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not update passcode.');
      return;
    }
    setIssuedUser({
      displayName: data.user.displayName,
      passcode: data.rawPasscode,
      role: data.user.role,
    });
    setResettingUserId(null);
    setResetPasscodeInput('');
    setCopiedUserPass(false);
    await loadAll();
  };

  const handleDeleteUser = async (userId: string) => {
    const res = await apiFetch(`/api/admin/users/${userId}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteUserId(null);
      await loadAll();
    }
  };

  const handleGenerateKey = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await apiFetch('/api/admin/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newLabel.trim() || 'Trader Key', role: newRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate key.');
      setIssuedKey({ rawKey: data.rawKey, label: data.summary.label, role: data.summary.role });
      setNewLabel('');
      setCopied(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    const res = await apiFetch(`/api/admin/keys/${id}/revoke`, { method: 'POST' });
    if (res.ok) await loadAll();
  };

  const handleResetDevice = async (id: string) => {
    const res = await apiFetch(`/api/admin/keys/${id}/reset-device`, { method: 'POST' });
    if (res.ok) await loadAll();
  };

  const handleChangeRole = async (userId: string, role: UserRole) => {
    const res = await apiFetch(`/api/admin/users/${userId}/role`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    if (res.ok) await loadAll();
  };

  const handleToggleUser = async (userId: string, active: boolean) => {
    const res = await apiFetch(`/api/admin/users/${userId}/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    });
    if (res.ok) await loadAll();
  };

  const copyText = (value: string, kind: 'key' | 'user') => {
    navigator.clipboard?.writeText(value).catch(() => {});
    if (kind === 'key') {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else {
      setCopiedUserPass(true);
      setTimeout(() => setCopiedUserPass(false), 1800);
    }
  };

  const openBridgeConfig = async (row: BridgeRequestRow) => {
    if (selectedBridgeUserId === row.userId) {
      setSelectedBridgeUserId(null);
      return;
    }
    setSelectedBridgeUserId(row.userId);
    setCfgLogin(row.expectedAccountLogin || '');
    setCfgServer(row.expectedBrokerServer || row.selectedBrokerServer || '');
    setCfgSuffix(row.symbolSuffix || '');
    setCfgNote(row.adminSetupNote || '');
    setCfgToken('');
    setCfgCustomToken('');
    setCfgShowToken(false);
    setCfgMsg(null);
    try {
      const res = await apiFetch(`/api/admin/users/${row.userId}/bridge/token`);
      if (res.ok) {
        const d = await res.json();
        setCfgToken(typeof d.token === 'string' ? d.token : '');
        setCfgTokenMeta({
          tokenLength: d.tokenLength || 0,
          tokenAvailable: Boolean(d.tokenAvailable),
          tokenSource: d.tokenSource || 'generated',
        });
      }
    } catch {
      // Ignore transient fetch error
    }
  };

  const handleSaveBridgeConfig = async (row: BridgeRequestRow) => {
    setCfgSaving(true);
    setCfgMsg(null);
    try {
      const res = await apiFetch(`/api/admin/users/${row.userId}/bridge/configure`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId: row.selectedBrokerId || 'custom_mt5',
          customServer: cfgServer.trim(),
          symbolSuffix: cfgSuffix.trim(),
          login: cfgLogin.trim(),
          server: cfgServer.trim(),
          adminSetupNote: cfgNote.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not configure bridge.');
      setCfgMsg({ text: `Saved and marked configured for ${row.displayName}.`, tone: 'ok' });
      await loadAll();
    } catch (err) {
      setCfgMsg({ text: err instanceof Error ? err.message : 'Save failed.', tone: 'err' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleRotateUserToken = async (userId: string) => {
    setCfgSaving(true);
    setCfgMsg(null);
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/bridge/rotate-token`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not rotate token.');
      setCfgToken(data.token || '');
      setCfgTokenMeta({ tokenLength: data.tokenLength || 0, tokenAvailable: true, tokenSource: 'rotated' });
      setCfgShowToken(true);
      setCfgMsg({ text: 'Rotated token (previous token stays valid for 10 min). Copy into user EA.', tone: 'ok' });
      await loadAll();
    } catch (err) {
      setCfgMsg({ text: err instanceof Error ? err.message : 'Rotation failed.', tone: 'err' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleSetCustomUserToken = async (userId: string) => {
    if (cfgCustomToken.trim().length < 12) {
      setCfgMsg({ text: 'Custom token must be at least 12 characters.', tone: 'err' });
      return;
    }
    setCfgSaving(true);
    setCfgMsg(null);
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/bridge/custom-token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cfgCustomToken.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not set custom token.');
      setCfgToken(data.token || cfgCustomToken.trim());
      setCfgTokenMeta({ tokenLength: data.tokenLength || 0, tokenAvailable: true, tokenSource: 'custom' });
      setCfgCustomToken('');
      setCfgShowToken(true);
      setCfgMsg({ text: 'Custom X-MT5-Token saved for this user.', tone: 'ok' });
      await loadAll();
    } catch (err) {
      setCfgMsg({ text: err instanceof Error ? err.message : 'Save failed.', tone: 'err' });
    } finally {
      setCfgSaving(false);
    }
  };

  const handleDownloadUserMq5 = async (row: BridgeRequestRow) => {
    try {
      const res = await apiFetch(`/api/admin/users/${row.userId}/bridge/ea-script`);
      if (!res.ok) throw new Error('Download failed.');
      const text = await res.text();
      const blob = new Blob([text], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `VortexDesk_Bridge_${row.displayName.replace(/[^a-zA-Z0-9_-]/g, '_') || row.userId}.mq5`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCfgMsg({ text: 'Downloaded VortexDesk_Bridge.mq5 v2.50.', tone: 'ok' });
    } catch {
      setCfgMsg({ text: 'Could not download EA script.', tone: 'err' });
    }
  };

  const pendingBridgeCount = bridgeRequests.filter((r) => r.setupStatus === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            Admin Panel · Saved Users, Passcodes &amp; Secret Keys
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Users you create or register are saved persistently. User passcodes open the User Panel; your Admin passcode opens this Admin Panel.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Create Saved User (Passcode) + Generate Secret Key (Biometric 1-Device) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleCreateUser}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Create Saved User (Passcode Sign-In)
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setUserPasscode(generateRandomPasscode())}
              className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              Auto-generate
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs items-end">
            <label className="sm:col-span-5 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">User Name</span>
              <input
                type="text"
                required
                placeholder="e.g. Mary K."
                value={userDisplayName}
                onChange={(e) => setUserDisplayName(e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
            <label className="sm:col-span-4 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">User Passcode</span>
              <input
                type="text"
                required
                minLength={4}
                placeholder="Min 4 chars"
                value={userPasscode}
                onChange={(e) => setUserPasscode(e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
            <label className="sm:col-span-3 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Role</span>
              <select
                value={userRole}
                onChange={(e) => setUserRole(e.target.value as UserRole)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white"
              >
                <option value="trader">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={savingUser}
            className="w-full sm:w-auto rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold whitespace-nowrap"
          >
            {savingUser ? 'Saving User...' : 'Save User & Passcode'}
          </button>

          {issuedUser && (
            <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-emerald-800 dark:text-emerald-300 font-semibold">
                <span>
                  Saved {issuedUser.displayName} ({issuedUser.role === 'admin' ? 'Admin' : 'User'}) — copy passcode now
                </span>
                <button
                  type="button"
                  onClick={() => setIssuedUser(null)}
                  className="text-[11px] font-normal hover:underline"
                >
                  Dismiss
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={issuedUser.passcode}
                  className="flex-1 rounded border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono font-semibold text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => copyText(issuedUser.passcode, 'user')}
                  className="inline-flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 font-semibold whitespace-nowrap"
                >
                  {copiedUserPass ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUserPass ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </form>

        <form
          onSubmit={handleGenerateKey}
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Generate Secret Key (Biometric 1-Device Lock)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs items-end">
            <label className="sm:col-span-8 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">User / Seat Label</span>
              <input
                type="text"
                placeholder="e.g. Samuel · London Desk"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
            <label className="sm:col-span-4 block">
              <span className="text-slate-600 dark:text-slate-400 block mb-1">Role</span>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white"
              >
                <option value="trader">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full sm:w-auto rounded bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-4 py-2 text-xs font-semibold whitespace-nowrap"
          >
            {creating ? 'Generating...' : 'Generate Key'}
          </button>

          {issuedKey && (
            <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-sky-900 dark:text-sky-200 font-semibold">
                <span>Key created for {issuedKey.label} — copy now (shown once)</span>
                <button
                  type="button"
                  onClick={() => setIssuedKey(null)}
                  className="text-[11px] font-normal hover:underline"
                >
                  Dismiss
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={issuedKey.rawKey}
                  className="flex-1 rounded border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono font-semibold tracking-wider text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => copyText(issuedKey.rawKey, 'key')}
                  className="inline-flex items-center gap-1 rounded bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 font-semibold whitespace-nowrap"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* User Bridge Setup Requests & Per-User Credential Configuration */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Server className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
              User MT5 Bridge Requests &amp; Configuration
            </h3>
            {pendingBridgeCount > 0 && (
              <span className="rounded bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                {pendingBridgeCount} Pending
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
          >
            Refresh
          </button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {bridgeRequests.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              No users available yet.
            </div>
          ) : (
            bridgeRequests.map((row) => {
              const isOpen = selectedBridgeUserId === row.userId;
              const serverOptions = getBrokerServers(row.selectedBrokerId);
              return (
                <div key={row.userId} className="text-xs">
                  <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-slate-900 dark:text-white">{row.displayName}</span>
                        <span className="text-[10px] uppercase tracking-wide text-slate-400">{row.role === 'admin' ? 'Admin' : 'User'}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            row.setupStatus === 'pending'
                              ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                              : row.setupStatus === 'configured'
                                ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {row.setupStatus === 'pending'
                            ? 'Setup Pending'
                            : row.setupStatus === 'configured'
                              ? 'Configured'
                              : 'Not Requested'}
                        </span>
                        <span
                          className={`text-[10px] font-mono ${
                            row.connected
                              ? row.eaVersion === '2.50'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {row.connected
                            ? `EA v${row.eaVersion || 'legacy'} · ${row.quotesSyncedCount} quotes`
                            : 'Offline'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {row.selectedBrokerName} · {row.expectedBrokerServer || row.selectedBrokerServer || 'No server'} · Login:{' '}
                        {row.expectedAccountLogin || '—'}
                        {row.symbolSuffix ? ` · suffix "${row.symbolSuffix}"` : ''}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openBridgeConfig(row)}
                      className="rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
                    >
                      {isOpen ? 'Close' : 'Configure Bridge'}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="px-4 pb-4 pt-3 bg-slate-50/80 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                        <label className="block">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">MT5 Login ID</span>
                          <input
                            type="text"
                            value={cfgLogin}
                            onChange={(e) => setCfgLogin(e.target.value)}
                            placeholder="Account login"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Broker Server</span>
                          <input
                            type="text"
                            list={`srv-${row.userId}`}
                            value={cfgServer}
                            onChange={(e) => setCfgServer(e.target.value)}
                            placeholder="Broker server"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                          />
                          {serverOptions.length > 0 && (
                            <datalist id={`srv-${row.userId}`}>
                              {serverOptions.map((s) => (
                                <option key={s} value={s} />
                              ))}
                            </datalist>
                          )}
                        </label>
                        <label className="block">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Symbol Suffix</span>
                          <input
                            type="text"
                            value={cfgSuffix}
                            onChange={(e) => setCfgSuffix(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 block mb-1">Admin Note (visible to user)</span>
                          <input
                            type="text"
                            value={cfgNote}
                            onChange={(e) => setCfgNote(e.target.value)}
                            placeholder="e.g. Ready on VPS #2"
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                          />
                        </label>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          User X-MT5-Token ({cfgTokenMeta?.tokenLength ?? row.tokenLength} chars · {cfgTokenMeta?.tokenSource ?? row.tokenSource})
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            readOnly
                            type={cfgShowToken && cfgToken ? 'text' : 'password'}
                            value={cfgToken || 'Rotate or set custom token to reveal'}
                            className="flex-1 min-w-[200px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                          />
                          {cfgToken && (
                            <>
                              <button
                                type="button"
                                onClick={() => setCfgShowToken((v) => !v)}
                                className="rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-medium"
                              >
                                {cfgShowToken ? 'Hide' : 'Reveal'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(cfgToken).catch(() => {});
                                  setCfgCopied(true);
                                  setTimeout(() => setCfgCopied(false), 1800);
                                }}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-medium"
                              >
                                {cfgCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                {cfgCopied ? 'Copied' : 'Copy'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={cfgSaving}
                            onClick={() => handleRotateUserToken(row.userId)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-medium"
                          >
                            <RefreshCw className={`w-3 h-3 ${cfgSaving ? 'animate-spin' : ''}`} />
                            Rotate
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            placeholder="Set custom X-MT5-Token (min 12 chars)"
                            value={cfgCustomToken}
                            onChange={(e) => setCfgCustomToken(e.target.value)}
                            className="flex-1 min-w-[200px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 font-mono"
                          />
                          <button
                            type="button"
                            disabled={cfgSaving || cfgCustomToken.trim().length < 12}
                            onClick={() => handleSetCustomUserToken(row.userId)}
                            className="rounded border border-sky-400 dark:border-sky-700 px-3 py-1.5 font-medium text-sky-700 dark:text-sky-300 disabled:opacity-50"
                          >
                            Save Custom Token
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={cfgSaving}
                          onClick={() => handleSaveBridgeConfig(row)}
                          className="rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3.5 py-1.5 font-semibold"
                        >
                          Save &amp; Mark Configured
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadUserMq5(row)}
                          className="inline-flex items-center gap-1.5 rounded bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-3.5 py-1.5 font-semibold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download EA v2.50 (.mq5)
                        </button>
                      </div>

                      {cfgMsg && (
                        <div
                          className={`rounded border px-2.5 py-1.5 text-[11px] ${
                            cfgMsg.tone === 'ok'
                              ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                              : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {cfgMsg.text}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Saved Users Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Users ({users.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
          >
            Refresh
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-3 py-2.5 font-medium">Panel / Role</th>
                <th className="px-3 py-2.5 font-medium">Sign-In Method</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {users.map((u) => {
                const isRoot = u.id === 'admin-root';
                const isSelf = u.id === currentUserId;
                return (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                      {u.displayName} {isSelf && <span className="text-[10px] font-normal text-sky-500">(you)</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {isRoot ? (
                        <span className="capitalize font-semibold text-emerald-600 dark:text-emerald-400">Admin Panel (Owner)</span>
                      ) : (
                        <select
                          value={u.role}
                          onChange={(e) => handleChangeRole(u.id, e.target.value as UserRole)}
                          className="rounded border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                        >
                          <option value="trader">User Panel (Trader)</option>
                          <option value="admin">Admin Panel (Admin)</option>
                        </select>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                      {u.authMethod === 'admin_password'
                        ? 'Admin Passcode'
                        : u.authMethod === 'user_passcode'
                          ? 'Saved Passcode'
                          : `${u.biometricType === 'webauthn' ? 'Biometric' : 'Device Passkey'} · ${u.deviceLabel || 'Bound'}${u.hasPasscode ? ' + Passcode' : ''}`}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={u.active ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                        {u.active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                      {!isRoot && (
                        <>
                          {resettingUserId === u.id ? (
                            <span className="inline-flex items-center gap-1">
                              <input
                                type="text"
                                placeholder="New passcode"
                                value={resetPasscodeInput}
                                onChange={(e) => setResetPasscodeInput(e.target.value)}
                                className="w-28 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveResetPasscode(u.id)}
                                className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResettingUserId(null);
                                  setResetPasscodeInput('');
                                }}
                                className="text-[11px] text-slate-400 hover:underline"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setResettingUserId(u.id);
                                setResetPasscodeInput('');
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                            >
                              <Lock className="w-3 h-3" />
                              {u.hasPasscode ? 'Passcode' : 'Set Passcode'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleUser(u.id, !u.active)}
                            className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
                          >
                            {u.active ? 'Suspend' : 'Restore'}
                          </button>
                          {confirmDeleteUserId === u.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u.id)}
                                className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserId(null)}
                                className="text-[11px] text-slate-400 hover:underline"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUserId(u.id)}
                              className="inline-flex items-center text-slate-400 hover:text-rose-500 align-middle"
                              title="Delete saved user"
                              aria-label={`Delete ${u.displayName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Secret Keys Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Issued Biometric Secret Keys ({keys.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-2.5 font-medium">Key Hint</th>
                <th className="px-3 py-2.5 font-medium">Label</th>
                <th className="px-3 py-2.5 font-medium">Role</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Bound User &amp; Device</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">Loading keys...</td>
                </tr>
              ) : keys.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No biometric secret keys issued yet.
                  </td>
                </tr>
              ) : (
                keys.map((k) => (
                  <tr key={k.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-700 dark:text-slate-300">{k.prefixHint}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-white">{k.label}</td>
                    <td className="px-3 py-2.5 capitalize">{k.role === 'admin' ? 'Admin' : 'User'}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-semibold capitalize ${
                          k.status === 'bound'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : k.status === 'revoked'
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {k.status === 'bound' ? 'Locked (1 Device)' : k.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400">
                      {k.boundUserName ? (
                        <span className="inline-flex items-center gap-1">
                          <Smartphone className="w-3.5 h-3.5" />
                          {k.boundUserName} · {k.boundDeviceLabel}
                          {k.lastUsedAt ? ` (${formatAgo(k.lastUsedAt)})` : ''}
                        </span>
                      ) : (
                        'Unclaimed'
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                      {k.status === 'bound' && (
                        <button
                          type="button"
                          onClick={() => handleResetDevice(k.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset Device
                        </button>
                      )}
                      {k.status !== 'revoked' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeKey(k.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline"
                        >
                          <Ban className="w-3 h-3" />
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
