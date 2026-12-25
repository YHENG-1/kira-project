// API client, formatting helpers, and Kira design tokens
// Kira UI icon and category color tokens

export const SIGNED_OUT_EVENT = "kira-signed-out";

// Every request to Kira's API names the business it works on (X-Kira-Legal-Entity, the /@slug in the address), so
// several businesses' books can be open in different tabs. The live WebSocket names it in its address instead.
let currentLegalEntity = "";
export function setCurrentLegalEntity(slug: string) {
  currentLegalEntity = slug;
}
export function getCurrentLegalEntity() {
  return currentLegalEntity;
}
if (typeof window !== "undefined" && !(window as any).__kiraFetch) {
  const original = window.fetch.bind(window);
  (window as any).__kiraFetch = original;
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    const path = url.startsWith("http") ? new URL(url).pathname : url;
    if (currentLegalEntity && path.startsWith("/api/") && !path.startsWith("/api/auth/link")) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      if (!headers.has("X-Kira-Legal-Entity")) headers.set("X-Kira-Legal-Entity", currentLegalEntity);
      return original(input, { ...init, headers });
    }
    return original(input, init);
  };
}

// How negative amounts are written, chosen in Settings: "-$436" or "($436)".
let negativeStyle: "default" | "minus" | "parentheses" = "default";
export function setNegativeNumbers(style: "default" | "minus" | "parentheses") {
  negativeStyle = style;
}
/** Marks an already formatted amount as negative when it is. */
function signed(text: string, negative: boolean): string {
  if (!negative) return text;
  return negativeStyle === "parentheses" ? `(${text})` : `-${text}`;
}

/** Whole dollars, as used in statement and ledger cells: "-$1,250". */
export function fmtWhole(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "-";
  const rounded = Math.round(val);
  return signed(`RM ${Math.abs(rounded).toLocaleString("en-US")}`, rounded < 0);
}

// ---------------------------------------------------------------- locked periods (Kira' proposals)
/** A change the server refused because its period is locked. */
export interface LockedChange {
  method: string;
  path: string;
  body: string;
  kind: "create" | "edit" | "delete" | "match" | "unmatch";
  date: string | null;
  canApprove: boolean;
  message: string;
}
/** The app answers: "approve" (an approver confirmed: repeat it past the lock), "proposed" (filed for review), "cancel". */
type LockedHandler = (c: LockedChange) => Promise<"approve" | "proposed" | "cancel">;
let lockedHandler: LockedHandler | null = null;
export function setLockedPeriodHandler(h: LockedHandler | null) {
  lockedHandler = h;
}
export const LOCK_OVERRIDE_HEADER = "x-kira-locked-period";
const CREATE_OPS = /^(Create|Duplicate|Import|Reverse|Pay)/;
const DELETE_OPS = /^(Delete|Void)/;
function changeKind(method: string, path: string, body: string): LockedChange["kind"] {
  if (path.startsWith("/api/graphql")) {
    const op = (body.match(/mutation\s+([A-Za-z0-9_]+)/) || [])[1] || "";
    if (op === "MatchTransactions") return "match";
    if (op === "UnmatchTransaction") return "unmatch";
    if (CREATE_OPS.test(op)) return "create";
    if (DELETE_OPS.test(op)) return "delete";
    return "edit";
  }
  if (path.includes("/unmatch")) return "unmatch";
  if (path.includes("/match")) return "match";
  if (method === "DELETE") return "delete";
  if (method === "POST" && /\/api\/(transactions|journal)\/?$/.test(path)) return "create";
  return "edit";
}
/** Ask the app what to do with a locked-period refusal; "retry" means repeat the call with the override header. */
async function onLocked(method: string, path: string, body: string, info: { date?: string | null; can_approve?: boolean }, message: string) {
  if (!lockedHandler) return "fail" as const;
  const answer = await lockedHandler({ method, path, body, kind: changeKind(method, path, body), date: info.date || null, canApprove: Boolean(info.can_approve), message });
  if (answer === "approve") return "retry" as const;
  const e = new ApiError(answer === "proposed" ? "" : "", 0);
  e.silent = true;
  throw e;
}

export async function api<T = any>(path: string, options?: RequestInit): Promise<T> {
  // Always same-origin: the server hosts the app, and Vite proxies /api in development.
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options?.headers || {}) },
    ...options,
  });
  if (res.status === 409 && !(options?.headers as Record<string, string> | undefined)?.[LOCK_OVERRIDE_HEADER]) {
    const text = await res.clone().text();
    let info: any = null;
    try {
      info = JSON.parse(text);
    } catch {
      info = null;
    }
    if (info?.code === "period_locked") {
      const method = (options?.method || "GET").toUpperCase();
      const body = typeof options?.body === "string" ? options.body : "";
      const next = await onLocked(method, path, body, info, info.detail || "");
      if (next === "retry") return api<T>(path, { ...options, headers: { ...((options?.headers as Record<string, string>) || {}), [LOCK_OVERRIDE_HEADER]: "approve" } });
    }
  }
  if (!res.ok) {
    // The session ended: send the app back to the sign-in screen.
    if (res.status === 401 && !path.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    }
    const text = await res.text();
    let message = text || `HTTP ${res.status}`;
    try {
      const detail = JSON.parse(text).detail;
      if (typeof detail === "string") message = detail;
    } catch {
      // Not JSON: keep the raw text.
    }
    throw new ApiError(message, res.status);
  }
  return res.json();
}

/**
 * One GraphQL request to Kira's API. Resolves to the `data` object; a refusal from the
 * server (a taken name, a locked month) is thrown as an ApiError carrying its message.
 */
export async function gql<T = any>(query: string, variables?: Record<string, unknown>, override = false): Promise<T> {
  const payload = JSON.stringify({ query, variables: variables || {} });
  const res = await fetch("/api/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(override ? { [LOCK_OVERRIDE_HEADER]: "approve" } : {}) },
    body: payload,
  });
  if (res.status === 401) {
    window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw new ApiError("Please sign in.", 401);
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // Not JSON: fall through to the generic error below.
  }
  const error = body?.errors?.[0];
  if (error?.extensions?.code === "period_locked" && !override) {
    const next = await onLocked("POST", "/api/graphql", payload, error.extensions, error.message || "");
    if (next === "retry") return gql<T>(query, variables, true);
  }
  if (error) throw new ApiError(error.message || "Something went wrong.", error.extensions?.status || 400);
  if (!res.ok || !body) throw new ApiError(`HTTP ${res.status}`, res.status);
  return body.data as T;
}

// ---------------------------------------------------------------- subscriptions
// Subscriptions travel over one WebSocket to the same address, using the
// graphql-transport-ws protocol: connection_init, then subscribe / next / complete.
type Listener = { next: (data: any) => void; done: (error?: ApiError) => void };
let socket: WebSocket | null = null;
let socketReady: Promise<WebSocket> | null = null;
let nextSubscriptionId = 1;
const listeners = new Map<string, Listener>();

function failAll(error: ApiError) {
  const waiting = [...listeners.values()];
  listeners.clear();
  waiting.forEach((l) => l.done(error));
}

/** An error the server sent for one subscription; a 401 sends the app back to the sign-in screen. */
function refusal(error: any): ApiError {
  const status = error?.extensions?.status || 400;
  if (status === 401) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  return new ApiError(error?.message || "Something went wrong.", status);
}

/**
 * Closes the WebSocket. It belongs to whoever was signed in when it opened, so it is
 * dropped whenever that changes (sign in, sign out); the next subscription opens a new one.
 */
export function closeSubscriptions() {
  const ws = socket;
  socket = null;
  socketReady = null;
  ws?.close();
}

function openSocket(): Promise<WebSocket> {
  if (socketReady && socket && socket.readyState <= WebSocket.OPEN) return socketReady;
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/graphql${currentLegalEntity ? `?legal_entity=${encodeURIComponent(currentLegalEntity)}` : ""}`, "graphql-transport-ws");
  socket = ws;
  socketReady = new Promise<WebSocket>((resolve, reject) => {
    let ready = false;
    ws.onopen = () => ws.send(JSON.stringify({ type: "connection_init" }));
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.type === "connection_ack") {
        ready = true;
        resolve(ws);
      } else if (message.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      } else if (message.type === "next") {
        const error = message.payload?.errors?.[0];
        const listener = listeners.get(message.id);
        if (!listener) return;
        if (error) {
          listeners.delete(message.id);
          listener.done(refusal(error));
        } else {
          listener.next(message.payload.data);
        }
      } else if (message.type === "error" || message.type === "complete") {
        const listener = listeners.get(message.id);
        listeners.delete(message.id);
        const error = message.type === "error" ? message.payload?.[0] : null;
        listener?.done(error ? refusal(error) : undefined);
      }
    };
    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
        socketReady = null;
      }
      if (ready) {
        failAll(new ApiError("The connection to Kira was lost. Please try again.", 503));
        return;
      }
      // Refused before it opened. A browser doesn't say why, so ask over HTTP: a 401
      // there sends the app back to the sign-in screen, as any other request would.
      gql("{ __typename }").then(
        () => reject(new ApiError("Couldn't reach Kira. Please try again.", 503)),
        (e) => reject(e)
      );
    };
  });
  return socketReady;
}

/** Starts one subscription on the open socket; the returned function stops it. */
function start<T>(ws: WebSocket, query: string, variables: Record<string, unknown>, onNext: (data: T) => void, done: (error?: ApiError) => void) {
  const id = String(nextSubscriptionId++);
  listeners.set(id, { next: onNext, done });
  ws.send(JSON.stringify({ id, type: "subscribe", payload: { query, variables } }));
  return () => {
    if (!listeners.delete(id)) return;
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, type: "complete" }));
  };
}

/**
 * Runs a GraphQL subscription that ends by itself (one Ask Kira turn). `onNext` gets each
 * event's `data` as it arrives; the promise resolves when the server says the stream is
 * complete, and rejects on an error, or when `signal` stops it early.
 */
export async function subscribe<T = any>(
  query: string,
  variables: Record<string, unknown>,
  onNext: (data: T) => void,
  signal?: AbortSignal
): Promise<void> {
  const ws = await openSocket();
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new ApiError("Stopped.", STOPPED));
    const stop = start<T>(ws, query, variables, onNext, (error) => (error ? reject(error) : resolve()));
    // Stopping tells the server to drop the stream, then ends the wait here.
    signal?.addEventListener("abort", () => {
      stop();
      reject(new ApiError("Stopped.", STOPPED));
    });
  });
}

/** The status of an ApiError for a subscription the person stopped themselves. */
export const STOPPED = 499;

/**
 * Keeps a subscription open for as long as the page wants it (live notifications). If the
 * connection drops it is opened again, waiting a little longer each time; being signed out
 * ends it. The returned function stops watching.
 */
export function watch<T = any>(query: string, variables: Record<string, unknown>, onNext: (data: T) => void): () => void {
  let stopped = false;
  let stop: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wait = 2000;

  const again = (error?: ApiError) => {
    stop = null;
    if (stopped || error?.status === 401) return;
    timer = setTimeout(run, wait);
    wait = Math.min(wait * 2, 30000);
  };
  const run = () => {
    timer = null;
    openSocket().then(
      (ws) => {
        if (stopped) return;
        wait = 2000;
        stop = start<T>(ws, query, variables, onNext, again);
      },
      (error) => again(error)
    );
  };
  run();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    stop?.();
  };
}

/** A request the server answered with an error; message is safe to show. */
export class ApiError extends Error {
  status: number;
  /** Already handled (a locked-period proposal was filed or the change cancelled): don't show it as an error. */
  silent = false;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function fmtCurrency(val: number | null | undefined, compact = false): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const abs = Math.abs(val);
  if (compact) {
    if (abs >= 1_000_000_000_000) {
      return signed(`RM ${(abs / 1_000_000_000_000).toFixed(abs % 1_000_000_000_000 === 0 ? 0 : 2).replace(/\.00$/, "")}T`, val < 0);
    }
    if (abs >= 1_000_000_000) {
      return signed(`RM ${(abs / 1_000_000_000).toFixed(abs % 1_000_000_000 === 0 ? 0 : 2).replace(/\.00$/, "")}B`, val < 0);
    }
    if (abs >= 1_000_000) {
      return signed(`RM ${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 2).replace(/\.00$/, "")}M`, val < 0);
    }
    if (abs >= 10_000) {
      return signed(`RM ${(abs / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1).replace(/\.0$/, "")}K`, val < 0);
    }
  }
  return signed(
    `RM ${abs.toLocaleString("en-US", {
      minimumFractionDigits: abs % 1 !== 0 ? 2 : 0,
      maximumFractionDigits: 2,
    })}`,
    val < 0
  );
}

/**
 * Kira 26-color avatar palette
 */
export const KIRA_AVATAR_PALETTE = [
  "#7597E8", // 0 (A)
  "#FF9F5A", // 1 (B)
  "#26CD73", // 2 (C)
  "#FF4FA4", // 3 (D)
  "#31D0E6", // 4 (E)
  "#EC7474", // 5 (F)
  "#5868F5", // 6 (G)
  "#649863", // 7 (H)
  "#BA5AB6", // 8 (I)
  "#3C96FF", // 9 (J)
  "#9F8050", // 10 (K)
  "#594398", // 11 (L)
  "#B53E3E", // 12 (M)
  "#317533", // 13 (N)
  "#C87343", // 14 (O)
  "#3159A6", // 15 (P)
  "#CE4C8A", // 16 (Q)
  "#79B355", // 17 (R)
  "#845FB3", // 18 (S)
  "#223F6A", // 19 (T)
  "#E76548", // 20 (U)
  "#11A242", // 21 (V)
  "#AF5400", // 22 (W)
  "#1018D6", // 23 (X)
  "#655047", // 24 (Y)
  "#184B00", // 25 (Z)
];

/**
 * Exact avatar color hashing from Kira ColorIcon:
 * simpleHashCode(firstInitial.toLocaleUpperCase(), -13) % Q.length
 */
export function getKiraAvatarColor(nameOrColor: string | null | undefined): string {
  if (!nameOrColor) return KIRA_AVATAR_PALETTE[0];
  const s = nameOrColor.trim();
  if (!s) return KIRA_AVATAR_PALETTE[0];
  // If it's already one of the Kira palette hex colors (case-insensitive)
  const upper = s.toUpperCase();
  const existing = KIRA_AVATAR_PALETTE.find((c) => c.toUpperCase() === upper);
  if (existing) return existing;

  // Kira PartyIcon passes firstInitial to ColorIcon:
  // simpleHashCode(letter, -13) -> (charCode - 13) % 26
  const initial = s.slice(0, 1).toUpperCase();
  const code = initial.charCodeAt(0) - 13;
  const idx = Math.max(0, code) % KIRA_AVATAR_PALETTE.length;
  return KIRA_AVATAR_PALETTE[idx];
}

/**
 * Kira' ColorIcon for people and entities (measured live 2026-11-20): the colour hashes the WHOLE text —
 * simpleHashCode(text.toLocaleUpperCase(), -13) % 26 — where the text is a person's email address and an
 * organization's or legal entity's name. (PartyIcon passes only a party's first initial: getKiraAvatarColor.)
 */
export function colorIconColor(text: string | null | undefined): string {
  if (!text) return KIRA_AVATAR_PALETTE[0];
  let sum = 0;
  for (const ch of text.toLocaleUpperCase().split("")) sum += ch.charCodeAt(0) - 13;
  return KIRA_AVATAR_PALETTE[Math.max(0, sum) % KIRA_AVATAR_PALETTE.length];
}

/** Always shows cents, for figures being compared to the penny. */
export function fmtCents(val: number): string {
  const abs = Math.abs(val).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return signed(`RM ${abs}`, val < 0);
}

/**
 * Category Type Colors
 */
export const KIRA_CATEGORY_COLORS: Record<
  string,
  { hex: string; label: string; badgeBg: string; badgeBorder: string }
> = {
  asset: {
    hex: "#2C9D80",
    label: "Assets",
    badgeBg: "rgba(44, 157, 128, 0.12)",
    badgeBorder: "rgba(44, 157, 128, 0.35)",
  },
  liability: {
    hex: "#F9A455",
    label: "Liabilities",
    badgeBg: "rgba(249, 164, 85, 0.14)",
    badgeBorder: "rgba(249, 164, 85, 0.38)",
  },
  equity: {
    hex: "#7B82D0",
    label: "Equity",
    badgeBg: "rgba(123, 130, 208, 0.14)",
    badgeBorder: "rgba(123, 130, 208, 0.38)",
  },
  revenue: {
    hex: "#33BDD0",
    label: "Income",
    badgeBg: "rgba(51, 189, 208, 0.14)",
    badgeBorder: "rgba(51, 189, 208, 0.38)",
  },
  cogs: {
    hex: "#9D498F",
    label: "Cost of Goods Sold",
    badgeBg: "rgba(157, 73, 143, 0.12)",
    badgeBorder: "rgba(157, 73, 143, 0.35)",
  },
  expense: {
    hex: "#FA8072",
    label: "Expenses",
    badgeBg: "rgba(250, 128, 114, 0.14)",
    badgeBorder: "rgba(250, 128, 114, 0.38)",
  },
  other_income: {
    hex: "#1E91A1",
    label: "Other Income",
    badgeBg: "rgba(30, 145, 161, 0.12)",
    badgeBorder: "rgba(30, 145, 161, 0.35)",
  },
  other_expense: {
    hex: "#DA576E",
    label: "Other Expenses",
    badgeBg: "rgba(218, 87, 110, 0.12)",
    badgeBorder: "rgba(218, 87, 110, 0.35)",
  },
};

export function getCategoryColor(type?: string, subtype?: string) {
  if (subtype === "cogs") return KIRA_CATEGORY_COLORS.cogs;
  return KIRA_CATEGORY_COLORS[type || "expense"] || KIRA_CATEGORY_COLORS.expense;
}

/**
 * Exact ClassificationProvenance metadata from graphql-bearer-B2LR_H5g.js
 */
export const AI_SOURCE_META: Record<
  string,
  { label: string; provenanceType: string; badge: string; dot: string; desc: string }
> = {
  rule: {
    label: "Agent Playbook",
    provenanceType: "PLAYBOOK_RULE",
    badge: "bg-[#00A69C]/10 text-[#00746d] border-[#00A69C]/30",
    dot: "bg-[#00A69C]",
    desc: "Matched an explicit AgentPlaybook rule taught by your correction",
  },
  memory: {
    label: "Agent Memory",
    provenanceType: "AGENT_USER_MEMORY",
    badge: "bg-[#5E5BE9]/10 text-[#5E5BE9] border-[#5E5BE9]/30",
    dot: "bg-[#5E5BE9]",
    desc: "Matched AgentUserMemory historical bookings for this exact party",
  },
  vector: {
    label: "AGL Vector Match",
    provenanceType: "EMBEDDING_SIMILARITY",
    badge: "bg-[#399CD4]/12 text-[#2490CE] border-[#399CD4]/35",
    dot: "bg-[#399CD4]",
    desc: "Matched via TF-IDF cosine similarity over ledger embeddings",
  },
  network: {
    label: "Kira Network",
    provenanceType: "GLOBAL_GRAPH",
    badge: "bg-[#00D3C7]/12 text-[#00746d] border-[#00D3C7]/35",
    dot: "bg-[#00D3C7]",
    desc: "Matched global merchant taxonomy across Kira businesses",
  },
  llm: {
    label: "Kira AI Agent",
    provenanceType: "LLM_INFERENCE",
    badge: "bg-[#5c61ff]/10 text-[#5c61ff] border-[#5c61ff]/30",
    dot: "bg-[#5c61ff]",
    desc: "Classified by Kira LLM over your Chart of Accounts",
  },
  manual: {
    label: "Verified",
    provenanceType: "USER_VERIFIED",
    badge: "bg-[#EAEDF2] text-[#32497f] border-[#C1C8D9]",
    dot: "bg-[#32497f]",
    desc: "Explicitly categorized and verified by user",
  },
  history: {
    label: "Closed Books",
    provenanceType: "RECONCILED_PERIOD",
    badge: "bg-[#F5F6F9] text-[#7080A5] border-[#C1C8D9]",
    dot: "bg-[#7080A5]",
    desc: "Booked and reconciled in a closed accounting period",
  },
  none: {
    label: "Needs Review",
    provenanceType: "NEEDS_REVIEW",
    badge: "bg-[#fb902f]/12 text-[#DC812D] border-[#fb902f]/40",
    dot: "bg-[#fb902f]",
    desc: "Below confidence threshold — paused in Checklist for human review",
  },
};

/** One accounting month, as returned by /api/periods. */
export interface ClosePeriodPill {
  key: string;
  label: string;
  closed: boolean;
  ended: boolean;
  open_items: number;
  unreconciled: number;
  start: string;
  end: string;
}
