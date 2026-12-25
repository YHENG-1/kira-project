// Settings, as Kira has it (recorded in the user's account 2026-11-15 at 1600x1000): a page over the app, a blue list
// of sections down the left (My Company, Accounting, Bills, Invoices, Wallet) with "Users and subscriptions are managed
// in your organization · Go to Organization" at its foot, and a pale panel of cards.
//   My Company   My Entity (logo, name, slug, document address; Edit My Entity), Fiscal year start, Business Verification
//   Accounting   Number format: Negative numbers
//   Bills        Primary Bill Approver, Bill Payments (Off), Manage Payment Methods, Ledger Integration Settings
//   Invoices     Invoice Profile, Online Payments (Off), Auto-Number Invoices, Ledger Integration Settings
//   Wallet       the wallet account, and its statements
// Kira moves no money, so Bill Payments and Online Payments stay Off and Business Verification can't start; the cards
// are there as Kira shows them before a business is verified. Anyone can look; only an admin can change anything.
import { HomeButton, pairClass } from "../components/HomeButton";
import React, { useEffect, useRef, useState } from "react";
import {
  DSvgAccounting01,
  DSvgArrowNarrowLeft,
  DSvgBank,
  DSvgBuilding02,
  DSvgBuilding07,
  DSvgCalendar,
  DSvgCheck,
  DSvgCheckVerified02,
  DSvgChevronDown,
  DSvgChevronRight,
  DSvgCopy04,
  DSvgCreditCardAngle,
  DSvgEdit02,
  DSvgInfoCircle,
  DSvgInvoicing,
  DSvgMail01,
  DSvgPlus,
  DSvgShieldDollar,
  DSvgShieldTick,
  DSvgUpload01,
  DSvgWallet02,
} from "../components/KiraPageIcons";
import { AddConnectionDialog } from "../components/AddConnectionDialog";
import { InvoiceProfileModal } from "../components/InvoiceProfileModal";
import { listTeam } from "../graphql/books";
import { getSettings, updateSettings, type NegativeNumbers, type Settings, type SettingsChange } from "../graphql/settings";
import { SkeletonPageCard } from "../components/Skeleton";
import { api } from "../api";
import { NumberFormatCard, ScheduledReportsCard, type Interval, type Schedule, type Schedules } from "../components/ReportSchedule";
import "../settings.css";
import "../settings-detail.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SECTIONS = [
  { path: "", label: "My Company", Icon: DSvgBuilding02 },
  { path: "accounting", label: "Accounting", Icon: DSvgAccounting01 },
  { path: "bill-pay", label: "Bills", Icon: DSvgCreditCardAngle },
  { path: "invoicing", label: "Invoices", Icon: DSvgInvoicing },
  { path: "wallet", label: "Wallet", Icon: DSvgWallet02 },
];
const PAYMENTS_OFF = "Kira doesn’t move money yet, so payments stay off until a payments provider is connected.";

/** Reads a chosen image as a data: URL, refusing anything too big to keep inline. */
function readImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 280 * 1024) return reject(new Error("That image is too large. Use one under 280 KB."));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.readAsDataURL(file);
  });
}

/** A value with Kira' copy icon (the slug and the forwarding address on My Entity). */
function CopyLine({ Icon, text, label }: { Icon: React.FC<{ size?: number }>; text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="kset-line">
      <Icon size={16} />
      <button
        type="button"
        aria-label={label}
        onClick={() =>
          navigator.clipboard?.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
        }
      >
        <span>{text}</span>
        {done ? <DSvgCheck size={16} /> : <DSvgCopy04 size={16} />}
      </button>
    </div>
  );
}

/** Kira' status pill: a coloured dot on white ("Off", "Partially Connected", "Connected"). */
function StatusPill({ tone, children, title }: { tone: "off" | "partial" | "ok"; children: React.ReactNode; title?: string }) {
  return (
    <span className={`kset-status ${tone}`} title={title}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}

/** One of the rows inside a card (Business verification, Funding account, Payout account). */
function Row({ Icon, title, sub, action }: { Icon: React.FC<{ size?: number }>; title: string; sub: string; action: React.ReactNode }) {
  return (
    <div className="kset-row-item">
      <span className="kset-row-icon">
        <Icon size={22} />
      </span>
      <div>
        <b>{title}</b>
        <span>{sub}</span>
      </div>
      {action}
    </div>
  );
}

/** A category chooser showing each category's name over its number. */
function CategorySelect({
  label,
  value,
  accounts,
  disabled,
  onChange,
}: {
  label: string;
  value: number | null;
  accounts: any[];
  disabled: boolean;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const chosen = accounts.find((a) => a.id === value);
  return (
    <div className="kset-map-row">
      <span className="kset-map-label">{label}</span>
      <div className="kset-select" ref={ref}>
        <button type="button" role="combobox" aria-expanded={open} aria-label={`${label}: select category`} disabled={disabled} onClick={() => setOpen((v) => !v)}>
          <span>
            <b className={chosen ? "" : "empty"}>{chosen ? chosen.name : "Select category"}</b>
            {chosen && <small>{chosen.code}</small>}
          </span>
          <DSvgChevronDown size={16} />
        </button>
        {open && (
          <div className="kset-options" role="listbox">
            {accounts.map((a) => (
              <button
                key={a.id}
                type="button"
                role="option"
                aria-selected={a.id === value}
                className={a.id === value ? "on" : ""}
                onClick={() => {
                  setOpen(false);
                  if (a.id !== value) onChange(a.id);
                }}
              >
                <b>{a.name}</b>
                <small>{a.code}</small>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Avatar({ name, empty }: { name?: string; empty?: boolean }) {
  if (empty || !name) return <span className="kset-avatar empty" aria-hidden="true" />;
  return <span className="kset-avatar">{name[0]?.toUpperCase()}</span>;
}

export const SettingsView: React.FC<{
  sub: string;
  accounts: any[];
  isAdmin: boolean;
  onNavigate: (sub: string) => void;
  onBack: () => void;
  /** "Back to <page you came from>", as Kira labels it; "Back to Dashboard" when opened directly. */
  backLabel?: string;
  /** Kira' home segment beside the back button (shown when it doesn't already go to the Dashboard). */
  onHome?: () => void;
  /** Go to Organization: where people (and so access) are managed — Kira's Team page. */
  onOrganization?: () => void;
  /** Kira' New Connection, from Add Funding Account / Add payment method / Add Bank Account. */
  onOpenConnections?: () => void;
  onSaved: (settings: Settings, message: string) => void;
  onError: (message: string) => void;
}> = ({ sub, accounts, isAdmin, onNavigate, onBack, backLabel = "Back to Dashboard", onHome, onOrganization, onOpenConnections, onSaved, onError }) => {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [team, setTeam] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [entity, setEntity] = useState({ name: "", website: "", logo: "" });
  const [approverOpen, setApproverOpen] = useState(false);
  const [numbering, setNumbering] = useState<string | null>(null);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const entityLogo = useRef<HTMLInputElement>(null);
  const approverRef = useRef<HTMLDivElement>(null);

  const reload = () => getSettings().then(setSettings);
  useEffect(() => {
    reload();
    listTeam().then(setTeam).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!approverOpen) return;
    const close = (e: MouseEvent) => !approverRef.current?.contains(e.target as Node) && setApproverOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [approverOpen]);

  const [section, page] = sub.split("/");
  const active = section === "business-verification" ? "" : active_(section);
  const active_sub = page || "";
  // Kira highlights a section only on its own page, not while one of its sheets is open.
  const current = section === "business-verification" || active_sub ? null : active;

  async function save(change: SettingsChange, message: string): Promise<boolean> {
    setBusy(true);
    try {
      const next = await updateSettings(change);
      setSettings(next);
      onSaved(next, message);
      return true;
    } catch (e: any) {
      onError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const locked = !isAdmin || busy;
  const live = accounts.filter((a) => a.active !== false);
  const of = (...types: string[]) => live.filter((a) => types.includes(a.type));
  const cash = live.filter((a) => a.type === "asset" && a.subtype === "bank");

  if (!settings) {
    return (
      <div className="kset-page kset-settings" aria-busy="true">
        <SkeletonPageCard rows={6} />
      </div>
    );
  }

  const overlay =
    section === "business-verification"
      ? "verify"
      : active === "bill-pay" && active_sub === "ledger-integration"
      ? "bill"
      : active === "invoicing" && active_sub === "ledger-integration"
      ? "invoice"
      : null;
  const profileOpen = active === "invoicing" && active_sub === "profile";
  const addConnection = () => setConnectionOpen(true);
  const verify = () => onNavigate("business-verification");
  const numberOk = (v: string) => ({ length: v.trim().length >= 3 && v.trim().length <= 24, digit: /\d/.test(v) });

  const ledgerCard = (what: "bills" | "invoices", connected: boolean, path: string) => (
    <section className="kset-card">
      <div className="kset-card-head center wide-gap">
        <div>
          <h2>Ledger Integration Settings</h2>
          <p className="muted">
            Choose how {what} will be mapped to categories
            <br />
            within your Kira ledger.
          </p>
        </div>
        <div className="kset-card-actions">
          <StatusPill tone={connected ? "ok" : "partial"}>{connected ? "Connected" : "Partially Connected"}</StatusPill>
          <button type="button" className="kset-pill" onClick={() => onNavigate(path)}>
            Set Up <DSvgChevronRight size={20} />
          </button>
        </div>
      </div>
    </section>
  );

  return (
    <div className="kset-page kset-settings" role="dialog" aria-label="Settings">
      {/* Kira' band: 72px across the page, the back pill on a centred 1068px line (as on Connections). */}
      <div className="kset-top">
        <div className="kset-top-inner">
          <div className={pairClass(backLabel, onHome)}>
            <button type="button" className="kset-back" onClick={onBack}>
              <DSvgArrowNarrowLeft size={20} /> {backLabel}
            </button>
            <HomeButton backLabel={backLabel} onHome={onHome} />
          </div>
        </div>
      </div>
      <div className="kset-shell">
        <nav className="kset-nav" aria-label="Settings">
          <h1>Settings</h1>
          <div className="kset-nav-list">
            {SECTIONS.map(({ path, label, Icon }) => (
              <button key={path} type="button" className={current === path ? "on" : ""} aria-current={current === path ? "page" : undefined} onClick={() => onNavigate(path)}>
                <Icon size={24} /> {label}
              </button>
            ))}
          </div>
          <div className="kset-org">
            <p>Users and subscriptions are managed in your organization</p>
            <button type="button" onClick={onOrganization}>
              Go to Organization
            </button>
          </div>
        </nav>

        <main className="kset-main">
          {active === "" && (
            <div className={`kset-stack ${editing ? "editing" : ""}`}>
              <section className="kset-card entity">
                <div className="kset-titled">
                  <span className="kset-icon">
                    <DSvgBuilding07 size={18} />
                  </span>
                  <h2>My Entity</h2>
                  {isAdmin && !editing && (
                    <button
                      type="button"
                      className="kset-round"
                      aria-label="Edit My Entity"
                      title="Edit My Entity"
                      onClick={() => {
                        setEntity({ name: settings.entity.name, website: settings.entity.website, logo: settings.entity.logo });
                        setEditing(true);
                      }}
                    >
                      <DSvgEdit02 size={18} />
                    </button>
                  )}
                </div>
                {!editing ? (
                  <div className="kset-entity">
                    {settings.entity.logo ? <img src={settings.entity.logo} alt="" className="kset-logo" /> : <span className="kset-logo">{settings.entity.name[0]?.toUpperCase()}</span>}
                    <div>
                      <strong>{settings.entity.name}</strong>
                      <CopyLine Icon={DSvgCheckVerified02} text={`@${settings.entity.slug}`} label="Copy Kira slug" />
                      <div className="kset-line muted">
                        <DSvgMail01 size={16} />
                        <span>Document forwarding isn’t set up in Kira</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form
                    className="kset-entity-form"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await save({ entity }, "Entity updated.")) setEditing(false);
                    }}
                  >
                    <div className="kset-logo-row">
                      {entity.logo ? <img src={entity.logo} alt="" className="kset-logo" /> : <span className="kset-logo">{(entity.name || settings.entity.name)[0]?.toUpperCase()}</span>}
                      <input
                        ref={entityLogo}
                        type="file"
                        hidden
                        accept="image/png,image/jpeg,image/gif,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) readImage(file).then((logo) => setEntity((v) => ({ ...v, logo })), (err) => onError(err.message));
                        }}
                      />
                      <button type="button" className="kset-text-btn" onClick={() => entityLogo.current?.click()}>
                        <DSvgUpload01 size={16} /> Upload Logo
                      </button>
                    </div>
                    <label>
                      <span>Entity Name</span>
                      <input value={entity.name} required maxLength={120} autoFocus onChange={(e) => setEntity({ ...entity, name: e.target.value })} />
                    </label>
                    <label>
                      <span>
                        Website <i>(Optional)</i>
                      </span>
                      <input value={entity.website} placeholder="https://" onChange={(e) => setEntity({ ...entity, website: e.target.value })} />
                    </label>
                    <div className="kset-facts">
                      <div>
                        <small>Kira slug</small>
                        <span>@{settings.entity.slug}</span>
                      </div>
                      <div>
                        <small>Document forwarding address</small>
                        <span className="muted">Not set up</span>
                      </div>
                    </div>
                    <footer>
                      <button type="button" className="kset-text-btn" onClick={() => setEditing(false)}>
                        Cancel
                      </button>
                      <button type="submit" className="kset-pill green" disabled={busy || !entity.name.trim()}>
                        Save
                      </button>
                    </footer>
                  </form>
                )}
              </section>

              <section className="kset-card dim-while-editing">
                <div className="kset-titled">
                  <span className="kset-icon">
                    <DSvgCalendar size={18} />
                  </span>
                  <h2>Fiscal year start</h2>
                </div>
                <div className="kset-inner-row">
                  <p>Sets your fiscal year start for reporting and retained earnings.</p>
                  <select
                    aria-label="Fiscal year start"
                    value={settings.fiscal_year_start}
                    disabled={locked || editing}
                    onChange={(e) => save({ fiscal_year_start: Number(e.target.value) }, `Fiscal year now starts in ${MONTHS[Number(e.target.value) - 1]}.`)}
                  >
                    {MONTHS.map((m, i) => (
                      <option key={m} value={i + 1}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              <section className="kset-card dim-while-editing">
                <div className="kset-titled">
                  <span className="kset-icon">
                    <DSvgShieldDollar size={18} />
                  </span>
                  <h2>Business Verification</h2>
                  <span className="kset-badge warn">Unverified</span>
                  <button type="button" className="kset-pill green right" onClick={verify} disabled={editing}>
                    Verify My Business
                  </button>
                </div>
                <div className="kset-two">
                  <div>
                    <DSvgShieldDollar size={24} />
                    <span>Verify your business in order to securely make payments and receive funds through Kira.</span>
                  </div>
                  <div>
                    <DSvgWallet02 size={24} />
                    <span>Kira would provide a dedicated wallet account (via a payments partner) so funds move securely between parties.</span>
                  </div>
                </div>
              </section>
            </div>
          )}

          {active === "accounting" && (
            <>
              <h1>Accounting</h1>
              {/* Kira' client Settings → Accounting: the same Number format card ("Use firm default") and, for a firm
                  colleague working in these books, the client's Scheduled reports. */}
              <div className="rs-stack">
                <NumberFormatCard
                  value={settings.negative_numbers}
                  inherited={settings.inherited_negative_numbers || "minus"}
                  disabled={locked}
                  onChange={(v) => save({ negative_numbers: v as NegativeNumbers }, "Number format updated.")}
                />
                <ClientScheduledReports />
              </div>
            </>
          )}

          {active === "bill-pay" && (
            <>
              <h1>Bills</h1>
              <section className="kset-card">
                <div className="kset-card-head center approver">
                  <div>
                    <h2>Primary Bill Approver</h2>
                    <p>
                      Choose someone to be responsible for
                      <br />
                      approving bills before they are paid.
                    </p>
                  </div>
                  <div className="kset-people" ref={approverRef}>
                    <button type="button" aria-haspopup="listbox" aria-expanded={approverOpen} disabled={locked} onClick={() => setApproverOpen((v) => !v)}>
                      <Avatar name={settings.bill_approver?.name} empty={!settings.bill_approver} />
                      <b>{settings.bill_approver?.name || "None"}</b>
                      <DSvgChevronDown size={24} className={approverOpen ? "up" : ""} />
                    </button>
                    {approverOpen && (
                      <div role="listbox" aria-label="Primary Bill Approver">
                        {[null, ...team].map((person) => {
                          const on = (settings.bill_approver?.id ?? null) === (person?.id ?? null);
                          return (
                            <button
                              key={person?.id ?? "none"}
                              type="button"
                              role="option"
                              aria-selected={on}
                              className={on ? "on" : ""}
                              onClick={() => {
                                setApproverOpen(false);
                                save({ bill_approver_id: person?.id ?? null }, person ? `${person.name} now approves bills.` : "No one approves bills now.");
                              }}
                            >
                              <Avatar name={person?.name} empty={!person} />
                              <span>
                                <b>{person?.name || "None"}</b>
                                {person?.email && <small>{person.email}</small>}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </section>

              <section className="kset-card">
                <div className="kset-card-head">
                  <div>
                    <h2>Bill Payments</h2>
                    <p className="muted">
                      Pay bills securely through Kira.
                      <br />
                      Requires business verification and a funding account.
                    </p>
                  </div>
                  <StatusPill tone="off" title={PAYMENTS_OFF}>
                    Off
                  </StatusPill>
                </div>
                <Row Icon={DSvgShieldTick} title="Business verification" sub="Verify your business to use Bill Payments." action={<button type="button" className="kset-pill" onClick={verify}>Begin Verification</button>} />
                <Row Icon={DSvgBank} title="Funding account" sub="Bank account used to fund bill payments." action={<button type="button" className="kset-pill" onClick={addConnection}>Add Funding Account</button>} />
              </section>

              <section className="kset-card">
                <div className="kset-card-head">
                  <div>
                    <h2>Manage Payment Methods</h2>
                    <p className="muted">Add, remove, and edit your bill payment methods.</p>
                  </div>
                  <button type="button" className="kset-pill green" onClick={addConnection}>
                    <DSvgPlus size={20} /> Add payment method
                  </button>
                </div>
              </section>
              {ledgerCard("bills", settings.bill_ledger.connected, "bill-pay/ledger-integration")}
            </>
          )}

          {active === "invoicing" && (
            <>
              <h1>Invoices</h1>
              <section className="kset-card">
                <div className="kset-card-head">
                  <div>
                    <h2>Invoice Profile</h2>
                    <p className="muted">Choose how your company info will appear to your customers.</p>
                  </div>
                  {!settings.invoice_profile && (
                    <button type="button" className="kset-pill green" onClick={() => onNavigate("invoicing/profile")} disabled={!isAdmin}>
                      Create Invoice Profile
                    </button>
                  )}
                </div>
                {settings.invoice_profile && (
                  <div className="kset-profile">
                    <div>
                      <strong>{settings.invoice_profile.company_name}</strong>
                      <span>{settings.invoice_profile.email}</span>
                      {(settings.invoice_profile.address_line_1 || settings.invoice_profile.city) && (
                        <span className="addr">
                          {[settings.invoice_profile.address_line_1, settings.invoice_profile.address_line_2].filter(Boolean).join(", ")}
                          <br />
                          {settings.invoice_profile.city}
                          {settings.invoice_profile.state ? `, ${settings.invoice_profile.state}` : ""} {settings.invoice_profile.zip_code}
                        </span>
                      )}
                    </div>
                    <button type="button" className="kset-pill" onClick={() => onNavigate("invoicing/profile")} disabled={!isAdmin}>
                      <DSvgEdit02 size={20} /> Edit
                    </button>
                  </div>
                )}
              </section>

              <section className="kset-card">
                <div className="kset-card-head">
                  <div>
                    <h2>Online Payments</h2>
                    <p className="muted">
                      Let customers pay invoices online through the payment link.
                      <br />
                      Requires business verification and a payout account.
                    </p>
                  </div>
                  <StatusPill tone="off" title={PAYMENTS_OFF}>
                    Off
                  </StatusPill>
                </div>
                <Row Icon={DSvgShieldTick} title="Business verification" sub="Verify your business to accept online payments." action={<button type="button" className="kset-pill" onClick={verify}>Begin Verification</button>} />
                <Row Icon={DSvgBank} title="Payout account" sub="Where invoice payments will be deposited." action={<button type="button" className="kset-pill" onClick={addConnection}>Add Bank Account</button>} />
              </section>

              <section className="kset-card">
                <div className="kset-card-head center">
                  <div>
                    <h2>Auto-Number Invoices</h2>
                    <p className="muted">Kira saves you time by auto-numbering your invoices.</p>
                  </div>
                  {numbering === null ? (
                    <button type="button" className="kset-pill" disabled={!isAdmin} onClick={() => setNumbering(settings.invoice_number_start)}>
                      <DSvgEdit02 size={20} /> Edit
                    </button>
                  ) : (
                    <div className="kset-card-actions tight">
                      <button type="button" className="kset-pill" onClick={() => setNumbering(null)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="kset-pill green"
                        disabled={busy || !numberOk(numbering).length || !numberOk(numbering).digit}
                        onClick={async () => {
                          if (await save({ invoice_number_start: numbering.trim() }, "Invoice numbering saved.")) setNumbering(null);
                        }}
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>
                <div className="kset-inner-row numbering">
                  <p>
                    Add your starting invoice number and let Kira do the rest!
                    <small>Starting invoice numbers must include at least 1 number.</small>
                  </p>
                  <div className={`kset-number ${numbering !== null ? "editing" : ""}`}>
                    <input
                      aria-label="Starting invoice number"
                      value={numbering ?? settings.invoice_number_start}
                      disabled={numbering === null}
                      maxLength={24}
                      onChange={(e) => setNumbering(e.target.value)}
                      autoFocus={numbering !== null}
                    />
                    {numbering !== null && (
                      <ul>
                        <li className={numberOk(numbering).length ? "ok" : ""}>
                          <DSvgCheck size={12} /> 3-24 characters
                        </li>
                        <li className={numberOk(numbering).digit ? "ok" : ""}>
                          <DSvgCheck size={12} /> Must include 1 number
                        </li>
                      </ul>
                    )}
                  </div>
                </div>
              </section>
              {ledgerCard("invoices", settings.invoice_ledger.connected, "invoicing/ledger-integration")}
            </>
          )}

          {active === "wallet" && (
            <>
              <h1>Wallet</h1>
              <section className="kset-card">
                <h2>Kira Wallet Account</h2>
                <p className="muted">
                  Kira gives payments customers a business bank account with its payments partner to move money quickly. Kira doesn’t hold or move money: payments stay in your own bank.
                </p>
              </section>
              <section className="kset-card">
                <h2>Wallet Account Statements</h2>
                <p className="muted">No statements available yet.</p>
              </section>
            </>
          )}
        </main>

        {(overlay || profileOpen) && <div className="kset-sheet-dim" aria-hidden="true" />}
        {(overlay === "bill" || overlay === "invoice") && (
          <div className="kset-sheet">
            <div className="kset-sheet-body">
              <h2>Ledger Integration Settings</h2>
              <p>
                Your {overlay === "bill" ? "bills" : "invoices"} will be automatically journaled to the Kira ledger once a valid category has been
                <br />
                selected for every section below.
              </p>
              <section>
                <h3>Category Mapping</h3>
                {overlay === "invoice" ? (
                  <>
                    <CategorySelect label="Clearing Account" value={settings.invoice_ledger.clearing_id} accounts={of("asset")} disabled={locked} onChange={(id) => save({ invoice_ledger: { clearing_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Accounts Receivable" value={settings.invoice_ledger.receivable_id} accounts={of("asset")} disabled={locked} onChange={(id) => save({ invoice_ledger: { receivable_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Income" value={settings.invoice_ledger.income_id} accounts={of("revenue")} disabled={locked} onChange={(id) => save({ invoice_ledger: { income_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Sales Discounts" value={settings.invoice_ledger.discounts_id} accounts={of("revenue")} disabled={locked} onChange={(id) => save({ invoice_ledger: { discounts_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Fees" value={settings.invoice_ledger.fees_id} accounts={of("expense")} disabled={locked} onChange={(id) => save({ invoice_ledger: { fees_id: id } }, "Category mapping saved.")} />
                  </>
                ) : (
                  <>
                    <CategorySelect label="Accounts Payable" value={settings.bill_ledger.payable_id} accounts={of("liability")} disabled={locked} onChange={(id) => save({ bill_ledger: { payable_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Uncategorized Expenses" value={settings.bill_ledger.expense_id} accounts={of("expense")} disabled={locked} onChange={(id) => save({ bill_ledger: { expense_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Fees" value={settings.bill_ledger.fees_id} accounts={of("expense")} disabled={locked} onChange={(id) => save({ bill_ledger: { fees_id: id } }, "Category mapping saved.")} />
                    <CategorySelect label="Clearing Account" value={settings.bill_ledger.clearing_id} accounts={of("liability")} disabled={locked} onChange={(id) => save({ bill_ledger: { clearing_id: id } }, "Category mapping saved.")} />
                  </>
                )}
              </section>
              <section>
                <div className="kset-section-head">
                  <h3>Cash Accounts</h3>
                  <p className="kset-section-sub">Set a category in order to book payment records from {overlay === "bill" ? "bills" : "invoices"}.</p>
                </div>
                {overlay === "invoice" ? (
                  <CategorySelect label="Cash Account" value={settings.invoice_ledger.cash_id} accounts={cash} disabled={locked} onChange={(id) => save({ invoice_ledger: { cash_id: id } }, "Category mapping saved.")} />
                ) : (
                  <CategorySelect label="Cash Account" value={settings.bill_ledger.cash_id} accounts={cash} disabled={locked} onChange={(id) => save({ bill_ledger: { cash_id: id } }, "Category mapping saved.")} />
                )}
              </section>
            </div>
            <footer>
              {(() => {
                const ok = (overlay === "bill" ? settings.bill_ledger : settings.invoice_ledger).connected;
                return <StatusPill tone={ok ? "ok" : "partial"}>{ok ? "Connected" : "Partially Connected"}</StatusPill>;
              })()}
              <button type="button" className="kset-pill" onClick={() => onNavigate(overlay === "bill" ? "bill-pay" : "invoicing")}>
                Done
              </button>
            </footer>
          </div>
        )}

        {profileOpen && (
          <InvoiceProfileModal
            open
            variant="sheet"
            onClose={() => onNavigate("invoicing")}
            onSaved={() => {
              reload();
              onNavigate("invoicing");
            }}
            onOpenConnections={onOpenConnections}
          />
        )}

        {overlay === "verify" && (
          <div className="kset-sheet">
            <div className="kset-sheet-body">
              <h2>Business Verification</h2>
              <p className="tight">Complete a short form in Kira, then finish verification with a secure payments provider.</p>
              <section className="kset-verify">
                <h3>
                  <DSvgInfoCircle size={22} /> Before you begin
                </h3>
                <div className="kset-verify-body">
                  <p>Plan for about 15 minutes. When you’re done filling in everything you can, just return to Kira. You’ll hear as soon as you’re approved or if anything else is needed.</p>
                  <div className="kset-verify-group">
                    <div className="muted">Here’s what you should be prepared with:</div>
                    <ul>
                      <li>
                        Personal Information
                        <ul>
                          <li>MyKad or passport number</li>
                          <li>Your postal address</li>
                          <li>Proof of identity (MyKad, passport, driver’s licence or other photo ID)</li>
                        </ul>
                        <div className="note">Facial recognition is required - please make sure background blur and camera effects are off</div>
                      </li>
                      <li>
                        Business Information (if applicable)
                        <ul>
                          <li>SSM registration number</li>
                          <li>Registered address</li>
                          <li>Details of ownership</li>
                        </ul>
                      </li>
                    </ul>
                  </div>
                  <p>You may be asked for additional documents that help verify other information you provide.</p>
                  <p className="kset-verify-note">{PAYMENTS_OFF} Verification will open here once one is.</p>
                </div>
              </section>
            </div>
            <footer className="end">
              <button type="button" className="kset-pill clear" onClick={() => onNavigate("")}>
                I’ll do this later
              </button>
              <button type="button" className="kset-pill green" disabled title={PAYMENTS_OFF}>
                Begin Verification
              </button>
            </footer>
          </div>
        )}
      </div>

      {connectionOpen && (
        <AddConnectionDialog
          onClose={() => setConnectionOpen(false)}
          onNewConnection={() => {
            setConnectionOpen(false);
            onOpenConnections?.();
          }}
        />
      )}
    </div>
  );
};

function active_(section: string | undefined): string {
  return SECTIONS.some((s) => s.path === section) ? (section as string) : "";
}

/** Kira' client scope of Scheduled reports (only in an affiliated session, for whoever may change this client's
 *  reports): the client's own schedule, "Override" where it differs from the firm's, and Firm schedule settings. */
interface ClientSchedules {
  firm: { slug: string; name: string };
  schedules: Record<Interval, Schedule & { own: boolean }>;
  firm_schedules: Schedules;
  can_open_firm_settings: boolean;
}
const strip = (s: ClientSchedules["schedules"]): Schedules => ({
  month: { ...s.month },
  quarter: { ...s.quarter },
});
const ClientScheduledReports: React.FC = () => {
  const [data, setData] = useState<ClientSchedules | null>(null);
  const [hidden, setHidden] = useState(false);
  const [loadError, setLoadError] = useState(false);
  useEffect(() => {
    let live = true;
    api<ClientSchedules>("/api/report-schedules").then(
      (d) => live && setData(d),
      (e: unknown) => {
        if (!live) return;
        const status = (e as { status?: number })?.status;
        if (status === 404 || status === 403) setHidden(true);
        else setLoadError(true);
      }
    );
    return () => {
      live = false;
    };
  }, []);
  if (hidden) return null;
  if (!data && !loadError) return null;
  return (
    <ScheduledReportsCard
      schedules={data ? strip(data.schedules) : null}
      firmSchedules={data?.firm_schedules}
      loadError={loadError}
      headerAction={
        data?.can_open_firm_settings ? (
          <a className="rs-link-btn" href={`/firm/@${data.firm.slug}/settings/accounting`}>
            Firm schedule settings
          </a>
        ) : undefined
      }
      onSave={async (interval, changes) => {
        const d = await api<ClientSchedules>(`/api/report-schedules/${interval}`, { method: "PUT", body: JSON.stringify(changes) });
        setData(d);
        return strip(d.schedules);
      }}
    />
  );
};
