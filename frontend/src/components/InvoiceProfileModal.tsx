import React, { useEffect, useRef, useState } from "react";
import { SvgBank, SvgBuilding02, SvgMarkerPin01, SvgPlus, SvgUpload01, SvgXClose } from "./KiraIcons";
import { getInvoiceProfile, saveInvoiceProfile, type InvoiceProfile } from "../graphql/settings";
import { AddConnectionDialog } from "./AddConnectionDialog";

// Malaysian states and Federal Territories for the Invoice Profile.
const MY_STATES = [
  "Johor",
  "Kedah",
  "Kelantan",
  "Melaka",
  "Negeri Sembilan",
  "Pahang",
  "Perak",
  "Perlis",
  "Pulau Pinang",
  "Sabah",
  "Sarawak",
  "Selangor",
  "Terengganu",
  "W.P. Kuala Lumpur",
  "W.P. Labuan",
  "W.P. Putrajaya",
];

const BLANK: InvoiceProfile = {
  company_name: "",
  email: "",
  logo: "",
  address_line_1: "",
  address_line_2: "",
  city: "",
  state: "",
  zip_code: "",
};

const Info = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M12 16v-4m0-4h.01M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2s10 4.477 10 10"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

const Payout = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path
      d="M6 11v4m12-6v4m-1-9c2.449 0 3.773.375 4.432.665.088.039.132.058.26.18.076.073.215.287.251.386.057.167.057.258.057.441V17.61c0 .925 0 1.388-.139 1.626a.85.85 0 0 1-.475.398c-.258.09-.776-.11-1.813-.508A11.6 11.6 0 0 0 17 18.5c-4.5 0-6-2-11-2-1.25 0-2.385.16-3.432.47-.088.04-.132.06-.26.18a1.4 1.4 0 0 0-.251.388C2 17.705 2 17.796 2 17.98V6.39c0-.925 0-1.388.139-1.626a.85.85 0 0 1 .475-.398c.258-.09.776.11 1.813.508A11.6 11.6 0 0 0 7 5.5c4.5 0 6 2 11 2zm-2.5 7.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/**
 * Kira' Invoice Profile modal (opened from the company pill on an invoice, ?edit-profile=true): Company Info
 * (Company Name, Email Address, Invoice Logo), Company Address, Payout Method (Optional), and the note
 * "Changes will be reflected on all active & new invoices" beside Cancel / Save.
 */
export function InvoiceProfileModal({
  open,
  onClose,
  onSaved,
  onOpenConnections,
  variant = "modal",
}: {
  open: boolean;
  /** "sheet": Kira' Settings → Invoices → Edit, a sheet over the Settings frame (the company on the left, the form
   *  in a panel on the right, Cancel / Save in the footer) instead of the invoice page's centred modal. */
  variant?: "modal" | "sheet";
  onClose: () => void;
  onSaved: (profile: InvoiceProfile) => void;
  /** Kira' New Connection: leave for Connections to add the bank account. */
  onOpenConnections?: () => void;
}) {
  const [connOpen, setConnOpen] = useState(false);
  const [form, setForm] = useState<InvoiceProfile>(BLANK);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const firstRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError("");
    setLoaded(false);
    getInvoiceProfile()
      .then((p) => setForm({ ...BLANK, ...p }))
      .catch(() => setForm(BLANK))
      .finally(() => {
        setLoaded(true);
        window.setTimeout(() => firstRef.current?.focus(), 30);
      });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !saving && !connOpen && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose, connOpen]);

  if (!open) return null;

  const set = (field: keyof InvoiceProfile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const pickLogo = (file?: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
      setError("The logo must be a PNG, JPEG, GIF or WebP file.");
      return;
    }
    if (file.size > 220 * 1024) {
      setError("That image is too large. Use one under 220 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setError("");
      setForm((f) => ({ ...f, logo: String(reader.result || "") }));
    };
    reader.readAsDataURL(file);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const saved = await saveInvoiceProfile(form);
      onSaved(saved);
    } catch (err: any) {
      setError(err?.message || "Could not save the invoice profile.");
    } finally {
      setSaving(false);
    }
  };

  const cards = (
    <>
          <section className="kip-card">
            <h3 className="kip-card-title">
              <Info />
              Company Info
            </h3>
            <div className="kip-grid">
              <div className="kip-col">
                <label className="kip-field">
                  <span>Company Name</span>
                  <input ref={firstRef} value={form.company_name} onChange={set("company_name")} disabled={!loaded} />
                </label>
                <label className="kip-field">
                  <span>Email Address</span>
                  <input type="email" value={form.email} onChange={set("email")} disabled={!loaded} />
                </label>
              </div>
              <div className="kip-field">
                <span>Invoice Logo</span>
                <div
                  className={`kip-logo ${form.logo ? "has-logo" : ""}`}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    pickLogo(e.dataTransfer.files?.[0]);
                  }}
                >
                  {form.logo ? (
                    <>
                      <img src={form.logo} alt="Invoice logo" />
                      <button
                        type="button"
                        className="kip-logo-remove"
                        aria-label="Remove logo"
                        onClick={() => setForm((f) => ({ ...f, logo: "" }))}
                      >
                        <SvgXClose size={12} stroke="currentColor" />
                      </button>
                    </>
                  ) : (
                    <button type="button" className="kip-upload" onClick={() => fileRef.current?.click()}>
                      <SvgUpload01 size={16} stroke="currentColor" />
                      Upload Logo
                    </button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/gif,image/webp"
                    hidden
                    onChange={(e) => {
                      pickLogo(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="kip-card">
            <h3 className="kip-card-title">
              <SvgMarkerPin01 size={20} stroke="currentColor" />
              Company Address
            </h3>
            <div className="kip-grid">
              <label className="kip-field">
                <span>Address Line 1</span>
                <input value={form.address_line_1} onChange={set("address_line_1")} disabled={!loaded} />
              </label>
              <label className="kip-field">
                <span>
                  Address Line 2 <em>(Optional)</em>
                </span>
                <input
                  placeholder="Apt, suite, etc."
                  value={form.address_line_2}
                  onChange={set("address_line_2")}
                  disabled={!loaded}
                />
              </label>
              <label className="kip-field">
                <span>City</span>
                <input value={form.city} onChange={set("city")} disabled={!loaded} />
              </label>
              <div className="kip-pair">
                <label className="kip-field">
                  <span>State</span>
                  <select value={form.state} onChange={set("state")} disabled={!loaded}>
                    <option value="" />
                    {MY_STATES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="kip-field">
                  <span>Postcode</span>
                  <input placeholder="e.g. 81310" value={form.zip_code} onChange={set("zip_code")} disabled={!loaded} />
                </label>
              </div>
            </div>
          </section>

          <section className="kip-card">
            <h3 className="kip-card-title">
              <Payout />
              Payout Method (Optional)
            </h3>
            <p className="kip-text">
              Add a bank account to receive online invoice payments. You can add one later. It is only needed once
              online payments are set up in Kira.
            </p>
            <button
              type="button"
              className="kip-bank"
              onClick={() => setConnOpen(true)}
            >
              <SvgBank width={20} height={20} />
              <span>Add New Bank Account</span>
              <span className="kip-bank-plus">
                <SvgPlus size={14} stroke="currentColor" strokeWidth={2.4} />
              </span>
            </button>
          </section>
    </>
  );

  const connection = connOpen && (
    <AddConnectionDialog
      onClose={() => setConnOpen(false)}
      onNewConnection={() => {
        setConnOpen(false);
        onClose();
        onOpenConnections?.();
      }}
    />
  );

  if (variant === "sheet") {
    return (
      <>
        <form className="kset-sheet kip-sheet" role="dialog" aria-label="Invoice Profile" onSubmit={save}>
          <div className="kip-sheet-main">
            <nav className="kip-sheet-side" aria-label="Invoice profiles">
              <div className="kip-sheet-who">
                <b>{form.company_name || "Invoice Profile"}</b>
                {form.email && <span>{form.email}</span>}
              </div>
            </nav>
            <div className="kip-sheet-panel">
              <div className="kip-sheet-scroll">
                <h2 className="kip-sheet-title">Invoice Profile</h2>
                <div className="kip-sheet-cards">{cards}</div>
              </div>
            </div>
          </div>
          <footer>
            {error ? (
              <div className="kip-error" role="alert">
                {error}
              </div>
            ) : (
              <span />
            )}
            <div className="kip-sheet-actions">
              <button type="button" className="kset-pill" disabled={saving} onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="kset-pill green" disabled={saving || !loaded}>
                Save
              </button>
            </div>
          </footer>
        </form>
        {connection}
      </>
    );
  }

  return (
    <>
    <div className="kip-overlay" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form role="dialog" aria-modal="true" aria-label="Invoice Profile" className="kip-dialog" onSubmit={save}>
        <div className="kip-head">
          <SvgBuilding02 size={22} stroke="currentColor" />
          <span>Invoice Profile</span>
        </div>

        <div className="kip-body">
{cards}
        </div>

        <div className="kip-foot">
          <div className="kip-note">
            <Info size={18} />
            <span>Changes will be reflected on all active &amp; new invoices</span>
          </div>
          {error && (
            <div className="kip-error" role="alert">
              {error}
            </div>
          )}
          <button type="button" className="kip-cancel" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="kip-save" disabled={saving || !loaded}>
            Save
          </button>
        </div>
      </form>
    </div>
      {connection}
    </>
  );
}
