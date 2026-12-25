import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { GROUP, groupOf, type CategoryAccount } from "../views/CategoriesView";

/*
 * The Agent Instructions editor, as Kira' works (recorded 2026-11-13):
 * - a text box holding the instructions as markdown lines ("- Flag ... **$75** ...");
 * - @Category / @Customer / @Vendor open a picker of that kind; typing "@" opens one across all of them;
 *   what is typed after the "@" narrows it; Enter or a click inserts a tag (shown as "@Gusto");
 * - "> $" and "< $" insert that text where the cursor is.
 * Tags are kept in the text as **@Name**.
 */

export type MentionKind = "category" | "customer" | "vendor" | "all";
export interface MentionParty {
  id: number;
  name: string;
  kind: string;
}

interface Option {
  key: string;
  kind: "Category" | "Party";
  name: string;
  sub: string;
  code?: string;
}

export interface InstructionEditorHandle {
  insertText: (text: string) => void;
  startMention: (kind: MentionKind) => void;
  focus: () => void;
}

interface Props {
  initial: string;
  accounts: CategoryAccount[];
  parties: MentionParty[];
  onChange: (markdown: string) => void;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function toHtml(markdown: string, kinds: Map<string, string>): string {
  return markdown
    .split("\n")
    .map((line) =>
      esc(line).replace(/\*\*@([^*]+)\*\*/g, (_m, name) => {
        const kind = kinds.get(name.toLowerCase()) || "Party";
        return `<span class="krc-mention" contenteditable="false" data-kind="${kind}" data-name="${name}">@${name}</span>`;
      })
    )
    .join("<br>");
}

function toMarkdown(root: HTMLElement): string {
  let out = "";
  const walk = (n: Node, first: boolean) => {
    if (n.nodeType === Node.TEXT_NODE) {
      out += (n.textContent || "").replace(/ /g, " ");
      return;
    }
    const el = n as HTMLElement;
    if (el.classList?.contains("krc-mention")) {
      out += `**@${el.dataset.name}**`;
      return;
    }
    if (el.tagName === "BR") {
      out += "\n";
      return;
    }
    if ((el.tagName === "DIV" || el.tagName === "P") && !first && !out.endsWith("\n")) out += "\n";
    el.childNodes.forEach((c, i) => walk(c, i === 0 && first));
  };
  root.childNodes.forEach((c, i) => walk(c, i === 0));
  return out.replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "");
}

export const InstructionEditor = React.forwardRef<InstructionEditorHandle, Props>(({ initial, accounts, parties, onChange }, ref) => {
  const box = useRef<HTMLDivElement>(null);
  const [mention, setMention] = useState<{ kind: MentionKind; query: string } | null>(null);
  const [active, setActive] = useState(0);

  const options = useMemo<Option[]>(() => {
    const cats: Option[] = accounts
      .filter((a) => a.active !== false && a.subtype !== "suspense")
      .map((a) => ({ key: `c${a.id}`, kind: "Category", name: a.name, code: a.code, sub: GROUP[groupOf(a)]?.name || a.type }));
    const ps = (kind: string) =>
      parties.filter((p) => p.kind === kind).map((p) => ({ key: `p${p.id}`, kind: "Party" as const, name: p.name, sub: kind === "customer" ? "Customer" : "Vendor" }));
    if (!mention) return [];
    const pool = mention.kind === "category" ? cats : mention.kind === "customer" ? ps("customer") : mention.kind === "vendor" ? ps("vendor") : [...cats, ...ps("vendor"), ...ps("customer")];
    const q = mention.query.trim().toLowerCase();
    return (q ? pool.filter((o) => o.name.toLowerCase().includes(q) || o.sub.toLowerCase().includes(q)) : pool).slice(0, 8);
  }, [mention, accounts, parties]);

  const kinds = useMemo(() => {
    const m = new Map<string, string>();
    accounts.forEach((a) => m.set(a.name.toLowerCase(), "Category"));
    parties.forEach((p) => m.set(p.name.toLowerCase(), "Party"));
    return m;
  }, [accounts, parties]);

  useEffect(() => {
    if (box.current) box.current.innerHTML = toHtml(initial, kinds);
    // only when a new text is loaded into the editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const emit = () => box.current && onChange(toMarkdown(box.current));

  function caretInBox(): Range | null {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || !box.current) return null;
    const r = sel.getRangeAt(0);
    return box.current.contains(r.startContainer) ? r : null;
  }

  function placeCaretAtEnd() {
    const el = box.current!;
    el.focus();
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
  }

  function insertText(text: string) {
    if (!caretInBox()) placeCaretAtEnd();
    document.execCommand("insertText", false, text);
    emit();
  }

  useImperativeHandle(ref, () => ({
    insertText: (t) => insertText(t),
    startMention: (kind) => {
      if (!caretInBox()) placeCaretAtEnd();
      document.execCommand("insertText", false, "@");
      setMention({ kind, query: "" });
      setActive(0);
      emit();
    },
    focus: () => placeCaretAtEnd(),
  }));

  /** The "@query" just before the caret, if the caret is in a mention. */
  function currentQuery(): { node: Text; at: number; query: string } | null {
    const r = caretInBox();
    if (!r || r.startContainer.nodeType !== Node.TEXT_NODE) return null;
    const node = r.startContainer as Text;
    const before = (node.textContent || "").slice(0, r.startOffset);
    const at = before.lastIndexOf("@");
    if (at < 0) return null;
    const query = before.slice(at + 1);
    if (query.length > 40 || /\n/.test(query)) return null;
    return { node, at, query };
  }

  function onInput() {
    const q = currentQuery();
    if (q) {
      setMention((m) => ({ kind: m?.kind || "all", query: q.query }));
      setActive(0);
    } else if (mention) {
      setMention(null);
    }
    emit();
  }

  function choose(o: Option) {
    const q = currentQuery();
    if (!q) return;
    const range = document.createRange();
    range.setStart(q.node, q.at);
    range.setEnd(q.node, q.at + 1 + q.query.length);
    range.deleteContents();
    const span = document.createElement("span");
    span.className = "krc-mention";
    span.contentEditable = "false";
    span.dataset.kind = o.kind;
    span.dataset.name = o.name;
    span.textContent = `@${o.name}`;
    range.insertNode(span);
    const space = document.createTextNode(" ");
    span.after(space);
    const sel = window.getSelection()!;
    const r = document.createRange();
    r.setStart(space, 1);
    r.collapse(true);
    sel.removeAllRanges();
    sel.addRange(r);
    setMention(null);
    emit();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!mention || !options.length) {
      if (mention && e.key === "Escape") setMention(null);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape") {
      setMention(null);
    }
  }

  return (
    <div className="krc-editor-wrap">
      <div
        ref={box}
        className="krc-editor-box"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Agent Instructions"
        onInput={onInput}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setMention(null), 200)}
      />
      {mention && options.length > 0 && (
        <div className="krc-picker" role="listbox">
          {options.map((o, i) => (
            <button
              type="button"
              role="option"
              aria-selected={i === active}
              key={o.key}
              className={i === active ? "on" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
            >
              <b>{o.name}</b>
              {o.code && <i>{o.code}</i>}
              <small>{o.kind === "Category" ? `- ${o.sub}` : o.sub}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
InstructionEditor.displayName = "InstructionEditor";
