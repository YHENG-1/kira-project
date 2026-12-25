import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  SvgAlertTriangle,
  SvgArrowNarrowLeft,
  SvgBookRead,
  SvgBuilding02,
  SvgCalendarCheck01,
  SvgChevronDown,
  SvgChevronDownSolid,
  SvgDataflow04,
  SvgHome02,
  SvgMap01,
  SvgMarkerPin01,
  SvgReceiptQuestion,
  SvgSearchSm,
  SvgStars01Solid,
  SvgTag01,
} from "../components/KiraIcons";
import {
  draftReviewCheckInstruction,
  listReviewCheckGroups,
  resetReviewCheckInstruction,
  saveReviewCheckInstruction,
  updateReviewCheck,
  type ReviewCheck,
  type ReviewDraft,
} from "../graphql/review";
import { listParties } from "../graphql/books";
import { Marked, ReviewPreviewList } from "../components/ReviewItems";
import { SkeletonAgentInstructions } from "../components/Skeleton";
import { InstructionEditor, type InstructionEditorHandle, type MentionParty } from "../components/InstructionEditor";
import type { CategoryAccount } from "./CategoriesView";
import "../review-checks.css";
import "../review-agent.css";

// Kira' icon for each check (svg data-name, recorded 2026-11-13): Tag01, Building02, ReceiptQuestion,
// Dataflow04, MarkerPin01.
const RECEIPT_QUESTION = ["missing_receipt", "missing_bill", "transaction_pii", "material_expense", "material_asset", "material_liability", "material_equity"];
const BUILDING = ["missing_vendor", "missing_customer", "multiple_categories_vendors", "multiple_categories_customers"];
function CheckIcon({ name, size = 16 }: { name: string; size?: number }) {
  if (RECEIPT_QUESTION.includes(name)) return <SvgReceiptQuestion size={size} strokeWidth={1.5} stroke="currentColor" />;
  if (BUILDING.includes(name)) return <SvgBuilding02 size={size} strokeWidth={1.5} stroke="currentColor" />;
  if (name === "missing_department") return <SvgDataflow04 size={size} strokeWidth={1.5} stroke="currentColor" />;
  if (name === "missing_location") return <SvgMarkerPin01 size={size} strokeWidth={1.5} stroke="currentColor" />;
  return <SvgTag01 size={size} strokeWidth={1.5} stroke="currentColor" />;
}

function ago(iso: string | null): string {
  if (!iso) return "Not run yet";
  const mins = Math.max(0, Math.round((Date.now() - new Date(`${iso}Z`).getTime()) / 60000));
  if (mins < 1) return "Items refreshed just now";
  if (mins < 60) return `Items refreshed ${mins} min. ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `Items refreshed ${h} hr${h > 1 ? "s" : ""}. ago`;
  const d = Math.round(h / 24);
  return `Items refreshed ${d} day${d > 1 ? "s" : ""} ago`;
}

function formatCheckTitle(name: string): string {
  return name
    .split("_")
    .filter(Boolean)
    .map((w) => (w.toLowerCase() === "pii" ? "PII" : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

type Confirm = { title: string; text: string; action: string; run: () => Promise<void> } | null;

interface Props {
  check: string;
  companyName: string;
  accounts: CategoryAccount[];
  /** Where the page was opened from: Kira labels its back button after it. */
  from: "checklist" | "dashboard";
  onChecklist: () => void;
  onDashboard: () => void;
  onOpen: (check: string, group: string) => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}

export const AgentInstructionsPage: React.FC<Props> = ({ check, companyName, accounts, from, onChecklist, onDashboard, onOpen, onChanged, onError }) => {
  const [groups, setGroups] = useState<{ name: string; checks: ReviewCheck[] }[]>([]);
  const [parties, setParties] = useState<MentionParty[]>([]);
  const [filter, setFilter] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [draft, setDraft] = useState<ReviewDraft | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [backMenu, setBackMenu] = useState(false);
  const editor = useRef<InstructionEditorHandle>(null);

  useEffect(() => {
    listReviewCheckGroups()
      .then(setGroups)
      .catch((e) => onError(e.message))
      .finally(() => setLoadingGroups(false));
    listParties()
      .then((ps: any[]) => setParties(ps.map((p) => ({ id: p.id, name: p.name, kind: p.kind }))))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    setEditing(false);
    setDraft(null);
  }, [check]);

  const all = useMemo(() => groups.flatMap((g) => g.checks), [groups]);
  const current = all.find((c) => c.name === check) || all[0];

  function replace(next: ReviewCheck) {
    setGroups((gs) => gs.map((g) => ({ ...g, checks: g.checks.map((c) => (c.name === next.name ? next : c)) })));
  }

  // Kira asks before switching a check on or off.
  function askToggle() {
    if (!current) return;
    const on = !current.enabled;
    setConfirm({
      title: `${on ? "Enable" : "Disable"} ${current.title}?`,
      text: on
        ? "New and existing transactions in unlocked periods will be flagged."
        : "No new transactions will be flagged and existing items will be removed.",
      action: on ? "Enable" : "Disable",
      run: async () => replace(await updateReviewCheck(current.name, on)),
    });
  }

  function askReset() {
    if (!current) return;
    setConfirm({
      title: "Reset to default?",
      text: "This removes your custom instructions and reverts the check to its preconfigured default.",
      action: "Reset",
      run: async () => {
        replace(await resetReviewCheckInstruction(current.name));
        setEditing(false);
      },
    });
  }

  async function runConfirm() {
    if (!confirm) return;
    setBusy(true);
    try {
      await confirm.run();
      setConfirm(null);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function startEdit() {
    if (!current) return;
    setText(current.instruction_text);
    setEditing(true);
    setTimeout(() => editor.current?.focus(), 0);
  }

  async function preview() {
    if (!current) return;
    setBusy(true);
    try {
      setDraft(await draftReviewCheckInstruction(current.name, text));
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveAndRun() {
    if (!current || !draft) return;
    setBusy(true);
    try {
      replace(await saveReviewCheckInstruction(current.name, draft.id));
      setDraft(null);
      setEditing(false);
      onChanged(`${current.title} instructions saved.`);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const q = filter.trim().toLowerCase();
  const anyShown = groups.some((g) => g.checks.some((c) => !q || c.title.toLowerCase().includes(q)));

  return (
    <div className="krc-page">
      <div className="krc-top">
        <div className="krc-top-inner">
          <div className="krc-back-split">
            <button type="button" className="krc-back" onClick={from === "checklist" ? onChecklist : onDashboard}>
              <SvgArrowNarrowLeft size={16} strokeWidth={1.5} stroke="currentColor" /> {from === "checklist" ? "Back to Checklist" : "Back to Dashboard"}
            </button>
            <button type="button" className="krc-back-more" aria-label="More destinations" onClick={() => setBackMenu((v) => !v)}>
              <SvgChevronDown
                size={20}
                strokeWidth={1.5}
                stroke="currentColor"
                style={backMenu ? { transform: "rotate(180deg)", transition: "transform .15s" } : { transition: "transform .15s" }}
              />
            </button>
            {backMenu && (
              <div className="krc-back-menu" role="menu" onMouseLeave={() => setBackMenu(false)}>
                <button type="button" role="menuitem" onClick={onChecklist}>
                  <SvgCalendarCheck01 size={20} strokeWidth={1.5} stroke="currentColor" /> Checklist
                </button>
                <button type="button" role="menuitem" onClick={onDashboard}>
                  <SvgHome02 size={20} strokeWidth={1.5} stroke="currentColor" /> Dashboard
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="krc-frame">
        <div className="krc-shell">
        <aside className="krc-side">
          <div className="krc-side-head">
            <span className="krc-company">{companyName.charAt(0).toUpperCase()}</span>
            <b>{companyName}</b>
            <SvgChevronDownSolid size={20} fill="#fff" style={{ flexShrink: 0 }} />
          </div>
          <div className="krc-filter-row">
            <label className="krc-filter">
              <SvgSearchSm size={14} strokeWidth={1.5} stroke="currentColor" />
              <input placeholder="Filter checks…" aria-label="Filter checks" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
          </div>
          <nav className="krc-checks">
            {!loadingGroups && !anyShown && <p className="krc-none">No matching checks found.</p>}
            {groups.map((g) => {
              const shown = g.checks.filter((c) => !q || c.title.toLowerCase().includes(q));
              if (!shown.length) return null;
              const closed = collapsed.has(g.name) && !q;
              return (
                <div key={g.name}>
                  <button
                    type="button"
                    className={`krc-group-head ${closed ? "closed" : ""}`}
                    onClick={() =>
                      setCollapsed((s) => {
                        const n = new Set(s);
                        n.has(g.name) ? n.delete(g.name) : n.add(g.name);
                        return n;
                      })
                    }
                  >
                    <SvgChevronDownSolid className="krc-caret" size={12} fill="currentColor" /> {g.name}
                  </button>
                  {!closed &&
                    shown.map((c) => (
                      <button
                        type="button"
                        key={c.name}
                        className={`krc-check ${current?.name === c.name ? "active" : ""} ${c.enabled ? "" : "off"}`}
                        onClick={() => onOpen(c.name, c.group.toLowerCase())}
                      >
                        <CheckIcon name={c.name} />
                        <span>{c.title}</span>
                        <i className={`krc-dot ${c.enabled ? "on" : ""}`} aria-label={c.enabled ? "Enabled" : "Disabled"} />
                      </button>
                    ))}
                </div>
              );
            })}
          </nav>
        </aside>

        <section className="krc-main" key={current?.name || check}>
          {(current || loadingGroups) && (
            <>
              <div className="krc-head-card">
                <div className="krc-head-row">
                  <div className="krc-head-title">
                    <CheckIcon name={current?.name || check} size={20} />
                    <h1>{current?.title || formatCheckTitle(check)}</h1>
                  </div>
                  {current && (
                    <div className="krc-head-controls kira-data-fade">
                      <span className="krc-refreshed">{ago(current.last_run_at)}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={current.enabled}
                        aria-label="Enable policy check"
                        className={`krc-switch ${current.enabled ? "on" : ""}`}
                        onClick={askToggle}
                      >
                        <i />
                      </button>
                    </div>
                  )}
                </div>
                {current?.description && (
                  <p className="kira-data-fade">
                    <Marked text={current.description} />
                  </p>
                )}
              </div>

              <div className="krc-instructions">
                <div className="krc-ins-head">
                  <SvgMap01 size={16} strokeWidth={1.5} stroke="currentColor" />
                  <b>Agent Instructions</b>
                  {current && editing ? (
                    <>
                      <button type="button" className="krc-secondary small" onClick={() => setEditing(false)}>
                        Cancel
                      </button>
                      <button type="button" className="krc-primary small" disabled={busy || !text.trim()} onClick={preview}>
                        {busy ? "Drafting…" : "Preview"}
                      </button>
                    </>
                  ) : current ? (
                    <>
                      {current.custom && (
                        <button type="button" className="krc-secondary small" onClick={askReset}>
                          Reset
                        </button>
                      )}
                      <button type="button" className="krc-secondary small" onClick={startEdit}>
                        Edit
                      </button>
                    </>
                  ) : null}
                </div>
                {!current ? (
                  <SkeletonAgentInstructions />
                ) : editing ? (
                  <div className="krc-editor">
                    <InstructionEditor ref={editor} initial={current.instruction_text} accounts={accounts} parties={parties} onChange={setText} />
                    <div className="krc-chips">
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current?.startMention("category")}>
                        @Category
                      </button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current?.startMention("customer")}>
                        @Customer
                      </button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current?.startMention("vendor")}>
                        @Vendor
                      </button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current?.insertText(" > $")}>
                        {"> $"}
                      </button>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.current?.insertText(" < $")}>
                        {"< $"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <ol className="krc-bullets kira-data-fade">
                    {current.bullets.map((b, i) => (
                      <li key={i}>
                        <i>{i + 1}</i>
                        <span>
                          <Marked text={b} />
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          )}
        </section>
        </div>
      </div>

      {draft && (
        <div className="krc-modal-back" role="dialog" aria-label="Draft">
          <div className="krc-modal">
            <h2>
              <SvgStars01Solid size={22} /> Draft
            </h2>
            <p className="krc-modal-sub">Kira generated this summary, edit it or save to create new items.</p>
            <div className="krc-ins-head plain">
              <SvgMap01 size={16} strokeWidth={1.5} stroke="currentColor" />
              <b>Agent Instructions</b>
            </div>
            <ol className="krc-bullets">
              {draft.bullets.map((b, i) => (
                <li key={i}>
                  <i>{i + 1}</i>
                  <span>
                    <Marked text={b} />
                  </span>
                </li>
              ))}
            </ol>
            <div className="krc-ins-head plain sep">
              <SvgBookRead size={16} strokeWidth={1.5} stroke="currentColor" />
              <b>Preview</b>
            </div>
            {draft.blocked && draft.blocked.length > 0 ? (
              <div className="krc-blocked" role="alert">
                {draft.blocked.map((msg: string, idx: number) => (
                  <p key={idx}>{msg}</p>
                ))}
              </div>
            ) : (
              <>
                <p className="krc-flagged">
                  <b>{draft.flagged_count.toLocaleString("en-US")}</b> item{draft.flagged_count === 1 ? " was" : "s were"} flagged.
                  {draft.flagged_count > 0 ? " Here is the preview:" : ""}
                </p>
                <ReviewPreviewList items={draft.preview} accounts={accounts} />
              </>
            )}
            <div className="krc-modal-actions">
              <button type="button" className="krc-secondary" onClick={() => setDraft(null)}>
                Cancel
              </button>
              <button type="button" className="krc-primary" disabled={busy || (draft.blocked?.length ?? 0) > 0} onClick={saveAndRun}>
                Save &amp; Run
              </button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <div className="krc-modal-back" role="alertdialog" aria-label={confirm.title}>
          <div className="krc-confirm">
            <h2>
              <SvgAlertTriangle size={18} strokeWidth={1.5} stroke="currentColor" /> {confirm.title}
            </h2>
            <p>{confirm.text}</p>
            <div className="krc-modal-actions">
              <button type="button" className="krc-secondary" onClick={() => setConfirm(null)}>
                Cancel
              </button>
              <button type="button" className="krc-primary" disabled={busy} onClick={runConfirm}>
                {confirm.action}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
