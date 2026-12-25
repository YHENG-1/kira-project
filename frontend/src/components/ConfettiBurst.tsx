import React, { useEffect, useRef } from "react";

const COLORS = ["#2490CE", "#33BDD0", "#5E5BE9", "#32497F", "#71F5BB"];

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vRot: number;
  color: string;
  alpha: number;
};

/** Full-screen confetti cannon fired on major milestones like closing a period (matches Kira Confetti). */
export const ConfettiBurst: React.FC<{ active: boolean; onDone?: () => void }> = ({ active, onDone }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      onDone?.();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const particles: Particle[] = [];
    const spawn = (originX: number, originY: number, dirX: number) => {
      for (let i = 0; i < 65; i++) {
        const speed = 5 + Math.random() * 11;
        const spread = (Math.random() - 0.5) * 1.1;
        particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(spread) * speed * dirX + (Math.random() - 0.5) * 3,
          vy: -6 - Math.random() * 9,
          w: 6 + Math.random() * 5,
          h: 5 + Math.random() * 6,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.25,
          color: COLORS[i % COLORS.length],
          alpha: 1,
        });
      }
    };
    spawn(24, window.innerHeight * 0.34, 1);
    spawn(window.innerWidth - 24, window.innerHeight * 0.34, -1);

    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.985;
        p.vy += 0.36;
        p.rot += p.vRot;
        if (elapsed > 1700) p.alpha = Math.max(0, 1 - (elapsed - 1700) / 800);
        if (p.alpha <= 0) continue;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (elapsed < 2550) {
        raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        onDone?.();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, onDone]);

  if (!active) return null;
  return <canvas ref={canvasRef} aria-hidden="true" style={{ position: "fixed", inset: 0, width: "100vw", height: "100vh", pointerEvents: "none", zIndex: 95 }} />;
};
