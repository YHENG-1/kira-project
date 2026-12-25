import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  HeartPulse,
  Palmtree,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { api } from "../api";
import { AlertModal, KiraButton, KiraCheckbox } from "../components/KiraUI";
import {
  avatarColor,
  daysOverdue,
  downloadFile,
  Employee,
  fmtDate,
  fmtMonthShort,
  MALAYSIAN_STATES,
  MONTH_NAMES,
  MONTH_SHORT,
  PAYMENT_METHODS,
  PayRun,
  PayrollModalPortal,
  PayrollOverview,
  PayrollSettings,
  rm,
  StatusPill,
} from "./payrollShared";
import "../payroll.css";

interface Props {
  section?: string;
  onNavigateSection: (sub: string) => void;
  onOpenRun: (runId: number) => void;
  onToast: (msg: string, isError?: boolean) => void;
}

const WEEKDAYS = [
  { idx: 0, label: "Mon" },
  { idx: 1, label: "Tue" },
  { idx: 2, label: "Wed" },
  { idx: 3, label: "Thu" },
  { idx: 4, label: "Fri" },
  { idx: 5, label: "Sat" },
  { idx: 6, label: "Sun" },
];

function localTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

function parseMyKad(ic: string): { birth_date?: string; gender?: string } {
  const digits = ic.replace(/\D/g, "");
  if (digits.length !== 12) return {};
  const yy = Number(digits.slice(0, 2));
  const mm = Number(digits.slice(2, 4));
  const dd = Number(digits.slice(4, 6));
  const last = Number(digits[11]);
  const res: { birth_date?: string; gender?: string } = {
    gender: last % 2 === 1 ? "male" : "female",
  };
  if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) {
    const century = yy > 30 ? 1900 : 2000;
    res.birth_date = `${century + yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  }
  return res;
}

export const PayrollView: React.FC<Props> = ({
  section = "",
  onNavigateSection,
  onOpenRun,
  onToast,
}) => {
  // Parse section: "" | "runs" | "employees" | "employees/<id>" | "leave" | "settings"
  const parts = section.split("/").filter(Boolean);
  const activeTab =
    parts[0] === "employees" || parts[0] === "leave" || parts[0] === "settings"
      ? parts[0]
      : "runs";
  const selectedEmpId = parts[0] === "employees" && /^\d+$/.test(parts[1] || "") ? Number(parts[1]) : null;

  const [overview, setOverview] = useState<PayrollOverview | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [leaveData, setLeaveData] = useState<any>(null);
  const [leaveYear, setLeaveYear] = useState<number>(new Date().getFullYear());
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const ov = await api<PayrollOverview>("/api/payroll");
      setOverview(ov);
    } catch (e: any) {
      onToast(e?.message || "Failed to load payroll.", true);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  const loadEmployees = useCallback(async () => {
    try {
      const list = await api<Employee[]>("/api/payroll/employees");
      setEmployees(list);
    } catch (e: any) {
      onToast(e?.message || "Failed to load employees.", true);
    }
  }, [onToast]);

  const loadLeave = useCallback(
    async (y: number) => {
      try {
        const d = await api<any>(`/api/leave?year=${y}`);
        setLeaveData(d);
      } catch (e: any) {
        onToast(e?.message || "Failed to load leave data.", true);
      }
    },
    [onToast]
  );

  useEffect(() => {
    loadOverview();
    loadEmployees();
  }, [loadOverview, loadEmployees]);

  useEffect(() => {
    loadLeave(leaveYear);
  }, [loadLeave, leaveYear]);

  const pendingRunsBadge = useMemo(() => {
    if (!overview) return 0;
    return overview.runs.filter(
      (r) => r.status === "pending_approval" || r.statutory_summary === "overdue"
    ).length;
  }, [overview]);

  const pendingLeaveBadge = useMemo(() => {
    if (!leaveData?.requests) return 0;
    return leaveData.requests.filter((r: any) => r.status === "pending").length;
  }, [leaveData]);

  if (loading && !overview) {
    return (
      <div className="pr-page">
        <div className="pr-loading">Loading Payroll & Leave…</div>
      </div>
    );
  }

  return (
    <div className="pr-page">
      {/* Top Pill Navigation */}
      <div className="pr-header-bar">
        <div className="pr-tabs" role="tablist">
          <button
            type="button"
            className={activeTab === "runs" ? "on" : undefined}
            onClick={() => onNavigateSection("")}
          >
            Pay Runs
            {pendingRunsBadge > 0 && <span className="pr-tab-badge">{pendingRunsBadge}</span>}
          </button>
          <button
            type="button"
            className={activeTab === "employees" ? "on" : undefined}
            onClick={() => onNavigateSection("employees")}
          >
            Employees
          </button>
          <button
            type="button"
            className={activeTab === "leave" ? "on" : undefined}
            onClick={() => onNavigateSection("leave")}
          >
            Leave
            {pendingLeaveBadge > 0 && <span className="pr-tab-badge">{pendingLeaveBadge}</span>}
          </button>
          <button
            type="button"
            className={activeTab === "settings" ? "on" : undefined}
            onClick={() => onNavigateSection("settings")}
          >
            Settings
          </button>
        </div>
        {overview && (
          <span className="pr-mode-tag">
            Malaysia Statutory · {overview.settings.mode.toUpperCase()}
          </span>
        )}
      </div>

      {activeTab === "runs" && overview && (
        <PayRunsBoard
          overview={overview}
          onOpenRun={onOpenRun}
          onRefresh={loadOverview}
          onToast={onToast}
        />
      )}

      {activeTab === "employees" && selectedEmpId !== null && overview && (
        <EmployeeDetailSection
          empId={selectedEmpId}
          banks={overview.banks}
          onBack={() => onNavigateSection("employees")}
          onOpenRun={onOpenRun}
          onChanged={() => {
            loadEmployees();
            loadOverview();
          }}
          onToast={onToast}
        />
      )}

      {activeTab === "employees" && selectedEmpId === null && overview && (
        <EmployeesSection
          employees={employees}
          banks={overview.banks}
          onOpenEmployee={(id) => onNavigateSection(`employees/${id}`)}
          onChanged={() => {
            loadEmployees();
            loadOverview();
          }}
          onToast={onToast}
        />
      )}

      {activeTab === "leave" && (
        <LeaveSection
          data={leaveData}
          year={leaveYear}
          onChangeYear={setLeaveYear}
          onRefresh={() => loadLeave(leaveYear)}
          onToast={onToast}
        />
      )}

      {activeTab === "settings" && overview && (
        <PayrollSettingsSection
          settings={overview.settings}
          payAccounts={overview.pay_accounts}
          onSaved={loadOverview}
          onToast={onToast}
        />
      )}
    </div>
  );
};

/* ============================================================================
 * 1. PAY RUNS KANBAN BOARD + CREATE RUN MODAL
 * ============================================================================ */
const PayRunsBoard: React.FC<{
  overview: PayrollOverview;
  onOpenRun: (runId: number) => void;
  onRefresh: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ overview, onOpenRun, onRefresh, onToast }) => {
  const [query, setQuery] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [newOpen, setNewOpen] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return overview.runs.filter((r) => {
      if (q && !r.label.toLowerCase().includes(q) && !r.status.includes(q)) return false;
      if (onlyOverdue) {
        const payLate = r.status !== "paid" && daysOverdue(r.pay_date, overview.today) > 0;
        if (!payLate && r.statutory_summary !== "overdue") return false;
      }
      return true;
    });
  }, [overview.runs, overview.today, query, onlyOverdue]);

  const cols: { key: string; title: string; empty: string }[] = [
    { key: "draft", title: "Drafts", empty: "No draft pay runs." },
    { key: "pending_approval", title: "Pending Approval", empty: "Nothing waiting for approval." },
    { key: "approved", title: "Approved", empty: "No approved runs waiting for payout." },
    { key: "paid", title: "Paid", empty: "Completed pay runs appear here." },
  ];

  return (
    <div className="pr-board-root">
      <div className="pr-board-toolbar">
        <div className="pr-search-wrap">
          <Search size={15} />
          <input
            placeholder="Search month or status…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="pr-search-clear"
              onClick={() => setQuery("")}
              aria-label="Clear search"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <button
          type="button"
          className={`pr-filter-chip ${onlyOverdue ? "on" : ""}`}
          onClick={() => setOnlyOverdue((v) => !v)}
        >
          <AlertTriangle size={14} />
          Overdue Only
        </button>

        <div className="pr-board-toolbar-right">
          <span className="pr-meta-pill">{overview.employees} Active Staff</span>
          <button type="button" className="pr-primary-pill" onClick={() => setNewOpen(true)}>
            <Plus size={16} />
            Run Payroll
          </button>
        </div>
      </div>

      <div
        className="pr-board"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
          alignItems: "start",
        }}
      >
        {cols.map((col) => {
          const items = filtered.filter((r) => r.status === col.key);
          return (
            <div
              key={col.key}
              style={{
                background: "#f1f4fa",
                borderRadius: 14,
                padding: 12,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                minHeight: 240,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "2px 4px",
                }}
              >
                <b style={{ fontSize: 13.5, color: "#223358" }}>{col.title}</b>
                <span className="pr-col-count">{items.length}</span>
              </div>

              {items.length === 0 ? (
                <div className="pr-col-empty">{col.empty}</div>
              ) : (
                items.map((r) => {
                  const isLate =
                    (r.status !== "paid" && daysOverdue(r.pay_date, overview.today) > 0) ||
                    r.statutory_summary === "overdue";
                  return (
                    <button
                      key={r.id}
                      type="button"
                      className="pr-board-card"
                      onClick={() => onOpenRun(r.id)}
                      style={{
                        border: "1px solid #e4ebf6",
                        borderRadius: 12,
                        background: "#fff",
                        padding: 0,
                        textAlign: "left",
                        cursor: "pointer",
                        overflow: "hidden",
                        boxShadow: "0 2px 8px rgba(50,73,127,0.08)",
                      }}
                    >
                      <div
                        className="kbb-card-top"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          padding: 12,
                          gap: 10,
                          borderBottom: "1px solid #eef1f7",
                        }}
                      >
                        <div
                          className="pr-month-av"
                          style={{
                            display: "grid",
                            placeItems: "center",
                            background: avatarColor(r.label),
                            color: "#fff",
                            flexShrink: 0,
                          }}
                        >
                          {MONTH_SHORT[(r.month - 1) % 12]}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div className="pr-card-title">{r.label}</div>
                          <div className="kbb-card-num">
                            {r.headcount} staff · {r.kind}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div className="kbb-card-amt">{rm(r.totals?.net, 0)}</div>
                          <div style={{ fontSize: 11, color: "#5b6d99" }}>net pay</div>
                        </div>
                      </div>
                      <div
                        className="pr-card-foot"
                        style={{ display: "flex", alignItems: "center" }}
                      >
                        <span className="pr-card-foot-item">
                          <Users size={13} /> {rm(r.totals?.employer_cost, 0)} cost
                        </span>
                        <span
                          className={`pr-card-foot-due ${
                            isLate ? "overdue" : r.statutory_summary === "paid" ? "paid" : ""
                          }`}
                        >
                          {isLate
                            ? "Overdue"
                            : r.statutory_summary === "paid"
                            ? "All Remitted"
                            : `Due ${fmtDate(r.due_date)}`}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          );
        })}
      </div>

      <NewPayRunModal
        open={newOpen}
        onClose={() => setNewOpen(false)}
        onCreated={(run) => {
          onRefresh();
          onOpenRun(run.id);
        }}
        onToast={onToast}
      />
    </div>
  );
};

const NewPayRunModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onCreated: (run: PayRun) => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ open, onClose, onCreated, onToast }) => {
  const now = new Date();
  const [tab, setTab] = useState<"automated" | "manual" | "import">("automated");
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [payDate, setPayDate] = useState("");
  const [headcount, setHeadcount] = useState("5");
  const [gross, setGross] = useState("");
  const [epfEe, setEpfEe] = useState("");
  const [epfEr, setEpfEr] = useState("");
  const [socsoEe, setSocsoEe] = useState("");
  const [socsoEr, setSocsoEr] = useState("");
  const [eisEe, setEisEe] = useState("");
  const [eisEr, setEisEr] = useState("");
  const [pcb, setPcb] = useState("");
  const [note, setNote] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      let created: PayRun;
      if (tab === "automated") {
        created = await api<PayRun>("/api/payroll/runs", {
          method: "POST",
          body: JSON.stringify({ year, month, pay_date: payDate || undefined }),
        });
      } else if (tab === "manual") {
        created = await api<PayRun>("/api/payroll/runs/manual", {
          method: "POST",
          body: JSON.stringify({
            year,
            month,
            headcount: Number(headcount) || 1,
            gross: Number(gross) || 0,
            epf_employee: Number(epfEe) || 0,
            epf_employer: Number(epfEr) || 0,
            socso_employee: Number(socsoEe) || 0,
            socso_employer: Number(socsoEr) || 0,
            eis_employee: Number(eisEe) || 0,
            eis_employer: Number(eisEr) || 0,
            pcb: Number(pcb) || 0,
            note: note.trim(),
          }),
        });
      } else {
        if (!csvFile) {
          onToast("Please select a CSV file to import.", true);
          setBusy(false);
          return;
        }
        const csvText = await csvFile.text();
        created = await api<PayRun>("/api/payroll/runs/import", {
          method: "POST",
          body: JSON.stringify({ year, month, csv: csvText }),
        });
      }
      onToast(`Created ${created.label} pay run.`);
      onClose();
      onCreated(created);
    } catch (e: any) {
      onToast(e?.message || "Failed to create pay run.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        wide
        title="New Monthly Pay Run"
        confirmLabel={
          tab === "automated"
            ? "Generate Automated Run"
            : tab === "manual"
            ? "Save Manual Run"
            : "Import & Create Run"
        }
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-subtabs">
          <button
            type="button"
            className={tab === "automated" ? "on" : undefined}
            onClick={() => setTab("automated")}
          >
            Automated (Malaysian Engine)
          </button>
          <button
            type="button"
            className={tab === "manual" ? "on" : undefined}
            onClick={() => setTab("manual")}
          >
            Manual Totals
          </button>
          <button
            type="button"
            className={tab === "import" ? "on" : undefined}
            onClick={() => setTab("import")}
          >
            Import CSV
          </button>
        </div>

        <div className="pr-form">
          <div className="pr-grid2">
            <label>
              <span>Month</span>
              <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTH_NAMES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Year</span>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
              />
            </label>
          </div>

          {tab === "automated" && (
            <>
              <label>
                <span>Pay Date (optional, defaults to company pay day)</span>
                <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </label>
              <p className="pr-muted" style={{ margin: 0 }}>
                Automatically computes KWSP (EPF), PERKESO (SOCSO & EIS), LHDN (PCB), and approved
                unpaid leave deductions for all active employees.
              </p>
            </>
          )}

          {tab === "manual" && (
            <div className="pr-grid2">
              <label>
                <span>Total Gross Pay (RM)</span>
                <input type="number" step="0.01" value={gross} onChange={(e) => setGross(e.target.value)} />
              </label>
              <label>
                <span>Headcount</span>
                <input type="number" value={headcount} onChange={(e) => setHeadcount(e.target.value)} />
              </label>
              <label>
                <span>EPF Employee (RM)</span>
                <input type="number" step="0.01" value={epfEe} onChange={(e) => setEpfEe(e.target.value)} />
              </label>
              <label>
                <span>EPF Employer (RM)</span>
                <input type="number" step="0.01" value={epfEr} onChange={(e) => setEpfEr(e.target.value)} />
              </label>
              <label>
                <span>SOCSO Employee (RM)</span>
                <input type="number" step="0.01" value={socsoEe} onChange={(e) => setSocsoEe(e.target.value)} />
              </label>
              <label>
                <span>SOCSO Employer (RM)</span>
                <input type="number" step="0.01" value={socsoEr} onChange={(e) => setSocsoEr(e.target.value)} />
              </label>
              <label>
                <span>EIS Employee (RM)</span>
                <input type="number" step="0.01" value={eisEe} onChange={(e) => setEisEe(e.target.value)} />
              </label>
              <label>
                <span>EIS Employer (RM)</span>
                <input type="number" step="0.01" value={eisEr} onChange={(e) => setEisEr(e.target.value)} />
              </label>
              <label>
                <span>LHDN PCB (RM)</span>
                <input type="number" step="0.01" value={pcb} onChange={(e) => setPcb(e.target.value)} />
              </label>
              <label>
                <span>Note</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional memo" />
              </label>
            </div>
          )}

          {tab === "import" && (
            <>
              <label className="pr-file">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                />
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <Upload size={16} />
                  {csvFile ? csvFile.name : "Choose payroll CSV file…"}
                </span>
              </label>
              <div>
                <button
                  type="button"
                  className="pr-link"
                  style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}
                  onClick={() =>
                    downloadFile("/api/payroll/import-template", "kira-payroll-template.csv").catch(
                      (e) => onToast(e?.message || "Download failed.", true)
                    )
                  }
                >
                  <Download size={14} /> Download CSV template
                </button>
              </div>
            </>
          )}
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

/* ============================================================================
 * 2. EMPLOYEES LIST, ADD/EDIT MODAL & EMPLOYEE DETAIL PAGE
 * ============================================================================ */
const EmployeesSection: React.FC<{
  employees: Employee[];
  banks: { code: string; name: string }[];
  onOpenEmployee: (id: number) => void;
  onChanged: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ employees, banks, onOpenEmployee, onChanged, onToast }) => {
  const [query, setQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [modalEmp, setModalEmp] = useState<Employee | "new" | null>(null);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return employees.filter((e) => {
      if (!showInactive && !e.active) return false;
      if (
        q &&
        !e.name.toLowerCase().includes(q) &&
        !(e.position || "").toLowerCase().includes(q) &&
        !(e.email || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [employees, query, showInactive]);

  return (
    <div className="pr-section">
      <div className="pr-board-toolbar">
        <div className="pr-search-wrap">
          <Search size={15} />
          <input
            placeholder="Search employee name or role…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="pr-search-clear" onClick={() => setQuery("")}>
              <X size={13} />
            </button>
          )}
        </div>
        <button
          type="button"
          className={`pr-filter-chip ${showInactive ? "on" : ""}`}
          onClick={() => setShowInactive((v) => !v)}
        >
          Show Former Staff
        </button>
        <div className="pr-board-toolbar-right">
          <button type="button" className="pr-primary-pill" onClick={() => setModalEmp("new")}>
            <Plus size={16} /> Add Employee
          </button>
        </div>
      </div>

      <div className="pr-table-card">
        <table className="pr-table">
          <thead>
            <tr>
              <th>Employee</th>
              <th className="num">Monthly Pay</th>
              <th>Statutory Schemes</th>
              <th>Payment</th>
              <th className="pr-chev-col" />
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr
                key={e.id}
                className={`click ${e.active ? "" : "faded"}`}
                onClick={() => onOpenEmployee(e.id)}
              >
                <td>
                  <div className="pr-person-cell">
                    <span className="pr-avatar" style={{ background: avatarColor(e.name) }}>
                      {(e.name || "?")[0].toUpperCase()}
                    </span>
                    <div className="pr-person-text">
                      <b>{e.name}</b>
                      <small>
                        {e.position || "Staff"} {!e.active ? "· Inactive" : ""}
                      </small>
                    </div>
                  </div>
                </td>
                <td className="num">
                  <span className="pr-num-strong">{rm(e.basic_salary)}</span>
                  {e.fixed_allowance > 0 && <small>+ {rm(e.fixed_allowance)} allowance</small>}
                </td>
                <td>
                  <div className="pr-scheme-pills">
                    <span className="pr-chip-soft compulsory">
                      {e.schemes?.epf === "none"
                        ? "EPF Exempt"
                        : e.schemes?.epf === "foreign"
                        ? "EPF 2% (Foreign)"
                        : e.schemes?.epf === "senior"
                        ? "EPF 4% (60+)"
                        : e.schemes?.epf === "senior_pr"
                        ? "EPF Senior PR"
                        : `EPF ${e.epf_employee_rate || "11"}%`}
                    </span>
                    <span className="pr-chip-soft">
                      {e.schemes?.socso === 1
                        ? "SOCSO Cat 1"
                        : e.schemes?.socso === 2
                        ? "SOCSO Cat 2"
                        : e.schemes?.socso === null
                        ? "SOCSO Exempt"
                        : e.socso_category && e.socso_category !== "auto"
                        ? `SOCSO Cat ${e.socso_category}`
                        : "SOCSO Auto"}
                    </span>
                    {e.schemes?.eis !== false && e.eis_covered !== "no" && (
                      <span className="pr-chip-soft">EIS</span>
                    )}
                  </div>
                </td>
                <td>
                  <span className="pr-method-text">
                    {e.payment_method === "bank" ? e.bank_name || "Bank Transfer" : e.payment_method}
                  </span>
                  {e.payment_method === "bank" && e.account_last4 ? (
                    <small>•••• {e.account_last4}</small>
                  ) : e.payment_method === "bank" ? (
                    <small className="pr-missing">Missing bank account</small>
                  ) : null}
                </td>
                <td className="pr-chev-col">
                  <ChevronRight size={16} className="pr-row-chev" />
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", padding: 36, color: "#5b6d99" }}>
                  No matching employees found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <EmployeeModal
        open={modalEmp !== null}
        employee={modalEmp === "new" ? null : modalEmp}
        banks={banks}
        onClose={() => setModalEmp(null)}
        onSaved={() => {
          setModalEmp(null);
          onChanged();
        }}
        onToast={onToast}
      />
    </div>
  );
};

const EmployeeModal: React.FC<{
  open: boolean;
  employee: Employee | null;
  banks: { code: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ open, employee, banks, onClose, onSaved, onToast }) => {
  const [sub, setSub] = useState<"person" | "pay" | "tax">("person");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<any>({});
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setSub("person");
    setForm(
      employee
        ? {
            ...employee,
            account_number: employee.account_last4 || "",
            epf_employee_rate: employee.epf_employee_rate ?? "",
            socso_category: employee.socso_category || "auto",
            eis_covered: employee.eis_covered || "auto",
            tax_category: Number(employee.tax_category) || 1,
          }
        : {
            name: "",
            email: "",
            position: "",
            gender: "female",
            nationality: "citizen",
            ic_number: "",
            passport_number: "",
            birth_date: "",
            join_date: localTodayIso(),
            active: true,
            basic_salary: 4000,
            fixed_allowance: 0,
            payment_method: "bank",
            bank_code: banks[0]?.code || "MBB",
            account_number: "",
            epf_number: "",
            epf_employee_rate: "",
            socso_number: "",
            socso_category: "auto",
            eis_covered: "auto",
            tax_number: "",
            tax_category: 1,
            children: 0,
            zakat: 0,
            tax_resident: true,
          }
    );
  }, [open, employee, banks]);

  const setField = (k: string, v: any) => setForm((prev: any) => ({ ...prev, [k]: v }));

  const onIcChange = (val: string) => {
    const parsed = parseMyKad(val);
    setForm((prev: any) => ({
      ...prev,
      ic_number: val,
      ...(parsed.gender ? { gender: parsed.gender } : {}),
      ...(parsed.birth_date && !prev.birth_date ? { birth_date: parsed.birth_date } : {}),
    }));
  };

  const save = async () => {
    if (!form.name?.trim()) {
      onToast("Employee name is required.", true);
      return;
    }
    setBusy(true);
    try {
      if (employee) {
        await api(`/api/payroll/employees/${employee.id}`, {
          method: "PUT",
          body: JSON.stringify(form),
        });
        onToast(`Updated ${form.name}.`);
      } else {
        await api("/api/payroll/employees", {
          method: "POST",
          body: JSON.stringify(form),
        });
        onToast(`Added ${form.name}.`);
      }
      onSaved();
    } catch (e: any) {
      onToast(e?.message || "Failed to save employee.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        wide
        title={employee ? `Edit ${employee.name}` : "Add Employee"}
        confirmLabel={employee ? "Save Changes" : "Add Employee"}
        loading={busy}
        onCancel={onClose}
        onConfirm={save}
      >
        <div className="pr-subtabs">
          <button type="button" className={sub === "person" ? "on" : undefined} onClick={() => setSub("person")}>
            Person
          </button>
          <button type="button" className={sub === "pay" ? "on" : undefined} onClick={() => setSub("pay")}>
            Pay & Bank
          </button>
          <button type="button" className={sub === "tax" ? "on" : undefined} onClick={() => setSub("tax")}>
            Tax & Statutory
          </button>
        </div>

        <div className="pr-form pr-grid2">
          {sub === "person" && (
            <>
              <label>
                <span>Full Name *</span>
                <input value={form.name || ""} onChange={(e) => setField("name", e.target.value)} />
              </label>
              <label>
                <span>Position / Job Title</span>
                <input value={form.position || ""} onChange={(e) => setField("position", e.target.value)} />
              </label>
              <label>
                <span>Work Email</span>
                <input type="email" value={form.email || ""} onChange={(e) => setField("email", e.target.value)} />
              </label>
              <label>
                <span>MyKad (IC) Number</span>
                <input
                  placeholder="e.g. 950412-01-5218"
                  value={form.ic_number || ""}
                  onChange={(e) => onIcChange(e.target.value)}
                />
              </label>
              <label>
                <span>Gender</span>
                <div className="em-gender-seg">
                  <button
                    type="button"
                    className={form.gender === "female" ? "on" : undefined}
                    onClick={() => setField("gender", "female")}
                  >
                    Female
                  </button>
                  <button
                    type="button"
                    className={form.gender === "male" ? "on" : undefined}
                    onClick={() => setField("gender", "male")}
                  >
                    Male
                  </button>
                </div>
              </label>
              <label>
                <span>Date of Birth</span>
                <input type="date" value={form.birth_date || ""} onChange={(e) => setField("birth_date", e.target.value)} />
              </label>
              <label>
                <span>Join Date</span>
                <input type="date" value={form.join_date || ""} onChange={(e) => setField("join_date", e.target.value)} />
              </label>
              <label>
                <span>Nationality</span>
                <select
                  value={form.nationality || "citizen"}
                  onChange={(e) => setField("nationality", e.target.value)}
                >
                  <option value="citizen">Malaysian Citizen</option>
                  <option value="pr">Permanent Resident</option>
                  <option value="foreign">Foreign Worker</option>
                </select>
              </label>
              <label className="span2 pr-check-label">
                <KiraCheckbox checked={Boolean(form.active)} onChange={(v) => setField("active", v)} />
                <span>Active employee (included in automated monthly pay runs)</span>
              </label>
            </>
          )}

          {sub === "pay" && (
            <>
              <label>
                <span>Basic Monthly Salary (RM)</span>
                <input
                  type="number"
                  step="0.01"
                  value={form.basic_salary ?? 0}
                  onChange={(e) => setField("basic_salary", Number(e.target.value) || 0)}
                />
              </label>
              <label>
                <span>Fixed Monthly Allowance (RM)</span>
                <input
                  type="number"
                  step="0.01"
                  value={form.fixed_allowance ?? 0}
                  onChange={(e) => setField("fixed_allowance", Number(e.target.value) || 0)}
                />
              </label>
              <label>
                <span>Payment Method</span>
                <select
                  value={form.payment_method || "bank"}
                  onChange={(e) => setField("payment_method", e.target.value)}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Bank</span>
                <select value={form.bank_code || ""} onChange={(e) => setField("bank_code", e.target.value)}>
                  <option value="">Select bank…</option>
                  {banks.map((b) => (
                    <option key={b.code} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="span2">
                <span>Bank Account Number (only last 4 digits stored)</span>
                <input
                  placeholder="e.g. 164012344821"
                  value={form.account_number || ""}
                  onChange={(e) => setField("account_number", e.target.value)}
                />
              </label>
            </>
          )}

          {sub === "tax" && (
            <>
              <label>
                <span>KWSP (EPF) Number</span>
                <input value={form.epf_number || ""} onChange={(e) => setField("epf_number", e.target.value)} />
              </label>
              <label>
                <span>EPF Employee Rate</span>
                <select
                  value={String(form.epf_employee_rate ?? "")}
                  onChange={(e) => setField("epf_employee_rate", e.target.value)}
                >
                  <option value="">Auto (Statutory Default)</option>
                  <option value="11">11% (Standard)</option>
                  <option value="9">9%</option>
                  <option value="5.5">5.5% (Age 60+)</option>
                  <option value="0">0% (Exempt)</option>
                </select>
              </label>
              <label>
                <span>PERKESO (SOCSO) Number</span>
                <input value={form.socso_number || ""} onChange={(e) => setField("socso_number", e.target.value)} />
              </label>
              <label>
                <span>SOCSO Category</span>
                <select
                  value={String(form.socso_category || "auto")}
                  onChange={(e) => setField("socso_category", e.target.value)}
                >
                  <option value="auto">Auto (Based on Age &amp; Nationality)</option>
                  <option value="1">Category 1 (Under 60 — Employment Injury + Invalidity)</option>
                  <option value="2">Category 2 (60+ / Foreign — Employment Injury Only)</option>
                </select>
              </label>
              <label>
                <span>LHDN Income Tax Number (TIN)</span>
                <input value={form.tax_number || ""} onChange={(e) => setField("tax_number", e.target.value)} />
              </label>
              <label>
                <span>PCB Tax Category</span>
                <select
                  value={String(form.tax_category ?? 1)}
                  onChange={(e) => setField("tax_category", Number(e.target.value) || 1)}
                >
                  <option value="1">Category 1 — Single</option>
                  <option value="2">Category 2 — Married (Spouse Not Working)</option>
                  <option value="3">Category 3 — Married (Spouse Working)</option>
                </select>
              </label>
              <label>
                <span>Qualifying Children</span>
                <input
                  type="number"
                  min={0}
                  value={form.children ?? 0}
                  onChange={(e) => setField("children", Number(e.target.value) || 0)}
                />
              </label>
              <label>
                <span>Monthly Zakat Deduction (RM)</span>
                <input
                  type="number"
                  step="0.01"
                  value={form.zakat ?? 0}
                  onChange={(e) => setField("zakat", Number(e.target.value) || 0)}
                />
              </label>
              <label className="span2">
                <span>PERKESO EIS (Employment Insurance System)</span>
                <select
                  value={String(form.eis_covered || "auto")}
                  onChange={(e) => setField("eis_covered", e.target.value)}
                >
                  <option value="auto">Auto (Malaysian Citizens &amp; PRs aged 18–60)</option>
                  <option value="yes">Covered</option>
                  <option value="no">Exempt</option>
                </select>
              </label>
            </>
          )}
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

const EmployeeDetailSection: React.FC<{
  empId: number;
  banks: { code: string; name: string }[];
  onBack: () => void;
  onOpenRun: (runId: number) => void;
  onChanged: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ empId, banks, onBack, onOpenRun, onChanged, onToast }) => {
  const [year, setYear] = useState(new Date().getFullYear());
  const [detail, setDetail] = useState<any>(null);
  const [editOpen, setEditOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<any>(`/api/payroll/employees/${empId}/details?year=${year}`);
      setDetail(d);
    } catch (e: any) {
      onToast(e?.message || "Failed to load employee profile.", true);
    }
  }, [empId, year, onToast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!detail) return <div className="pr-loading">Loading employee profile…</div>;
  const emp: Employee = detail.employee;
  const totals = detail.totals || {};
  const slips: any[] = detail.payslips || [];
  const leaveList: any[] = detail.leave || [];

  const monthlyNet = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const hit = slips.find((s) => s.year === year && s.month === m);
    return { label: MONTH_SHORT[idx], net: hit ? Number(hit.net || 0) : 0 };
  });
  const maxNet = Math.max(1, ...monthlyNet.map((x) => x.net));

  return (
    <div className="ep-page">
      <div className="ep-top">
        <button type="button" className="ep-back" onClick={onBack}>
          <ArrowLeft size={15} /> All Employees
        </button>
        <select className="ep-year" value={year} onChange={(e) => setYear(Number(e.target.value))}>
          {Array.from(new Set([...(detail.years || []), year])).sort((a, b) => b - a).map((y: number) => (
            <option key={y} value={y}>
              {y} EA Summary
            </option>
          ))}
        </select>
      </div>

      <div className="ep-card ep-head">
        <div
          className="ep-band"
          style={{ ["--ep-band" as any]: avatarColor(emp.name) }}
        >
          <span className="ep-avatar">{(emp.name || "?")[0].toUpperCase()}</span>
          <div className="ep-who">
            <h1>{emp.name}</h1>
            <span>
              {emp.position || "Employee"} · Joined {fmtDate(emp.join_date)}
            </span>
          </div>
          <span className={`ep-status ${emp.active ? "" : "left"}`}>
            {emp.active ? "Active" : "Former"}
          </span>
          <button type="button" className="ep-edit" onClick={() => setEditOpen(true)}>
            <Edit3 size={14} /> Edit
          </button>
        </div>

        {/* Monthly Net Pay SVG Chart */}
        <div className="ep-chart">
          <div className="ep-card-head">
            <h2>{year} Monthly Net Pay</h2>
            <small>{detail.months_counted || 0} approved/paid months</small>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(12, 1fr)", gap: 8, alignItems: "end", height: 110 }}>
            {monthlyNet.map((m) => (
              <div key={m.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <div
                  title={`${m.label} ${year}: ${rm(m.net)}`}
                  style={{
                    width: "100%",
                    maxWidth: 28,
                    height: Math.max(4, Math.round((m.net / maxNet) * 78)),
                    borderRadius: 6,
                    background: m.net > 0 ? "#3b5ba5" : "#e6ebf4",
                  }}
                />
                <span style={{ fontSize: 11, color: "#5b6d99" }}>{m.label}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* YTD EA Summary Tiles */}
      <div className="ep-card">
        <div className="ep-card-head">
          <h2>YTD Form EA Summary ({year})</h2>
          <small>Approved & paid runs only</small>
        </div>
        <div className="ep-tiles">
          <div className="ep-tile">
            <span>YTD Gross Pay</span>
            <b>{rm(totals.gross)}</b>
          </div>
          <div className="ep-tile">
            <span>YTD Net Pay</span>
            <b>{rm(totals.net)}</b>
          </div>
          <div className="ep-tile">
            <span>KWSP (EPF)</span>
            <b>{rm(totals.epf_employee)}</b>
            <small>Employer: {rm(totals.epf_employer)}</small>
          </div>
          <div className="ep-tile">
            <span>PERKESO (SOCSO)</span>
            <b>{rm(totals.socso_employee)}</b>
            <small>Employer: {rm(totals.socso_employer)}</small>
          </div>
          <div className="ep-tile">
            <span>PERKESO (EIS)</span>
            <b>{rm(totals.eis_employee)}</b>
            <small>Employer: {rm(totals.eis_employer)}</small>
          </div>
          <div className="ep-tile">
            <span>LHDN PCB (MTD)</span>
            <b>{rm(totals.pcb)}</b>
            <small>Zakat: {rm(totals.zakat)}</small>
          </div>
        </div>
      </div>

      {/* Payslips Table */}
      <div className="ep-card">
        <div className="ep-card-head">
          <h2>Payslip History</h2>
          <small>{slips.length} records</small>
        </div>
        {slips.length === 0 ? (
          <p className="ep-empty">No payslips recorded yet.</p>
        ) : (
          <table className="pr-table ep-table">
            <thead>
              <tr>
                <th>Period</th>
                <th>Status</th>
                <th className="num">Gross</th>
                <th className="num">EPF (EE)</th>
                <th className="num">PCB</th>
                <th className="num">Net Pay</th>
              </tr>
            </thead>
            <tbody>
              {slips.map((s) => (
                <tr key={s.id} className="click" onClick={() => onOpenRun(s.run_id)}>
                  <td>
                    <b>{fmtMonthShort(s.year, s.month)}</b>
                  </td>
                  <td>
                    <StatusPill status={s.run_status} />
                  </td>
                  <td className="num">{rm(s.gross)}</td>
                  <td className="num">{rm(s.epf_employee)}</td>
                  <td className="num">{rm(s.pcb)}</td>
                  <td className="num">
                    <b>{rm(s.net)}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Split: Leave Balances + Personal Details */}
      <div className="ep-split">
        <div className="ep-card">
          <div className="ep-card-head">
            <h2>{year} Leave Balances</h2>
            <small>Employment Act 1955</small>
          </div>
          <ul className="ep-list">
            {leaveList.map((lv) => (
              <li key={lv.type_id}>
                <div>
                  <span>{lv.name}</span>
                  <small>
                    Taken: {lv.taken}d · Pending: {lv.pending}d
                  </small>
                </div>
                <b>{lv.unlimited ? "Unlimited" : `${lv.left} / ${lv.entitled}d`}</b>
              </li>
            ))}
          </ul>
        </div>

        <div className="ep-card">
          <div className="ep-card-head">
            <h2>Personal & Statutory IDs</h2>
          </div>
          <dl className="ep-details">
            <dt>Email</dt>
            <dd>{emp.email || "—"}</dd>
            <dt>MyKad / IC</dt>
            <dd>{emp.ic_number || emp.passport_number || "—"}</dd>
            <dt>Base Salary</dt>
            <dd>
              {rm(emp.basic_salary)}
              {emp.fixed_allowance > 0 ? ` + ${rm(emp.fixed_allowance)} allowance` : ""}
            </dd>
            <dt>Bank</dt>
            <dd>{emp.bank_name ? `${emp.bank_name} (•••• ${emp.account_last4 || "—"})` : emp.payment_method}</dd>
            <dt>EPF No.</dt>
            <dd>{emp.epf_number || "—"}</dd>
            <dt>SOCSO No.</dt>
            <dd>{emp.socso_number || "—"}</dd>
            <dt>LHDN TIN</dt>
            <dd>{emp.tax_number || "—"}</dd>
          </dl>
        </div>
      </div>

      <EmployeeModal
        open={editOpen}
        employee={emp}
        banks={banks}
        onClose={() => setEditOpen(false)}
        onSaved={() => {
          setEditOpen(false);
          load();
          onChanged();
        }}
        onToast={onToast}
      />
    </div>
  );
};

/* ============================================================================
 * 3. LEAVE SECTION (5 SUBTABS: REQUESTS, BALANCES, TYPES, HOLIDAYS, SETTINGS)
 * ============================================================================ */
const LeaveSection: React.FC<{
  data: any;
  year: number;
  onChangeYear: (y: number) => void;
  onRefresh: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ data, year, onChangeYear, onRefresh, onToast }) => {
  const [sub, setSub] = useState<"requests" | "balances" | "types" | "holidays" | "settings">("requests");
  const [reqFilter, setReqFilter] = useState<"all" | "pending" | "approved" | "rejected" | "cancelled">("all");
  const [applyOpen, setApplyOpen] = useState(false);
  const [adjTarget, setAdjTarget] = useState<{ emp: any; bal: any } | null>(null);
  const [typeModal, setTypeModal] = useState<any | "new" | null>(null);
  const [newHolDay, setNewHolDay] = useState(`${year}-01-01`);
  const [newHolName, setNewHolName] = useState("");
  const [actingId, setActingId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectNote, setRejectNote] = useState("");

  useEffect(() => {
    setNewHolDay(`${year}-01-01`);
  }, [year]);

  const activeLeaveTypes = useMemo(
    () => (data?.types || []).filter((t: any) => t.active),
    [data?.types]
  );

  if (!data) return <div className="pr-loading">Loading leave workspace…</div>;

  const actRequest = async (id: number, action: "approve" | "reject" | "cancel", note = "") => {
    if (actingId !== null) return;
    setActingId(id);
    try {
      await api(`/api/leave/requests/${id}/${action}`, {
        method: "POST",
        body: JSON.stringify(note.trim() ? { note: note.trim() } : {}),
      });
      onToast(`Leave request ${action}d.`);
      onRefresh();
    } catch (e: any) {
      onToast(e?.message || "Action failed.", true);
    } finally {
      setActingId(null);
    }
  };

  const toggleHoliday = async (h: any) => {
    try {
      await api(`/api/leave/holidays/${h.id}`, {
        method: "PUT",
        body: JSON.stringify({ observed: !h.observed }),
      });
      onRefresh();
    } catch (e: any) {
      onToast(e?.message || "Failed to update holiday.", true);
    }
  };

  const addHoliday = async () => {
    if (!newHolName.trim() || !newHolDay) return;
    try {
      await api("/api/leave/holidays", {
        method: "POST",
        body: JSON.stringify({
          day: newHolDay,
          name: newHolName.trim(),
          state: data.settings?.holiday_state || "JHR",
          observed: true,
        }),
      });
      setNewHolName("");
      onToast("Public holiday added.");
      onRefresh();
    } catch (e: any) {
      onToast(e?.message || "Failed to add holiday.", true);
    }
  };

  const deleteHoliday = async (id: number) => {
    try {
      await api(`/api/leave/holidays/${id}`, { method: "DELETE" });
      onToast("Holiday removed.");
      onRefresh();
    } catch (e: any) {
      onToast(e?.message || "Failed to delete holiday.", true);
    }
  };

  const updateLeaveSettings = async (patch: Record<string, any>) => {
    try {
      await api("/api/leave/settings", { method: "PUT", body: JSON.stringify(patch) });
      onToast("Leave settings updated.");
      onRefresh();
    } catch (e: any) {
      onToast(e?.message || "Failed to save leave settings.", true);
    }
  };

  const stCode = data.settings?.holiday_state || "JHR";
  const holidays: any[] = (data.holidays && data.holidays[stCode]) || [];
  const restDays: number[] = data.settings?.rest_days || [5, 6];

  return (
    <div className="pr-section">
      <div className="pr-bar lv-top-bar">
        <div className="lv-year-group">
          <div className="lv-year-stepper">
            <button type="button" className="lv-year-btn" onClick={() => onChangeYear(year - 1)}>
              <ChevronLeft size={16} />
            </button>
            <span className="lv-year-val">
              <Calendar size={14} /> <b>{year}</b>
            </span>
            <button type="button" className="lv-year-btn" onClick={() => onChangeYear(year + 1)}>
              <ChevronRight size={16} />
            </button>
          </div>
          <span className="pr-muted">Employment Act 1955 · State: {stCode}</span>
        </div>
        <button type="button" className="pr-primary-pill" onClick={() => setApplyOpen(true)}>
          <Plus size={16} /> Apply Leave
        </button>
      </div>

      <div className="lv-subtabs">
        {(
          [
            ["requests", "Requests"],
            ["balances", "Balances"],
            ["types", "Leave Types"],
            ["holidays", "Public Holidays"],
            ["settings", "Settings"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={sub === k ? "on" : undefined}
            onClick={() => setSub(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Subtab 1: Requests */}
      {sub === "requests" && (() => {
        const allReqs: any[] = data.requests || [];
        const shownReqs =
          reqFilter === "all" ? allReqs : allReqs.filter((r) => r.status === reqFilter);
        return (
          <div>
            <div className="pr-board-toolbar" style={{ marginBottom: 12 }}>
              {([
                ["all", "All"],
                ["pending", "Pending"],
                ["approved", "Approved"],
                ["rejected", "Rejected"],
                ["cancelled", "Cancelled"],
              ] as const).map(([key, label]) => {
                const cnt =
                  key === "all" ? allReqs.length : allReqs.filter((r) => r.status === key).length;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`pr-filter-chip ${reqFilter === key ? "on" : ""}`}
                    onClick={() => setReqFilter(key)}
                  >
                    {label} ({cnt})
                  </button>
                );
              })}
            </div>
            <div className="pr-table-card">
              <table className="pr-table lv-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Leave Type</th>
                    <th>Dates</th>
                    <th className="num">Days</th>
                    <th>Status</th>
                    <th className="lv-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shownReqs.map((r: any) => (
                    <tr key={r.id}>
                      <td>
                        <b>{r.employee}</b>
                        {r.reason && <small className="lv-reason">“{r.reason}”</small>}
                        {r.mc_filename && (
                          <small className="lv-reason">
                            <button
                              type="button"
                              onClick={() =>
                                downloadFile(`/api/leave/requests/${r.id}/mc`, r.mc_filename).catch(
                                  (e) => onToast(e?.message || "Failed to download MC.", true)
                                )
                              }
                              style={{
                                background: "none",
                                border: "none",
                                padding: 0,
                                cursor: "pointer",
                                color: "#2563eb",
                                textDecoration: "underline",
                                font: "inherit",
                              }}
                            >
                              MC: {r.mc_filename}
                            </button>
                          </small>
                        )}
                        {r.decision_note && (
                          <small className="lv-reason" style={{ color: "#c93b4b" }}>
                            Note: {r.decision_note}
                          </small>
                        )}
                      </td>
                      <td>
                        {r.type}
                        {!r.paid && (
                          <small style={{ color: "#a5660c" }}>Unpaid (deducts payroll)</small>
                        )}
                      </td>
                      <td>
                        {fmtDate(r.start_date)}
                        {r.end_date && r.end_date !== r.start_date
                          ? ` – ${fmtDate(r.end_date)}`
                          : ""}
                        {r.half ? ` (${r.half.toUpperCase()})` : ""}
                      </td>
                      <td className="num">
                        <b>{r.days}d</b>
                      </td>
                      <td>
                        <StatusPill status={r.status} />
                      </td>
                      <td className="lv-actions">
                        {r.status === "pending" && (
                          <>
                            <KiraButton
                              variant="primary"
                              size="small"
                              disabled={actingId === r.id}
                              onClick={() => actRequest(r.id, "approve")}
                            >
                              Approve
                            </KiraButton>
                            <KiraButton
                              variant="secondary-dark"
                              size="small"
                              disabled={actingId === r.id}
                              onClick={() => {
                                setRejectTarget(r);
                                setRejectNote("");
                              }}
                            >
                              Reject
                            </KiraButton>
                          </>
                        )}
                        {r.status === "approved" && (
                          <button
                            type="button"
                            className="pr-link"
                            disabled={actingId === r.id}
                            style={{ fontSize: 12, color: "#c93b4b" }}
                            onClick={() => actRequest(r.id, "cancel")}
                          >
                            Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {shownReqs.length === 0 && (
                    <tr>
                      <td colSpan={6} style={{ textAlign: "center", padding: 36, color: "#5b6d99" }}>
                        No {reqFilter === "all" ? "" : `${reqFilter} `}leave requests for {year}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Subtab 2: Balances */}
      {sub === "balances" && (
        <div className="pr-table-card">
          <table className="pr-table">
            <thead>
              <tr>
                <th>Employee</th>
                {(data.types || [])
                  .filter((t: any) => t.active && !t.unlimited)
                  .slice(0, 5)
                  .map((t: any) => (
                    <th key={t.id} className="lv-bal-col">
                      {t.name}
                    </th>
                  ))}
              </tr>
            </thead>
            <tbody>
              {(data.employees || []).map((emp: any) => {
                const balMap = new Map<number, any>(
                  (emp.balances || []).map((b: any) => [b.type_id, b])
                );
                return (
                  <tr key={emp.id}>
                    <td>
                      <div className="pr-person-cell">
                        <span className="pr-avatar" style={{ background: avatarColor(emp.name) }}>
                          {(emp.name || "?")[0].toUpperCase()}
                        </span>
                        <div className="pr-person-text">
                          <b>{emp.name}</b>
                          <small>Joined {fmtDate(emp.join_date)}</small>
                        </div>
                      </div>
                    </td>
                    {(data.types || [])
                      .filter((t: any) => t.active && !t.unlimited)
                      .slice(0, 5)
                      .map((t: any) => {
                        const b = balMap.get(t.id);
                        return (
                          <td
                            key={t.id}
                            className="lv-bal-col lv-bal-cell"
                            onClick={() => b && setAdjTarget({ emp, bal: b })}
                            title={b ? "Click to adjust balance" : "Not eligible"}
                          >
                            {b ? (
                              <div className="lv-bal-stack">
                                <span className="lv-bal-left">{b.left}</span>
                                <small className="lv-bal-of">of {b.entitled}</small>
                              </div>
                            ) : (
                              <span className="lv-bal-na">—</span>
                            )}
                          </td>
                        );
                      })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="lv-table-foot">
            Click any balance cell to record carry-forward or manual leave day adjustments.
          </div>
        </div>
      )}

      {/* Subtab 3: Leave Types */}
      {sub === "types" && (
        <div>
          <div className="pr-board-toolbar" style={{ marginBottom: 12 }}>
            <span className="pr-muted">
              Click any leave type card to edit statutory entitlements, carry-forward, or proration.
            </span>
            <div className="pr-board-toolbar-right">
              <button type="button" className="pr-primary-pill" onClick={() => setTypeModal("new")}>
                <Plus size={15} /> Add Leave Type
              </button>
            </div>
          </div>
          <div className="lv-types">
            {(data.types || []).map((t: any) => {
              const tiers = t.entitlement || [0, 0, 0];
              const Icon =
                t.code === "sick" || t.code === "hospitalisation"
                  ? HeartPulse
                  : t.code === "annual"
                  ? Palmtree
                  : Briefcase;
              return (
                <div
                  key={t.id}
                  className={`lv-type click ${t.active ? "" : "faded"}`}
                  onClick={() => setTypeModal(t)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setTypeModal(t);
                  }}
                >
                  <div className="lv-type-head">
                    <span className="lv-type-icon" style={{ background: avatarColor(t.name) }}>
                      <Icon size={20} />
                    </span>
                    <div>
                      <b>{t.name}</b>
                      <div className="lv-type-tags">
                        <span className={t.paid ? "" : "warn"}>{t.paid ? "Paid" : "Unpaid"}</span>
                        <span>{t.unit === "calendar" ? "Calendar days" : "Working days"}</span>
                        {t.half_days && <span>Half-day OK</span>}
                        {!t.active && <span className="warn">Inactive</span>}
                      </div>
                    </div>
                  </div>
                  {t.unlimited ? (
                    <div className="lv-type-days">
                      <div className="lv-type-stat">
                        <strong>Unlimited</strong>
                        <small>Deducted from payroll if unpaid</small>
                      </div>
                    </div>
                  ) : (
                    <div className="lv-type-days">
                      <div className="lv-type-stat">
                        <strong>{tiers[0]}d</strong>
                        <small>&lt; 2 yrs</small>
                      </div>
                      <div className="lv-type-stat">
                        <strong>{tiers[1] ?? tiers[0]}d</strong>
                        <small>2–5 yrs</small>
                      </div>
                      <div className="lv-type-stat">
                        <strong>{tiers[2] ?? tiers[0]}d</strong>
                        <small>5+ yrs</small>
                      </div>
                    </div>
                  )}
                  <div className="lv-type-foot">
                    <span>
                      Carry forward: <b>{t.carry_forward_max || 0}d</b>
                    </span>
                    <span>
                      Prorate: <b>{t.prorate ? "Yes" : "No"}</b>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Subtab 4: Public Holidays */}
      {sub === "holidays" && (
        <div>
          <p className="lv-note pr-muted">
            Malaysian Employment Act 1955 s.60D requires at least {data.min_holidays || 11} gazetted
            public holidays per year (5 compulsory federal holidays + state holidays).
          </p>
          <div className="pr-table-card">
            <table className="pr-table lv-table">
              <thead>
                <tr>
                  <th className="lv-tick">Obs.</th>
                  <th>Date</th>
                  <th>Holiday Name</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {holidays.map((h: any) => (
                  <tr key={h.id} className={h.observed ? "" : "faded"}>
                    <td className="lv-tick">
                      <KiraCheckbox
                        checked={Boolean(h.observed)}
                        disabled={Boolean(h.compulsory)}
                        onChange={() => toggleHoliday(h)}
                      />
                    </td>
                    <td className="lv-day">{fmtDate(h.day)}</td>
                    <td>
                      <div className="lv-hol-name">
                        <b>{h.name}</b>
                        {h.compulsory && <span className="pr-chip-soft compulsory">Compulsory</span>}
                        {h.state && <span className="pr-chip-soft">{h.state}</span>}
                      </div>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {!h.compulsory && (
                        <button
                          type="button"
                          className="pr-x"
                          onClick={() => deleteHoliday(h.id)}
                          title="Delete holiday"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="lv-add">
            <input
              type="date"
              className="kdi"
              value={newHolDay}
              onChange={(e) => setNewHolDay(e.target.value)}
            />
            <input
              placeholder="Add company or replacement holiday…"
              value={newHolName}
              onChange={(e) => setNewHolName(e.target.value)}
            />
            <KiraButton variant="primary" onClick={addHoliday}>
              Add Holiday
            </KiraButton>
          </div>
        </div>
      )}

      {/* Subtab 5: Leave Settings */}
      {sub === "settings" && (
        <div className="lv-set">
          <div className="lv-set-card">
            <header>
              <span className="lv-set-icon">
                <Calendar size={18} />
              </span>
              <h3>Malaysian Workweek & Public Holiday Calendar</h3>
            </header>
            <div className="lv-set-row">
              <p>
                <b>State Holiday Calendar</b>
                Determines state-specific public holidays (e.g. Sultan's Birthday, Federal Territory Day).
              </p>
              <select
                value={stCode}
                onChange={(e) => updateLeaveSettings({ holiday_state: e.target.value })}
              >
                {MALAYSIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name} ({s.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="lv-set-row column">
              <p>
                <b>Weekly Rest Days</b>
                Selected days are excluded when counting working-day leave requests.
              </p>
              <div className="lv-daypick">
                {WEEKDAYS.map((d) => {
                  const on = restDays.includes(d.idx);
                  return (
                    <button
                      key={d.idx}
                      type="button"
                      className={on ? "on" : undefined}
                      onClick={() => {
                        const next = on
                          ? restDays.filter((x) => x !== d.idx)
                          : [...restDays, d.idx].sort();
                        updateLeaveSettings({ rest_days: next });
                      }}
                    >
                      {on && <Check size={14} />}
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="lv-set-row">
              <p>
                <b>Unpaid Leave Payroll Divisor (EA 1955 s.18A)</b>
                Controls how daily unpaid leave deduction is calculated from monthly wages.
              </p>
              <select
                value={data.settings?.unpaid_leave_divisor || "26"}
                onChange={(e) => updateLeaveSettings({ unpaid_leave_divisor: e.target.value })}
              >
                <option value="26">÷ 26 days (Employment Act 1955 Standard)</option>
                <option value="calendar">÷ Calendar days in month</option>
                <option value="working">÷ Working days in month</option>
              </select>
            </div>
            <div className="lv-set-row">
              <p>
                <b>Prorate Partial Joining Months</b>
                Pro-rate annual leave entitlement by exact calendar days in the employee's first
                year instead of completed months.
              </p>
              <button
                type="button"
                className={`lv-toggle ${data.settings?.prorate_part_months ? "on" : ""}`}
                onClick={() =>
                  updateLeaveSettings({
                    prorate_part_months: !data.settings?.prorate_part_months,
                  })
                }
                aria-pressed={Boolean(data.settings?.prorate_part_months)}
              />
            </div>
          </div>
        </div>
      )}

      {/* Apply Leave Modal */}
      <ApplyLeaveModal
        open={applyOpen}
        employees={data.employees || []}
        types={activeLeaveTypes}
        defaultEmpId={data.me?.employee_id || data.employees?.[0]?.id}
        onClose={() => setApplyOpen(false)}
        onCreated={() => {
          setApplyOpen(false);
          onRefresh();
        }}
        onToast={onToast}
      />

      {/* Balance Adjustment Modal */}
      <LeaveAdjustModal
        target={adjTarget}
        year={year}
        onClose={() => setAdjTarget(null)}
        onSaved={() => {
          setAdjTarget(null);
          onRefresh();
        }}
        onToast={onToast}
      />

      {/* Add / Edit Leave Type Modal */}
      <LeaveTypeModal
        open={typeModal !== null}
        leaveType={typeModal === "new" ? null : typeModal}
        onClose={() => setTypeModal(null)}
        onSaved={() => {
          setTypeModal(null);
          onRefresh();
        }}
        onToast={onToast}
      />

      {/* Reject Leave Modal */}
      <PayrollModalPortal>
        <AlertModal
          open={Boolean(rejectTarget)}
          title={`Reject Leave Request${rejectTarget?.employee ? ` — ${rejectTarget.employee}` : ""}`}
          confirmLabel="Reject Request"
          confirmVariant="error"
          loading={Boolean(rejectTarget && actingId === rejectTarget.id)}
          onCancel={() => {
            setRejectTarget(null);
            setRejectNote("");
          }}
          onConfirm={async () => {
            if (!rejectTarget) return;
            const id = rejectTarget.id;
            const note = rejectNote;
            setRejectTarget(null);
            setRejectNote("");
            await actRequest(id, "reject", note);
          }}
        >
          <div className="pr-form">
            <label>
              <span>Rejection Reason (optional)</span>
              <textarea
                rows={3}
                placeholder="Provide a brief note for the employee…"
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
              />
            </label>
          </div>
        </AlertModal>
      </PayrollModalPortal>
    </div>
  );
};

const ApplyLeaveModal: React.FC<{
  open: boolean;
  employees: any[];
  types: any[];
  defaultEmpId?: number;
  onClose: () => void;
  onCreated: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ open, employees, types, defaultEmpId, onClose, onCreated, onToast }) => {
  const today = localTodayIso();
  const [empId, setEmpId] = useState<number>(defaultEmpId || employees[0]?.id || 0);
  const [typeId, setTypeId] = useState<number>(types[0]?.id || 0);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [half, setHalf] = useState("");
  const [reason, setReason] = useState("");
  const [mcFile, setMcFile] = useState<{ name: string; base64: string } | null>(null);
  const [mcError, setMcError] = useState("");
  const [preview, setPreview] = useState<{
    days?: number;
    problem?: string;
    balance?: { left?: number; pending?: number };
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const wasOpenRef = useRef(false);
  const selectedType = types.find((t) => t.id === typeId);
  const needsMc =
    selectedType?.code === "sick" || selectedType?.code === "hospitalisation";

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!open) {
      setPreview(null);
      return;
    }
    if (!justOpened) return;
    setEmpId(defaultEmpId || employees[0]?.id || 0);
    setTypeId(types[0]?.id || 0);
    setStartDate(today);
    setEndDate(today);
    setHalf("");
    setReason("");
    setMcFile(null);
    setMcError("");
    setPreview(null);
  }, [open, defaultEmpId, employees, types, today]);

  useEffect(() => {
    if (!needsMc) {
      setMcFile(null);
      setMcError("");
    }
  }, [needsMc]);

  useEffect(() => {
    if (startDate !== endDate && half) {
      setHalf("");
    }
  }, [startDate, endDate, half]);

  const handleMcFile = (file: File | null) => {
    setMcError("");
    if (!file) {
      setMcFile(null);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMcFile(null);
      setMcError("Medical certificate must be 5 MB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      const b64 = comma >= 0 ? result.slice(comma + 1) : result;
      setMcFile({ name: file.name, base64: b64 });
    };
    reader.onerror = () => {
      setMcFile(null);
      setMcError("Could not read selected file.");
    };
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!open || !empId || !typeId || !startDate || !endDate) return;
    let cancelled = false;
    api<any>("/api/leave/preview", {
      method: "POST",
      body: JSON.stringify({
        employee_id: empId,
        type_id: typeId,
        start_date: startDate,
        end_date: endDate,
        half: startDate === endDate ? half : "",
      }),
    })
      .then((res) => {
        if (!cancelled) setPreview(res);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, empId, typeId, startDate, endDate, half]);

  const submit = async () => {
    if (needsMc && !mcFile) {
      onToast("Medical certificate (MC) attachment is required for sick leave.", true);
      return;
    }
    setBusy(true);
    try {
      const payload: Record<string, any> = {
        employee_id: empId,
        type_id: typeId,
        start_date: startDate,
        end_date: endDate,
        half: startDate === endDate ? half : "",
        reason: reason.trim(),
      };
      if (needsMc && mcFile) {
        payload.mc_filename = mcFile.name;
        payload.mc_content_base64 = mcFile.base64;
      }
      await api("/api/leave/requests", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      onToast("Leave request submitted.");
      onCreated();
    } catch (e: any) {
      onToast(e?.message || "Failed to submit leave request.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        title="Apply for Leave"
        confirmLabel={preview?.days != null ? `Submit (${preview.days}d)` : "Submit Request"}
        confirmDisabled={Boolean(preview?.problem) || (needsMc && !mcFile)}
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-form pr-grid2">
          <label>
            <span>Employee</span>
            <select value={empId} onChange={(e) => setEmpId(Number(e.target.value))}>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Leave Type</span>
            <select value={typeId} onChange={(e) => setTypeId(Number(e.target.value))}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Start Date</span>
            <input
              type="date"
              min={today}
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
              }}
            />
          </label>
          <label>
            <span>End Date</span>
            <input
              type="date"
              min={startDate || today}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
          {startDate === endDate && (
            <label className="span2">
              <span>Day Duration</span>
              <select value={half} onChange={(e) => setHalf(e.target.value)}>
                <option value="">Full Day</option>
                <option value="am">Half Day (AM)</option>
                <option value="pm">Half Day (PM)</option>
              </select>
            </label>
          )}
          <label className="span2">
            <span>Reason</span>
            <textarea
              rows={2}
              placeholder="Optional note…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          {needsMc && (
            <label className="span2">
              <span>Medical Certificate (MC) *</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                onChange={(e) => handleMcFile(e.target.files?.[0] ?? null)}
              />
              {mcFile ? (
                <small className="pr-muted" style={{ fontSize: 12 }}>
                  Attached: {mcFile.name}
                </small>
              ) : (
                <small className="pr-muted" style={{ fontSize: 12 }}>
                  Required for Sick / Hospitalisation Leave (PDF or image, max 5 MB).
                </small>
              )}
              {mcError && (
                <small style={{ color: "#c93b4b", fontSize: 12 }}>{mcError}</small>
              )}
            </label>
          )}
          {preview?.balance && !preview.problem && (
            <p className="span2 pr-muted" style={{ margin: 0, fontSize: 12.5 }}>
              Available balance: <b>{preview.balance.left ?? 0}d</b>
              {preview.balance.pending ? ` (${preview.balance.pending}d pending)` : ""}
            </p>
          )}
          {preview?.problem && <p className="span2 lv-problem">{preview.problem}</p>}
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

const LeaveAdjustModal: React.FC<{
  target: { emp: any; bal: any } | null;
  year: number;
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ target, year, onClose, onSaved, onToast }) => {
  const [days, setDays] = useState("1");
  const [note, setNote] = useState("Carry forward");
  const [history, setHistory] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) {
      setHistory([]);
      return;
    }
    setDays("1");
    setNote("Carry forward");
    api<any[]>(`/api/leave/employees/${target.emp.id}/adjustments?year=${year}`)
      .then((rows) => setHistory(rows || []))
      .catch(() => setHistory([]));
  }, [target, year]);

  if (!target) return null;

  const submit = async () => {
    setBusy(true);
    try {
      await api("/api/leave/adjustments", {
        method: "POST",
        body: JSON.stringify({
          employee_id: target.emp.id,
          type_id: target.bal.type_id,
          year,
          days: Number(days) || 0,
          note: note.trim(),
        }),
      });
      onToast("Leave balance adjusted.");
      onSaved();
    } catch (e: any) {
      onToast(e?.message || "Failed to adjust balance.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={Boolean(target)}
        title={`Adjust ${target.bal.name} — ${target.emp.name}`}
        confirmLabel="Save Adjustment"
        loading={busy}
        onCancel={onClose}
        onConfirm={submit}
      >
        <div className="pr-form">
          <p className="pr-muted" style={{ margin: 0 }}>
            Current balance: <b>{target.bal.left}d</b> remaining (entitled {target.bal.entitled}d,
            taken {target.bal.taken}d). Use positive numbers to add days or negative to deduct.
          </p>
          <div className="pr-grid2">
            <label>
              <span>Adjustment Days (+/-)</span>
              <input type="number" step="0.5" value={days} onChange={(e) => setDays(e.target.value)} />
            </label>
            <label>
              <span>Note / Reason</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
          </div>
          {history.length > 0 && (
            <div className="lv-adj-hist" style={{ marginTop: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#5b6d99", marginBottom: 6 }}>
                {year} Adjustment History
              </div>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
                {history.map((h) => (
                  <li
                    key={h.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 12.5,
                      padding: "5px 8px",
                      background: "#f5f7fb",
                      borderRadius: 6,
                    }}
                  >
                    <span>
                      <b>{h.type}</b> · {h.note || "Adjustment"}
                    </span>
                    <b style={{ color: Number(h.days) >= 0 ? "#1f7a4c" : "#c93b4b" }}>
                      {Number(h.days) >= 0 ? `+${h.days}` : h.days}d
                    </b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

const LeaveTypeModal: React.FC<{
  open: boolean;
  leaveType: any | null;
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ open, leaveType, onClose, onSaved, onToast }) => {
  const [name, setName] = useState("");
  const [paid, setPaid] = useState(true);
  const [unit, setUnit] = useState<"working" | "calendar">("working");
  const [unlimited, setUnlimited] = useState(false);
  const [t0, setT0] = useState("8");
  const [t1, setT1] = useState("12");
  const [t2, setT2] = useState("16");
  const [carryMax, setCarryMax] = useState("0");
  const [prorate, setProrate] = useState(true);
  const [halfDays, setHalfDays] = useState(true);
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (leaveType) {
      const tiers = leaveType.entitlement || [0, 0, 0];
      setName(leaveType.name || "");
      setPaid(Boolean(leaveType.paid));
      setUnit(leaveType.unit === "calendar" ? "calendar" : "working");
      setUnlimited(Boolean(leaveType.unlimited));
      setT0(String(tiers[0] ?? 0));
      setT1(String(tiers[1] ?? tiers[0] ?? 0));
      setT2(String(tiers[2] ?? tiers[0] ?? 0));
      setCarryMax(String(leaveType.carry_forward_max ?? 0));
      setProrate(Boolean(leaveType.prorate));
      setHalfDays(Boolean(leaveType.half_days));
      setActive(Boolean(leaveType.active));
    } else {
      setName("");
      setPaid(true);
      setUnit("working");
      setUnlimited(false);
      setT0("8");
      setT1("12");
      setT2("16");
      setCarryMax("0");
      setProrate(true);
      setHalfDays(true);
      setActive(true);
    }
  }, [open, leaveType]);

  const save = async () => {
    if (!name.trim()) {
      onToast("Leave type name is required.", true);
      return;
    }
    setBusy(true);
    const payload = {
      name: name.trim(),
      paid,
      unit,
      unlimited,
      entitlement: [Number(t0) || 0, Number(t1) || 0, Number(t2) || 0],
      carry_forward_max: Number(carryMax) || 0,
      prorate,
      half_days: halfDays,
      active,
    };
    try {
      if (leaveType) {
        await api(`/api/leave/types/${leaveType.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onToast(`Updated ${payload.name}.`);
      } else {
        await api("/api/leave/types", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onToast(`Added ${payload.name}.`);
      }
      onSaved();
    } catch (e: any) {
      onToast(e?.message || "Failed to save leave type.", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PayrollModalPortal>
      <AlertModal
        open={open}
        wide
        title={leaveType ? `Edit Leave Type — ${leaveType.name}` : "Add Leave Type"}
        confirmLabel={leaveType ? "Save Changes" : "Create Leave Type"}
        loading={busy}
        onCancel={onClose}
        onConfirm={save}
      >
        <div className="pr-form pr-grid2">
          <label className="span2">
            <span>Leave Type Name *</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Compassionate Leave"
            />
          </label>
          <label>
            <span>Day Counting Unit</span>
            <select value={unit} onChange={(e) => setUnit(e.target.value as "working" | "calendar")}>
              <option value="working">Working days (excludes rest &amp; public holidays)</option>
              <option value="calendar">Calendar days</option>
            </select>
          </label>
          <label>
            <span>Max Carry Forward (Days)</span>
            <input
              type="number"
              min={0}
              value={carryMax}
              onChange={(e) => setCarryMax(e.target.value)}
            />
          </label>
          {!unlimited && (
            <>
              <label>
                <span>Entitlement (&lt; 2 yrs)</span>
                <input type="number" min={0} value={t0} onChange={(e) => setT0(e.target.value)} />
              </label>
              <label>
                <span>Entitlement (2–5 yrs)</span>
                <input type="number" min={0} value={t1} onChange={(e) => setT1(e.target.value)} />
              </label>
              <label className="span2">
                <span>Entitlement (5+ yrs)</span>
                <input type="number" min={0} value={t2} onChange={(e) => setT2(e.target.value)} />
              </label>
            </>
          )}
          <label className="pr-check-label">
            <KiraCheckbox checked={paid} onChange={setPaid} />
            <span>Paid leave (unchecked deducts from payroll)</span>
          </label>
          <label className="pr-check-label">
            <KiraCheckbox checked={unlimited} onChange={setUnlimited} />
            <span>Unlimited days</span>
          </label>
          <label className="pr-check-label">
            <KiraCheckbox checked={prorate} onChange={setProrate} />
            <span>Prorate in first year of service</span>
          </label>
          <label className="pr-check-label">
            <KiraCheckbox checked={halfDays} onChange={setHalfDays} />
            <span>Allow half-day (AM / PM)</span>
          </label>
          <label className="span2 pr-check-label">
            <KiraCheckbox checked={active} onChange={setActive} />
            <span>Active (available for new leave applications)</span>
          </label>
        </div>
      </AlertModal>
    </PayrollModalPortal>
  );
};

/* ============================================================================
 * 4. PAYROLL SETTINGS SECTION
 * ============================================================================ */
const PayrollSettingsSection: React.FC<{
  settings: PayrollSettings;
  payAccounts: { id: number; name: string }[];
  onSaved: () => void;
  onToast: (msg: string, isError?: boolean) => void;
}> = ({ settings, payAccounts, onSaved, onToast }) => {
  const [form, setForm] = useState<PayrollSettings>({ ...settings });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setForm({ ...settings });
  }, [settings]);

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/payroll/settings", {
        method: "PUT",
        body: JSON.stringify({ changes: form }),
      });
      onToast("Payroll settings saved.");
      onSaved();
    } catch (e: any) {
      onToast(e?.message || "Failed to save settings.", true);
    } finally {
      setBusy(false);
    }
  };

  const modeOptions = [
    {
      key: "automated",
      title: "Automated",
      desc: "Compute EPF, SOCSO, EIS, PCB & unpaid leave per employee in Kira.",
    },
    {
      key: "import",
      title: "CSV Import",
      desc: "Import monthly payroll register CSV from an external HR system.",
    },
    {
      key: "manual",
      title: "Manual Totals",
      desc: "Enter monthly gross and statutory totals directly for bookkeeping.",
    },
    {
      key: "off",
      title: "Off",
      desc: "Pause payroll runs while keeping historical records accessible.",
    },
  ];

  return (
    <div className="pr-settings">
      <div className="ep-card pr-box">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <Briefcase size={18} />
          <h3 style={{ margin: 0 }}>Payroll Operating Mode</h3>
        </div>
        <div className="pr-modes compact">
          {modeOptions.map((m) => (
            <button
              key={m.key}
              type="button"
              className={`pr-mode ${form.mode === m.key ? "on" : ""}`}
              onClick={() => setForm({ ...form, mode: m.key })}
            >
              <b>{m.title}</b>
              <small>{m.desc}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="ep-card pr-box">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <ShieldCheck size={18} />
          <h3 style={{ margin: 0 }}>Malaysian Employer Statutory Registrations</h3>
        </div>
        <div className="pr-grid2">
          <label>
            <span>KWSP (EPF) Employer Number</span>
            <input
              value={form.epf_employer_no || ""}
              onChange={(e) => setForm({ ...form, epf_employer_no: e.target.value })}
              placeholder="e.g. 123456789"
            />
          </label>
          <label>
            <span>PERKESO Employer Code</span>
            <input
              value={form.socso_employer_code || ""}
              onChange={(e) => setForm({ ...form, socso_employer_code: e.target.value })}
              placeholder="e.g. B3100012345V"
            />
          </label>
          <label>
            <span>LHDN Employer E-Number</span>
            <input
              value={form.lhdn_employer_no || ""}
              onChange={(e) => setForm({ ...form, lhdn_employer_no: e.target.value })}
              placeholder="e.g. E 1234567809"
            />
          </label>
          <label>
            <span>LHDN HQ E-Number (Optional)</span>
            <input
              value={form.lhdn_employer_no_hq || ""}
              onChange={(e) => setForm({ ...form, lhdn_employer_no_hq: e.target.value })}
              placeholder="e.g. E 9000123400"
            />
          </label>
          <label className="span2">
            <span>SSM Registration Number</span>
            <input
              value={form.ssm_number || ""}
              onChange={(e) => setForm({ ...form, ssm_number: e.target.value })}
              placeholder="e.g. 202401012345"
            />
          </label>
        </div>
      </div>

      <div className="ep-card pr-box">
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
          <Settings size={18} />
          <h3 style={{ margin: 0 }}>Pay Schedule & Approval Controls</h3>
        </div>
        <div className="pr-grid2" style={{ marginBottom: 12 }}>
          <label>
            <span>Default Monthly Pay Day</span>
            <input
              type="number"
              min={1}
              max={31}
              value={form.pay_day ?? 28}
              onChange={(e) => setForm({ ...form, pay_day: Number(e.target.value) || 28 })}
            />
          </label>
          <label>
            <span>Default Payment Bank Account</span>
            <select
              value={String(form.payment_account_id || "")}
              onChange={(e) =>
                setForm({
                  ...form,
                  payment_account_id: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">Select bank account…</option>
              {payAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="pr-toggle">
          <KiraCheckbox
            checked={form.require_approval}
            onChange={(v) => setForm({ ...form, require_approval: v })}
          />
          <span>
            <b>Require approval before payment</b>
            <small>Draft pay runs must be submitted and approved before recording salaries paid.</small>
          </span>
        </label>
        <label className="pr-toggle">
          <KiraCheckbox
            checked={form.allow_self_approval}
            onChange={(v) => setForm({ ...form, allow_self_approval: v })}
          />
          <span>
            <b>Allow self-approval</b>
            <small>Permit the preparer of a pay run to approve it without a second reviewer.</small>
          </span>
        </label>
        <label className="pr-toggle">
          <KiraCheckbox
            checked={form.members_can_prepare}
            onChange={(v) => setForm({ ...form, members_can_prepare: v })}
          />
          <span>
            <b>Allow team members to prepare draft runs</b>
            <small>Non-admin staff can create and edit draft pay runs for admin approval.</small>
          </span>
        </label>
        <label className="pr-toggle">
          <KiraCheckbox
            checked={form.auto_socso_relief}
            onChange={(v) => setForm({ ...form, auto_socso_relief: v })}
          />
          <span>
            <b>Auto-apply SOCSO & EIS tax relief in PCB calculation</b>
            <small>Automatically include statutory SOCSO/EIS employee contributions in LHDN PCB relief.</small>
          </span>
        </label>

        <div className="pr-save" style={{ marginTop: 16 }}>
          <KiraButton variant="primary" loading={busy} onClick={save}>
            Save Payroll Settings
          </KiraButton>
        </div>
      </div>
    </div>
  );
};
