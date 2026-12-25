import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  DollarSign,
  FilePlus2,
  FileText,
  Landmark,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Send,
  Sparkles,
  Tag,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { SvgSettings01 } from "./KiraIcons";
import { KiraCheckbox } from "./KiraUI";
import { SkeletonListRows } from "./Skeleton";
import { fmtCurrency } from "../api";
import { GROUP, glyphFor, groupOf, type CategoryAccount } from "../views/CategoriesView";
import { attachTransactionDocument, commentOnReviewItem, reviewItemActivity, type ReviewActivity, type ReviewItem } from "../graphql/review";
import { commentOnTransaction } from "../graphql/books";
import { fileToBase64 } from "../graphql/bills";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const day = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};
const monthShort = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} '${String(y).slice(2)}`;
};
const monthLong = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return `${LONG[m - 1]} ${y}`;
};

/** Bold the **marked** parts of an instruction, as Kira shows them; **@Name** is a vendor or category tag. */
export function Marked({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 0 ? (
          <React.Fragment key={i}>{p}</React.Fragment>
        ) : p.startsWith("@") ? (
          <span key={i} className="krc-tag">
            <i>{p.charAt(1).toUpperCase()}</i>
            {p.slice(1)}
          </span>
        ) : (
          <b key={i}>{p}</b>
        )
      )}
    </>
  );
}

function Avatar({ name, color, size = 28 }: { name: string | null; color?: string | null; size?: number }) {
  return (
    <span className="krc-avatar" style={{ width: size, height: size, background: color || "#5a4fa3", fontSize: size * 0.46 }}>
      <span>{(name || "?").charAt(0).toUpperCase()}</span>
    </span>
  );
}

function CategoryTile({ account, size = 32 }: { account?: CategoryAccount; size?: number }) {
  if (!account) {
    return <span className="krc-cat-tile" style={{ width: size, height: size, background: "#f37a63" }} />;
  }
  const Glyph = glyphFor(account);
  return (
    <span className="krc-cat-tile" style={{ width: size, height: size, background: GROUP[groupOf(account)]?.color || "#f37a63" }}>
      <Glyph width={size * 0.62} height={size * 0.62} />
    </span>
  );
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  return (
    <span className="krc-spark" aria-hidden="true">
      {values.map((v, i) => (
        <i key={i} className={i === values.length - 1 ? "last" : ""} style={{ height: `${Math.max(2, (Math.abs(v) / max) * 28)}px` }} />
      ))}
    </span>
  );
}

function Change({ pct, prior }: { pct: number | null; prior: string }) {
  if (pct === null) return null;
  const up = pct >= 0;
  return (
    <small className={`krc-change ${up ? "up" : "down"}`}>
      {up ? "▴" : "▾"} {Math.abs(pct).toFixed(1)}% <span>vs {monthShort(prior)}</span>
    </small>
  );
}

interface ListProps {
  items: ReviewItem[];
  accounts: CategoryAccount[];
  selectedKey: string | null;
  onSelect: (item: ReviewItem) => void;
  onOpenCheck: (check: string, group: string) => void;
  /** Items ticked for the bulk bar; ticking any shows a box on every row, as Kira does. */
  checked?: Set<string>;
  onCheck?: (keys: string[], on: boolean) => void;
}

/** The items of one checklist section, grouped by check as Kira lists them. */
export function ReviewItemList({ items, accounts, selectedKey, onSelect, onOpenCheck, checked = new Set(), onCheck }: ListProps) {
  const bulk = checked.size > 0;
  const byAccount = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const groups: { check: string; title: string; group: string; items: ReviewItem[] }[] = [];
  for (const it of items) {
    let g = groups.find((x) => x.check === it.check);
    if (!g) groups.push((g = { check: it.check, title: it.check_title, group: it.group, items: [] }));
    g.items.push(it);
  }
  return (
    <div className="krc-groups">
      {groups.map((g) => (
        <section className="krc-group" key={g.check}>
          <header>
            <KiraCheckbox
              wrapperClassName="ck-task-check"
              aria-label={`Select all ${g.title}`}
              title="Select all items in section"
              checked={g.items.every((it) => checked.has(it.key))}
              indeterminate={g.items.some((it) => checked.has(it.key)) && !g.items.every((it) => checked.has(it.key))}
              onChange={(on) => onCheck?.(g.items.map((it) => it.key), on)}
            />
            <i className="krc-count">{g.items.length}</i>
            <b>{g.title}</b>
            <button type="button" className="krc-gear" aria-label={`${g.title} instructions`} onClick={() => onOpenCheck(g.check, g.group)}>
              <SvgSettings01 size={18} strokeWidth={1.5} stroke="currentColor" />
            </button>
          </header>
          {g.items.map((it) => (
            <div
              key={it.key}
              role="button"
              tabIndex={0}
              className={`krc-row ${selectedKey === it.key ? "active" : ""}`}
              onClick={() => onSelect(it)}
              onKeyDown={(e) => e.key === "Enter" && onSelect(it)}
            >
              {bulk && (
                <KiraCheckbox
                  wrapperClassName="ck-task-check krc-row-check"
                  aria-label={`Select ${it.check_title}`}
                  checked={checked.has(it.key)}
                  onChange={(on) => onCheck?.([it.key], on)}
                />
              )}
              <Row item={it} account={it.category ? byAccount.get(it.category.id) : it.transaction?.category_id ? byAccount.get(it.transaction.category_id) : undefined} />
              <ChevronRight className="krc-chev" size={18} strokeWidth={1.6} />
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function When({ iso, year }: { iso: string; year?: boolean }) {
  return (
    <span className="krc-when">
      {day(iso)}
      {year && <small>{iso.slice(0, 4)}</small>}
    </span>
  );
}

function Row({ item, account, year }: { item: ReviewItem; account?: CategoryAccount; year?: boolean }) {
  if (item.kind === "category" && item.category) {
    const c = item.category;
    const [y, m] = c.month.split("-").map(Number);
    return (
      <>
        <span className="krc-when">
          {MONTHS[m - 1]}
          <small>{y}</small>
        </span>
        <CategoryTile account={account} />
        <span className="krc-name">
          <b>{c.name}</b>
          <small>{c.path}</small>
        </span>
        <Spark values={c.series} />
        <span className="krc-amount">
          {fmtCurrency(c.amount)}
          <Change pct={c.change_pct} prior={c.prior_month} />
        </span>
      </>
    );
  }
  if (item.kind === "party" && item.party) {
    return (
      <>
        <When iso={item.date} year={year} />
        <Avatar name={item.party.name} color={item.party.color} />
        <span className="krc-name">
          <b>{item.party.name}</b>
        </span>
      </>
    );
  }
  const t = item.transaction!;
  const suggested = item.suggestions.length > 0;
  return (
    <>
      <When iso={t.date} year={year} />
      <Avatar name={t.party || t.description} color={t.party_color} />
      <span className="krc-name">
        <b>{t.party || t.description}</b>
        <small>{t.description}</small>
      </span>
      <span className={`krc-chip ${suggested ? "suggested" : ""}`}>
        <Tag size={13} strokeWidth={1.7} />
        <span>{t.uncategorized ? "Uncategorized" : t.category}</span>
        {suggested && <Sparkles size={13} strokeWidth={1.7} />}
      </span>
      <span className="krc-amount">{fmtCurrency(Math.abs(t.amount))}</span>
    </>
  );
}

interface DetailProps {
  item: ReviewItem;
  accounts: CategoryAccount[];
  parties: { id: number; name: string }[];
  departments: { id: number; name: string }[];
  locations: { id: number; name: string }[];
  locked: boolean;
  saving: boolean;
  onSave: (changes: { party_id?: number | null; category_account_id?: number; department_id?: number | null; location_id?: number | null }) => void;
  onDismiss: () => void;
  onReopen?: () => void;
  onOpenTransaction: (id: number) => void;
  onOpenCategory: (id: number) => void;
  onOpenParty: (id: number) => void;
  /** Opens the Reassign picker for this one item. */
  onReassign: () => void;
  team: { id: number; name: string }[];
  userName: string;
  onMessage: (text: string, error?: boolean) => void;
  /** Reload the items (an attached receipt can clear Missing Receipt). */
  onRefresh: () => void;
}

type Tab = "details" | "comments" | "history";

function when(at: string | null): string {
  if (!at) return "";
  const days = Math.round((Date.now() - new Date(at.endsWith("Z") ? at : `${at}Z`).getTime()) / 86400000);
  if (days < 1) return "today";
  if (days < 30) return `${days} day${days > 1 ? "s" : ""} ago`;
  const months = Math.round(days / 30);
  return months < 12 ? `${months} month${months > 1 ? "s" : ""} ago` : `${Math.round(months / 12)} year${months >= 24 ? "s" : ""} ago`;
}

/** The right-hand card for a selected item, laid out as Kira lays it out per kind. */
export function ReviewItemDetail(props: DetailProps) {
  const { item, accounts } = props;
  const [tab, setTab] = useState<Tab>("details");
  const [menu, setMenu] = useState(false);
  const [log, setLog] = useState<ReviewActivity | null>(null);
  useEffect(() => {
    setTab("details");
    setMenu(false);
    setLog(null);
  }, [item.key]);
  useEffect(() => {
    if (tab !== "details" && !log) reviewItemActivity(item.key).then(setLog).catch(() => setLog({ comments: [], history: [], transaction_id: null }));
  }, [tab, item.key, log]);
  const txnId = item.transaction?.id ?? null;
  const account = useMemo(() => {
    const id = item.category?.id ?? item.transaction?.category_id;
    return id ? accounts.find((a) => a.id === id) : undefined;
  }, [item, accounts]);
  const head = item.kind === "category" ? GROUP[account ? groupOf(account) : "opex"]?.color || "#f37a63" : item.transaction?.party_color || item.party?.color || "#5a4fa3";

  return (
    <div className="krc-detail kira-slide-right">
      <div className="krc-detail-head" style={{ background: head }}>
        <button type="button" className="krc-dots" aria-label="Task actions" onClick={() => setMenu((v) => !v)}>
          <MoreVertical size={16} strokeWidth={2} />
        </button>
        {menu && (
          <div className="krc-menu" role="menu" onMouseLeave={() => setMenu(false)}>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                if (txnId) props.onOpenTransaction(txnId);
                else if (item.category) props.onOpenCategory(item.category.id);
                else if (item.party) props.onOpenParty(item.party.id);
              }}
            >
              View
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                props.onReassign();
              }}
            >
              Reassign
            </button>
            {item.dismissed_at && props.onReopen ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  props.onReopen?.();
                }}
              >
                Reopen
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  props.onDismiss();
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        )}
        <div
          className={`krc-detail-title ${txnId ? "link" : ""}`}
          role={txnId ? "button" : undefined}
          aria-label={txnId ? "Open transaction" : undefined}
          onClick={() => txnId && props.onOpenTransaction(txnId)}
        >
          {item.kind === "category" ? (
            <span className="krc-head-tile">{account ? React.createElement(glyphFor(account), { width: 30, height: 30 }) : null}</span>
          ) : (
            <span className="krc-head-tile letter">{(item.transaction?.party || item.party?.name || item.transaction?.description || "?").charAt(0).toUpperCase()}</span>
          )}
          <span>
            <b>{item.category?.name || item.party?.name || item.transaction?.party || item.transaction?.description}</b>
            {item.kind === "category" && <small>{item.category?.type}</small>}
            {item.kind === "transaction" && item.transaction && (
              <small>
                {new Date(`${item.transaction.date}T00:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} •{" "}
                {fmtCurrency(Math.abs(item.transaction.amount))}
              </small>
            )}
          </span>
        </div>
        {item.kind !== "party" && (
          <div className="krc-tabs">
            {(
              [
                ["details", "Details", FileText],
                ["comments", "Comments", MessageSquare],
                ["history", "History", Clock],
              ] as [Tab, string, React.ComponentType<any>][]
            ).map(([k, label, Icon]) => (
              <button type="button" key={k} aria-label={label} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                <Icon size={18} strokeWidth={1.6} />
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === "comments" && <CommentsTab {...props} log={log} onPosted={() => setLog(null)} />}
      {tab === "history" && <HistoryTab log={log} />}
      {tab === "details" && item.kind === "transaction" && <TxnDetail {...props} />}
      {tab === "details" && item.kind === "category" && <CategoryDetail {...props} />}
      {tab === "details" && item.kind === "party" && <PartyDetail {...props} />}
    </div>
  );
}

function CommentsTab({ item, team, userName, onMessage, onRefresh, log, onPosted }: DetailProps & { log: ReviewActivity | null; onPosted: () => void }) {
  const [text, setText] = useState("");
  const [assign, setAssign] = useState(true);
  const [assignee, setAssignee] = useState<number | "">(team[0]?.id ?? "");
  const [sending, setSending] = useState(false);
  const commentFile = useRef<HTMLInputElement>(null);
  async function send() {
    if (!text.trim()) return;
    setSending(true);
    try {
      const to = assign && assignee !== "" ? Number(assignee) : null;
      if (item.transaction?.id) await commentOnTransaction(item.transaction.id, { text, assignee_id: to });
      else await commentOnReviewItem(item.key, text, to);
      setText("");
      onPosted();
    } catch (e: any) {
      onMessage(e.message, true);
    } finally {
      setSending(false);
    }
  }
  const comments = log?.comments || [];
  return (
    <div className="krc-comments">
      {comments.length === 0 ? (
        <div className="krc-empty-comments">
          <MessageSquare size={40} strokeWidth={1.2} />
          <p>
            Collaborate with <b>Comments</b>
          </p>
          <small>Secured by Kira</small>
        </div>
      ) : (
        <div className="krc-comment-list">
          {comments.map((c, i) => (
            <div key={i} className="krc-comment">
              <b>{c.by === userName ? "You" : c.by}</b> <small>{when(c.at)}</small>
              <p>{c.text}</p>
              {c.assignee && <small>Assigned to {c.assignee}</small>}
            </div>
          ))}
        </div>
      )}
      <div className="krc-comment-box">
        <input placeholder="Add a comment…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        <button
          type="button"
          className="krc-comment-attach"
          aria-label="Attach document"
          title={item.transaction?.id ? "Attach document" : "Attachments are supported on transactions"}
          onClick={() => {
            if (!item.transaction?.id) {
              onMessage("Documents can only be attached to a transaction.", true);
              return;
            }
            commentFile.current?.click();
          }}
        >
          <Paperclip size={16} strokeWidth={1.6} />
        </button>
        <input
          ref={commentFile}
          type="file"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f || !item.transaction?.id) return;
            try {
              await attachTransactionDocument(item.transaction.id, f.name, await fileToBase64(f));
              onMessage(`Attached ${f.name}.`);
              onRefresh();
            } catch (err: any) {
              onMessage(err.message, true);
            }
          }}
        />
        <button type="button" aria-label="Send" disabled={sending || !text.trim()} onClick={send}>
          <Send size={16} strokeWidth={1.6} />
        </button>
      </div>
      <label className="krc-assign">
        <KiraCheckbox checked={assign} aria-label="Assign comment" onChange={(checked) => setAssign(checked)} /> Assign to
        <select value={assignee} onChange={(e) => setAssignee(e.target.value === "" ? "" : Number(e.target.value))}>
          {team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function HistoryTab({ log }: { log: ReviewActivity | null }) {
  return (
    <div className="krc-card first">
      <p className="krc-card-title">Activity Log</p>
      {!log ? (
        <div aria-busy="true">
          <SkeletonListRows rows={4} />
        </div>
      ) : (
        log.history.map((e, i) => (
          <div className="krc-log" key={i}>
            <span className="krc-log-who">{e.by === "Kira" ? "K" : e.by.charAt(0)}</span>
            <div>
              <b>{e.by}</b> <small>{when(e.at)}</small>
              <p>{e.text}</p>
              {e.ref && <code>{e.ref}</code>}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function AttachButton({ item, onMessage, onRefresh }: { item: ReviewItem; onMessage: (t: string, e?: boolean) => void; onRefresh: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="krc-attach" aria-label="Attach documents" onClick={() => file.current?.click()}>
        <FilePlus2 size={16} strokeWidth={1.6} />
      </button>
      <input
        ref={file}
        type="file"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            if (!item.transaction?.id) throw new Error("Documents can only be attached to a transaction.");
            await attachTransactionDocument(item.transaction.id, f.name, await fileToBase64(f));
            onMessage(`Attached ${f.name}.`);
            onRefresh();
          } catch (err: any) {
            onMessage(err.message, true);
          }
        }}
      />
    </>
  );
}

function Facts({ rows }: { rows: [React.ReactNode, string, React.ReactNode][] }) {
  return (
    <dl className="krc-facts">
      {rows.map(([icon, label, value]) => (
        <React.Fragment key={label}>
          <dt>
            {icon}
            {label}
          </dt>
          <dd>{value}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

function Reason({ title, item, children, onMessage, onRefresh }: { title: string; item: ReviewItem; children?: React.ReactNode; onMessage: (t: string, e?: boolean) => void; onRefresh: () => void }) {
  return (
    <div className="krc-card">
      <p className="krc-card-title">
        <Tag size={15} strokeWidth={1.7} /> {title}
        {item.kind === "transaction" && item.transaction?.id && <AttachButton item={item} onMessage={onMessage} onRefresh={onRefresh} />}
      </p>
      <p className="krc-reason">
        <i>1</i>
        {item.reason}
      </p>
      {item.text && <p className="krc-text">{item.text}</p>}
      {children}
    </div>
  );
}

function TxnDetail({ item, accounts, parties, departments, locations, locked, saving, onSave, onDismiss, onOpenTransaction, onMessage, onRefresh }: DetailProps) {
  const t = item.transaction!;
  const [party, setParty] = useState<string>(t.party_id ? String(t.party_id) : "");
  const [category, setCategory] = useState<string>(t.category_id && !t.uncategorized ? String(t.category_id) : "");
  const [department, setDepartment] = useState<string>(t.department_id ? String(t.department_id) : "");
  const [location, setLocation] = useState<string>(t.location_id ? String(t.location_id) : "");
  useEffect(() => {
    setParty(t.party_id ? String(t.party_id) : "");
    setCategory(t.category_id && !t.uncategorized ? String(t.category_id) : "");
    setDepartment(t.department_id ? String(t.department_id) : "");
    setLocation(t.location_id ? String(t.location_id) : "");
  }, [item.key]);
  const suggested = new Set(item.suggestions.map((s) => String(s.category_id)));
  const editable = t.id !== null && !locked;
  return (
    <>
      <Facts
        rows={[
          [<FileText key="i" size={15} strokeWidth={1.6} />, "Type", t.flow],
          [<Landmark key="i" size={15} strokeWidth={1.6} />, "Source", t.source],
          [<AlignLeft key="i" size={15} strokeWidth={1.6} />, "Description", t.raw_description || t.description],
          ...((t.documents || []).length
            ? [
                [
                  <Paperclip key="i" size={15} strokeWidth={1.6} />,
                  "Documents",
                  <span key="d" className="krc-docs">
                    {(t.documents || []).map((d) => (
                      <a key={d.id} href={`/api/vault/${d.id}/file`} target="_blank" rel="noreferrer">
                        {d.filename}
                      </a>
                    ))}
                  </span>,
                ] as [React.ReactNode, string, React.ReactNode],
              ]
            : []),
        ]}
      />
      <Reason title={item.kind === "transaction" ? "Review Transaction" : item.check_title} item={item} onMessage={onMessage} onRefresh={onRefresh}>
        {locked && <p className="ck-locked-note">This transaction is in a locked period.</p>}
        {editable && (
          <>
            <label className="krc-field">
              Assign Vendor
              <select value={party} onChange={(e) => setParty(e.target.value)}>
                <option value="">No Vendor</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className={`krc-field ${category && suggested.has(category) ? "suggested" : ""}`}>
              Category
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Select category…</option>
                {accounts
                  .filter((a) => a.subtype !== "suspense")
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {suggested.has(String(a.id)) ? "✦ " : ""}
                      {a.name} · {a.code}
                    </option>
                  ))}
              </select>
            </label>
            <label className="krc-field">
              Department
              <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">No Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="krc-field">
              Location
              <select value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">No Location</option>
                {locations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <div className="krc-actions">
          <button type="button" className="krc-secondary" onClick={onDismiss}>
            Dismiss
          </button>
          {editable ? (
            <button
              type="button"
              className="krc-primary"
              disabled={saving || !category}
              onClick={() =>
                onSave({
                  party_id: party ? Number(party) : null,
                  category_account_id: Number(category),
                  department_id: department ? Number(department) : null,
                  location_id: location ? Number(location) : null,
                })
              }
            >
              Save
            </button>
          ) : (
            t.id !== null && (
              <button type="button" className="krc-primary" onClick={() => onOpenTransaction(t.id!)}>
                View Transaction
              </button>
            )
          )}
        </div>
      </Reason>
    </>
  );
}

function CategoryDetail({ item, onDismiss, onOpenCategory }: DetailProps) {
  const c = item.category!;
  return (
    <>
      <Facts
        rows={[
          [<Calendar key="i" size={15} strokeWidth={1.6} />, "Period", `${monthLong(c.prior_month)} → ${monthLong(c.month)}`],
          [
            c.change_pct !== null && c.change_pct < 0 ? <TrendingDown key="i" size={15} strokeWidth={1.6} /> : <TrendingUp key="i" size={15} strokeWidth={1.6} />,
            "Change",
            c.change_pct === null ? "—" : <span className={`krc-change ${c.change_pct >= 0 ? "up" : "down"}`}>{`${c.change_pct >= 0 ? "▴" : "▾"} ${Math.abs(Math.round(c.change_pct))}%`}</span>,
          ],
          [<DollarSign key="i" size={15} strokeWidth={1.6} />, "Amount", fmtCurrency(c.amount)],
        ]}
      />
      <div className="krc-card">
        <p className="krc-card-title">
          <Building2 size={15} strokeWidth={1.7} /> {item.check_title}
        </p>
        <p className="krc-reason">
          <i>1</i>
          {item.reason}
        </p>
        {item.text && <p className="krc-text">{item.text}</p>}
        <div className="krc-actions">
          <button type="button" className="krc-secondary" onClick={onDismiss}>
            Dismiss
          </button>
          <button type="button" className="krc-primary" onClick={() => onOpenCategory(c.id)}>
            View Activity
          </button>
        </div>
      </div>
    </>
  );
}

function PartyDetail({ item, onDismiss, onOpenParty }: DetailProps) {
  const p = item.party!;
  return (
    <div className="krc-card first">
      <p className="krc-card-title">
        <Tag size={15} strokeWidth={1.7} /> Review Multiple Categories
      </p>
      <p className="krc-sub">{item.reason}</p>
      <div className="krc-party">
        <Avatar name={p.name} color={p.color} size={32} />
        <b>{p.name}</b>
        <span>
          {fmtCurrency(p.total)}
          <small>
            {p.count} Transaction{p.count === 1 ? "" : "s"}
          </small>
        </span>
      </div>
      <p className="krc-text">{p.categories.join(", ")}</p>
      <div className="krc-actions">
        <button type="button" className="krc-secondary" onClick={onDismiss}>
          Dismiss
        </button>
        <button type="button" className="krc-primary" onClick={() => onOpenParty(p.id)}>
          View All
        </button>
      </div>
    </div>
  );
}

/** Item rows inside the Draft preview. */
export function ReviewPreviewList({ items, accounts }: { items: ReviewItem[]; accounts: CategoryAccount[] }) {
  const byAccount = new Map(accounts.map((a) => [a.id, a]));
  return (
    <div className="krc-preview">
      {items.map((it) => (
        <div key={it.key} className="krc-row static">
          <Row year item={it} account={it.category ? byAccount.get(it.category.id) : it.transaction?.category_id ? byAccount.get(it.transaction.category_id) : undefined} />
        </div>
      ))}
    </div>
  );
}

