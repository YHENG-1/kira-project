// Kira' comments and follow-ups (its report Comments panel and thread operations, read 2026-11-20): an item's
// threads, a composer ("Add a comment…", send, "Assign to" the client / firm / a person, @mentions), replies,
// reactions, edit / delete your own, Resolve / Reopen; and the cards that pop up when someone comments, mentions you
// or assigns you something (Kira' NotificationCreated alerts, above the Ask bar, gone after 5 seconds).
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, colorIconColor } from "../api";
import { DSvgAttachment01, DSvgCheckCircle, DSvgMessageChatSquare, DSvgSend03Solid, DSvgXClose } from "./KiraPageIcons";
import "./threads.css";

export interface Assignee {
  kind: "user" | "client" | "firm";
  id: string;
  name: string;
}
export interface Person {
  id: string;
  name: string;
  email: string;
  side: "client" | "firm";
}
export interface CommentAttachment {
  id: string;
  filename: string;
  content_type: string;
  size: number;
  url: string;
}
export interface PendingAttachment {
  filename: string;
  content_type: string;
  size: number;
  data_base64: string;
}
export interface Comment {
  id: string;
  author_id: number | null;
  author: string;
  author_email: string;
  text: string;
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  mine: boolean;
  attachments?: CommentAttachment[];
  reactions: { reaction: string; count: number; mine: boolean }[];
}
export interface Thread {
  id: string;
  kind: string;
  object_id: string;
  object_name: string;
  link: string;
  assignee: Assignee | null;
  assigned_to_me: boolean;
  resolved_at: string | null;
  resolved_by: string;
  created_at: string;
  updated_at: string;
  comments: Comment[];
}
interface Roster {
  people: Person[];
  client: Assignee | null;
  firm: Assignee | null;
  default_assignee: Assignee | null;
  me: { id: string; name: string; side: string };
}

const REACTIONS: { key: string; glyph: string; label: string }[] = [
  { key: "like", glyph: "👍", label: "Like" },
  { key: "love", glyph: "❤️", label: "Love" },
  { key: "celebrate", glyph: "🎉", label: "Celebrate" },
  { key: "check", glyph: "✅", label: "Done" },
  { key: "question", glyph: "❓", label: "Question" },
];

const when = (iso: string) => {
  const d = new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (mins < 1) return "Just now";
  if (mins < 60) return ago(mins, "minute");
  if (mins < 24 * 60) return ago(Math.floor(mins / 60), "hour");
  if (mins < 7 * 24 * 60) return ago(Math.floor(mins / 1440), "day");
  const today = new Date();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

export const Avatar: React.FC<{ name: string; email?: string; size?: number }> = ({ name, email, size = 24 }) => (
  <span className="th-avatar" style={{ width: size, height: size, fontSize: Math.max(10, size / 2 - 1), background: colorIconColor(email || name) }} aria-hidden="true">
    {(name || "?").trim().charAt(0).toUpperCase()}
  </span>
);

/** "@Full Name" tokens of people on the books, shown bold. */
function withMentions(text: string, people: Person[]) {
  if (!people.length) return text;
  const names = people.map((p) => p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).sort((a, b) => b.length - a.length);
  const re = new RegExp(`@(${names.join("|")})`, "gi");
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    out.push(text.slice(last, m.index));
    out.push(
      <b key={m.index} className="th-mention">
        {m[0]}
      </b>
    );
    last = (m.index || 0) + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

const fmtFileSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

function readFileBase64(file: File): Promise<PendingAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Couldn't read ${file.name}.`));
    reader.onload = () => {
      const s = String(reader.result || "");
      const idx = s.indexOf(",");
      resolve({
        filename: file.name,
        content_type: file.type || "application/octet-stream",
        size: file.size,
        data_base64: idx >= 0 ? s.slice(idx + 1) : s,
      });
    };
    reader.readAsDataURL(file);
  });
}

/** The text box: @ suggests people; paperclip attaches files; "Assign to" picks who should follow up. */
const Composer: React.FC<{
  roster: Roster;
  placeholder: string;
  assignable: boolean;
  initialAssignee: Assignee | null;
  busy: boolean;
  autoFocus?: boolean;
  onError?: (m: string) => void;
  onSend: (text: string, assignee: Assignee | null | undefined, attachments: PendingAttachment[]) => Promise<void> | void;
}> = ({ roster, placeholder, assignable, initialAssignee, busy, autoFocus, onError, onSend }) => {
  const [text, setText] = useState("");
  const [assign, setAssign] = useState(!!initialAssignee);
  const [assignee, setAssignee] = useState<Assignee | null>(initialAssignee);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const options: Assignee[] = useMemo(
    () => [
      ...(roster.client ? [roster.client] : []),
      ...(roster.firm ? [roster.firm] : []),
      ...roster.people.filter((p) => p.id !== roster.me.id).map((p) => ({ kind: "user" as const, id: p.id, name: p.name })),
    ],
    [roster]
  );
  useEffect(() => {
    setAssign(!!initialAssignee);
    setAssignee(initialAssignee);
  }, [initialAssignee?.kind, initialAssignee?.id]);
  const suggestions = query === null ? [] : roster.people.filter((p) => p.id !== roster.me.id && p.name.toLowerCase().includes(query.toLowerCase())).slice(0, 6);
  const type = (value: string) => {
    setText(value);
    const at = value.slice(0, box.current?.selectionStart ?? value.length).match(/@([^@\n]{0,30})$/);
    setQuery(at ? at[1] : null);
  };
  const mention = (p: Person) => {
    const caret = box.current?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([^@\n]{0,30})$/, `@${p.name} `);
    setText(before + text.slice(caret));
    setQuery(null);
    window.setTimeout(() => box.current?.focus(), 0);
  };
  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    const incoming = Array.from(list);
    if (attachments.length + incoming.length > 5) {
      onError?.("Attach up to 5 files per comment.");
      return;
    }
    const tooBig = incoming.find((f) => f.size > 10 * 1024 * 1024);
    if (tooBig) {
      onError?.(`${tooBig.name} is larger than 10 MB.`);
      return;
    }
    try {
      const encoded = await Promise.all(incoming.map(readFileBase64));
      setAttachments((prev) => [...prev, ...encoded]);
    } catch (e) {
      onError?.(e instanceof Error ? e.message : "Couldn't attach file.");
    }
  };
  const canSend = (!!text.trim() || attachments.length > 0) && !busy;
  const send = async () => {
    if (!canSend) return;
    await onSend(text.trim(), assignable ? (assign ? assignee : null) : undefined, attachments);
    setText("");
    setAttachments([]);
    setQuery(null);
  };
  return (
    <div className="th-composer">
      <div className="th-input">
        <textarea
          ref={box}
          rows={1}
          value={text}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label={placeholder}
          maxLength={4000}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !suggestions.length) {
              e.preventDefault();
              void send();
            }
            if (e.key === "Escape") setQuery(null);
          }}
        />
        <div className="th-input-actions">
          <button
            type="button"
            className="th-attach"
            aria-label="Attach files"
            title="Attach files"
            disabled={busy || attachments.length >= 5}
            onClick={() => fileInput.current?.click()}
          >
            <DSvgAttachment01 size={16} />
          </button>
          <button type="button" className="th-send" aria-label="Send message" title="Send" disabled={!canSend} onClick={() => void send()}>
            <DSvgSend03Solid size={20} />
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>
        {suggestions.length > 0 && (
          <div className="th-suggest" role="listbox" aria-label="Mention someone">
            {suggestions.map((p) => (
              <button key={p.id} type="button" role="option" aria-selected={false} onMouseDown={(e) => (e.preventDefault(), mention(p))}>
                <Avatar name={p.name} email={p.email} size={20} />
                <span>{p.name}</span>
                <small>{p.side === "firm" ? "Firm" : "Client"}</small>
              </button>
            ))}
          </div>
        )}
      </div>
      {attachments.length > 0 && (
        <div className="th-pending-atts" aria-label="Attached files">
          {attachments.map((att, idx) => (
            <span key={`${att.filename}-${idx}`} className="th-att-chip pending">
              <DSvgAttachment01 size={13} />
              <span className="th-att-name">{att.filename}</span>
              <small>{fmtFileSize(att.size)}</small>
              <button type="button" aria-label={`Remove ${att.filename}`} onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}>
                <DSvgXClose size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      {assignable && options.length > 0 && (
        <div className="th-assign">
          <label className="th-assign-check">
            <input type="checkbox" checked={assign} onChange={(e) => setAssign(e.target.checked)} />
            <span>Assign to</span>
          </label>
          <select
            className="th-assign-pick"
            aria-label="Assign to"
            value={assignee ? `${assignee.kind}:${assignee.id}` : ""}
            onChange={(e) => {
              const next = options.find((o) => `${o.kind}:${o.id}` === e.target.value) || null;
              setAssignee(next);
              setAssign(!!next);
            }}
          >
            {!assignee && <option value="">Choose…</option>}
            {options.map((o) => (
              <option key={`${o.kind}:${o.id}`} value={`${o.kind}:${o.id}`}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
};

/** "Kira Tester" → "Kira T.", as Kira signs a comment. */
const shortName = (name: string) => {
  const [first, ...rest] = (name || "").trim().split(/\s+/);
  const last = rest[rest.length - 1];
  return last ? `${first} ${last.charAt(0).toUpperCase()}.` : first || "Someone";
};

/** Kira' comment: a chat bubble. Others' sit right of their 32px avatar (grey, top-left corner square) with
 * "Kira T. · 2 hours ago" under it; yours are blue on the right (bottom-right corner square). */
const Bubble: React.FC<{
  c: Comment;
  people: Person[];
  onReact: (reaction: string) => void;
  onEdit: (text: string) => void;
  onDelete: () => void;
}> = ({ c, people, onReact, onEdit, onDelete }) => {
  const [editing, setEditing] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const mine = c.mine && !c.deleted;
  const column = (
    <div className="th-col">
      <div className={`th-bubble-row ${mine ? "mine" : ""}`}>
        <div className={`th-bubble ${mine ? "mine" : ""} ${c.deleted ? "deleted" : ""}`}>
          {editing !== null ? (
            <div className="th-edit">
              <textarea value={editing} aria-label="Edit comment" onChange={(e) => setEditing(e.target.value)} autoFocus />
              <div>
                <button type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="button" className="primary" disabled={!editing.trim()} onClick={() => (onEdit(editing.trim()), setEditing(null))}>
                  Save
                </button>
              </div>
            </div>
          ) : (
            <>
              {(c.deleted || c.text) && <span className="th-text">{c.deleted ? "This comment was deleted." : withMentions(c.text, people)}</span>}
              {!c.deleted && c.attachments && c.attachments.length > 0 && (
                <span className="th-atts">
                  {c.attachments.map((att) => (
                    <a key={att.id} className="th-att-chip" href={att.url} download={att.filename}>
                      <DSvgAttachment01 size={13} />
                      <span className="th-att-name">{att.filename}</span>
                      <small>{fmtFileSize(att.size)}</small>
                    </a>
                  ))}
                </span>
              )}
            </>
          )}
          {!c.deleted && editing === null && (
            <span className="th-tools">
              <button type="button" aria-label="Add a reaction" title="React" onClick={() => setPicking((v) => !v)}>
                ☺
              </button>
              {c.mine && (
                <>
                  <button type="button" aria-label="Edit comment" title="Edit" onClick={() => setEditing(c.text)}>
                    ✎
                  </button>
                  <button type="button" aria-label="Delete comment" title="Delete" onClick={onDelete}>
                    🗑
                  </button>
                </>
              )}
            </span>
          )}
        </div>
      </div>
      {picking && (
        <div className={`th-react-pick ${mine ? "mine" : ""}`} role="group" aria-label="Reactions">
          {REACTIONS.map((r) => (
            <button key={r.key} type="button" aria-label={r.label} onClick={() => (onReact(r.key), setPicking(false))}>
              {r.glyph}
            </button>
          ))}
        </div>
      )}
      {c.reactions.length > 0 && (
        <div className={`th-reactions ${mine ? "mine" : ""}`}>
          {c.reactions.map((r) => (
            <button key={r.reaction} type="button" className={r.mine ? "mine" : ""} aria-label={`${REACTIONS.find((x) => x.key === r.reaction)?.label} (${r.count})`} onClick={() => onReact(r.reaction)}>
              {REACTIONS.find((x) => x.key === r.reaction)?.glyph} {r.count}
            </button>
          ))}
        </div>
      )}
      {!mine && (
        <div className="th-meta">
          <b>{shortName(c.author)}</b>
          <small>
            {when(c.created_at)}
            {c.edited_at && " · edited"}
          </small>
        </div>
      )}
    </div>
  );
  return (
    <li className={`th-comment ${mine ? "mine" : ""}`}>
      {mine ? (
        <>
          {column}
          <span className="th-avatar-slot" aria-hidden="true" />
        </>
      ) : (
        <>
          <Avatar name={c.author} email={c.author_email} size={32} />
          {column}
        </>
      )}
    </li>
  );
};

/** A thread's conversation and Kira' "Resolve Thread" (or, once resolved, Reopen). */
const ThreadBlock: React.FC<{ t: Thread; roster: Roster; busy: boolean; call: (path: string, init?: RequestInit) => void; showObject?: boolean }> = ({
  t,
  roster,
  busy,
  call,
  showObject,
}) => (
  <div className={`th-thread ${t.resolved_at ? "resolved" : ""}`}>
    {showObject && <div className="th-object">{t.object_name}</div>}
    <ul className="th-list">
      {t.comments.map((c) => (
        <Bubble
          key={c.id}
          c={c}
          people={roster.people}
          onReact={(reaction) => call(`/comments/${c.id}/reactions`, { method: "POST", body: JSON.stringify({ reaction }) })}
          onEdit={(text) => call(`/comments/${c.id}`, { method: "PATCH", body: JSON.stringify({ text }) })}
          onDelete={() => call(`/comments/${c.id}`, { method: "DELETE" })}
        />
      ))}
    </ul>
    <div className="th-resolve-row">
      {t.resolved_at ? (
        <button type="button" className="th-resolve" disabled={busy} title={`Resolved by ${t.resolved_by}`} onClick={() => call("/reopen", { method: "POST" })}>
          <DSvgCheckCircle size={16} /> Reopen Thread
        </button>
      ) : (
        <button type="button" className="th-resolve" disabled={busy} onClick={() => call("/resolve", { method: "POST" })}>
          <DSvgCheckCircle size={16} /> Resolve Thread
        </button>
      )}
    </div>
  </div>
);

const replyBody = (text: string, assignee: Assignee | null | undefined, attachments: PendingAttachment[]) =>
  JSON.stringify({
    text,
    assignee: assignee === undefined ? undefined : assignee ? { kind: assignee.kind, id: assignee.id } : { kind: "", id: "" },
    attachments: attachments.map(({ filename, content_type, data_base64 }) => ({ filename, content_type, data_base64 })),
  });

function useThreadCall(onUpdate: (id: string, t: Thread | null) => void, onError: (m: string) => void) {
  const [busy, setBusy] = useState(false);
  const call = async (id: string, path: string, init?: RequestInit) => {
    setBusy(true);
    try {
      const r = await api<any>(`/api/threads/${id}${path}`, init);
      onUpdate(id, r?.deleted ? null : (r as Thread));
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't update the comment.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, setBusy, call };
}

/** One thread with its own reply box (Checklist → Comments). */
export const ThreadCard: React.FC<{
  thread: Thread;
  roster: Roster;
  onUpdate: (t: Thread | null) => void;
  onError: (m: string) => void;
  showObject?: boolean;
}> = ({ thread: t, roster, onUpdate, onError, showObject }) => {
  const { busy, call } = useThreadCall((_, next) => onUpdate(next), onError);
  return (
    <div className="th-card">
      <ThreadBlock t={t} roster={roster} busy={busy} showObject={showObject} call={(path, init) => void call(t.id, path, init)} />
      <Composer
        roster={roster}
        placeholder="Reply and tag others with @…"
        assignable
        initialAssignee={t.assignee}
        busy={busy}
        onError={onError}
        onSend={(text, assignee, attachments) => call(t.id, "/comments", { method: "POST", body: replyBody(text, assignee, attachments) })}
      />
    </div>
  );
};

/** Kira' Comments panel for an item: "Collaborate with Comments" until there's a thread, the conversation, and one
 * box at the bottom — "Add a comment…" starts a thread, "Reply and tag others with @…" replies to the open one. */
export const ThreadPanel: React.FC<{
  kind: string;
  objectId: string;
  objectName: string;
  link: string;
  onError: (m: string) => void;
}> = ({ kind, objectId, objectName, link, onError }) => {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [roster, setRoster] = useState<Roster | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const errRef = useRef(onError);
  errRef.current = onError;
  const load = useCallback(() => {
    api<{ threads: Thread[] } & Roster>(`/api/threads?${new URLSearchParams({ kind, object_id: objectId })}`).then(
      (d) => {
        setThreads(d.threads);
        setRoster(d);
      },
      (e) => errRef.current(e instanceof Error ? e.message : "Couldn't load comments.")
    );
  }, [kind, objectId]);
  useEffect(load, [load]);
  // New comments from others arrive with their notification card (see NotificationStack).
  useEffect(() => {
    const again = () => load();
    window.addEventListener("kira-thread-activity", again);
    return () => window.removeEventListener("kira-thread-activity", again);
  }, [load]);
  const { busy, setBusy, call } = useThreadCall(
    (id, next) => setThreads((x) => (x || []).flatMap((y) => (y.id !== id ? [y] : next ? [next] : []))),
    (m) => errRef.current(m)
  );
  if (!threads || !roster) return <div className="th-panel" aria-busy="true" />;
  const open = threads.filter((t) => !t.resolved_at);
  const resolved = threads.filter((t) => t.resolved_at);
  const active = open[open.length - 1] || null;
  const send = async (text: string, assignee: Assignee | null | undefined, attachments: PendingAttachment[]) => {
    if (active) return call(active.id, "/comments", { method: "POST", body: replyBody(text, assignee, attachments) });
    setBusy(true);
    try {
      const t = await api<Thread>("/api/threads", {
        method: "POST",
        body: JSON.stringify({
          kind,
          object_id: objectId,
          object_name: objectName,
          link,
          text,
          assignee: assignee ? { kind: assignee.kind, id: assignee.id } : null,
          attachments: attachments.map(({ filename, content_type, data_base64 }) => ({ filename, content_type, data_base64 })),
        }),
      });
      setThreads((x) => [...(x || []), t]);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't add the comment.");
    } finally {
      setBusy(false);
    }
  };
  const shown = showResolved ? threads : open;
  return (
    <div className="th-panel">
      {shown.length === 0 ? (
        <div className="th-empty">
          <DSvgMessageChatSquare size={48} />
          <p>
            Collaborate with <b>Comments</b>
          </p>
          <small>Secured by Kira</small>
        </div>
      ) : (
        <div className="th-threads">
          {shown.map((t) => (
            <ThreadBlock key={t.id} t={t} roster={roster} busy={busy} call={(path, init) => void call(t.id, path, init)} />
          ))}
        </div>
      )}
      {resolved.length > 0 && (
        <button type="button" className="th-show-resolved" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? "Hide resolved comments" : `Show ${resolved.length} resolved ${resolved.length === 1 ? "thread" : "threads"}`}
        </button>
      )}
      <Composer
        roster={roster}
        placeholder={active ? "Reply and tag others with @…" : "Add a comment…"}
        assignable
        initialAssignee={active ? active.assignee : roster.default_assignee}
        busy={busy}
        onError={onError}
        onSend={send}
      />
    </div>
  );
};

// ---------------------------------------------------------------- notification cards
interface Note {
  id: string;
  legal_entity: string;
  event_type: string;
  message: string;
  target: string;
  actor_name: string;
  actor_email: string;
  status: string;
  created_at: string;
}

/** Kira' alerts list: a card for each new notification, above the Ask bar; click to open, ✕ to close, 5s to go. */
export const NotificationStack: React.FC<{ onOpen: (target: string) => void }> = ({ onOpen }) => {
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    let live = true;
    const poll = () =>
      api<{ notifications: Note[] }>("/api/notifications?fresh=true").then(
        (d) => {
          if (!live || !d.notifications.length) return;
          setNotes((x) => [...d.notifications.filter((n) => !x.some((y) => y.id === n.id)), ...x].slice(0, 4));
          window.dispatchEvent(new Event("kira-thread-activity"));
        },
        () => undefined
      );
    poll();
    const timer = window.setInterval(poll, 15000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    if (!notes.length) return;
    const t = window.setTimeout(() => setNotes((x) => x.slice(0, -1)), 5000);
    return () => window.clearTimeout(t);
  }, [notes]);
  if (!notes.length) return null;
  const close = (id: string) => setNotes((x) => x.filter((n) => n.id !== id));
  return (
    <div className="th-alerts" aria-live="polite">
      {notes.map((n) => (
        <div key={n.id} className="th-alert" role="status">
          <button
            type="button"
            className="th-alert-body"
            onClick={() => {
              void api(`/api/notifications/${n.id}`, { method: "POST", body: JSON.stringify({ status: "read" }) }).catch(() => undefined);
              close(n.id);
              if (n.target) onOpen(n.target);
            }}
          >
            <Avatar name={n.actor_name} email={n.actor_email} size={32} />
            <span className="th-alert-text">
              <b>{n.message}</b>
              <small>{when(n.created_at)}</small>
            </span>
          </button>
          <button type="button" className="th-alert-x" aria-label="Close" onClick={() => close(n.id)}>
            <DSvgXClose size={16} />
          </button>
        </div>
      ))}
    </div>
  );
};

/** Opens a link inside Kira (the app listens for history changes). */
export function openInKira(link: string) {
  if (!link) return;
  window.history.pushState(null, "", link);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** Checklist → Comments: one assigned thread, with its item, replies and Resolve. */
export const AssignedThread: React.FC<{ thread: Thread; onChanged: () => void; onError: (m: string) => void }> = ({ thread, onChanged, onError }) => {
  const [roster, setRoster] = useState<Roster | null>(null);
  const [t, setT] = useState<Thread | null>(thread);
  useEffect(() => {
    setT(thread);
    api<Roster>(`/api/threads?${new URLSearchParams({ kind: thread.kind, object_id: thread.object_id })}`).then(setRoster, () => undefined);
  }, [thread.id]);
  if (!roster) return <div className="th-panel" aria-busy="true" />;
  if (!t) return <div className="th-panel th-gone">This comment thread was removed.</div>;
  return (
    <div className="th-panel th-assigned-view">
      {t.link && (
        <button type="button" className="th-open" onClick={() => openInKira(t.link)}>
          Open {t.object_name || "item"}
        </button>
      )}
      <ThreadCard
        thread={t}
        roster={roster}
        showObject
        onError={onError}
        onUpdate={(next) => {
          setT(next);
          onChanged();
        }}
      />
    </div>
  );
};
