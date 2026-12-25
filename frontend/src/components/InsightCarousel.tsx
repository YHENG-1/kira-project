import React, { useEffect, useRef, useState } from "react";
import { Stars02 } from "@untitled-ui/icons-react";
import { api } from "../api";
import "./insight-carousel.css";

/** Kira' "Did you know?" carousel under the Revenue and Expenses Overview chart (measured 2026-11-21).
 *
 * The sentences are rule-based (Kira' ListInsights, ruleType "Delta"; Kira's /api/scene-insights), not AI-written.
 * Card: rgb(232,236,255), radius 8, padding 16, a 32px white round icon, "Did you know?" 14/800 in a blue→violet
 * gradient, the sentence 14px/350 on 23px lines; amounts 14/700 teal (#00A69C) when good, orange (#FB902F) when bad;
 * categories and parties as chips (15px icon, 14/800 name).
 * Motion: the active dash (50×4, rgba(120,162,244,.3), radius 4) fills teal over 10s ease-in-out; then the strip
 * slides to the next sentence in ~0.7s and loops (a copy of the first slide follows the last, so it never rewinds). */

type Part =
  | { text: string; kind?: undefined }
  | { kind: "pct"; value: number; good: boolean }
  | { kind: "money"; value: number; good: boolean; compact?: boolean }
  | { kind: "category"; id: number | null; name: string }
  | { kind: "party"; id: number; name: string; color?: string | null }
  | { kind: "location"; id: string; name: string };
export interface Insight {
  parts: Part[];
}

const CHIP_COLORS = ["#26cd73", "#79b355", "#7597e8", "#ee7672", "#2490ce", "#a77bdc", "#f5a623"];
const chipColor = (name: string, color?: string | null) => color || CHIP_COLORS[[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % CHIP_COLORS.length];
const whole = (v: number) => `RM ${Math.round(v).toLocaleString("en-US")}`;
// Kira writes compact amounts with a small-capital K/M ("$25ᴋ").
const compact = (v: number) => (v >= 1e6 ? `RM ${Math.round(v / 1e6)}ᴍ` : v >= 1000 ? `RM ${Math.round(v / 1000)}ᴋ` : `RM ${Math.round(v)}`);

export const InsightCarousel: React.FC<{
  scene?: "revenue" | "expenses";
  /** Sentences worked out by the page itself (a location's page), instead of the scene's. */
  given?: Insight[];
  onLocation?: (id: string) => void;
  interval: "month" | "quarter" | "year";
  end: string;
  onCategory?: (id: number, name: string) => void;
  onParty?: (id: number) => void;
}> = ({ scene, given, onLocation, interval, end, onCategory, onParty }) => {
  const [items, setItems] = useState<Insight[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [animate, setAnimate] = useState(true);
  const [tick, setTick] = useState(0);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setItems(given || null);
    setIdx(0);
    if (given || !scene) return;
    api<Insight[]>(`/api/scene-insights?scene=${scene}&interval=${interval}&end=${end}`).then(
      (r) => live && setItems(r),
      () => live && setItems([])
    );
    return () => {
      live = false;
    };
  }, [scene, interval, end, given]);

  if (!items || items.length === 0) return null;
  const n = items.length;
  const shown = idx % n;
  const go = (i: number) => {
    setAnimate(true);
    setIdx(i);
    setTick((t) => t + 1);
  };
  // After sliding onto the copy of the first slide, jump back to the real one without motion.
  const onSlid = (e: React.TransitionEvent) => {
    if (e.target !== strip.current || idx < n) return;
    setAnimate(false);
    setIdx(0);
    requestAnimationFrame(() => requestAnimationFrame(() => setAnimate(true)));
  };

  const render = (p: Part, k: number) => {
    if ("text" in p) return <React.Fragment key={k}>{p.text}</React.Fragment>;
    if (p.kind === "pct")
      return (
        <span key={k} className={`ic-num ${p.good ? "good" : "bad"}`}>
          {p.value.toFixed(2)}%
        </span>
      );
    if (p.kind === "money")
      return (
        <span key={k} className={`ic-num ${p.good ? "good" : "bad"}`}>
          {p.compact ? compact(p.value) : whole(p.value)}
        </span>
      );
    if (p.kind === "location")
      return (
        <a key={k} className="ic-chip" role="button" onClick={() => onLocation?.(p.id)}>
          {/* Kira' SvgMarkerPin02 */}
          <svg className="ic-cat" viewBox="0 0 24 24" width={15} height={15} fill="none" aria-hidden="true">
            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 12.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 22c4-4 8-7.582 8-12a8 8 0 1 0-16 0c0 4.418 4 8 8 12Z" />
          </svg>
          <b>{p.name}</b>
        </a>
      );
    if (p.kind === "category")
      return (
        <a
          key={k}
          className={`ic-chip ${p.id ? "" : "plain"}`}
          role={p.id ? "button" : undefined}
          onClick={() => p.id && onCategory?.(p.id, p.name)}
        >
          <svg className="ic-cat" viewBox="0 0 24 24" width={15} height={15} fill="none" aria-hidden="true">
            <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9M18.5 3v4h-4M5.5 21v-4h4" />
          </svg>
          <b>{p.name}</b>
        </a>
      );
    return (
      <a key={k} className="ic-chip" role="button" onClick={() => onParty?.(p.id)}>
        <span className="ic-party" style={{ background: chipColor(p.name, p.color) }}>
          {p.name.charAt(0).toUpperCase()}
        </span>
        <b>{p.name}</b>
      </a>
    );
  };

  const slides = [...items, items[0]];
  return (
    <div className="ic">
      <div className="ic-viewport">
        <div
          ref={strip}
          className="ic-strip"
          style={{ transform: `translateX(-${idx * 100}%)`, transition: animate ? undefined : "none" }}
          onTransitionEnd={onSlid}
        >
          {slides.map((it, i) => (
            <div className="ic-slide" key={i} aria-hidden={i !== idx}>
              <div className="ic-card">
                <span className="ic-icon" aria-hidden="true">
                  <Stars02 width={18} height={18} />
                </span>
                <div className="ic-copy">
                  <div className="ic-title">Did you know?</div>
                  <div className="ic-text">{it.parts.map(render)}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {n > 1 && (
        <div className="ic-dots" role="tablist" aria-label="Insights">
          {items.map((_, i) => (
            <button
              type="button"
              role="tab"
              key={i === shown ? `on-${tick}` : `off-${i}`}
              aria-selected={i === shown}
              aria-label={`Insight ${i + 1} of ${n}`}
              className={`ic-dot ${i === shown ? "on" : ""}`}
              onClick={() => go(i)}
              onAnimationEnd={() => i === shown && go(idx + 1)}
            />
          ))}
        </div>
      )}
    </div>
  );
};
