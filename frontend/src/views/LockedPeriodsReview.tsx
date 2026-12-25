import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, BookOpen01, ChevronRight, DotsVertical, Edit05, Eye, Lock01, ShieldTick, SlashCircle01 } from "@untitled-ui/icons-react";
import { api, fmtCurrency } from "../api";
import { listCategories } from "../graphql/categories";
import { listDimensions, listParties } from "../graphql/books";
import { Picker, PickOption } from "./CategoriesView";
import { CategorySelect } from "./SchedulePage";
import { PersonAvatar } from "../org/EntityMenu";
import "./locked-periods.css";

/** Kira' Checklist → Locked Periods (cpr spec, 2026-11-21): "Lock Books Proposals" and "Transaction Proposals", a
 * detail panel per proposal (Original / Proposal for a lock date; field changes for an edit), Reject… / Approve
 * (Preview Deletion → Approve Deletion for a delete), the Reject Changes modal, and the author's Cancel. */

interface Change {
  id: string;
  kind: string;
  field?: string;
  label: string;
  current: any;
  proposed: any;
  override?: any;
  status: string;
  rejection_reason?: string;
  edit_reason?: string;
}
interface Req {
  id: string;
  kind: "date" | "create" | "edit" | "delete" | "match" | "unmatch";
  label: string;
  heading: string;
  status: string;
  author: { name: string; email: string };
  mine: boolean;
  reason: string;
  rejection_reason: string;
  transaction_id: number | null;
  affected_date: string | null;
  summary: { title?: string; party?: string; amount?: number; date?: string; current?: string | null; proposed?: string | null };
  changes: Change[];
  created_at: string;
  resolved_by: string;
}
interface Listing {
  dates: Req[];
  transactions: Req[];
  can_approve: boolean;
  locked_through: string | null;
  approvers: { id: number; name: string; email?: string }[];
  business?: string;
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const shortDay = (iso?: string | null) => (iso ? `${SHORT[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}` : "");
const longDay = (iso?: string | null) => (iso ? `${LONG[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}` : "No locked date");
const monthOf = (iso?: string | null) => (iso ? `${SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
const shortName = (n: string) => {
  const [a, ...r] = (n || "").split(/\s+/);
  return r.length ? `${a} ${r[r.length - 1][0]}.` : a;
};
// People get their profile avatar (as in the profile menu); Kira shows each person's own avatar here too.
const Avatar: React.FC<{ name: string; email?: string; size?: number }> = ({ name, email, size = 18 }) => (
  <PersonAvatar name={name} email={email} size={size} />
);
// The day in the viewer's time zone ("November 20, 2026"), as Kira shows when a proposal was made.
const localDay = (iso: string) => {
  const d = new Date(iso.endsWith("Z") || /[+-]\d\d:\d\d$/.test(iso) ? iso : `${iso}Z`);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const show = (v: any) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? fmtCurrency(v) : String(v));

export const LockedPeriodsReview: React.FC<{ onChanged: (m: string) => void; onError: (m: string) => void; onOpenTransaction?: (id: number) => void }> = ({
  onChanged,
  onError,
  onOpenTransaction,
}) => {
  const [data, setData] = useState<Listing | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [rejectedFields, setRejectedFields] = useState<Set<string>>(new Set());
  // Kira' per-field menu (a vertical-dots button) -> Edit... / Reject... dialogs.
  const [fieldMenu, setFieldMenu] = useState<string | null>(null);
  const [fieldDialog, setFieldDialog] = useState<{ change: Change; mode: "edit" | "reject" } | null>(null);
  const [fieldValue, setFieldValue] = useState<any>("");
  const [accounts, setAccounts] = useState<any[] | null>(null);
  // Customer/vendor, department and location choices for Edit… (loaded when it opens).
  const [pickOptions, setPickOptions] = useState<PickOption[] | null>(null);
  const loadPicks = (field?: string) => {
    setPickOptions(null);
    const chip = (name: string) => (
      <span className="lpr-pick-chip" aria-hidden="true">
        {(name || "?").charAt(0).toUpperCase()}
      </span>
    );
    if (field === "party_id")
      listParties().then(
        (ps: any[]) =>
          setPickOptions(
            (ps || [])
              .filter((p) => !p.archived)
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => ({ value: String(p.id), label: p.name, sub: p.kind ? p.kind.charAt(0).toUpperCase() + p.kind.slice(1) : undefined, icon: chip(p.name) }))
          ),
        () => setPickOptions([])
      );
    else if (field === "department_id" || field === "location_id")
      listDimensions(field === "department_id" ? "department" : "location").then(
        (ds: any[]) => {
          const kids = new Map<number | null, any[]>();
          const ids = new Set((ds || []).map((d) => d.id));
          for (const d of ds || []) {
            const parent = d.parent_id && ids.has(d.parent_id) ? d.parent_id : null;
            kids.set(parent, [...(kids.get(parent) || []), d]);
          }
          const out: PickOption[] = [];
          const walk = (d: any, depth: number) => {
            out.push({ value: String(d.id), label: d.name, depth });
            (kids.get(d.id) || []).sort((a, b) => a.name.localeCompare(b.name)).forEach((k) => walk(k, depth + 1));
          };
          (kids.get(null) || []).sort((a, b) => a.name.localeCompare(b.name)).forEach((d) => walk(d, 0));
          setPickOptions(out);
        },
        () => setPickOptions([])
      );
  };
  useEffect(() => {
    if (!fieldMenu) return;
    const close = () => setFieldMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [fieldMenu]);
  useEffect(() => {
    api<Listing>("/api/closed-period-requests").then(
      (d) => {
        setData(d);
        setPicked((p) => (p && [...d.dates, ...d.transactions].some((r) => r.id === p) ? p : d.dates[0]?.id || d.transactions[0]?.id || null));
      },
      (e) => onError(e instanceof Error ? e.message : "Couldn't load the proposals.")
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);
  const all = useMemo(() => [...(data?.dates || []), ...(data?.transactions || [])], [data]);
  const req = all.find((r) => r.id === picked) || null;
  useEffect(() => {
    setPreviewing(false);
    setRejectedFields(new Set());
  }, [picked]);

  const act = async (path: string, body?: any, ok?: string) => {
    if (!req) return;
    setBusy(true);
    try {
      await api(`/api/closed-period-requests/${req.id}/${path}`, { method: "POST", body: body ? JSON.stringify(body) : undefined });
      if (ok) onChanged(ok);
      setRejecting(false);
      setNonce((n) => n + 1);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't update the proposal.");
    } finally {
      setBusy(false);
    }
  };

  const fieldAct = async (c: Change, body: any, ok: string) => {
    if (!req) return;
    setBusy(true);
    try {
      await api(`/api/closed-period-requests/${req.id}/changes/${c.id}/resolve`, { method: "POST", body: JSON.stringify(body) });
      onChanged(ok);
      setFieldDialog(null);
      setNonce((n) => n + 1);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't update the proposal.");
    } finally {
      setBusy(false);
    }
  };

  const row = (r: Req) => (
    <button key={r.id} type="button" className={`lpr-row ${picked === r.id ? "active" : ""}`} onClick={() => setPicked(r.id)}>
      <span className="lpr-row-date">{shortDay(r.created_at.slice(0, 10))}</span>
      {/* Kira: a lock-date proposal is shown as the business (its square logo and name). */}
      {r.kind === "date" ? (
        <span className="lpr-logo biz">{(data?.business || "?").charAt(0).toUpperCase()}</span>
      ) : (
        <span className="lpr-logo">{(r.summary.title || "?").charAt(0).toUpperCase()}</span>
      )}
      <span className="lpr-row-name">
        <b>{r.kind === "date" ? data?.business || "Lock Period" : r.summary.title || "Transaction"}</b>
        <small>{r.kind === "date" ? r.label : r.reason || r.label}</small>
      </span>
      {r.kind === "date" ? (
        <Lock01 width={18} height={18} className="lpr-row-lock" />
      ) : (
        <>
          <span className="lpr-chip">
            <BookOpen01 width={14} height={14} /> {r.label} for {monthOf(r.affected_date || r.summary.date)}
          </span>
          <b className="lpr-row-amt">{r.summary.amount != null ? fmtCurrency(Number(r.summary.amount)) : ""}</b>
        </>
      )}
      <ChevronRight width={16} height={16} className="lpr-row-go" />
    </button>
  );

  const section = (title: string, rows: Req[]) => (
    <div className="lpr-section">
      <div className="lpr-section-head">
        <b>{title}</b>
        <span className="lpr-count">{rows.length}</span>
      </div>
      {rows.length ? rows.map(row) : <div className="lpr-empty">You're all caught up!</div>}
    </div>
  );

  const canApprove = Boolean(data?.can_approve);
  const approveLabel = req?.kind === "delete" ? "Approve Deletion" : "Approve";

  return (
    <>
      <section className="ck-pane ck-center lpr-center">
        <header className="ck-center-head">
          <div className="ck-center-title">
            <ShieldTick width={20} height={20} />
            Locked Periods
          </div>
        </header>
        <div className="lpr-body">
          {!data ? (
            <div className="lpr-empty">Loading…</div>
          ) : (
            <>
              {section("Lock Books Proposals", data.dates)}
              {section("Transaction Proposals", data.transactions)}
            </>
          )}
        </div>
      </section>

      <aside className="ck-pane ck-right lpr-right">
        {!req ? (
          <div className="lpr-empty big">You're all caught up!</div>
        ) : (
          <>
            <div className={`lpr-detail-head ${req.kind === "date" ? "" : "txn"}`}>
              {req.kind === "date" ? (
                <span className="lpr-logo big biz">{(data?.business || "?").charAt(0).toUpperCase()}</span>
              ) : (
                <span className="lpr-logo big">{(req.summary.title || "?").charAt(0).toUpperCase()}</span>
              )}
              <span>
                <b>{req.kind === "date" ? data?.business || "Lock Period" : req.summary.title}</b>
                {req.kind !== "date" && (
                  <small>
                    {longDay(req.summary.date || req.affected_date)}
                    {req.summary.amount != null ? ` • ${fmtCurrency(Number(req.summary.amount))}` : ""}
                  </small>
                )}
              </span>
            </div>
            <div className="lpr-card">
              <header className="lpr-card-head">
                <div>
                  <div className="lpr-from">
                    <b>{req.label} from</b>
                    <span className="lpr-author">
                      <Avatar name={req.author.name} email={req.author.email} />
                      {shortName(req.author.name)}
                    </span>
                  </div>
                  <div className="lpr-when">{longDay(localDay(req.created_at))}</div>
                  <div className="lpr-assigned">
                    <span>Assigned to</span>
                    {(data?.approvers || []).map((a) => (
                      <span key={a.id} title={a.name}>
                        <Avatar name={a.name} email={a.email} size={20} />
                      </span>
                    ))}
                  </div>
                </div>
                {req.transaction_id && onOpenTransaction && (
                  <button type="button" className="lpr-eye" aria-label="Preview Changes" title="Preview Changes" onClick={() => onOpenTransaction(req.transaction_id!)}>
                    <Eye width={20} height={20} />
                  </button>
                )}
              </header>
              {req.reason && <p className="lpr-reason">{req.reason}</p>}

              {req.kind === "date" && (
                <div className="lpr-compare">
                  <div>
                    <small>Original</small>
                    <span className="lpr-box">
                      <i>LOCK DATE</i>
                      <s>{longDay(req.summary.current)}</s>
                    </span>
                  </div>
                  <ArrowRight width={16} height={16} />
                  <div>
                    <small>Proposal</small>
                    <span className="lpr-box">
                      <i>LOCK DATE</i>
                      {req.summary.proposed ? longDay(req.summary.proposed) : "Unlock all periods"}
                    </span>
                  </div>
                </div>
              )}

              {req.kind === "edit" && (
                <section className="lpr-diffs" aria-label={`${req.summary.title || "Transaction"} changes`}>
                  <h4>{(req.summary as any).description || req.summary.title}</h4>
                  {req.changes.length === 0 && <p className="lpr-muted">Other changes</p>}
                  {req.changes.map((c) => {
                    const rejected = c.status === "rejected" || rejectedFields.has(c.id);
                    const canAct = canApprove && req.status === "pending";
                    return (
                      <div key={c.id} className={`lpr-diff ${rejected ? "off" : ""}`}>
                        <span className="lpr-diff-label">
                          {rejected ? "Rejected" : c.status === "edited" ? "Edited" : "Proposed"} {c.label}
                        </span>
                        <span className="lpr-diff-new" aria-label={`${c.label} proposed value`}>
                          <span>{show(c.proposed)}</span>
                        </span>
                        <span className="lpr-diff-old" aria-label={`${c.label} original value`}>
                          <s>{show(c.current)}</s>
                        </span>
                        {(c.rejection_reason || c.edit_reason) && <span className="lpr-diff-note">{c.rejection_reason || c.edit_reason}</span>}
                        {canAct && (
                          <span className={`lpr-diff-act ${fieldMenu === c.id ? "open" : ""}`}>
                            <button
                              type="button"
                              aria-label={`Actions for ${c.label} proposal`}
                              aria-haspopup="menu"
                              aria-expanded={fieldMenu === c.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFieldMenu((m) => (m === c.id ? null : c.id));
                              }}
                            >
                              <DotsVertical width={16} height={16} />
                            </button>
                            {fieldMenu === c.id && (
                              <div className="lpr-menu" role="menu" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setFieldMenu(null);
                                    setReason("");
                                    setFieldValue(c.override ?? (c.field === "amount" || !/_id$/.test(c.field || "") ? c.proposed ?? "" : ""));
                                    if (c.field === "category_account_id" && !accounts) listCategories().then(setAccounts, () => setAccounts([]));
                                    if (c.field === "party_id" || c.field === "department_id" || c.field === "location_id") loadPicks(c.field);
                                    setFieldDialog({ change: c, mode: "edit" });
                                  }}
                                >
                                  Edit…
                                </button>
                                {c.status === "pending" ? (
                                  <button type="button" role="menuitem" onClick={() => (setFieldMenu(null), setReason(""), setFieldDialog({ change: c, mode: "reject" }))}>
                                    Reject…
                                  </button>
                                ) : (
                                  <button type="button" role="menuitem" onClick={() => (setFieldMenu(null), fieldAct(c, { resolution: "restore" }, "Proposal restored"))}>
                                    Restore Proposal
                                  </button>
                                )}
                              </div>
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </section>
              )}

              {req.kind === "delete" && previewing && (
                <p className="lpr-preview">
                  {req.summary.title} · {longDay(req.summary.date)} · {req.summary.amount != null ? fmtCurrency(Number(req.summary.amount)) : ""} will be deleted.
                </p>
              )}

              {req.status === "pending" && canApprove && (
                <div className="lpr-actions">
                  <button type="button" className="lpr-btn grey" disabled={busy} onClick={() => (setReason(""), setRejecting(true))}>
                    Reject…
                  </button>
                  {req.kind === "delete" && !previewing ? (
                    <button type="button" className="lpr-btn orange" onClick={() => setPreviewing(true)}>
                      Preview Deletion
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={`lpr-btn ${req.kind === "delete" ? "danger" : "teal"}`}
                      disabled={busy}
                      onClick={() => act("resolve", { resolution: "approve", rejected_changes: [...rejectedFields] }, "Proposal approved")}
                    >
                      {approveLabel}
                    </button>
                  )}
                </div>
              )}
              {req.status === "pending" && req.mine && !canApprove && (
                <div className="lpr-actions">
                  <button type="button" className="lpr-btn grey" disabled={busy} onClick={() => act("cancel", undefined, "Proposal canceled")}>
                    Cancel Proposal
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </aside>

      {rejecting &&
        req &&
        createPortal(
          <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setRejecting(false)}>
            <div className="lpr-reject" role="dialog" aria-modal="true" aria-label="Reject Changes">
              <div className="lpr-reject-head">
                <SlashCircle01 width={22} height={22} />
                <span>Reject Changes</span>
              </div>
              <p>Let {req.author.name} know why you are rejecting these changes.</p>
              <label>
                <span>
                  Reason for Rejecting <em>(Optional)</em>
                </span>
                <textarea rows={3} placeholder="Add a note…" value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
              <div className="lpr-reject-foot">
                <button type="button" className="lpr-btn grey" onClick={() => setRejecting(false)}>
                  Cancel
                </button>
                <button type="button" className="lpr-btn teal" disabled={busy} onClick={() => act("resolve", { resolution: "reject", rejection_reason: reason.trim() }, "Changes rejected")}>
                  Reject Changes
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {fieldDialog &&
        req &&
        (() => {
          const c = fieldDialog.change;
          const isEdit = fieldDialog.mode === "edit";
          const lower = c.label.toLowerCase();
          const idField = /_id$/.test(c.field || "");
          const initial = c.override ?? (c.field === "amount" || !idField ? c.proposed ?? "" : "");
          const changed = isEdit ? String(fieldValue ?? "") !== "" && String(fieldValue ?? "") !== String(initial ?? "") : true;
          let input: React.ReactNode;
          if (c.field === "category_account_id")
            input = accounts ? (
              <CategorySelect accounts={accounts} label={c.label} value={fieldValue ? Number(fieldValue) : null} onChange={(id) => setFieldValue(id ?? "")} />
            ) : (
              <div className="lpr-field-note">Loading…</div>
            );
          else if (idField)
            input = pickOptions ? (
              <Picker
                value={fieldValue ? String(fieldValue) : ""}
                options={pickOptions}
                placeholder={`Select ${lower}…`}
                label={c.label}
                searchable
                onChange={(v) => setFieldValue(v || "")}
              />
            ) : (
              <div className="lpr-field-note">Loading…</div>
            );
          else if (c.field === "amount") input = <input type="number" step="0.01" aria-label={c.label} value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />;
          else if (c.field === "date") input = <input type="date" aria-label={c.label} value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />;
          else input = <input type="text" aria-label={c.label} value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />;
          return createPortal(
            <div className="lp-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && setFieldDialog(null)}>
              <div className="lpr-reject lpr-field-dlg" role="dialog" aria-modal="true" aria-label={isEdit ? `Edit ${c.label}` : "Reject Changes"}>
                <div className="lpr-reject-head">
                  {isEdit ? <Edit05 width={22} height={22} /> : <SlashCircle01 width={22} height={22} />}
                  <span>{isEdit ? `Edit ${c.label}` : "Reject Changes"}</span>
                </div>
                <p>{isEdit ? `Update the proposed ${lower} and let ${req.author.name} know why.` : `Let ${req.author.name} know why you are rejecting these changes.`}</p>
                {isEdit && (
                  <label>
                    <span>{c.label}</span>
                    {input}
                  </label>
                )}
                <label>
                  <span>
                    {isEdit ? "Reason for Editing" : "Reason for Rejecting"} <em>(Optional)</em>
                  </span>
                  <textarea rows={3} placeholder="Add a note…" value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <div className="lpr-reject-foot">
                  <button type="button" className="lpr-btn grey" onClick={() => setFieldDialog(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="lpr-btn teal"
                    disabled={busy || !changed}
                    onClick={() =>
                      fieldAct(
                        c,
                        isEdit ? { resolution: "edit", new_value: fieldValue, rejection_reason: reason.trim() } : { resolution: "reject", rejection_reason: reason.trim() },
                        isEdit ? "Proposal updated" : "Change rejected"
                      )
                    }
                  >
                    {isEdit ? "Save" : "Reject Changes"}
                  </button>
                </div>
              </div>
            </div>,
            document.body
          );
        })()}
    </>
  );
};
