// Kira' Custom Reports (Financials → Custom Reports, /@entity/reports/<year>/month/<n>), read from Kira' code and
// measured live 2026-11-20: the period's report packages as 340x300 cover cards (a DRAFT watermark on drafts, the
// title, the period, "Created|Published|Updated by <name> on <date>", the scheduled-publish badge, View / Resume
// Editing on hover, ⋮ Duplicate Report… / Delete Report…), or a ghosted "Custom Report" card with Run Report; Run Report
// in the period band (with Scheduled Reports… for a firm working in a client's books).
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, ApiError } from "../api";
import type { Period } from "../routing";
import { DSvgChevronDownSolid, DSvgDotsVerticalSolid, DSvgPlus } from "../components/KiraPageIcons";
import type { Schedule } from "../components/ReportSchedule";
import "./custom-reports.css";

export type ReportKind = "profit_and_loss" | "balance_sheet" | "cash_flow";
export interface ReportPackageInfo {
  id: string;
  title: string;
  interval: "month" | "quarter" | "year";
  period_start: string;
  period_end: string;
  period_name: string;
  status: "draft" | "published";
  published_as_draft: boolean;
  creation_method: "manual" | "auto";
  kinds: ReportKind[];
  author: string;
  prepared_by: string;
  created_at: string;
  updated_at: string;
  draft_published_at: string | null;
  published_at: string | null;
}
interface ListResponse {
  period: { interval: string; year: number; index: number; name: string; start: string; end: string };
  packages: ReportPackageInfo[];
  affiliated: boolean;
  can_create: boolean;
  schedules: Record<"month" | "quarter", Schedule> | null;
}

export const KIND_INFO: { kind: ReportKind; title: string; hint: string }[] = [
  { kind: "profit_and_loss", title: "Profit and Loss", hint: "Breakdown of revenue, costs, and expenses incurred" },
  { kind: "balance_sheet", title: "Balance Sheet", hint: "Breakdown of assets, liabilities, and shareholder equity" },
  { kind: "cash_flow", title: "Cash Flow", hint: "Breakdown of cash and cash equivalents entering or leaving" },
];

const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "Unable to create report. Please try again.");
const fmtDay = (iso: string) => {
  const d = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
};
/** Kira' "Last F." (abbreviateLast) */
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts.slice(0, -1).join(" ")} ${parts[parts.length - 1][0]}.` : name || "Kira";
};

/** Kira' card badge for a scheduled draft: when it will be shared next ("Scheduled for 12/08" or "today"). */
export function scheduledFor(p: ReportPackageInfo, s: Schedule | undefined): string | null {
  if (p.creation_method !== "auto" || !s?.auto_create_draft) return null;
  const end = new Date(`${p.period_end}T00:00:00`);
  const after = new Date(end.getFullYear(), end.getMonth() + 1, 1);
  const label = (day: number) => {
    const d = new Date(after.getFullYear(), after.getMonth(), day);
    return d <= new Date() ? "today" : `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
  };
  if (p.status === "draft") return s.auto_publish_draft ? label(s.auto_publish_draft_day) : s.auto_publish_final ? label(s.auto_publish_final_day) : null;
  if (p.published_as_draft && s.auto_publish_final) return label(s.auto_publish_final_day);
  return null;
}

const periodQuery = (p: Period) => `interval=${p.type}&year=${p.year}&index=${p.value}`;

// ---------------------------------------------------------------- Run Report
export const RunReportModal: React.FC<{ period: Period; onClose: () => void; onCreated: (p: ReportPackageInfo) => void }> = ({ period, onClose, onCreated }) => {
  const [kinds, setKinds] = useState<ReportKind[]>(KIND_INFO.map((k) => k.kind));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = (k: ReportKind) => setKinds((v) => (v.includes(k) ? v.filter((x) => x !== k) : [...v, k]));
  return (
    <div className="cr-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="cr-modal" role="dialog" aria-label="Run Report">
        <div className="cr-modal-head">Run Report</div>
        <div className="cr-modal-body">
          <div className="cr-kinds">
            {KIND_INFO.map((k) => (
              <label key={k.kind} className={`cr-kind ${kinds.includes(k.kind) ? "on" : ""}`}>
                <input type="checkbox" checked={kinds.includes(k.kind)} onChange={() => toggle(k.kind)} />
                <span>
                  <b>{k.title}</b>
                  <small>{k.hint}</small>
                </span>
              </label>
            ))}
          </div>
          {error && <div className="cr-error" role="alert">{error}</div>}
        </div>
        <div className="cr-modal-foot">
          <button type="button" className="cr-btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="cr-btn primary"
            disabled={busy || !kinds.length}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                onCreated(await api<ReportPackageInfo>("/api/reports", { method: "POST", body: JSON.stringify({ interval: period.type, year: period.year, index: period.value, kinds }) }));
              } catch (e) {
                setError(errorText(e));
                setBusy(false);
              }
            }}
          >
            {busy ? "Creating…" : "Run"}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- the page
export const CustomReportsView: React.FC<{
  period: Period;
  bandSlot: HTMLElement | null;
  /** Opens a report; `edit` opens it in the builder (a new or duplicated report, as on Kira). */
  onOpen: (id: string, edit?: boolean) => void;
  onScheduled: () => void;
}> = ({ period, bandSlot, onOpen, onScheduled }) => {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [menu, setMenu] = useState(false);
  const [deleting, setDeleting] = useState<ReportPackageInfo | null>(null);
  const load = useCallback(() => {
    api<ListResponse>(`/api/reports?${periodQuery(period)}`).then(setData, (e) => setError(errorText(e)));
  }, [period.type, period.year, period.value]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const canSchedule = !!data?.affiliated && !!data?.can_create;
  const band = bandSlot
    ? createPortal(
        data?.can_create ? (
          <div className="cr-split">
            <button type="button" className={`cr-run ${canSchedule ? "split" : ""}`} onClick={() => setRunning(true)}>
              <DSvgPlus size={20} /> Run Report
            </button>
            {canSchedule && (
              <>
                <button type="button" className="cr-run-more" aria-label="More" onClick={() => setMenu((v) => !v)}>
                  <DSvgChevronDownSolid size={20} />
                </button>
                {menu && (
                  <div className="cr-menu" role="menu" onMouseLeave={() => setMenu(false)}>
                    <button type="button" role="menuitem" onClick={() => (setMenu(false), onScheduled())}>
                      Scheduled Reports…
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null,
        bandSlot
      )
    : null;

  return (
    <div className="cr-page">
      {band}
      {error && <div className="cr-error" role="alert">{error}</div>}
      <div className="cr-grid">
        {!data ? (
          <div className="cr-card cr-skeleton" />
        ) : data.packages.length ? (
          data.packages.map((p) => (
            <ReportCard
              key={p.id}
              p={p}
              badge={scheduledFor(p, data.schedules?.[p.interval as "month" | "quarter"])}
              canEdit={data.can_create}
              onOpen={() => onOpen(p.id)}
              onDuplicate={async () => {
                const copy = await api<ReportPackageInfo>(`/api/reports/${p.id}/duplicate`, { method: "POST" });
                onOpen(copy.id, true);
              }}
              onDelete={() => setDeleting(p)}
            />
          ))
        ) : (
          <div className="cr-card ghosted">
            <div className="cr-card-head">
              <span className="cr-card-title">{data.period.name}</span>
              <span className="cr-card-sub">Custom Report</span>
            </div>
            {data.can_create && (
              <div className="cr-card-center">
                <button type="button" className="cr-btn primary" onClick={() => setRunning(true)}>
                  <DSvgPlus size={20} />
                  Run Report
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {running && <RunReportModal period={period} onClose={() => setRunning(false)} onCreated={(p) => onOpen(p.id, true)} />}
      {deleting && (
        <div className="cr-overlay" role="presentation">
          <div className="cr-modal cr-alert" role="alertdialog" aria-label="Delete Report">
            <div className="cr-modal-head">Delete Report</div>
            <div className="cr-modal-body">
              Are you sure you would like to permanently delete <b>{deleting.title}</b>?
            </div>
            <div className="cr-modal-foot">
              <button type="button" className="cr-btn ghost" onClick={() => setDeleting(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="cr-btn error"
                onClick={async () => {
                  await api(`/api/reports/${deleting.id}`, { method: "DELETE" }).catch(() => undefined);
                  setDeleting(null);
                  load();
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const ReportCard: React.FC<{
  p: ReportPackageInfo;
  badge: string | null;
  canEdit: boolean;
  onOpen: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}> = ({ p, badge, canEdit, onOpen, onDuplicate, onDelete }) => {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [menu]);
  const when = p.published_at || p.draft_published_at || p.updated_at;
  const verb = p.updated_at === p.created_at ? (p.status === "published" ? "Published" : "Created") : p.status === "published" ? "Published" : "Updated";
  const draft = p.status === "draft";
  return (
    <div className="cr-card report-package-item-container">
      {draft && <div className="cr-watermark">DRAFT</div>}
      <div className="cr-card-head">
        <div className="cr-card-titlerow">
          <a
            className="cr-card-title"
            href={`report/${p.id}`}
            onClick={(e) => {
              e.preventDefault();
              onOpen();
            }}
          >
            {p.title}
          </a>
          {canEdit && (
            <div className="cr-card-menu" ref={ref}>
              <button type="button" className="cr-dots" aria-label="Report actions" onClick={() => setMenu((v) => !v)}>
                <DSvgDotsVerticalSolid size={16} />
              </button>
              {menu && (
                <div className="cr-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => (setMenu(false), onDuplicate())}>
                    Duplicate Report…
                  </button>
                  <button type="button" role="menuitem" onClick={() => (setMenu(false), onDelete())}>
                    Delete Report…
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <span className="cr-card-sub">{p.period_name}</span>
        <span className="cr-card-meta">
          {verb} by {shortName(p.author)} on {fmtDay(when)}
        </span>
        {(badge || (p.status === "published" && p.published_as_draft)) && (
          <div className="cr-card-badges">
            {p.status === "published" && p.published_as_draft && <span className="cr-badge">Draft shared</span>}
            {badge && <span className="cr-badge">Scheduled for {badge}</span>}
          </div>
        )}
      </div>
      <div className="cr-card-actions">
        <button type="button" className="cr-btn primary wide" onClick={onOpen}>
          {draft && canEdit ? "Resume Editing" : "View"}
        </button>
      </div>
    </div>
  );
};
