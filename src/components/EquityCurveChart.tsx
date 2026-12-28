import { useMemo } from 'react';
import { formatUsd } from '../lib/format';

interface Point {
  time: number;
  equity: number;
}

interface EquityCurveChartProps {
  points: Point[];
  height?: number;
  baseline?: number;
}

export function EquityCurveChart({ points, height = 180, baseline }: EquityCurveChartProps) {
  const layout = useMemo(() => {
    if (points.length < 2) return null;
    const W = 720;
    const H = height;
    const padX = 12;
    const padY = 18;
    const values = points.map((p) => p.equity);
    if (baseline !== undefined) values.push(baseline);

    const minV = Math.min(...values);
    const maxV = Math.max(...values);
    const span = Math.max(maxV - minV, Math.max(10, Math.abs(maxV) * 0.002));
    const low = minV - span * 0.12;
    const high = maxV + span * 0.12;
    const range = high - low;

    const coords = points.map((p, i) => {
      const x = padX + (i / (points.length - 1)) * (W - padX * 2);
      const y = padY + ((high - p.equity) / range) * (H - padY * 2);
      return { x, y, eq: p.equity };
    });

    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${H - padY} L ${coords[0].x.toFixed(1)} ${H - padY} Z`;
    const baseVal = baseline ?? points[0].equity;
    const baseY = padY + ((high - baseVal) / range) * (H - padY * 2);
    const positive = points[points.length - 1].equity >= baseVal;

    return { W, H, padX, padY, linePath, areaPath, baseY, positive, last: coords[coords.length - 1], minV, maxV };
  }, [points, height, baseline]);

  if (!layout) {
    return (
      <div className="flex items-center justify-center text-xs text-slate-500 dark:text-slate-400" style={{ height }}>
        Waiting for equity curve samples...
      </div>
    );
  }

  const strokeColor = layout.positive ? '#10b981' : '#ef4444';
  const fillId = layout.positive ? 'eqGradPos' : 'eqGradNeg';

  return (
    <div className="w-full">
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1">
        <span>Peak {formatUsd(layout.maxV)}</span>
        <span>Low {formatUsd(layout.minV)}</span>
      </div>
      <svg viewBox={`0 0 ${layout.W} ${layout.H}`} className="w-full overflow-visible" style={{ height }}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        <line
          x1={layout.padX}
          y1={layout.baseY}
          x2={layout.W - layout.padX}
          y2={layout.baseY}
          stroke="currentColor"
          strokeOpacity="0.18"
          strokeDasharray="4 4"
        />

        <path d={layout.areaPath} fill={`url(#${fillId})`} />
        <path d={layout.linePath} fill="none" stroke={strokeColor} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={layout.last.x} cy={layout.last.y} r="3.5" fill={strokeColor} />
      </svg>
    </div>
  );
}
