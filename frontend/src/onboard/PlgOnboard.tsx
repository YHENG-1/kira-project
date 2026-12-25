// Signing up, as Kira' PLG app does it (PlgSignupApp / PlgAddClientApp, read from my.kira.local's public bundle
// 2026-11-15; layout from its stylesheets: a 390px glass card in a 96px-padded left column, a dark #2b2d42 pane on the
// right, the security note under the card, Sign Out top right, Need help bottom right).
//   /join/business                  How would you like to get started? → (Start fresh) Choose your accounting categories
//                                    → (Bukku) Import from Bukku → cutover date → Complete your company profile
//   /join/business/@slug             (Manual Upload) Import specific categories → Connect your banks & credit cards
//                                    → Connect other financial systems → Activate Kira → Good news! Your dashboard is ready!
//   /join/accountant                 Complete your firm's profile → Create Firm → the firm's client list
//   /firm/@firm/new/client[/@slug]   a firm adding a client: the same steps for the client, then Invite your client
// Kira's differences: Bukku instead of QuickBooks (SQL Accounting has no public API), RHB Bank instead of Plaid's
// banks, AutoCount Cloud Accounting as the other financial system, and no plan or payment steps.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ApiError, setCurrentLegalEntity } from "../api";
import { KiraMark } from "../components/KiraMark";
import { DSvgArrowNarrowLeft, DSvgCheck, DSvgCheckCircle, DSvgChevronDown, DSvgUpload01, DSvgXClose } from "../components/KiraPageIcons";
import { AutoCountTile, ConnectAutoCountDialog } from "../components/AutoCountConnect";
import { ConnectBankDialog, RhbTile } from "../views/ConnectionsPage";
import { listInstitutions, type Institution } from "../graphql/connections";
import {
  BUSINESS_TYPES,
  COUNTRIES,
  PINNED_COUNTRIES,
  activate,
  approveChart,
  checkBukku,
  createCompany,
  createFirm,
  discardChart,
  fileBase64,
  readConnections,
  readOnboardState,
  saveClientContact,
  setStep as saveStep,
  uploadChart,
  type ChartSource,
  type CompanyForm,
  type ConnectionRow,
  type OnboardStep,
  type PreviewAccount,
  type Software,
} from "./onboardApi";
import "../components/auth-pages.css";
import { ParticleScene, type ParticlePhase } from "./ParticleScene";
import "./plg.css";
import { OnboardStageArt } from "./OnboardStageArt";

type Step =
  | "software"
  | "chosen_software"
  | "cutover"
  | "coa_source"
  | "company"
  | "chart_upload"
  | "banks"
  | "other"
  | "invite"
  | "complete"
  | "firm";

export interface PlgProps {
  mode: "business" | "accountant" | "client";
  identity: { first_name: string; last_name: string; email: string; name: string };
  /** The legal entity, once made (resuming at its checkpoint). */
  entity?: { slug: string; name: string; onboard_step: string } | null;
  /** A firm adding a client. */
  firm?: { slug: string; name: string } | null;
  /** Reads who is signed in again (resolves once the new status is in). */
  onReload: () => unknown;
  onSignOut: () => void;
}

/** Go somewhere only once the signed-in status is fresh, so the page isn't routed with what it knew before. */
function reloadThenGo(reload: () => unknown, path: string) {
  Promise.resolve(reload()).finally(() => go(path, true));
}

function go(path: string, replace = false) {
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : "An error was encountered. Please try again.");

// ---------------------------------------------------------------- small pieces (Kira' Biscuit, Header, inputs)
const Card: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = "" }) => (
  <div className={`kp-biscuit ${className}`}>
    <div className="kp-card">{children}</div>
  </div>
);

const Head: React.FC<{ onBack?: () => void; disabled?: boolean; icon?: React.ReactNode; children: React.ReactNode }> = ({ onBack, disabled, icon, children }) => (
  <>
    {onBack && (
      <button type="button" className="kp-back" onClick={onBack} disabled={disabled}>
        <DSvgArrowNarrowLeft size={20} />
        Back
      </button>
    )}
    <h1 className="kp-title">
      {icon && <span className="kp-title-icon">{icon}</span>}
      <span>{children}</span>
    </h1>
  </>
);

const Field: React.FC<{ label: string; optional?: boolean; invalid?: boolean; children: React.ReactNode; full?: boolean }> = ({ label, optional, invalid, children, full }) => (
  <label className={`kp-field ${full ? "full" : ""}`} data-invalid={invalid || undefined}>
    <span className="kp-label">
      {label}
      {optional && <i>(optional)</i>}
    </span>
    {children}
  </label>
);

const Problem: React.FC<{ text: string | null }> = ({ text }) =>
  text ? (
    <p className="kp-problem" role="alert">
      <b>{text}</b>
    </p>
  ) : null;

function useOutside(open: boolean, ref: React.RefObject<HTMLElement>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open, ref, close]);
}

/** Kira' Select: an input-styled trigger that opens a list (pinned values first). */
const Select: React.FC<{ value: string; values: string[]; pinned?: string[]; placeholder?: string; invalid?: boolean; onChange: (v: string) => void; label: string }> = ({
  value,
  values,
  pinned = [],
  placeholder = "Select…",
  invalid,
  onChange,
  label,
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(open, ref, () => setOpen(false));
  const rest = values.filter((v) => !pinned.includes(v));
  return (
    <div className="kp-select" ref={ref}>
      <button
        type="button"
        className="kp-input kp-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        data-placeholder={!value || undefined}
        data-invalid={invalid || undefined}
        data-state={open ? "open" : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{value || placeholder}</span>
        <DSvgChevronDown size={18} className={open ? "up" : ""} />
      </button>
      {open && (
        <ul className="kp-menu" role="listbox" aria-label={label}>
          {[...pinned, ...rest].map((v, i) => (
            <li key={v} role="option" aria-selected={v === value} className={i === pinned.length - 1 && pinned.length ? "pinned-end" : ""}>
              <button
                type="button"
                onClick={() => {
                  onChange(v);
                  setOpen(false);
                }}
              >
                {v}
                {v === value && <DSvgCheck size={16} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** Kira' multi-select (Business Type): checked values sorted first. */
const MultiSelect: React.FC<{ values: string[]; items: string[]; invalid?: boolean; onChange: (v: string[]) => void; label: string }> = ({ values, items, invalid, onChange, label }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useOutside(open, ref, () => setOpen(false));
  const sorted = useMemo(() => [...items.filter((i) => values.includes(i)), ...items.filter((i) => !values.includes(i))], [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="kp-select" ref={ref}>
      <button
        type="button"
        className="kp-input kp-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        data-placeholder={!values.length || undefined}
        data-invalid={invalid || undefined}
        data-state={open ? "open" : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{values.length ? values.join(", ") : "Select…"}</span>
        <DSvgChevronDown size={18} className={open ? "up" : ""} />
      </button>
      {open && (
        <ul className="kp-menu" role="listbox" aria-multiselectable="true" aria-label={label}>
          {sorted.map((v) => {
            const on = values.includes(v);
            return (
              <li key={v} role="option" aria-selected={on}>
                <button type="button" onClick={() => onChange(on ? values.filter((x) => x !== v) : [...values, v])}>
                  <span className={`kp-check ${on ? "on" : ""}`}>{on && <DSvgCheck size={12} />}</span>
                  {v}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- software tiles (Kira' SoftwareIcon sm/md)
const SoftwareTile: React.FC<{ software: Software | ""; size: "sm" | "md" }> = ({ software, size }) =>
  software === "bukku" ? (
    <span className={`kp-soft bukku ${size}`} aria-hidden="true">
      B
    </span>
  ) : (
    <span className={`kp-soft kira ${size}`} aria-hidden="true">
      <KiraMark size={size === "sm" ? 14 : 28} color="#000" />
    </span>
  );

// ---------------------------------------------------------------- the page
export const PlgOnboard: React.FC<PlgProps> = ({ mode, identity, entity, firm, onReload, onSignOut }) => {
  const initial: Step =
    mode === "accountant"
      ? "firm"
      : entity && entity.onboard_step
      ? ((entity.onboard_step as Step) || "banks")
      : "software";
  const [step, setStepState] = useState<Step>(initial);
  const [back, setBack] = useState(false);
  const [software, setSoftware] = useState<Software | "">("");
  const [chartSource, setChartSource] = useState<ChartSource>("gifted");
  // The file picked with Manual Upload, read once the company exists (on "Import specific categories").
  const [chartFile, setChartFile] = useState<File | null>(null);
  const [bukku, setBukku] = useState({ subdomain: "", token: "", accounts: 0 });
  const [cutover, setCutover] = useState("");
  const [slug, setSlug] = useState(entity?.slug || "");
  const [company, setCompany] = useState<CompanyForm>({
    first_name: identity.first_name || "",
    last_name: identity.last_name || "",
    company_name: "",
    website: "",
    phone: "",
    country: "",
    business_types: [],
  });
  const [done, setDone] = useState<{ next: string; organization?: string } | null>(null);
  const client = mode === "client";
  const [first] = useState(initial); // the first step slides further (Kira' "md" size)
  useEffect(() => {
    if (slug) setCurrentLegalEntity(slug);
  }, [slug]);
  useEffect(() => {
    if (entity?.onboard_step && entity.slug === slug && step !== "complete") setStepState(entity.onboard_step as Step);
  }, [entity?.onboard_step]); // eslint-disable-line react-hooks/exhaustive-deps

  const to = (s: Step, isBack = false) => {
    setBack(isBack);
    setStepState(s);
  };
  const entityPath = (s: string) => (client && firm ? `/firm/@${firm.slug}/new/client/@${s}` : `/join/business/@${s}`);

  async function moveTo(s: OnboardStep, isBack = false) {
    await saveStep(s);
    to(s as Step, isBack);
  }

  let body: React.ReactNode;
  switch (step) {
    case "firm":
      body = <CreateFirm identity={identity} onCreated={(next) => reloadThenGo(onReload, next)} />;
      break;
    case "software":
      body = (
        <ChooseSoftware
          onChoose={(s) => {
            setSoftware(s);
            setChartSource(s === "kira" ? "gifted" : "manual");
            to(s === "bukku" ? "chosen_software" : "coa_source");
          }}
        />
      );
      break;
    case "chosen_software":
      body = (
        <ChosenSoftware
          value={bukku}
          onBack={() => to("software", true)}
          onConnected={(b) => {
            setBukku(b);
            to("cutover");
          }}
        />
      );
      break;
    case "cutover":
      body = (
        <Cutover
          value={cutover}
          onBack={() => to("chosen_software", true)}
          onNext={(d) => {
            setCutover(d);
            to("company");
          }}
        />
      );
      break;
    case "coa_source":
      body = (
        <ChooseChart
          software={software}
          value={chartSource}
          file={chartFile}
          onChange={setChartSource}
          onFile={setChartFile}
          onBack={() => to("software", true)}
          onNext={() => to("company")}
        />
      );
      break;
    case "company":
      body = (
        <CompanyInfo
          client={client}
          value={company}
          onChange={setCompany}
          onBack={() => to(software === "bukku" ? "cutover" : "coa_source", true)}
          onSubmit={async () => {
            const made = await createCompany({
              ...company,
              software: software || "kira",
              chart_source: chartSource,
              cutover_date: cutover,
              bukku_subdomain: bukku.subdomain,
              bukku_token: bukku.token,
              firm: client ? firm?.slug : "",
            });
            setBukku((b) => ({ ...b, token: "" }));
            setSlug(made.slug);
            setCurrentLegalEntity(made.slug);
            window.history.replaceState(null, "", entityPath(made.slug));
            to((made.onboard_step || "banks") as Step);
            onReload();
          }}
        />
      );
      break;
    case "chart_upload":
      body = <UploadChart file={chartSource === "manual" ? chartFile : null} onFileUsed={() => setChartFile(null)} onImported={() => to("banks")} />;
      break;
    case "banks":
      body = <Connect kind="banks" client={client} onNext={() => moveTo("other")} />;
      break;
    case "other":
      body = (
        <Connect
          kind="other"
          client={client}
          onBack={() => moveTo("banks", true)}
          onNext={async () => {
            const r = await activate();
            if (r.step === "invite") {
              to("invite");
              return;
            }
            setDone({ next: r.next, organization: r.organization });
            to("complete");
          }}
        />
      );
      break;
    case "invite":
      body = (
        <InviteClient onDone={(next) => reloadThenGo(onReload, next)} />
      );
      break;
    default:
      body = null;
  }

  if (step === "complete" && done) {
    return <Complete next={done.next} organization={done.organization} onLaunch={onReload} />;
  }

  // Kira shows the dark picture pane while you describe your business, and its light "product" background
  // (the pane gone) once you connect banks and other systems.
  const product = step === "banks" || step === "other";
  return (
    <main className={`ka-page kp-page ${product ? "product" : ""}`} data-step={step}>
      <div className="kp-product-bg" aria-hidden="true" />
      <section className="kp-left">
        <header className="kp-logo-row">
          <span className="ka-logo" aria-label="Kira">
            <KiraMark size={30} color="#32497f" />
            <span>Kira</span>
          </span>
          {client && firm && (
            <a className="kp-home" href={`/firm/@${firm.slug}`} onClick={(e) => { e.preventDefault(); go(`/firm/@${firm.slug}`); }}>
              <DSvgArrowNarrowLeft size={16} />
              Back to All Clients
            </a>
          )}
        </header>
        <div className="kp-stage">
          <div className={`kp-step ${back ? "back" : ""} ${step === first ? "md" : ""}`} key={step}>
            {body}
          </div>
        </div>
        <footer className="kp-soc">
          <svg width="32" height="38" viewBox="0 0 26 31" fill="none" aria-hidden="true">
            <path d="M13 1.5 2 5.6v8.3c0 7 4.7 12.9 11 15.1 6.3-2.2 11-8.1 11-15.1V5.6L13 1.5Z" stroke="#98a4bf" strokeWidth="1.6" strokeLinejoin="round" />
            <rect x="8.5" y="13.5" width="9" height="7" rx="1.5" stroke="#98a4bf" strokeWidth="1.5" />
            <path d="M10.5 13.5v-2a2.5 2.5 0 0 1 5 0v2" stroke="#98a4bf" strokeWidth="1.5" />
          </svg>
          <div>
            Kira keeps your books on your own computer, and your bank and AutoCount keys in Windows Credential Manager. <a href="#security">Learn More</a>
          </div>
        </footer>
      </section>
      <section className="kp-right" aria-hidden="true">
        {!product && (
          <div className="kp-right-art" key={`${step}:${chartSource}`}>
            <OnboardStageArt
              step={step}
              software={software}
              chartSource={chartSource}
              company={company}
              client={client}
              cutover={cutover}
            />
          </div>
        )}
      </section>
      <button type="button" className="kp-signout" onClick={onSignOut}>
        Sign Out
      </button>
      <a className="ka-assist dark kp-help" href="mailto:?subject=Kira%20help">
        Need help?
      </a>
    </main>
  );
};

// ---------------------------------------------------------------- Create your firm (Kira: CreateYourFirm)
const CreateFirm: React.FC<{ identity: PlgProps["identity"]; onCreated: (next: string) => void }> = ({ identity, onCreated }) => {
  const [f, setF] = useState({ first_name: identity.first_name || "", last_name: identity.last_name || "", firm_name: "", website: "", country: "" });
  const [legal, setLegal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = f.first_name.trim() && f.last_name.trim() && f.firm_name.trim() && f.country;
  return (
    <Card>
      <Head>Complete your firm’s profile</Head>
      <form
        className="kp-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await createFirm(f);
            onCreated(r.next);
          } catch (x) {
            setError(errorText(x));
            setBusy(false);
          }
        }}
      >
        <div className="kp-row">
          <Field label="First Name">
            <input className="kp-input" autoFocus value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} />
          </Field>
          <Field label="Last Name">
            <input className="kp-input" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} />
          </Field>
        </div>
        <Field label="Firm Name" full>
          <input className="kp-input" value={f.firm_name} onChange={(e) => setF({ ...f, firm_name: e.target.value })} />
        </Field>
        <Field label="Website" optional full>
          <input className="kp-input" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
        </Field>
        <Field label="Country" full>
          <Select label="Country" value={f.country} values={COUNTRIES} pinned={PINNED_COUNTRIES} onChange={(v) => setF({ ...f, country: v })} />
        </Field>
        <label className="kp-legal">
          <input type="checkbox" checked={legal} onChange={(e) => setLegal(e.target.checked)} />
          <span>
            I agree to Kira’s <a href="#terms">Terms of Service</a> and <a href="#privacy">Privacy Policy</a>
          </span>
        </label>
        <Problem text={error} />
        <button type="submit" className="ka-btn primary" disabled={busy || !valid || !legal}>
          {busy ? "Creating…" : "Create Firm"}
        </button>
      </form>
    </Card>
  );
};

// ---------------------------------------------------------------- How would you like to get started? (ChooseYourSoftware)
const ChooseSoftware: React.FC<{ onChoose: (s: Software) => void }> = ({ onChoose }) => (
  <Card>
    <Head>How would you like to get started?</Head>
    <div className="kp-software">
      <button type="button" className="kp-soft-btn" data-full-width onClick={() => onChoose("kira")}>
        <SoftwareTile software="kira" size="sm" />
        Start fresh with Kira
      </button>
      <p className="kp-or">or migrate from…</p>
      <button type="button" className="kp-soft-btn" data-full-width onClick={() => onChoose("bukku")}>
        <SoftwareTile software="bukku" size="sm" />
        Bukku
      </button>
    </div>
  </Card>
);

// ---------------------------------------------------------------- Import from Bukku (ChosenSoftware)
const ChosenSoftware: React.FC<{ value: { subdomain: string; token: string }; onBack: () => void; onConnected: (b: { subdomain: string; token: string; accounts: number }) => void }> = ({
  value,
  onBack,
  onConnected,
}) => {
  const [sub, setSub] = useState(value.subdomain);
  const [token, setToken] = useState(value.token);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <div className="kp-chosen">
        <Head onBack={onBack} disabled={busy} icon={<SoftwareTile software="bukku" size="md" />}>
          Import from
          <br />
          Bukku
        </Head>
        <p className="kp-text">Migrate your chart of accounts to Kira by connecting Bukku.</p>
        <form
          className="kp-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await checkBukku(sub, token);
              onConnected({ subdomain: r.subdomain, token, accounts: r.accounts });
            } catch (x) {
              setError(errorText(x) || "Bukku could not connect. Please try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Bukku address" full>
            <input className="kp-input" autoFocus placeholder="yourcompany.bukku.my" value={sub} onChange={(e) => setSub(e.target.value)} />
          </Field>
          <Field label="Access token" full>
            <input className="kp-input" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} />
          </Field>
          <p className="kp-hint">In Bukku, open Control Panel → Integrations → API Access to copy your access token.</p>
          <Problem text={error} />
          <button type="submit" className="ka-btn primary" disabled={busy || !sub.trim() || !token.trim()}>
            {busy ? "Connecting…" : "Connect Bukku"}
          </button>
        </form>
      </div>
    </Card>
  );
};

// ---------------------------------------------------------------- cutover date (Kira: CutoverDate)
const Cutover: React.FC<{ value: string; onBack: () => void; onNext: (d: string) => void }> = ({ value, onBack, onNext }) => {
  const today = new Date().toISOString().slice(0, 10);
  const [d, setD] = useState(value || `${new Date().getFullYear()}-01-01`);
  return (
    <Card>
      <Head onBack={onBack} icon={<SoftwareTile software="bukku" size="md" />}>
        When should Kira take over your books?
      </Head>
      <p className="kp-text">Bukku’s chart of accounts comes across now. Kira keeps your books from this date; your history before it stays in Bukku.</p>
      <form
        className="kp-form"
        onSubmit={(e) => {
          e.preventDefault();
          onNext(d);
        }}
      >
        <Field label="Cutover date" full>
          <input className="kp-input" type="date" max={today} value={d} onChange={(e) => setD(e.target.value)} />
        </Field>
        <p className="kp-hint">Your start date can’t be changed later.</p>
        <button type="submit" className="ka-btn primary" disabled={!d || d > today}>
          Next
        </button>
      </form>
    </Card>
  );
};

// ---------------------------------------------------------------- dropping a chart file
const CHART_FILE_TYPES = [".csv"]; // a chart is uploaded as CSV only, by click or by drop
const CHART_FILE_ACCEPT = CHART_FILE_TYPES.join(",");
const isChartFile = (f: File) => CHART_FILE_TYPES.some((t) => f.name.toLowerCase().endsWith(t));
const hasFiles = (e: { dataTransfer: DataTransfer | null }) => Array.from(e.dataTransfer?.types || []).includes("Files");

/** Lets an area take a dropped chart file (highlighted while a file is over it), and keeps a file dropped beside it
 *  from making the browser open the file and leave the sign-up. */
function useFileDrop(onFile: (f: File) => void, onWrongType: (name: string) => void) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  const props = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current += 1;
      setOver(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const f = e.dataTransfer.files?.[0];
      if (!f) return;
      if (isChartFile(f)) onFile(f);
      else onWrongType(f.name);
    },
  };
  return { over, props };
}

// ---------------------------------------------------------------- Choose your accounting categories (ChooseChartOfAccountsSource)
const CHART_OPTIONS: { kind: ChartSource; title: string; description: string; Icon: React.FC }[] = [
  {
    kind: "gifted",
    title: "Auto Create",
    description: "Let Kira create your categories for you",
    Icon: () => (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#32497f" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m5 21 1-3m0 0 3-1m-3 1-3-1m3 1 1 3M14 3l1.5 4.5L20 9l-4.5 1.5L14 15l-1.5-4.5L8 9l4.5-1.5L14 3Z" />
      </svg>
    ),
  },
  {
    kind: "manual",
    title: "Manual Upload",
    description: "Upload your own custom categories from a CSV",
    Icon: () => <DSvgUpload01 size={24} />,
  },
];

const ChooseChart: React.FC<{
  software: Software | "";
  value: ChartSource;
  file: File | null;
  onChange: (v: ChartSource) => void;
  onFile: (f: File | null) => void;
  onBack: () => void;
  onNext: () => void;
}> = ({ software, value, file, onChange, onFile, onBack, onNext }) => {
  const options = software === "kira" || !software ? CHART_OPTIONS : [...CHART_OPTIONS].reverse();
  // Clicking Manual Upload opens the file window straight away; the file is read after the company profile, when
  // the business exists. Closing the window keeps Manual Upload chosen, with Upload CSV on the later screen.
  // A CSV dragged onto Manual Upload chooses it too.
  const fileInput = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState<string | null>(null);
  const take = (f: File) => {
    if (!isChartFile(f)) {
      setWrong(`${f.name} isn’t a CSV file. Choose a .csv file.`);
      return;
    }
    setWrong(null);
    onChange("manual");
    onFile(f);
  };
  const drop = useFileDrop(take, (name) => setWrong(`${name} isn’t a CSV file. Choose a .csv file.`));
  return (
    <Card>
      <Head onBack={onBack} icon={<SoftwareTile software={software || "kira"} size="md" />}>
        Choose your accounting categories
      </Head>
      <p className="kp-text">
        Configure categories now and import or sync transactions later.{" "}
        <a className="kp-learn" href="#categories">
          Learn more ↗
        </a>
      </p>
      <form
        className="kp-form"
        onSubmit={(e) => {
          e.preventDefault();
          onNext();
        }}
      >
        <div className="kp-options" role="radiogroup" aria-label="Chart of accounts">
          {options.map((o) => (
            <label
              key={o.kind}
              className={`kp-option ${value === o.kind ? "selected" : ""} ${o.kind === "manual" && drop.over ? "kp-drop-over" : ""}`}
              htmlFor={`coa-${o.kind}`}
              {...(o.kind === "manual" ? drop.props : {})}
            >
              <span className="kp-option-row">
                <input
                  type="radio"
                  id={`coa-${o.kind}`}
                  name="chart-of-accounts-source"
                  value={o.kind}
                  checked={value === o.kind}
                  onChange={() => onChange(o.kind)}
                  onClick={() => o.kind === "manual" && fileInput.current?.click()}
                />
                <span className="kp-option-icon">
                  <o.Icon />
                </span>
                <span className="kp-option-text">
                  <b className="option-title">{o.title}</b>
                  <span className="option-description">
                    {o.kind === "manual" && drop.over ? (
                      "Drop your file here"
                    ) : o.kind === "manual" && file ? (
                      <>
                        <b className="kp-option-file">{file.name}</b> selected. Click or drop to choose another file.
                      </>
                    ) : o.kind === "manual" ? (
                      "Upload your own custom categories from a CSV. Click to choose a file, or drop one here."
                    ) : (
                      o.description
                    )}
                  </span>
                </span>
              </span>
            </label>
          ))}
        </div>
        {wrong && (
          <div className="kp-import-error" role="alert">
            <b>{wrong}</b>
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept={CHART_FILE_ACCEPT}
          hidden
          aria-label="Chart of accounts file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) take(f);
            e.target.value = "";
          }}
        />
        <button type="submit" className="ka-btn primary">
          Next
        </button>
      </form>
    </Card>
  );
};

// ---------------------------------------------------------------- Complete your company profile (CompanyInfo)
const CompanyInfo: React.FC<{ client: boolean; value: CompanyForm; onChange: (v: CompanyForm) => void; onBack: () => void; onSubmit: () => Promise<void> }> = ({
  client,
  value,
  onChange,
  onBack,
  onSubmit,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const set = (k: keyof CompanyForm, v: any) => {
    onChange({ ...value, [k]: v });
    setError(null);
  };
  const missing = client
    ? !value.company_name.trim() || !value.country
    : !value.first_name.trim() || !value.last_name.trim() || !value.company_name.trim() || !value.country || !value.business_types.length;
  return (
    <Card>
      <Head onBack={onBack} disabled={busy}>
        {client ? "Complete your client’s profile" : "Complete your company profile"}
      </Head>
      <form
        className="kp-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setTried(true);
          if (missing) {
            setError("Please fill out all required fields");
            return;
          }
          setBusy(true);
          try {
            await onSubmit();
          } catch (x) {
            setError(errorText(x));
            setBusy(false);
          }
        }}
      >
        {!client && (
          <div className="kp-row">
            <Field label="First Name" invalid={tried && !value.first_name.trim()}>
              <input className="kp-input" autoFocus value={value.first_name} onChange={(e) => set("first_name", e.target.value)} />
            </Field>
            <Field label="Last Name" invalid={tried && !value.last_name.trim()}>
              <input className="kp-input" value={value.last_name} onChange={(e) => set("last_name", e.target.value)} />
            </Field>
          </div>
        )}
        <Field label="Company Name" full invalid={tried && !value.company_name.trim()}>
          <input className="kp-input" autoFocus={client} value={value.company_name} onChange={(e) => set("company_name", e.target.value)} />
        </Field>
        {!client && (
          <Field label="Website" optional full>
            <input className="kp-input" value={value.website} onChange={(e) => set("website", e.target.value)} />
          </Field>
        )}
        <div className="kp-row">
          <Field label="Country" full={client} invalid={tried && !value.country}>
            <Select label="Country" value={value.country} values={COUNTRIES} pinned={PINNED_COUNTRIES} invalid={tried && !value.country} onChange={(v) => set("country", v)} />
          </Field>
          {!client && (
            <Field label="Phone" optional>
              <input className="kp-input" type="tel" value={value.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
          )}
        </div>
        {!client && (
          <Field label="Business Type" full invalid={tried && !value.business_types.length}>
            <MultiSelect label="Business Type" values={value.business_types} items={BUSINESS_TYPES} invalid={tried && !value.business_types.length} onChange={(v) => set("business_types", v)} />
          </Field>
        )}
        <Problem text={error} />
        <button type="submit" className="ka-btn primary" disabled={busy}>
          {busy ? "Setting up…" : "Next"}
        </button>
      </form>
    </Card>
  );
};

// ---------------------------------------------------------------- Import specific categories (UploadChartOfAccounts)
const UploadChart: React.FC<{ file?: File | null; onFileUsed?: () => void; onImported: () => void }> = ({ file, onFileUsed, onImported }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ filename: string; accounts: PreviewAccount[] } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const used = useRef(false);
  const drop = useFileDrop(
    (f) => {
      if (!busy) pick(f);
    },
    (name) => setError(`${name} isn’t a CSV file. Choose a .csv file.`)
  );
  useEffect(() => {
    // A file picked on "Choose your accounting categories" is read straight away; otherwise an earlier upload's
    // preview comes back (resuming).
    if (file) {
      if (used.current) return; // React's development double-run
      used.current = true;
      onFileUsed?.();
      pick(file);
      return;
    }
    readOnboardState()
      .then((s) => s.chart?.preview?.length && setPreview({ filename: s.chart.filename, accounts: s.chart.preview }))
      .catch(() => undefined);
  }, []);
  async function pick(file: File | undefined) {
    if (!file) return;
    if (!isChartFile(file)) {
      setError(`${file.name} isn’t a CSV file. Choose a .csv file.`);
      if (input.current) input.current.value = "";
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = await uploadChart(file.name, await fileBase64(file));
      setPreview({ filename: s.chart?.filename || file.name, accounts: s.chart?.preview || [] });
    } catch (x) {
      setError(errorText(x) || "Something went wrong while importing categories. Please try again.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <Card>
      <Head icon={<SoftwareTile software="kira" size="md" />}>Import specific categories</Head>
      <p className="kp-text">
        Start with specific categories from another ledger by uploading a CSV.{" "}
        <a className="kp-learn" href="#categories">
          <b>Learn more ↗</b>
        </a>
      </p>
      <div className="kp-stack">
        <a className="ka-btn secondary" href="/api/onboard/chart/template" download>
          Download Template
        </a>
        <button
          type="button"
          className={`ka-btn primary ${drop.over ? "kp-drop-over" : ""}`}
          aria-label="Import categories from CSV file"
          disabled={busy}
          onClick={() => input.current?.click()}
          {...drop.props}
        >
          {busy ? "Reading…" : drop.over ? "Drop to upload" : "Upload CSV"}
        </button>
        <input ref={input} type="file" accept={CHART_FILE_ACCEPT} hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      <p className="kp-hint kp-drop-hint">Or drop a CSV file on Upload CSV.</p>
      {error && (
        <div className="kp-import-error" role="alert" aria-live="assertive">
          <b>{error}</b>
        </div>
      )}
      {preview && (
        <ChartPreview
          preview={preview}
          onCancel={() => {
            discardChart().catch(() => undefined);
            setPreview(null);
          }}
          onImport={async (removed) => {
            try {
              await approveChart(removed);
              onImported();
            } catch (x) {
              setPreview(null);
              setError(errorText(x) || "Something went wrong while importing categories. Please try again.");
            }
          }}
        />
      )}
    </Card>
  );
};

const ChartPreview: React.FC<{ preview: { filename: string; accounts: PreviewAccount[] }; onCancel: () => void; onImport: (removed: string[]) => Promise<void> }> = ({
  preview,
  onCancel,
  onImport,
}) => {
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const kept = preview.accounts.length - removed.length;
  return (
    <div className="kp-modal-wrap" role="dialog" aria-modal="true" aria-labelledby="kp-preview-title">
      <div className="kp-modal">
        <div className="kp-modal-head">
          <h2 id="kp-preview-title">Review your categories</h2>
          <button type="button" className="kp-icon-btn" aria-label="Close" onClick={onCancel} disabled={busy}>
            <DSvgXClose size={20} />
          </button>
        </div>
        <p className="kp-text">
          From <b>{preview.filename}</b>. Untick anything you don’t want; Kira adds Accounts Receivable, Accounts Payable, Retained Earnings and the uncategorized
          categories if your file has none.
        </p>
        <div className="kp-preview-list">
          <div className="kp-preview-row head">
            <span />
            <span>Number</span>
            <span>Name</span>
            <span>Type</span>
          </div>
          {preview.accounts.map((a) => {
            const on = !removed.includes(a.id);
            return (
              <label key={a.id} className={`kp-preview-row ${a.parent_id ? "child" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => setRemoved((r) => (on ? [...r, a.id] : r.filter((x) => x !== a.id)))} />
                <span>{a.number}</span>
                <span>{a.name}</span>
                <span>{a.type_label}</span>
              </label>
            );
          })}
        </div>
        <div className="kp-modal-foot">
          <button type="button" className="ka-btn secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="ka-btn primary"
            disabled={busy || kept === 0}
            onClick={async () => {
              setBusy(true);
              await onImport(removed);
              setBusy(false);
            }}
          >
            {busy ? "Importing…" : `Import ${kept} Categor${kept === 1 ? "y" : "ies"}`}
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Connect your banks & credit cards / other financial systems
const Connect: React.FC<{ kind: "banks" | "other"; client: boolean; onBack?: () => void; onNext: () => Promise<void> }> = ({ kind, client, onBack, onNext }) => {
  const [rows, setRows] = useState<ConnectionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<"rhb" | "autocount" | null>(null);
  const [institution, setInstitution] = useState<Institution | null>(null);
  const load = () =>
    readConnections()
      .then((c) => setRows(kind === "banks" ? c.banks : c.other))
      .catch((e) => setError(errorText(e)));
  useEffect(() => {
    load();
    if (kind === "banks") listInstitutions().then((l) => setInstitution(l[0] || null), () => setInstitution(null));
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const connected = !!rows?.some((r) => r.connected);
  const banks = kind === "banks";
  const title = banks ? (client ? "Connect your client’s banks & cards" : "Connect your banks & credit cards") : "Connect other financial systems";
  const description = banks
    ? `Kira will automatically sync and categorize ${client ? "their" : "your"} transactions. Kira connects to RHB Bank.`
    : "Optionally enable Kira to sync and book data from payroll providers and other accounting systems.";
  const skip = banks && !connected;
  return (
    <>
      <Card>
        {onBack && (
          <button type="button" className="kp-back" onClick={onBack} disabled={busy}>
            <DSvgArrowNarrowLeft size={20} />
            Back
          </button>
        )}
        <div className="kp-q">
          <h1 className="kp-title">
            <span>{title}</span>
          </h1>
          <p className="kp-text">{description}</p>
        </div>
        <div className="kp-conn-list">
          {!rows
            ? Array.from({ length: banks ? 1 : 1 }, (_, i) => <div key={i} className="kp-skeleton" />)
            : rows.map((r) => (
                <div key={r.key} className="kp-conn" data-connected={r.connected || undefined}>
                  <div className="kp-conn-main">
                    {r.key === "rhb" ? <RhbTile size={32} /> : <AutoCountTile size={32} />}
                    <div className="kp-conn-text">
                      <span>{r.name}</span>
                      {r.company && <small>{r.company}</small>}
                      {!r.connected && r.status === "error" && <small className="bad">Needs attention</small>}
                    </div>
                  </div>
                  {r.connected ? (
                    <span className="kp-conn-done" aria-label={`${r.name} Connected`}>
                      <DSvgCheckCircle size={24} />
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="kp-conn-btn"
                      disabled={r.key === "rhb" && !institution}
                      onClick={() => setDialog(r.key === "rhb" ? "rhb" : "autocount")}
                    >
                      Connect
                    </button>
                  )}
                </div>
              ))}
        </div>
        <Problem text={error} />
        <button
          type="button"
          className={`ka-btn ${skip ? "secondary" : "primary"}`}
          disabled={busy || !rows}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await onNext();
            } catch (x) {
              setError(errorText(x));
              setBusy(false);
            }
          }}
        >
          {busy ? (banks ? "Next" : "Activating…") : skip ? (client ? "I don’t have account access" : "Skip") : banks ? "Next" : "Activate Kira"}
        </button>
      </Card>
      {dialog === "rhb" && institution && (
        <ConnectBankDialog
          institution={institution}
          mode="connect"
          onClose={() => setDialog(null)}
          onFinished={() => {
            setDialog(null);
            load();
          }}
        />
      )}
      {dialog === "autocount" && (
        <ConnectAutoCountDialog
          onClose={() => setDialog(null)}
          onConnected={() => {
            setDialog(null);
            load();
          }}
        />
      )}
    </>
  );
};

// ---------------------------------------------------------------- Invite your client (a firm's client)
const InviteClient: React.FC<{ onDone: (next: string) => void }> = ({ onDone }) => {
  const [f, setF] = useState({ first_name: "", last_name: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(body: typeof f) {
    setBusy(true);
    setError(null);
    try {
      const r = await saveClientContact(body);
      onDone(r.next);
    } catch (x) {
      setError(errorText(x));
      setBusy(false);
    }
  }
  return (
    <Card>
      <Head>Invite your client</Head>
      <p className="kp-text">Who do you keep these books for? Kira shows them on your client list. Give them access later from the client’s Settings → Team.</p>
      <form
        className="kp-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(f);
        }}
      >
        <div className="kp-row">
          <Field label="First Name">
            <input className="kp-input" autoFocus value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} />
          </Field>
          <Field label="Last Name">
            <input className="kp-input" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} />
          </Field>
        </div>
        <Field label="Email" full>
          <input className="kp-input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Problem text={error} />
        <div className="kp-stack">
          <button type="submit" className="ka-btn primary" disabled={busy || !f.first_name.trim() || !f.last_name.trim() || !f.email.trim()}>
            Add Client
          </button>
          <button type="button" className="ka-btn secondary" disabled={busy} onClick={() => save({ first_name: "", last_name: "", email: "" })}>
            Skip for now
          </button>
        </div>
      </form>
    </Card>
  );
};

// ---------------------------------------------------------------- Good news! Your dashboard is ready! (OperatorOnboardingComplete)
const Complete: React.FC<{ next: string; organization?: string; onLaunch: () => unknown }> = ({ next, organization, onLaunch }) => {
  // Kira: particles spell "Building Your Dashboard.", regroup into the logo (green), the bottom glow rises, then
  // "Good news! Your dashboard is ready!". Kira's books are ready at once, so the waits are shorter.
  const [phase, setPhase] = useState<ParticlePhase>("text");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const a = window.setTimeout(() => setPhase("logo"), 5200);
    const b = window.setTimeout(() => setReady(true), 7400);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, []);
  return (
    <main className="kp-done" data-show-bottom-glow={phase === "logo" || undefined}>
      <ParticleScene phase={phase} />
      {ready && (
        <div className="kp-done-dialog" role="alertdialog" aria-labelledby="kp-done-title">
          <div className="kp-done-inner">
            <p id="kp-done-title" className="kp-done-text">
              Good news! Your dashboard is ready!
            </p>
            <button
              type="button"
              className="kp-launch"
              onClick={() => reloadThenGo(onLaunch, next)}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#223358" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09ZM12 15l-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2Z" />
              </svg>
              Launch Kira
            </button>
            {organization && (
              <a
                className="kp-view-org"
                href={`/organization/@${organization}`}
                onClick={(e) => {
                  e.preventDefault();
                  reloadThenGo(onLaunch, `/organization/@${organization}`);
                }}
              >
                View Organization
              </a>
            )}
          </div>
        </div>
      )}
    </main>
  );
};

// ---------------------------------------------------------------- the right-hand pane (Kira's own pictures of each step)
/** A value that fades in from a 2px blur whenever it changes (Kira' animated profile text); a bar until set. */
const Live: React.FC<{ text: string; width?: number }> = ({ text, width = 140 }) =>
  text ? (
    <span className="kp-live" key={text}>
      {text}
    </span>
  ) : (
    <span className="kp-bar" style={{ width }} />
  );

const StepArt: React.FC<{ step: Step; software: Software | ""; chartSource: ChartSource; company: CompanyForm; client: boolean }> = ({ step, software, chartSource, company, client }) => {
  if (step === "company" || step === "firm") {
    return (
      <div className="kp-art kp-profile-art">
        <div className="kp-pc">
          <div className="kp-pc-top">
            <span className="kp-pc-logo">
              <Live text={(company.company_name || "").slice(0, 1).toUpperCase()} width={28} />
            </span>
            <div>
              <b>
                <Live text={company.company_name} width={220} />
              </b>
              <span>
                <Live text={company.website} width={120} />
              </span>
            </div>
          </div>
          <div className="kp-pc-body">
            <div className="kp-pc-line">
              <small>Contact</small>
              <span>
                <Live text={[company.first_name, company.last_name].filter(Boolean).join(" ")} />
              </span>
            </div>
            <div className="kp-pc-line">
              <small>Location</small>
              <span>
                <Live text={company.country} width={100} />
              </span>
            </div>
            <div className="kp-pc-line">
              <small>Phone</small>
              <span>
                <Live text={company.phone} width={120} />
              </span>
            </div>
            <div className="kp-pc-tags">
              {company.business_types.length ? (
                company.business_types.map((t) => (
                  <i key={t} className="kp-live">
                    {t}
                  </i>
                ))
              ) : (
                <span className="kp-bar" style={{ width: 90, height: 22 }} />
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }
  const rows: [string, string][] =
    step === "invite"
      ? [["Your client", "on your client list"], ["Books", "set up"], ["Banks & AutoCount", "ready to connect"]]
      : step === "banks"
      ? [["RHB Bank", "Savings · syncing"], ["RHB Bank", "Current · syncing"], ["Credit card", "categorized"]]
      : step === "other"
      ? [["AutoCount Cloud Accounting", "Payroll journals"], ["EPF · SOCSO · EIS", "booked"], ["Salaries", "booked"]]
      : step === "chart_upload" || (step === "coa_source" && chartSource === "manual")
      ? [["categories.csv", "Number, Name, Type"], ["1000 · Bank", "Asset"], ["4000 · Sales", "Income"]]
      : step === "coa_source"
      ? [["Assets", "Bank Accounts · Receivables"], ["Income", "Sales · Other Income"], ["Expenses", "Payroll · Facilities"]]
      : software === "bukku" || step === "chosen_software" || step === "cutover"
      ? [["Bukku", "Chart of accounts"], ["Cutover date", "Kira takes over"], ["Kira", "Your books from here"]]
      : [["Start fresh", "Kira’s starting chart"], ["Bukku", "Bring your chart across"], ["Kira", "Books kept for you"]];
  return (
    <div className="kp-art">
      <div className="kp-art-card">
        <div className="kp-art-head">
          <span className="kp-art-mark">
            <KiraMark size={18} color="#00ffbe" />
          </span>
          <b>
            {step === "banks"
              ? "Banks & Cards"
              : step === "other"
              ? "Other financial systems"
              : step === "invite"
              ? "All Clients"
              : step === "software" || step === "chosen_software" || step === "cutover"
              ? "Get started"
              : "Categories"}
          </b>
        </div>
        {rows.map(([a, b], i) => (
          <div key={i} className="kp-art-row" style={{ animationDelay: `${i * 90}ms` }}>
            <span className="kp-art-dot" />
            <span className="kp-art-name">{a}</span>
            <span className="kp-art-meta">{b}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default PlgOnboard;
