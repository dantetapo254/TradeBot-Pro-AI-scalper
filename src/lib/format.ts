import { INSTRUMENT_MAP } from './instruments';
import type { ClosedTrade } from '../types/trading';

export function formatUsd(value: number, showSign = false): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value < 0) return `-$${formatted}`;
  if (showSign && value > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function formatPrice(price: number, symbol: string): string {
  const digits = INSTRUMENT_MAP[symbol]?.digits ?? 2;
  return price.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function formatAgo(ts: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

export function playDeskTone(kind: 'signal' | 'fill' | 'profit' | 'loss'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    if (kind === 'signal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
    } else if (kind === 'fill') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
    } else if (kind === 'profit') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587, now);
      osc.frequency.setValueAtTime(880, now + 0.09);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.setValueAtTime(260, now + 0.09);
    }

    osc.start(now);
    osc.stop(now + 0.24);
  } catch {
    // Browser autoplay policy may block audio before interaction
  }
}

export function sendBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, tag: `vortexdesk-${title}` });
  } catch {
    // Ignore notification restrictions inside embedded sandboxes
  }
}

export function exportTradesCsv(trades: ClosedTrade[]): void {
  const header = [
    'Trade ID',
    'MT5 Ticket',
    'Symbol',
    'Side',
    'Lots',
    'Entry Price',
    'Exit Price',
    'Stop Loss',
    'Take Profit',
    'Gross PnL',
    'Commission',
    'Net PnL',
    'Close Reason',
    'Strategy',
    'Mode',
    'Latency (ms)',
    'Duration (s)',
    'Closed At',
  ];

  const rows = trades.map((t) => [
    t.id,
    t.mt5Ticket ?? '',
    t.symbol,
    t.side,
    t.lotSize.toFixed(2),
    t.entryPrice,
    t.exitPrice,
    t.stopLoss,
    t.takeProfit,
    t.realizedPnl.toFixed(2),
    t.commission.toFixed(2),
    t.netPnl.toFixed(2),
    t.closeReason,
    `"${t.strategyLabel.replace(/"/g, '""')}"`,
    t.executionMode,
    t.executionLatencyMs,
    t.durationSec,
    new Date(t.closedAt).toISOString(),
  ]);

  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vortexdesk-trades-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
