/**
 * Kira Core Application Contexts & State Providers
 * Mirrors:
 *   - `useSession-CSOJ9LWb.js`
 *   - `useIntervalOrigin-DSh-NDh_.js` & `DateRangeContext-BCSkXnee.js`
 *   - `WithTransactionsUpdates-BJ1xM1Oq.js` & `TransactionsUpdatesContext-BW3Gg41Q.js`
 *   - `DetailsViewContext-B4x_CK-n.js` & `accountingDetailNavigationState-BeVwYXpA.js`
 *   - `ChromeAlertsContext-BzFlP8qr.js`
 *   - `AssistantContext` (`vR` / `yR` in `index-xj4DORRb.js`)
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api } from "../../api";
import {
  AssistantBlock,
  AssistantComment,
  AssistantTurn,
  KIRA_AI_AUTHOR_ID,
  IntervalOrigin,
  ObjectEntities,
  ObjectIdentifier,
  QAPairInput,
  ViewKey,
} from "../graphql/graphql-bearer";
import { CategoryManagerScopeProvider } from "../molecules/categoryManagerMolecule";
import { askKira, getEntities } from "../../graphql/statements";

// ---------------------------------------------------------------------------
// 1. Feature Aspects (`j` in `useIntervalOrigin-DSh-NDh_.js`)
// ---------------------------------------------------------------------------
export enum FeatureAspect {
  Accounting = "acc",
  AIBookkeeper = "aib",
  AdvancedLedger = "adv",
  AdvancedQualityControl = "adq",
  AskKira = "ask",
  Audit = "adt",
  AuditLog = "aud",
  AutomatedBankRecs = "abr",
  AutomatedQualityControl = "aqc",
  AutomatedReceiptHandling = "arh",
  BankRecChecklist = "brc",
  BanksAndCards = "bnc",
  BillsManagement = "bmg",
  Budgets = "bud",
  Canvas = "cvs",
  CashVsAccrual = "cva",
  CategoryManager = "cmg",
  ClosedPeriod = "clp",
  ClosedPeriodReviewQueue = "cpr",
  Connections = "cnx",
  CustomerDirectory = "cdr",
  DimensionManager = "dmg",
  Financials = "fin",
  Home = "hom",
  Invoicing = "inv",
  PayBills = "pbl",
  Reports = "rpt",
  Schedules = "sch",
  TransactionActionItems = "tai",
  Vault = "vlt",
  VendorDirectory = "vdr",
  VendorManagement = "vmg",
}

// ---------------------------------------------------------------------------
// 2. Session Context (`useSession-CSOJ9LWb.js`)
// ---------------------------------------------------------------------------
export interface KiraSessionState {
  currentLegalEntityId: string;
  organizationId: string;
  user: { id: string; name: string; email: string; role: string } | null;
  enabledAspects: Set<FeatureAspect>;
}

const SessionContext = createContext<KiraSessionState>({
  currentLegalEntityId: "kira-default",
  organizationId: "kira-org",
  user: null,
  enabledAspects: new Set(Object.values(FeatureAspect)),
});

export function useSession() {
  return useContext(SessionContext);
}

// ---------------------------------------------------------------------------
// 3. IntervalOrigin & ViewKey Context (`useIntervalOrigin-DSh-NDh_.js`)
// ---------------------------------------------------------------------------
export interface IntervalOriginContextValue {
  origin: IntervalOrigin;
  viewKey: ViewKey;
  setOrigin: (next: IntervalOrigin) => void;
}

const DEFAULT_ORIGIN: IntervalOrigin = { year: 2026, interval: "Month", index: 10 };

const IntervalOriginContext = createContext<IntervalOriginContextValue>({
  origin: DEFAULT_ORIGIN,
  viewKey: { legalEntityId: "kira-default", origin: DEFAULT_ORIGIN },
  setOrigin: () => undefined,
});

export function useIntervalOrigin() {
  return useContext(IntervalOriginContext);
}

// ---------------------------------------------------------------------------
// 4. TransactionsUpdates & Normalized ObjectEntities Context
//    (`WithTransactionsUpdates-BJ1xM1Oq.js` & `TransactionsUpdatesContext-BW3Gg41Q.js`)
// ---------------------------------------------------------------------------
export interface TransactionMutationEvent {
  type: "category_changed" | "transaction_updated" | "transaction_created" | "reconciliation_changed" | "bulk_update";
  ids?: (string | number)[];
  timestamp: number;
}

export interface TransactionsUpdatesContextValue {
  entities: ObjectEntities;
  loadingEntities: boolean;
  refreshEntities: () => Promise<ObjectEntities | null>;
  mergeEntities: (partial?: ObjectEntities) => void;
  resolveEntity: (identifier: ObjectIdentifier) => any;
  notifyTransactionMutation: (event: Omit<TransactionMutationEvent, "timestamp">) => void;
  subscribeTransactionUpdates: (listener: (event: TransactionMutationEvent) => void) => () => void;
}

const TransactionsUpdatesContext = createContext<TransactionsUpdatesContextValue>({
  entities: {},
  loadingEntities: false,
  refreshEntities: async () => null,
  mergeEntities: () => undefined,
  resolveEntity: () => undefined,
  notifyTransactionMutation: () => undefined,
  subscribeTransactionUpdates: () => () => undefined,
});

export function useTransactionsUpdates() {
  return useContext(TransactionsUpdatesContext);
}

// ---------------------------------------------------------------------------
// 5. DetailsView Navigation Context (`DetailsViewContext-B4x_CK-n.js`)
// ---------------------------------------------------------------------------
export interface RecentDetailViewItem {
  kind: string;
  id: string;
  label: string;
  path?: string;
  timestamp: number;
}

export interface DetailsViewContextValue {
  activeDetail: RecentDetailViewItem | null;
  recentDetails: RecentDetailViewItem[];
  openDetail: (item: Omit<RecentDetailViewItem, "timestamp">) => void;
  closeDetail: () => void;
}

const DetailsViewContext = createContext<DetailsViewContextValue>({
  activeDetail: null,
  recentDetails: [],
  openDetail: () => undefined,
  closeDetail: () => undefined,
});

export function useDetailsView() {
  return useContext(DetailsViewContext);
}

// ---------------------------------------------------------------------------
// 6. AssistantContext (`vR` / `yR` in `index-xj4DORRb.js`)
// ---------------------------------------------------------------------------
export interface AssistantMessageEntry {
  comment: AssistantComment;
  content: AssistantBlock[];
  layout?: { viewKey: ViewKey };
  chart?: any;
  table?: { columns: string[]; rows: string[][] };
  engine?: string;
  period?: { start: string; end: string; label: string };
  suggestions?: string[];
}

export interface AssistantReducerState {
  isDraft: boolean;
  isNewThread: boolean;
  initialThreadFetch: boolean;
  threadId?: string;
  pendingThreadId?: string;
  threadEntities?: ObjectEntities;
  messages: Map<string, AssistantMessageEntry>;
  streamedMessages: Map<string, Map<string, AssistantMessageEntry>>;
  currentQAResponse?: QAPairInput;
  resolverError?: string;
  subscriptionError: boolean;
}

export type AssistantAction =
  | { type: "START_NEW_THREAD" }
  | { type: "CLEAR" }
  | { type: "SUBMIT_USER_MESSAGE"; id: string; text: string; qaResponse?: QAPairInput }
  | { type: "RECEIVE_ASSISTANT_TURN"; turn: AssistantTurn }
  | { type: "ANSWER_QUESTION_BLOCK"; questionId: string; answer: string; choiceId?: string; customText?: string }
  | { type: "SET_ERROR"; message: string };

const INITIAL_ASSISTANT_STATE: AssistantReducerState = {
  isDraft: true,
  isNewThread: true,
  initialThreadFetch: true,
  threadId: undefined,
  pendingThreadId: undefined,
  threadEntities: undefined,
  messages: new Map(),
  streamedMessages: new Map(),
  currentQAResponse: undefined,
  resolverError: undefined,
  subscriptionError: false,
};

function mergeQuestionBlocks(existing: AssistantBlock[], incoming: AssistantBlock[]): AssistantBlock[] {
  if (!existing?.length) return incoming.length ? incoming : existing;
  return existing.map((blk) => {
    if (blk.__typename !== "QuestionBlock" || blk.acceptedAnswer) return blk;
    const match = incoming.find((x) => x.__typename === "QuestionBlock" && x.id === blk.id);
    if (match && match.__typename === "QuestionBlock" && match.acceptedAnswer) {
      return { ...blk, acceptedAnswer: match.acceptedAnswer };
    }
    return blk;
  });
}

function assistantReducer(state: AssistantReducerState, action: AssistantAction): AssistantReducerState {
  switch (action.type) {
    case "CLEAR":
      return { ...INITIAL_ASSISTANT_STATE, messages: new Map(), streamedMessages: new Map() };
    case "START_NEW_THREAD":
      return {
        ...state,
        isDraft: true,
        isNewThread: true,
        threadId: undefined,
        pendingThreadId: undefined,
        threadEntities: undefined,
        messages: new Map(),
        resolverError: undefined,
        subscriptionError: false,
      };
    case "SUBMIT_USER_MESSAGE": {
      const nextMessages = new Map(state.messages);
      nextMessages.set(action.id, {
        comment: {
          __typename: "Comment",
          id: action.id,
          authorId: "user",
          text: action.text,
          timestamp: Math.floor(Date.now() / 1000),
        },
        content: [{ __typename: "TextBlock", text: action.text }],
      });
      return {
        ...state,
        isDraft: false,
        isNewThread: false,
        messages: nextMessages,
        currentQAResponse: action.qaResponse,
        resolverError: undefined,
        subscriptionError: false,
      };
    }
    case "RECEIVE_ASSISTANT_TURN": {
      const { turn } = action;
      const nextMessages = new Map(state.messages);
      const commentId = turn.comment?.id || `assistant-${Date.now()}`;
      const existing = nextMessages.get(commentId);
      const mergedContent = existing ? mergeQuestionBlocks(existing.content, turn.content || []) : turn.content || [];
      const entry: AssistantMessageEntry = {
        comment: turn.comment || {
          __typename: "Comment",
          id: commentId,
          authorId: KIRA_AI_AUTHOR_ID,
          text: turn.answer,
          timestamp: Math.floor(Date.now() / 1000),
        },
        content: mergedContent,
        layout: turn.layout,
        chart: turn.chart,
        table: turn.table,
        engine: turn.engine,
        period: turn.period,
        suggestions: turn.suggestions,
      };
      nextMessages.set(commentId, entry);
      const nextStreamed = new Map(state.streamedMessages);
      const threadMap = new Map(nextStreamed.get(turn.threadId) || []);
      threadMap.set(commentId, entry);
      nextStreamed.set(turn.threadId, threadMap);
      return {
        ...state,
        threadId: turn.threadId || state.threadId,
        threadEntities: turn.entities || state.threadEntities,
        messages: nextMessages,
        streamedMessages: nextStreamed,
      };
    }
    case "ANSWER_QUESTION_BLOCK": {
      const nextMessages = new Map(state.messages);
      nextMessages.forEach((msg, key) => {
        const updatedContent = msg.content.map((b) => {
          if (b.__typename === "QuestionBlock" && b.id === action.questionId) {
            return {
              ...b,
              acceptedAnswer: {
                questionId: action.questionId,
                answer: action.answer,
                choiceId: action.choiceId,
                customText: action.customText,
              },
            };
          }
          return b;
        });
        nextMessages.set(key, { ...msg, content: updatedContent });
      });
      return { ...state, messages: nextMessages };
    }
    case "SET_ERROR":
      return { ...state, resolverError: action.message, subscriptionError: true };
    default:
      return state;
  }
}

export interface AssistantContextValue {
  state: AssistantReducerState;
  dispatch: React.Dispatch<AssistantAction>;
  currentThreadIsSubmitting: boolean;
  submitQuestion: (
    question: string,
    history?: { role: "user" | "assistant"; content: string }[],
    qaResponses?: QAPairInput[]
  ) => Promise<AssistantTurn>;
}

const AssistantContext = createContext<AssistantContextValue>({
  state: INITIAL_ASSISTANT_STATE,
  dispatch: () => undefined,
  currentThreadIsSubmitting: false,
  submitQuestion: async () => {
    throw new Error("AssistantContext not initialized");
  },
});

export function useAssistantContext() {
  return useContext(AssistantContext);
}

// ---------------------------------------------------------------------------
// 7. Unified Kira Architecture Provider
// ---------------------------------------------------------------------------
export const KiraArchitectureProvider: React.FC<{
  user?: { id?: number | string; name: string; email: string; role: string } | null;
  children: React.ReactNode;
}> = ({ user, children }) => {
  const [origin, setOrigin] = useState<IntervalOrigin>(DEFAULT_ORIGIN);
  const [entities, setEntities] = useState<ObjectEntities>({});
  const [loadingEntities, setLoadingEntities] = useState(false);
  const [activeDetail, setActiveDetail] = useState<RecentDetailViewItem | null>(null);
  const [recentDetails, setRecentDetails] = useState<RecentDetailViewItem[]>([]);
  const [assistantState, dispatchAssistant] = useReducer(assistantReducer, INITIAL_ASSISTANT_STATE);
  const [submittingTurn, setSubmittingTurn] = useState(false);

  const listenersRef = useRef<Set<(e: TransactionMutationEvent) => void>>(new Set());

  const sessionValue = useMemo<KiraSessionState>(
    () => ({
      currentLegalEntityId: "kira-default",
      organizationId: "kira-org",
      user: user
        ? {
            id: String(user.id ?? "1"),
            name: user.name,
            email: user.email,
            role: user.role,
          }
        : null,
      enabledAspects: new Set(Object.values(FeatureAspect)),
    }),
    [user]
  );

  const viewKey = useMemo<ViewKey>(
    () => ({
      legalEntityId: sessionValue.currentLegalEntityId,
      origin,
    }),
    [sessionValue.currentLegalEntityId, origin]
  );

  const mergeEntities = useCallback((partial?: ObjectEntities) => {
    if (!partial) return;
    setEntities((prev) => ({
      ...prev,
      ...partial,
      categories: partial.categories?.length ? partial.categories : prev.categories,
      parties: partial.parties?.length ? partial.parties : prev.parties,
      transactions: partial.transactions?.length ? partial.transactions : prev.transactions,
      departments: partial.departments?.length ? partial.departments : prev.departments,
      locations: partial.locations?.length ? partial.locations : prev.locations,
      invoices: partial.invoices?.length ? partial.invoices : prev.invoices,
      bills: partial.bills?.length ? partial.bills : prev.bills,
    }));
  }, []);

  const refreshEntities = useCallback(async () => {
    setLoadingEntities(true);
    try {
      const data: ObjectEntities = await getEntities();
      setEntities(data);
      return data;
    } catch {
      return null;
    } finally {
      setLoadingEntities(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      refreshEntities().catch(() => undefined);
    }
  }, [user, refreshEntities]);

  const resolveEntity = useCallback(
    (identifier: ObjectIdentifier) => {
      const id = String(identifier.id);
      switch (identifier.kind) {
        case "Category":
          return entities.categories?.find((c) => c.id === id || c.code === id);
        case "Party":
          return entities.parties?.find((p) => p.id === id || p.name === id);
        case "Department":
          return entities.departments?.find((d) => d.id === id);
        case "Location":
          return entities.locations?.find((l) => l.id === id);
        case "Transaction":
        case "LedgerTransaction":
          return entities.transactions?.find((t) => t.id === id || t.factId === id);
        case "Invoice":
          return entities.invoices?.find((i) => i.id === id);
        case "Bill":
          return entities.bills?.find((b) => b.id === id);
        case "User":
          return entities.users?.find((u) => u.id === id);
        default:
          return undefined;
      }
    },
    [entities]
  );

  const notifyTransactionMutation = useCallback((event: Omit<TransactionMutationEvent, "timestamp">) => {
    const full: TransactionMutationEvent = { ...event, timestamp: Date.now() };
    listenersRef.current.forEach((fn) => fn(full));
  }, []);

  const subscribeTransactionUpdates = useCallback((listener: (event: TransactionMutationEvent) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const openDetail = useCallback((item: Omit<RecentDetailViewItem, "timestamp">) => {
    const entry: RecentDetailViewItem = { ...item, timestamp: Date.now() };
    setActiveDetail(entry);
    setRecentDetails((prev) => [entry, ...prev.filter((x) => !(x.kind === item.kind && x.id === item.id))].slice(0, 12));
  }, []);

  const closeDetail = useCallback(() => setActiveDetail(null), []);

  const submitQuestion = useCallback(
    async (
      question: string,
      history?: { role: "user" | "assistant"; content: string }[],
      qaResponses?: QAPairInput[]
    ): Promise<AssistantTurn> => {
      const userMsgId = `user-${Date.now()}`;
      dispatchAssistant({
        type: "SUBMIT_USER_MESSAGE",
        id: userMsgId,
        text: question,
        qaResponse: qaResponses?.[0],
      });
      setSubmittingTurn(true);
      try {
        const res: AssistantTurn = await askKira({ question, threadId: assistantState.threadId, viewKey, qaResponses });
        if (res.entities) {
          mergeEntities(res.entities);
        }
        dispatchAssistant({ type: "RECEIVE_ASSISTANT_TURN", turn: res });
        return res;
      } catch (e: any) {
        const msg = e instanceof Error ? e.message : String(e);
        dispatchAssistant({ type: "SET_ERROR", message: msg });
        throw e;
      } finally {
        setSubmittingTurn(false);
      }
    },
    [assistantState.threadId, viewKey, mergeEntities]
  );

  return (
    <SessionContext.Provider value={sessionValue}>
      <IntervalOriginContext.Provider value={{ origin, viewKey, setOrigin }}>
        <TransactionsUpdatesContext.Provider
          value={{
            entities,
            loadingEntities,
            refreshEntities,
            mergeEntities,
            resolveEntity,
            notifyTransactionMutation,
            subscribeTransactionUpdates,
          }}
        >
          <DetailsViewContext.Provider value={{ activeDetail, recentDetails, openDetail, closeDetail }}>
            <AssistantContext.Provider
              value={{
                state: assistantState,
                dispatch: dispatchAssistant,
                currentThreadIsSubmitting: submittingTurn,
                submitQuestion,
              }}
            >
              <CategoryManagerScopeProvider>{children}</CategoryManagerScopeProvider>
            </AssistantContext.Provider>
          </DetailsViewContext.Provider>
        </TransactionsUpdatesContext.Provider>
      </IntervalOriginContext.Provider>
    </SessionContext.Provider>
  );
};
