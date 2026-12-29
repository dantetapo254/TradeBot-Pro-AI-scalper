import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw, TrendingUp } from 'lucide-react';

interface ForexFactItem {
  tag: string;
  headline: string;
  body: string;
}

const FOREX_FACTS: ForexFactItem[] = [
  {
    tag: 'Liquidity Fact',
    headline: '$7.5 Trillion Traded Daily',
    body: 'Foreign exchange is the largest, most liquid market in the world. Over 80% of volume moves during the London and New York overlap.',
  },
  {
    tag: 'Trading Discipline',
    headline: 'Protect Capital Before Chasing Gains',
    body: 'A 50% loss requires a 100% return just to break even. Small, consistent lot sizes beat emotional over-leveraging every time.',
  },
  {
    tag: 'Smart Money Fact',
    headline: 'Price Hunts Liquidity Before Expanding',
    body: 'Institutions frequently sweep obvious equal highs and lows to fill orders before driving the true directional move.',
  },
  {
    tag: 'Risk Math',
    headline: 'Win Rate Means Nothing Without R:R',
    body: 'At a 1:2 risk-to-reward ratio, you only need to win 4 out of 10 trades to stay profitable over the long run.',
  },
  {
    tag: 'Mindset',
    headline: 'Patience Is a Paid Position',
    body: 'Waiting for clean confirmation costs nothing. Forcing entries inside choppy consolidation drains both focus and equity.',
  },
  {
    tag: 'Session Insight',
    headline: 'London Sets the Trap, New York Moves',
    body: 'Asian range highs and lows often act as magnets for early London liquidity sweeps before trending into the US session.',
  },
  {
    tag: 'Execution Habit',
    headline: 'Take Base Hits Consistently',
    body: 'Banking small collective profits steadily compounds faster than holding losers hoping price will reverse.',
  },
  {
    tag: 'Currency Fact',
    headline: 'EUR/USD Drives Nearly a Quarter of FX',
    body: 'EUR/USD accounts for roughly 22% of global forex turnover, giving it the tightest spreads and cleanest intraday structure.',
  },
  {
    tag: 'Psychology',
    headline: 'Never Revenge-Trade a Red Candle',
    body: 'The market owes nothing to your previous trade. Treat every new setup independently with calm, predefined sizing.',
  },
  {
    tag: 'Gold Insight',
    headline: 'XAU/USD Respects Structure Shifts',
    body: 'Gold moves aggressively around US yield releases and macro data — always pair lot size carefully with ATR volatility.',
  },
];

// Deterministic candlestick pattern for smooth visual backdrop
const CANDLES = [
  { x: 4, o: 68, c: 60, h: 55, l: 74, bull: true, delay: 0 },
  { x: 10, o: 61, c: 66, h: 57, l: 71, bull: false, delay: 0.1 },
  { x: 16, o: 65, c: 54, h: 49, l: 69, bull: true, delay: 0.2 },
  { x: 22, o: 55, c: 59, h: 51, l: 63, bull: false, delay: 0.3 },
  { x: 28, o: 58, c: 46, h: 42, l: 61, bull: true, delay: 0.4 },
  { x: 34, o: 47, c: 52, h: 43, l: 57, bull: false, delay: 0.5 },
  { x: 40, o: 51, c: 39, h: 35, l: 55, bull: true, delay: 0.6 },
  { x: 46, o: 40, c: 44, h: 36, l: 49, bull: false, delay: 0.7 },
  { x: 52, o: 43, c: 31, h: 27, l: 46, bull: true, delay: 0.8 },
  { x: 58, o: 32, c: 37, h: 28, l: 41, bull: false, delay: 0.9 },
  { x: 64, o: 36, c: 24, h: 19, l: 39, bull: true, delay: 1.0 },
  { x: 70, o: 25, c: 29, h: 21, l: 34, bull: false, delay: 1.1 },
  { x: 76, o: 28, c: 19, h: 14, l: 31, bull: true, delay: 1.2 },
  { x: 82, o: 20, c: 24, h: 16, l: 28, bull: false, delay: 1.3 },
  { x: 88, o: 23, c: 14, h: 9, l: 26, bull: true, delay: 1.4 },
  { x: 94, o: 15, c: 10, h: 5, l: 19, bull: true, delay: 1.5 },
];

interface ForexMotivationSplashProps {
  returningViewLabel: string;
  awayMinutes: number;
  onContinue: () => void;
}

const AUTO_DISMISS_MS = 4200;

export function ForexMotivationSplash({
  returningViewLabel,
  awayMinutes,
  onContinue,
}: ForexMotivationSplashProps) {
  const [factIdx, setFactIdx] = useState(() => Math.floor(Math.random() * FOREX_FACTS.length));
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const tick = setInterval(() => {
      const pct = Math.min(100, ((Date.now() - start) / AUTO_DISMISS_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        clearInterval(tick);
        onContinue();
      }
    }, 50);
    return () => clearInterval(tick);
  }, [onContinue, factIdx]);

  const fact = FOREX_FACTS[factIdx];
  const awayText =
    awayMinutes < 1 ? 'Welcome back' : `Welcome back · Away ${awayMinutes}m`;

  return (
    <div
      className="fixed inset-0 z-[90] flex flex-col items-center justify-center p-5 bg-[#0e1c21] text-white overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Forex insight and motivation"
    >
      {/* Subtle radial glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 22% 20%, rgba(16,185,129,0.22), transparent 52%), radial-gradient(circle at 80% 75%, rgba(56,189,248,0.16), transparent 50%)',
        }}
      />

      {/* Animated Candlestick Backdrop */}
      <svg
        viewBox="0 0 100 84"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[58vh] w-full opacity-35"
        aria-hidden="true"
      >
        {/* Soft dashed gridlines */}
        {[20, 40, 60].map((y) => (
          <line
            key={y}
            x1="0"
            y1={y}
            x2="100"
            y2={y}
            stroke="rgba(148,163,184,0.18)"
            strokeWidth="0.25"
            strokeDasharray="1.5 1.5"
          />
        ))}
        {/* Smooth trend curve */}
        <polyline
          fill="none"
          stroke="rgba(52,211,153,0.45)"
          strokeWidth="0.5"
          points={CANDLES.map((c) => `${c.x + 1.5},${(c.o + c.c) / 2}`).join(' ')}
        />
        {CANDLES.map((c, idx) => {
          const top = Math.min(c.o, c.c);
          const height = Math.max(2.6, Math.abs(c.c - c.o));
          const fill = c.bull ? '#22c55e' : '#ef4444';
          return (
            <g
              key={idx}
              className="vd-candle-rise"
              style={{ animationDelay: `${c.delay * 0.45}s` }}
            >
              <line
                x1={c.x + 1.5}
                y1={c.h}
                x2={c.x + 1.5}
                y2={c.l}
                stroke={fill}
                strokeWidth="0.45"
                opacity="0.85"
              />
              <rect
                x={c.x}
                y={top}
                width="3"
                height={height}
                rx="0.5"
                fill={fill}
              />
            </g>
          );
        })}
      </svg>

      {/* Foreground Insight Card */}
      <div className="relative z-10 max-w-md w-full rounded-3xl border border-white/15 bg-[#12262c]/85 backdrop-blur-md p-6 sm:p-7 shadow-2xl welcome-rise">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            <TrendingUp className="w-3.5 h-3.5" />
            {fact.tag}
          </span>
          <span className="text-[11px] text-slate-300/80 font-mono tabular-nums">
            {awayText}
          </span>
        </div>

        <h2 className="mt-4 text-2xl sm:text-[26px] font-bold tracking-tight leading-tight text-white">
          {fact.headline}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-slate-200/90">
          {fact.body}
        </p>

        {/* Auto-return progress bar */}
        <div className="mt-6 space-y-2">
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-[width] duration-75 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300/75">
            <span>Returning to {returningViewLabel}</span>
            <span className="font-mono tabular-nums">{Math.max(1, Math.ceil(((100 - progress) / 100) * (AUTO_DISMISS_MS / 1000)))}s</span>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onContinue}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-2.5 text-xs font-bold transition-colors"
          >
            Continue to {returningViewLabel}
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setFactIdx((prev) => (prev + 1) % FOREX_FACTS.length);
              setProgress(0);
            }}
            className="p-2.5 rounded-xl border border-white/15 hover:bg-white/10 text-slate-200 transition-colors"
            title="Next forex fact"
            aria-label="Next forex fact"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
