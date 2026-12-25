import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  MoreHorizontal,
  Plus,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { api, ApiError } from "../api";
import { AlertModal, KiraButton, KiraCheckbox } from "../components/KiraUI";

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export const STATUTORY_LABELS: Record<string, { title: string; sub: string }> = {
  epf: { title: "KWSP (EPF)", sub: "Employee + Employer EPF" },
  perkeso: { title: "PERKESO (SOCSO & EIS)", sub: "SOCSO + EIS combined remittance" },
  pcb: { title: "LHDN (PCB)", sub: "Monthly Tax Deduction (MTD)" },
};

export const PAYMENT_METHODS = [
  { value: "bank", label: "Bank Transfer (IBG / DuitNow)" },
  { value: "cheque", label: "Cheque" },
  { value: "cash", label: "Cash" },
];

export const MALAYSIAN_STATES = [
  { code: "JHR", name: "Johor" },
  { code: "KUL", name: "Kuala Lumpur" },
  { code: "SGR", name: "Selangor" },
  { code: "PNG", name: "Penang" },
  { code: "PRK", name: "Perak" },
  { code: "MLK", name: "Melaka" },
  { code: "NSN", name: "Negeri Sembilan" },
  { code: "PHG", name: "Pahang" },
  { code: "KDH", name: "Kedah" },
  { code: "KTN", name: "Kelantan" },
  { code: "TRG", name: "Terengganu" },
  { code: "PLS", name: "Perlis" },
  { code: "SBH", name: "Sabah" },
  { code: "SWK", name: "Sarawak" },
  { code: "PJY", name: "Putrajaya" },
  { code: "LBN", name: "Labuan" },
];

const AVATAR_PALETTE = [
  "#5e5be9",
  "#2f6fed",
  "#00a69c",
  "#d97706",
  "#c93b4b",
  "#7c3aed",
  "#0284c7",
  "#059669",
];

export function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

export function rm(val: number | null | undefined, digits = 2): string {
  const n = Number(val ?? 0);
  if (Number.isNaN(n)) return "RM 0.00";
  const neg = n < 0;
  const abs = Math.abs(n).toLocaleString("en-MY", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${neg ? "-" : ""}RM ${abs}`;
}

export function fmtMonth(year: number, month: number): string {
  return `${MONTH_NAMES[(month - 1) % 12] || month} ${year}`;
}

export function fmtMonthShort(year: number, month: number): string {
  return `${MONTH_SHORT[(month - 1) % 12] || month} ${year}`;
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function daysOverdue(dueDate?: string | null, today?: string): number {
  if (!dueDate || !today) return 0;
  const d1 = new Date(`${dueDate}T00:00:00`).getTime();
  const d2 = new Date(`${today}T00:00:00`).getTime();
  if (Number.isNaN(d1) || Number.isNaN(d2) || d2 <= d1) return 0;
  return Math.floor((d2 - d1) / 86400000);
}

export async function downloadFile(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) {
    const txt = await res.text();
    throw new ApiError(txt || `Download failed (${res.status})`, res.status);
  }
  const blob = await res.blob();
  const disp = res.headers.get("Content-Disposition") || "";
  const match = disp.match(/filename="?([^"]+)"?/i);
  const name = match ? match[1] : fallbackName;
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(href);
}

export interface PayrollSettings {
  mode: string;
  epf_employer_no: string;
  socso_employer_code: string;
  lhdn_employer_no: string;
  lhdn_employer_no_hq: string;
  ssm_number: string;
  require_approval: boolean;
  allow_self_approval: boolean;
  members_can_prepare: boolean;
  auto_socso_relief: boolean;
  pay_day: number;
  payment_account_id: number | null;
}

export interface PayslipItem {
  label: string;
  kind: string;
  amount: number;
  auto?: boolean;
}

export interface Payslip {
  id: number;
  run_id: number;
  employee_id: number | null;
  name: string;
  position: string;
  payment_method: string;
  payment_status: string;
  payment_note?: string;
  items: PayslipItem[];
  overrides?: Record<string, any>;
  gross: number;
  epf_employee: number;
  epf_employer: number;
  socso_employee: number;
  skbbk_employee?: number;
  socso_employer: number;
  eis_employee: number;
  eis_employer: number;
  pcb: number;
  zakat: number;
  other_deductions?: number;
  net: number;
  workings?: string[];
  schemes?: { age?: number | null; epf?: string; socso?: number | string | null; eis?: boolean | string } | null;
}

export interface StatutoryEntry {
  amount: number;
  state: "none" | "due" | "paid" | "overdue";
  paid?: { date?: string; reference?: string; account_id?: number | null } | null;
}

export interface ComplianceFinding {
  level: "error" | "warning" | "info";
  employee?: string;
  payslip_id?: number;
  message: string;
  source?: string;
}

export interface ComplianceCheck {
  checked_at?: string;
  errors: number;
  warnings: number;
  findings: ComplianceFinding[];
  ai?: { summary?: string };
}

export interface RunActivityItem {
  action: string;
  by?: string;
  at: string;
  note?: string;
}

export interface PayRunTotals {
  gross: number;
  net: number;
  epf_employee: number;
  epf_employer: number;
  socso_employee: number;
  socso_employer: number;
  eis_employee: number;
  eis_employer: number;
  pcb: number;
  employer_cost: number;
}

export interface PayRun {
  id: number;
  year: number;
  month: number;
  label: string;
  kind: string;
  status: string;
  pay_date: string;
  due_date: string;
  headcount: number;
  paid_count: number;
  totals: PayRunTotals;
  statutory: Record<string, StatutoryEntry>;
  statutory_paid?: Record<string, any>;
  statutory_summary: "due" | "paid" | "overdue";
  payslips?: Payslip[];
  activity?: RunActivityItem[];
  check?: ComplianceCheck;
}

export interface Employee {
  id: number;
  name: string;
  email: string;
  position: string;
  gender: string;
  nationality: string;
  ic_number: string;
  passport_number: string;
  country_code: string;
  birth_date: string;
  join_date: string;
  leave_date?: string | null;
  active: boolean;
  basic_salary: number;
  fixed_allowance: number;
  payment_method: string;
  bank_code: string;
  bank_name: string;
  account_last4: string;
  tax_number: string;
  tax_category: number;
  children: number;
  zakat: number;
  monthly_relief: number;
  tax_resident: boolean;
  disabled: boolean;
  disabled_spouse: boolean;
  epf_number: string;
  epf_scheme: string;
  epf_employee_rate: string;
  socso_number: string;
  socso_category: string;
  eis_covered: string;
  schemes?: { age?: number | null; epf?: string; socso?: number | string | null; eis?: boolean | string } | null;
}

export interface PayrollOverview {
  today: string;
  is_admin: boolean;
  employees: number;
  settings: PayrollSettings;
  runs: PayRun[];
  pay_accounts: { id: number; name: string }[];
  banks: { code: string; name: string }[];
  item_kinds: { kind: string; label: string; group?: string }[];
}

export const PayrollModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === "undefined") return null;
  return createPortal(<div className="pr-portal">{children}</div>, document.body);
};

export const StatusPill: React.FC<{ status: string; overdue?: boolean }> = ({ status, overdue }) => {
  const labels: Record<string, string> = {
    draft: "Draft",
    pending_approval: "Pending Approval",
    approved: "Approved",
    paid: "Paid",
    rejected: "Rejected",
    pending: "Pending",
    cancelled: "Cancelled",
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span className={`pr-pill ${status}`}>{labels[status] || status}</span>
      {overdue && status !== "paid" && <span className="pr-pill overdue">Overdue</span>}
    </span>
  );
};

export const OverdueBanner: React.FC<{ days?: number; dueDate?: string; label?: string }> = ({
  days,
  dueDate,
  label,
}) => (
  <div className="pr-banner" role="status">
    <AlertTriangle size={16} />
    <b>{label || "Action overdue"}</b>
    <span className="prx-banner-detail">
      Due date was {fmtDate(dueDate)}. Complete payment and record remittance to stay compliant.
    </span>
    {days && days > 0 ? <span className="days">{days}d overdue</span> : null}
  </div>
);

export const MoreMenu: React.FC<{
  items: { label: string; danger?: boolean; icon?: React.ReactNode; onClick: () => void }[];
}> = ({ items }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);
  if (!items.length) return null;
  return (
    <div className="pr-more-wrap" ref={ref}>
      <button
        type="button"
        className="pr-more"
        aria-expanded={open}
        aria-label="More actions"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <MoreHorizontal size={18} />
      </button>
      {open && (
        <div className="pr-menu">
          {items.map((it, i) => (
            <button
              key={i}
              type="button"
              className={it.danger ? "prx-menu-danger" : undefined}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                it.onClick();
              }}
            >
              {it.icon}
              <span>{it.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export const ComplianceCheckCard: React.FC<{
  check?: ComplianceCheck;
  onSelectPayslip?: (payslipId: number) => void;
}> = ({ check, onSelectPayslip }) => {
  const [expanded, setExpanded] = useState(true);
  if (!check) return null;
  const findings = check.findings || [];
  const shown = expanded ? findings : findings.slice(0, 3);
  const cls =
    check.errors > 0 ? "pr-check bad" : check.warnings > 0 ? "pr-check warn" : "pr-check";

  return (
    <div className="prx-check-wrap">
      <div className={cls}>
        <div className="pr-check-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {check.errors === 0 && check.warnings === 0 ? (
              <CheckCircle2 size={16} color="#1f7a4c" />
            ) : (
              <AlertTriangle size={16} color={check.errors > 0 ? "#d4513d" : "#e8a23a"} />
            )}
            <b>Malaysian Statutory & Compliance Check</b>
          </div>
          {check.checked_at && (
            <span className="pr-check-ic-time">Checked {fmtDateTime(check.checked_at)}</span>
          )}
        </div>
        {shown.length > 0 && (
          <ul>
            {shown.map((f, idx) => (
              <li key={idx} className={f.level}>
                <span className="pr-level">{f.level}</span>
                {f.employee && f.payslip_id && onSelectPayslip ? (
                  <button
                    type="button"
                    className="pr-link"
                    style={{ marginRight: 6 }}
                    onClick={() => onSelectPayslip(f.payslip_id!)}
                  >
                    {f.employee}
                  </button>
                ) : f.employee ? (
                  <b style={{ marginRight: 6 }}>{f.employee}</b>
                ) : null}
                <span>{f.message}</span>
              </li>
            ))}
          </ul>
        )}
        {findings.length > 3 && (
          <button
            type="button"
            className="pr-check-ic-toggle"
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Show fewer findings" : `Show all ${findings.length} findings`}
          </button>
        )}
        {check.ai?.summary && (
          <div className="pr-ai">
            <Sparkles
              size={13}
              style={{ display: "inline", verticalAlign: "-2px", marginRight: 4, color: "#6a4fe0" }}
            />
            <span className="pr-ai-tag">Kira Audit</span>
            {check.ai.summary}
          </div>
        )}
      </div>
    </div>
  );
};

export const PayslipModal: React.FC<{
  runId: number;
  runStatus: string;
  slip: Payslip | null;
  itemKinds: { kind: string; label: string }[];
  onClose: () => void;
  onSaved: (updatedRun: PayRun) => void;
  onError: (msg: string) => void;
}> = ({ runId, runStatus, slip, itemKinds, onClose, onSaved, onError }) => {
  const editable = runStatus === "draft";
  const [items, setItems] = useState<PayslipItem[]>([]);
  const [pcbOverride, setPcbOverride] = useState("");
  const [epfEeOverride, setEpfEeOverride] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [showWorking, setShowWorking] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!slip) return;
    setItems((slip.items || []).map((i) => ({ ...i })));
    setPcbOverride(slip.overrides?.pcb != null ? String(slip.overrides.pcb) : "");
    setEpfEeOverride(
      slip.overrides?.epf_employee != null ? String(slip.overrides.epf_employee) : ""
    );
    setOverrideReason(slip.overrides?.reason || "");
    setShowWorking(false);
  }, [slip]);

  if (!slip) return null;

  const save = async () => {
    setSaving(true);
    try {
      const overrides: Record<string, any> = {};
      if (pcbOverride.trim() !== "") overrides.pcb = Number(pcbOverride);
      if (epfEeOverride.trim() !== "") overrides.epf_employee = Number(epfEeOverride);
      if (overrideReason.trim()) overrides.reason = overrideReason.trim();
      const updated = await api<PayRun>(`/api/payroll/runs/${runId}/payslips/${slip.id}`, {
        method: "PUT",
        body: JSON.stringify({
          items: items.filter((i) => i.label.trim() !== ""),
          overrides,
          payment_method: slip.payment_method,
        }),
      });
      onSaved(updated);
      onClose();
    } catch (e: any) {
      onError(e?.message || "Failed to update payslip.");
    } finally {
      setSaving(false);
    }
  };

  const kinds =
    itemKinds.length > 0
      ? itemKinds
      : [
          { kind: "basic", label: "Basic Salary" },
          { kind: "allowance", label: "Allowance" },
          { kind: "bonus", label: "Bonus" },
          { kind: "overtime", label: "Overtime" },
          { kind: "commission", label: "Commission" },
          { kind: "unpaid_leave", label: "Unpaid Leave (-)" },
          { kind: "zakat", label: "Zakat (-)" },
          { kind: "deduction", label: "Other Deduction (-)" },
        ];

  return (
    <PayrollModalPortal>
      <AlertModal
        open={Boolean(slip)}
        wide
        title={`Payslip — ${slip.name}`}
        cancelLabel={editable ? "Cancel" : "Close"}
        confirmLabel={editable ? "Save & Recalculate" : undefined}
        onCancel={onClose}
        onConfirm={editable ? save : undefined}
        loading={saving}
        leftFooter={
          <a
            href={`/api/payroll/runs/${runId}/payslips/${slip.id}/html`}
            target="_blank"
            rel="noreferrer"
            className="pr-link"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}
          >
            <ExternalLink size={14} />
            Printable Payslip
          </a>
        }
      >
        <div className="pr-slip">
          <div>
            <h4>Earnings & Deductions</h4>
            <dl>
              <dt>Position</dt>
              <dd>{slip.position || "—"}</dd>
              <dt>Payment Method</dt>
              <dd>{slip.payment_method}</dd>
            </dl>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 8,
              }}
            >
              <span className="pr-muted">Pay Items</span>
              {editable && (
                <button
                  type="button"
                  className="pr-link"
                  style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
                  onClick={() =>
                    setItems((prev) => [...prev, { label: "Allowance", kind: "allowance", amount: 0 }])
                  }
                >
                  <Plus size={13} /> Add line
                </button>
              )}
            </div>

            {items.map((it, idx) => (
              <div className="pr-item" key={idx}>
                <div style={{ display: "flex", gap: 6 }}>
                  <select
                    disabled={!editable}
                    style={{ width: 125 }}
                    value={it.kind}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, kind: e.target.value } : x))
                      )
                    }
                  >
                    {kinds.map((k) => (
                      <option key={k.kind} value={k.kind}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                  <input
                    disabled={!editable}
                    placeholder="Description"
                    value={it.label}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                      )
                    }
                  />
                </div>
                <input
                  className="num"
                  type="number"
                  step="0.01"
                  disabled={!editable}
                  value={it.amount}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, amount: Number(e.target.value) || 0 } : x
                      )
                    )
                  }
                />
                {editable ? (
                  <button
                    type="button"
                    className="pr-x"
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="Remove item"
                  >
                    <X size={15} />
                  </button>
                ) : (
                  <span />
                )}
                {it.auto && <div className="pr-auto">Auto-synced from approved unpaid leave</div>}
              </div>
            ))}

            <div className="pr-net">
              <span>Gross Pay</span>
              <b>{rm(slip.gross)}</b>
            </div>
            <div className="pr-net" style={{ borderTop: 0, paddingTop: 4 }}>
              <span>Net Pay to Employee</span>
              <b style={{ color: "#1f7a4c" }}>{rm(slip.net)}</b>
            </div>
          </div>

          <div>
            <h4>Statutory Contributions (Malaysia)</h4>
            <table className="pr-stat-table">
              <tbody>
                <tr>
                  <td>KWSP (EPF)</td>
                  <td className="num">
                    <small>EE</small> {rm(slip.epf_employee)}
                  </td>
                  <td className="num">
                    <small>ER</small> {rm(slip.epf_employer)}
                  </td>
                </tr>
                <tr>
                  <td>PERKESO (SOCSO)</td>
                  <td className="num">
                    <small>EE</small> {rm(slip.socso_employee + (slip.skbbk_employee || 0))}
                  </td>
                  <td className="num">
                    <small>ER</small> {rm(slip.socso_employer)}
                  </td>
                </tr>
                <tr>
                  <td>PERKESO (EIS)</td>
                  <td className="num">
                    <small>EE</small> {rm(slip.eis_employee)}
                  </td>
                  <td className="num">
                    <small>ER</small> {rm(slip.eis_employer)}
                  </td>
                </tr>
                <tr>
                  <td>LHDN (PCB / MTD)</td>
                  <td className="num">{rm(slip.pcb)}</td>
                  <td className="num">—</td>
                </tr>
                <tr>
                  <td>Zakat Rebate</td>
                  <td className="num">{rm(slip.zakat)}</td>
                  <td className="num">—</td>
                </tr>
              </tbody>
            </table>

            {editable && (
              <div style={{ marginTop: 12 }}>
                <div className="pr-grid2">
                  <label>
                    <span>Override EPF (EE)</span>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Auto"
                      value={epfEeOverride}
                      onChange={(e) => setEpfEeOverride(e.target.value)}
                    />
                  </label>
                  <label>
                    <span>Override PCB</span>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Auto"
                      value={pcbOverride}
                      onChange={(e) => setPcbOverride(e.target.value)}
                    />
                  </label>
                </div>
                {(pcbOverride.trim() !== "" || epfEeOverride.trim() !== "") && (
                  <label className="pr-reason">
                    <span>Override Reason</span>
                    <input
                      placeholder="e.g. LHDN CP38 directive"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}

            {slip.workings && slip.workings.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="pr-link"
                  style={{ fontSize: 12 }}
                  onClick={() => setShowWorking((v) => !v)}
                >
                  {showWorking
                    ? "Hide statutory calculation working"
                    : "Show statutory calculation working"}
                </button>
                {showWorking && <pre className="pr-work">{slip.workings.join("\n")}</pre>}
              </div>
            )}
          </div>
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

export const SendBackModal: React.FC<{
  open: boolean;
  runId: number;
  onClose: () => void;
  onDone: (run: PayRun) => void;
  onError: (msg: string) => void;
}> = ({ open, runId, onClose, onDone, onError }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const updated = await api<PayRun>(`/api/payroll/runs/${runId}/send-back`, {
        method: "POST",
        body: JSON.stringify({ note: reason.trim() }),
      });
      setReason("");
      onDone(updated);
      onClose();
    } catch (e: any) {
      onError(e?.message || "Failed to send back pay run.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        title="Send Pay Run Back to Draft"
        confirmLabel="Send Back"
        confirmVariant="error"
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-form">
          <p className="pr-muted" style={{ margin: 0 }}>
            Return this pay run to Draft so payslips can be edited and re-submitted.
          </p>
          <label>
            <span>Reason / Notes</span>
            <textarea
              rows={3}
              placeholder="Optional note for the preparer…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

export const RecordSalariesPaidModal: React.FC<{
  open: boolean;
  run: PayRun;
  payAccounts: { id: number; name: string }[];
  defaultDate: string;
  onClose: () => void;
  onDone: (run: PayRun) => void;
  onError: (msg: string) => void;
}> = ({ open, run, payAccounts, defaultDate, onClose, onDone, onError }) => {
  const unpaidSlips = (run.payslips || []).filter((s) => s.payment_status !== "paid");
  const [paidDate, setPaidDate] = useState(defaultDate || run.pay_date);
  const [accountId, setAccountId] = useState<string>(String(payAccounts[0]?.id || ""));
  const [selectedIds, setSelectedIds] = useState<number[]>(() => unpaidSlips.map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setPaidDate(defaultDate || run.pay_date);
      setAccountId(String(payAccounts[0]?.id || ""));
      setSelectedIds(
        (run.payslips || []).filter((s) => s.payment_status !== "paid").map((s) => s.id)
      );
    }
  }, [open, defaultDate, run.pay_date, run.payslips, payAccounts]);

  const selectedTotal = unpaidSlips
    .filter((s) => selectedIds.includes(s.id))
    .reduce((acc, s) => acc + Number(s.net || 0), 0);

  const submit = async () => {
    setBusy(true);
    try {
      const updated = await api<PayRun>(`/api/payroll/runs/${run.id}/record-paid`, {
        method: "POST",
        body: JSON.stringify({
          paid_date: paidDate,
          account_id: accountId ? Number(accountId) : null,
          payslip_ids: selectedIds,
        }),
      });
      onDone(updated);
      onClose();
    } catch (e: any) {
      onError(e?.message || "Failed to record salaries paid.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        title={`Record Salaries Paid — ${run.label}`}
        confirmLabel={`Confirm ${rm(selectedTotal || run.totals?.net)} Paid`}
        confirmDisabled={unpaidSlips.length > 0 && selectedIds.length === 0}
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-form">
          <p className="pr-muted" style={{ margin: 0 }}>
            Select employees whose net salaries have been disbursed. Statutory remittances (EPF,
            PERKESO, PCB) remain tracked separately until remitted by the 15th.
          </p>
          {unpaidSlips.length > 0 && (
            <div className="pr-checklist">
              {unpaidSlips.map((s) => {
                const checked = selectedIds.includes(s.id);
                return (
                  <label key={s.id}>
                    <KiraCheckbox
                      checked={checked}
                      onChange={(on) =>
                        setSelectedIds((prev) =>
                          on ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                        )
                      }
                    />
                    <span>{s.name}</span>
                    <b>{rm(s.net)}</b>
                  </label>
                );
              })}
            </div>
          )}
          <div className="pr-grid2">
            <label>
              <span>Payment Date</span>
              <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
            </label>
            <label>
              <span>Paid From Account</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Select bank account…</option>
                {payAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

export const MarkStatutoryPaidModal: React.FC<{
  open: boolean;
  runId: number;
  bodyKey: string | null;
  amount: number;
  payAccounts: { id: number; name: string }[];
  defaultDate: string;
  onClose: () => void;
  onDone: (run: PayRun) => void;
  onError: (msg: string) => void;
}> = ({ open, runId, bodyKey, amount, payAccounts, defaultDate, onClose, onDone, onError }) => {
  const [paidDate, setPaidDate] = useState(defaultDate);
  const [accountId, setAccountId] = useState(String(payAccounts[0]?.id || ""));
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (justOpened) {
      setPaidDate(defaultDate);
      setAccountId(String(payAccounts[0]?.id || ""));
      setReference("");
    }
  }, [open, defaultDate, payAccounts]);

  if (!bodyKey) return null;
  const meta = STATUTORY_LABELS[bodyKey] || { title: bodyKey.toUpperCase(), sub: "" };

  const submit = async () => {
    setBusy(true);
    try {
      const updated = await api<PayRun>(`/api/payroll/runs/${runId}/statutory/${bodyKey}/pay`, {
        method: "POST",
        body: JSON.stringify({
          paid_date: paidDate,
          account_id: accountId ? Number(accountId) : null,
          reference: reference.trim(),
        }),
      });
      onDone(updated);
      onClose();
    } catch (e: any) {
      onError(e?.message || "Failed to mark statutory remittance paid.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        title={`Mark ${meta.title} Remitted`}
        confirmLabel={`Record ${rm(amount)}`}
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-form">
          <div className="pr-grid2">
            <label>
              <span>Remittance Date</span>
              <input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
            </label>
            <label>
              <span>Paid From Account</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Select bank account…</option>
                {payAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="span2">
              <span>Portal Receipt / FPX Reference</span>
              <input
                placeholder="e.g. KWSP-FPX-20261215"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </label>
          </div>
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

export const VoidStatutoryPaymentModal: React.FC<{
  open: boolean;
  runId: number;
  bodyKey: string | null;
  amount: number;
  onClose: () => void;
  onDone: (run: PayRun) => void;
  onError: (msg: string) => void;
}> = ({ open, runId, bodyKey, amount, onClose, onDone, onError }) => {
  const [busy, setBusy] = useState(false);
  if (!bodyKey) return null;
  const meta = STATUTORY_LABELS[bodyKey] || { title: bodyKey.toUpperCase(), sub: "" };
  const submit = async () => {
    setBusy(true);
    try {
      const updated = await api<PayRun>(`/api/payroll/runs/${runId}/statutory/${bodyKey}/void`, {
        method: "POST",
        body: JSON.stringify({ memo: "Voided by user" }),
      });
      onDone(updated);
      onClose();
    } catch (e: any) {
      onError(e?.message || "Failed to void statutory payment.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        title={`Void ${meta.title} Payment?`}
        confirmLabel="Void Payment"
        confirmVariant="error"
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <p className="pr-muted" style={{ margin: 0 }}>
          This resets the {meta.title} ({rm(amount)}) remittance back to Unpaid so it can be recorded again.
        </p>
      </AlertModal>
    </PayrollModalPortal>
  );
};

export { Download, Trash2, Undo2, KiraCheckbox };
