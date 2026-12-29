import { useEffect, useRef } from 'react';

interface AnimCandle {
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
}

/**
 * Crisp 60fps animated candlestick chart with EMA 9/21/50 ribbons,
 * Bollinger Bands, volume histogram, and pulsing live price marker
 * rendered on a full-bleed HTML5 canvas behind the Welcome / Login view.
 */
export function WelcomeTradingBg({ dark = true }: { dark?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let dpr = 1;

    const MAX_BARS = 72;
    const candles: AnimCandle[] = [];
    let price = 1.0842;
    let drift = 0.00018;
    let tickAccum = 0;
    let tickCount = 0;

    const pushSeedCandle = () => {
      if (Math.random() < 0.08) {
        drift = (Math.random() - 0.48) * 0.00052;
      }
      const open = price;
      const bodyMove = drift + (Math.random() - 0.5) * 0.00145;
      const close = Math.max(0.85, open + bodyMove);
      const wickUp = Math.random() * 0.00085;
      const wickDn = Math.random() * 0.00085;
      candles.push({
        open,
        high: Math.max(open, close) + wickUp,
        low: Math.min(open, close) - wickDn,
        close,
        vol: 0.25 + Math.random() * 0.75,
      });
      price = close;
      if (candles.length > MAX_BARS) candles.shift();
    };

    for (let i = 0; i < MAX_BARS; i++) pushSeedCandle();

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const calcEma = (period: number): number[] => {
      const k = 2 / (period + 1);
      const out: number[] = [];
      let prev = candles[0].close;
      for (let i = 0; i < candles.length; i++) {
        prev = i === 0 ? candles[i].close : candles[i].close * k + prev * (1 - k);
        out.push(prev);
      }
      return out;
    };

    const draw = (time: number) => {
      // Gentle real-time tick update on the active rightmost candle
      if (!prefersReduced) {
        tickAccum += 1;
        if (tickAccum % 4 === 0) {
          const last = candles[candles.length - 1];
          const delta = (Math.random() - 0.492) * 0.00038 + drift * 0.25;
          last.close = Math.max(0.85, last.close + delta);
          if (last.close > last.high) last.high = last.close;
          if (last.close < last.low) last.low = last.close;
          last.vol = Math.min(1.15, last.vol + Math.random() * 0.04);
          price = last.close;
          tickCount += 1;
          if (tickCount % 32 === 0) {
            pushSeedCandle();
          }
        }
      }

      // Background base
      ctx.clearRect(0, 0, width, height);
      const bgGrad = ctx.createLinearGradient(0, 0, width, height);
      if (dark) {
        bgGrad.addColorStop(0, '#05080f');
        bgGrad.addColorStop(0.55, '#08101c');
        bgGrad.addColorStop(1, '#060c14');
      } else {
        bgGrad.addColorStop(0, '#f1f5f9');
        bgGrad.addColorStop(1, '#e2e8f0');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Ambient radial glows
      const g1 = ctx.createRadialGradient(
        width * 0.2,
        height * 0.25,
        0,
        width * 0.2,
        height * 0.25,
        Math.max(width, height) * 0.55
      );
      g1.addColorStop(0, dark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(16, 185, 129, 0.10)');
      g1.addColorStop(1, 'transparent');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const g2 = ctx.createRadialGradient(
        width * 0.82,
        height * 0.72,
        0,
        width * 0.82,
        height * 0.72,
        Math.max(width, height) * 0.5
      );
      g2.addColorStop(0, dark ? 'rgba(14, 165, 233, 0.15)' : 'rgba(14, 165, 233, 0.10)');
      g2.addColorStop(1, 'transparent');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);

      // Subtle trading grid
      const gridColor = dark ? 'rgba(148, 163, 184, 0.06)' : 'rgba(15, 23, 42, 0.06)';
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      const stepY = Math.max(56, height / 9);
      const stepX = Math.max(72, width / 12);
      ctx.beginPath();
      for (let y = stepY; y < height; y += stepY) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      for (let x = stepX; x < width; x += stepX) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
      ctx.stroke();

      // Scale candles to viewport
      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of candles) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      const pad = Math.max(0.0005, (maxP - minP) * 0.22);
      minP -= pad;
      maxP += pad;
      const range = maxP - minP;

      const chartTop = height * 0.08;
      const chartBottom = height * 0.84;
      const chartH = chartBottom - chartTop;
      const volBottom = height * 0.96;
      const volMaxH = height * 0.14;

      const slotW = width / Math.max(1, candles.length);
      const bodyW = Math.max(3, Math.min(13, slotW * 0.56));
      const toY = (p: number) => chartBottom - ((p - minP) / range) * chartH;

      // Bollinger Band shaded envelope (20-bar)
      const upper: number[] = [];
      const lower: number[] = [];
      for (let i = 0; i < candles.length; i++) {
        const start = Math.max(0, i - 19);
        const slice = candles.slice(start, i + 1);
        const mean = slice.reduce((a, b) => a + b.close, 0) / slice.length;
        const variance = slice.reduce((a, b) => a + Math.pow(b.close - mean, 2), 0) / slice.length;
        const sd = Math.sqrt(variance);
        upper.push(mean + sd * 2.1);
        lower.push(mean - sd * 2.1);
      }

      ctx.beginPath();
      for (let i = 0; i < candles.length; i++) {
        const x = i * slotW + slotW * 0.5;
        if (i === 0) ctx.moveTo(x, toY(upper[i]));
        else ctx.lineTo(x, toY(upper[i]));
      }
      for (let i = candles.length - 1; i >= 0; i--) {
        const x = i * slotW + slotW * 0.5;
        ctx.lineTo(x, toY(lower[i]));
      }
      ctx.closePath();
      ctx.fillStyle = dark ? 'rgba(56, 189, 248, 0.055)' : 'rgba(14, 165, 233, 0.07)';
      ctx.fill();

      // Volume histogram
      for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        const bull = c.close >= c.open;
        const x = i * slotW + (slotW - bodyW) * 0.5;
        const vh = c.vol * volMaxH;
        ctx.fillStyle = bull
          ? dark
            ? 'rgba(16, 185, 129, 0.16)'
            : 'rgba(16, 185, 129, 0.18)'
          : dark
            ? 'rgba(244, 63, 94, 0.15)'
            : 'rgba(244, 63, 94, 0.16)';
        ctx.fillRect(x, volBottom - vh, bodyW, vh);
      }

      // Candlesticks
      for (let i = 0; i < candles.length; i++) {
        const c = candles[i];
        const bull = c.close >= c.open;
        const cx = i * slotW + slotW * 0.5;
        const yHigh = toY(c.high);
        const yLow = toY(c.low);
        const yOpen = toY(c.open);
        const yClose = toY(c.close);
        const top = Math.min(yOpen, yClose);
        const bHeight = Math.max(2, Math.abs(yClose - yOpen));

        ctx.strokeStyle = bull
          ? dark
            ? 'rgba(52, 211, 153, 0.65)'
            : 'rgba(16, 185, 129, 0.65)'
          : dark
            ? 'rgba(251, 113, 133, 0.62)'
            : 'rgba(225, 29, 72, 0.6)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(cx, yHigh);
        ctx.lineTo(cx, yLow);
        ctx.stroke();

        ctx.fillStyle = bull
          ? dark
            ? 'rgba(16, 185, 129, 0.72)'
            : 'rgba(16, 185, 129, 0.72)'
          : dark
            ? 'rgba(244, 63, 94, 0.68)'
            : 'rgba(225, 29, 72, 0.65)';
        ctx.fillRect(cx - bodyW * 0.5, top, bodyW, bHeight);
      }

      // EMA ribbons (9, 21, 50)
      const drawLine = (vals: number[], stroke: string, lineWidth: number) => {
        ctx.beginPath();
        for (let i = 0; i < vals.length; i++) {
          const x = i * slotW + slotW * 0.5;
          const y = toY(vals[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      drawLine(calcEma(50), dark ? 'rgba(167, 139, 250, 0.45)' : 'rgba(124, 58, 237, 0.4)', 1.5);
      drawLine(calcEma(21), dark ? 'rgba(251, 146, 60, 0.65)' : 'rgba(234, 88, 12, 0.55)', 1.75);
      drawLine(calcEma(9), dark ? 'rgba(56, 189, 248, 0.82)' : 'rgba(2, 132, 199, 0.72)', 2);

      // Live dashed price line + pulsing indicator dot
      const liveY = toY(price);
      const liveX = (candles.length - 1) * slotW + slotW * 0.5;
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = dark ? 'rgba(52, 211, 153, 0.55)' : 'rgba(16, 185, 129, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, liveY);
      ctx.lineTo(width, liveY);
      ctx.stroke();
      ctx.restore();

      const pulse = prefersReduced ? 0.5 : (Math.sin(time * 0.005) + 1) * 0.5;
      ctx.beginPath();
      ctx.arc(liveX, liveY, 6 + pulse * 10, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(16, 185, 129, ${0.28 - pulse * 0.18})`;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(liveX, liveY, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#34d399';
      ctx.fill();

      // Subtle vignette overlay for text legibility
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.15,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72
      );
      vig.addColorStop(0, dark ? 'rgba(6, 10, 18, 0.58)' : 'rgba(248, 250, 252, 0.52)');
      vig.addColorStop(1, dark ? 'rgba(4, 7, 13, 0.82)' : 'rgba(226, 232, 240, 0.76)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [dark]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none select-none z-0"
    />
  );
}
