// GraphQL operations for categories: the chart of accounts, its groups, activity and comments.
import { gql } from "../api";

const CATEGORY = "id code name type subtype description is_system parent_id active icon detail balance line_count feed_count";
const GROUP = "key name code icon description";
const COMMENT = "id by at text";
const LINE =
  "line_id entry_id date memo description reference kind created_by party party_id source transaction_id " +
  "account_id account_name account_icon account_type account_subtype amount " +
  "counter_account_id counter_account_name counter_line_id department_id location_id";

export interface CategoryInput {
  name: string;
  code?: string;
  type?: string | null;
  subtype?: string | null;
  detail?: string | null;
  description?: string;
  icon?: string;
  parent_id?: number | null;
}

/** Only the fields given are changed; `parent_id: null` moves the category to the top level. */
export interface CategoryChange {
  name?: string;
  code?: string;
  description?: string;
  icon?: string;
  parent_id?: number | null;
  active?: boolean;
}

export const listCategories = () =>
  gql<{ categories: any[] }>(`query Categories { categories { ${CATEGORY} } }`).then((d) => d.categories);

export const createCategory = (input: CategoryInput) =>
  gql<{ create_category: any }>(
    `mutation CreateCategory($input: CategoryInput!) { create_category(input: $input) { ${CATEGORY} } }`,
    { input }
  ).then((d) => d.create_category);

export const updateCategory = (id: number, input: CategoryChange) =>
  gql<{ update_category: any }>(
    `mutation UpdateCategory($id: Int!, $input: CategoryUpdateInput!) { update_category(id: $id, input: $input) { ${CATEGORY} } }`,
    { id, input }
  ).then((d) => d.update_category);

export const listCategoryGroups = () =>
  gql<{ category_groups: any[] }>(`query CategoryGroups { category_groups { ${GROUP} } }`).then((d) => d.category_groups);

export const updateCategoryGroup = (key: string, input: { code?: string; icon?: string; description?: string }) =>
  gql<{ update_category_group: any }>(
    `mutation UpdateCategoryGroup($key: String!, $input: CategoryGroupInput!) { update_category_group(key: $key, input: $input) { ${GROUP} } }`,
    { key, input }
  ).then((d) => d.update_category_group);

export const listCategorySuggestions = () =>
  gql<{ category_suggestions: any[] }>(
    `query CategorySuggestions { category_suggestions { key code name type subtype description detail } }`
  ).then((d) => d.category_suggestions);

export const activateCategorySuggestion = (key: string) =>
  gql<{ activate_category_suggestion: any }>(
    `mutation ActivateCategorySuggestion($key: String!) { activate_category_suggestion(key: $key) { ${CATEGORY} } }`,
    { key }
  ).then((d) => d.activate_category_suggestion);

export const listCategorySubtypes = () =>
  gql<{ category_subtypes: any[] }>(`query CategorySubtypes { category_subtypes { key label group type subtype } }`).then(
    (d) => d.category_subtypes
  );

/** Lines booked to a group (its key) or to a category and everything under it (its id). */
export const categoryActivity = (
  who: { group?: string; account_id?: number; department_id?: number; location_id?: number; dimension?: string },
  start?: string | null,
  end?: string | null
) =>
  gql<{ category_activity: { lines: any[]; total: number } }>(
    `query CategoryActivity($group: String, $account_id: Int, $department_id: Int, $location_id: Int, $dimension: String, $start: Date, $end: Date) {
      category_activity(group: $group, account_id: $account_id, department_id: $department_id, location_id: $location_id, dimension: $dimension, start: $start, end: $end) { total lines { ${LINE} } }
    }`,
    { ...who, start: start || null, end: end || null }
  ).then((d) => d.category_activity);

export const listCategoryComments = (key: string) =>
  gql<{ category_comments: any[] }>(`query CategoryComments($key: String!) { category_comments(key: $key) { ${COMMENT} } }`, {
    key,
  }).then((d) => d.category_comments);

export const addCategoryComment = (key: string, text: string) =>
  gql<{ add_category_comment: any }>(
    `mutation AddCategoryComment($key: String!, $text: String!) { add_category_comment(key: $key, text: $text) { ${COMMENT} } }`,
    { key, text }
  ).then((d) => d.add_category_comment);

/** Each category's activity per month, as { keys: months, values: { [categoryId]: amounts } }. */
export const categoriesMonthly = (months = 12) =>
  gql<{ categories_monthly: { keys: string[]; series: { account_id: number; values: number[] }[] } }>(
    `query CategoriesMonthly($months: Int!) { categories_monthly(months: $months) { keys series { account_id values } } }`,
    { months }
  ).then((d) => ({
    keys: d.categories_monthly.keys,
    values: Object.fromEntries(d.categories_monthly.series.map((s) => [String(s.account_id), s.values])) as Record<string, number[]>,
  }));

/** One account's lines with a running balance, newest first. */
export const accountActivity = (account_id: number, start?: string | null, end?: string | null) =>
  gql<{ account_activity: any }>(
    `query AccountActivity($account_id: Int!, $start: Date, $end: Date) {
      account_activity(account_id: $account_id, start: $start, end: $end) {
        total
        account { id code name type }
        lines { entry_id date memo party source transaction_id debit credit amount running }
      }
    }`,
    { account_id, start: start || null, end: end || null }
  ).then((d) => d.account_activity);
