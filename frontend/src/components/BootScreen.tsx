import React, { useEffect } from "react";
import { KiraMark } from "./KiraMark";

interface BootScreenProps {
  /** Override Kira' default 250ms delay so sub-250ms boots never flash the logo. */
  immediate?: boolean;
  delayMs?: number;
  label?: string;
}

// Shown while the app loads or waits on a session check. Mirrors Kira' Loaders module:
// hidden for the first 250ms via CSS animation-delay so fast transitions stay flicker-free.
export const BootScreen: React.FC<BootScreenProps> = ({
  immediate = false,
  delayMs = 250,
  label = "Loading Kira",
}) => {
  useEffect(() => {
    if (typeof document === "undefined" || !document.head) return;
    let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const created = !meta;
    const prev = meta?.getAttribute("content") ?? null;
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "theme-color");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", "#B8D2E5");
    return () => {
      if (!meta) return;
      if (created) meta.parentNode?.removeChild(meta);
      else if (prev !== null) meta.setAttribute("content", prev);
      else meta.removeAttribute("content");
    };
  }, []);

  const delay = immediate ? "0s" : `${delayMs}ms`;

  return (
    <div className="kira-boot" role="status" aria-label={label}>
      <span
        className="kira-boot-reveal"
        style={{ "--delay": delay } as React.CSSProperties}
      >
        <span className="kira-boot-mark">
          <KiraMark size={60} color="#32497f" />
        </span>
      </span>
    </div>
  );
};
