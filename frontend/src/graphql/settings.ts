// Company-wide settings: the entity, its fiscal year and number format, who approves bills,
// the invoice profile, and the categories bills and invoices post to.
import { gql } from "../api";

export type NegativeNumbers = "default" | "minus" | "parentheses";
export type InvoiceProfile = {
  company_name: string;
  email: string;
  logo: string;
  address_line_1: string;
  address_line_2: string;
  city: string;
  state: string;
  zip_code: string;
};
export type Settings = {
  entity: { name: string; website: string; logo: string; slug: string };
  fiscal_year_start: number;
  negative_numbers: NegativeNumbers;
  /** What "default" shows (Kira' "Use firm default"): the firm's, or the organization's, format. */
  inherited_negative_numbers: "minus" | "parentheses";
  bill_approver: { id: number; name: string; email: string } | null;
  invoice_profile: InvoiceProfile | null;
  invoice_ledger: {
    clearing_id: number | null;
    receivable_id: number | null;
    income_id: number | null;
    discounts_id: number | null;
    fees_id: number | null;
    cash_id: number | null;
    connected: boolean;
  };
  bill_ledger: { payable_id: number | null; expense_id: number | null; fees_id: number | null; clearing_id: number | null; cash_id: number | null; connected: boolean };
  /** Auto-Number Invoices: the starting invoice number. */
  invoice_number_start: string;
  business_verified: boolean;
  bill_payments_enabled: boolean;
  online_payments_enabled: boolean;
};
/** Only the settings given are changed. */
export type SettingsChange = {
  entity?: { name?: string; website?: string; logo?: string };
  fiscal_year_start?: number;
  negative_numbers?: NegativeNumbers;
  bill_approver_id?: number | null;
  invoice_profile?: InvoiceProfile | null;
  invoice_ledger?: { clearing_id?: number; receivable_id?: number; income_id?: number; discounts_id?: number; fees_id?: number; cash_id?: number };
  bill_ledger?: { payable_id?: number; expense_id?: number; fees_id?: number; clearing_id?: number; cash_id?: number };
  invoice_number_start?: string;
};

const FIELDS = `entity { name website logo slug } fiscal_year_start negative_numbers inherited_negative_numbers bill_approver { id name email }
  invoice_profile { company_name email logo address_line_1 address_line_2 city state zip_code }
  invoice_ledger { clearing_id receivable_id income_id discounts_id fees_id cash_id connected }
  bill_ledger { payable_id expense_id fees_id clearing_id cash_id connected }
  invoice_number_start business_verified bill_payments_enabled online_payments_enabled`;

/** The format negative amounts are written in: the entity's own, or (on "default") the firm's. */
export const negativeFormat = (s: Pick<Settings, "negative_numbers" | "inherited_negative_numbers">) =>
  s.negative_numbers === "default" ? s.inherited_negative_numbers || "minus" : s.negative_numbers;

export const getSettings = (): Promise<Settings> => gql(`query Settings { settings { ${FIELDS} } }`).then((d) => d.settings);

export const updateSettings = (input: SettingsChange): Promise<Settings> =>
  gql(`mutation UpdateSettings($input: SettingsInput!) { update_settings(input: $input) { ${FIELDS} } }`, { input }).then((d) => d.update_settings);

const PROFILE_FIELDS = `company_name email logo address_line_1 address_line_2 city state zip_code`;

/** The Invoice Profile invoices are sent from (Kira' modal on the invoice); the company's name until saved. */
export const getInvoiceProfile = (): Promise<InvoiceProfile> =>
  gql(`query InvoiceProfile { invoice_profile { ${PROFILE_FIELDS} } }`).then((d) => d.invoice_profile);

export const saveInvoiceProfile = (input: InvoiceProfile): Promise<InvoiceProfile> =>
  gql(`mutation SaveInvoiceProfile($input: InvoiceProfileInput!) { save_invoice_profile(input: $input) { ${PROFILE_FIELDS} } }`, {
    input,
  }).then((d) => d.save_invoice_profile);
