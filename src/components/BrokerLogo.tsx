interface BrokerBrand {
  bg: string;
  fg: string;
  accent?: string;
  mark: string;
}

const BROKER_BRANDS: Record<string, BrokerBrand> = {
  ic_markets: { bg: '#052e16', fg: '#34d399', accent: '#10b981', mark: 'IC' },
  pepperstone: { bg: '#0f172a', fg: '#38bdf8', accent: '#ef4444', mark: 'PS' },
  exness: { bg: '#18181b', fg: '#facc15', accent: '#eab308', mark: 'EX' },
  xm: { bg: '#7f1d1d', fg: '#ffffff', accent: '#ef4444', mark: 'XM' },
  fp_markets: { bg: '#0c4a6e', fg: '#7dd3fc', accent: '#0ea5e9', mark: 'FP' },
  tickmill: { bg: '#064e3b', fg: '#6ee7b7', accent: '#10b981', mark: 'TM' },
  eightcap: { bg: '#172554', fg: '#93c5fd', accent: '#3b82f6', mark: '8C' },
  fusion_markets: { bg: '#3b0764', fg: '#d8b4fe', accent: '#a855f7', mark: 'FM' },
  vantage: { bg: '#431407', fg: '#fdba74', accent: '#f97316', mark: 'VT' },
  blackbull: { bg: '#09090b', fg: '#e4e4e7', accent: '#22c55e', mark: 'BB' },
  admirals: { bg: '#1e3a8a', fg: '#ffffff', accent: '#60a5fa', mark: 'AD' },
  oanda: { bg: '#042f2e', fg: '#2dd4bf', accent: '#14b8a6', mark: 'OA' },
  forex_com: { bg: '#14532d', fg: '#bbf7d0', accent: '#22c55e', mark: 'FX' },
  ig_markets: { bg: '#450a0a', fg: '#fca5a5', accent: '#dc2626', mark: 'IG' },
  cmc_markets: { bg: '#0f172a', fg: '#7dd3fc', accent: '#0284c7', mark: 'CM' },
  swissquote: { bg: '#7c2d12', fg: '#fed7aa', accent: '#ea580c', mark: 'SQ' },
  avatrade: { bg: '#1d4ed8', fg: '#ffffff', accent: '#93c5fd', mark: 'AV' },
  fxtm: { bg: '#4c1d95', fg: '#fde68a', accent: '#f59e0b', mark: 'TM' },
  roboforex: { bg: '#1e293b', fg: '#60a5fa', accent: '#3b82f6', mark: 'RF' },
  octafx: { bg: '#1e1b4b', fg: '#a5b4fc', accent: '#6366f1', mark: 'OC' },
  fbs: { bg: '#14532d', fg: '#86efac', accent: '#16a34a', mark: 'FB' },
  hfm: { bg: '#7f1d1d', fg: '#fca5a5', accent: '#ef4444', mark: 'HF' },
  fxpro: { bg: '#881337', fg: '#fecdd3', accent: '#f43f5e', mark: 'FP' },
  axi: { bg: '#450a0a', fg: '#fb7185', accent: '#e11d48', mark: 'AX' },
  thinkmarkets: { bg: '#0f172a', fg: '#a3e635', accent: '#84cc16', mark: 'TH' },
  darwinex: { bg: '#1e293b', fg: '#22d3ee', accent: '#06b6d4', mark: 'DX' },
  ftmo: { bg: '#172554', fg: '#60a5fa', accent: '#2563eb', mark: 'FT' },
  funding_pips: { bg: '#312e81', fg: '#c4b5fd', accent: '#8b5cf6', mark: 'FP' },
  fundednext: { bg: '#1e1b4b', fg: '#93c5fd', accent: '#6366f1', mark: 'FN' },
  the5ers: { bg: '#422006', fg: '#fde047', accent: '#eab308', mark: '5%' },
  global_prime: { bg: '#164e63', fg: '#67e8f9', accent: '#06b6d4', mark: 'GP' },
  blueberry: { bg: '#1e3a8a', fg: '#bfdbfe', accent: '#3b82f6', mark: 'BL' },
  go_markets: { bg: '#1e293b', fg: '#38bdf8', accent: '#0ea5e9', mark: 'GO' },
  tmgm: { bg: '#0c4a6e', fg: '#bae6fd', accent: '#0284c7', mark: 'TM' },
  justmarkets: { bg: '#14532d', fg: '#6ee7b7', accent: '#10b981', mark: 'JM' },
  multibank: { bg: '#1e293b', fg: '#f8fafc', accent: '#cbd5e1', mark: 'MB' },
  pu_prime: { bg: '#082f49', fg: '#7dd3fc', accent: '#38bdf8', mark: 'PU' },
  vt_markets: { bg: '#1e3a8a', fg: '#7dd3fc', accent: '#0ea5e9', mark: 'VM' },
  moneta: { bg: '#0f172a', fg: '#fbbf24', accent: '#f59e0b', mark: 'MM' },
  deriv: { bg: '#ff444f', fg: '#ffffff', accent: '#ff9aa0', mark: 'dv' },
  litefinance: { bg: '#0f172a', fg: '#34d399', accent: '#10b981', mark: 'LF' },
  capital_com: { bg: '#18181b', fg: '#60a5fa', accent: '#3b82f6', mark: 'CC' },
  markets_com: { bg: '#1e293b', fg: '#2dd4bf', accent: '#14b8a6', mark: 'MK' },
  orbex: { bg: '#111827', fg: '#f97316', accent: '#ea580c', mark: 'OX' },
  custom_mt5: { bg: '#334155', fg: '#f8fafc', accent: '#94a3b8', mark: 'MT' },
};

function deriveFallbackBrand(name: string): BrokerBrand {
  const letters = name
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const palette = ['#0f766e', '#1d4ed8', '#6d28d9', '#be123c', '#b45309', '#334155'];
  const hash = Array.from(name).reduce((s, ch) => s + ch.charCodeAt(0), 0);
  return {
    bg: palette[hash % palette.length],
    fg: '#ffffff',
    accent: '#ffffff',
    mark: letters || 'MT',
  };
}

interface BrokerLogoProps {
  brokerId: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function BrokerLogo({ brokerId, name, size = 'md' }: BrokerLogoProps) {
  const brand = BROKER_BRANDS[brokerId] || deriveFallbackBrand(name);
  const dim = size === 'sm' ? 'w-7 h-7 text-[10px]' : size === 'lg' ? 'w-10 h-10 text-xs' : 'w-8 h-8 text-[11px]';

  // Custom crisp geometric mark for Deriv (red diagonal square ribbon style)
  if (brokerId === 'deriv') {
    return (
      <div
        className={`${dim} rounded-md shrink-0 flex items-center justify-center shadow-sm select-none`}
        style={{ backgroundColor: brand.bg, color: brand.fg }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%]" fill="none">
          <path d="M14.5 3.5L12.6 14.2H7.2L6 20.5h7.6c3.7 0 6.3-2.5 7-6.4L22 5.6 14.5 3.5z" fill="#fff" opacity="0.96" />
          <path d="M12.2 10.6H9.8l-.6 3.6h2.4l.6-3.6z" fill="#ff444f" />
        </svg>
      </div>
    );
  }

  return (
    <div
      className={`${dim} rounded-md shrink-0 flex items-center justify-center font-bold tracking-tight relative overflow-hidden select-none shadow-sm`}
      style={{ backgroundColor: brand.bg, color: brand.fg }}
      aria-hidden="true"
    >
      <span
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{ backgroundColor: brand.accent || brand.fg, opacity: 0.9 }}
      />
      <span className="font-mono leading-none">{brand.mark}</span>
    </div>
  );
}
