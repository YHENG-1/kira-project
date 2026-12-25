import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Terminal,
  BarChart3,
  ChevronRight,
  Copy,
  Check,
  XCircle,
} from "lucide-react";
import { KiraMark } from "./KiraMark";
import { KiraChart } from "./KiraChart";
import {
  SvgAddTransaction,
  SvgBarChartSquarePlus,
  SvgCalendarCheck01,
  SvgChevronLeft,
  SvgChevronRight,
  SvgCreditCardAngle,
  SvgInvoicing,
  SvgPlus,
  SvgScales02,
  SvgStars01,
  SvgUpload01,
  SvgXClose,
} from "./KiraIcons";
import { api, fmtCents, STOPPED } from "../api";
import {
  type AssistantBlock,
  type ObjectEntities,
  type QuestionBlock,
  parseKiraEntityMentions,
  useAssistantContext,
  useTransactionsUpdates,
} from "../core";
import { askKira, searchTerms, summarizeByTime, type AssistantWork, type YearSummary } from "../graphql/statements";
import { AskSearchResults, type Found } from "./AskSearchResults";

interface Message {
  role: "user" | "assistant";
  content: string;
  blocks?: AssistantBlock[];
  entities?: ObjectEntities;
  chart?: any;
  table?: { columns: string[]; rows: string[][] };
  engine?: string;
  period?: { start: string; end: string; label: string };
  suggestions?: string[];
  work?: AssistantWork | null;
  /** When it was said, for the line under a question. */
  at?: number;
}

const clock = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** "Worked for 6s": how long an answer took, in whole seconds. */
const workedFor = (work: AssistantWork) =>
  `Worked for ${work.durationMs < 1000 ? "<1s" : `${Math.round(work.durationMs / 1000)}s`}`;

const INITIAL_PROMPTS = [
  "What's our runway?",
  "Why did expenses change last month?",
  "Can we afford to hire 2 engineers at RM 12k/month?",
  "Top vendors this year",
  "Any unusual spend or anomalies?",
  "Who owes us money?",
];

interface AgentActivityItem {
  time: string;
  action: string;
  detail: string;
  confidence: string;
}

function renderMarkdownBold(text: string, entities?: ObjectEntities) {
  const segments = parseKiraEntityMentions(text, entities);
  return segments.map((seg, si) => {
    if (seg.type === "entity") {
      return (
        <span
          key={si}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-[#e8eefb] text-[#223358] font-bold text-[12px]"
          data-entity-kind={seg.identifier?.kind}
          data-entity-id={seg.identifier?.id}
        >
          {seg.text}
        </span>
      );
    }
    const parts = seg.text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={`${si}-${i}`} className="font-bold text-[#223358]">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <span key={`${si}-${i}`}>{part}</span>
      )
    );
  });
}

/** Keeps an overlay mounted during its exit animation cleanly. */
function useAnimatedPresence(active: boolean, exitMs = 200) {
  const [mounted, setMounted] = useState(active);
  const [phase, setPhase] = useState<"enter" | "exit">(active ? "enter" : "exit");

  useEffect(() => {
    if (active) {
      setMounted(true);
      setPhase("enter");
      return;
    }
    setPhase("exit");
    const timer = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(timer);
  }, [active, exitMs]);

  return { mounted, phase };
}

export const AskKiraDrawer: React.FC<{
  open: boolean;
  onOpen: (q?: string) => void;
  onClose: () => void;
  initialQuestion?: string;
  checklistCount?: number;
  onNavigate?: (tab: string, filter?: any) => void;
  /** Opens a page by its path inside the app, e.g. /transactions/12. */
  onOpenPath?: (path: string) => void;
  /** Whose questions these are; their initial sits beside each one. */
  userName?: string;
  docked?: boolean;
}> = ({
  open,
  onOpen,
  onClose,
  initialQuestion,
  checklistCount = 0,
  onNavigate,
  onOpenPath,
  userName = "",
  docked = false,
}) => {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: "assistant",
      content:
        "Hi! I'm **Kira AI**, your Autonomous General Ledger® agent. Ask me anything about your cash, burn, runway, vendor spend, Statements, or Close Checklist.",
      suggestions: INITIAL_PROMPTS,
      engine: "agl-local",
    },
  ]);
  const [floatingInput, setFloatingInput] = useState("");
  const [loading, setLoading] = useState(false);
  // What Kira reports doing while an answer is on its way, and which answer's steps are open.
  const [work, setWork] = useState<AssistantWork | null>(null);
  const [workOpen, setWorkOpen] = useState<number | null>(null);
  // The conversation continues on the thread the first answer came back on.
  const [threadId, setThreadId] = useState<string | null>(null);
  // What the letters typed so far match, looked up on each pause in typing.
  const [found, setFound] = useState<Found | null>(null);
  const [summaries, setSummaries] = useState<Record<string, YearSummary>>({});
  // Lets "Stop Answering" drop the answer that is on its way.
  const stopAnswer = useRef<AbortController | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [seeMore, setSeeMore] = useState(false);
  const typed = useRef("");

  useEffect(() => {
    const text = floatingInput.trim();
    typed.current = text;
    if (text.length < 2) {
      setFound(null);
      setSeeMore(false);
      return;
    }
    const timer = setTimeout(() => {
      searchTerms(text, seeMore ? 25 : 3)
        .then((result) => {
          if (typed.current !== result.text) return;
          setFound(result);
          // Names first; each one's last twelve months follows in a request of its own.
          return summarizeByTime(result.top.results.map((h) => ({ kind: h.objectId.kind as "Category" | "Party", id: h.objectId.id }))).then(
            (years) => typed.current === result.text && setSummaries((known) => ({ ...known, ...years }))
          );
        })
        .catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [floatingInput, seeMore]);

  const hits = found && found.top.total + found.transactions.total > 0 ? found : null;
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [manualDocked, setManualDocked] = useState<boolean | null>(null);
  const createRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [agentPanelTab, setAgentPanelTab] = useState<
    "suggestions" | "chat" | "recentActivity"
  >("suggestions");
  const [recentActivity, setRecentActivity] = useState<AgentActivityItem[]>([]);
  const { dispatch: dispatchAssistant } = useAssistantContext();
  const { entities: globalEntities, mergeEntities, notifyTransactionMutation } = useTransactionsUpdates();

  useEffect(() => {
    if (!open || agentPanelTab !== "recentActivity") return;
    fetch("/api/ai/activity")
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) setRecentActivity(rows);
      })
      .catch(() => undefined);
  }, [open, agentPanelTab]);

  useEffect(() => {
    setManualDocked(null);
  }, [docked]);

  const isDocked = manualDocked ?? docked;
  const [visualDocked, setVisualDocked] = useState(isDocked);
  const [isExpandAnimating, setIsExpandAnimating] = useState(false);
  const prevDockedRef = useRef(isDocked);

  // Two-phase E0 expand/collapse animation matching Kira index-xj4DORRb.js
  useEffect(() => {
    if (prevDockedRef.current === isDocked) return;
    prevDockedRef.current = isDocked;

    const el = barRef.current;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!el || reduced || typeof el.animate !== "function") {
      setVisualDocked(isDocked);
      setIsExpandAnimating(false);
      return;
    }

    let cancelled = false;
    if (!isDocked) setIsExpandAnimating(true);

    let anim2: Animation | null = null;
    const anim1 = el.animate(
      [
        { opacity: 1, transform: "scale(1)" },
        { opacity: 0, transform: "scale(0.85)" },
      ],
      { duration: 250, easing: "cubic-bezier(0.25, 0.1, 0.25, 1)", fill: "forwards" }
    );

    anim1.finished
      .then(() => {
        if (cancelled) return;
        anim1.cancel();
        setVisualDocked(isDocked);
        requestAnimationFrame(() => {
          if (cancelled || !barRef.current) return;
          anim2 = barRef.current.animate(
            [
              { opacity: 0, transform: "scale(0.7)" },
              { opacity: 1, transform: "scale(1)" },
            ],
            { duration: 350, easing: "cubic-bezier(0.34, 1.2, 0.64, 1)", fill: "none" }
          );
          anim2.finished
            .then(() => {
              if (cancelled) return;
              setIsExpandAnimating(false);
              if (!isDocked) {
                requestAnimationFrame(() => inputRef.current?.focus());
              }
            })
            .catch(() => {});
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      anim1.cancel();
      anim2?.cancel();
      setIsExpandAnimating(false);
    };
  }, [isDocked]);

  const panelPresence = useAnimatedPresence(open && !isExpandAnimating, 200);
  const createPresence = useAnimatedPresence(quickCreateOpen, 200);

  useEffect(() => {
    if (!quickCreateOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (createRef.current && !createRef.current.contains(e.target as Node)) {
        setQuickCreateOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQuickCreateOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [quickCreateOpen]);

  // @-Entity Mention Typeahead (matches AskAgentDrawerContent-CRjK-_nM.js)
  const atTokenMatch = floatingInput.match(/(?:^|\s)@([a-zA-Z0-9\s_&-]*)$/);
  const atQuery = atTokenMatch ? atTokenMatch[1].trim().toLowerCase() : null;
  const allMentionCandidates = React.useMemo(() => {
    const cats = Object.values(globalEntities.categories || {}).map((c: any) => ({
      id: c.id,
      name: c.name,
      kind: "Category",
    }));
    const parties = Object.values(globalEntities.parties || {}).map((p: any) => ({
      id: p.id,
      name: p.name,
      kind: p.kind === "customer" ? "Customer" : "Vendor",
    }));
    const depts = Object.values(globalEntities.departments || {}).map((d: any) => ({
      id: d.id,
      name: d.name,
      kind: "Department",
    }));
    const combined = [...cats, ...parties, ...depts];
    if (combined.length > 0) return combined;
    return [
      { id: "cat-1", name: "Software & SaaS", kind: "Category" },
      { id: "cat-2", name: "Cloud Infrastructure", kind: "Category" },
      { id: "cat-3", name: "Payroll & Benefits", kind: "Category" },
      { id: "cat-4", name: "Marketing & Ads", kind: "Category" },
      { id: "pty-1", name: "Amazon Web Services", kind: "Vendor" },
      { id: "pty-2", name: "Rippling Payroll", kind: "Vendor" },
      { id: "pty-3", name: "Figma", kind: "Vendor" },
      { id: "pty-4", name: "Stripe Enterprise", kind: "Customer" },
      { id: "dpt-1", name: "Engineering", kind: "Department" },
      { id: "dpt-2", name: "Go-To-Market", kind: "Department" },
    ];
  }, [globalEntities]);

  const atSuggestions = React.useMemo(() => {
    if (atQuery === null) return [];
    return allMentionCandidates
      .filter((item) => !atQuery || item.name.toLowerCase().includes(atQuery))
      .slice(0, 6);
  }, [atQuery, allMentionCandidates]);

  const insertAtMention = (item: { id: string; name: string; kind: string }) => {
    const replaced = floatingInput.replace(/(^|\s)@([a-zA-Z0-9\s_&-]*)$/, `$1@${item.name} `);
    setFloatingInput(replaced);
  };

  React.useEffect(() => {
    if (open && initialQuestion) {
      setAgentPanelTab("chat");
      sendQuestion(initialQuestion);
    }
  }, [open, initialQuestion]);

  // Kira Quick Create keyboard shortcuts (Alt+T, Alt+I, Alt+R, Alt+E from index-xj4DORRb.js)
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        onNavigate?.("transaction_new");
      } else if (e.altKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        onNavigate?.("invoices");
      } else if (e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        onNavigate?.("reports");
      } else if (e.altKey && e.key.toLowerCase() === "e") {
        e.preventDefault();
        onNavigate?.("reconciliations");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onNavigate]);

  async function sendQuestion(q: string, qaResponses?: { questionId: string; choiceId?: string; customText?: string }[]) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    if (!open) onOpen();
    setAgentPanelTab("chat");
    const nextHistory = [...messages, { role: "user" as const, content: trimmed, at: Date.now() }];
    setMessages(nextHistory);
    setFloatingInput("");
    setLoading(true);
    setWork(null);
    const stopper = new AbortController();
    stopAnswer.current = stopper;
    try {
      const res = await askKira(
        {
          question: trimmed,
          threadId,
          qaResponses,
        },
        (event) => event.work && setWork(event.work),
        stopper.signal
      );
      setThreadId(res.threadId);
      if (res.entities) {
        mergeEntities(res.entities);
      }
      dispatchAssistant({ type: "RECEIVE_ASSISTANT_TURN", turn: res });
      if (qaResponses?.length) {
        notifyTransactionMutation({ type: "bulk_update" });
      }
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.answer,
          blocks: res.content,
          entities: res.entities,
          chart: res.chart,
          table: res.table,
          engine: res.engine,
          period: res.period,
          suggestions: res.suggestions,
          work: res.work,
        },
      ]);
    } catch (e: any) {
      // Stopped on purpose: the question stays, and there is simply no answer under it.
      if (e?.status !== STOPPED) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: `Error querying ledger: ${e.message}` },
        ]);
      }
    } finally {
      stopAnswer.current = null;
      setLoading(false);
      setWork(null);
    }
  }

  return (
    <>
      {/* ===================================================================
          CENTERED FLOATING POPOVER ABOVE #agent-floating-bar (M0 in index-xj4DORRb.js)
          Opens directly above the floating agent bar, NOT as a side drawer!
          =================================================================== */}
      {panelPresence.mounted && (
        <div
          className={`fixed inset-0 z-30 bg-[#040911]/10 kira-ask-backdrop ${panelPresence.phase}`}
          onClick={onClose}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`kira-ask-panel ${panelPresence.phase} ${agentPanelTab === "chat" && !hits ? "chat" : ""} ${
              visualDocked ? "docked" : ""
            }`}
          >
            {hits ? (
              <AskSearchResults
                found={hits}
                summaries={summaries}
                expanded={seeMore}
                onExpand={() => setSeeMore(true)}
                onOpen={(path) => {
                  setFloatingInput("");
                  onClose();
                  onOpenPath?.(path);
                }}
              />
            ) : (
            <>
            <div className="kira-ask-head">
              <div className="kira-ask-title">
                {agentPanelTab === "suggestions"
                  ? "Suggested Prompts"
                  : agentPanelTab === "recentActivity"
                  ? "Recent Activity"
                  : "Ask Kira"}
              </div>
              <div className="kira-ask-links">
                {(
                  [
                    { id: "suggestions", label: "Suggestions" },
                    { id: "chat", label: "Ask Kira" },
                    { id: "recentActivity", label: "Recent Activity" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAgentPanelTab(t.id)}
                    className={`kira-ask-link ${agentPanelTab === t.id ? "active" : ""}`}
                  >
                    {t.label}
                  </button>
                ))}
                {agentPanelTab === "chat" && messages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages((prev) => prev.slice(0, 1));
                      setThreadId(null);
                    }}
                    className="kira-ask-link"
                  >
                    Clear History
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  className="kira-ask-close"
                >
                  <SvgXClose size={14} strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* Popover Body */}
            {agentPanelTab === "suggestions" ? (
              <div className="kira-prompt-list">
                {INITIAL_PROMPTS.map((q, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="kira-prompt-row"
                  >
                    <SvgStars01 size={18} strokeWidth={1.35} className="shrink-0 text-[#32497f]" />
                    <span>{q}</span>
                  </button>
                ))}
              </div>
            ) : agentPanelTab === "recentActivity" ? (
              <div className="kira-activity-list">
                {recentActivity.length === 0 ? (
                  <div className="p-6 text-center text-[12.5px] text-[#7080a5]">
                    No recent autonomous ledger activity yet.
                  </div>
                ) : (
                  recentActivity.map((act, i) => (
                    <div key={i} className="kira-activity-row space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold text-[#32497f]">
                          {act.action}
                        </span>
                        <span className="text-[11px] font-semibold text-[#7080a5] shrink-0">
                          {act.time}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] text-[#7080a5]">{act.detail}</span>
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-[6px] bg-[#00ffbe] text-[#32497f] shrink-0">
                          {act.confidence}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="p-4 overflow-y-auto space-y-4 max-h-[55vh]">
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`kira-chat-msg flex flex-col ${
                      m.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    {m.work && (
                      <div className="mb-1.5 text-[11.5px] text-[#7080a5]">
                        <button
                          type="button"
                          className="flex items-center gap-1 font-bold hover:text-[#32497f]"
                          aria-expanded={workOpen === idx}
                          onClick={() => setWorkOpen(workOpen === idx ? null : idx)}
                        >
                          {workedFor(m.work)}
                          <ChevronRight className={`w-3 h-3 transition-transform ${workOpen === idx ? "rotate-90" : ""}`} />
                        </button>
                        {workOpen === idx && (
                          <ol className="mt-1 ml-1 space-y-0.5 list-none">
                            {m.work.steps.map((s) => (
                              <li key={s.sequence}>{s.text}</li>
                            ))}
                          </ol>
                        )}
                      </div>
                    )}
                    {m.role === "user" && (
                      <div className="flex flex-col items-end max-w-[92%]">
                        <div className="flex items-center gap-3">
                          <div className="rounded-[22px] px-4 py-2.5 text-[13.5px] leading-relaxed bg-[#f0f2f7] text-[#32497f]">{m.content}</div>
                          <span
                            aria-hidden="true"
                            className="w-7 h-7 shrink-0 rounded-full bg-[#223358] text-white text-[12px] font-bold flex items-center justify-center"
                          >
                            {(userName.trim()[0] || "Y").toUpperCase()}
                          </span>
                        </div>
                        <div className="mt-1.5 mr-10 text-[11.5px] text-[#7080a5]">
                          <b className="font-extrabold text-[#32497f]">You</b>
                          {m.at ? <span className="ml-2">{clock(m.at)}</span> : null}
                        </div>
                      </div>
                    )}
                    <div
                      hidden={m.role === "user"}
                      className="max-w-[92%] rounded-2xl px-4 py-3 text-[13px] leading-relaxed bg-[#f5f6f9] border border-[#eaedf2] text-[#32497f] rounded-bl-xs"
                    >
                      <div>{m.role === "user" ? null : renderMarkdownBold(m.content, m.entities || globalEntities)}</div>

                      {m.blocks
                        ?.filter((b): b is QuestionBlock => b.__typename === "QuestionBlock")
                        .map((qb) => (
                          <div
                            key={qb.id}
                            className="mt-3 p-3 rounded-xl bg-white border border-[#eaedf2] space-y-2"
                          >
                            <div className="text-xs font-extrabold text-[#223358]">
                              {qb.prompt.split("\n")[0]}
                            </div>
                            {qb.prompt.split("\n")[1] && (
                              <div className="text-[11.5px] text-[#7080a5]">
                                {qb.prompt.split("\n")[1]}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {qb.choices.map((ch) => (
                                <button
                                  key={ch.id}
                                  type="button"
                                  disabled={loading}
                                  onClick={() => {
                                    if (ch.id === "inspect_needs_review") {
                                      onNavigate?.("ledger", { status: "needs_review" });
                                      onClose();
                                    } else {
                                      sendQuestion(ch.label, [{ questionId: qb.id, choiceId: ch.id }]);
                                    }
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[11.5px] font-bold bg-[#223358] text-white hover:bg-[#32497f] transition"
                                >
                                  {ch.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}

                      {m.period && (
                        <div className="mt-2 text-[11px] font-mono text-[#7080a5] flex items-center gap-1.5">
                          <Terminal className="w-3 h-3 text-[#00a69c]" />
                          Period: {m.period.label} ({m.period.start} → {m.period.end})
                        </div>
                      )}

                      {m.chart && m.chart.data && m.chart.data.length > 0 && (
                        <div className="mt-3 p-3 rounded-xl bg-white border border-[#eaedf2]">
                          <div className="text-[11px] font-extrabold text-[#32497f] mb-2 flex items-center gap-1.5 uppercase tracking-wider">
                            <BarChart3 className="w-3.5 h-3.5 text-[#00a69c]" />
                            {m.chart.series[0]}
                          </div>
                          <div className="h-40 w-full">
                            <KiraChart
                              keys={m.chart.data.map((d: any) => String(d[m.chart!.x] ?? ""))}
                              rawLabels
                              interval="month"
                              kind={m.chart.type === "area" ? "line" : "bar"}
                              height={126}
                              values={m.chart.data.map((d: any) => Number(d[m.chart!.series[0]] || 0))}
                              tooltip={(i) => (
                                <div className="dch-tip-list">
                                  <div>
                                    <small>{String(m.chart!.data[i]?.[m.chart!.x] ?? "")}</small>
                                    <b>{fmtCents(Number(m.chart!.data[i]?.[m.chart!.series[0]] || 0))}</b>
                                  </div>
                                </div>
                              )}
                            />
                          </div>
                        </div>
                      )}

                      {m.table && m.table.rows && m.table.rows.length > 0 && (
                        <div className="mt-3 overflow-hidden rounded-lg border border-[#eaedf2] bg-white">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-[#f5f6f9] text-[#7080a5] text-[10px] uppercase border-b border-[#eaedf2]">
                              <tr>
                                {m.table.columns.map((c, i) => (
                                  <th
                                    key={i}
                                    className={`px-3 py-1.5 font-bold ${
                                      i === m.table!.columns.length - 1 ? "text-right" : ""
                                    }`}
                                  >
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#eaedf2]">
                              {m.table.rows.map((r, ri) => (
                                <tr key={ri} className="kira-row-hover">
                                  {r.map((cell, ci) => (
                                    <td
                                      key={ci}
                                      className={`px-3 py-1.5 ${
                                        ci === r.length - 1
                                          ? "text-right font-mono font-bold text-[#32497f] tabular-nums"
                                          : "text-[#32497f]"
                                      }`}
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {m.role === "assistant" && m.work && (
                      <button
                        type="button"
                        title={copied === idx ? "Copied" : "Copy"}
                        aria-label="Copy answer"
                        className="mt-1.5 p-1 rounded-md text-[#7080a5] hover:text-[#32497f] hover:bg-[#eef1f6]"
                        onClick={() => {
                          navigator.clipboard?.writeText(m.content.replace(/\*\*/g, "")).then(() => {
                            setCopied(idx);
                            setTimeout(() => setCopied((now) => (now === idx ? null : now)), 1500);
                          });
                        }}
                      >
                        {copied === idx ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    )}

                    {m.suggestions && m.suggestions.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.suggestions.map((s, si) => (
                          <button
                            key={si}
                            onClick={() => sendQuestion(s)}
                            className="text-[11.5px] px-2.5 py-1 rounded-full bg-[#f5f6f9] hover:bg-[#f1f5fd] text-[#32497f] hover:text-[#205DFC] border border-[#c1c8d9] transition font-semibold"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {loading && (
                  <>
                    <div className="flex items-center gap-3 text-[14px] font-bold" role="status">
                      <span className="flex items-center gap-[5px]" aria-hidden="true">
                        {["#399CD4", "#4a8fe0", "#5574e6", "#5E5BE9"].map((color, i) => (
                          <i key={i} className="w-[6px] h-[6px] rounded-full animate-pulse" style={{ background: color, animationDelay: `${i * 160}ms` }} />
                        ))}
                      </span>
                      <span className="kira-thinking-shimmer">
                        {work?.steps.length ? work.steps[work.steps.length - 1].text : "Thinking…"}
                      </span>
                    </div>
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        onClick={() => stopAnswer.current?.abort()}
                        className="px-3.5 py-1.5 rounded-full bg-[#eef1f6] text-[12.5px] font-extrabold text-[#32497f] flex items-center gap-1.5 hover:bg-[#e3e8f0]"
                      >
                        <XCircle className="w-4 h-4" strokeWidth={1.8} /> Stop Answering
                      </button>
                    </div>
                  </>
                )}
                {!loading && messages.some((m) => m.work) && (
                  <p className="pt-1 text-center text-[11.5px] text-[#7080a5]">Ask Kira is AI and can make mistakes. Please double-check responses.</p>
                )}
              </div>
            )}
            {agentPanelTab === "chat" && visualDocked && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (floatingInput.trim()) sendQuestion(floatingInput);
                }}
                className="px-4 py-3 border-t border-[#eaedf2] flex items-center gap-2 bg-[#fbfbfb]"
              >
                <input
                  type="text"
                  value={floatingInput}
                  onChange={(e) => setFloatingInput(e.target.value)}
                  placeholder="Ask a follow-up…"
                  autoComplete="off"
                  className="flex-1 bg-white border border-[#eaedf2] rounded-full px-3.5 py-2 text-[13px] text-[#32497f] placeholder-[#7080a5] focus:outline-none focus:border-[#399CD4]"
                />
              </form>
            )}
            </>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================
          EXACT #agent-floating-bar (._66b9fd8 in index-98qz9gCr.css & K$ in index-xj4DORRb.js)
          Radial gradient pill + circular #223358 Checklist & '+' Create buttons + collapse button
          =================================================================== */}
      <div
        id="agent-floating-bar"
        ref={barRef}
        className={`kira-floating-bar ${visualDocked ? "docked" : ""} ${
          open ? "agent-bar-active" : ""
        }`}
        // While the panel is open the bar stays above its backdrop, so the box and its
        // Clear button can still be clicked instead of the click closing the panel.
        style={open || panelPresence.mounted || quickCreateOpen ? { zIndex: 45 } : undefined}
      >
        {visualDocked ? (
          <div className="kira-dock-expand">
            <button
              type="button"
              className="kira-dock-toggle-btn"
              title="Expand Ask Kira"
              aria-label="Expand Ask Kira"
              onClick={() => {
                setQuickCreateOpen(false);
                setManualDocked(false);
                if (!open) onOpen();
              }}
            >
              <SvgChevronLeft size={16} strokeWidth={1.5} />
            </button>
          </div>
        ) : (
          <div className="kira-dock-collapse">
            <button
              type="button"
              className="kira-dock-toggle-btn"
              title="Collapse Ask Kira"
              aria-label="Collapse Ask Kira"
              onClick={() => {
                setQuickCreateOpen(false);
                setManualDocked(true);
                onClose();
              }}
            >
              <SvgChevronRight size={16} strokeWidth={1.5} />
            </button>
          </div>
        )}

        {visualDocked ? (
          <div className="kira-orb-slot">
            <button
              type="button"
              className="kira-orb"
              title="Ask Kira"
              onClick={() => {
                setQuickCreateOpen(false);
                onOpen();
              }}
            >
              <KiraMark size={16} />
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setQuickCreateOpen(false);
              if (floatingInput.trim()) {
                sendQuestion(floatingInput);
              } else {
                onOpen();
              }
            }}
            className={`kira-floating-input-wrap relative ${open ? "active" : ""}`}
          >
            {atSuggestions.length > 0 && (
              <div
                role="listbox"
                aria-label="Entity mentions"
                className="absolute bottom-full left-0 mb-2 w-72 rounded-xl bg-white border border-[#c1c8d9] shadow-xl py-1.5 z-50"
              >
                <div className="px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-[#7080a5]">
                  Mention Entity (@)
                </div>
                {atSuggestions.map((item) => (
                  <button
                    key={`${item.kind}-${item.id}`}
                    type="button"
                    role="option"
                    onClick={() => insertAtMention(item)}
                    className="w-full px-3 py-1.5 text-left hover:bg-[#f1f5fd] flex items-center justify-between text-xs font-bold text-[#223358]"
                  >
                    <span>@{item.name}</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#eaedf2] text-[#7080a5]">
                      {item.kind}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {/* AI Orb (L$) */}
            <button
              type="button"
              className="kira-orb"
              title="Ask Kira"
              onClick={() => {
                setQuickCreateOpen(false);
                onOpen();
              }}
            >
              <KiraMark size={16} />
            </button>

            <input
              id="ask-kira-agent-input"
              ref={inputRef}
              type="text"
              value={floatingInput}
              onFocus={() => {
                setQuickCreateOpen(false);
                if (!open) onOpen();
              }}
              onChange={(e) => setFloatingInput(e.target.value)}
              placeholder="Ask Kira…"
              autoComplete="off"
              className="flex-1 bg-transparent px-0.5 text-[14px] text-[#32497f] placeholder-[#32497f] focus:outline-none min-w-0"
            />
            {floatingInput && (
              <button
                type="button"
                title="Clear"
                aria-label="Clear"
                onClick={() => setFloatingInput("")}
                className="p-1 mr-1 rounded-full text-[#32497f] hover:bg-[#e3e8f0]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </form>
        )}

        {/* Right Circular Action Buttons (i0 in index-xj4DORRb.js) */}
        <div
          className={`flex items-center gap-[10px] ${
            visualDocked ? "flex-col-reverse" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setQuickCreateOpen(false);
              onNavigate?.("checklist");
            }}
            title="Checklist"
            className="kira-round-btn"
          >
            <SvgCalendarCheck01 size={20} strokeWidth={1.5} stroke="currentColor" />
            {checklistCount > 0 && (
              <span className="kira-dock-badge">
                {checklistCount}
              </span>
            )}
          </button>

          {/* 2. Circular '+' Quick Create Button (U1) */}
          <div ref={createRef} className="relative">
            <button
              type="button"
              onClick={() => setQuickCreateOpen((v) => !v)}
              title="Create (+)"
              aria-expanded={quickCreateOpen}
              className={`kira-round-btn ${quickCreateOpen ? "active" : ""}`}
            >
              {quickCreateOpen ? (
                <SvgXClose size={20} strokeWidth={1.5} />
              ) : (
                <SvgPlus size={20} strokeWidth={1.5} />
              )}
            </button>

            {createPresence.mounted && (
              <div className={`kira-create-menu ${createPresence.phase}`}>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("transaction_new");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico tx">
                    <SvgAddTransaction size={22} strokeWidth={1.5} />
                  </span>
                  <span>Add Transaction</span>
                  <span className="kira-create-key">Alt+T</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("invoices");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico inv">
                    <SvgInvoicing size={22} strokeWidth={1.5} />
                  </span>
                  <span>Create Invoice</span>
                  <span className="kira-create-key">Alt+I</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("bills");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico bill">
                    <SvgCreditCardAngle size={22} strokeWidth={1.5} />
                  </span>
                  <span>Upload Bill…</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("reports");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico rep">
                    <SvgBarChartSquarePlus size={22} strokeWidth={1.5} />
                  </span>
                  <span>Run Report</span>
                  <span className="kira-create-key">Alt+R</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("reconciliations");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico rec">
                    <SvgScales02 size={22} strokeWidth={1.5} />
                  </span>
                  <span>Start Reconciliation</span>
                  <span className="kira-create-key">Alt+E</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuickCreateOpen(false);
                    onNavigate?.("vault");
                  }}
                  className="kira-create-pill"
                >
                  <span className="kira-create-ico doc">
                    <SvgUpload01 size={22} strokeWidth={1.5} />
                  </span>
                  <span>Upload Document…</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
