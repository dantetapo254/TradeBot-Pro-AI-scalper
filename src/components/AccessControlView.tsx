import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { formatAgo } from '../lib/format';
import type { AuthUserSummary, SecretKeySummary, UserRole } from '../types/auth';

interface AccessControlViewProps {
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  currentUserId: string;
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
      const [kRes, uRes] = await Promise.all([apiFetch('/api/admin/keys'), apiFetch('/api/admin/users')]);
      if (!kRes.ok || !uRes.ok) {
        throw new Error('Administrator privileges required.');
      }
      const kData = await kRes.json();
      const uData = await uRes.json();
      setKeys(kData.keys || []);
      setUsers(uData.users || []);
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
