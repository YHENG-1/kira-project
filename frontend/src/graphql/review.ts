// Review checks: the items the Book and Review checklists show, and each check's Agent Instructions.
import { gql } from "../api";

export type ReviewCheck = {
  name: string;
  type: string;
  group: "Book" | "Review";
  title: string;
  object_kind: string;
  description: string;
  enabled: boolean;
  owner: string;
  bullets: string[];
  instruction_text: string;
  default_text: string;
  version: number;
  custom: boolean;
  last_run_at: string | null;
};

export type ReviewTxn = {
  id: number | null;
  journal_id: number | null;
  date: string;
  description: string;
  raw_description: string;
  memo: string;
  amount: number;
  party_id: number | null;
  party: string | null;
  party_color: string | null;
  category_id: number | null;
  category: string | null;
  category_code: string | null;
  category_icon: string | null;
  uncategorized: boolean;
  department_id: number | null;
  location_id: number | null;
  source: string;
  flow: string;
  confidence: number | null;
  ai_source: string;
  status: string;
  documents?: { id: number; filename: string }[];
};

export type ReviewCategory = {
  id: number;
  name: string;
  code: string;
  icon: string;
  path: string;
  type: string;
  month: string;
  prior_month: string;
  amount: number;
  prior_amount: number | null;
  change_pct: number | null;
  series: number[];
};

export type ReviewParty = { id: number; name: string; color: string; total: number; count: number; categories: string[] };

export type ReviewItem = {
  key: string;
  check: string;
  check_title: string;
  group: "Book" | "Review";
  kind: "transaction" | "category" | "party";
  date: string;
  reason: string;
  text: string;
  note?: string;
  transaction: ReviewTxn | null;
  category: ReviewCategory | null;
  party: ReviewParty | null;
  suggestions: { category_id: number; category: string; confidence: number }[];
  assignee_id?: number | null;
  first_seen?: string;
  dismissed_at?: string | null;
};

export type ReviewEvent = { kind: string; by: string; at: string | null; text: string; assignee?: string; ref?: string };
export type ReviewActivity = { comments: ReviewEvent[]; history: ReviewEvent[]; transaction_id: number | null };

export type ReviewDraft = {
  id: string;
  check: string;
  blocked: string[];
  bullets: string[];
  params: any;
  flagged_count: number;
  preview: ReviewItem[];
  start: string;
  end: string;
  by: string;
};

const CHECK = `name type group title object_kind description enabled owner bullets instruction_text default_text version custom last_run_at`;

export const listReviewCheckGroups = (): Promise<{ name: string; checks: ReviewCheck[] }[]> =>
  gql(`query ReviewCheckGroups { review_check_groups { name checks { ${CHECK} } } }`).then((d) => d.review_check_groups);

export const listReviewItems = (group?: "Book" | "Review", includeDismissed = false): Promise<ReviewItem[]> =>
  gql(`query ReviewItems($group: String, $includeDismissed: Boolean) { review_items(group: $group, include_dismissed: $includeDismissed) }`, {
    group: group ?? null,
    includeDismissed,
  }).then((d) => d.review_items);

export const updateReviewCheck = (name: string, enabled: boolean): Promise<ReviewCheck> =>
  gql(`mutation UpdateReviewCheck($name: String!, $enabled: Boolean!) { update_review_check(name: $name, enabled: $enabled) { ${CHECK} } }`, { name, enabled }).then(
    (d) => d.update_review_check
  );

export const draftReviewCheckInstruction = (name: string, instruction: string): Promise<ReviewDraft> =>
  gql(
    `mutation DraftReviewCheckInstruction($name: String!, $instruction: String!) {
      draft_review_check_instruction(name: $name, instruction: $instruction) { id check blocked bullets params flagged_count preview start end by }
    }`,
    { name, instruction }
  ).then((d) => d.draft_review_check_instruction);

export const saveReviewCheckInstruction = (name: string, draftId: string): Promise<ReviewCheck> =>
  gql(`mutation SaveReviewCheckInstruction($name: String!, $id: String!) { save_review_check_instruction(name: $name, draft_id: $id) { ${CHECK} } }`, {
    name,
    id: draftId,
  }).then((d) => d.save_review_check_instruction);

export const resetReviewCheckInstruction = (name: string): Promise<ReviewCheck> =>
  gql(`mutation ResetReviewCheckInstruction($name: String!) { reset_review_check_instruction(name: $name) { ${CHECK} } }`, { name }).then(
    (d) => d.reset_review_check_instruction
  );

export const dismissReviewItem = (key: string): Promise<boolean> =>
  gql(`mutation DismissReviewItem($key: String!) { dismiss_review_item(key: $key) }`, { key }).then((d) => d.dismiss_review_item);

export const dismissReviewItems = (keys: string[]): Promise<number> =>
  gql(`mutation DismissReviewItems($keys: [String!]!) { dismiss_review_items(keys: $keys) }`, { keys }).then((d) => d.dismiss_review_items);

export const reopenReviewItem = (key: string): Promise<boolean> =>
  gql(`mutation ReopenReviewItem($key: String!) { reopen_review_item(key: $key) }`, { key }).then((d) => d.reopen_review_item);

export const reopenReviewItems = (keys: string[]): Promise<number> =>
  gql(`mutation ReopenReviewItems($keys: [String!]!) { reopen_review_items(keys: $keys) }`, { keys }).then((d) => d.reopen_review_items);

export const assignReviewItems = (keys: string[], userId: number | null): Promise<number> =>
  gql(`mutation AssignReviewItems($keys: [String!]!, $user: Int) { assign_review_items(keys: $keys, user_id: $user) }`, { keys, user: userId }).then(
    (d) => d.assign_review_items
  );

export const commentOnReviewItem = (key: string, text: string, assigneeId: number | null): Promise<ReviewEvent> =>
  gql(`mutation CommentOnReviewItem($key: String!, $text: String!, $a: Int) { comment_on_review_item(key: $key, text: $text, assignee_id: $a) }`, {
    key,
    text,
    a: assigneeId,
  }).then((d) => d.comment_on_review_item);

export const reviewItemActivity = (key: string): Promise<ReviewActivity> =>
  gql(`query ReviewItemActivity($key: String!) { review_item_activity(key: $key) }`, { key }).then((d) => d.review_item_activity);

export const attachTransactionDocument = (transactionId: number, filename: string, fileBase64: string): Promise<{ id: number; filename: string }> =>
  gql(
    `mutation AttachTransactionDocument($t: Int!, $f: String!, $b: String!) { attach_transaction_document(transaction_id: $t, filename: $f, file_base64: $b) { id filename } }`,
    { t: transactionId, f: filename, b: fileBase64 }
  ).then((d) => d.attach_transaction_document);
