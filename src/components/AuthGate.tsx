import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Fingerprint, KeyRound, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import {
  getDeviceLabel,
  getOrCreateDeviceId,
  isPlatformBiometricSupported,
  registerDeviceBiometric,
  signInWithDeviceBiometric,
} from '../lib/biometric';
import { PWAInstallButton } from './PWAInstallButton';
import { WelcomeTradingBg } from './WelcomeTradingBg';
import type { AuthSessionPayload, AuthStatusPayload } from '../types/auth';

interface AuthGateProps {
  onAuthenticated: (session: AuthSessionPayload, notice?: string) => void;
  darkMode?: boolean;
  sessionNotice?: string | null;
}

type AuthTab = 'passcode' | 'biometric_login' | 'register_key';
type GateStage = 'welcome' | 'login';

export function AuthGate({ onAuthenticated, darkMode, sessionNotice }: AuthGateProps) {
  const [stage, setStage] = useState<GateStage>(sessionNotice ? 'login' : 'welcome');
  const [status, setStatus] = useState<AuthStatusPayload | null>(null);
  const [tab, setTab] = useState<AuthTab>('passcode');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bioReady, setBioReady] = useState(false);

  // Unified passcode login & first-run admin bootstrap fields
  const [passcode, setPasscode] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');

  // Secret key registration & biometric sign-in fields
  const [displayName, setDisplayName] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const deviceLabel = getDeviceLabel();

  useEffect(() => {
    fetch('/api/auth/status', { credentials: 'include' })
      .then((r) => r.json())
      .then((d: AuthStatusPayload) => {
        setStatus(d);
      })
      .catch(() =>
        setStatus({
          needsAdminBootstrap: false,
          usingEnvAdminPasscode: false,
          totalUsers: 0,
          totalActiveKeys: 0,
        })
      );

    isPlatformBiometricSupported().then(setBioReady).catch(() => setBioReady(false));
  }, []);

  useEffect(() => {
    if (sessionNotice) {
      setStage('login');
      setError(sessionNotice);
    }
  }, [sessionNotice]);

  const handleBootstrapAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword.length < 6) {
      setError('Admin passcode must be at least 6 characters.');
      return;
    }
    if (adminPassword !== adminPasswordConfirm) {
      setError('Passcodes do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/bootstrap-admin', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: adminName.trim() || 'Administrator',
          password: adminPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not claim admin account.');
      onAuthenticated(
        data as AuthSessionPayload,
        'Admin passcode saved. Create user passcodes or secret keys from the Admin Panel.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasscodeLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!passcode.trim()) {
      setError('Enter your admin or user passcode.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/passcode-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Invalid passcode.');
      const session = data as AuthSessionPayload;
      onAuthenticated(
        session,
        session.user.role === 'admin'
          ? 'Signed in — redirected to Admin Panel.'
          : 'Signed in — redirected to User Panel.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterWithKey = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError('Enter your display name.');
      return;
    }
    if (!secretKey.trim()) {
      setError('Enter the secret key issued by your admin.');
      return;
    }
    setLoading(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const normalizedSlot = `key:${secretKey.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')}`;

      const chRes = await fetch('/api/auth/register-key/challenge', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secretKey: secretKey.trim(),
          displayName: displayName.trim(),
          deviceId,
          deviceLabel,
        }),
      });
      const chData = await chRes.json();
      if (!chRes.ok) throw new Error(chData.error || 'Secret key rejected.');

      const bio = await registerDeviceBiometric({
        challenge: chData.challenge,
        userIdHint: chData.userIdHint,
        displayName: displayName.trim(),
        slotKey: normalizedSlot,
      });

      const vRes = await fetch('/api/auth/register-key/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: chData.challengeId,
          deviceId,
          biometricType: bio.biometricType,
          webauthnCredId: bio.webauthnCredId,
          devicePublicKeySpkiBase64: bio.devicePublicKeySpkiBase64,
          signatureBase64Url: bio.signatureBase64Url,
        }),
      });
      const vData = await vRes.json();
      if (!vRes.ok) throw new Error(vData.error || 'Registration verification failed.');
      onAuthenticated(
        vData as AuthSessionPayload,
        bio.notice || 'Biometric and secret key bound strictly to this device.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register secret key.');
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!secretKey.trim()) {
      setError('Enter your registered secret key.');
      return;
    }
    setLoading(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const normalizedSlot = `key:${secretKey.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')}`;

      const chRes = await fetch('/api/auth/biometric-login/challenge', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secretKey: secretKey.trim(),
          deviceId,
        }),
      });
      const chData = await chRes.json();
      if (!chRes.ok) throw new Error(chData.error || 'Sign-in rejected.');

      const proof = await signInWithDeviceBiometric({
        challenge: chData.challenge,
        biometricType: chData.biometricType,
        webauthnCredId: chData.webauthnCredId,
        slotKey: normalizedSlot,
      });

      const vRes = await fetch('/api/auth/biometric-login/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          challengeId: chData.challengeId,
          deviceId,
          webauthnCredId: proof.webauthnCredId,
          signatureBase64Url: proof.signatureBase64Url,
        }),
      });
      const vData = await vRes.json();
      if (!vRes.ok) throw new Error(vData.error || 'Biometric sign-in failed.');
      onAuthenticated(vData as AuthSessionPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify biometrics.');
    } finally {
      setLoading(false);
    }
  };

  const needsBootstrap = Boolean(status?.needsAdminBootstrap);
  const resolvedDark =
    typeof darkMode === 'boolean'
      ? darkMode
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  return (
    <div className="relative min-h-screen overflow-hidden bg-slate-50 dark:bg-[#070b12] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
      <WelcomeTradingBg dark={resolvedDark} />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-50/40 via-slate-50/55 to-slate-50/85 dark:from-[#070b12]/35 dark:via-[#070b12]/45 dark:to-[#070b12]/80" />

      {stage === 'welcome' ? (
        <div className="relative z-10 w-full max-w-lg text-center space-y-6 welcome-rise px-2">
          <div className="mx-auto w-20 h-20 rounded-3xl p-1 bg-gradient-to-br from-emerald-400/60 via-sky-500/60 to-indigo-500/50 shadow-2xl shadow-sky-950/30">
            <img
              src="/pwa-192x192.png"
              alt="TradePro-Bot"
              className="w-full h-full rounded-[20px] object-cover"
            />
          </div>

          <div className="space-y-2.5">
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white drop-shadow-sm">
              Welcome to <span className="bg-gradient-to-r from-emerald-500 to-sky-500 bg-clip-text text-transparent">TradePro-Bot</span>
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
              Precision scalping, live EMA &amp; Bollinger analytics, and isolated MT5 execution across your private workspace.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
            <span className="rounded-md border border-emerald-500/30 bg-white/75 dark:bg-slate-900/65 backdrop-blur-sm px-2.5 py-1">
              EMA 9 · 21 · 50 Ribbon
            </span>
            <span className="rounded-md border border-sky-500/30 bg-white/75 dark:bg-slate-900/65 backdrop-blur-sm px-2.5 py-1">
              Bollinger Bands &amp; Volume
            </span>
            <span className="rounded-md border border-indigo-500/30 bg-white/75 dark:bg-slate-900/65 backdrop-blur-sm px-2.5 py-1">
              Live MT5 Broker Sync
            </span>
          </div>

          <div className="flex flex-col items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setStage('login')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-8 py-3.5 text-sm font-semibold shadow-xl shadow-slate-900/20 dark:shadow-sky-900/30 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
            >
              Enter Login
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="w-full max-w-xs">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      ) : (
      <div className="relative z-10 w-full max-w-md space-y-5 welcome-rise">
        <div className="text-center space-y-2">
          <button
            type="button"
            onClick={() => {
              setStage('welcome');
              setError(null);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors mb-1 cursor-pointer"
          >
            <ArrowLeft className="w-3 h-3" />
            Back to Welcome
          </button>
          <img
            src="/pwa-192x192.png"
            alt="TradePro-Bot"
            className="w-14 h-14 mx-auto rounded-2xl shadow-md"
          />
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            TradePro-Bot
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Secure access to your trading terminal
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white/92 dark:bg-[#0f141f]/90 backdrop-blur-md shadow-2xl overflow-hidden">
          {!needsBootstrap && (
            <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setTab('passcode');
                  setError(null);
                }}
                className={`py-3 px-2 flex items-center justify-center gap-1 transition-colors ${
                  tab === 'passcode'
                    ? 'text-sky-600 dark:text-sky-400 border-b-2 border-sky-600 dark:border-sky-400 bg-sky-50/50 dark:bg-sky-950/20'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Passcode
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('biometric_login');
                  setError(null);
                }}
                className={`py-3 px-2 flex items-center justify-center gap-1 transition-colors ${
                  tab === 'biometric_login'
                    ? 'text-sky-600 dark:text-sky-400 border-b-2 border-sky-600 dark:border-sky-400 bg-sky-50/50 dark:bg-sky-950/20'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Fingerprint className="w-3.5 h-3.5" />
                Biometric
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register_key');
                  setError(null);
                }}
                className={`py-3 px-2 flex items-center justify-center gap-1 transition-colors ${
                  tab === 'register_key'
                    ? 'text-sky-600 dark:text-sky-400 border-b-2 border-sky-600 dark:border-sky-400 bg-sky-50/50 dark:bg-sky-950/20'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Register Key
              </button>
            </div>
          )}

          <div className="p-5 space-y-4">
            {needsBootstrap ? (
              <form onSubmit={handleBootstrapAdmin} className="space-y-3.5">
                <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 p-3 text-xs text-sky-900 dark:text-sky-200">
                  <strong>First-Run Admin Setup:</strong> Set your Admin passcode once. Afterwards, entering it routes straight to the Admin Panel, while user passcodes route to the User Panel.
                </div>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Admin Display Name</span>
                  <input
                    type="text"
                    placeholder="e.g. Desk Admin"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Admin Passcode (min 6 chars)</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Confirm Admin Passcode</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminPasswordConfirm}
                    onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white py-2.5 text-xs font-semibold transition-colors"
                >
                  {loading ? 'Setting up Admin...' : 'Save Admin Passcode & Open Admin Panel'}
                </button>
              </form>
            ) : tab === 'passcode' ? (
              <form onSubmit={handlePasscodeLogin} className="space-y-3.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Enter passcode to access services.
                </p>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Passcode</span>
                  <input
                    type="password"
                    required
                    autoFocus
                    placeholder="Enter passcode"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 font-mono tracking-wider text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white py-2.5 text-xs font-semibold transition-colors"
                >
                  <Lock className="w-3.5 h-3.5" />
                  {loading ? 'Verifying Passcode...' : 'Sign In'}
                </button>
              </form>
            ) : tab === 'biometric_login' ? (
              <form onSubmit={handleBiometricLogin} className="space-y-3.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Enter your secret key and verify with the biometric bound to this device.
                </p>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Your Secret Key</span>
                  <input
                    type="text"
                    required
                    placeholder="VD-XXXX-XXXX-XXXX"
                    value={secretKey}
                    onChange={(e) => setSecretKey(e.target.value.toUpperCase())}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tracking-wider text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Smartphone className="w-3.5 h-3.5" />
                    {deviceLabel}
                  </span>
                  <span>{bioReady ? 'Biometric Ready' : 'Device Passkey Ready'}</span>
                </div>
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-2.5 text-xs font-semibold transition-colors"
                >
                  <Fingerprint className="w-4 h-4" />
                  {loading ? 'Verifying...' : 'Unlock with Biometric'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterWithKey} className="space-y-3.5">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Paste the secret key generated by your admin. It will permanently bind to your biometric on <strong>this single device</strong>.
                </p>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Display Name</span>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Alex K."
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                <label className="block text-xs">
                  <span className="text-slate-600 dark:text-slate-400 block mb-1">Admin-Issued Secret Key</span>
                  <input
                    type="text"
                    required
                    placeholder="VD-XXXX-XXXX-XXXX"
                    value={secretKey}
                    onChange={(e) => setSecretKey(e.target.value.toUpperCase())}
                    className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono tracking-wider text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </label>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2">
                  <span className="inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    Locks to: {deviceLabel}
                  </span>
                  <span>1 Device Max</span>
                </div>
                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white py-2.5 text-xs font-semibold transition-colors"
                >
                  <Fingerprint className="w-4 h-4" />
                  {loading ? 'Binding Biometric...' : 'Bind Biometric & Register Device'}
                </button>
              </form>
            )}
          </div>
        </div>

        <PWAInstallButton />
      </div>
      )}
    </div>
  );
}
