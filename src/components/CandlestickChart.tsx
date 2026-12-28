import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calcBollingerSeries,
  calcEMASeries,
  calcVWAPSeries,
} from '../lib/indicators';
import type {
  AiAnalysisResponse,
  Candle,
  CandlestickPattern,
  OpenPosition,
} from '../types/trading';

interface CandlestickChartProps {
  candles: Candle[];
  patterns: CandlestickPattern[];
  digits: number;
  symbol: string;
  positions: OpenPosition[];
  aiAnalysis: AiAnalysisResponse | null;
  darkMode: boolean;
  showEma9: boolean;
  showEma21: boolean;
  showEma50: boolean;
  showVwap: boolean;
  showBollinger: boolean;
  showPatterns: boolean;
}

export function CandlestickChart({
  candles,
  patterns,
  digits,
  symbol,
  positions,
  aiAnalysis,
  darkMode,
  showEma9,
  showEma21,
  showEma50,
  showVwap,
  showBollinger,
  showPatterns,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 390 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const visibleCount = Math.min(82, candles.length);
  const offset = Math.max(0, candles.length - visibleCount);

  const series = useMemo(() => {
    const closes = candles.map((c) => c.close);
    return {
      ema9: calcEMASeries(closes, 9),
      ema21: calcEMASeries(closes, 21),
      ema50: calcEMASeries(closes, 50),
      vwap: calcVWAPSeries(candles),
      bb: calcBollingerSeries(closes, 20, 2),
    };
  }, [candles]);

  const activeBarIndex = hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCount ? offset + hoverIdx : candles.length - 1;
  const activeBar = candles[activeBarIndex];
  const activePattern = useMemo(() => {
    if (!activeBar) return null;
    return patterns.find((p) => p.time === activeBar.time) ?? null;
  }, [patterns, activeBar]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const W = size.width;
    const H = size.height;
    const padTop = 26;
    const padRight = 76;
    const padBottom = 26;
    const plotW = Math.max(100, W - padRight);
    const totalPlotH = Math.max(120, H - padTop - padBottom);
    const priceH = totalPlotH * 0.8;
    const volTop = padTop + priceH + 8;
    const volH = totalPlotH - priceH - 8;

    // Theme palette
    const bg = darkMode ? '#0f141f' : '#ffffff';
    const gridColor = darkMode ? 'rgba(148, 163, 184, 0.09)' : 'rgba(15, 23, 42, 0.07)';
    const textColor = darkMode ? '#94a3b8' : '#64748b';
    const bullColor = darkMode ? '#10b981' : '#059669';
    const bearColor = darkMode ? '#ef4444' : '#dc2626';
    const bullVol = darkMode ? 'rgba(16, 185, 129, 0.24)' : 'rgba(5, 150, 105, 0.2)';
    const bearVol = darkMode ? 'rgba(239, 68, 68, 0.24)' : 'rgba(220, 38, 38, 0.2)';
    const crossColor = darkMode ? 'rgba(203, 213, 225, 0.35)' : 'rgba(51, 65, 85, 0.35)';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const vis = candles.slice(offset);
    if (vis.length === 0) return;

    // Compute min/max price including indicators & active position levels
    let minP = Infinity;
    let maxP = -Infinity;
    let maxV = 1;
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i];
      const fullIdx = offset + i;
      if (c.low < minP) minP = c.low;
      if (c.high > maxP) maxP = c.high;
      if (c.volume > maxV) maxV = c.volume;
      if (showBollinger) {
        if (series.bb.lower[fullIdx] < minP) minP = series.bb.lower[fullIdx];
        if (series.bb.upper[fullIdx] > maxP) maxP = series.bb.upper[fullIdx];
      }
      if (showEma50) {
        const e50 = series.ema50[fullIdx];
        if (e50 < minP) minP = e50;
        if (e50 > maxP) maxP = e50;
      }
    }

    const symPositions = positions.filter((p) => p.symbol === symbol);
    for (const p of symPositions) {
      if (p.entryPrice > minP * 0.99 && p.entryPrice < maxP * 1.01) {
        minP = Math.min(minP, p.stopLoss, p.takeProfit);
        maxP = Math.max(maxP, p.stopLoss, p.takeProfit);
      }
    }

    const range = Math.max(maxP - minP, minP * 0.0005);
    minP -= range * 0.08;
    maxP += range * 0.08;
    const finalRange = maxP - minP;

    const stepX = plotW / Math.max(vis.length, 1);
    const barW = Math.max(2.5, Math.min(11, stepX * 0.66));
    const xOf = (i: number) => i * stepX + stepX / 2;
    const yOf = (price: number) => padTop + ((maxP - price) / finalRange) * priceH;

    // Horizontal gridlines & Y-axis labels
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const gridSteps = 5;
    for (let g = 0; g <= gridSteps; g++) {
      const pVal = minP + (finalRange * g) / gridSteps;
      const y = Math.round(yOf(pVal)) + 0.5;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.fillText(pVal.toFixed(digits), plotW + 8, y);
    }

    // Vertical gridlines & time labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const labelEvery = Math.max(8, Math.floor(vis.length / 6));
    for (let i = 0; i < vis.length; i += labelEvery) {
      const x = Math.round(xOf(i)) + 0.5;
      ctx.strokeStyle = gridColor;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + priceH + volH + 8);
      ctx.stroke();

      const d = new Date(vis[i].time);
      const txt = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      ctx.fillStyle = textColor;
      ctx.fillText(txt, x, H - padBottom + 8);
    }

    // Bollinger Bands fill
    if (showBollinger) {
      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const x = xOf(i);
        const y = yOf(series.bb.upper[offset + i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = vis.length - 1; i >= 0; i--) {
        ctx.lineTo(xOf(i), yOf(series.bb.lower[offset + i]));
      }
      ctx.closePath();
      ctx.fillStyle = darkMode ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.06)';
      ctx.fill();

      ctx.strokeStyle = darkMode ? 'rgba(96, 165, 250, 0.45)' : 'rgba(37, 99, 235, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const x = xOf(i);
        const y = yOf(series.bb.upper[offset + i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const x = xOf(i);
        const y = yOf(series.bb.lower[offset + i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Volume histogram
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i];
      const x = xOf(i) - barW / 2;
      const h = Math.max(2, (c.volume / maxV) * volH);
      ctx.fillStyle = c.close >= c.open ? bullVol : bearVol;
      ctx.fillRect(x, volTop + volH - h, barW, h);
    }

    // Candlesticks
    for (let i = 0; i < vis.length; i++) {
      const c = vis[i];
      const isBull = c.close >= c.open;
      const cx = xOf(i);
      const yHigh = yOf(c.high);
      const yLow = yOf(c.low);
      const yOpen = yOf(c.open);
      const yClose = yOf(c.close);

      ctx.strokeStyle = isBull ? bullColor : bearColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = isBull ? bullColor : bearColor;
      ctx.fillRect(cx - barW / 2, bodyTop, barW, bodyH);
    }

    // Indicator Line helper
    const drawLine = (arr: number[], color: string, width = 1.4, dash: number[] = []) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      for (let i = 0; i < vis.length; i++) {
        const x = xOf(i);
        const y = yOf(arr[offset + i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    };

    if (showEma50) drawLine(series.ema50, darkMode ? '#a78bfa' : '#7c3aed', 1.5);
    if (showVwap) drawLine(series.vwap, darkMode ? '#fbbf24' : '#d97706', 1.4, [4, 4]);
    if (showEma21) drawLine(series.ema21, darkMode ? '#f97316' : '#ea580c', 1.5);
    if (showEma9) drawLine(series.ema9, darkMode ? '#38bdf8' : '#0284c7', 1.6);

    // Candlestick Pattern Markers
    if (showPatterns) {
      const patByTime = new Map(patterns.map((p) => [p.time, p]));
      ctx.font = '10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      for (let i = 0; i < vis.length; i++) {
        const pat = patByTime.get(vis[i].time);
        if (!pat || pat.bias === 'neutral') continue;
        const cx = xOf(i);
        const isBull = pat.bias === 'bullish';
        const markerY = isBull ? yOf(vis[i].low) + 12 : yOf(vis[i].high) - 12;
        ctx.fillStyle = isBull ? bullColor : bearColor;
        ctx.beginPath();
        if (isBull) {
          ctx.moveTo(cx, markerY - 5);
          ctx.lineTo(cx - 4, markerY + 2);
          ctx.lineTo(cx + 4, markerY + 2);
        } else {
          ctx.moveTo(cx, markerY + 5);
          ctx.lineTo(cx - 4, markerY - 2);
          ctx.lineTo(cx + 4, markerY - 2);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // Horizontal level helper
    const drawLevel = (price: number, label: string, color: string, dash: number[] = [5, 4]) => {
      const y = yOf(price);
      if (y < padTop - 4 || y > padTop + priceH + 4) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Price tag on right axis
      ctx.fillStyle = color;
      ctx.fillRect(plotW + 2, y - 9, padRight - 6, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(price.toFixed(digits), plotW + 6, y);

      // Quiet inline label on chart left
      ctx.fillStyle = darkMode ? 'rgba(15, 20, 31, 0.85)' : 'rgba(255, 255, 255, 0.9)';
      const tw = ctx.measureText(label).width + 10;
      ctx.fillRect(8, y - 9, tw, 16);
      ctx.fillStyle = color;
      ctx.fillText(label, 13, y - 1);
      ctx.restore();
    };

    // AI Recommended Levels (only when matching selected symbol)
    if (aiAnalysis && aiAnalysis.symbol === symbol && aiAnalysis.action !== 'WAIT') {
      drawLevel(aiAnalysis.takeProfit, `AI TP`, '#10b981', [3, 3]);
      drawLevel(aiAnalysis.stopLoss, `AI SL`, '#ef4444', [3, 3]);
    }

    // Active Open Position Levels
    for (const p of symPositions) {
      drawLevel(p.takeProfit, `${p.side} TP`, '#059669', [4, 3]);
      drawLevel(p.entryPrice, `${p.side} ${p.lotSize}L`, '#3b82f6', [2, 2]);
      drawLevel(p.stopLoss, p.trailingActive ? 'TRAIL SL' : 'SL', '#dc2626', [4, 3]);
    }

    // Live Last Price Line
    const last = vis[vis.length - 1];
    if (last) {
      const ly = yOf(last.close);
      const lastColor = last.close >= last.open ? bullColor : bearColor;
      ctx.save();
      ctx.strokeStyle = lastColor;
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(0, ly);
      ctx.lineTo(plotW, ly);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = lastColor;
      ctx.fillRect(plotW + 2, ly - 10, padRight - 6, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(last.close.toFixed(digits), plotW + 6, ly);
    }

    // Crosshair
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < vis.length) {
      const cx = xOf(hoverIdx);
      ctx.save();
      ctx.strokeStyle = crossColor;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, H - padBottom);
      ctx.stroke();
      if (hoverY !== null && hoverY >= padTop && hoverY <= padTop + priceH) {
        ctx.beginPath();
        ctx.moveTo(0, hoverY);
        ctx.lineTo(plotW, hoverY);
        ctx.stroke();

        const priceAtY = maxP - ((hoverY - padTop) / priceH) * finalRange;
        ctx.setLineDash([]);
        ctx.fillStyle = darkMode ? '#334155' : '#1e293b';
        ctx.fillRect(plotW + 2, hoverY - 9, padRight - 6, 18);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(priceAtY.toFixed(digits), plotW + 6, hoverY);
      }
      ctx.restore();
    }

    // Divider line between price and volume panes
    ctx.strokeStyle = darkMode ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.1)';
    ctx.beginPath();
    ctx.moveTo(0, padTop + priceH + 3);
    ctx.lineTo(W, padTop + priceH + 3);
    ctx.stroke();
  }, [
    candles,
    patterns,
    digits,
    symbol,
    positions,
    aiAnalysis,
    darkMode,
    size,
    offset,
    series,
    hoverIdx,
    hoverY,
    showEma9,
    showEma21,
    showEma50,
    showVwap,
    showBollinger,
    showPatterns,
  ]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(100, size.width - 76);
    if (x < 0 || x > plotW) {
      setHoverIdx(null);
      setHoverY(null);
      return;
    }
    const idx = Math.floor((x / plotW) * visibleCount);
    setHoverIdx(Math.max(0, Math.min(visibleCount - 1, idx)));
    setHoverY(y);
  };

  const handleMouseLeave = () => {
    setHoverIdx(null);
    setHoverY(null);
  };

  return (
    <div ref={containerRef} className="relative w-full h-[380px] sm:h-[420px] select-none">
      {/* Compact OHLCV Readout Strip */}
      {activeBar && (
        <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <span>
            O <strong className="font-medium text-slate-900 dark:text-slate-100">{activeBar.open.toFixed(digits)}</strong>
          </span>
          <span>
            H <strong className="font-medium text-slate-900 dark:text-slate-100">{activeBar.high.toFixed(digits)}</strong>
          </span>
          <span>
            L <strong className="font-medium text-slate-900 dark:text-slate-100">{activeBar.low.toFixed(digits)}</strong>
          </span>
          <span>
            C{' '}
            <strong
              className={`font-semibold ${
                activeBar.close >= activeBar.open
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {activeBar.close.toFixed(digits)}
            </strong>
          </span>
          <span className="text-slate-500 dark:text-slate-400">Vol {activeBar.volume.toLocaleString()}</span>
          {showEma9 && (
            <span className="text-sky-600 dark:text-sky-400">
              EMA9 {series.ema9[activeBarIndex]?.toFixed(digits)}
            </span>
          )}
          {showEma21 && (
            <span className="text-orange-600 dark:text-orange-400">
              EMA21 {series.ema21[activeBarIndex]?.toFixed(digits)}
            </span>
          )}
          {showVwap && (
            <span className="text-amber-600 dark:text-amber-400">
              VWAP {series.vwap[activeBarIndex]?.toFixed(digits)}
            </span>
          )}
          {activePattern && (
            <span
              className={`font-sans font-medium ${
                activePattern.bias === 'bullish'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : activePattern.bias === 'bearish'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500'
              }`}
            >
              · {activePattern.name}
            </span>
          )}
        </div>
      )}

      <canvas
        ref={canvasRef}
        className="block w-full h-full cursor-crosshair"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      />
    </div>
  );
}
