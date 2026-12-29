import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  BROKER_CATEGORIES,
  BROKER_MAP,
  MT5_BROKERS,
  getBrokerServers,
  type BrokerCategory,
  type BrokerProfile,
} from '../lib/brokers';
import { generateMql5BridgeScript } from '../lib/mt5Template';
import { formatAgo, formatTime, formatUsd } from '../lib/format';
import { BrokerLogo } from './BrokerLogo';
import type { BotSnapshot, ExecutionMode } from '../types/trading';

interface Mt5BridgeViewProps {
  snapshot: BotSnapshot;
  onChangeMode: (mode: ExecutionMode) => Promise<void>;
  apiFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  userName: string;
  isAdmin: boolean;
  onOpenAdminPanel?: () => void;
}

const BROKERS_PER_PAGE = 9;

export function Mt5BridgeView({
  snapshot,
  onChangeMode,
  apiFetch,
  userName,
  isAdmin,
  onOpenAdminPanel,
}: Mt5BridgeViewProps) {
  const [token, setToken] = useState<string>('');
  const [tokenMeta, setTokenMeta] = useState<{
    tokenLength: number;
    tokenSource: 'env' | 'generated' | 'rotated' | 'custom';
    tokenAvailable: boolean;
    rotationGraceUntil: number | null;
  } | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [customTokenInput, setCustomTokenInput] = useState('');
  const [showCustomTokenForm, setShowCustomTokenForm] = useState(false);
  const [savingCustomToken, setSavingCustomToken] = useState(false);
  const [tokenNote, setTokenNote] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  // Compact Broker Picker modal state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [brokerSearch, setBrokerSearch] = useState('');
  const [brokerCategory, setBrokerCategory] = useState<BrokerCategory>('All');
  const [brokerPage, setBrokerPage] = useState(0);
  const [customName, setCustomName] = useState('');
  const [customServer, setCustomServer] = useState('');
  const [customSuffix, setCustomSuffix] = useState(snapshot.mt5.symbolSuffix || '');
  const [savingBroker, setSavingBroker] = useState(false);
  const [brokerSavedNote, setBrokerSavedNote] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  // Private per-user MT5 account login & broker server binding (never stores passwords)
  const [accountLoginInput, setAccountLoginInput] = useState(snapshot.mt5.expectedAccountLogin || '');
  const [brokerServerInput, setBrokerServerInput] = useState(
    snapshot.mt5.expectedBrokerServer || snapshot.mt5.brokerServer || snapshot.mt5.selectedBrokerServer || ''
  );
  const [useCustomServer, setUseCustomServer] = useState(false);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accountNote, setAccountNote] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  // User-to-Admin bridge setup request state
  const [setupNoteInput, setSetupNoteInput] = useState('');
  const [sendingSetup, setSendingSetup] = useState(false);
  const [setupBanner, setSetupBanner] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const { mt5 } = snapshot;
  const endpointUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const selectedProfile = BROKER_MAP[mt5.selectedBrokerId];
  const availableServers = useMemo(() => getBrokerServers(mt5.selectedBrokerId), [mt5.selectedBrokerId]);

  useEffect(() => {
    if (availableServers.length === 0) {
      setUseCustomServer(true);
    } else if (brokerServerInput && !availableServers.includes(brokerServerInput)) {
      setUseCustomServer(true);
    } else {
      setUseCustomServer(false);
    }
  }, [availableServers, brokerServerInput]);

  const mql5Source = useMemo(
    () =>
      generateMql5BridgeScript(endpointUrl, {
        brokerName: mt5.selectedBrokerName,
        brokerServer: mt5.selectedBrokerServer,
        symbolSuffix: mt5.symbolSuffix,
      }),
    [endpointUrl, mt5.selectedBrokerName, mt5.selectedBrokerServer, mt5.symbolSuffix]
  );

  useEffect(() => {
    if (!isAdmin) return;
    apiFetch('/api/mt5/token')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setToken(typeof d.token === 'string' ? d.token : '');
        if (typeof d.tokenLength === 'number') {
          setTokenMeta({
            tokenLength: d.tokenLength,
            tokenSource: d.tokenSource || 'generated',
            tokenAvailable: Boolean(d.tokenAvailable ?? d.token),
            rotationGraceUntil: typeof d.rotationGraceUntil === 'number' ? d.rotationGraceUntil : null,
          });
        }
      })
      .catch(() => {});
  }, [apiFetch, isAdmin]);

  useEffect(() => {
    setCustomSuffix(mt5.symbolSuffix || '');
    if (mt5.selectedBrokerId === 'custom_mt5') {
      setCustomName(mt5.selectedBrokerName === 'Not Configured' ? '' : mt5.selectedBrokerName);
      setCustomServer(mt5.selectedBrokerServer);
    }
  }, [mt5.selectedBrokerId, mt5.selectedBrokerName, mt5.selectedBrokerServer, mt5.symbolSuffix]);

  useEffect(() => {
    setAccountLoginInput(mt5.expectedAccountLogin || '');
  }, [mt5.expectedAccountLogin]);

  useEffect(() => {
    if (mt5.expectedBrokerServer) {
      setBrokerServerInput(mt5.expectedBrokerServer);
    } else if (mt5.selectedBrokerServer) {
      setBrokerServerInput((prev) => prev || mt5.selectedBrokerServer);
    }
  }, [mt5.expectedBrokerServer, mt5.selectedBrokerServer]);

  useEffect(() => {
    setBrokerPage(0);
  }, [brokerSearch, brokerCategory]);

  const filteredBrokers = useMemo(() => {
    const q = brokerSearch.trim().toLowerCase();
    return MT5_BROKERS.filter((b) => {
      if (brokerCategory !== 'All' && b.category !== brokerCategory) return false;
      if (
        q &&
        !b.name.toLowerCase().includes(q) &&
        !b.region.toLowerCase().includes(q) &&
        !b.assetCoverage.toLowerCase().includes(q) &&
        !b.sampleServer.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [brokerSearch, brokerCategory]);

  const totalPages = Math.max(1, Math.ceil(filteredBrokers.length / BROKERS_PER_PAGE));
  const pagedBrokers = filteredBrokers.slice(
    brokerPage * BROKERS_PER_PAGE,
    brokerPage * BROKERS_PER_PAGE + BROKERS_PER_PAGE
  );

  const copyText = (value: string, key: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleDownloadMq5 = () => {
    const blob = new Blob([mql5Source], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'VortexDesk_Bridge.mq5';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCopiedKey('dl');
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleRotate = async () => {
    setRotating(true);
    setTokenNote(null);
    try {
      const res = await apiFetch('/api/mt5/rotate-token', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setTokenNote({ text: data.error || 'Could not rotate token.', tone: 'err' });
        return;
      }
      if (typeof data.token === 'string') setToken(data.token);
      setTokenMeta({
        tokenLength: typeof data.tokenLength === 'number' ? data.tokenLength : data.token?.length ?? 40,
        tokenSource: data.tokenSource || 'rotated',
        tokenAvailable: true,
        rotationGraceUntil: typeof data.rotationGraceUntil === 'number' ? data.rotationGraceUntil : null,
      });
      setShowToken(true);
      setTokenNote({ text: 'Generated a new private token. Copy it into your EA InpBridgeToken.', tone: 'ok' });
    } finally {
      setRotating(false);
    }
  };

  const handleSaveCustomToken = async () => {
    const val = customTokenInput.trim();
    if (val.length < 12) {
      setTokenNote({ text: 'Token must be at least 12 characters.', tone: 'err' });
      return;
    }
    setSavingCustomToken(true);
    setTokenNote(null);
    try {
      const res = await apiFetch('/api/mt5/custom-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: val }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTokenNote({ text: data.error || 'Could not save custom token.', tone: 'err' });
        return;
      }
      setToken(data.token || val);
      setTokenMeta({
        tokenLength: data.tokenLength || val.length,
        tokenSource: 'custom',
        tokenAvailable: true,
        rotationGraceUntil: typeof data.rotationGraceUntil === 'number' ? data.rotationGraceUntil : null,
      });
      setCustomTokenInput('');
      setShowCustomTokenForm(false);
      setShowToken(false);
      setTokenNote({ text: 'Your personal X-MT5-Token is saved and hashed privately.', tone: 'ok' });
    } finally {
      setSavingCustomToken(false);
    }
  };

  const handleSelectBroker = async (broker: BrokerProfile) => {
    setSavingBroker(true);
    setBrokerSavedNote(null);
    try {
      const res = await apiFetch('/api/mt5/broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId: broker.id,
          customName: broker.id === 'custom_mt5' ? customName || 'Custom MT5 Broker' : undefined,
          customServer: broker.id === 'custom_mt5' ? customServer || '' : broker.sampleServer,
          symbolSuffix: broker.id === 'custom_mt5' ? customSuffix : broker.symbolSuffix,
        }),
      });
      if (res.ok) {
        setBrokerServerInput(broker.id === 'custom_mt5' ? customServer : broker.sampleServer);
        setBrokerSavedNote(`Selected ${broker.name}${broker.id === 'custom_mt5' ? '' : ` (${broker.sampleServer})`}`);
        setPickerOpen(false);
        setTimeout(() => setBrokerSavedNote(null), 2600);
      } else {
        const errData = await res.json().catch(() => ({}));
        setBrokerSavedNote(errData?.error || 'Could not save broker selection. Please try again.');
      }
    } catch {
      setBrokerSavedNote('Network error while saving broker selection.');
    } finally {
      setSavingBroker(false);
    }
  };

  const handleSaveBrokerOverrides = async () => {
    setSavingBroker(true);
    setBrokerSavedNote(null);
    try {
      const res = await apiFetch('/api/mt5/broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId: mt5.selectedBrokerId || 'custom_mt5',
          customName: (mt5.selectedBrokerId || 'custom_mt5') === 'custom_mt5' ? customName || undefined : undefined,
          customServer: brokerServerInput.trim() || customServer || mt5.selectedBrokerServer,
          symbolSuffix: customSuffix,
        }),
      });
      if (res.ok) {
        setBrokerSavedNote('Broker server & suffix saved.');
        setTimeout(() => setBrokerSavedNote(null), 2600);
      }
    } finally {
      setSavingBroker(false);
    }
  };

  const handleSaveAccountAccess = async (clear = false) => {
    setSavingAccount(true);
    setAccountNote(null);
    try {
      const res = await apiFetch('/api/mt5/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          clear
            ? { login: '', server: '' }
            : { login: accountLoginInput.trim(), server: brokerServerInput.trim() }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setAccountNote({ text: data.error || 'Could not update account link.', tone: 'err' });
        return;
      }
      if (clear) {
        setAccountLoginInput('');
        setBrokerServerInput('');
        setAccountNote({ text: 'Private account link cleared. Enter new details anytime.', tone: 'ok' });
      } else {
        setAccountNote({
          text: `Saved your private MT5 link (${data.mt5.expectedAccountLogin || 'Any login'} / ${data.mt5.expectedBrokerServer || 'Any server'}). Waiting for your EA heartbeat.`,
          tone: 'ok',
        });
      }
      setTimeout(() => setAccountNote(null), 4500);
    } catch {
      setAccountNote({ text: 'Network error while saving MT5 account details.', tone: 'err' });
    } finally {
      setSavingAccount(false);
    }
  };

  const handleSendSetupToAdmin = async () => {
    setSendingSetup(true);
    setSetupBanner(null);
    try {
      // Persist latest broker server/suffix/login first so admin receives up-to-date details
      if (brokerServerInput.trim() || accountLoginInput.trim()) {
        await apiFetch('/api/mt5/broker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            brokerId: mt5.selectedBrokerId || 'custom_mt5',
            customName: (mt5.selectedBrokerId || 'custom_mt5') === 'custom_mt5' ? customName || undefined : undefined,
            customServer: brokerServerInput.trim() || customServer || mt5.selectedBrokerServer,
            symbolSuffix: customSuffix,
          }),
        });
        await apiFetch('/api/mt5/account', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            login: accountLoginInput.trim(),
            server: brokerServerInput.trim(),
          }),
        });
      }

      const res = await apiFetch('/api/mt5/request-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: setupNoteInput.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSetupBanner({ text: data.error || 'Could not send request to admin.', tone: 'err' });
        return;
      }
      setSetupNoteInput('');
      setSetupBanner({
        text: 'Your broker, server, and MT5 login details were sent to the Admin Panel for bridge configuration.',
        tone: 'ok',
      });
    } catch {
      setSetupBanner({ text: 'Network error while sending bridge request.', tone: 'err' });
    } finally {
      setSendingSetup(false);
    }
  };

  const isLegacyEa = mt5.connected && mt5.eaVersion !== '2.50';
  const missingQuoteSync = mt5.connected && (mt5.quotesSyncedCount ?? 0) === 0;

  return (
    <div className="space-y-5">
      {/* Header & Mode Switch (available to every user in their private workspace) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            MetaTrader 5 (MT5) Bridge
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Private to <strong className="font-semibold text-slate-700 dark:text-slate-200">{userName}</strong> — choose your broker, server, and MT5 login ID.{' '}
            {isAdmin
              ? 'Manage bridge credentials for yourself and users below or in the Admin Panel.'
              : 'Send your details to the Admin to configure your live bridge credentials securely.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80">
          <button
            onClick={() => onChangeMode('paper')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              mt5.mode === 'paper'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Paper Sandbox
          </button>
          <button
            onClick={() => onChangeMode('mt5_live')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              mt5.mode === 'mt5_live'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            MT5 Live Only
          </button>
        </div>
      </div>

      {/* Connected / Active Account Banner (matches Photo 2) */}
      <div
        className={`rounded-3xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
          mt5.connected
            ? 'bg-[#e8f4ec] border-[#c8e4d1] dark:bg-emerald-950/35 dark:border-emerald-900/60'
            : 'bg-white border-[#e3dfd7] dark:bg-[#0f141f] dark:border-slate-800'
        }`}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <BrokerLogo brokerId={mt5.selectedBrokerId} name={mt5.selectedBrokerName} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {mt5.connected ? 'MT5 Connected' : 'Bridge Ready'} ·{' '}
                {mt5.selectedBrokerName === 'Not Configured' ? 'Select a Broker' : mt5.selectedBrokerName}
              </span>
              {mt5.connected && (
                <span className="text-xs font-semibold text-[#15803d] dark:text-emerald-400">
                  Linked
                </span>
              )}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 truncate mt-0.5">
              {userName}
              {mt5.accountLogin || mt5.expectedAccountLogin ? ` · #${mt5.accountLogin || mt5.expectedAccountLogin}` : ''}
              {mt5.brokerServer || mt5.selectedBrokerServer ? ` · ${mt5.brokerServer || mt5.selectedBrokerServer}` : ''}
              {mt5.accountEquity !== null ? ` · ${formatUsd(mt5.accountEquity)}` : ''}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="px-3.5 py-2 rounded-xl border border-[#d6d1c7] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-[#f7f5f1] dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
        >
          Browse All ({MT5_BROKERS.length - 1}+)
        </button>
      </div>

      {/* 01 Select Broker Inline Card (matches Photo 2) */}
      <div className="rounded-3xl border border-[#e3dfd7] dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4 sm:p-5 shadow-sm space-y-4 overflow-hidden min-w-0">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#f2f0ec] dark:bg-slate-800 text-[11px] font-bold font-mono text-slate-700 dark:text-slate-200 shrink-0">
              01
            </span>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Select Broker
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Pick a featured liquidity broker or search {MT5_BROKERS.length - 1}+ MT5 brokers worldwide.
          </p>
        </div>

        {/* 6 Featured Liquidity Brokers Row (Exness, JustMarkets, IC Markets, XM, Pepperstone, FBS) */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 sm:gap-2.5 min-w-0">
          {['exness', 'justmarkets', 'ic_markets', 'xm', 'pepperstone', 'fbs']
            .map((id) => BROKER_MAP[id])
            .filter(Boolean)
            .map((broker) => {
              const selected = mt5.selectedBrokerId === broker.id;
              return (
                <button
                  key={broker.id}
                  type="button"
                  disabled={savingBroker}
                  onClick={() => handleSelectBroker(broker)}
                  className={`relative min-w-0 w-full flex flex-col items-center justify-center gap-2 rounded-2xl border py-3 px-1.5 sm:px-2 transition-all ${
                    selected
                      ? 'border-slate-900 bg-white dark:border-emerald-500 dark:bg-slate-800/80 shadow-sm ring-1 ring-slate-900/10 dark:ring-emerald-500/20'
                      : 'border-[#e6e2da] dark:border-slate-800 bg-[#f9f8f5] dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                  <BrokerLogo brokerId={broker.id} name={broker.name} size="md" />
                  <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate max-w-full">
                    {broker.name.replace(' Markets', ' Mkts').replace('Pepperstone', 'Pepperst.')}
                  </span>
                </button>
              );
            })}
        </div>

        {/* Selected Broker Banner */}
        <div className="rounded-2xl border border-[#e6e2da] dark:border-slate-800 bg-[#f9f8f5] dark:bg-slate-900/60 px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <BrokerLogo brokerId={mt5.selectedBrokerId} name={mt5.selectedBrokerName} size="md" />
            <div className="min-w-0">
              <div className="text-[10px] font-semibold tracking-wider text-slate-500 dark:text-slate-400">
                Selected Broker
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {mt5.selectedBrokerName === 'Not Configured' ? 'None selected — tap a broker above' : mt5.selectedBrokerName}
              </div>
              {mt5.selectedBrokerName !== 'Not Configured' && (mt5.selectedBrokerServer || mt5.brokerServer) && (
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {mt5.brokerServer || mt5.selectedBrokerServer}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setBrokerSearch('');
              setPickerOpen(true);
            }}
            className="shrink-0 whitespace-nowrap text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white px-3 py-1.5 rounded-xl border border-[#ded9cf] dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
          >
            Browse All
          </button>
        </div>

        {/* Search Broker Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search broker (Exness, IC Markets, XM, FTMO...)"
            value={brokerSearch}
            onChange={(e) => setBrokerSearch(e.target.value)}
            className="w-full rounded-2xl border border-[#e0dbd2] dark:border-slate-700 bg-[#f9f8f5] dark:bg-slate-900 pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 dark:focus:ring-emerald-500/40"
          />
        </div>

        {/* 2-Column Scrollable Broker Grid (matches Photo 2) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[250px] overflow-y-auto pr-1 min-w-0">
          {filteredBrokers.slice(0, 24).map((broker) => {
            const active = mt5.selectedBrokerId === broker.id;
            return (
              <button
                key={broker.id}
                type="button"
                disabled={savingBroker}
                onClick={() => handleSelectBroker(broker)}
                className={`min-w-0 w-full flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all ${
                  active
                    ? 'border-slate-900 dark:border-emerald-500 bg-[#f4f2ee] dark:bg-slate-800'
                    : 'border-[#e8e4dc] dark:border-slate-800 bg-white dark:bg-slate-900/40 hover:bg-[#f9f8f5] dark:hover:bg-slate-800/60'
                }`}
              >
                <BrokerLogo brokerId={broker.id} name={broker.name} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {broker.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {broker.sampleServer}
                  </div>
                </div>
                {active && <Check className="w-4 h-4 text-[#15803d] dark:text-emerald-400 shrink-0" />}
              </button>
            );
          })}
          {filteredBrokers.length === 0 && (
            <div className="sm:col-span-2 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No broker matched &ldquo;{brokerSearch}&rdquo;. Use &ldquo;Browse All&rdquo; to configure a custom server.
            </div>
          )}
        </div>

        {brokerSavedNote && (
          <div className={`rounded-xl border px-3 py-2 text-xs ${
            brokerSavedNote.toLowerCase().includes('error') || brokerSavedNote.toLowerCase().includes('could not')
              ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
          }`}>
            {brokerSavedNote}
          </div>
        )}
      </div>

      {/* EA v2.50 / Live Broker Quote Sync Warning Banner */}
      {(isLegacyEa || missingQuoteSync) && (
        <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/35 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
            <p className="font-semibold">
              {isLegacyEa
                ? `Connected MT5 EA is outdated (${mt5.eaVersion ? `v${mt5.eaVersion}` : 'legacy pre-v2.60'})`
                : 'Live broker quotes are not synced yet'}
            </p>
            <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
              {isLegacyEa
                ? 'Older EA builds did not sync live open positions or enforce your Max Open Trades cap inside MT5. Ask your Admin to compile and attach VortexDesk_Bridge.mq5 v2.60 in MetaEditor 5 (F7).'
                : 'Your EA connected without sending live Market Watch quotes yet. Keep your target symbols visible in Market Watch and make sure VortexDesk_Bridge.mq5 v2.60 is attached.'}
            </p>
          </div>
        </div>
      )}

      {/* Private MT5 Account Access (editable by every signed-in user) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              Your MT5 Account Access (Login &amp; Broker Server)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Enter your own MT5 login ID and broker server to link this private workspace to your terminal. No password is ever requested, embedded, or stored.
            </p>
          </div>
          <span
            className={`text-xs font-semibold whitespace-nowrap ${
              mt5.accountMatched === true
                ? 'text-emerald-600 dark:text-emerald-400'
                : mt5.accountMatched === false
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {mt5.accountMatched === true
              ? 'Account Verified'
              : mt5.accountMatched === false
                ? 'Account Mismatch'
                : mt5.expectedAccountLogin || mt5.expectedBrokerServer
                  ? 'Saved · Waiting for EA'
                  : 'Not Linked'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end text-xs">
          <label className="md:col-span-4 block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">MT5 Account Login ID</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="Enter your MT5 login ID"
              value={accountLoginInput}
              onChange={(e) => setAccountLoginInput(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          <label className="md:col-span-4 block">
            <span className="text-slate-500 dark:text-slate-400 flex items-center justify-between mb-1">
              <span>Broker Server</span>
              {availableServers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUseCustomServer((v) => !v)}
                  className="text-[10px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {useCustomServer ? 'Pick from list' : 'Custom server'}
                </button>
              )}
            </span>
            {availableServers.length > 0 && !useCustomServer ? (
              <select
                value={availableServers.includes(brokerServerInput) ? brokerServerInput : availableServers[0]}
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setUseCustomServer(true);
                  } else {
                    setBrokerServerInput(e.target.value);
                  }
                }}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {availableServers.map((srv) => (
                  <option key={srv} value={srv}>
                    {srv}
                  </option>
                ))}
                <option value="__custom__">Other / Custom server...</option>
              </select>
            ) : (
              <input
                type="text"
                placeholder="Enter your broker server"
                value={brokerServerInput}
                onChange={(e) => setBrokerServerInput(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            )}
          </label>

          <label className="md:col-span-2 block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">Symbol Suffix</span>
            <input
              type="text"
              placeholder="Optional"
              value={customSuffix}
              onChange={(e) => setCustomSuffix(e.target.value)}
              className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          <div className="md:col-span-2 flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await handleSaveBrokerOverrides();
                await handleSaveAccountAccess(false);
              }}
              disabled={savingAccount || (!accountLoginInput.trim() && !brokerServerInput.trim())}
              className="flex-1 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 text-white px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {savingAccount ? 'Saving...' : 'Save Link'}
            </button>
            {(mt5.expectedAccountLogin || mt5.expectedBrokerServer) && (
              <button
                type="button"
                onClick={() => handleSaveAccountAccess(true)}
                disabled={savingAccount}
                className="rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {mt5.connected && mt5.accountLogin && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              Connected EA:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">{mt5.accountLogin}</strong> on{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">{mt5.brokerServer || 'Unknown'}</strong>
            </span>
            {mt5.accountLogin !== accountLoginInput && (
              <button
                type="button"
                onClick={() => {
                  setAccountLoginInput(mt5.accountLogin || '');
                  if (mt5.brokerServer) setBrokerServerInput(mt5.brokerServer);
                }}
                className="font-medium text-sky-600 dark:text-sky-400 hover:underline"
              >
                Use connected account
              </button>
            )}
          </div>
        )}

        {mt5.accountMismatchMessage && (
          <div className="rounded border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {mt5.accountMismatchMessage}
          </div>
        )}

        {accountNote && (
          <div
            className={`rounded border px-3 py-2 text-xs ${
              accountNote.tone === 'ok'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
            }`}
          >
            {accountNote.text}
          </div>
        )}
      </div>

      {/* User Setup Request Card (non-admin) OR Admin Bridge Credentials & EA Download */}
      {!isAdmin ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Send className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                Send Bridge Credentials to Admin for Configuration
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
                For security, bridge tokens and Expert Advisor files are configured by your administrator. Select your broker, server, and MT5 login ID above, then send your setup request to the Admin Panel.
              </p>
            </div>
            <span
              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                mt5.setupStatus === 'configured'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : mt5.setupStatus === 'pending'
                    ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {mt5.setupStatus === 'configured'
                ? 'Configured by Admin'
                : mt5.setupStatus === 'pending'
                  ? 'Pending Admin Setup'
                  : 'Not Sent Yet'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs rounded-md border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-3">
            <div>
              <div className="text-[10px] uppercase tracking-wide text-slate-400">Broker</div>
              <div className="font-semibold text-slate-900 dark:text-white truncate">{mt5.selectedBrokerName}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wide text-slate-400">Server</div>
              <div className="font-mono text-slate-800 dark:text-slate-200 truncate">
                {brokerServerInput || mt5.selectedBrokerServer || 'Not set'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wide text-slate-400">MT5 Login</div>
              <div className="font-mono text-slate-800 dark:text-slate-200 truncate">
                {accountLoginInput || mt5.expectedAccountLogin || 'Not set'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wide text-slate-400">Synced Quotes</div>
              <div className="font-mono text-slate-800 dark:text-slate-200">
                {mt5.connected ? `${mt5.quotesSyncedCount ?? 0} symbols` : 'Offline'}
              </div>
            </div>
          </div>

          {mt5.adminSetupNote && (
            <div className="rounded border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-xs text-sky-900 dark:text-sky-200">
              <strong className="font-semibold">Admin note:</strong> {mt5.adminSetupNote}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end text-xs">
            <label className="flex-1 block">
              <span className="text-slate-500 dark:text-slate-400 block mb-1">Optional note for Admin (e.g. account type, VPS preference)</span>
              <input
                type="text"
                placeholder="Example: Standard Live account, attach to EURUSD & XAUUSD"
                value={setupNoteInput}
                onChange={(e) => setSetupNoteInput(e.target.value)}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
            <button
              type="button"
              onClick={handleSendSetupToAdmin}
              disabled={sendingSetup}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-50 text-white px-4 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingSetup
                ? 'Sending...'
                : mt5.setupStatus === 'pending'
                  ? 'Resend Updated Details'
                  : 'Send to Admin for Configuration'}
            </button>
          </div>

          {setupBanner && (
            <div
              className={`rounded border px-3 py-2 text-xs ${
                setupBanner.tone === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {setupBanner.text}
            </div>
          )}
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Admin Bridge Credentials (Your Workspace)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Only administrators can view or edit raw <span className="font-mono">X-MT5-Token</span> values. Use the Admin Panel to configure requests submitted by traders.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenAdminPanel && (
                <button
                  type="button"
                  onClick={onOpenAdminPanel}
                  className="rounded border border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 whitespace-nowrap"
                >
                  User Requests
                </button>
              )}
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            </div>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">
                Server URL (add to MT5 Allowed WebRequest URLs)
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={endpointUrl}
                  className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-800 dark:text-slate-200"
                />
                <button
                  onClick={() => copyText(endpointUrl, 'url')}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'url' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-500 dark:text-slate-400">
                  Your Personal X-MT5-Token (paste into EA InpBridgeToken)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomTokenForm((v) => !v);
                    setTokenNote(null);
                  }}
                  className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                >
                  {showCustomTokenForm ? 'Cancel' : 'Enter Custom Token'}
                </button>
              </div>

              {showCustomTokenForm ? (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Paste your own token (min 12 chars)"
                    value={customTokenInput}
                    onChange={(e) => setCustomTokenInput(e.target.value)}
                    className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCustomToken}
                    disabled={savingCustomToken || customTokenInput.trim().length < 12}
                    className="rounded bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-2 font-semibold whitespace-nowrap"
                  >
                    {savingCustomToken ? 'Saving...' : 'Save Token'}
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    type={showToken && token ? 'text' : 'password'}
                    value={token || mt5.tokenHint}
                    className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-800 dark:text-slate-200"
                  />
                  {token && (
                    <>
                      <button
                        onClick={() => setShowToken((v) => !v)}
                        className="rounded border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {showToken ? 'Hide' : 'Reveal'}
                      </button>
                      <button
                        onClick={() => copyText(token, 'tok')}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        {copiedKey === 'tok' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'tok' ? 'Copied' : 'Copy'}
                      </button>
                    </>
                  )}
                </div>
              )}

              {(() => {
                const activeLen = tokenMeta?.tokenLength ?? mt5.tokenLength;
                const activeSource = tokenMeta?.tokenSource ?? mt5.tokenSource;
                const graceUntil = tokenMeta?.rotationGraceUntil ?? mt5.rotationGraceUntil;
                const graceRemainingMin =
                  graceUntil && graceUntil > Date.now()
                    ? Math.max(1, Math.ceil((graceUntil - Date.now()) / 60000))
                    : 0;
                const sourceLabel =
                  activeSource === 'custom'
                    ? 'custom user token'
                    : activeSource === 'rotated'
                      ? 'rotated token'
                      : 'auto-generated';
                return (
                  <div className="mt-2 space-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-mono text-slate-700 dark:text-slate-300">{activeLen} chars</span>
                      <span>·</span>
                      <span>Source: <strong className="font-medium text-slate-700 dark:text-slate-300">{sourceLabel}</strong></span>
                      <span>·</span>
                      <span>Stored hashed (never plaintext)</span>
                    </div>
                    {!token && tokenMeta && !tokenMeta.tokenAvailable && (
                      <div className="rounded border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 px-2.5 py-1.5 text-sky-800 dark:text-sky-300">
                        Your saved token stays active for your EA. Because tokens are never stored in plaintext, click <strong>Rotate Token</strong> to reveal a new one (your old token stays accepted for 10 min) or use <strong>Enter Custom Token</strong>.
                      </div>
                    )}
                    {graceRemainingMin > 0 && (
                      <div className="rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">
                        Grace window active: your previous token remains valid for ~{graceRemainingMin} min while you update MT5 charts.
                      </div>
                    )}
                  </div>
                );
              })()}

              {tokenNote && (
                <div
                  className={`mt-2 rounded border px-2.5 py-1.5 text-[11px] ${
                    tokenNote.tone === 'ok'
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {tokenNote.text}
                </div>
              )}
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleDownloadMq5}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copiedKey === 'dl' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              {copiedKey === 'dl' ? 'Downloaded .mq5' : 'Download VortexDesk_Bridge.mq5'}
            </button>
            <button
              type="button"
              onClick={() => copyText(mql5Source, 'mq5')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              {copiedKey === 'mq5' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedKey === 'mq5' ? 'Code Copied' : 'Copy MQL5 Code'}
            </button>
            <button
              type="button"
              onClick={() => setShowSource((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              {showSource ? 'Hide Source' : 'Preview .mq5'}
            </button>
            <button
              type="button"
              onClick={handleRotate}
              disabled={rotating}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
              Rotate Token
            </button>
          </div>

          {showSource && (
            <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 p-3 overflow-x-auto max-h-64 overflow-y-auto">
              <pre className="text-[11px] font-mono leading-relaxed whitespace-pre">{mql5Source}</pre>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Quick Connection Checklist</h3>
          <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white">1. Compile EA v2.60:</strong> Save{' '}
              <span className="font-mono">VortexDesk_Bridge.mq5</span> v2.60 in <span className="font-mono">MQL5/Experts/</span> and press <strong>F7</strong>. Syncs real broker quotes, open positions, stops levels, and enforces your Max Open Trades limit inside MT5.
            </li>
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white">2. Allow App URL:</strong> In MT5{' '}
              <em>Tools → Options → Expert Advisors</em>, whitelist your app URL (no trailing slash).
            </li>
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white">3. Attach &amp; Sync:</strong> Paste the user's unique{' '}
              <span className="font-mono">X-MT5-Token</span> into <span className="font-mono">InpBridgeToken</span>, enable <strong>Algo Trading</strong>, and switch to{' '}
              <strong>MT5 Live Only</strong>.
            </li>
          </ol>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
            <span>
              EA: <strong className="font-mono">{mt5.connected ? `v${mt5.eaVersion || 'legacy'}` : 'Offline'}</strong>
              {' · '}Quotes: <strong className="font-mono">{mt5.quotesSyncedCount ?? 0}</strong>
            </span>
            <span className="font-mono">Rejected auth: {mt5.rejectedAttempts}</span>
          </div>

          {mt5.lastRejectedReason && (
            <div className="rounded border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-700 dark:text-rose-300">
              {mt5.lastRejectedReason}
            </div>
          )}

          {selectedProfile && mt5.selectedBrokerName !== 'Not Configured' && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Preset info: {selectedProfile.spreadProfile} · {selectedProfile.regulation}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Live EA Order Queue Table (scoped strictly to this user) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Your MT5 Command Queue</h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {mt5.pendingCommands} queued · {mt5.recentCommands.length} recent
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-left">
                <th className="px-4 py-2.5 font-medium">Time</th>
                <th className="px-3 py-2.5 font-medium">Command</th>
                <th className="px-3 py-2.5 font-medium">Symbol</th>
                <th className="px-3 py-2.5 font-medium">Side / Lots</th>
                <th className="px-3 py-2.5 font-medium text-right">SL / TP</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium text-right">Broker Reply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {mt5.recentCommands.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-7 text-center text-slate-500 dark:text-slate-400">
                    No MT5 bridge commands queued in your workspace yet.
                  </td>
                </tr>
              ) : (
                mt5.recentCommands.map((cmd) => (
                  <tr key={cmd.id}>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatTime(cmd.createdAt)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">{cmd.type}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{cmd.symbol}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {cmd.side ?? '—'} {cmd.lotSize ? `${cmd.lotSize.toFixed(2)}L` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {cmd.stopLoss ?? '—'} / {cmd.takeProfit ?? '—'}
                    </td>
                    <td className="px-3 py-2.5 capitalize font-medium text-slate-700 dark:text-slate-200">
                      {cmd.status}
                    </td>
                    <td className="px-4 py-2.5 text-right text-slate-500 dark:text-slate-400">
                      {cmd.brokerMessage || (cmd.mt5Ticket ? `#${cmd.mt5Ticket}` : 'Waiting')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact Paged Broker Picker Modal */}
      {pickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Choose Your MT5 Broker
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {filteredBrokers.length} brokers matching · Page {brokerPage + 1} of {totalPages}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close broker picker"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 border-b border-slate-100 dark:border-slate-800">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus
                  placeholder="Search brokers..."
                  value={brokerSearch}
                  onChange={(e) => setBrokerSearch(e.target.value)}
                  className="w-full rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8.5 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                {BROKER_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setBrokerCategory(cat)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                      brokerCategory === cat
                        ? 'bg-slate-900 text-white dark:bg-sky-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {pagedBrokers.map((broker) => {
                const active = mt5.selectedBrokerId === broker.id && mt5.selectedBrokerName !== 'Not Configured';
                return (
                  <button
                    key={broker.id}
                    type="button"
                    onClick={() => handleSelectBroker(broker)}
                    disabled={savingBroker}
                    className={`text-left rounded-lg border p-3 transition-colors flex items-center gap-2.5 ${
                      active
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900/40'
                    }`}
                  >
                    <BrokerLogo brokerId={broker.id} name={broker.name} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                          {broker.name}
                        </span>
                        {active && <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {broker.sampleServer}
                        {broker.symbolSuffix ? ` (${broker.symbolSuffix})` : ''}
                        {(() => {
                          const cnt = getBrokerServers(broker.id).length;
                          return cnt > 1 ? ` · ${cnt} servers` : '';
                        })()}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                Showing {pagedBrokers.length} of {filteredBrokers.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={brokerPage === 0}
                  onClick={() => setBrokerPage((p) => Math.max(0, p - 1))}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev
                </button>
                <button
                  type="button"
                  disabled={brokerPage >= totalPages - 1}
                  onClick={() => setBrokerPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
