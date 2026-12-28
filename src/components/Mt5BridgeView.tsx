import { useEffect, useMemo, useState } from 'react';
import { Building2, Check, Code2, Copy, Download, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import {
  BROKER_CATEGORIES,
  BROKER_MAP,
  MT5_BROKERS,
  type BrokerCategory,
  type BrokerProfile,
} from '../lib/brokers';
import { generateMql5BridgeScript } from '../lib/mt5Template';
import { formatAgo, formatTime, formatUsd } from '../lib/format';
import type { BotSnapshot, ExecutionMode } from '../types/trading';

interface Mt5BridgeViewProps {
  snapshot: BotSnapshot;
  onChangeMode: (mode: ExecutionMode) => Promise<void>;
}

export function Mt5BridgeView({ snapshot, onChangeMode }: Mt5BridgeViewProps) {
  const [token, setToken] = useState<string>('');
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

  // Broker directory state
  const [brokerSearch, setBrokerSearch] = useState('');
  const [brokerCategory, setBrokerCategory] = useState<BrokerCategory>('All');
  const [customName, setCustomName] = useState('');
  const [customServer, setCustomServer] = useState('');
  const [customSuffix, setCustomSuffix] = useState(snapshot.mt5.symbolSuffix || '');
  const [savingBroker, setSavingBroker] = useState(false);
  const [brokerSavedNote, setBrokerSavedNote] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);

  const { mt5 } = snapshot;
  const endpointUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const selectedProfile = BROKER_MAP[mt5.selectedBrokerId];

  const mql5Source = useMemo(
    () =>
      generateMql5BridgeScript(endpointUrl, {
        brokerName: mt5.selectedBrokerName,
        brokerServer: mt5.selectedBrokerServer,
        symbolSuffix: mt5.symbolSuffix,
      }),
    [endpointUrl, mt5.selectedBrokerName, mt5.selectedBrokerServer, mt5.symbolSuffix]
  );

  const handleDownloadMq5 = () => {
    // Client-side Blob download guarantees pure MQL5 source code and avoids iframe/proxy HTML interception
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

  useEffect(() => {
    fetch('/api/mt5/token')
      .then((r) => r.json())
      .then((d) => {
        if (typeof d.token === 'string') setToken(d.token);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setCustomSuffix(mt5.symbolSuffix || '');
    if (mt5.selectedBrokerId === 'custom_mt5') {
      setCustomName(mt5.selectedBrokerName);
      setCustomServer(mt5.selectedBrokerServer);
    }
  }, [mt5.selectedBrokerId, mt5.selectedBrokerName, mt5.selectedBrokerServer, mt5.symbolSuffix]);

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

  const copyText = (value: string, key: string) => {
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleRotate = async () => {
    setRotating(true);
    try {
      const res = await fetch('/api/mt5/rotate-token', { method: 'POST' });
      const data = await res.json();
      if (typeof data.token === 'string') setToken(data.token);
      setShowToken(true);
    } finally {
      setRotating(false);
    }
  };

  const handleSelectBroker = async (broker: BrokerProfile) => {
    setSavingBroker(true);
    setBrokerSavedNote(null);
    try {
      const res = await fetch('/api/mt5/broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId: broker.id,
          customName: broker.id === 'custom_mt5' ? customName || 'Custom MT5 Broker' : undefined,
          customServer: broker.id === 'custom_mt5' ? customServer || broker.sampleServer : broker.sampleServer,
          symbolSuffix: broker.id === 'custom_mt5' ? customSuffix : broker.symbolSuffix,
        }),
      });
      if (res.ok) {
        setBrokerSavedNote(`Selected ${broker.name} (${broker.sampleServer})`);
        setTimeout(() => setBrokerSavedNote(null), 2600);
      }
    } finally {
      setSavingBroker(false);
    }
  };

  const handleSaveBrokerOverrides = async () => {
    setSavingBroker(true);
    setBrokerSavedNote(null);
    try {
      const res = await fetch('/api/mt5/broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerId: mt5.selectedBrokerId,
          customName: mt5.selectedBrokerId === 'custom_mt5' ? customName : undefined,
          customServer: customServer || mt5.selectedBrokerServer,
          symbolSuffix: customSuffix,
        }),
      });
      if (res.ok) {
        setBrokerSavedNote('Broker server & symbol suffix saved to EA template.');
        setTimeout(() => setBrokerSavedNote(null), 2600);
      }
    } finally {
      setSavingBroker(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">MetaTrader 5 (MT5) Bridge &amp; Brokers</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select from {MT5_BROKERS.length - 1}+ global MT5 brokers or enter any custom MT5 trade server to route live orders.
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
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            MT5 Live Bridge
          </button>
        </div>
      </div>

      {/* Live Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Bridge Connection</div>
          <div
            className={`mt-1.5 text-base font-semibold ${
              mt5.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            {mt5.connected ? 'Connected' : 'Awaiting EA Heartbeat'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {mt5.lastHeartbeatAt ? `Last seen ${formatAgo(mt5.lastHeartbeatAt)}` : 'Run EA in MT5 to link'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Selected Broker</div>
          <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white truncate">
            {mt5.selectedBrokerName}
          </div>
          <div className="mt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
            {mt5.selectedBrokerServer}
            {mt5.symbolSuffix ? ` · suffix "${mt5.symbolSuffix}"` : ''}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">MT5 Equity &amp; Login</div>
          <div className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {mt5.accountEquity !== null ? formatUsd(mt5.accountEquity) : mt5.accountLogin ?? 'Not Linked'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {mt5.accountLeverage ? `Leverage ${mt5.accountLeverage}` : selectedProfile?.spreadProfile ?? 'Synced on heartbeat'}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">Order Queue &amp; Ping</div>
          <div className="mt-1.5 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-white">
            {mt5.pendingCommands} queued · {mt5.pingMs !== null ? `${mt5.pingMs} ms` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Mode: {mt5.mode === 'mt5_live' ? 'Live Execution Queue' : 'Paper Simulation'}
          </div>
        </div>
      </div>

      {/* Global MT5 Broker Directory */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              Global MT5 Broker Directory
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Choose your broker to auto-configure sample MT5 server and symbol suffix (e.g. <span className="font-mono">EURUSDm</span>, <span className="font-mono">EURUSD.r</span>) in your downloadable EA script.
            </p>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search broker, server, region..."
              value={brokerSearch}
              onChange={(e) => setBrokerSearch(e.target.value)}
              className="w-64 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 overflow-x-auto">
          {BROKER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setBrokerCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                brokerCategory === cat
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {brokerSavedNote && (
          <div className="rounded border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            {brokerSavedNote}
          </div>
        )}

        {/* Scrollable Grid of Brokers */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
          {filteredBrokers.map((broker) => {
            const active = mt5.selectedBrokerId === broker.id;
            return (
              <button
                key={broker.id}
                onClick={() => handleSelectBroker(broker)}
                disabled={savingBroker}
                className={`text-left rounded-md border p-3 transition-colors flex flex-col justify-between gap-2 ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/30 dark:border-sky-500'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {broker.name}
                    </span>
                    {active && <Check className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {broker.spreadProfile} · {broker.region}
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 dark:text-slate-500 mt-1 truncate">
                    {broker.sampleServer}
                    {broker.symbolSuffix ? ` (${broker.symbolSuffix})` : ''}
                  </div>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-1.5 border-t border-slate-200/60 dark:border-slate-800 truncate">
                  {broker.assetCoverage}
                </div>
              </button>
            );
          })}
        </div>

        {/* Custom Server & Symbol Suffix Override Bar */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end text-xs">
          {mt5.selectedBrokerId === 'custom_mt5' ? (
            <label className="block">
              <span className="text-slate-500 dark:text-slate-400 block mb-1">Custom Broker Name</span>
              <input
                type="text"
                placeholder="e.g. My Local Broker"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </label>
          ) : (
            <div className="text-xs text-slate-600 dark:text-slate-400 py-1.5">
              Active preset: <strong className="text-slate-900 dark:text-white">{mt5.selectedBrokerName}</strong>
              {selectedProfile?.hedgingSupported ? ' · Hedging Ready' : ''}
            </div>
          )}

          <label className="block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">MT5 Trade Server (Optional Override)</span>
            <input
              type="text"
              placeholder={mt5.selectedBrokerServer}
              value={customServer}
              onChange={(e) => setCustomServer(e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          <label className="block">
            <span className="text-slate-500 dark:text-slate-400 block mb-1">Symbol Suffix (e.g. m, .r, +, .i)</span>
            <input
              type="text"
              placeholder="None"
              value={customSuffix}
              onChange={(e) => setCustomSuffix(e.target.value)}
              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>

          <button
            onClick={handleSaveBrokerOverrides}
            disabled={savingBroker}
            className="rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 disabled:opacity-60 text-white px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap"
          >
            {savingBroker ? 'Saving...' : 'Save Broker Preset'}
          </button>
        </div>
      </div>

      {/* Credentials & Setup Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Bridge Credentials</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                No brokerage password is ever stored here. Your MT5 terminal polls outbound using this scoped token.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="text-slate-500 dark:text-slate-400 block mb-1">Server URL (add to MT5 Allowed WebRequest URLs)</label>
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
              <label className="text-slate-500 dark:text-slate-400 block mb-1">X-MT5-Token (paste into EA InpBridgeToken)</label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  type={showToken ? 'text' : 'password'}
                  value={token || mt5.tokenHint}
                  className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-slate-800 dark:text-slate-200"
                />
                <button
                  onClick={() => setShowToken((v) => !v)}
                  className="rounded border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {showToken ? 'Hide' : 'Reveal'}
                </button>
                <button
                  onClick={() => copyText(token, 'tok')}
                  disabled={!token}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
                >
                  {copiedKey === 'tok' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'tok' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={handleDownloadMq5}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copiedKey === 'dl' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
              {copiedKey === 'dl' ? 'Downloaded .mq5' : `Download VortexDesk_Bridge.mq5`}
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
            <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-100 p-3 overflow-x-auto max-h-72 overflow-y-auto">
              <pre className="text-[11px] font-mono leading-relaxed whitespace-pre">{mql5Source}</pre>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">3-Step Connection Guide</h3>
          <ol className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white block">1. Download or Paste Pure MQL5 Source</strong>
              Click <strong>Download VortexDesk_Bridge.mq5</strong> (or click <strong>Copy MQL5 Code</strong> and paste into MetaEditor via <em>File → New → Expert Advisor</em>). Save inside <span className="font-mono">MQL5/Experts/</span> and press <strong>F7</strong> to compile.
            </li>
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white block">2. Allow Your Published URL in MT5</strong>
              Open <span className="font-medium">Tools → Options → Expert Advisors</span>, enable{' '}
              <em>Allow WebRequest for listed URL</em>, and add your <strong>published</strong> app URL (not a private preview URL behind a login page).
            </li>
            <li>
              <strong className="font-semibold text-slate-900 dark:text-white block">3. Attach &amp; Switch to Live Bridge</strong>
              Drag the compiled EA onto any chart, paste your <span className="font-mono">X-MT5-Token</span> into <span className="font-mono">InpBridgeToken</span>, enable Algo Trading, and switch above to <strong>MT5 Live Bridge</strong>.
            </li>
          </ol>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            <strong className="font-semibold text-slate-800 dark:text-slate-200">No broker API key is needed.</strong>{' '}
            MT5 executes orders locally through your logged-in brokerage account; only the <span className="font-mono">X-MT5-Token</span> above is required to link the EA to this dashboard.
          </div>
        </div>
      </div>

      {/* Heartbeat Diagnostics & MT5 Error Decoder */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">No Heartbeat? Live Bridge Diagnostics</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Check the <strong>Experts</strong> tab in MT5&apos;s bottom Toolbox panel for lines starting with <span className="font-mono">VortexDesk Heartbeat failed</span>.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            Rejected auth hits: {mt5.rejectedAttempts}
            {mt5.lastRejectedAt ? ` · ${formatAgo(mt5.lastRejectedAt)}` : ''}
          </span>
        </div>

        {!mt5.usingEnvSecret && (
          <div className="rounded border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Using an auto-generated session token. If this server restarts, the token changes—re-copy it into <span className="font-mono">InpBridgeToken</span> (or set <span className="font-mono">MT5_BRIDGE_SECRET</span> in your app Secrets to keep one permanent token).
          </div>
        )}

        {mt5.lastRejectedReason && (
          <div className="rounded border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            Last rejected request from MT5: {mt5.lastRejectedReason}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-3">
            <div className="font-mono font-semibold text-slate-900 dark:text-white">HTTP=302 / 403 / 404</div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Your <span className="font-mono">InpServerUrl</span> is a private preview URL behind login auth. Publish the app and use the public URL instead.
            </p>
          </div>
          <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-3">
            <div className="font-mono font-semibold text-slate-900 dark:text-white">HTTP=401</div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              The token pasted in <span className="font-mono">InpBridgeToken</span> does not match the active server token. Reveal and re-copy it above.
            </p>
          </div>
          <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-3">
            <div className="font-mono font-semibold text-slate-900 dark:text-white">Err=4014</div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              URL not whitelisted in MT5. Add the exact base URL (<span className="font-mono">https://...</span>) under <em>Tools → Options → Expert Advisors</em>.
            </p>
          </div>
          <div className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 p-3">
            <div className="font-mono font-semibold text-slate-900 dark:text-white">No Log At All</div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              Make sure the EA is attached to an open chart, the <strong>Algo Trading</strong> toolbar button is green, and the hat icon in the top-right corner of the chart is blue.
            </p>
          </div>
        </div>
      </div>

      {/* Live EA Order Queue Table */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">MT5 Execution Queue</h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Recent commands queued for {mt5.selectedBrokerName}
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
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    No MT5 bridge commands queued yet. Switch to <strong>MT5 Live Bridge</strong> mode when your EA is ready.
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
    </div>
  );
}
