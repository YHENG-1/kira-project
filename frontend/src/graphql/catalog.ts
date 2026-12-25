// Products & Services and Discounts (Kira' catalog).
import { gql } from "../api";

export type CatalogSale = { invoice_id: number; number: string; date: string; customer: string; amount: number };
export type CatalogActivity = { by: string; at: string; text: string };
export type CatalogAttachment = { id: number; filename: string; size: number; uploaded_by: string; uploaded_at: string };
export type CatalogVariant = {
  id?: number;
  name: string;
  sku: string;
  sell_price: number;
  buy_price: number;
  income_account_id: number | null;
  income_account_name?: string;
  sell_department_id: number | null;
  sell_department_name?: string;
  sell_location_id: number | null;
  sell_location_name?: string;
  expense_account_id: number | null;
  expense_account_name?: string;
  buy_department_id: number | null;
  buy_department_name?: string;
  buy_location_id: number | null;
  buy_location_name?: string;
};
export type CatalogItem = {
  id: number;
  name: string;
  description: string;
  image: string;
  group_id: number | null;
  group_name: string;
  active: boolean;
  purchases: boolean;
  variants_mode: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  sku: string;
  sell_price: number;
  variant_count: number;
  variants: CatalogVariant[];
  revenue: number;
  sales_count: number;
  latest_transactions: CatalogSale[];
  activity: CatalogActivity[];
  attachments: CatalogAttachment[];
};
export type CatalogGroup = { id: number; name: string; description: string; icon: string; color: string; item_count: number };
export type CatalogSummary = {
  revenue_period: string;
  revenue: number;
  top_sellers: { id: number; name: string; amount: number }[];
  active_count: number;
  group_count: number;
  total_count: number;
  inactive_count: number;
};
export type CatalogDiscount = {
  id: number;
  name: string;
  description: string;
  kind: "percentage" | "fixed";
  percent: number;
  amount: number;
  rate_label: string;
  category_id: number | null;
  category_name: string;
  image: string;
  active: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  total_discounted: number;
  uses: number;
  latest_transactions: CatalogSale[];
  activity: CatalogActivity[];
  attachments: CatalogAttachment[];
};
export type DiscountSummary = {
  top_discounts: { id: number; name: string; amount: number }[];
  active_count: number;
  total_count: number;
  inactive_count: number;
};

const VARIANT = `id name sku sell_price buy_price income_account_id income_account_name sell_department_id sell_department_name
  sell_location_id sell_location_name expense_account_id expense_account_name buy_department_id buy_department_name buy_location_id buy_location_name`;
const ITEM = `id name description image group_id group_name active purchases variants_mode created_by created_at updated_at sku sell_price
  variant_count variants { ${VARIANT} } revenue sales_count latest_transactions { invoice_id number date customer amount } activity { by at text }
  attachments { id filename size uploaded_by uploaded_at }`;
const DISCOUNT = `id name description kind percent amount rate_label category_id category_name image active created_by created_at updated_at
  total_discounted uses latest_transactions { invoice_id number date customer amount } activity { by at text }
  attachments { id filename size uploaded_by uploaded_at }`;

export const listCatalog = (): Promise<{ items: CatalogItem[]; groups: CatalogGroup[]; summary: CatalogSummary }> =>
  gql(`query Catalog { catalog_items { ${ITEM} } catalog_groups { id name description icon color item_count }
    catalog_summary { revenue_period revenue top_sellers { id name amount } active_count group_count total_count inactive_count } }`).then(
    (d) => ({ items: d.catalog_items, groups: d.catalog_groups, summary: d.catalog_summary })
  );

export const getCatalogItem = (id: number): Promise<CatalogItem> =>
  gql(`query CatalogItem($id: Int!) { catalog_item(id: $id) { ${ITEM} } }`, { id }).then((d) => d.catalog_item);

export const listCatalogGroups = (): Promise<CatalogGroup[]> =>
  gql(`query CatalogGroups { catalog_groups { id name description icon color item_count } }`).then((d) => d.catalog_groups);

export type CatalogItemInput = {
  name: string;
  description: string;
  group_id: number | null;
  image: string;
  active: boolean;
  purchases: boolean;
  variants_mode: boolean;
  variants: Omit<CatalogVariant, "id" | "income_account_name" | "sell_department_name" | "sell_location_name" | "expense_account_name" | "buy_department_name" | "buy_location_name">[];
};

export const saveCatalogItem = (input: CatalogItemInput, id?: number | null): Promise<CatalogItem> =>
  gql(`mutation SaveCatalogItem($input: CatalogItemInput!, $id: Int) { save_catalog_item(input: $input, id: $id) { ${ITEM} } }`, {
    input,
    id: id ?? null,
  }).then((d) => d.save_catalog_item);

export const createCatalogGroup = (input: { name: string; description: string; icon: string; color: string }): Promise<CatalogGroup> =>
  gql(`mutation CreateCatalogGroup($input: CatalogGroupInput!) { create_catalog_group(input: $input) { id name description icon color item_count } }`, {
    input,
  }).then((d) => d.create_catalog_group);

export const listDiscounts = (): Promise<{ discounts: CatalogDiscount[]; summary: DiscountSummary }> =>
  gql(`query Discounts { discounts { ${DISCOUNT} } discount_summary { top_discounts { id name amount } active_count total_count inactive_count } }`).then(
    (d) => ({ discounts: d.discounts, summary: d.discount_summary })
  );

export const getDiscount = (id: number): Promise<CatalogDiscount> =>
  gql(`query Discount($id: Int!) { discount(id: $id) { ${DISCOUNT} } }`, { id }).then((d) => d.discount);

export type DiscountInput = {
  name: string;
  description: string;
  kind: "percentage" | "fixed";
  percent: number;
  amount: number;
  category_id: number | null;
  image: string;
  active: boolean;
};

export const saveDiscount = (input: DiscountInput, id?: number | null): Promise<CatalogDiscount> =>
  gql(`mutation SaveDiscount($input: CatalogDiscountInput!, $id: Int) { save_discount(input: $input, id: $id) { ${DISCOUNT} } }`, {
    input,
    id: id ?? null,
  }).then((d) => d.save_discount);

/** Kira' Attachments card on an item's or a discount's Comments tab. */
export const attachCatalogFile = (kind: "item" | "discount", id: number, filename: string, fileBase64: string): Promise<CatalogAttachment[]> =>
  gql(
    `mutation AttachCatalogFile($kind: String!, $id: Int!, $filename: String!, $b64: String!) {
      attach_catalog_file(kind: $kind, id: $id, filename: $filename, file_base64: $b64) { id filename size uploaded_by uploaded_at } }`,
    { kind, id, filename, b64: fileBase64 }
  ).then((d) => d.attach_catalog_file);

export const removeCatalogFile = (kind: "item" | "discount", id: number, documentId: number): Promise<CatalogAttachment[]> =>
  gql(
    `mutation RemoveCatalogFile($kind: String!, $id: Int!, $doc: Int!) {
      remove_catalog_file(kind: $kind, id: $id, document_id: $doc) { id filename size uploaded_by uploaded_at } }`,
    { kind, id, doc: documentId }
  ).then((d) => d.remove_catalog_file);
