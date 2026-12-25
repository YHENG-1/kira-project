// Signing in and signing up pages for Kira:
//   /login            "Sign in to Kira": email → Continue with Email (a one-time link is emailed), OR, Continue with Google
//   /start            "Create your Kira account" on the framed blue panel; /join/business the same on Kira' split page
//   check your email  "Please check your email! We sent an email to …"
//   /login/link       the link from the email: signs in, then on to the books, or /welcome for someone new
//   /join/business    Kira' PLG sign-up once signed in (onboard/PlgOnboard.tsx): software, categories, company
//                     profile, banks & cards, other financial systems; /join/accountant makes an accounting firm
//   /firm/@firm       a firm's client list (org/OrgApp.tsx in firm mode); /firm/@firm/new/client adds a client
// There are no passwords. Before email is set up, the computer running Kira can open the email from the check screen.
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BootScreen } from "./BootScreen";
import { api, ApiError, closeSubscriptions, getKiraAvatarColor, setCurrentLegalEntity, SIGNED_OUT_EVENT } from "../api";
import { KiraArchitectureProvider } from "../core";
import { setWorkspaceSlug } from "../routing";
import { SvgGoogle, SvgMail01 } from "./KiraUI";
import { KiraMark } from "./KiraMark";
import "./auth-pages.css";

const App = lazy(() => import("../App").then((m) => ({ default: m.App })));
const OrgApp = lazy(() => import("../org/OrgApp").then((m) => ({ default: m.OrgApp })));
const MyDashboard = lazy(() => import("../org/OrgApp").then((m) => ({ default: m.MyDashboard })));
const KiraEmailPage = lazy(() => import("../org/OrgApp").then((m) => ({ default: m.KiraEmailPage })));
const PlgOnboard = lazy(() => import("../onboard/PlgOnboard"));

export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  role: "admin" | "member" | "readonly";
}

export interface LegalEntityInfo {
  slug: string;
  name: string;
  role: "admin" | "member";
  setup: "choose" | "importing" | "done";
  ledger_source: string;
  organization?: string;
  organization_kind?: OrganizationKind | "";
  onboard_step?: string;
  /** The accounting firm keeping these books, if any. */
  firm?: string;
  /** Kira' isAffiliatedSession: reached through the firm's affiliation, not as one of the client's own team. */
  affiliated?: boolean;
  /** Kira' Invitations permission on the client (a firm Admin / Account Manager who is Admin on it). */
  can_invite_client?: boolean;
}

/** Kira' OrganizationKind: Operator (shown as "Business") or AccountingFirm. */
export type OrganizationKind = "operator" | "accounting_firm";

export interface OrganizationInfo {
  slug: string;
  name: string;
  kind: OrganizationKind;
  role: "admin" | "readonly";
  icon?: string;
}

export interface Identity {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  name: string;
}

interface Status {
  user: CurrentUser | null;
  identity: Identity | null;
  legal_entities: LegalEntityInfo[];
  legal_entity: LegalEntityInfo | null;
  organizations?: OrganizationInfo[];
  email_ready: boolean;
  google_ready?: boolean;
}

// Continue with Google works once a Kira admin has entered a Google client (/kira/email).
let GOOGLE_READY = false;
const GOOGLE_PROBLEMS: Record<string, string> = {
  not_configured: "Continue with Google isn’t set up in Kira yet. Continue with Email instead.",
  expired: "That Google sign-in took too long. Please try again.",
  access_denied: "Google sign-in was cancelled.",
  cancelled: "Google sign-in was cancelled.",
  token_refused: "Google didn’t confirm the sign-in. Please try again.",
  unverified: "Google couldn’t confirm that email address.",
};

const EMAIL_PATTERN =
  /^[a-zA-Z0-9][a-zA-Z0-9.!#$%&'*+=?^_`{|}~/-]*@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : "Kira can't reach its server. Check that it's running.");

function go(path: string, replace = false) {
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

const PUBLIC_PATHS = ["/login", "/start", "/join", "/join/business", "/join/accountant", "/join/invite", "/signup", "/welcome", "/login/link", "/start/setup", "/onboard/join"];
const ORG_PATH = /^\/organization\/@([a-z0-9-]+)/;
const FIRM_PATH = /^\/firm\/@([a-z0-9-]+)(\/new\/client(?:\/@([a-z0-9-]+))?)?/;
const JOIN_PATH = /^\/join\/business(?:\/@([a-z0-9-]+))?\/?$/;

export const AuthGate: React.FC = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const path = usePath();

  const load = useCallback(() => {
    setLoadError(null);
    // Who is signed in may have just changed, and the live connection belongs to whoever opened it.
    closeSubscriptions();
    const attemptFetch = (attempt: number): Promise<void> =>
      api<Status>("/api/auth/status")
        .then((st) => {
          GOOGLE_READY = !!st.google_ready;
          // Committed at once, so a navigation that waits on this load (sign-up's last steps) is routed with it.
          flushSync(() => setStatus(st));
        })
        .catch((e) => {
          const transient = !(e instanceof ApiError) || e.status >= 500 || e.status === 0;
          if (transient && attempt < 10) {
            return new Promise<void>((resolve) => {
              window.setTimeout(() => {
                attemptFetch(attempt + 1).then(resolve);
              }, 800);
            });
          }
          setLoadError(errorText(e));
        });
    return attemptFetch(0);
  }, []);

  useEffect(() => {
    load();
    window.addEventListener(SIGNED_OUT_EVENT, load);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, load);
  }, [load]);

  async function signOut() {
    await api("/api/auth/logout", { method: "POST" });
    setCurrentLegalEntity("");
    go("/login", true);
    load();
  }

  // The business in the address, when the person belongs to it; else the one they last used.
  const legalEntity = useMemo(() => {
    if (!status?.identity) return null;
    const m = window.location.pathname.match(/^\/@([a-z0-9-]+)/);
    const named = m && status.legal_entities.find((b) => b.slug === m[1]);
    return named || status.legal_entity || status.legal_entities[0] || null;
  }, [status, path]);

  const orgPath = path.match(ORG_PATH);
  // Pages a signed-in person stays on instead of being sent to their books. An invitation link is one: someone already
  // signed in sees Kira' "Trying to switch accounts?" there, so opening another person's invite never signs them over.
  const signingUp =
    path.startsWith("/join") ||
    path.startsWith("/firm/") ||
    path === "/welcome" ||
    path === "/me" ||
    path === "/kira/email" ||
    path === "/start/setup" ||
    path === "/onboard/join";
  useEffect(() => {
    if (!legalEntity || orgPath || signingUp) return;
    setCurrentLegalEntity(legalEntity.slug);
    setWorkspaceSlug(legalEntity.slug);
    if (!window.location.pathname.startsWith(`/@${legalEntity.slug}`)) {
      go(`/@${legalEntity.slug}/home`, true);
    }
  }, [legalEntity?.slug, !!orgPath, signingUp]);

  if (path === "/login/link") return <MagicLinkLanding onSignedIn={load} />;
  // Kira' invitation (/onboard/join?t= → /start/setup?t=); Kira's earlier links used /welcome?t= and /join/invite?token=.
  if (
    path === "/join/invite" ||
    ((path === "/welcome" || path === "/start/setup" || path === "/onboard/join") && new URLSearchParams(window.location.search).get("t"))
  )
    return <InviteLanding onSignedIn={load} />;

  if (loadError) {
    return (
      <GlowPage>
        <h1 className="ka-title">Can’t connect</h1>
        <p className="ka-note">{loadError}</p>
        <button type="button" className="ka-btn primary" onClick={load}>
          Try Again
        </button>
      </GlowPage>
    );
  }
  if (!status) return <BootScreen />;

  if (!status.identity) {
    if (path === "/start") return <SignUp layout="panel" onDone={load} />;
    if (path === "/join" || path === "/join/business") return <SignUp layout="split" onDone={load} />;
    if (path === "/join/accountant") return <SignUp layout="split" firm onDone={load} />;
    if (path === "/welcome" || path === "/signup") return <Welcome identity={null} onCreated={load} />;
    if (path !== "/login") window.history.replaceState(null, "", "/login");
    return <SignIn onDone={load} />;
  }

  const identity = status.identity;
  const plg = (mode: "business" | "accountant" | "client", entity?: LegalEntityInfo | null, firm?: OrganizationInfo | null) => (
    <Suspense fallback={<BootScreen />}>
      <PlgOnboard
        key={`${mode}:${firm?.slug || ""}`}
        mode={mode}
        identity={identity}
        entity={entity ? { slug: entity.slug, name: entity.name, onboard_step: entity.onboard_step || "" } : null}
        firm={firm ? { slug: firm.slug, name: firm.name } : null}
        onReload={load}
        onSignOut={signOut}
      />
    </Suspense>
  );
  // Kira's own email settings (only a Kira admin's request succeeds; no menu links here).
  if (path === "/kira/email")
    return (
      <Suspense fallback={<BootScreen />}>
        <KiraEmailPage />
      </Suspense>
    );
  // Kira' My Dashboard: every organization the person is on, with Launch.
  if (path === "/me")
    return (
      <Suspense fallback={<BootScreen />}>
        <MyDashboard onSignOut={signOut} />
      </Suspense>
    );
  const firms = (status.organizations || []).filter((o) => o.kind === "accounting_firm");
  const firmPath = path.match(FIRM_PATH);
  if (firmPath) {
    const firm = firms.find((o) => o.slug === firmPath[1]);
    if (firm && firmPath[2]) {
      const client = firmPath[3] ? status.legal_entities.find((b) => b.slug === firmPath[3]) : null;
      if (client && !client.onboard_step) {
        go(`/firm/@${firm.slug}`, true);
        return <BootScreen />;
      }
      return plg("client", client, firm);
    }
    if (firm) {
      return (
        <Suspense fallback={<BootScreen />}>
          <OrgApp
            key={`firm:${firm.slug}`}
            orgSlug={firm.slug}
            firm
            path={path}
            status={{ identity: status.identity, organizations: status.organizations || [], legal_entities: status.legal_entities }}
            onSignOut={signOut}
          />
        </Suspense>
      );
    }
  }
  if (path === "/join/accountant") return plg("accountant");
  const joinPath = path.match(JOIN_PATH);
  if (joinPath || path === "/welcome" || path === "/onboard/company") {
    const entity = joinPath?.[1] ? status.legal_entities.find((b) => b.slug === joinPath[1]) : null;
    if (entity && !entity.onboard_step) {
      go(`/@${entity.slug}/home`, true);
      return <BootScreen />;
    }
    if (!joinPath) window.history.replaceState(null, "", "/join/business");
    return plg("business", entity);
  }
  // A business still signing up resumes its step (Kira' checkpoint); a firm's clients are set up from the firm.
  const unfinished = status.legal_entities.find((b) => b.onboard_step && b.organization_kind !== "accounting_firm");
  if (unfinished && !orgPath) {
    window.history.replaceState(null, "", `/join/business/@${unfinished.slug}`);
    return plg("business", unfinished);
  }

  if (orgPath && status.organizations?.some((o) => o.slug === orgPath[1])) {
    return (
      <Suspense fallback={<BootScreen />}>
        <OrgApp
          key={orgPath[1]}
          orgSlug={orgPath[1]}
          path={path}
          status={{ identity: status.identity, organizations: status.organizations || [], legal_entities: status.legal_entities }}
          onSignOut={signOut}
        />
      </Suspense>
    );
  }

  if (!legalEntity) {
    if (firms.length) {
      go(`/firm/@${firms[0].slug}`, true);
      return <BootScreen />;
    }
    window.history.replaceState(null, "", "/join/business");
    return plg("business");
  }

  if (!status.user || status.user && status.legal_entity?.slug !== legalEntity.slug) {
    // The address named another of their businesses: switch to it, then read who they are there.
    api("/api/auth/switch", { method: "POST", body: JSON.stringify({ slug: legalEntity.slug }) }).then(load, load);
    return <BootScreen />;
  }

  return (
    <KiraArchitectureProvider user={status.user}>
      <Suspense fallback={<BootScreen />}>
        <App
          key={legalEntity.slug}
          user={status.user}
          legalEntity={legalEntity}
          legalEntities={status.legal_entities}
          organizations={status.organizations || []}
          onLegalEntityChanged={load}
          onSignOut={signOut}
        />
      </Suspense>
    </KiraArchitectureProvider>
  );
};

// ---------------------------------------------------------------- page frames
const KiraLogo: React.FC<{ light?: boolean }> = ({ light }) => (
  <a className={`ka-logo ${light ? "light" : ""}`} href="/login" aria-label="Kira">
    <KiraMark size={30} color={light ? "#ffffff" : "#32497f"} />
    <span>Kira</span>
  </a>
);

const Footer: React.FC = () => (
  <footer className="ka-footer">
    <div>© {new Date().getFullYear()} Kira</div>
    <div>Kira runs on your own computer; your books stay with you.</div>
    <div>
      <a href="#terms">Terms of Service</a>
      <a href="#privacy">Privacy Policy</a>
    </div>
  </footer>
);

/** Kira' glass card: a 390px frame (white 30%, white border, radius 24, soft shadow) around a white-70% card. */
const Biscuit: React.FC<{ wide?: boolean; children: React.ReactNode; className?: string }> = ({ wide, children, className }) => (
  <div className={`ka-biscuit-wrap ${wide ? "wide" : ""} ${className || ""}`}>
    <div className="ka-glow" aria-hidden="true" />
    <div className="ka-biscuit">
      <div className="ka-card">{children}</div>
    </div>
  </div>
);

/** /login and /welcome: white page, logo top-left, the card in a coloured glow, footer. */
const GlowPage: React.FC<{ topRight?: React.ReactNode; wide?: boolean; children: React.ReactNode }> = ({ topRight, wide, children }) => (
  <main className="ka-page glow">
    <header className="ka-top">
      <KiraLogo />
      {topRight}
    </header>
    <div className="ka-stage">
      <Biscuit wide={wide}>{children}</Biscuit>
    </div>
    <Footer />
  </main>
);

const Assistance: React.FC<{ dark?: boolean }> = ({ dark }) => (
  <a className={`ka-assist ${dark ? "dark" : ""}`} href="mailto:?subject=Kira%20help">
    Need Assistance?
  </a>
);

const Soc: React.FC = () => (
  <div className="ka-soc">
    <svg width="26" height="31" viewBox="0 0 26 31" fill="none" aria-hidden="true">
      <path d="M13 1.5 2 5.6v8.3c0 7 4.7 12.9 11 15.1 6.3-2.2 11-8.1 11-15.1V5.6L13 1.5Z" stroke="#32497f" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="8.5" y="13.5" width="9" height="7" rx="1.5" stroke="#32497f" strokeWidth="1.5" />
      <path d="M10.5 13.5v-2a2.5 2.5 0 0 1 5 0v2" stroke="#32497f" strokeWidth="1.5" />
    </svg>
    <span>
      Kira keeps your books on your own computer, and signs you in with one-time links instead of passwords. <a href="#security">Learn More</a>
    </span>
  </div>
);

// ---------------------------------------------------------------- the email form (sign in and sign up)
type Sent = { email: string; sent: boolean; outbox_id?: number; error?: string };

const EmailForm: React.FC<{
  purpose: "login" | "signup" | "signup_firm";
  title: string;
  placeholder: string;
  inputStyle?: "light";
  terms?: boolean;
  onSent: (s: Sent) => void;
}> = ({ purpose, title, placeholder, inputStyle, terms, onSent }) => {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; code?: string } | null>(null);
  const [note, setNote] = useState<string | null>(() => {
    const code = new URLSearchParams(window.location.search).get("google");
    return code ? GOOGLE_PROBLEMS[code] || "Google sign-in didn’t work. Please try again." : null;
  });
  const valid = EMAIL_PATTERN.test(email.trim());

  async function send(p: "login" | "signup" | "signup_firm" = purpose) {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/auth/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), purpose: p }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setProblem({ text: body.detail || "Something went wrong. Please try again.", code: body.code });
        return;
      }
      onSent(body);
    } catch {
      setProblem({ text: "Something went wrong. Please try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="ka-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !busy) send();
      }}
    >
      <h1 className="ka-title">{title}</h1>
      <input
        className={`ka-input ${inputStyle || ""}`}
        type="email"
        autoComplete="email"
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        value={email}
        onChange={(e) => {
          setEmail(e.target.value);
          setProblem(null);
        }}
      />
      <button type="submit" className={`ka-btn email ${valid ? "ready" : ""}`} disabled={!valid || busy}>
        <span className="ka-ico"><SvgMail01 /></span>
        <span>{busy ? "Sending…" : "Continue with Email"}</span>
      </button>
      {problem && (
        <div className="ka-problem" role="alert">
          <b>{problem.code === "already_registered" ? "This email is already registered" : problem.text}</b>
          {problem.code === "already_registered" && (
            <>
              <span>We can email you a link to sign in.</span>
              <button type="button" className="ka-link" onClick={() => send("login")}>
                Email me a link
              </button>
            </>
          )}
          {problem.code === "no_account" && (
            <button type="button" className="ka-link" onClick={() => go("/start")}>
              Create an account
            </button>
          )}
        </div>
      )}
      <div className="ka-or">OR</div>
      <button
        type="button"
        className="ka-btn google"
        onClick={() =>
          GOOGLE_READY ? window.location.assign(`/api/auth/google/start?purpose=${purpose}`) : setNote(GOOGLE_PROBLEMS.not_configured)
        }
      >
        <span className="ka-ico"><SvgGoogle /></span>
        <span>Continue with Google</span>
      </button>
      {note && <p className="ka-small-note">{note}</p>}
      {terms && (
        <p className="ka-terms">
          By continuing, you agree to our <a href="#terms">Terms of Service</a> and <a href="#privacy">Privacy Policy</a>
        </p>
      )}
    </form>
  );
};

/** "Please check your email!" — and, before email is set up, the email itself on the computer running Kira. */
const CheckEmail: React.FC<{ sent: Sent; purpose: "login" | "signup"; onBack: () => void }> = ({ sent, purpose, onBack }) => {
  const [again, setAgain] = useState<Sent | null>(null);
  const shown = again || sent;
  async function resend() {
    const res = await fetch("/api/auth/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: sent.email, purpose: "login" }) });
    if (res.ok) setAgain(await res.json());
  }
  return (
    <div className="ka-form ka-check">
      <div className="ka-check-icon" aria-hidden="true">
        <span className="ka-ico big"><SvgMail01 /></span>
      </div>
      <h1 className="ka-title">Please check your email!</h1>
      <p className="ka-copy">
        We sent an email to <b>{shown.email}</b>. Click the link inside to {purpose === "signup" ? "create your account" : "sign in"}.
      </p>
      {!shown.sent && (
        <div className="ka-outbox">
          {shown.error === "not_configured" ? (
            <span>Kira isn’t set up to send email yet, so the email was kept on this computer.</span>
          ) : (
            <span>The email couldn’t be sent ({shown.error}). It was kept on this computer.</span>
          )}
          {shown.outbox_id ? (
            <a className="ka-btn primary" href={`/api/auth/outbox/${shown.outbox_id}`} target="_blank" rel="noreferrer">
              Open the email
            </a>
          ) : (
            <span>Open Kira on the computer it runs on to read it.</span>
          )}
        </div>
      )}
      <div className="ka-check-actions">
        <button type="button" className="ka-link" onClick={resend}>
          Send me a new link
        </button>
        <button type="button" className="ka-link" onClick={onBack}>
          Use a different email
        </button>
      </div>
    </div>
  );
};

const SignIn: React.FC<{ onDone: () => void }> = () => {
  const [sent, setSent] = useState<Sent | null>(null);
  return (
    <GlowPage
      topRight={
        <div className="ka-top-prompt">
          Need an account?{" "}
          <a
            href="/start"
            onClick={(e) => {
              e.preventDefault();
              go("/start");
            }}
          >
            Sign Up
          </a>
        </div>
      }
    >
      {sent ? (
        <CheckEmail sent={sent} purpose="login" onBack={() => setSent(null)} />
      ) : (
        <EmailForm purpose="login" title="Sign in to Kira" placeholder="Enter email" onSent={setSent} />
      )}
    </GlowPage>
  );
};

const SignUp: React.FC<{ layout: "panel" | "split"; firm?: boolean; onDone: () => void }> = ({ layout, firm }) => {
  const [sent, setSent] = useState<Sent | null>(null);
  const body = sent ? (
    <CheckEmail sent={sent} purpose="signup" onBack={() => setSent(null)} />
  ) : (
    <EmailForm
      purpose={firm ? "signup_firm" : "signup"}
      title={firm ? "Create your firm’s Kira account" : "Create your Kira account"}
      placeholder={layout === "panel" ? "Enter your work email" : "Enter your email"}
      inputStyle={layout === "split" ? "light" : undefined}
      terms
      onSent={setSent}
    />
  );
  if (layout === "split") {
    return (
      <main className="ka-page split">
        <section className="ka-split-left">
          <KiraLogo />
          <div className="ka-split-stage">
            <Biscuit>{body}</Biscuit>
          </div>
          <Soc />
        </section>
        <section className="ka-split-right">
          <div className="ka-top-prompt light">
            Already have an account?{" "}
            <a
              href="/login"
              onClick={(e) => {
                e.preventDefault();
                go("/login");
              }}
            >
              Sign In
            </a>
          </div>
          <div className="ka-pitch">
            <h2>
              Accounting software—
              <br />
              <b>that works for you.</b>
            </h2>
            {[
              ["sparkles", "24/7 automated bookkeeping"],
              ["card", "Link all your accounts in one place"],
              ["chart", "Burn, revenue and cash flow at a glance"],
            ].map(([icon, text]) => (
              <div key={text} className="ka-pitch-row">
                <span className="ka-pitch-icon">
                  <PitchIcon kind={icon} />
                </span>
                {text}
              </div>
            ))}
          </div>
          <Assistance dark />
        </section>
      </main>
    );
  }
  return (
    <main className="ka-page panel">
      <header className="ka-top panel">
        <KiraLogo />
        <Assistance />
      </header>
      <div className="ka-panel">
        <div className="ka-panel-stage">
          <Biscuit className="plain">{body}</Biscuit>
        </div>
        <Soc />
      </div>
    </main>
  );
};

const PitchIcon: React.FC<{ kind: string }> = ({ kind }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00ffbe" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {kind === "sparkles" && <path d="m5 21 1-3m0 0 3-1m-3 1-3-1m3 1 1 3M14 3l1.5 4.5L20 9l-4.5 1.5L14 15l-1.5-4.5L8 9l4.5-1.5L14 3Z" />}
    {kind === "card" && (
      <>
        <rect x="3" y="6" width="18" height="12" rx="2" transform="rotate(-20 12 12)" />
        <path d="m4.5 11 15-5.5M8 15.5l3-1.1" />
      </>
    )}
    {kind === "chart" && <path d="M3 3v18h18M7 15l4-5 3 3 5-6" />}
  </svg>
);

// ---------------------------------------------------------------- the link from the email
const MagicLinkLanding: React.FC<{ onSignedIn: () => void }> = ({ onSignedIn }) => {
  const [failed, setFailed] = useState<{ email: string } | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const token = new URLSearchParams(window.location.search).get("token") || "";
    fetch("/api/auth/link/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setFailed({ email: body.email || "" });
          return;
        }
        go(body.next || "/", true);
        onSignedIn();
      })
      .catch(() => setFailed({ email: "" }));
  }, [onSignedIn]);
  if (sent) {
    return (
      <GlowPage>
        <CheckEmail sent={sent} purpose="login" onBack={() => go("/login", true)} />
      </GlowPage>
    );
  }
  if (failed) {
    return (
      <GlowPage>
        <div className="ka-form">
          <h1 className="ka-title">We couldn’t sign you in</h1>
          <p className="ka-copy">This link may have expired or already been used. {failed.email ? "We can email you a new one." : "Log in to continue."}</p>
          {failed.email ? (
            <button
              type="button"
              className="ka-btn primary"
              onClick={async () => {
                const res = await fetch("/api/auth/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: failed.email, purpose: "login" }) });
                if (res.ok) setSent(await res.json());
              }}
            >
              Send me a new link
            </button>
          ) : null}
          <button type="button" className="ka-btn secondary" onClick={() => go("/login", true)}>
            Log in instead
          </button>
        </div>
      </GlowPage>
    );
  }
  return (
    <GlowPage>
      <div className="ka-form ka-loading" aria-busy="true">
        <KiraMark size={28} color="#32497f" />
        <p className="ka-copy">Signing you in…</p>
      </div>
    </GlowPage>
  );
};

// ---------------------------------------------------------------- /welcome: the chat, then the company profile
const BUSINESS_TYPES = [
  "Advertising & Marketing", "AI Software", "Banking & Finance", "Biotech", "Bookkeeping & Accounting", "Capital Markets",
  "Construction & Engineering", "Consumer Goods", "Crypto", "Enterprise Software", "Fashion & Apparel", "Food & Beverage",
  "Health Care Providers & Services", "Marketplaces", "Operations & HR", "Professional Services", "Real Estate",
  "Restaurants, Hotel & Leisure", "SaaS Software", "Other",
];

const Bubble: React.FC<{ who: "you" | "kira"; children: React.ReactNode; name?: string }> = ({ who, children, name }) => (
  <div className={`ka-msg ${who}`}>
    {who === "you" ? (
      <>
        <div className="ka-bubble you">{children}</div>
        <div className="ka-meta you">
          <span>
            <b>{name || "YOU"}</b>
            A FEW SECONDS AGO
          </span>
          <span className="ka-avatar" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round">
              <path d="M20 21a8 8 0 1 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z" />
            </svg>
          </span>
        </div>
      </>
    ) : (
      <>
        <div className="ka-meta kira">
          <span className="ka-kira-dot" aria-hidden="true">
            <KiraMark size={10} color="#223358" />
          </span>
          <span>
            <b>KIRA</b>
            A FEW SECONDS AGO
          </span>
        </div>
        <div className="ka-bubble kira">{children}</div>
      </>
    )}
  </div>
);

const Welcome: React.FC<{ identity: Identity | null; onCreated: () => void }> = ({ identity, onCreated }) => {
  const [started, setStarted] = useState(false);
  const [form, setForm] = useState({
    first_name: identity?.first_name || "",
    last_name: identity?.last_name || "",
    company_name: "",
    website: "",
    phone: "",
    business_types: [] as string[],
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: any) => {
    setForm((f) => ({ ...f, [k]: v }));
    setError(null);
  };

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const made = await api<{ slug: string }>("/api/onboard/company", { method: "POST", body: JSON.stringify(form) });
      go(`/@${made.slug}/home`, true);
      onCreated();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <GlowPage wide>
      <div className="ka-chat">
        <Bubble who="you">Hi Kira, let’s get started!</Bubble>
        <Bubble who="kira">
          <p>Hello! It’s great to meet you.</p>
          <p>Welcome to Kira, the finance AI that keeps your books for you!</p>
          {!started && (
            <button
              type="button"
              className="ka-btn primary"
              onClick={() => (identity ? setStarted(true) : go("/start"))}
            >
              Let’s Get Started!
            </button>
          )}
        </Bubble>
        {started && identity && (
          <>
            <Bubble who="you">Let’s Get Started!</Bubble>
            <Bubble who="kira">
              <form className="ka-profile" onSubmit={create}>
                <h2>Complete your company profile</h2>
                <div className="ka-row2">
                  <label>
                    <span>First Name</span>
                    <input className="ka-input" value={form.first_name} onChange={(e) => set("first_name", e.target.value)} autoFocus />
                  </label>
                  <label>
                    <span>Last Name</span>
                    <input className="ka-input" value={form.last_name} onChange={(e) => set("last_name", e.target.value)} />
                  </label>
                </div>
                <label>
                  <span>Company Name</span>
                  <input className="ka-input" value={form.company_name} onChange={(e) => set("company_name", e.target.value)} />
                </label>
                <label>
                  <span>Website</span>
                  <input className="ka-input" value={form.website} placeholder="example.com" onChange={(e) => set("website", e.target.value)} />
                </label>
                <label>
                  <span>Phone</span>
                  <input className="ka-input" value={form.phone} placeholder="+60 12-345 6789" onChange={(e) => set("phone", e.target.value)} />
                </label>
                <fieldset className="ka-types">
                  <legend>What does your business do?</legend>
                  <div>
                    {BUSINESS_TYPES.map((t) => {
                      const on = form.business_types.includes(t);
                      return (
                        <button
                          type="button"
                          key={t}
                          className={`ka-chip ${on ? "on" : ""}`}
                          aria-pressed={on}
                          onClick={() => set("business_types", on ? form.business_types.filter((x) => x !== t) : [...form.business_types, t])}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                {error && (
                  <p className="ka-problem" role="alert">
                    <b>{error}</b>
                  </p>
                )}
                <button type="submit" className="ka-btn primary" disabled={busy}>
                  {busy ? "Setting up…" : "Continue"}
                </button>
              </form>
            </Bubble>
          </>
        )}
      </div>
    </GlowPage>
  );
};


// ---------------------------------------------------------------- an invitation (Kira' /start/setup?t=<token>)
// Kira invitation email ("Accept Invite" → /onboard/join?t=…) opens the setup screen: "Welcome to Kira! Confirm your info to get started." with First Name, Last Name, the invited email
// (fixed, with a green tick), a preview card of the person, the terms checkbox and Confirm. Confirm registers them
// (RegisterInvitePasswordless with the names) and opens the entity they were invited to. A used link: "This
// invitation has already been used" / "Send me a new link"; an unreadable one: "We couldn't read your invitation";
// someone else signed in: "Trying to switch accounts?".
type InviteInfo = { email: string; organization: string; inviter: string; given_name: string; family_name: string };
const KiraTile: React.FC = () => (
  <div className="ka-inv-tile" aria-hidden="true">
    <svg viewBox="0 0 20 20" fill="none">
      <path d="M5 3v14M15 3.5 8 10l7 6.5" stroke="#223358" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>
);
const InviteShell: React.FC<{ title: string; subtitle: string; children?: React.ReactNode; onSubmit?: (e: React.FormEvent) => void }> = ({
  title,
  subtitle,
  children,
  onSubmit,
}) => (
  <main className="ka-page panel">
    <header className="ka-top panel">
      <KiraLogo />
      <Assistance />
    </header>
    <div className="ka-panel">
      <div className="ka-panel-stage">
        <div className="ka-inv-shell">
          <div className="ka-inv-card">
            <form className="ka-inv-form" onSubmit={(e) => (e.preventDefault(), onSubmit?.(e))}>
              <div className="ka-inv-head">
                <KiraTile />
                <div>
                  <h1>{title}</h1>
                  <div>{subtitle}</div>
                </div>
              </div>
              {children}
            </form>
          </div>
        </div>
      </div>
      <Soc />
    </div>
  </main>
);

const InviteLanding: React.FC<{ onSignedIn: () => void }> = ({ onSignedIn }) => {
  const params = new URLSearchParams(window.location.search);
  const token = params.get("t") || params.get("token") || "";
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "used" | "sent" | "switch">(token ? "loading" : "invalid");
  const [signedInAs, setSignedInAs] = useState("");
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!token) return;
    Promise.all([
      fetch(`/api/auth/invite/${encodeURIComponent(token)}`, { credentials: "same-origin" }).then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) })),
      api<Status>("/api/auth/status").catch(() => null),
    ])
      .then(([r, status]) => {
        if (r.ok) {
          const inv = r.body as InviteInfo;
          setInfo(inv);
          setFirst(inv.given_name || "");
          setLast(inv.family_name || "");
          const me = status?.identity?.email || "";
          if (me && me.toLowerCase() !== inv.email.toLowerCase()) {
            setSignedInAs(me);
            setState("switch");
          } else setState("ready");
        } else setState(r.body?.code === "invite_accepted" ? "used" : "invalid");
      })
      .catch(() => setState("invalid"));
  }, [token]);

  if (state === "loading") return <BootScreen />;
  if (state === "invalid")
    return <InviteShell title="We couldn’t read your invitation" subtitle="This invitation may have expired or already been used." />;
  if (state === "used" || state === "sent")
    return (
      <InviteShell
        title={state === "sent" ? "Check your email!" : "This invitation has already been used"}
        subtitle={state === "sent" ? "We’ve sent a new link to your email. Click it to get back into Kira." : "Your account is already set up. Request a new link to sign in."}
      >
        {state === "used" && (
          <div className="ka-inv-foot">
            <div className="ka-inv-actions">
              <button
                type="button"
                className="ka-btn primary ka-inv-confirm"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api("/api/auth/invite/link", { method: "POST", body: JSON.stringify({ token }) });
                    setState("sent");
                  } catch {
                    setProblem("We couldn’t send a new link. Please try again in a moment.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Send me a new link
              </button>
            </div>
            {problem && <p className="ka-problem">{problem}</p>}
          </div>
        )}
      </InviteShell>
    );
  if (state === "switch" && info)
    return (
      <InviteShell title="Trying to switch accounts?" subtitle={`You’re currently signed in as ${signedInAs}, but you’ve accessed a link intended for ${info.email}.`}>
        <div className="ka-inv-foot">
          <div className="ka-inv-actions">
            <button type="button" className="ka-btn secondary" onClick={() => { go("/", true); onSignedIn(); }}>
              No, stay signed in
            </button>
            <button
              type="button"
              className="ka-btn primary ka-inv-confirm"
              onClick={async () => {
                await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
                setState("ready");
              }}
            >
              Yes, switch accounts
            </button>
          </div>
        </div>
      </InviteShell>
    );
  if (!info) return <BootScreen />;
  const ready = !!first.trim() && !!last.trim() && agreed && !busy;
  const shown = [first.trim(), last.trim()].filter(Boolean).join(" ") || info.email;
  return (
    <InviteShell
      title="Welcome to Kira!"
      subtitle="Confirm your info to get started."
      onSubmit={async () => {
        if (!ready) return;
        setBusy(true);
        setProblem("");
        try {
          const out = await api<{ next: string }>("/api/auth/invite/accept", { method: "POST", body: JSON.stringify({ token, first_name: first.trim(), last_name: last.trim() }) });
          go(out.next || "/", true);
          onSignedIn();
        } catch (x) {
          setProblem(errorText(x) || "Something went wrong. Please try again.");
          setBusy(false);
        }
      }}
    >
      <div className="ka-inv-row">
        <div className="ka-inv-fields">
          <label className="ka-inv-field">
            <span>First Name</span>
            <input value={first} autoFocus required onChange={(e) => setFirst(e.target.value)} />
          </label>
          <label className="ka-inv-field">
            <span>Last Name</span>
            <input value={last} required onChange={(e) => setLast(e.target.value)} />
          </label>
          <label className="ka-inv-field email">
            <span>Email Address</span>
            <input value={info.email} readOnly tabIndex={-1} />
            <i aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M20 6 9 17l-5-5" stroke="#223358" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </i>
          </label>
        </div>
        <div className="ka-inv-preview" aria-hidden="true">
          <div className="ka-inv-person">
            <span className="ka-inv-avatar" style={{ background: getKiraAvatarColor(shown) }}>
              {shown.charAt(0).toUpperCase()}
            </span>
            {(first.trim() || last.trim()) && <b>{[first.trim(), last.trim()].filter(Boolean).join(" ")}</b>}
            <div className="ka-inv-mail">
              <svg viewBox="0 0 24 24" fill="none">
                <path d="M2 7l8.165 5.715c.661.463.992.695 1.351.784a2 2 0 0 0 .968 0c.36-.09.69-.32 1.351-.784L22 7M6.8 20h10.4c1.68 0 2.52 0 3.162-.327a3 3 0 0 0 1.311-1.311C22 17.72 22 16.88 22 15.2V8.8c0-1.68 0-2.52-.327-3.162a3 3 0 0 0-1.311-1.311C19.72 4 18.88 4 17.2 4H6.8c-1.68 0-2.52 0-3.162.327a3 3 0 0 0-1.311 1.311C2 6.28 2 7.12 2 8.8v6.4c0 1.68 0 2.52.327 3.162a3 3 0 0 0 1.311 1.311C4.28 20 5.12 20 6.8 20Z" stroke="#32497f" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>{info.email}</span>
            </div>
          </div>
        </div>
      </div>
      {problem && <p className="ka-problem" role="alert">{problem}</p>}
      <div className="ka-inv-foot">
        <label className="ka-inv-terms">
          <span className="ka-inv-check">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M20 6 9 17l-5-5" stroke="#7597e8" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span>
            By continuing, you agree to our <a href="#terms">Terms of Service</a>, <a href="#privacy">Privacy Policy</a>, and <a href="#dpa">Data Processing Agreement</a>
          </span>
        </label>
        <div className="ka-inv-actions">
          <button type="submit" className="ka-btn primary ka-inv-confirm" disabled={!ready}>
            Confirm
          </button>
        </div>
      </div>
    </InviteShell>
  );
};
