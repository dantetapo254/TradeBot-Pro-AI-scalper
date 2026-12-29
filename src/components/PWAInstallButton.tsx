import { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [modalOpen, setModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) return null;

  const appUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const copyUrl = () => {
    navigator.clipboard?.writeText(appUrl).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            install().catch(() => setModalOpen(true));
          } else {
            setModalOpen(true);
          }
        }}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap'
            : 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] hover:bg-slate-50 dark:hover:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors w-full'
        }
        title="Install Tradepro-BOT App / Android APK guide"
      >
        <Download className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isInstallable ? 'Install Tradepro-BOT' : 'Get App / APK'}
        </span>
      </button>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f141f] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="Tradepro-BOT"
                  className="w-8 h-8 rounded-lg shrink-0"
                />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Tradepro-BOT Mobile App &amp; APK
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Install directly or package as an Android APK
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close install dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {isInstallable && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setModalOpen(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 font-semibold transition-colors"
                >
                  <Smartphone className="w-4 h-4" />
                  Install Tradepro-BOT Now
                </button>
              )}

              {isIOS ? (
                <div className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 p-3 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">Install on iPhone / iPad</div>
                  <p>1. Tap the <strong>Share</strong> button in Safari.</p>
                  <p>2. Scroll down and tap <strong>Add to Home Screen</strong>.</p>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-white">Instant Android / Chrome Install</div>
                  <p>
                    Open this app&apos;s published HTTPS URL in Chrome on Android, tap the menu (<strong>⋮</strong>), and select <strong>Install app</strong> (or <strong>Add to Home screen</strong>) to launch Tradepro-BOT full-screen like a native app.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-white">
                  Generate a Signed <span className="font-mono">Tradepro-BOT.apk</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Because this app runs as a web platform, a binary <span className="font-mono">.apk</span> cannot be compiled inside the browser preview. Its full installable app manifest and icons are already built in—so you can generate a signed Android APK in about 60 seconds:
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-[11px]">
                  <li>Publish this app to get your public HTTPS URL (copy below).</li>
                  <li>Open <strong>pwabuilder.com</strong>, paste the URL, and click <strong>Package for Stores → Android → Generate</strong> to download your signed <strong>Tradepro-BOT.apk</strong>.</li>
                </ol>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    readOnly
                    value={appUrl}
                    className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 dark:text-slate-200"
                  />
                  <button
                    type="button"
                    onClick={copyUrl}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
