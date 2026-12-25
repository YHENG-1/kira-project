import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Hover-to-copy amount wrapper matching Kira CopyableAmount (white circle pill fades in smoothly on hover). */
export const CopyableAmount: React.FC<{
  copyText?: string;
  placement?: "inline" | "overlay";
  className?: string;
  children: React.ReactNode;
}> = ({ copyText, placement = "inline", className = "", children }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2500);
    return () => clearTimeout(t);
  }, [copied]);

  if (!copyText) return <>{children}</>;

  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard?.writeText(copyText);
      setCopied(true);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <span className={`ka-copy-amt ${placement === "overlay" ? "overlay" : ""} ${className}`.trim()}>
      <span className="ka-copy-pill-wrap">
        <button
          type="button"
          className={`ka-copy-pill ${copied ? "copied" : ""}`}
          aria-label={copied ? "Amount copied" : "Copy amount"}
          title={copied ? "Copied" : "Copy amount"}
          onClick={copy}
        >
          {copied ? <Check size={12} strokeWidth={2.4} /> : <Copy size={11} strokeWidth={2.1} />}
        </button>
      </span>
      {children}
    </span>
  );
};
