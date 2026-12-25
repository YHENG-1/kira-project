// Sign-up (Kira' PLG app) and AutoCount: the server calls (backend/app/onboarding.py, backend/app/autocount.py).
import { api } from "../api";

const json = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

export type Software = "kira" | "bukku";
export type ChartSource = "gifted" | "manual";
export type OnboardStep = "" | "chart_upload" | "banks" | "other" | "invite";

export const COUNTRIES = [
  "Malaysia", "Singapore", "Indonesia", "Thailand", "Philippines", "Vietnam", "Brunei", "Hong Kong", "China", "Taiwan", "Japan",
  "South Korea", "India", "Australia", "New Zealand", "United Kingdom", "United States", "Canada", "United Arab Emirates", "Other",
];
export const PINNED_COUNTRIES = ["Malaysia", "Singapore"];
export const BUSINESS_TYPES = [
  "Advertising & Marketing", "AI Software", "Banking & Finance", "Biotech", "Bookkeeping & Accounting", "Capital Markets",
  "Construction & Engineering", "Consumer Goods", "Crypto", "Enterprise Software", "Fashion & Apparel", "Food & Beverage",
  "Health Care Providers & Services", "Marketplaces", "Operations & HR", "Professional Services", "Real Estate",
  "Restaurants, Hotel & Leisure", "SaaS Software", "Other",
];

export interface CompanyForm {
  first_name: string;
  last_name: string;
  company_name: string;
  website: string;
  phone: string;
  country: string;
  business_types: string[];
}

export interface Created {
  slug: string;
  name: string;
  onboard_step: OnboardStep;
  organization: string;
}

export interface OnboardState {
  slug: string;
  name: string;
  onboard_step: OnboardStep;
  ledger_source: string;
  chart_applied_at: string;
  books_start_at: string;
  chart: { source: string; filename: string; preview: PreviewAccount[] } | null;
}

export interface PreviewAccount {
  id: string;
  name: string;
  number: string;
  description: string;
  detail: string;
  group: string;
  type_label: string;
  parent_id: string | null;
}

export interface ConnectionRow {
  key: string;
  name: string;
  domain: string;
  connected: boolean;
  status: string;
  company?: string;
}

export const createCompany = (
  body: CompanyForm & {
    software: Software;
    chart_source: ChartSource;
    cutover_date?: string;
    bukku_subdomain?: string;
    bukku_token?: string;
    bukku_server?: string;
    firm?: string;
  }
) => api<Created>("/api/onboard/company", json(body));
export const checkBukku = (subdomain: string, token: string) =>
  api<{ subdomain: string; server: string; accounts: number }>("/api/onboard/bukku/check", json({ subdomain, token }));
export const createFirm = (body: { first_name: string; last_name: string; firm_name: string; website: string; country: string }) =>
  api<{ organization: string; name: string; next: string }>("/api/onboard/firm", json(body));
export const readOnboardState = () => api<OnboardState>("/api/onboard/state");
export const uploadChart = (filename: string, file_base64: string) => api<OnboardState>("/api/onboard/chart/upload", json({ filename, file_base64 }));
export const approveChart = (removed: string[]) => api<OnboardState & { category_count: number }>("/api/onboard/chart/approve", json({ removed }));
export const discardChart = () => api<OnboardState>("/api/onboard/chart/discard", { method: "POST" });
export const readConnections = () => api<{ banks: ConnectionRow[]; other: ConnectionRow[] }>("/api/onboard/connections");
export const setStep = (step: OnboardStep) => api<OnboardState>("/api/onboard/step", json({ step }));
export const activate = () => api<{ next: string; step?: string; firm?: string; organization?: string }>("/api/onboard/activate", { method: "POST" });
export const saveClientContact = (body: { first_name: string; last_name: string; email: string }) =>
  api<{ next: string; firm?: string }>("/api/onboard/client-contact", json(body));

/** Reads a file as base64 (without the data: prefix). */
export function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------- AutoCount Cloud Accounting
export interface AutoCountStatus {
  connected: boolean;
  status: string;
  message: string;
  account_book_id: string;
  key_id: string;
  company_name: string;
  connected_by: string;
  connected_at: string;
  last_synced_at: string;
  last_imported: number;
  has_key: boolean;
  created_categories: string[];
  sync?: { imported: number; skipped: number; skipped_locked: number; created_categories: string[]; read: number };
  sync_error?: string;
}
export const readAutoCount = () => api<AutoCountStatus>("/api/connections/autocount");
export const connectAutoCount = (account_book_id: string, key_id: string, api_key: string) =>
  api<AutoCountStatus>("/api/connections/autocount", json({ account_book_id, key_id, api_key }));
export const syncAutoCount = (since = "") => api<AutoCountStatus>("/api/connections/autocount/sync", json({ since }));
export const disconnectAutoCount = () => api<AutoCountStatus>("/api/connections/autocount", { method: "DELETE" });
