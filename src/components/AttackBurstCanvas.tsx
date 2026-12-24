import { useEffect, useRef } from "react";
import type { QuestionWaveKey } from "../lib/questions";

interface AttackBurstCanvasProps {
  /** 増えるたびにパーティクルを1回発射 */
  burstKey: number;
  wave: QuestionWaveKey;
  critical: boolean;
  isBoss: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
}

const WAVE_PALETTES: Record<QuestionWaveKey, string[]> = {
  meaning: ["#ffffff", "#e0f2fe", "#7dd3fc", "#38bdf8", "#0ea5e9"],
  synonym: ["#ffffff", "#ede9fe", "#c4b5fd", "#a78bfa", "#7c3aed"],
  antonym: ["#ffffff", "#fef3c7", "#fdba74", "#fb923c", "#ea580c"],
  fill_blank: ["#ffffff", "#d1fae5", "#6ee7b7", "#34d399", "#059669"],
  boss: ["#ffffff", "#fef08a", "#fda4af", "#fb7185", "#f43f5e"],
};

/**
 * 正解時に敵の周囲へドット調の火花パーティクルを飛ばす軽量 Canvas 2D レイヤー。
 */
export function AttackBurstCanvas({ burstKey, wave, critical, isBoss }: AttackBurstCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (burstKey === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = width / 2;
    const cy = height / 2;
    const palette = critical ? ["#ffffff", "#fef08a", "#fde047", "#facc15", ...WAVE_PALETTES[wave]] : WAVE_PALETTES[wave];
    const count = isBoss ? 80 : critical ? 62 : 44;
    const speedBase = isBoss ? 520 : critical ? 440 : 370;

    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
      const speed = speedBase * (0.4 + Math.random() * 0.95);
      const isShard = Math.random() < 0.38;
      particles.push({
        x: cx + (Math.random() - 0.5) * 34,
        y: cy + (Math.random() - 0.5) * 22,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (isShard ? 70 : 25),
        size: isShard ? 9 + Math.random() * 7 : 5 + Math.random() * 5,
        color: palette[Math.floor(Math.random() * palette.length)],
        life: 0,
        maxLife: 0.48 + Math.random() * 0.32,
        gravity: isShard ? 460 : 140,
      });
    }

    let last = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, width, height);

      let alive = 0;
      for (const p of particles) {
        p.life += dt;
        if (p.life >= p.maxLife) continue;
        alive++;

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.97;
        p.vy = p.vy * 0.975 + p.gravity * dt;

        const t = p.life / p.maxLife;
        const alpha = 1 - Math.pow(t, 2.2);
        const s = Math.max(3, Math.round(p.size * (1 - t * 0.38)));

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x - s / 2), Math.round(p.y - s / 2), s, s);
      }
      ctx.globalAlpha = 1;

      if (alive > 0) {
        rafId = window.requestAnimationFrame(render);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [burstKey, critical, isBoss, wave]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none absolute -inset-x-28 -inset-y-24 z-30 w-[calc(100%+14rem)] h-[calc(100%+12rem)]"
      aria-hidden="true"
    />
  );
}
