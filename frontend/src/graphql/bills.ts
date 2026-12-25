// Upload Bill: a supplier's invoice read into a bill In Review, checked, then approved.
import { gql } from "../api";

export type BillLine = { description: string; qty: number; price: number; account_id: number | null; account_name: string };
export type BillDetail = {
  id: number;
  status: "review" | "pending_approval" | "open" | "paid" | "voided";
  source: string;
  number: string;
  reference: string;
  vendor: string;
  party_id: number;
  vendor_email: string;
  vendor_new: boolean;
  bill_date: string;
  due_date: string;
  days_overdue: number;
  memo: string;
  amount: number;
  items_amount: number;
  lines: BillLine[];
  read_fields: string[];
  document_id: number | null;
  document_name: string;
  document_pages: number;
  paid_date: string | null;
  void_date: string | null;
  void_reason: string;
  documents: { id: number; name: string; pages: number }[];
  approver: { id: number; name: string; email: string } | null;
  activity: { kind: string; by: string; at: string; text: string; assignee: string }[];
  journal_lines: { account_id: number; account_name: string; debit: number; credit: number }[];
  vendor_month_label: string;
  vendor_month_total: number;
  vendor_series: { label: string; amount: number }[];
  vendor_recent: { id: number; number: string; date: string; amount: number }[];
};
const SHAPE = `id status source number reference vendor party_id vendor_email vendor_new bill_date due_date days_overdue memo amount items_amount
  lines { description qty price account_id account_name } read_fields document_id document_name document_pages paid_date void_date void_reason
  documents { id name pages } approver { id name email } activity { kind by at text assignee } journal_lines { account_id account_name debit credit } vendor_month_label vendor_month_total
  vendor_series { label amount } vendor_recent { id number date amount }`;

/** Kira' Void Bill…: void date + internal memo. */
export const voidBill = (id: number, voidDate: string | null, memo: string): Promise<BillDetail> =>
  gql(`mutation VoidBill($id: Int!, $d: String, $m: String!) { void_bill(id: $id, void_date: $d, memo: $m) { ${SHAPE} } }`, {
    id,
    d: voidDate,
    m: memo,
  }).then((d) => d.void_bill);

/** A comment; assigneeId is Kira' "Assign to someone…". */
export const commentOnBill = (id: number, text: string, assigneeId: number | null = null): Promise<BillDetail> =>
  gql(`mutation CommentOnBill($id: Int!, $t: String!, $a: Int) { comment_on_bill(id: $id, text: $t, assignee_id: $a) { ${SHAPE} } }`, { id, t: text, a: assigneeId }).then(
    (d) => d.comment_on_bill
  );

/** Kira' Approver picker on a bill: a teammate, or null for No approver. */
export const setBillApprover = (id: number, userId: number | null): Promise<BillDetail> =>
  gql(`mutation SetBillApprover($id: Int!, $u: Int) { set_bill_approver(id: $id, user_id: $u) { ${SHAPE} } }`, { id, u: userId }).then((d) => d.set_bill_approver);

/** Kira' Add document on a bill. */
export const addBillDocument = (id: number, filename: string, fileBase64: string): Promise<BillDetail> =>
  gql(`mutation AddBillDocument($id: Int!, $f: String!, $b: String!) { add_bill_document(id: $id, filename: $f, file_base64: $b) { ${SHAPE} } }`, {
    id,
    f: filename,
    b: fileBase64,
  }).then((d) => d.add_bill_document);

export const uploadBill = (filename: string, fileBase64: string): Promise<BillDetail> =>
  gql(`mutation UploadBill($filename: String!, $b64: String!) { upload_bill(filename: $filename, file_base64: $b64) { ${SHAPE} } }`, { filename, b64: fileBase64 }).then((d) => d.upload_bill);

export const getBill = (id: number): Promise<BillDetail> => gql(`query Bill($id: Int!) { bill(id: $id) { ${SHAPE} } }`, { id }).then((d) => d.bill);

export type BillDraft = Partial<{
  vendor_name: string;
  number: string;
  reference: string;
  bill_date: string;
  due_date: string;
  memo: string;
  amount: number;
  lines: { description: string; qty: number; price: number; account_id: number | null }[];
}>;
/** Create Bill (Kira' /bill/draft): the typed-in bill, saved In Review. */
export type BillCreate = {
  vendor_name?: string | null;
  vendor_kind?: string | null;
  vendor_email?: string | null;
  number?: string;
  reference?: string;
  bill_date?: string;
  due_date?: string;
  memo?: string;
  lines: { description: string; qty: number; price: number; account_id: number | null }[];
  approver_set?: boolean;
  approver_id?: number | null;
};
export const createBillDraft = (input: BillCreate): Promise<BillDetail> =>
  gql(`mutation CreateBillDraft($input: BillCreateInput!) { create_bill_draft(input: $input) { ${SHAPE} } }`, { input }).then((d) => d.create_bill_draft);

export const updateBillDraft = (id: number, input: BillDraft): Promise<BillDetail> =>
  gql(`mutation UpdateBillDraft($id: Int!, $input: BillDraftInput!) { update_bill_draft(id: $id, input: $input) { ${SHAPE} } }`, { id, input }).then((d) => d.update_bill_draft);

export const updateBill = (id: number, input: BillDraft): Promise<BillDetail> =>
  gql(`mutation UpdateBill($id: Int!, $input: BillDraftInput!) { update_bill(id: $id, input: $input) { ${SHAPE} } }`, { id, input }).then((d) => d.update_bill);

export const completeBillVendor = (id: number, name: string, kind: "business" | "individual", email: string): Promise<BillDetail> =>
  gql(`mutation CompleteBillVendor($id: Int!, $name: String!, $kind: String!, $email: String!) { complete_bill_vendor(id: $id, name: $name, kind: $kind, email: $email) { ${SHAPE} } }`, {
    id,
    name,
    kind,
    email,
  }).then((d) => d.complete_bill_vendor);

export const submitBillForApproval = (id: number): Promise<BillDetail> =>
  gql(`mutation SubmitBillForApproval($id: Int!) { submit_bill_for_approval(id: $id) { ${SHAPE} } }`, { id }).then((d) => d.submit_bill_for_approval);

export const returnBillToReview = (id: number): Promise<BillDetail> =>
  gql(`mutation ReturnBillToReview($id: Int!) { return_bill_to_review(id: $id) { ${SHAPE} } }`, { id }).then((d) => d.return_bill_to_review);

export const approveBill = (id: number): Promise<BillDetail> => gql(`mutation ApproveBill($id: Int!) { approve_bill(id: $id) { ${SHAPE} } }`, { id }).then((d) => d.approve_bill);

export const deleteBillDraft = (id: number): Promise<boolean> => gql(`mutation DeleteBillDraft($id: Int!) { delete_bill_draft(id: $id) }`, { id }).then((d) => d.delete_bill_draft);

export const deleteBill = (id: number): Promise<boolean> => gql(`mutation DeleteBill($id: Int!) { delete_bill(id: $id) }`, { id }).then((d) => d.delete_bill);

/** A file as base64, for the upload. */
export const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
