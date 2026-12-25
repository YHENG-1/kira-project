/**
 * Kira-compatible GraphQL Client, Schema Types, Fragments, and Hooks
 * GraphQL bearer token client for Kira.
 */
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";

export const KIRA_AI_AUTHOR_ID = "d4f26d49-d957-4b48-9a28-9e4199c13151";

/** `Y` in `graphql-bearer-B2LR_H5g.js` */
export enum CategoryType {
  Assets = "Assets",
  Liabilities = "Liabilities",
  Equity = "Equity",
  Income = "Income",
  CostOfGoodsSold = "CostOfGoodsSold",
  Expenses = "Expenses",
  OtherIncome = "OtherIncome",
  OtherExpenses = "OtherExpenses",
  UnknownType = "UnknownType",
}

/** `W` in `graphql-bearer-B2LR_H5g.js` */
export enum CategoryState {
  CategoryActive = "CategoryActive",
  CategoryDisabled = "CategoryDisabled",
}

/** `G` in `graphql-bearer-B2LR_H5g.js` */
export enum CategorySubtype {
  None = "None",
  UnknownSubtype = "UnknownSubtype",
  AccountsReceivable = "AccountsReceivable",
  AccruedRevenue = "AccruedRevenue",
  AssetClearing = "AssetClearing",
  BankAccounts = "BankAccounts",
  FixedAssets = "FixedAssets",
  Goodwill = "Goodwill",
  IntangibleAssets = "IntangibleAssets",
  Inventory = "Inventory",
  Investments = "Investments",
  OtherCurrentAssets = "OtherCurrentAssets",
  OtherLongTermAssets = "OtherLongTermAssets",
  PrepaidExpenses = "PrepaidExpenses",
  ShareholderLoans = "ShareholderLoans",
  UncategorizedAssets = "UncategorizedAssets",
  AccountsPayable = "AccountsPayable",
  AccruedExpenses = "AccruedExpenses",
  ConvertibleNotes = "ConvertibleNotes",
  CreditCards = "CreditCards",
  DeferredRevenue = "DeferredRevenue",
  LiabilityClearing = "LiabilityClearing",
  LongTermDebt = "LongTermDebt",
  OtherCurrentLiabilities = "OtherCurrentLiabilities",
  OtherLongTermLiabilities = "OtherLongTermLiabilities",
  ShortTermDebt = "ShortTermDebt",
  AdditionalPaidInCapital = "AdditionalPaidInCapital",
  CommonStock = "CommonStock",
  OtherComprehensiveIncome = "OtherComprehensiveIncome",
  OwnersEquity = "OwnersEquity",
  PreferredStock = "PreferredStock",
  RetainedEarnings = "RetainedEarnings",
  Safes = "Safes",
  TreasuryStock = "TreasuryStock",
  UncategorizedEquity = "UncategorizedEquity",
  PartnerRevenue = "PartnerRevenue",
  RefundsAndDiscounts = "RefundsAndDiscounts",
  SalesRevenue = "SalesRevenue",
  SubscriptionRevenue = "SubscriptionRevenue",
  TransactionRevenue = "TransactionRevenue",
  UncategorizedIncome = "UncategorizedIncome",
  CostOfGoods = "CostOfGoods",
  CostOfLabor = "CostOfLabor",
  HostingFees = "HostingFees",
  OtherCostOfRevenue = "OtherCostOfRevenue",
  PaymentProcessingFees = "PaymentProcessingFees",
  BadDebtExpense = "BadDebtExpense",
  BusinessApplicationsAndSoftware = "BusinessApplicationsAndSoftware",
  Facilities = "Facilities",
  GeneralOperations = "GeneralOperations",
  PayrollExpenses = "PayrollExpenses",
  ProfessionalFees = "ProfessionalFees",
  SalesAndMarketing = "SalesAndMarketing",
  SuppliesAndMaterials = "SuppliesAndMaterials",
  TravelAndEntertainment = "TravelAndEntertainment",
  UncategorizedExpense = "UncategorizedExpense",
  CreditCardRewards = "CreditCardRewards",
  InterestAndDividends = "InterestAndDividends",
  OtherMiscellaneousIncome = "OtherMiscellaneousIncome",
  DepreciationAndAmortization = "DepreciationAndAmortization",
  InterestExpense = "InterestExpense",
  OtherMiscellaneousExpenses = "OtherMiscellaneousExpenses",
  Taxes = "Taxes",
}

/** `Ki` in `graphql-bearer-B2LR_H5g.js` */
export enum ObjectKind {
  User = "User",
  Category = "Category",
  Party = "Party",
  Department = "Department",
  Location = "Location",
  Transaction = "Transaction",
  LedgerTransaction = "LedgerTransaction",
  Invoice = "Invoice",
  Bill = "Bill",
  Reconciliation = "Reconciliation",
  Document = "Document",
  Report = "Report",
  WorkItem = "WorkItem",
}

export interface MonetaryValue {
  __typename?: "MonetaryValue";
  currency: string;
  units: number;
  cents: number;
  amount: number;
  formatted: string;
}

export interface IntervalOrigin {
  year: number;
  interval: "Month" | "Quarter" | "Year" | string;
  index: number;
}

export interface ViewKey {
  legalEntityId: string;
  origin?: IntervalOrigin;
}

export interface ObjectIdentifier {
  __typename?: "ObjectIdentifier";
  kind: ObjectKind | string;
  id: string;
}

export interface EntityUser {
  __typename?: "EntityUser";
  id: string;
  givenName: string;
  familyName?: string;
  emailAddress?: string;
  role?: string;
}

export interface EntityCategory {
  __typename?: "EntityCategory";
  id: string;
  code: string;
  displayNumber: string;
  chartOfAccountsDisplayNumber?: string;
  name: string;
  description: string;
  type: CategoryType | string;
  kiraType?: string;
  subtype: CategorySubtype | string;
  kiraSubtype?: string;
  detail?: string;
  displayKey: string;
  icon?: string;
  active: boolean;
  categoryState: CategoryState | string;
  parentCategoryId: string | null;
  parent_id?: number | null;
  group?: string;
  ancestors?: EntityCategory[];
}

export interface EntityParty {
  __typename?: "EntityParty";
  id: string;
  name: string;
  kind: string;
  partyRole?: "Customer" | "Vendor" | string;
  email?: string;
  color?: string;
  defaultCategoryId?: string | null;
}

export interface EntityTransaction {
  __typename?: "EntityTransaction";
  id: string;
  factId: string;
  date: string;
  description: string;
  rawDescription: string;
  memo: string;
  amount: MonetaryValue;
  amountCents: number;
  status: string;
  confidence: number;
  aiSource: string;
  aiReason: string;
  flags: string[];
  sourceAccountId: string;
  sourceAccountName: string;
  categoryId: string | null;
  categoryName: string;
  partyId: string | null;
  partyName: string;
  departmentId: string | null;
  locationId: string | null;
  journalEntryId: string | null;
}

export interface EntityDepartment {
  __typename?: "EntityDepartment";
  id: string;
  name: string;
  parentId: string | null;
}

export interface EntityLocation {
  __typename?: "EntityLocation";
  id: string;
  name: string;
  parentId: string | null;
}

export interface EntityInvoice {
  __typename?: "EntityInvoice";
  id: string;
  number: string;
  partyId: string;
  partyName: string;
  issueDate: string;
  dueDate: string;
  amount: MonetaryValue;
  status: string;
}

export interface EntityBill {
  __typename?: "EntityBill";
  id: string;
  number: string;
  partyId: string;
  partyName: string;
  billDate: string;
  dueDate: string;
  amount: MonetaryValue;
  status: string;
}

/** Normalized `ObjectEntities` graph (`ObjectEntitiesFields` in `graphql-bearer-B2LR_H5g.js`) */
export interface ObjectEntities {
  __typename?: "ObjectEntities";
  users?: EntityUser[];
  categories?: EntityCategory[];
  parties?: EntityParty[];
  transactions?: EntityTransaction[];
  ledgerTransactions?: EntityTransaction[];
  departments?: EntityDepartment[];
  locations?: EntityLocation[];
  invoices?: EntityInvoice[];
  bills?: EntityBill[];
  reconciliations?: any[];
  datasources?: any[];
  reports?: any[];
  reportPackages?: any[];
  workItems?: any[];
  comments?: any[];
  threads?: any[];
  legalEntities?: any[];
}

// ---------------------------------------------------------------------------
// AssistantBlock Union Types (`AssistantBlockFields` in `graphql-bearer-B2LR_H5g.js`)
// ---------------------------------------------------------------------------
export interface TextBlock {
  __typename: "TextBlock";
  text: string;
}

export interface ChartBlock {
  __typename: "ChartBlock";
  title: string;
  dimension: string;
  style: "bar" | "area" | "line" | string;
  subject: { __typename?: "AssistantChartSubject"; label: string };
  summary: {
    __typename?: "AssistantChartSummary";
    total: MonetaryValue;
    points: { x: string; y: number }[];
  };
}

export interface ComparisonChartBlock {
  __typename: "ComparisonChartBlock";
  title: string;
  primary: {
    __typename?: "AssistantChartSeries";
    label: string;
    points: { x: string; y: number }[];
  };
  comparison: {
    __typename?: "AssistantChartSeries";
    label: string;
    points: { x: string; y: number }[];
  };
}

export interface FinancialStatementBlock {
  __typename: "FinancialStatementBlock";
  statement: {
    __typename?: "StatementTable";
    title: string;
    columns: string[];
    rows: string[][];
  };
}

export interface TransactionResultsBlock {
  __typename: "TransactionResultsBlock";
  id: string;
  title: string;
  columns?: string[];
  rows?: string[][];
  viewKey?: ViewKey;
}

export interface InvoiceResultsBlock {
  __typename: "InvoiceResultsBlock";
  id: string;
  title?: string;
  invoiceTitle?: string;
  columns?: string[];
  rows?: string[][];
  viewKey?: ViewKey;
}

export interface DocumentResultsBlock {
  __typename: "DocumentResultsBlock";
  documentIds: string[];
  legalEntityId: string;
}

export interface QAPairInput {
  questionId: string;
  choiceId?: string;
  customText?: string;
  question?: string;
  answer?: string;
}

export interface QuestionBlock {
  __typename: "QuestionBlock";
  id: string;
  prompt: string;
  acceptedAnswer?: {
    questionId: string;
    question?: string;
    answer: string;
    choiceId?: string;
    customText?: string;
  } | null;
  choices: { id: string; label: string }[];
}

export interface QAResponseBlock {
  __typename: "QAResponseBlock";
  responses: QAPairInput[];
}

export type AssistantBlock =
  | TextBlock
  | ChartBlock
  | ComparisonChartBlock
  | FinancialStatementBlock
  | TransactionResultsBlock
  | InvoiceResultsBlock
  | DocumentResultsBlock
  | QuestionBlock
  | QAResponseBlock;

export interface AssistantComment {
  __typename?: "Comment";
  id: string;
  authorId: string;
  text: string;
  timestamp: number;
  editedAt?: number | null;
  deletedAt?: number | null;
}

export interface AssistantTurn {
  __typename?: "AssistantTurn";
  kind: string;
  threadId: string;
  comment: AssistantComment;
  layout?: { viewKey: ViewKey };
  entities?: ObjectEntities;
  suggestions?: string[];
  content: AssistantBlock[];
  // Backwards-compatible fields
  answer: string;
  chart?: any;
  table?: { columns: string[]; rows: string[][] };
  engine?: string;
  period?: { start: string; end: string; label: string };
}

// ---------------------------------------------------------------------------
// AI Quality Checks, Insights & Reconciliation Flags
// ---------------------------------------------------------------------------
export interface QualityCheckInstruction {
  __typename?: "QualityCheckInstruction";
  id: string;
  checkId: string;
  authorId: string;
  userInstruction: string;
  userInstructionTags: ObjectIdentifier[];
}

export interface QualityCheck {
  __typename?: "QualityCheck";
  id: string;
  legalEntityId: string;
  organizationId: string;
  name: string;
  description: string;
  qualityCheckType: string;
  objectKind: string;
  flaggedObjectKinds: string[];
  owner: string;
  enabled: boolean;
  lastRunAt: string;
  status: string;
  instruction?: QualityCheckInstruction;
}

export interface QualityCheckGroup {
  __typename?: "QualityCheckGroup";
  name: string;
  checks: QualityCheck[];
}

export interface QualityCheckDryRunResult {
  __typename?: "QualityCheckDryRunResult";
  checkId: string;
  status: string;
  evaluatedCount: number;
  flaggedCount: number;
  flaggedTransactions: EntityTransaction[];
  entities?: ObjectEntities;
}

export interface Insight {
  __typename?: "Insight";
  score: number;
  globalScore: number;
  subjectType: string;
  subjectId: string;
  subjectDisplayKey: string;
  periodValue: MonetaryValue;
  comparisonPeriodValue: MonetaryValue;
  absoluteDelta: MonetaryValue;
  comparisonIntervalOffset: number;
  ruleType: string;
  sentence: string;
  subjectIconUrl?: string | null;
  designation: "Positive" | "Negative" | "Neutral" | string;
  type: string;
  productArea: string;
}

export interface ReconciliationFlag {
  __typename?: "ReconciliationFlag";
  flagId: string;
  flagType: "PotentialDuplicate" | "PotentialMismatch" | "ChangeDate" | "NeedsCategorizationReview" | string;
  reconciliationIntentId: string;
  createdAt: string;
  resolvedAt?: string | null;
  resolutionType?: string | null;
  resolvedByUser?: EntityUser | null;
  potentialDuplicateDetails?: {
    transactionFactId: string;
    transaction: EntityTransaction;
    potentialDuplicateTransactionFactId: string;
    potentialDuplicateTransaction: EntityTransaction;
    statementLineItem: { id: string; date: string; description: string; amount: MonetaryValue };
  } | null;
  changeDateDetails?: {
    transactionFactId: string;
    suggestedDate: string;
    statementLineItem: { id: string; date: string; description: string; amount: MonetaryValue };
    transaction: EntityTransaction;
  } | null;
  potentialMismatchDetails?: {
    transactionFactId: string;
    statementLineItem: { id: string; date: string; description: string; amount: MonetaryValue };
    transaction: EntityTransaction;
  } | null;
  createNewTransactionDetails?: {
    statementLineItem: { id: string; date: string; description: string; amount: MonetaryValue };
  } | null;
}

// ---------------------------------------------------------------------------
// GraphQL Documents & Execution Client
// ---------------------------------------------------------------------------
export const ASK_ASSISTANT_DOCUMENT = `
  subscription AskAssistant($viewKey: ViewKey!, $threadId: String, $thread: AssistantThread, $includeEntities: Boolean, $supportsContentBlocks: Boolean, $qaResponses: [QAPairInput!]) {
    askAssistant(
      viewKey: $viewKey
      threadId: $threadId
      thread: $thread
      includeEntities: $includeEntities
      supportsContentBlocks: $supportsContentBlocks
      qaResponses: $qaResponses
    ) {
      kind
      threadId
      comment { id authorId text timestamp }
      suggestions
      content { __typename }
      entities { __typename }
    }
  }
`;

export const LIST_CATEGORIES_DOCUMENT = `
  query ListCategories($legalEntityId: String!) {
    listCategories(legalEntityId: $legalEntityId) {
      categories {
        count
        dimension { id code name description type subtype displayKey active categoryState parentCategoryId }
      }
      suggestions { key code name type subtype detail group description displayKey }
    }
  }
`;

export const LIST_QUALITY_CHECK_GROUPS_DOCUMENT = `
  query ListQualityCheckGroups($legalEntityId: String!) {
    listQualityCheckGroups(legalEntityId: $legalEntityId) {
      groups {
        name
        checks { id name description qualityCheckType objectKind enabled status lastRunAt }
      }
    }
  }
`;

export const LIST_INSIGHTS_DOCUMENT = `
  query ListInsights($legalEntityId: String!, $origin: IntervalOrigin) {
    listInsights(legalEntityId: $legalEntityId, origin: $origin) {
      insights {
        score globalScore subjectType subjectId subjectDisplayKey sentence designation ruleType
        periodValue { formatted amount }
        comparisonPeriodValue { formatted amount }
        absoluteDelta { formatted amount }
      }
    }
  }
`;

export const LIST_RECONCILIATION_FLAGS_DOCUMENT = `
  query ListReconciliationFlags($legalEntityId: String!) {
    listReconciliationFlags(legalEntityId: $legalEntityId) {
      flags { flagId flagType reconciliationIntentId createdAt resolvedAt resolutionType }
    }
  }
`;

export async function executeKiraGraphQL<TData = any>(
  operationName: string,
  variables: Record<string, any> = {},
  query = `query ${operationName} { ${operationName[0].toLowerCase() + operationName.slice(1)} }`
): Promise<TData> {
  const res = await api("/api/kira-operations", {
    method: "POST",
    body: JSON.stringify({
      operationName,
      variables,
      query,
    }),
  });
  if (res?.errors?.length) {
    throw new Error(res.errors[0].message || `GraphQL error in ${operationName}`);
  }
  return res?.data as TData;
}

export function useKiraQuery<TData = any>(
  operationName: string,
  variables: Record<string, any> = {},
  options: { skip?: boolean; query?: string } = {}
) {
  const [data, setData] = useState<TData | null>(null);
  const [loading, setLoading] = useState(!options.skip);
  const [error, setError] = useState<Error | null>(null);
  const varsKey = JSON.stringify(variables);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const d = await executeKiraGraphQL<TData>(operationName, variables, options.query);
      setData(d);
      return d;
    } catch (e: any) {
      const err = e instanceof Error ? e : new Error(String(e));
      setError(err);
      throw err;
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operationName, varsKey, options.query]);

  useEffect(() => {
    if (options.skip) return;
    refetch().catch(() => undefined);
  }, [options.skip, refetch]);

  return { data, loading, error, refetch };
}

export function useKiraMutation<TData = any, TVars extends Record<string, any> = Record<string, any>>(
  operationName: string,
  query?: string
) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const mutate = useCallback(
    async (variables: TVars): Promise<TData> => {
      setLoading(true);
      setError(null);
      try {
        return await executeKiraGraphQL<TData>(operationName, variables, query);
      } catch (e: any) {
        const err = e instanceof Error ? e : new Error(String(e));
        setError(err);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [operationName, query]
  );

  return [mutate, { loading, error }] as const;
}
