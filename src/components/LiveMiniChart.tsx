import { useMemo } from 'react';
import { formatPrice } from '../lib/format';
import type { Candle, OpenPosition, Timeframe } from '../types/trading';

interface LiveMiniChartProps {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
  positions: OpenPosition[];
  livePrice: number;
  onExpandChart?: () => void;
}

export function LiveMiniChart({
  symbol,
  timeframe,
  candles,
  positions,
  livePrice,
  onExpandChart,
}: LiveMiniChartProps) {
  const symbolPositions = useMemo(
    () => positions.filter((p) => p.symbol === symbol),
    [positions, symbol]
  );

  const chartData = useMemo(() => {
    const slice = candles.slice(-34);
    if (slice.length < 2) return null;

    const W = 380;
    const H = 136;
    const padL = 8;
    const padR = 64;
    const padT = 32;
    const padB = 18;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const values = slice.map((c) => c.close);
    const minRaw = Math.min(...values, livePrice);
    const maxRaw = Math.max(...values, livePrice);
    const span = Math.max(maxRaw - minRaw, livePrice * 0.0005, 1e-6);
    const minV = minRaw - span * 0.14;
    const maxV = maxRaw + span * 0.18;
    const range = maxV - minV;

    const toX = (i: number) => padL + (i / (slice.length - 1)) * plotW;
    const toY = (v: number) => padT + (1 - (v - minV) / range) * plotH;

    const points = slice.map((c, i) => ({
      x: toX(i),
      y: toY(c.close),
      close: c.close,
      open: c.open,
      time: c.time,
      isUp: c.close >= c.open,
    }));

    const linePath = points
      .map((pt, i) => {
        if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        const prev = points[i - 1];
        const cx = ((prev.x + pt.x) / 2).toFixed(1);
        return `C ${cx} ${prev.y.toFixed(1)}, ${cx} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      })
      .join(' ');

    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${H - padB + 4} L ${points[0].x.toFixed(1)} ${H - padB + 4} Z`;

    const lastPt = points[points.length - 1];
    const markerIndices = [
      Math.max(2, Math.floor(points.length * 0.28)),
      Math.max(4, Math.floor(points.length * 0.56)),
      Math.max(6, Math.floor(points.length * 0.78)),
    ];
    const tradeMarkers = markerIndices.map((idx, mIdx) => {
      const pt = points[Math.min(points.length - 1, idx)];
      const matchedPos = symbolPositions[mIdx];
      const side = matchedPos ? matchedPos.side : pt.isUp ? 'BUY' : 'SELL';
      return {
        x: pt.x,
        y: pt.y,
        side,
        active: Boolean(matchedPos),
      };
    });

    const latestPos = symbolPositions[0] ?? null;
    const calloutPt = latestPos ? points[Math.min(points.length - 2, Math.floor(points.length * 0.62))] : null;

    return {
      W,
      H,
      padR,
      points,
      linePath,
      areaPath,
      lastPt,
      tradeMarkers,
      latestPos,
      calloutPt,
    };
  }, [candles, livePrice, symbolPositions]);

  const tfLabel = timeframe.toUpperCase();

  return (
    <div
      onClick={onExpandChart}
      role={onExpandChart ? 'button' : undefined}
      tabIndex={onExpandChart ? 0 : undefined}
      onKeyDown={
        onExpandChart
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onExpandChart();
              }
            }
          : undefined
      }
      className={`relative w-full overflow-hidden rounded-2xl bg-[#1f3338] text-white shadow-inner select-none ${
        onExpandChart ? 'cursor-pointer hover:bg-[#23393f] transition-colors' : ''
      }`}
    >
      {/* Top left price metadata matching reference photo */}
      <div className="absolute left-3.5 top-2.5 z-10 flex items-center gap-1.5 text-[11px] font-medium text-emerald-100/85 tabular-nums">
        <span className="font-semibold text-white">{symbol}</span>
        <span aria-hidden="true" className="text-emerald-200/50">·</span>
        <span>{tfLabel}</span>
        <span aria-hidden="true" className="text-emerald-200/50">·</span>
        <span className="font-mono text-white">{formatPrice(livePrice, symbol)}</span>
      </div>

      {onExpandChart && (
        <span className="absolute right-3 top-2.5 z-10 text-[10px] font-medium text-emerald-200/70">
          Full chart
        </span>
      )}

      {chartData ? (
        <svg viewBox={`0 0 ${chartData.W} ${chartData.H}`} className="w-full h-[144px] block">
          <defs>
            <linearGradient id={`mini-area-${symbol}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
            </linearGradient>
          </defs>

          {/* Subtle horizontal guide lines */}
          {[0.28, 0.54, 0.8].map((ratio) => {
            const y = chartData.H * ratio;
            return (
              <line
                key={ratio}
                x1={0}
                y1={y}
                x2={chartData.W - chartData.padR}
                y2={y}
                stroke="rgba(167, 243, 208, 0.08)"
                strokeDasharray="3 4"
                strokeWidth={1}
              />
            );
          })}

          {/* Area fill */}
          <path d={chartData.areaPath} fill={`url(#mini-area-${symbol})`} />

          {/* Smooth emerald line */}
          <path
            d={chartData.linePath}
            fill="none"
            stroke="#22c55e"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* Dashed line to live price pill */}
          <line
            x1={chartData.lastPt.x}
            y1={chartData.lastPt.y}
            x2={chartData.W - chartData.padR + 4}
            y2={chartData.lastPt.y}
            stroke="#22c55e"
            strokeWidth={1}
            strokeDasharray="2 3"
            opacity={0.7}
          />

          {/* Trade entry dots */}
          {chartData.tradeMarkers.map((m, idx) => (
            <circle
              key={idx}
              cx={m.x}
              cy={m.y}
              r={m.active ? 4.4 : 3.2}
              fill={m.side === 'BUY' ? '#22c55e' : '#ef4444'}
              stroke="#1f3338"
              strokeWidth={1.6}
            />
          ))}

          {/* Active position callout tag */}
          {chartData.latestPos && chartData.calloutPt && (
            <g transform={`translate(${Math.max(10, Math.min(chartData.calloutPt.x - 62, 170))}, 28)`}>
              <rect
                x={0}
                y={0}
                width={136}
                height={18}
                rx={9}
                fill={chartData.latestPos.side === 'BUY' ? 'rgba(22, 163, 74, 0.25)' : 'rgba(220, 38, 38, 0.28)'}
                stroke={chartData.latestPos.side === 'BUY' ? 'rgba(74, 222, 128, 0.55)' : 'rgba(248, 113, 113, 0.55)'}
                strokeWidth={0.9}
              />
              <text
                x={68}
                y={12.5}
                textAnchor="middle"
                fill="#f8fafc"
                fontSize={9}
                fontWeight={600}
                fontFamily="JetBrains Mono, monospace"
              >
                {`${chartData.latestPos.side === 'BUY' ? '▲' : '▼'} ${chartData.latestPos.side} ${chartData.latestPos.lotSize.toFixed(2)} ${symbol}`}
              </text>
            </g>
          )}

          {/* Live pulse tip dot */}
          <circle
            cx={chartData.lastPt.x}
            cy={chartData.lastPt.y}
            r={5}
            fill="rgba(34, 197, 94, 0.3)"
          />
          <circle
            cx={chartData.lastPt.x}
            cy={chartData.lastPt.y}
            r={2.8}
            fill="#4ade80"
          />

          {/* Right edge live price badge */}
          <g transform={`translate(${chartData.W - chartData.padR + 4}, ${Math.max(16, Math.min(chartData.lastPt.y - 9, chartData.H - 22))})`}>
            <rect x={0} y={0} width={56} height={18} rx={4} fill="#16a34a" />
            <text
              x={28}
              y={12.2}
              textAnchor="middle"
              fill="#ffffff"
              fontSize={9}
              fontWeight={700}
              fontFamily="JetBrains Mono, monospace"
            >
              {formatPrice(livePrice, symbol).slice(0, 8)}
            </text>
          </g>
        </svg>
      ) : (
        <div className="h-[144px] flex items-center justify-center text-xs text-emerald-100/70">
          Loading live stream...
        </div>
      )}
    </div>
  );
}
