import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  ChevronRight,
  Download,
  Home,
  RotateCcw,
  Send,
  Trash2,
  Wallet,
} from "lucide-react";
import { api } from "../api";
import { BackButtonPill, KiraButton, ToggleButtons } from "../components/KiraUI";
import {
  avatarColor,
  ComplianceCheckCard,
  daysOverdue,
  downloadFile,
  fmtDate,
  fmtDateTime,
  MarkStatutoryPaidModal,
  MoreMenu,
  OverdueBanner,
  PayRun,
  Payslip,
  PayslipModal,
  RecordSalariesPaidModal,
  rm,
  SendBackModal,
  StatusPill,
  STATUTORY_LABELS,
  VoidStatutoryPaymentModal,
} from "./payrollShared";
import "../payroll.css";

interface Props {
  runId: number;
  onBack: () => void;
  onHome: () => void;
  onOpenEmployee: (empId: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

export const PayrollRunPage: React.FC<Props> = ({
  runId,
  onBack,
  onHome,
  onToast,
}) => {
  const [run, setRun] = useState<PayRun | null>(null);
  const [payAccounts, setPayAccounts] = useState<{ id: number; name: string }[]>([]);
  const [itemKinds, setItemKinds] = useState<{ kind: string; label: string }[]>([]);
  const [today, setToday] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tableView, setTableView] = useState<"summary" | "detailed">("summary");
  const [activeSlip, setActiveSlip] = useState<Payslip | null>(null);
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [recordPaidOpen, setRecordPaidOpen] = useState(false);
  const [payStatBody, setPayStatBody] = useState<{ key: string; amount: number } | null>(null);
  const [voidStatBody, setVoidStatBody] = useState<{ key: string; amount: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, ov] = await Promise.all([
        api<PayRun>(`/api/payroll/runs/${runId}`),
        api<any>("/api/payroll"),
      ]);
      setRun(r);
      setPayAccounts(ov.pay_accounts || []);
      setItemKinds(ov.item_kinds || []);
      setToday(ov.today || "");
    } catch (e: any) {
      onToast(e?.message || "Failed to load pay run.", true);
    } finally {
      setLoading(false);
    }
  }, [runId, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async (path: string, okMsg: string) => {
    setBusy(true);
    try {
      const updated = await api<PayRun>(path, { method: "POST" });
      setRun(updated);
      onToast(okMsg);
    } catch (e: any) {
      onToast(e?.message || "Action failed.", true);
    } finally {
      setBusy(false);
    }
  };

  const deleteRun = async () => {
    if (!run) return;
    setBusy(true);
    try {
      await api(`/api/payroll/runs/${run.id}`, { method: "DELETE" });
      onToast("Draft pay run deleted.");
      onBack();
    } catch (e: any) {
      onToast(e?.message || "Failed to delete draft.", true);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async (kind: string, filename: string) => {
    if (!run) return;
    try {
      await downloadFile(`/api/payroll/runs/${run.id}/export/${kind}`, filename);
      onToast(`Downloaded ${filename}`);
    } catch (e: any) {
      onToast(e?.message || "Export failed.", true);
    }
  };

  if (loading) {
    return (
      <div className="pr-page prx-page">
        <div className="pr-loading">Loading pay run…</div>
      </div>
    );
  }

  if (!run) {
    return (
      <div className="pr-page prx-page">
        <div className="pr-empty">
          <b>Pay run not found</b>
          <KiraButton variant="secondary-dark" onClick={onBack}>
            Back to Payroll
          </KiraButton>
        </div>
      </div>
    );
  }

  const payslips = run.payslips || [];
  const activity = run.activity || [];
  const totals = run.totals || {
    gross: 0,
    net: 0,
    epf_employee: 0,
    epf_employer: 0,
    socso_employee: 0,
    socso_employer: 0,
    eis_employee: 0,
    eis_employer: 0,
    pcb: 0,
    employer_cost: 0,
  };
  const eeStatTotal = totals.epf_employee + totals.socso_employee + totals.eis_employee;
  const erStatTotal = totals.epf_employer + totals.socso_employer + totals.eis_employer;
  const isStatOverdue = run.statutory_summary === "overdue";
  const isPayOverdue = run.status !== "paid" && daysOverdue(run.pay_date, today) > 0;

  const menuItems = [
    ...(run.status === "draft"
      ? [
          {
            label: "Delete Draft Run",
            danger: true,
            icon: <Trash2 size={15} />,
            onClick: deleteRun,
          },
        ]
      : []),
    ...(run.status === "pending_approval" || run.status === "approved"
      ? [
          {
            label: "Send Back to Draft",
            icon: <RotateCcw size={15} />,
            onClick: () => setSendBackOpen(true),
          },
        ]
      : []),
  ];

  const findingBySlip = new Map<number, "error" | "warning">();
  for (const f of run.check?.findings || []) {
    if (!f.payslip_id) continue;
    if (f.level === "error") findingBySlip.set(f.payslip_id, "error");
    else if (f.level === "warning" && !findingBySlip.has(f.payslip_id)) {
      findingBySlip.set(f.payslip_id, "warning");
    }
  }

  return (
    <div className="pr-page prx-page">
      <div className="pr-bar" style={{ marginBottom: 16 }}>
        <div className="prx-top-left">
          <BackButtonPill onClick={onBack}>Pay Runs</BackButtonPill>
          <button type="button" className="prx-home-btn" onClick={onHome} title="Dashboard">
            <Home size={16} />
          </button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {run.status === "draft" && (
            <KiraButton
              variant="primary"
              loading={busy}
              leftDecorator={<Send size={14} />}
              onClick={() =>
                runAction(`/api/payroll/runs/${run.id}/submit`, "Pay run submitted for approval.")
              }
            >
              Submit for Approval
            </KiraButton>
          )}
          {run.status === "pending_approval" && (
            <>
              <KiraButton
                variant="secondary-dark"
                disabled={busy}
                onClick={() => setSendBackOpen(true)}
              >
                Send Back
              </KiraButton>
              <KiraButton
                variant="primary"
                loading={busy}
                leftDecorator={<Check size={15} />}
                onClick={() => runAction(`/api/payroll/runs/${run.id}/approve`, "Pay run approved.")}
              >
                Approve Pay Run
              </KiraButton>
            </>
          )}
          {run.status === "approved" && (
            <KiraButton
              variant="primary"
              loading={busy}
              leftDecorator={<Wallet size={15} />}
              onClick={() => setRecordPaidOpen(true)}
            >
              Record Salaries Paid
            </KiraButton>
          )}
          {run.status === "paid" && (
            <span className="prx-top-note">
              Salaries Paid ({run.paid_count}/{run.headcount})
            </span>
          )}
          <MoreMenu items={menuItems} />
        </div>
      </div>

      {isPayOverdue && (
        <OverdueBanner
          days={daysOverdue(run.pay_date, today)}
          dueDate={run.pay_date}
          label="Pay date passed"
        />
      )}
      {!isPayOverdue && isStatOverdue && (
        <OverdueBanner
          days={daysOverdue(run.due_date, today)}
          dueDate={run.due_date}
          label="Statutory remittance overdue"
        />
      )}

      {/* Hero Header */}
      <div
        className="ep-card ep-head"
        style={{ marginBottom: 16, background: "linear-gradient(120deg, #223358, #3b5ba5)" }}
      >
        <div className="ep-band prx-hero" style={{ background: "transparent", display: "grid" }}>
          <div className="prx-hero-title">
            <div className="prx-hero-text">
              <b>{run.label} Payroll</b>
              <span>
                Pay Date: {fmtDate(run.pay_date)} · Mode: {run.kind} · {run.headcount} employees
              </span>
            </div>
          </div>
          <div className="prx-hero-meta" style={{ textAlign: "right" }}>
            <StatusPill status={run.status} overdue={isPayOverdue || isStatOverdue} />
            {run.due_date && (
              <div style={{ color: "#ffffffd0", fontSize: 12.5, marginTop: 4 }}>
                Statutory due: {fmtDate(run.due_date)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Summary Card */}
      <div className="ep-card prx-summary-card" style={{ marginBottom: 16 }}>
        <div className="prx-summary-primary">
          <span className="prx-eyebrow">NET SALARIES TO DISBURSE</span>
          <b className="prx-amount">{rm(totals.net)}</b>
          <span className="pr-chip-soft compulsory prx-cost-chip">
            Total Employer Cost: {rm(totals.employer_cost)}
          </span>
        </div>
        <div className="prx-summary-grid">
          <div className="prx-stat-tile">
            <span>Gross Pay</span>
            <b>{rm(totals.gross)}</b>
            <small>{run.headcount} active payslips</small>
          </div>
          <div className="prx-stat-tile">
            <span>Employee Statutory</span>
            <b>{rm(eeStatTotal)}</b>
            <small>EPF + SOCSO + EIS (EE)</small>
          </div>
          <div className="prx-stat-tile">
            <span>Employer Statutory</span>
            <b>{rm(erStatTotal)}</b>
            <small>EPF + SOCSO + EIS (ER)</small>
          </div>
          <div className="prx-stat-tile">
            <span>LHDN PCB (MTD)</span>
            <b>{rm(totals.pcb)}</b>
            <small>Monthly tax withheld</small>
          </div>
        </div>
      </div>

      {/* Compliance Check */}
      <ComplianceCheckCard
        check={run.check}
        onSelectPayslip={(slipId) => {
          const found = payslips.find((s) => s.id === slipId);
          if (found) setActiveSlip(found);
        }}
      />

      {/* Payslips Table */}
      <div className="ep-card prx-details-card" style={{ marginBottom: 16 }}>
        <div className="pr-bar" style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Employee Payslips</h3>
            <span className="prx-count-badge">{payslips.length}</span>
          </div>
          <ToggleButtons<"summary" | "detailed">
            value={tableView}
            onChange={setTableView}
            options={[
              { value: "summary", label: "Summary" },
              { value: "detailed", label: "Statutory Breakdown" },
            ]}
          />
        </div>

        {payslips.length === 0 ? (
          <div className="prx-empty-slips">
            <b>No payslips in this run</b>
            <span>Add active employees or import a payroll CSV to populate payslips.</span>
          </div>
        ) : (
          <>
            <div className={`prx-dt-head ${tableView}`}>
              <span>Employee</span>
              {tableView === "summary" ? (
                <>
                  <span className="num">Gross</span>
                  <span className="num">Deductions</span>
                  <span className="num">Net Pay</span>
                  <span className="status">Method</span>
                </>
              ) : (
                <>
                  <span className="num">Gross</span>
                  <span className="num">EPF (EE)</span>
                  <span className="num">SOCSO/EIS</span>
                  <span className="num">PCB</span>
                  <span className="num">Net Pay</span>
                </>
              )}
              <span />
            </div>
            <div className="prx-dt-list">
              {payslips.map((slip) => {
                const deductions =
                  slip.epf_employee +
                  slip.socso_employee +
                  (slip.skbbk_employee || 0) +
                  slip.eis_employee +
                  slip.pcb +
                  slip.zakat +
                  (slip.other_deductions || 0);
                const issueLevel = findingBySlip.get(slip.id);
                return (
                  <button
                    key={slip.id}
                    type="button"
                    className={`prx-dt-row ${tableView}`}
                    onClick={() => setActiveSlip(slip)}
                  >
                    <span className="prx-emp-cell">
                      <span
                        className="prx-avatar"
                        style={{ background: avatarColor(slip.name) }}
                      >
                        {(slip.name || "?")[0].toUpperCase()}
                      </span>
                      <span className="prx-emp-info">
                        <span className="prx-emp-name-row">
                          <b>{slip.name}</b>
                          {issueLevel && (
                            <span className={`pr-dot ${issueLevel}`} title="Compliance notice" />
                          )}
                        </span>
                        <small>{slip.position || "Employee"}</small>
                      </span>
                    </span>
                    {tableView === "summary" ? (
                      <>
                        <span className="num">{rm(slip.gross)}</span>
                        <span className="num muted">-{rm(deductions)}</span>
                        <span className="num strong">{rm(slip.net)}</span>
                        <span className="prx-status-col">
                          <span className="prx-method-chip">
                            {slip.payment_method === "bank" ? "Bank" : slip.payment_method}
                          </span>
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="num">{rm(slip.gross)}</span>
                        <span className="num muted">{rm(slip.epf_employee)}</span>
                        <span className="num muted">
                          {rm(slip.socso_employee + (slip.skbbk_employee || 0) + slip.eis_employee)}
                        </span>
                        <span className="num muted">{rm(slip.pcb)}</span>
                        <span className="num strong">{rm(slip.net)}</span>
                      </>
                    )}
                    <span className="prx-chev-cell">
                      <ChevronRight size={16} className="prx-row-chev" />
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Bottom Two-Column: Statutory Remittances & Exports */}
      <div className="pr-two">
        <div className="ep-card prx-side-card">
          <h3>Statutory Remittances (Due 15th)</h3>
          <p className="prx-side-hint">
            Track KWSP, PERKESO, and LHDN portal remittances independently from employee salary disbursement.
          </p>
          <div className="prx-stat-list">
            {(["epf", "perkeso", "pcb"] as const).map((bodyKey) => {
              const entry = run.statutory?.[bodyKey];
              if (!entry) return null;
              const meta = STATUTORY_LABELS[bodyKey];
              const isPaid = entry.state === "paid";
              return (
                <div className="prx-stat-item" key={bodyKey}>
                  <div className="prx-stat-top">
                    <b>{meta.title}</b>
                    <span className="prx-stat-amt">{rm(entry.amount)}</span>
                  </div>
                  <div className="prx-stat-sub">
                    {isPaid
                      ? `Remitted on ${fmtDate(entry.paid?.date)}${
                          entry.paid?.reference ? ` · Ref: ${entry.paid.reference}` : ""
                        }`
                      : `Due by ${fmtDate(run.due_date)} · ${meta.sub}`}
                  </div>
                  <div className="prx-stat-actions">
                    <span
                      className={`pr-pay ${
                        isPaid ? "paid" : entry.state === "overdue" ? "processing" : "unpaid"
                      }`}
                    >
                      {isPaid ? "Paid" : entry.state === "overdue" ? "Overdue" : "Unpaid"}
                    </span>
                    {isPaid ? (
                      <button
                        type="button"
                        className="pr-link"
                        style={{ fontSize: 12, color: "#c93b4b" }}
                        onClick={() => setVoidStatBody({ key: bodyKey, amount: entry.amount })}
                      >
                        Void Payment
                      </button>
                    ) : (
                      <KiraButton
                        variant="secondary-dark"
                        size="small"
                        disabled={entry.amount <= 0}
                        onClick={() => setPayStatBody({ key: bodyKey, amount: entry.amount })}
                      >
                        Mark Paid
                      </KiraButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="ep-card prx-side-card">
          <h3>Bank & Portal Export Files</h3>
          <p className="prx-side-hint">
            Download ready-to-upload Malaysian bank IBG and statutory portal CSV files for this pay run.
          </p>
          <div className="prx-file-list">
            {[
              {
                kind: "bank",
                title: "Bank Bulk Payment (IBG / DuitNow CSV)",
                sub: "Employee bank codes, account numbers & net amounts",
                file: `bank-ibg-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
              {
                kind: "epf",
                title: "KWSP i-Akaun Borang A (CSV)",
                sub: "EPF numbers, wages, employee & employer contributions",
                file: `kwsp-epf-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
              {
                kind: "socso",
                title: "PERKESO Assist SOCSO (CSV)",
                sub: "SOCSO numbers, categories & contributions",
                file: `perkeso-socso-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
              {
                kind: "eis",
                title: "PERKESO Assist EIS (CSV)",
                sub: "EIS covered employees & contributions",
                file: `perkeso-eis-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
              {
                kind: "pcb",
                title: "LHDN e-PCB / CP39 (CSV)",
                sub: "Tax numbers, gross pay, zakat & PCB withheld",
                file: `lhdn-pcb-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
              {
                kind: "summary",
                title: "Payroll Register Summary (CSV)",
                sub: "Complete line-by-line audit register",
                file: `payroll-summary-${run.year}-${String(run.month).padStart(2, "0")}.csv`,
              },
            ].map((f) => (
              <button
                key={f.kind}
                type="button"
                className="prx-file-btn"
                onClick={() => handleExport(f.kind, f.file)}
              >
                <span>
                  <b>{f.title}</b>
                  <small>{f.sub}</small>
                </span>
                <Download size={16} />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Activity Log */}
      {activity.length > 0 && (
        <div className="ep-card" style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 800 }}>Activity Log</h3>
          <ul className="prx-activity-list">
            {activity.map((h, i) => (
              <li className="prx-activity-row" key={i}>
                <span className="prx-avatar sm" style={{ background: avatarColor(h.by || "Kira") }}>
                  {(h.by || "K")[0].toUpperCase()}
                </span>
                <div className="prx-activity-body">
                  <p>
                    <b>{h.by || "System"}</b> {h.action}
                  </p>
                  {h.note && <blockquote>{h.note}</blockquote>}
                  <time>{fmtDateTime(h.at)}</time>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Modals */}
      <PayslipModal
        runId={run.id}
        runStatus={run.status}
        slip={activeSlip}
        itemKinds={itemKinds}
        onClose={() => setActiveSlip(null)}
        onSaved={(updated) => {
          setRun(updated);
          onToast("Payslip updated and statutory contributions recalculated.");
        }}
        onError={(m) => onToast(m, true)}
      />

      <SendBackModal
        open={sendBackOpen}
        runId={run.id}
        onClose={() => setSendBackOpen(false)}
        onDone={(updated) => {
          setRun(updated);
          onToast("Pay run returned to Draft.");
        }}
        onError={(m) => onToast(m, true)}
      />

      <RecordSalariesPaidModal
        open={recordPaidOpen}
        run={run}
        payAccounts={payAccounts}
        defaultDate={today || run.pay_date}
        onClose={() => setRecordPaidOpen(false)}
        onDone={(updated) => {
          setRun(updated);
          onToast("Salaries recorded as paid.");
        }}
        onError={(m) => onToast(m, true)}
      />

      <MarkStatutoryPaidModal
        open={Boolean(payStatBody)}
        runId={run.id}
        bodyKey={payStatBody?.key || null}
        amount={payStatBody?.amount || 0}
        payAccounts={payAccounts}
        defaultDate={today || run.pay_date}
        onClose={() => setPayStatBody(null)}
        onDone={(updated) => {
          setRun(updated);
          onToast("Statutory remittance recorded.");
        }}
        onError={(m) => onToast(m, true)}
      />

      <VoidStatutoryPaymentModal
        open={Boolean(voidStatBody)}
        runId={run.id}
        bodyKey={voidStatBody?.key || null}
        amount={voidStatBody?.amount || 0}
        onClose={() => setVoidStatBody(null)}
        onDone={(updated) => {
          setRun(updated);
          onToast("Statutory payment voided.");
        }}
        onError={(m) => onToast(m, true)}
      />
    </div>
  );
};
