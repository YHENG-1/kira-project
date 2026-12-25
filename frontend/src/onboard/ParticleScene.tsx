// The finish screen's particles, in the manner of Kira' (its WebGL scene: particles gather into "Building Your
// Dashboard." under a cyan-to-pink tint, then regroup into the logo under green). Kira's own canvas code and mark;
// nothing of Kira' scene is used. White particles are drawn on the dark page and a multiply-blended gradient over
// the canvas colours them, as Kira tints its scene.
import React, { useEffect, useRef } from "react";

export type ParticlePhase = "text" | "logo";

const KIRA_MARK = "M5 3v14M15 3.5 8 10l7 6.5"; // the KiraMark path (20x20 viewBox)

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  seed: number;
  size: number;
}

/** Points covering whatever `draw` paints, sampled on a grid with a little jitter. */
function sample(w: number, h: number, gap: number, draw: (ctx: CanvasRenderingContext2D) => void): [number, number][] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return [];
  draw(ctx);
  const data = ctx.getImageData(0, 0, w, h).data;
  const out: [number, number][] = [];
  for (let y = 0; y < h; y += gap) {
    for (let x = 0; x < w; x += gap) {
      if (data[(y * w + x) * 4 + 3] > 128) out.push([x + (Math.random() - 0.5) * gap, y + (Math.random() - 0.5) * gap]);
    }
  }
  return out;
}

function textPoints(w: number, h: number, gap: number): [number, number][] {
  const size = Math.max(36, Math.min(w * 0.085, h * 0.16));
  return sample(w, h, gap, (ctx) => {
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `500 ${size}px Avenir, Helvetica, Arial, sans-serif`;
    ctx.fillText("Building Your", w / 2, h / 2 - size * 0.55);
    ctx.fillText("Dashboard.", w / 2, h / 2 + size * 0.55);
  });
}

function logoPoints(w: number, h: number, gap: number): [number, number][] {
  const box = Math.min(w, h) * 0.34;
  return sample(w, h, gap, (ctx) => {
    ctx.translate(w / 2 - box / 2, h / 2 - box / 2);
    ctx.scale(box / 20, box / 20);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(new Path2D(KIRA_MARK));
  });
}

export const ParticleScene: React.FC<{ phase: ParticlePhase }> = ({ phase }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  const retarget = useRef<(p: ParticlePhase) => void>(() => undefined);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let parts: P[] = [];
    let frame = 0;
    let raf = 0;

    const targetsFor = (p: ParticlePhase) => {
      const gap = Math.max(3, Math.round(Math.min(w, h) / 260));
      return p === "text" ? textPoints(w, h, gap) : logoPoints(w, h, Math.max(2, gap - 1));
    };
    const assign = (p: ParticlePhase) => {
      const pts = targetsFor(p);
      if (!pts.length) return;
      // Shuffle so particles cross the screen to their new places, as Kira' do between scenes.
      for (let i = pts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pts[i], pts[j]] = [pts[j], pts[i]];
      }
      while (parts.length < pts.length) {
        // New particles arrive from just outside the screen.
        const a = Math.random() * Math.PI * 2;
        const r = Math.max(w, h) * (0.6 + Math.random() * 0.4);
        parts.push({ x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r, vx: 0, vy: 0, tx: 0, ty: 0, seed: Math.random() * 1000, size: 0.8 + Math.random() * 1.3 });
      }
      parts.forEach((q, i) => {
        const [tx, ty] = pts[i % pts.length];
        q.tx = tx;
        q.ty = ty;
        if (reduced) {
          q.x = tx;
          q.y = ty;
        }
      });
      if (parts.length > pts.length * 1.15) parts = parts.slice(0, Math.round(pts.length * 1.15));
    };
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
      assign(phaseRef.current);
    };
    retarget.current = (p) => {
      phaseRef.current = p;
      assign(p);
    };
    resize();
    window.addEventListener("resize", resize);

    const tick = () => {
      frame++;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Opaque, so the multiply tint above only colours the particles.
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#06000e";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#fff";
      const t = frame / 60;
      for (const q of parts) {
        // A spring to its place, damped, plus a small wandering force so the shape never quite settles.
        const ax = (q.tx - q.x) * 0.045 + Math.sin(t * 1.3 + q.seed) * 0.03;
        const ay = (q.ty - q.y) * 0.045 + Math.cos(t * 1.1 + q.seed * 1.7) * 0.03;
        q.vx = (q.vx + ax) * 0.84;
        q.vy = (q.vy + ay) * 0.84;
        q.x += q.vx;
        q.y += q.vy;
        const flicker = 0.55 + 0.45 * Math.sin(t * 2 + q.seed);
        ctx.globalAlpha = flicker;
        ctx.fillRect(q.x, q.y, q.size, q.size);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    if (phaseRef.current !== phase) retarget.current(phase);
  }, [phase]);

  return (
    <div className="kp-particles" aria-hidden="true">
      <canvas ref={canvas} />
      <div className={`kp-particles-tint ${phase === "logo" ? "green" : ""}`} />
    </div>
  );
};
