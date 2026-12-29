import { Cloud, CloudOff, Loader2, LogOut } from 'lucide-react';
import type { User } from 'firebase/auth';

interface CloudSyncButtonProps {
  firebaseUser: User | null;
  syncing: boolean;
  lastSyncedAt: number | null;
  syncError: string | null;
  onConnect: () => void;
  onDisconnect: () => void;
}

export function CloudSyncButton({
  firebaseUser,
  syncing,
  lastSyncedAt,
  syncError,
  onConnect,
  onDisconnect,
}: CloudSyncButtonProps) {
  if (!firebaseUser) {
    return (
      <button
        type="button"
        onClick={onConnect}
        title="Back up your user info, broker, MT5 account link, and bot settings to cloud storage so updates never erase them."
        className="inline-flex items-center gap-1.5 rounded-xl border border-[#ded9d0] dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#f7f5f1] dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
      >
        <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
        <span className="hidden md:inline">Cloud Backup</span>
      </button>
    );
  }

  const label = syncing
    ? 'Saving...'
    : syncError
      ? 'Sync Retry'
      : lastSyncedAt
        ? 'Backed Up'
        : 'Cloud On';

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={onConnect}
        title={
          syncError
            ? `Sync issue: ${syncError}`
            : `Synced to ${firebaseUser.email || 'Cloud'} — survives updates and restarts.`
        }
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
          syncError
            ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300'
            : 'border-[#c3e2cd] dark:border-emerald-800 bg-[#e8f4ec] dark:bg-emerald-950/40 text-[#15803d] dark:text-emerald-300'
        }`}
      >
        {syncing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
        ) : (
          <Cloud className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="hidden md:inline">{label}</span>
      </button>
      <button
        type="button"
        onClick={onDisconnect}
        title={`Disconnect Cloud Backup (${firebaseUser.email || ''})`}
        aria-label="Disconnect Cloud Backup"
        className="hidden sm:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-[#efece6] dark:hover:bg-slate-800 transition-colors"
      >
        <LogOut className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
