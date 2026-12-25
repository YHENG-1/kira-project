// Kira organization management pages (/organization/@slug):
//   /organization/@org                 All Entities (guide cards, Send Feedback, Add Entity, a card per entity)
//   /organization/@org/team[/<id>]     Manage Team: the team on the left, the chosen person on the right
//   /organization/@org/entities[/@e]   Manage Entities: the entities on the left, the chosen one on the right
//   /organization/@org/connections     Connections (My Connections)
//   /organization/@org/settings/{profile,subscription}   Organization Settings
//   /organization/@org/developer       Developer Dashboard
//   /organization/@org/new/entity      Add an entity to <org>
//   /firm/@firm/list/YYYY/quarter/Q    an accounting firm's All Clients (firm mode): a quarter's status per client
//   /firm/@firm/connections            the firm's Connections
// The sidebar is Kira' 75px rail that opens to 246px on hover, and stays open on screens 1550px and wider.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, api } from "../api";
import { setCurrentLegalEntity } from "../api";
import { KiraMark } from "../components/KiraMark";
import {
  DSvgAnnouncement04,
  DSvgArrowDown,
  DSvgArrowNarrowLeft,
  DSvgArrowUp,
  DSvgBankNote01,
  DSvgBarChartSquare02,
  DSvgBuilding02,
  DSvgBuilding07,
  DSvgCalendar,
  DSvgCheck,
  DSvgCheckCircleBroken,
  DSvgCheckVerified02,
  DSvgChevronDown,
  DSvgChevronDownSolid,
  DSvgChevronLeft,
  DSvgChevronRight,
  DSvgCodeSnippet02,
  DSvgCompass03,
  DSvgCopy01,
  DSvgCopy04,
  DSvgCreditCard02,
  DSvgDotsVerticalSolid,
  DSvgEdit02,
  DSvgElectrical01,
  DSvgEye,
  DSvgFilterFunnel01,
  DSvgFilterFunnel02,
  DSvgGlobe01,
  DSvgGrid01,
  DSvgImageUser,
  DSvgMail01,
  DSvgMessageQuestionCircle,
  DSvgPackage,
  DSvgPlayCircle,
  DSvgPlus,
  DSvgRefreshCw01,
  DSvgSearchSm,
  DSvgSettings01,
  DSvgShieldTick,
  DSvgSlashCircle01,
  DSvgReverseRight,
  DSvgAlertTriangle,
  DSvgTool02,
  DSvgStars01,
  DSvgUpload01,
  DSvgUserCircle,
  DSvgUserPlus01,
  DSvgUsers02,
  DSvgXClose,
  DSvgInfoCircle,
  DSvgMessageSquare02,
  DSvgTrash01,
  DSvgLock01Solid,
  DSvgShieldTickSolid,
  DSvgHome02,
  DSvgUsers01,
  DSvgArrowUpRight,
  DSvgAccounting01,
  DSvgXCircleSolid,
  DSvgUsers01Solid,
  DSvgUserSquareSolid,
  DSvgType01,
  DSvgGlobe02,
} from "../components/KiraPageIcons";
import { DeveloperBand, DeveloperView } from "../views/DeveloperView";
import { ZeroStateArt } from "../views/ConnectionsPage";
import { EntityAvatar, EntityMenu, PersonAvatar } from "./EntityMenu";
import { logoBackgrounds, readLogoSource, renderLogo, type LogoSource } from "./logoEditor";
import {
  addEntity,
  addClientEntity,
  editClient,
  uploadClientLogo,
  inviteClient,
  readClient,
  readFirmAccounting,
  setFirmNumberFormat,
  setFirmSchedule,
  type FirmAccounting,
  resendClientInvitation,
  revokeClientInvitation,
  removeClient,
  setColleagueRole,
  type ClientDetail,
  type ClientPerson,
  type ClientColleague,
  type ClientAccessRole,
  myOrganizations,
  type MyOrganization,
  listClients,
  type FirmClient,
  type FirmClientList,
  readLogo,
  readOrganization,
  removeEmployee,
  resendInvitation,
  revokeInvitation,
  ROLE_TEXT,
  sendInvitation,
  setEntityAccess,
  startOver,
  updateEmployee,
  updateOrganization,
  type EmailOutcome,
  type EmailSettings,
  type Mailbox,
  readEmail,
  saveGoogleClient,
  disconnectGmail,
  saveSmtp,
  sendTestEmail,
  type EntityRole,
  type OrgData,
  type OrgEmployee,
  type OrgEntity,
  type OrgRole,
} from "./orgApi";
import { NumberFormatCard, ScheduledReportsCard, type Schedules } from "../components/ReportSchedule";
import "../settings.css";
import "../settings-detail.css";
import "./org.css";

type Icon = React.FC<{ size?: number; className?: string }>;

export interface OrgStatus {
  identity: { name: string; email: string };
  organizations: { slug: string; name: string; icon?: string; kind: string; role: string }[];
  legal_entities: { slug: string; name: string; organization?: string }[];
}

function go(path: string) {
  window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/** What happened to an invitation email: sent; kept because no email is set up; or not sent, with the reason. */
const inviteOutcome = (d: EmailOutcome) =>
  d.email_sent
    ? "Invite sent"
    : !d.email_error || d.email_error === "not_configured"
      ? "Invite saved — Kira can’t send email right now, so it wasn’t sent."
      : `Invite saved, but the email wasn’t sent: ${d.email_error}`;
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again.");
const firstName = (p: OrgEmployee) => p.given_name || p.name.split(" ")[0] || p.email;
/** dayjs' fromNow(), which Kira uses for "Last active …". */
const fromNow = (iso: string) => {
  const s = Math.max(0, (Date.now() - new Date(iso.endsWith("Z") || iso.includes("+") ? iso : `${iso}Z`).getTime()) / 1000);
  const m = s / 60, h = m / 60, d = h / 24, mo = d / 30.4375, y = d / 365.25;
  const n = (v: number) => Math.round(v);
  if (s < 45) return "a few seconds ago";
  if (s < 90) return "a minute ago";
  if (m < 45) return `${n(m)} minutes ago`;
  if (m < 90) return "an hour ago";
  if (h < 22) return `${n(h)} hours ago`;
  if (h < 36) return "a day ago";
  if (d < 26) return `${n(d)} days ago`;
  if (d < 45) return "a month ago";
  if (d < 320) return `${n(mo)} months ago`;
  if (d < 548) return "a year ago";
  return `${n(y)} years ago`;
};
/** Kira: "Active" while the person was seen in the last 10 minutes (or never), else "Last active …"; nothing for an invite. */
const activity = (p: OrgEmployee): { text: string; active: boolean } | null => {
  if (p.status === "pending") return null;
  const t = p.last_active_at ? new Date(p.last_active_at.endsWith("Z") || p.last_active_at.includes("+") ? p.last_active_at : `${p.last_active_at}Z`).getTime() : 0;
  return !t || Date.now() - t <= 600_000 ? { text: "Active", active: true } : { text: `Last active ${fromNow(p.last_active_at!)}`, active: false };
};
const Activity: React.FC<{ p: OrgEmployee }> = ({ p }) => {
  const a = activity(p);
  if (!a) return <PendingBadge size="sm" />;
  return (
    <div className="org-person-line">
      <span className={`org-dot ${a.active ? "" : "idle"}`}>
        <i />
      </span>
      <span>{a.text}</span>
    </div>
  );
};
/** Kira' "Invite Pending" tag: sm (white, 10px) in lists and cards, md (blue tint, 12px) in entity rows. */
const PendingBadge: React.FC<{ size: "sm" | "md" }> = ({ size }) => <span className={`org-badge ${size}`}>Invite Pending</span>;
/** Kira' team list search: Fuse.js over name and role label (threshold 0.4); close enough with a fuzzy subsequence. */
const fuzzy = (needle: string, hay: string) => {
  const a = needle.toLowerCase().trim(), b = hay.toLowerCase();
  if (!a) return true;
  if (b.includes(a)) return true;
  let i = 0, gaps = 0;
  for (const ch of b) {
    if (ch === a[i]) i++;
    else if (i > 0) gaps++;
    if (i === a.length) break;
  }
  return i === a.length && gaps <= Math.max(1, Math.floor(a.length * 0.4));
};
/** Kira' apostrophize (its own characters, U+2018): "James‘" / "Yao‘s". */
const apostrophize = (name: string) => {
  const t = name.trim();
  return t.toLowerCase().endsWith("s") ? `${t}‘` : `${t}‘s`;
};
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
};

// ---------------------------------------------------------------- menus (Kira' role menu: 320px, #f5f6f9, 59px rows)
interface MenuItem {
  key: string;
  label: string;
  hint: string;
  Icon: Icon;
  divider?: boolean;
  /** What the pill shows once chosen, when it differs from the menu label (Kira: Customize → "Custom"). */
  trigger?: string;
}

const ORG_ROLE_ITEMS: MenuItem[] = [
  { key: "admin", label: "Admin", hint: "Can manage billing, entities, and users.", Icon: DSvgShieldTick },
  { key: "readonly", label: "Read Only", hint: "Can interact with assigned entities.", Icon: DSvgEye },
];
// An accounting firm's roles (Kira' Firm Role, com.kira.roles.organization.admin / accountmanager / limited).
const FIRM_ROLE_ITEMS: MenuItem[] = [
  { key: "admin", label: "Admin", hint: "Can manage firm settings, billing, users, and clients. Default admin access to all clients.", Icon: DSvgShieldTick },
  {
    key: "accountmanager",
    label: "Account Manager",
    hint: "Can view clients they’ve been given access to, can add new clients, can give users access to a client.",
    Icon: DSvgImageUser,
  },
  { key: "limited", label: "Associate", hint: "Can view clients they’ve been given access to. Cannot add new users or clients.", Icon: DSvgEye },
];
const orgRoleItems = (kind: string, me?: string) =>
  kind === "accounting_firm" ? FIRM_ROLE_ITEMS.filter((i) => me !== "accountmanager" || i.key !== "admin") : ORG_ROLE_ITEMS;
// A colleague's role on one client (Kira' affiliation roles).
const CLIENT_ACCESS_ITEMS: MenuItem[] = [
  { key: "admin", label: "Admin", hint: "Access to all tools, including Pay.", Icon: DSvgShieldTick },
  { key: "accountant", label: "Accountant", hint: "Access to all tools except bill payments.", Icon: DSvgImageUser },
  { key: "associate", label: "Associate", hint: "Accounting and Pay access. Cannot comment or share.", Icon: DSvgEye },
  { key: "noaccess", label: "No Access", hint: "Removes all access to the client.", Icon: DSvgSlashCircle01 },
];
const REMOVE_ITEM: MenuItem = { key: "remove", label: "Remove", hint: "Team member will be removed from this organization.", Icon: DSvgSlashCircle01, divider: true };
const entityRoleItems = (scope: "new" | "this"): MenuItem[] => [
  { key: "manager", label: "Manager", hint: "Access to all tools. Can comment, tag, and share.", Icon: DSvgImageUser },
  { key: "readonly", label: "Read Only", hint: "Read only access to all tools.", Icon: DSvgEye },
  {
    key: "noaccess",
    label: "No Access",
    hint: scope === "new" ? "Team member will not be able to access new entities." : "Team member will not be able to access this entity.",
    Icon: DSvgSlashCircle01,
  },
];

function useAnchor(open: boolean, ref: React.RefObject<HTMLElement>, align: "end" | "start", width: number, gap: number) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !ref.current) return setPos(null);
    const place = () => {
      const r = ref.current!.getBoundingClientRect();
      const left = align === "end" ? r.right - width : r.left;
      setPos({ top: r.bottom + gap, left: Math.max(8, Math.min(left, window.innerWidth - width - 8)) });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, ref, align, width, gap]);
  return pos;
}

function useOutside(open: boolean, refs: React.RefObject<HTMLElement>[], close: () => void) {
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !refs.some((r) => r.current?.contains(e.target as Node)) && close();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", esc);
    };
  }, [open, close]);
}

/** A pill that opens Kira' role menu (Admin ▾ / Manager ▾); `small` is the 24px one in entity rows. */
const RolePicker: React.FC<{
  value: string;
  items: MenuItem[];
  title?: { label: string; Icon: Icon };
  small?: boolean;
  disabled?: boolean;
  label: string;
  onPick: (key: string) => void;
  className?: string;
}> = ({ value, items, title, small, disabled, label, onPick, className = "" }) => {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pos = useAnchor(open, btn, "end", 320, 8);
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [btn, menu], close);
  const picked = items.find((i) => i.key === value);
  const text = picked?.trigger || picked?.label || ROLE_TEXT[value as OrgRole] || value;
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`org-pill ${small ? "small" : ""} ${open ? "open" : ""} ${className}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}, ${text}`}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span>{text}</span>
        <DSvgChevronDown size={small ? 16 : 20} className={open ? "up" : ""} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div className="org-role-menu" ref={menu} role="menu" style={{ top: pos.top, left: pos.left }}>
            {title && (
              <div className="org-role-head">
                <title.Icon size={20} />
                <span>{title.label}</span>
              </div>
            )}
            {items.map((i) => (
              <React.Fragment key={i.key}>
                {i.divider && <div className="org-role-divider" />}
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={i.key === value}
                  className={i.key === value ? "active" : ""}
                  onClick={() => {
                    setOpen(false);
                    if (i.key !== value) onPick(i.key);
                  }}
                >
                  <i.Icon size={20} />
                  <span>
                    <b>{i.label}</b>
                    <small>{i.hint}</small>
                  </span>
                </button>
              </React.Fragment>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

/** Kira' Assigned | All switch: a white thumb sliding on #eaedf2. */
const Toggle: React.FC<{ all: boolean; onChange: (all: boolean) => void }> = ({ all, onChange }) => (
  <div className={`org-toggle ${all ? "all" : ""}`} role="tablist">
    <i aria-hidden="true" />
    <button type="button" role="tab" aria-selected={!all} onClick={() => onChange(false)}>
      Assigned
    </button>
    <button type="button" role="tab" aria-selected={all} onClick={() => onChange(true)}>
      All
    </button>
  </div>
);

const CopyValue: React.FC<{ text: string; label: string; className?: string }> = ({ text, label, className = "" }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`org-copy ${className}`}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      <span>{text}</span>
      {/* The entity card's small copy button is Kira' round 20px one with a 12px Copy01. */}
      <i>{done ? <DSvgCheck size={className.includes("small") ? 12 : 14} /> : className.includes("small") ? <DSvgCopy01 size={12} /> : <DSvgCopy04 size={14} />}</i>
    </button>
  );
};

// ---------------------------------------------------------------- the frame
const Frame: React.FC<{ title: string; Icon?: Icon; actions?: React.ReactNode; wide?: boolean; children: React.ReactNode; className?: string }> = ({
  title,
  Icon,
  actions,
  wide,
  children,
  className = "",
}) => (
  <div className={`org-column ${wide ? "wide" : ""} ${className}`}>
    <header className="org-head">
      <div className="org-head-row">
        <div className="org-head-title">
          {Icon && <Icon size={24} />}
          <span>{title}</span>
        </div>
        {actions && <div className="org-head-actions">{actions}</div>}
      </div>
    </header>
    <div className="org-body">{children}</div>
  </div>
);

// ---------------------------------------------------------------- the app
export const OrgApp: React.FC<{ orgSlug: string; path: string; status: OrgStatus; onSignOut: () => void; firm?: boolean }> = ({
  orgSlug,
  path,
  status,
  onSignOut,
  firm = false,
}) => {
  const [data, setData] = useState<OrgData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad?: boolean; href?: string; title?: string; retry?: () => void } | null>(null);
  const base = firm ? `/firm/@${orgSlug}` : `/organization/@${orgSlug}`;
  const rest = path.slice(base.length).replace(/\/+$/, "");

  const show = useCallback((text: string, bad = false, href?: string, extra?: { title?: string; retry?: () => void }) => {
    setToast({ text, bad, href, ...extra });
    window.setTimeout(() => setToast(null), href || bad ? 9000 : 3200);
  }, []);
  const load = useCallback(() => {
    readOrganization(orgSlug)
      .then((d) => {
        setData(d);
        setLoadError("");
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [orgSlug]);
  useEffect(load, [load]);
  const waiting = !!data?.employees.some((p) => p.status === "pending");
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [waiting, load]);
  // The Developer Dashboard works on one entity's books: the first one the person can open.
  useEffect(() => {
    const mine = status.legal_entities.find((b) => b.organization === orgSlug) || status.legal_entities[0];
    if (mine) setCurrentLegalEntity(mine.slug);
  }, [orgSlug, status.legal_entities]);

  const run = useCallback(
    async (
      work: () => Promise<OrgData & EmailOutcome>,
      done?: string | ((d: OrgData & EmailOutcome) => string),
      onError?: (e: unknown) => void
    ) => {
      try {
        const d = await work();
        if ("organization" in d) setData(d);
        // An email that couldn't go (not just "no email set up yet") reads as a problem, with the reason.
        const failed = d.email_sent === false && !!d.email_error && d.email_error !== "not_configured";
        if (done) show(typeof done === "string" ? done : done(d), failed, d.outbox_id ? `/api/auth/outbox/${d.outbox_id}` : undefined);
        return d;
      } catch (e) {
        if (onError) onError(e);
        else show(errorText(e), true);
        return null;
      }
    },
    [show]
  );
  // Kira' "Resend invite failed — The invite was not resent." with Try again.
  const resendFailed = useCallback(
    (e: unknown, retry: () => void) => show(errorText(e), true, undefined, { title: "Resend invite failed", retry }),
    [show]
  );

  const page = firm
    ? rest.startsWith("/connections")
      ? "connections"
      : "clients"
    : rest.startsWith("/team")
    ? "team"
    : rest.startsWith("/entities")
    ? "entities"
    : rest.startsWith("/connections")
    ? "connections"
    : rest.startsWith("/settings")
    ? "settings"
    : rest.startsWith("/developer")
    ? "developer"
    : "all";
  const org = data?.organization;
  const isAdmin = data?.me.role === "admin" || (data?.organization.kind === "accounting_firm" && data?.me.role === "accountmanager");
  const myEntities = new Set(status.legal_entities.map((b) => b.slug));
  const entitiesForMenu = (data?.entities || []).filter((e) => myEntities.has(e.slug));

  if (page === "connections") {
    return <OrgConnections onBack={() => go(entitiesForMenu[0] ? `/@${entitiesForMenu[0].slug}/home` : base)} />;
  }
  if (firm && rest.startsWith("/settings")) {
    return data ? (
      <>
        <FirmSettings data={data} base={base} rest={rest} isAdmin={isAdmin} show={show} onReload={load} />
        {toast && (
          <div className={`org-toast ${toast.bad ? "bad" : ""}`} role="status">
            <span>{toast.text}</span>
          </div>
        )}
      </>
    ) : (
      <div className="fs-page" aria-busy="true" />
    );
  }

  const quarterNow = `${new Date().getFullYear()}/quarter/${Math.floor(new Date().getMonth() / 3) + 1}`;
  const NAV: { key: string; label: string; Icon: Icon; href: string }[] = firm
    ? [
        { key: "clients", label: "All Clients", Icon: DSvgGrid01, href: `${base}/list/${quarterNow}` },
        { key: "connections", label: "Connections", Icon: DSvgElectrical01, href: `${base}/connections` },
      ]
    : [
    { key: "all", label: "All Entities", Icon: DSvgGrid01, href: base },
    { key: "team", label: "Manage Team", Icon: DSvgUsers02, href: `${base}/team` },
    { key: "entities", label: "Manage Entities", Icon: DSvgBuilding02, href: `${base}/entities` },
    { key: "connections", label: "Connections", Icon: DSvgElectrical01, href: `${base}/connections` },
    { key: "settings", label: "Organization Settings", Icon: DSvgSettings01, href: `${base}/settings` },
  ];
  const link = (href: string) => ({
    href,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      go(href);
    },
  });

  return (
    <div className={`org-shell ${menuOpen ? "menu-open" : ""}`}>
      <aside className="org-sidebar">
        <div className="org-side-top">
          <button type="button" className="org-side-row org-switch" data-entity-menu-button aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            <EntityAvatar name={org?.name || ""} icon={org?.icon} />
            <span className="org-side-label">
              <b>{org?.name || ""}</b>
              <DSvgChevronDownSolid size={20} className={menuOpen ? "up" : ""} />
            </span>
          </button>
        </div>
        <nav className="org-side-nav">
          {NAV.map((n) => (
            <a key={n.key} {...link(n.href)} className={`org-side-row ${page === n.key ? "active" : ""}`}>
              <n.Icon size={18} />
              <span className="org-side-label">{n.label}</span>
            </a>
          ))}
        </nav>
        <div className="org-side-foot">
          {!firm && (
            <a {...link(`${base}/developer`)} className={`org-side-row ${page === "developer" ? "active" : ""}`}>
              <DSvgCodeSnippet02 size={18} />
              <span className="org-side-label">Developer</span>
            </a>
          )}
          <a className="org-side-row" href="mailto:?subject=Kira%20help">
            <DSvgMessageQuestionCircle size={18} />
            <span className="org-side-label">
              <span>Help Center</span>
              <span className="org-keys">
                <kbd>Shift</kbd>+<kbd>/</kbd>
              </span>
            </span>
          </a>
        </div>
        <a className="org-side-row org-brand" {...link(base)}>
          <KiraMark size={18} color="#32497f" />
          <span className="org-side-label">Kira</span>
        </a>
        {menuOpen && (
          <EntityMenu
            org={org ? { slug: org.slug, name: org.name, icon: org.icon } : null}
            organizations={status.organizations}
            entities={entitiesForMenu}
            user={status.identity}
            onClose={() => setMenuOpen(false)}
            onSignOut={onSignOut}
          />
        )}
      </aside>

      <main className="org-main">
        {loadError && !data ? (
          <div className="org-column">
            <div className="org-error">
              <p>{loadError}</p>
              <button type="button" className="org-pill" onClick={load}>
                Try again
              </button>
            </div>
          </div>
        ) : !data ? (
          <div className="org-column">
            <div className="org-loading" aria-busy="true" />
          </div>
        ) : page === "clients" ? (
          <FirmClients data={data} base={base} rest={rest} isAdmin={isAdmin} reachable={myEntities} run={run} />
        ) : page === "team" ? (
          <ManageTeam data={data} base={base} rest={rest} isAdmin={isAdmin} run={run} onSignOutSelf={onSignOut} onResendFailed={resendFailed} />
        ) : page === "entities" ? (
          <ManageEntities data={data} base={base} rest={rest} isAdmin={isAdmin} run={run} />
        ) : page === "settings" ? (
          <OrgSettings data={data} base={base} rest={rest} isAdmin={isAdmin} run={run} />
        ) : page === "developer" ? (
          <OrgDeveloper isAdmin={isAdmin} show={show} entity={entitiesForMenu[0]?.slug || ""} />
        ) : (
          <AllEntities data={data} base={base} isAdmin={isAdmin} reachable={myEntities} />
        )}
      </main>

      {data && rest === "/new/entity" && (
        <AddEntityModal data={data} onClose={() => go(base)} run={run} />
      )}
      {toast && (
        <div className={`org-toast ${toast.bad ? "bad" : ""}`} role="status">
          {toast.title && <b className="org-toast-title">{toast.title}</b>}
          <span>{toast.text}</span>
          {toast.retry && (
            <button
              type="button"
              className="org-toast-action"
              onClick={() => {
                const again = toast.retry!;
                setToast(null);
                again();
              }}
            >
              Try again
            </button>
          )}
          {toast.href && (
            <a href={toast.href} target="_blank" rel="noreferrer">
              Open the email
            </a>
          )}
        </div>
      )}
    </div>
  );
};

type Run = (
  work: () => Promise<OrgData & EmailOutcome>,
  done?: string | ((d: OrgData & EmailOutcome) => string),
  onError?: (e: unknown) => void
) => Promise<(OrgData & EmailOutcome) | null>;

// ---------------------------------------------------------------- All Entities
const GUIDE: { label: string; Icon: Icon; to: (entity: string, base: string) => string }[] = [
  { label: "Open your books", Icon: DSvgPlayCircle, to: (e) => `/@${e}/home` },
  { label: "Review the checklist", Icon: DSvgBarChartSquare02, to: (e) => `/@${e}/checklist` },
  { label: "Connect your bank", Icon: DSvgCompass03, to: (e) => `/@${e}/connections/banks-and-cards` },
  { label: "Invite your team", Icon: DSvgMessageQuestionCircle, to: (_e, base) => `${base}/team` },
];

const AllEntities: React.FC<{ data: OrgData; base: string; isAdmin: boolean; reachable: Set<string> }> = ({ data, base, isAdmin, reachable }) => {
  const [guide, setGuide] = useState(() => {
    try {
      return localStorage.getItem("kira.org.guide") !== "closed";
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setGuide((v) => {
      try {
        localStorage.setItem("kira.org.guide", v ? "closed" : "open");
      } catch {
        /* the guide just won't remember */
      }
      return !v;
    });
  };
  const first = data.entities.find((e) => reachable.has(e.slug))?.slug || data.entities[0]?.slug || "";
  const org = data.organization;
  return (
    <div className="org-column">
      <header className="org-head org-head-plain">
        <div className="org-head-row">
          <div className="org-head-title org-head-org">
            <EntityAvatar name={org.name} icon={org.icon} size={32} className="bordered" />
            <h1>{org.name}</h1>
          </div>
        </div>
      </header>
      <section className={`org-guide ${guide ? "" : "closed"}`}>
        <div className="org-guide-row">
          <button type="button" className="org-glass" aria-label={guide ? "Collapse onboarding guide" : "Expand onboarding guide"} onClick={toggle}>
            <DSvgChevronRight size={20} className={guide ? "down" : ""} /> Kira Guide
          </button>
          <div className="org-guide-actions">
            <a className="org-glass" href="mailto:?subject=Kira%20feedback">
              <DSvgAnnouncement04 size={20} /> Send Feedback
            </a>
            {isAdmin && (
              <a
                className="org-glass"
                href={`${base}/new/entity`}
                onClick={(e) => {
                  e.preventDefault();
                  go(`${base}/new/entity`);
                }}
              >
                <DSvgPlus size={20} /> Add Entity
              </a>
            )}
          </div>
        </div>
        {guide && (
          <div className="org-guide-cards">
            {GUIDE.map((g) => (
              <a key={g.label} className="org-guide-card" href={g.to(first, base)} onClick={(e) => { e.preventDefault(); go(g.to(first, base)); }}>
                <span>{g.label}</span>
                <g.Icon size={110} />
              </a>
            ))}
          </div>
        )}
      </section>
      <div className="org-grid-panel">
        <div className="org-grid-scroll">
          {data.entities.length ? (
            <ul className="org-grid">
              {data.entities.map((e) => (
                <EntityCard key={e.slug} entity={e} open={reachable.has(e.slug)} />
              ))}
            </ul>
          ) : (
            <div className="org-welcome">
              <h2>Welcome to Kira!</h2>
              <p>Let’s start building your organization on Kira.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const PlanBadge: React.FC<{ plan: string; big?: boolean }> = ({ plan, big }) => (
  <span className={`org-plan ${big ? "big" : ""}`}>
    <DSvgGlobe01 size={big ? 16 : 18} />
    <span>{plan}</span>
  </span>
);

const EntityCard: React.FC<{ entity: OrgEntity; open: boolean }> = ({ entity, open }) => (
  <li className={`org-card ${open ? "" : "locked"}`}>
    <div className="org-card-inner">
      <div className="org-card-top">
        <EntityAvatar name={entity.name} icon={entity.icon} size={40} className="bordered" />
        <PlanBadge plan={entity.plan} />
      </div>
      <div className="org-card-name">
        {open ? (
          <a className="card-link" href={`/@${entity.slug}/home`} aria-label={`View ${entity.name}'s Dashboard`}>
            {entity.name}
          </a>
        ) : (
          <span>{entity.name}</span>
        )}
        <CopyValue text={`@${entity.slug}`} label={`Copy @${entity.slug}`} className="small" />
      </div>
    </div>
    <div className="org-card-foot">
      <span className="org-card-members">
        <DSvgUsers02 size={20} />
        <b>{entity.members}</b>
      </span>
      {open && (
        <a className="org-checklist" href={`/@${entity.slug}/checklist`} aria-label={`View ${entity.checklist} checklist items for ${entity.name}`}>
          Checklist <i>{entity.checklist}</i>
        </a>
      )}
    </div>
  </li>
);

// ---------------------------------------------------------------- an accounting firm's client list (Kira: /firm/@slug/list/YYYY/quarter/Q)
const FIRM_GUIDE: { label: string; Icon: Icon; to: (slug: string) => string }[] = [
  { label: "Add a client", Icon: DSvgUserPlus01, to: (s) => `/firm/@${s}/new/client` },
  { label: "Invite your team", Icon: DSvgUsers02, to: (s) => `/firm/@${s}/settings/employees` },
  { label: "Firm settings", Icon: DSvgSettings01, to: (s) => `/firm/@${s}/settings` },
  { label: "Get help", Icon: DSvgMessageQuestionCircle, to: () => "mailto:?subject=Kira%20help" },
];
const STATUS_COLUMNS: { key: keyof FirmClient["status"]; label: string }[] = [
  { key: "setup", label: "Setup" },
  { key: "comments", label: "Comments" },
  { key: "proposals", label: "Proposals" },
  { key: "book", label: "Book" },
  { key: "schedule", label: "Schedule" },
  { key: "reconcile", label: "Reconcile" },
  { key: "review", label: "Review" },
  { key: "report", label: "Report" },
];

const SortIcon: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 4v16m0 0-4-4m4 4 4-4M17 20V4m0 0-4 4m4-4 4 4" />
  </svg>
);

const StatusMark: React.FC<{ s: { state: string; count: number }; label: string }> = ({ s, label }) =>
  s.state === "todo" ? (
    <span className="org-fs-count" aria-label={`${label}: ${s.count} to do`}>
      {s.count || "!"}
    </span>
  ) : (
    <span className={`org-fs-tick ${s.state === "done" ? "done" : ""}`} aria-label={`${label}: ${s.state === "done" ? "done" : "nothing to do"}`}>
      <DSvgCheck size={10} />
    </span>
  );

const FirmClients: React.FC<{ data: OrgData; base: string; rest: string; isAdmin: boolean; reachable: Set<string>; run: Run }> = ({
  data,
  base,
  rest,
  isAdmin,
  reachable,
  run,
}) => {
  const today = new Date();
  const m = rest.match(/^\/list\/(\d{4})\/quarter\/([1-4])/);
  const year = m ? Number(m[1]) : today.getFullYear();
  const quarter = m ? Number(m[2]) : Math.floor(today.getMonth() / 3) + 1;
  const [list, setList] = useState<FirmClientList | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [desc, setDesc] = useState(false);
  const [resetting, setResetting] = useState<OrgEntity | null>(null);
  const [adding, setAdding] = useState<FirmClient | null>(null);
  const [guide, setGuide] = useState(() => {
    try {
      return localStorage.getItem("kira.firm.guide") !== "closed";
    } catch {
      return true;
    }
  });
  const slug = data.organization.slug;
  useEffect(() => {
    if (!m) window.history.replaceState(null, "", `${base}/list/${year}/quarter/${quarter}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(() => {
    listClients(slug, year, quarter).then(
      (d) => {
        setList(d);
        setError("");
      },
      (e) => setError(errorText(e))
    );
  }, [slug, year, quarter]);
  useEffect(load, [load]);
  const current = year === today.getFullYear() && quarter === Math.floor(today.getMonth() / 3) + 1;
  const shift = (by: number) => {
    let q = quarter + by;
    let y = year;
    if (q < 1) {
      q = 4;
      y -= 1;
    } else if (q > 4) {
      q = 1;
      y += 1;
    }
    go(`${base}/list/${y}/quarter/${q}`);
  };
  const rows = (list?.clients || [])
    .filter((c) => !query || `${c.name} ${c.email} ${c.contact}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (desc ? -1 : 1) * a.name.localeCompare(b.name));
  const org = data.organization;
  const open = (c: FirmClient) => {
    if (c.onboard_step) go(`/firm/@${slug}/new/client/@${c.slug}`);
    else if (reachable.has(c.slug)) window.location.assign(`/@${c.slug}/home`);
  };
  return (
    <div className="org-column">
      <header className="org-head org-head-plain">
        <div className="org-head-row">
          <div className="org-head-title org-head-org">
            <EntityAvatar name={org.name} icon={org.icon} size={32} className="bordered" />
            <h1>{org.name}</h1>
          </div>
        </div>
      </header>
      <section className={`org-guide ${guide ? "" : "closed"}`}>
        <div className="org-guide-row">
          <button
            type="button"
            className="org-glass"
            aria-label={guide ? "Collapse onboarding guide" : "Expand onboarding guide"}
            onClick={() =>
              setGuide((v) => {
                try {
                  localStorage.setItem("kira.firm.guide", v ? "closed" : "open");
                } catch {
                  /* not remembered */
                }
                return !v;
              })
            }
          >
            <DSvgChevronRight size={20} className={guide ? "down" : ""} /> Kira Guide
          </button>
          <div className="org-guide-actions">
            <a className="org-glass" href="mailto:?subject=Kira%20feedback">
              <DSvgAnnouncement04 size={20} /> Send Feedback
            </a>
            {isAdmin && (
              <a
                className="org-glass"
                href={`/firm/@${slug}/new/client`}
                onClick={(e) => {
                  e.preventDefault();
                  go(`/firm/@${slug}/new/client`);
                }}
              >
                <DSvgPlus size={20} /> Add Client
              </a>
            )}
          </div>
        </div>
        {guide && (
          <div className="org-guide-cards">
            {FIRM_GUIDE.map((g) => (
              <a
                key={g.label}
                className="org-guide-card"
                href={g.to(slug)}
                onClick={(e) => {
                  if (g.to(slug).startsWith("mailto:")) return;
                  e.preventDefault();
                  go(g.to(slug));
                }}
              >
                <span>{g.label}</span>
                <g.Icon size={110} />
              </a>
            ))}
          </div>
        )}
      </section>
      <div className="org-firm-panel">
        <div className="org-firm-bar">
          <div className="org-firm-bar-row">
            <div className="org-quarter">
              <button type="button" className="org-q-arrow left" aria-label="Previous quarter" onClick={() => shift(-1)}>
                <DSvgChevronLeft size={20} />
              </button>
              <span className="org-q-label">
                <DSvgCalendar size={20} />
                <b>Q{quarter}</b>
                <span>{year}</span>
              </span>
              <button type="button" className="org-q-arrow right" aria-label="Next quarter" disabled={current} onClick={() => shift(1)}>
                <DSvgChevronRight size={20} />
              </button>
            </div>
            <label className="org-firm-search">
              <DSvgSearchSm size={14} />
              <input placeholder="Filter clients…" aria-label="Filter clients" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <button type="button" className="org-round" aria-label="Filter" onClick={() => setQuery("")}>
              <DSvgFilterFunnel02 size={20} />
            </button>
            <button type="button" className="org-round" aria-label="Sort" aria-pressed={desc} onClick={() => setDesc((v) => !v)}>
              <SortIcon />
            </button>
          </div>
        </div>
        <div className="org-firm-table-wrap">
          {error ? (
            <div className="org-error">
              <p>{error}</p>
            </div>
          ) : (
            <table className="org-firm-table">
              <colgroup>
                <col />
                {STATUS_COLUMNS.map((c) => (
                  <col key={c.key} className="status" />
                ))}
                <col className="divider" />
                <col className="actions" />
              </colgroup>
              <thead>
                <tr>
                  <th className="client">
                    <button type="button" className="org-sort on" onClick={() => setDesc((v) => !v)}>
                      <span>Client</span>
                      {desc ? <DSvgArrowDown size={14} /> : <DSvgArrowUp size={14} />}
                    </button>
                  </th>
                  {STATUS_COLUMNS.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  <th />
                  <th />
                </tr>
              </thead>
              <tbody>
                {!list ? (
                  <tr>
                    <td colSpan={11}>
                      <div className="org-loading" aria-busy="true" />
                    </td>
                  </tr>
                ) : rows.length ? (
                  rows.map((c) => (
                    <tr key={c.slug} className="clickable" onClick={() => open(c)}>
                      <td className="client">
                        <div className="org-fc">
                          <span className="org-fc-gap" />
                          <EntityAvatar name={c.name} icon={c.icon} size={32} />
                          <div className="org-fc-text">
                            <span className="org-fc-name">{c.name}</span>
                            <span className="org-fc-sub">
                              <span>{c.email || (c.onboard_step ? "Still setting up" : "")}</span>
                              {c.email && <CopyValue text={c.email} label={`Copy ${c.email}`} className="tiny" />}
                            </span>
                          </div>
                        </div>
                      </td>
                      {STATUS_COLUMNS.map((col) => (
                        <td key={col.key} className="status">
                          <StatusMark s={c.status[col.key]} label={col.label} />
                        </td>
                      ))}
                      <td className="divider">
                        <span />
                      </td>
                      <td className="actions">
                        {c.onboard_step ? (
                          <button type="button" className="org-pill-btn" onClick={(e) => { e.stopPropagation(); open(c); }}>
                            Resume Setup
                          </button>
                        ) : (
                          <div className="org-fc-actions" onClick={(e) => e.stopPropagation()}>
                            {c.lead && (
                              <a
                                className="org-fc-lead"
                                href={`${base}/settings/client/@${c.slug}`}
                                aria-label={`Open ${c.name} client settings from ${org.name}`}
                                title={c.lead.name}
                                onClick={(e) => {
                                  e.preventDefault();
                                  go(`${base}/settings/client/@${c.slug}`);
                                }}
                              >
                                <PersonAvatar name={c.lead.name} email={c.lead.email} size={24} />
                              </a>
                            )}
                            {isAdmin && (
                              <ActionMenu
                                label={`Open actions for ${c.name}`}
                                items={[
                                  ...(c.affiliated ? [
                                    { label: "Add Entity", Icon: DSvgBuilding02, onSelect: () => setAdding(c) },
                                  ] : []),
                                  {
                                    label: "Start Over…",
                                    Icon: DSvgRefreshCw01,
                                    onSelect: () => setResetting({ ...(data.entities.find((x) => x.slug === c.slug) || ({} as OrgEntity)), slug: c.slug, name: c.name }),
                                  },
                                ]}
                              />
                            )}
                            <a
                              className="org-fc-open"
                              href={`/@${c.slug}/home`}
                              aria-label={`Open ${c.name}`}
                              onClick={(e) => {
                                e.preventDefault();
                                open(c);
                              }}
                            >
                              <DSvgChevronRight size={16} />
                            </a>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={11}>
                      <div className="org-welcome">
                        <h2>{query ? "No clients match" : "Add your first client"}</h2>
                        <p>{query ? "Try another name or email." : "Set up a client’s books, banks and AutoCount in a few steps."}</p>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {adding && (
        <AddClientEntityModal
          firm={slug}
          client={{ slug: adding.slug, name: adding.name }}
          onClose={() => setAdding(null)}
          onAdded={() => {
            setAdding(null);
            load();
          }}
        />
      )}
      {resetting && (
        <StartOverModal
          entity={resetting}
          onClose={() => setResetting(null)}
          run={async (reason) => {
            const d = await run(() => startOver(slug, resetting.slug, reason), `${resetting.name} is starting over.`);
            if (d) {
              setResetting(null);
              load();
            }
            return d;
          }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Manage Team
const ManageTeam: React.FC<{
  data: OrgData;
  base: string;
  rest: string;
  isAdmin: boolean;
  run: Run;
  onSignOutSelf: () => void;
  onResendFailed: (e: unknown, retry: () => void) => void;
}> = ({ data, base, rest, isAdmin, run, onSignOutSelf, onResendFailed }) => {
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<OrgRole | "">("");
  const [entityFilter, setEntityFilter] = useState("");
  const [adding, setAdding] = useState(() => isAdmin && new URLSearchParams(window.location.search).get("openAddMember") === "true");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("openAddMember")) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const [all, setAll] = useState(false);
  const chosenId = rest.split("/")[2] || "";
  // Kira lists everyone by name (an invite's name is its email), filters fuzzily on name and role label.
  const sorted = [...data.employees].sort(byName);
  const people = sorted.filter(
    (p) =>
      (!query || fuzzy(query, p.name) || fuzzy(query, ROLE_TEXT[p.role])) &&
      (!roleFilter || p.role === roleFilter) &&
      (!entityFilter || p.entities.some((e) => e.slug === entityFilter && e.role !== "noaccess"))
  );
  const filtering = !!(query.trim() || roleFilter || entityFilter);
  const chosen = data.employees.find((p) => p.id === chosenId) || data.employees.find((p) => p.you) || sorted[0];
  useEffect(() => {
    if (chosen && chosen.id !== chosenId) window.history.replaceState(null, "", `${base}/team/${chosen.id}`);
  }, [chosen?.id]);
  const slug = data.organization.slug;
  const total = data.employees.length;

  return (
    <Frame
      title="Manage Team"
      Icon={DSvgUsers02}
      actions={
        isAdmin && (
          <button type="button" className="org-glass" onClick={() => setAdding(true)}>
            <DSvgPlus size={20} /> Add Team Member
          </button>
        )
      }
    >
      <div className="org-list">
        <ListSearch
          placeholder={filtering ? `${people.length} team ${people.length === 1 ? "member" : "members"}…` : `Filter ${total ? `${total} ` : ""}team ${total === 1 ? "member" : "members"}…`}
          value={query}
          onChange={setQuery}
          filters={
            <TeamFilters
              kind={data.organization.kind}
              entities={data.entities}
              role={roleFilter}
              entity={entityFilter}
              onRole={setRoleFilter}
              onEntity={setEntityFilter}
            />
          }
          active={!!(roleFilter || entityFilter)}
        />
        <div className="org-list-rows">
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`org-list-row ${chosen?.id === p.id ? "on" : ""}`}
              onClick={() => go(`${base}/team/${p.id}`)}
            >
              <PersonAvatar name={p.name} email={p.email} />
              <span className="org-list-text">
                <span className="org-list-line">
                  <span className="org-list-name">
                    {p.name}
                    {p.you && <i> (You)</i>}
                  </span>
                  {p.status === "pending" ? <PendingBadge size="sm" /> : <b>{p.entities.filter((e) => e.role !== "noaccess").length}</b>}
                </span>
                <small>{ROLE_TEXT[p.role]}</small>
              </span>
            </button>
          ))}
          {!people.length && (
            <div className="org-list-empty">
              <b>No team members match your filters</b>
              <span>Try adjusting your search or clearing filters.</span>
              <button
                type="button"
                className="org-pill small"
                onClick={() => {
                  setQuery("");
                  setRoleFilter("");
                  setEntityFilter("");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="org-detail">
        {chosen ? (
          <MemberDetail key={chosen.id} data={data} person={chosen} isAdmin={isAdmin} all={all} setAll={setAll} run={run} onSignOutSelf={onSignOutSelf} base={base} onResendFailed={onResendFailed} />
        ) : (
          <div className="org-detail-empty">Select a team member</div>
        )}
      </div>
      {adding && <AddMemberModal data={data} onClose={() => setAdding(false)} run={run} onDone={(id) => go(`/organization/@${slug}/team/${id}`)} />}
    </Frame>
  );
};

const ListSearch: React.FC<{ placeholder: string; value: string; onChange: (v: string) => void; filters?: React.ReactNode; active?: boolean }> = ({
  placeholder,
  value,
  onChange,
  filters,
  active,
}) => {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const pos = useAnchor(open, btn, "start", 264, 4);
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [btn, pop], close);
  return (
    <div className="org-search">
      <div className="org-search-row">
        <DSvgSearchSm size={20} />
        <input value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} />
        {filters && (
          <button ref={btn} type="button" className={`org-round ${open || active ? "on" : ""}`} aria-label="Open filters" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <DSvgFilterFunnel01 size={20} />
          </button>
        )}
      </div>
      {open &&
        pos &&
        createPortal(
          <div className="org-filters" ref={pop} style={{ top: pos.top, left: pos.left }}>
            <div className="org-filters-head">
              <span>Filters</span>
              <button type="button" className="org-round tiny" aria-label="Close filters" onClick={() => setOpen(false)}>
                <DSvgXClose size={16} />
              </button>
            </div>
            {filters}
          </div>,
          document.body
        )}
    </div>
  );
};

const TeamFilters: React.FC<{
  entities: OrgEntity[];
  role: OrgRole | "";
  entity: string;
  onRole: (r: OrgRole | "") => void;
  onEntity: (s: string) => void;
  kind?: string;
}> = ({ entities, role, entity, onRole, onEntity, kind = "" }) => {
  const [openKey, setOpenKey] = useState<"" | "role" | "entity">("");
  return (
    <div className="org-filters-list">
      <button type="button" className="org-filter-item" aria-expanded={openKey === "role"} onClick={() => setOpenKey(openKey === "role" ? "" : "role")}>
        <span>
          <DSvgImageUser size={24} />
          <b>Organization Role</b>
        </span>
        {role && <i className="org-filter-on">{ROLE_TEXT[role]}</i>}
      </button>
      {openKey === "role" && (
        <div className="org-filter-options">
          {(["", ...(kind === "accounting_firm" ? ["admin", "accountmanager", "limited"] : ["admin", "readonly"])] as string[]).map((r) => (
            <label key={r || "any"}>
              <input type="radio" checked={role === r} onChange={() => onRole(r as OrgRole | "")} /> {r ? ROLE_TEXT[r] : "Any role"}
            </label>
          ))}
        </div>
      )}
      <button type="button" className="org-filter-item last" aria-expanded={openKey === "entity"} onClick={() => setOpenKey(openKey === "entity" ? "" : "entity")}>
        <span>
          <DSvgBuilding02 size={24} />
          <b>Assigned Entities</b>
        </span>
        {entity && <i className="org-filter-on">1</i>}
      </button>
      {openKey === "entity" && (
        <div className="org-filter-options">
          <label>
            <input type="radio" checked={!entity} onChange={() => onEntity("")} /> Any entity
          </label>
          {entities.map((e) => (
            <label key={e.slug}>
              <input type="radio" checked={entity === e.slug} onChange={() => onEntity(e.slug)} /> {e.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

/** Kira' entity filters: Plan Type and Assigned Team Members. */
const EntityFilters: React.FC<{ data: OrgData; plan: string; member: string; onPlan: (p: string) => void; onMember: (id: string) => void }> = ({
  data,
  plan,
  member,
  onPlan,
  onMember,
}) => {
  const [openKey, setOpenKey] = useState<"" | "plan" | "member">("");
  const plans = [...new Set(data.entities.map((e) => e.plan))].sort((a, b) => a.localeCompare(b));
  const people = [...data.employees].sort(byName);
  return (
    <div className="org-filters-list">
      <button type="button" className="org-filter-item" aria-expanded={openKey === "plan"} onClick={() => setOpenKey(openKey === "plan" ? "" : "plan")}>
        <span>
          <DSvgPackage size={24} />
          <b>Plan Type</b>
        </span>
        {plan && <i className="org-filter-on">{plan}</i>}
      </button>
      {openKey === "plan" && (
        <div className="org-filter-options">
          <label>
            <input type="radio" checked={!plan} onChange={() => onPlan("")} /> Any plan
          </label>
          {plans.map((p) => (
            <label key={p}>
              <input type="radio" checked={plan === p} onChange={() => onPlan(p)} /> {p}
            </label>
          ))}
        </div>
      )}
      <button type="button" className="org-filter-item last" aria-expanded={openKey === "member"} onClick={() => setOpenKey(openKey === "member" ? "" : "member")}>
        <span>
          <DSvgUsers02 size={24} />
          <b>Assigned Team Members</b>
        </span>
        {member && <i className="org-filter-on">1</i>}
      </button>
      {openKey === "member" && (
        <div className="org-filter-options">
          <label>
            <input type="radio" checked={!member} onChange={() => onMember("")} /> Anyone
          </label>
          {people.map((p) => (
            <label key={p.id}>
              <input type="radio" checked={member === p.id} onChange={() => onMember(p.id)} /> {p.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

const MemberDetail: React.FC<{
  data: OrgData;
  person: OrgEmployee;
  isAdmin: boolean;
  all: boolean;
  setAll: (v: boolean) => void;
  run: Run;
  onSignOutSelf: () => void;
  base: string;
  onResendFailed: (e: unknown, retry: () => void) => void;
}> = ({ data, person, isAdmin, all, setAll, run, onSignOutSelf, base, onResendFailed }) => {
  const slug = data.organization.slug;
  const access = new Map(person.entities.map((e) => [e.slug, e.role]));
  const shown = data.entities.filter((e) => all || (access.get(e.slug) && access.get(e.slug) !== "noaccess"));
  const pending = person.status === "pending";
  const [confirm, setConfirm] = useState<"" | "remove" | "revoke">("");
  const [resending, setResending] = useState(false);
  const orgName = data.organization.name;
  if (pending) {
    // Kira' pending invite: only the invite card (avatar, email, Invite Pending, Revoke / Resend).
    return (
      <div className="org-detail-inner">
        <div className="org-invite-card-pending">
          <div className="org-person-main">
            <PersonAvatar name={person.email} size={64} text />
            <div className="org-person-text">
              <div className="org-person-name">{person.email}</div>
              <div className="org-badge-line">
                <PendingBadge size="md" />
              </div>
            </div>
          </div>
          {isAdmin && (
            <div className="org-invite-buttons">
              <button type="button" className="org-btn medium ghost-dark" disabled={resending} onClick={() => setConfirm("revoke")}>
                <DSvgSlashCircle01 size={20} />
                Revoke Invite
              </button>
              <button
                type="button"
                className="org-btn medium secondary-dark"
                disabled={resending}
                onClick={async () => {
                  setResending(true);
                  const resend = async (): Promise<void> => {
                    await run(
                      () => resendInvitation(slug, person.id),
                      (d) => (d.email_sent ? `Resent invite for ${person.email}` : inviteOutcome(d)),
                      (err) => onResendFailed(err, () => void resend())
                    );
                  };
                  await resend();
                  setResending(false);
                }}
              >
                <DSvgReverseRight size={20} />
                Resend Invite
              </button>
            </div>
          )}
        </div>
        {confirm === "revoke" && (
          <ConfirmModal
            header="Revoke invite"
            description={`Are you sure you want to revoke this invitation to ${orgName}?`}
            confirmLabel="Revoke Invite"
            errorText="Something went wrong revoking the invite. Please try again."
            preview={{ title: person.email }}
            onCancel={() => setConfirm("")}
            onConfirm={async () => {
              await revokeInvitation(slug, person.id);
              const d = await run(() => readOrganization(slug) as Promise<OrgData & EmailOutcome>, `Revoked invite for ${person.email}`);
              const next = d && [...d.employees].sort(byName).find((p) => p.status !== "pending");
              go(next ? `${base}/team/${next.id}` : `${base}/team`);
            }}
          />
        )}
      </div>
    );
  }
  // Kira' organization role menu: the roles the person may be given (not yourself), then Remove; disabled when
  // there is nothing else to choose.
  const roleChoices = orgRoleItems(data.organization.kind, data.me.role);
  const roleItems = [...(person.you ? roleChoices.filter((i) => i.key === person.role) : roleChoices), REMOVE_ITEM];
  return (
    <div className="org-detail-inner">
      <div className="org-person-card">
        <div className="org-person-main">
          <PersonAvatar name={person.name} email={person.email} size={64} />
          <div className="org-person-text">
            <div className="org-person-name">
              {person.name}
              {person.you && <i> (You)</i>}
            </div>
            <div className="org-person-line">
              <DSvgMail01 size={16} />
              <span>{person.email}</span>
            </div>
            <Activity p={person} />
          </div>
        </div>
        <div className="org-person-side">
          <RolePicker
            value={person.role}
            label={`Organization role for ${person.name}`}
            title={{ label: "Organization Role", Icon: DSvgImageUser }}
            items={roleItems}
            disabled={!isAdmin || !roleItems.some((i) => i.key !== person.role)}
            onPick={(key) => {
              if (key === "remove") setConfirm("remove");
              else run(() => updateEmployee(slug, person.id, { role: key as OrgRole }), "Access updated.");
            }}
          />
        </div>
      </div>
      {confirm === "remove" && (
        <ConfirmModal
          header={person.you ? `Leave ${orgName}` : `Remove from ${orgName}`}
          description={
            person.you ? `Are you sure you want to leave ${orgName}? You will lose access to this organization.` : `Are you sure you want to remove this team member from ${orgName}?`
          }
          confirmLabel={person.you ? "Leave" : "Remove"}
          errorText={person.you ? "There was a problem removing your account. Please try again." : "There was a problem removing their account. Please try again."}
          preview={{ title: person.name, subtitle: person.email }}
          onCancel={() => setConfirm("")}
          onConfirm={async () => {
            const out = (await removeEmployee(slug, person.id)) as OrgData & { removed_self?: boolean };
            if (out.removed_self) onSignOutSelf();
            else {
              await run(() => readOrganization(slug) as Promise<OrgData & EmailOutcome>);
              go(`${base}/team`);
            }
          }}
        />
      )}

      <div className="org-default-card">
        <div className="org-default-text">
          <div className="org-default-title">
            <DSvgUserCircle size={20} />
            <span>Default entity role</span>
          </div>
          <span className="org-default-hint">{firstName(person)} will be assigned this role on all new entities</span>
        </div>
        <RolePicker
          value={person.default_entity_role}
          label={`Default entity role for ${person.name}`}
          items={entityRoleItems("new")}
          disabled={!isAdmin}
          onPick={(key) => run(() => updateEmployee(slug, person.id, { default_entity_role: key as EntityRole }), "Access updated.")}
        />
      </div>

      <div className="org-access-card">
        <div className="org-access-head">
          <div className="org-access-title">
            <DSvgBuilding02 size={20} />
            <span>Entities</span>
          </div>
          <Toggle all={all} onChange={setAll} />
        </div>
        <div className="org-access-list">
          {shown.map((e) => {
            const role = (access.get(e.slug) || "noaccess") as EntityRole;
            return (
              <div key={e.slug} className="org-access-row">
                <EntityAvatar name={e.name} icon={e.icon} size={32} />
                <div className="org-access-text">
                  <span>{e.name}</span>
                  <small>
                    {e.members} {e.members === 1 ? "Member" : "Members"}
                  </small>
                </div>
                <RolePicker
                  small
                  value={role}
                  label={`Entity role for ${e.name}`}
                  title={{ label: "Entity Role", Icon: DSvgBuilding02 }}
                  items={entityRoleItems("this")}
                  disabled={!isAdmin}
                  onPick={(key) => run(() => setEntityAccess(slug, person.id, e.slug, key as EntityRole), "Access updated.")}
                />
              </div>
            );
          })}
          {!shown.length && <div className="org-access-empty">{person.name} does not have any entities.</div>}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- Add Team Member (Kira: 552px modal)
const AddMemberModal: React.FC<{ data: OrgData; onClose: () => void; run: Run; onDone: (id: string) => void }> = ({ data, onClose, run, onDone }) => {
  const [email, setEmail] = useState("");
  const firmTeam = data.organization.kind === "accounting_firm";
  const [role, setRole] = useState<OrgRole>(firmTeam ? "limited" : "admin");
  const [entityRole, setEntityRole] = useState<EntityRole | "custom">("manager");
  const [custom, setCustom] = useState<Record<string, EntityRole>>({});
  const [busy, setBusy] = useState(false);
  const [addressProblem, setAddressProblem] = useState("");
  const [sendProblem, setSendProblem] = useState("");
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const org = data.organization;
  const roleOf = (slug: string): EntityRole => (entityRole === "custom" ? custom[slug] || "manager" : entityRole);
  const items: MenuItem[] = [
    ...entityRoleItems("new"),
    { key: "custom", label: "Customize", trigger: "Custom", hint: "Choose a specific access role for each entity.", Icon: DSvgTool02, divider: true },
  ];
  return (
    <Modal onClose={onClose} className="org-invite">
      <div className="org-invite-head">
        <EntityAvatar name={org.name} icon={org.icon} size={36} />
        <span>{org.name}</span>
      </div>
      <form
        className="org-invite-body"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid || busy) return;
          setBusy(true);
          setAddressProblem("");
          setSendProblem("");
          const out = await run(
            () =>
              sendInvitation(org.slug, {
                email: email.trim(),
                role,
                default_entity_role: entityRole === "custom" ? "manager" : entityRole,
                entities: data.entities.map((x) => ({ entity: x.slug, role: roleOf(x.slug) })),
              }),
            inviteOutcome,
            (err) => {
              const status = err instanceof ApiError ? err.status : 0;
              if (status === 409 || status === 422) setAddressProblem(errorText(err));
              else setSendProblem(errorText(err) || "Couldn’t send invite. Try again.");
            }
          );
          setBusy(false);
          if (out) {
            onClose();
            onDone((out as unknown as { invited: string }).invited);
          }
        }}
      >
        <div className="org-invite-card">
          <div className="org-invite-card-head">
            <DSvgUserPlus01 size={22} />
            <span>Add Team Member</span>
          </div>
          {addressProblem && (
            <div className="org-invite-error" role="alert">
              <DSvgAlertTriangle size={15} />
              <div>{addressProblem}</div>
            </div>
          )}
          <label className="org-field org-invite-email">
            <span>Email Address</span>
            <input
              type="email"
              value={email}
              placeholder="name@email.com"
              aria-invalid={!!addressProblem}
              className={addressProblem ? "invalid" : ""}
              onChange={(e) => {
                setEmail(e.target.value);
                setAddressProblem("");
              }}
            />
          </label>
        </div>
        <div className="org-invite-card">
          <div className="org-invite-card-head">
            <DSvgBuilding07 size={22} />
            <span className="grow">Organization Role</span>
            <RolePicker
              value={role}
              label={firmTeam ? "Firm role" : "Organization role"}
              items={orgRoleItems(data.organization.kind, data.me.role)}
              onPick={(k) => setRole(k as OrgRole)}
            />
          </div>
        </div>
        <div className="org-invite-card" hidden={firmTeam}>
          <div className="org-invite-card-head">
            <DSvgBuilding02 size={22} />
            <span className="grow">Entity Access</span>
            <RolePicker
              value={entityRole}
              label="Entity access"
              items={items}
              onPick={(k) => setEntityRole(k as EntityRole | "custom")}
            />
          </div>
          <div className="org-invite-entities">
            {data.entities.length ? (
              data.entities.map((x) => (
                <div key={x.slug} className="org-invite-entity">
                  <EntityAvatar name={x.name} icon={x.icon} size={32} />
                  <div className="org-access-text">
                    <span>{x.name}</span>
                    <small>
                      {x.members} {x.members === 1 ? "Member" : "Members"}
                    </small>
                  </div>
                  {entityRole === "custom" && (
                    <RolePicker small value={roleOf(x.slug)} label={`Entity role for ${x.name}`} items={entityRoleItems("this")} onPick={(k) => setCustom((c) => ({ ...c, [x.slug]: k as EntityRole }))} />
                  )}
                </div>
              ))
            ) : (
              <div className="org-access-empty">
                <b>No entities yet</b> Entities added to this organization will appear here so you can set legal entity access for new team members.
              </div>
            )}
          </div>
        </div>
        <div className="org-invite-foot">
          {sendProblem && <span className="org-invite-foot-error" role="alert">{sendProblem}</span>}
          <button type="button" className="org-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="org-btn primary" disabled={!valid || busy}>
            Send Invite
          </button>
        </div>
      </form>
    </Modal>
  );
};

/** Kira' confirm dialog for Remove / Leave / Revoke invite: description, an orange error line when it fails, the
 *  person (32px avatar, title, subtitle), Cancel and an orange confirm button. */
const ConfirmModal: React.FC<{
  header: string;
  description: string;
  confirmLabel: string;
  errorText: string;
  preview: { title: string; subtitle?: string };
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}> = ({ header, description, confirmLabel, errorText: fallback, preview, onCancel, onConfirm }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal onClose={busy ? () => undefined : onCancel} className="org-alert org-confirm-modal org-remove-client org-confirm-plain">
      <div className="org-alert-head">
        <DSvgAlertTriangle size={22} />
        <b>{header}</b>
      </div>
      <div className="org-alert-body">
        <div className="org-confirm">
          <p>{description}</p>
          {error && <div className="org-confirm-error">{error}</div>}
          <div className="org-confirm-preview">
            <PersonAvatar name={preview.title} size={32} text />
            <div>
              <span>{preview.title}</span>
              {preview.subtitle && <small>{preview.subtitle}</small>}
            </div>
          </div>
        </div>
      </div>
      <div className="org-alert-foot">
        <button type="button" className="org-btn ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="org-btn danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm();
              onCancel();
            } catch (e) {
              setError(e instanceof Error && e.message.trim() ? e.message : fallback);
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
};

const Modal: React.FC<{ onClose: () => void; className?: string; children: React.ReactNode }> = ({ onClose, className = "", children }) => {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className="org-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="org-modal-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className={`org-modal ${className}`} role="dialog" aria-modal="true">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

// ---------------------------------------------------------------- Manage Entities
const ManageEntities: React.FC<{ data: OrgData; base: string; rest: string; isAdmin: boolean; run: Run }> = ({ data, base, rest, isAdmin, run }) => {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [plan, setPlan] = useState("");
  const [member, setMember] = useState("");
  const chosenSlug = (rest.split("/")[2] || "").replace(/^@/, "");
  const sorted = [...data.entities].sort(byName);
  const list = sorted.filter(
    (e) =>
      (!query || fuzzy(query, e.name)) &&
      (!plan || e.plan === plan) &&
      (!member || data.employees.some((p) => p.id === member && p.entities.some((x) => x.slug === e.slug && x.role !== "noaccess")))
  );
  const chosen = data.entities.find((e) => e.slug === chosenSlug) || sorted[0];
  const filtering = !!(query.trim() || plan || member);
  useEffect(() => {
    if (chosen && chosen.slug !== chosenSlug) window.history.replaceState(null, "", `${base}/entities/@${chosen.slug}`);
  }, [chosen?.slug]);
  const total = data.entities.length;
  return (
    <Frame title="Manage Entities" Icon={DSvgBuilding02}>
      <div className="org-list">
        <ListSearch
          placeholder={filtering ? `${list.length} ${list.length === 1 ? "entity" : "entities"}…` : `Filter ${total ? `${total} ` : ""}${total === 1 ? "entity" : "entities"}…`}
          value={query}
          onChange={setQuery}
          filters={<EntityFilters data={data} plan={plan} member={member} onPlan={setPlan} onMember={setMember} />}
          active={!!(plan || member)}
        />
        <div className="org-list-rows">
          {list.map((e) => (
            <button key={e.slug} type="button" className={`org-list-row ${chosen?.slug === e.slug ? "on" : ""}`} onClick={() => go(`${base}/entities/@${e.slug}`)}>
              <EntityAvatar name={e.name} icon={e.icon} />
              <span className="org-list-text">
                <span className="org-list-line">
                  <span className="org-list-name">{e.name}</span>
                  <b>{e.members}</b>
                </span>
                <small>{e.plan}</small>
              </span>
            </button>
          ))}
          {!list.length && (
            <div className="org-list-empty">
              <b>No entities match your search</b>
            </div>
          )}
        </div>
      </div>
      <div className="org-detail">
        {chosen ? <EntityDetail key={chosen.slug} data={data} entity={chosen} isAdmin={isAdmin} all={all} setAll={setAll} run={run} base={base} /> : <div className="org-detail-empty">Select an entity</div>}
      </div>
    </Frame>
  );
};

const EntityDetail: React.FC<{ data: OrgData; entity: OrgEntity; isAdmin: boolean; all: boolean; setAll: (v: boolean) => void; run: Run; base: string }> = ({
  data,
  entity,
  isAdmin,
  all,
  setAll,
  run,
  base,
}) => {
  const [menu, setMenu] = useState(false);
  const [resetting, setResetting] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const pos = useAnchor(menu, btn, "end", 200, 8);
  const close = useCallback(() => setMenu(false), []);
  useOutside(menu, [btn, pop], close);
  const slug = data.organization.slug;
  const roleOn = (p: OrgEmployee) => (p.entities.find((e) => e.slug === entity.slug)?.role || "noaccess") as EntityRole;
  const people = [...data.employees].sort(byName).filter((p) => all || roleOn(p) !== "noaccess");
  return (
    <div className="org-detail-inner">
      <div className="org-person-card entity">
        <div className="org-person-main">
          <EntityAvatar name={entity.name} icon={entity.icon} size={64} className="big" />
          <div className="org-person-text">
            <div className="org-person-name">{entity.name}</div>
            <div className="org-person-line">
              <DSvgMail01 size={16} />
              <CopyValue text={`@${entity.slug}`} label={`Copy @${entity.slug}`} />
            </div>
          </div>
        </div>
        <div className="org-entity-side">
          <PlanBadge plan={entity.plan} big />
          {isAdmin && (
            <button ref={btn} type="button" className={`org-round ${menu ? "on" : ""}`} aria-label="Open entity actions" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              <DSvgDotsVerticalSolid size={20} />
            </button>
          )}
        </div>
      </div>
      {menu &&
        pos &&
        createPortal(
          <div className="org-actions" ref={pop} role="menu" style={{ top: pos.top, left: pos.left }}>
            <a role="menuitem" href={`/@${entity.slug}/settings`}>
              <DSvgSettings01 size={20} />
              <span>Settings</span>
            </a>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                setResetting(true);
              }}
            >
              <DSvgRefreshCw01 size={20} />
              <span>Start over…</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                go(`${base}/settings/subscription`);
              }}
            >
              <DSvgSettings01 size={20} />
              <span>Manage subscription</span>
            </button>
          </div>,
          document.body
        )}
      <div className="org-access-card">
        <div className="org-access-head">
          <div className="org-access-title">
            <DSvgUsers02 size={20} />
            <span>Team Members</span>
          </div>
          <Toggle all={all} onChange={setAll} />
        </div>
        <div className="org-access-list">
          {people.map((p) => {
            const pendingRow = p.status === "pending";
            const act = activity(p);
            return (
              <div key={p.id} className={`org-access-row ${pendingRow ? "pending" : ""} ${roleOn(p) === "noaccess" ? "muted" : ""}`}>
                <PersonAvatar name={p.name} email={p.email} size={32} />
                <div className="org-access-text">
                  <span>{p.name}</span>
                  {act && <small>{act.text}</small>}
                </div>
                {pendingRow && <PendingBadge size="md" />}
                <RolePicker
                  small
                  value={roleOn(p)}
                  label={`Entity role for ${p.name}`}
                  title={{ label: "Entity Role", Icon: DSvgBuilding02 }}
                  items={entityRoleItems("this")}
                  disabled={!isAdmin || pendingRow}
                  onPick={(key) => run(() => setEntityAccess(slug, p.id, entity.slug, key as EntityRole), "Access updated.")}
                />
              </div>
            );
          })}
          {!people.length && <div className="org-access-empty">{entity.name} does not have any team members.</div>}
        </div>
      </div>
      {resetting && <StartOverModal entity={entity} onClose={() => setResetting(false)} run={(reason) => run(() => startOver(slug, entity.slug, reason), (d) => `${entity.name} was reset. ${(d as { backup?: string }).backup ? "A copy of the old books was kept." : ""}`)} />}
    </div>
  );
};

/** Kira' ResetEntityModal ("Start over"), worded for Kira; the reason is required. */
const StartOverModal: React.FC<{ entity: OrgEntity; onClose: () => void; run: (reason: string) => Promise<unknown> }> = ({ entity, onClose, run }) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={busy ? () => undefined : onClose} className="org-alert">
      <div className="org-alert-head">
        <DSvgRefreshCw01 size={22} />
        <b>Start over</b>
      </div>
      <div className="org-alert-body">
        <div>This will completely reset {entity.name} on Kira.</div>
        <div className="org-alert-list">
          <div>You’ll be able to…</div>
          <ul>
            <li>Choose a different start date</li>
            <li>Start fresh with Kira</li>
            <li>Re-import all data</li>
          </ul>
        </div>
        <div className="org-alert-note">All data will be removed. Kira keeps a copy of the old books on this computer.</div>
        <label className="org-field">
          <span>Please tell us why you are starting over</span>
          <textarea value={reason} autoFocus aria-required onChange={(e) => setReason(e.target.value)} disabled={busy} />
        </label>
      </div>
      <div className="org-alert-foot">
        <button type="button" className="org-btn ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="org-btn danger"
          disabled={!reason.trim() || busy}
          onClick={async () => {
            setBusy(true);
            await run(reason.trim());
            setBusy(false);
            onClose();
          }}
        >
          {busy ? "Starting over" : "Start over"}
        </button>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------- Add an entity
const COUNTRIES = ["Malaysia", "Singapore", "Indonesia", "Thailand", "Philippines", "Hong Kong", "Australia", "United Kingdom", "United States", "Canada", "India", "China", "Japan"];

const AddEntityModal: React.FC<{ data: OrgData; onClose: () => void; run: Run }> = ({ data, onClose, run }) => {
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [country, setCountry] = useState("Malaysia");
  const [icon, setIcon] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const org = data.organization;
  return (
    <Modal onClose={onClose} className="org-add-entity">
      <div className="org-add-inner">
        <form
          className="org-add-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim() || busy) return;
            setBusy(true);
            const out = await run(() => addEntity(org.slug, { name: name.trim(), website: website.trim(), country, icon }), `${name.trim()} was added.`);
            setBusy(false);
            if (out) window.location.assign(`/@${(out as unknown as { created: string }).created}/home`);
          }}
        >
          <div className="org-add-head">
            <EntityAvatar name={org.name} icon={org.icon} size={56} className="bordered big" />
            <div>
              <h1>Add an entity to {org.name}</h1>
              <div>Tell us about your entity to start automating its books.</div>
            </div>
          </div>
          <div className="org-add-row">
            <div className="org-add-fields">
              <label className="org-field">
                <span>Entity Name</span>
                <input value={name} autoFocus maxLength={160} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="org-field">
                <span>
                  Website <i>(Optional)</i>
                </span>
                <input value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>
              <label className="org-field">
                <span>Country</span>
                <select value={country} onChange={(e) => setCountry(e.target.value)}>
                  {COUNTRIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <div className="org-add-logo">
                <input
                  ref={file}
                  type="file"
                  hidden
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) readLogo(f, 280).then(setIcon, (x) => setErr(errorText(x)));
                  }}
                />
                {icon ? <img src={icon} alt="" /> : (
                  <span className="org-add-logo-box">
                    <DSvgBuilding02 size={21} />
                  </span>
                )}
                <button type="button" className="org-text-btn" onClick={() => file.current?.click()}>
                  <DSvgUpload01 size={16} /> Upload Logo
                </button>
              </div>
              {err && <div className="org-field-error">{err}</div>}
            </div>
            <div className="org-add-preview" aria-hidden="true">
              <div className="org-add-preview-card">
                <div className="org-add-preview-org">
                  <EntityAvatar name={org.name} icon={org.icon} size={24} className="bordered" />
                  <b>{org.name}</b>
                </div>
                <div className="org-card preview">
                  <div className="org-card-inner">
                    <div className="org-card-top">
                      {icon ? <img className="org-avatar bordered" src={icon} alt="" style={{ width: 41, height: 41 }} /> : (
                        <span className="org-add-logo-box big">
                          <DSvgBuilding02 size={26} />
                        </span>
                      )}
                    </div>
                    <div className="org-card-name">
                      <span className={name ? "" : "placeholder"}>{name || "Entity Name"}</span>
                    </div>
                  </div>
                  <div className="org-card-foot">
                    <span className="org-card-members">
                      <DSvgUsers02 size={20} />
                      <b>1</b>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="org-add-foot">
            <button type="button" className="org-btn soft" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="org-btn primary wide" disabled={!name.trim() || busy}>
              Add Entity
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------- a firm's clients (Kira: affiliations, captured 2026-11-18)
/** Kira' small actions menu (the client row's ⋮): 200px, 36px rows, 20px icons, 12px labels. */
const ActionMenu: React.FC<{
  label: string;
  items: { label: string; Icon?: Icon; onSelect: () => void; disabled?: string }[];
  /** Kira' Menu trigger sizes: the 24px row button by default; "default" is its 40px circle (20px dots). */
  size?: "row" | "default";
  /** The menu itself: Kira' default Menu (14/800 items sized to their labels, at least 140px) comes with the 40px
   * trigger; a 24px trigger can open it too (Firm Settings → Colleagues → Role Settings). */
  menu?: "row" | "default";
}> = ({ label, items, size = "row", menu: menuKind }) => {
  const plain = (menuKind ?? size) === "default";
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const pos = useAnchor(open, btn, "end", 200, 8);
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [btn, menu], close);
  // Kira' default Menu (Radix/floating-ui) sizes to its labels and lands on whole pixels: its left edge is
  // round(trigger right − menu width), its top round(trigger bottom + 8).
  const [snap, setSnap] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!plain || !open || !pos || !btn.current || !menu.current) return setSnap(null);
    const r = btn.current.getBoundingClientRect();
    setSnap({ top: Math.round(r.bottom + 8), left: Math.round(r.right - menu.current.getBoundingClientRect().width) });
  }, [plain, open, pos]);
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`${size === "default" ? "org-menu-circle" : "org-fc-menu"} ${open ? "open" : ""}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <DSvgDotsVerticalSolid size={size === "default" ? 20 : 16} />
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            className={`org-action-menu ${plain ? "org-menu-default" : ""}`}
            ref={menu}
            role="menu"
            style={plain ? (snap ? snap : { top: pos.top, left: pos.left, visibility: "hidden" }) : { top: pos.top, left: pos.left }}
          >
            {items.map((i) => (
              <button
                key={i.label}
                type="button"
                role="menuitem"
                aria-disabled={!!i.disabled}
                title={i.disabled}
                onClick={() => {
                  if (i.disabled) return;
                  setOpen(false);
                  i.onSelect();
                }}
              >
                {i.Icon && <i.Icon size={20} />}
                <span>{i.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

const CLIENT_ROLE_ITEMS: MenuItem[] = [
  { key: "client", label: "Client", hint: "Access to all tools. Can comment, tag, and share.", Icon: DSvgImageUser },
  { key: "readonly", label: "Read Only", hint: "Read only access to all tools.", Icon: DSvgEye },
];
const clientMessage = (client: string, first: string) =>
  `Excited to share ${client}’s finances on Kira! Stay up to date on your finances and monthly reports.\n\nBest,\n${first || "Your accountant"}`;
type ClientRow = { first: string; last: string; email: string };
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Kira' Invite Client (SendManagedOperatorInvitation): Client Info (Add More Clients), Role, Message → "Invite sent!". */
const InviteClientModal: React.FC<{
  firm: { slug: string; name: string; icon: string };
  client: { slug: string; name: string; icon: string };
  sender: string;
  onClose: () => void;
  onSent: () => void;
  /** Kira' showViewUsers: the "View All Clients" button, which turns the dialog to the client's people. */
  showViewUsers?: boolean;
}> = ({ firm, client, sender, onClose, onSent, showViewUsers }) => {
  const [rows, setRows] = useState<ClientRow[]>([{ first: "", last: "", email: "" }]);
  const [role, setRole] = useState<"client" | "readonly">("client");
  const [message, setMessage] = useState(() => clientMessage(client.name, sender));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  // Kira checks each email as it's typed, against you, the emails already added here, the firm's colleagues (joined
  // or still invited) and the client's own people; the server checks the same again on Send.
  const [known, setKnown] = useState<{ me: string; colleagues: Set<string>; team: Set<string>; canViewAccess: boolean } | null>(null);
  const [typed, setTyped] = useState<boolean[]>([false]);
  // Kira' modal states InviteClients | MyClients ("View All Clients"), in the same dialog.
  const [view, setView] = useState<"invite" | "clients">("invite");
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const applyDetail = useCallback((d: ClientDetail) => {
    setDetail(d);
    const low = (s: string) => s.trim().toLowerCase();
    setKnown({
      me: low(d.colleagues.find((c) => c.you)?.email || ""),
      colleagues: new Set(d.colleagues.filter((c) => c.status === "active" || c.status === "pending").map((c) => low(c.email))),
      team: new Set(d.client.team.map((p) => low(p.email))),
      // Kira shows "View Access" to whoever may change colleagues' access (Employees: Update).
      canViewAccess: d.me.role === "admin" || d.me.role === "accountmanager",
    });
  }, []);
  useEffect(() => {
    let live = true;
    readClient(firm.slug, client.slug).then(
      (d) => {
        if (live) applyDetail(d);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [firm.slug, client.slug, applyDetail]);
  const formError = useMemo((): "self" | "duplicate" | "colleague" | "alreadyHasAccess" | null => {
    if (busy) return null;
    for (let i = 0; i < rows.length; i++) {
      const email = rows[i].email.trim().toLowerCase();
      if (!typed[i] || !email) continue;
      if (known?.me && email === known.me) return "self";
      if (rows.slice(0, i).some((r) => r.email.trim().toLowerCase() === email)) return "duplicate";
      if (known?.colleagues.has(email)) return "colleague";
      if (known?.team.has(email)) return "alreadyHasAccess";
    }
    return null;
  }, [rows, typed, known, busy]);
  const accessPath = `/firm/@${firm.slug}/settings/client/@${client.slug}`;
  const formErrorText =
    formError === "self" ? (
      "You cannot invite yourself to your client’s legal entity"
    ) : formError === "duplicate" ? (
      "This email address has already been added"
    ) : formError === "colleague" ? (
      <>
        You cannot invite your colleague as a client.{" "}
        {known?.canViewAccess && (
          <a
            className="org-invite-error-link"
            href={accessPath}
            onClick={(e) => {
              e.preventDefault();
              onClose();
              go(accessPath);
            }}
          >
            View Access
          </a>
        )}
      </>
    ) : formError === "alreadyHasAccess" ? (
      "This person has already been invited"
    ) : null;
  const ready = rows.every((r) => r.first.trim() && r.last.trim() && EMAIL_OK.test(r.email.trim())) && !busy && !formError;
  const set = (i: number, k: keyof ClientRow, v: string) => {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
    if (k === "email") setTyped((t) => t.map((x, j) => (j === i ? true : x)));
  };
  if (sent)
    return (
      <Modal onClose={onClose} className="org-cinv-sent">
        <div className="org-cinv-hero">
          <span>
            <DSvgCheck size={62} />
          </span>
        </div>
        <div className="org-cinv-pair">
          <EntityAvatar name={firm.name} icon={firm.icon} size={36} />
          <EntityAvatar name={client.name} icon={client.icon} size={36} />
        </div>
        <b className="org-cinv-pair-name">{client.name}</b>
        <h2>Invite sent!</h2>
        <p>A secure link with full access to Kira has been sent.</p>
        <button type="button" className="org-btn primary org-cinv-close" onClick={onClose}>
          Close
        </button>
      </Modal>
    );
  return (
    <Modal onClose={busy ? () => undefined : onClose} className={`org-invite org-cinv ${view === "clients" ? "org-cinv-viewing" : ""}`}>
      <div className="org-cinv-head">
        <DSvgUserPlus01 size={24} />
        <span>{view === "clients" ? "Clients" : "Invite Client"}</span>
      </div>
      {view === "clients" ? (
        <ClientPeopleView firm={firm} client={client} detail={detail} onChanged={applyDetail} onClose={onClose} onInvite={() => setView("invite")} />
      ) : (
      <form
        className="org-cinv-body"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready) return;
          setBusy(true);
          setProblem("");
          try {
            for (const r of rows)
              await inviteClient(firm.slug, client.slug, { given_name: r.first.trim(), family_name: r.last.trim(), email: r.email.trim(), role, message });
            onSent();
            setSent(true);
          } catch (x) {
            setProblem(errorText(x) || "We’re sorry — Invites failed to send");
          } finally {
            setBusy(false);
          }
        }}
      >
        <section className="org-cinv-card">
          <div className="org-cinv-card-head tall">
            <DSvgInfoCircle size={16} />
            <b>Client Info</b>
            {showViewUsers && (
              <button type="button" className="org-cinv-mini" onClick={() => setView("clients")}>
                <DSvgUsers02 size={16} /> View All Clients
              </button>
            )}
          </div>
          {(formErrorText || problem) && (
            <div className="org-invite-error" role="alert">
              <DSvgAlertTriangle size={15} />
              <div>{formErrorText || problem}</div>
            </div>
          )}
          {rows.map((r, i) => (
            <div key={i} className="org-cinv-person">
              <div className="org-cinv-names">
                <label className="org-cinv-field">
                  <span>First Name</span>
                  <input name="givenName" value={r.first} onChange={(e) => set(i, "first", e.target.value)} />
                </label>
                <label className="org-cinv-field">
                  <span>Last Name</span>
                  <input name="familyName" value={r.last} onChange={(e) => set(i, "last", e.target.value)} />
                </label>
              </div>
              <label className="org-cinv-field">
                <span>Email</span>
                <input name="emailAddress" type="email" value={r.email} onChange={(e) => set(i, "email", e.target.value)} />
              </label>
            </div>
          ))}
          <button
            type="button"
            className="org-cinv-more"
            onClick={() => {
              setRows((rs) => [...rs, { first: "", last: "", email: "" }]);
              setTyped((t) => [...t, false]);
            }}
          >
            <DSvgUserPlus01 size={16} /> Add More Clients
          </button>
        </section>
        <section className="org-cinv-card row">
          <DSvgBuilding02 size={16} />
          <b className="grow">Role</b>
          <RolePicker value={role} label="Client role" items={CLIENT_ROLE_ITEMS} onPick={(k) => setRole(k as "client" | "readonly")} />
        </section>
        <section className="org-cinv-card">
          <div className="org-cinv-card-head">
            <DSvgMessageSquare02 size={16} />
            <b>Message</b>
          </div>
          <textarea aria-label="Message" placeholder="Add a message" value={message} onChange={(e) => setMessage(e.target.value)} />
        </section>
        <div className="org-cinv-foot">
          <button type="button" className="org-btn ghost org-cinv-cancel" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="org-btn primary" disabled={!ready}>
            Send Invite
          </button>
        </div>
      </form>
      )}
    </Modal>
  );
};

/** Kira' books sidebar "Invite Client" (an affiliated session — a firm colleague in a client's books — with the
 * Invitations permission): InviteClientModal with showViewUsers, so View All Clients (and Revoke) are reachable. */
export const SidebarInviteClient: React.FC<{
  firm: { slug: string; name: string; icon?: string };
  client: string;
  sender: string;
  onClose: () => void;
}> = ({ firm, client, sender, onClose }) => {
  const [info, setInfo] = useState<{ slug: string; name: string; icon: string } | null>(null);
  useEffect(() => {
    let live = true;
    readClient(firm.slug, client).then(
      (d) => live && setInfo({ slug: d.client.slug, name: d.client.name, icon: d.client.icon }),
      () => live && onClose()
    );
    return () => {
      live = false;
    };
  }, [firm.slug, client]);
  if (!info) return null;
  return (
    <InviteClientModal
      firm={{ slug: firm.slug, name: firm.name, icon: firm.icon || "" }}
      client={info}
      sender={sender}
      onClose={onClose}
      onSent={() => undefined}
      showViewUsers
    />
  );
};

/** Kira' InviteClientModal MyClients state ("View All Clients"): a card with the firm's and the client's logos and
 * "<Client> Clients", then the client's people: invited ones first ("Invite Sent…" with ⋮ Resend Invitation /
 * Revoke Invitation…, for whoever may invite), then those who have joined; Cancel / Invite Clients. */
const ClientPeopleView: React.FC<{
  firm: { slug: string; name: string; icon: string };
  client: { slug: string; name: string; icon: string };
  detail: ClientDetail | null;
  onChanged: (d: ClientDetail) => void;
  onClose: () => void;
  onInvite: () => void;
}> = ({ firm, client, detail, onChanged, onClose, onInvite }) => {
  const [resent, setResent] = useState<Set<string>>(() => new Set());
  const [revoking, setRevoking] = useState<ClientPerson | null>(null);
  const [problem, setProblem] = useState("");
  const team = detail?.client.team || [];
  const invited = team.filter((p) => p.status === "pending");
  const joined = team.filter((p) => p.status === "active");
  // Kira: invited rows need Invitations Create or Delete; in Kira that's an admin of this client (not a Limited colleague).
  const canInvite = !!detail && detail.me.client_role === "admin" && detail.me.role !== "limited";
  const shown = (canInvite ? invited.length : 0) + joined.length;
  const resend = async (p: ClientPerson) => {
    setProblem("");
    try {
      onChanged(await resendClientInvitation(firm.slug, client.slug, p.id));
      setResent((s) => new Set(s).add(p.id));
    } catch (e) {
      setProblem(errorText(e) || "The invitation was not resent.");
    }
  };
  return (
    <>
      <div className="org-cinv-body org-cinv-people">
        <section className="org-cinv-card org-cinv-people-head">
          <div className="org-cinv-people-logos">
            <EntityAvatar name={firm.name} icon={firm.icon} size={36} />
            <EntityAvatar name={client.name} icon={client.icon} size={36} />
          </div>
          <b>{client.name} Clients</b>
        </section>
        <section className={`org-cinv-card org-cinv-people-list ${detail && !shown ? "empty" : ""}`}>
          {problem && (
            <div className="org-invite-error" role="alert">
              <DSvgAlertTriangle size={15} />
              <div>{problem}</div>
            </div>
          )}
          {!detail ? (
            <ul>
              {[0, 1, 2].map((i) => (
                <li key={i} className="org-cinv-person-row">
                  <span className="org-cinv-skel" style={{ width: 35, height: 35 }} />
                  <div className="org-cinv-person-who">
                    <span className="org-cinv-skel" style={{ width: 150, height: 17 }} />
                    <span className="org-cinv-skel" style={{ width: 180, height: 14 }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : !shown ? (
            <div className="org-cinv-people-empty">
              <span>
                <DSvgUsers01 size={24} />
              </span>
              <p>Invited clients will appear here</p>
            </div>
          ) : (
            <ul>
              {canInvite &&
                invited.map((p) => (
                  <li key={p.email} className="org-cinv-person-row">
                    <PersonAvatar name={p.name} email={p.email} size={28} />
                    <div className="org-cinv-person-who">
                      <b>{p.name}</b>
                      <small>{p.email}</small>
                    </div>
                    {resent.has(p.id) ? (
                      <div className="org-cinv-person-state">
                        <i>Invitation Resent</i>
                        <span className="org-cinv-resent">
                          <DSvgCheckCircleBroken size={20} />
                        </span>
                      </div>
                    ) : (
                      <div className="org-cinv-person-state">
                        <i>Invite Sent…</i>
                        <ActionMenu
                          size="default"
                          label={`Invitation options for ${p.name}`}
                          items={[
                            { label: "Resend Invitation", onSelect: () => void resend(p) },
                            { label: "Revoke Invitation…", onSelect: () => setRevoking(p) },
                          ]}
                        />
                      </div>
                    )}
                  </li>
                ))}
              {joined.map((p) => (
                <li key={p.email} className="org-cinv-person-row">
                  <PersonAvatar name={p.name} email={p.email} size={28} />
                  <div className="org-cinv-person-who">
                    <b>{p.name}</b>
                    <small>{p.email}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {/* Kira' ModalFrame footer sits on the frame, outside the scrolling body */}
      <div className="org-cinv-foot">
        <button type="button" className="org-btn ghost org-cinv-cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="org-btn primary org-cinv-invite-more" onClick={onInvite}>
          <DSvgUserPlus01 size={20} /> Invite Clients
        </button>
      </div>
      {revoking && (
        <RevokeClientInvitationModal
          onClose={() => setRevoking(null)}
          onRevoke={async () => {
            onChanged(await revokeClientInvitation(firm.slug, client.slug, revoking.id));
            setRevoking(null);
          }}
        />
      )}
    </>
  );
};

/** Kira' AlertModal "Revoke Invitation": "Are you sure you want to revoke this invitation?" — Cancel / Revoke. */
const RevokeClientInvitationModal: React.FC<{ onClose: () => void; onRevoke: () => Promise<void> }> = ({ onClose, onRevoke }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal onClose={busy ? () => undefined : onClose} className="org-alert org-confirm-modal org-remove-client org-revoke-invitation">
      <div className="org-alert-head">
        <DSvgAlertTriangle size={22} />
        <b>Revoke Invitation</b>
      </div>
      <div className="org-alert-body">
        <div className="org-confirm">
          <p>Are you sure you want to revoke this invitation?</p>
          {error && <div className="org-confirm-error">{error}</div>}
        </div>
      </div>
      <div className="org-alert-foot">
        <button type="button" className="org-btn ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="org-btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onRevoke();
            } catch (e) {
              setError(errorText(e) || "The invitation was not revoked. Try again.");
              setBusy(false);
            }
          }}
        >
          Revoke
        </button>
      </div>
    </Modal>
  );
};

/** Kira' Remove Client Affiliation: archived, both sides lose access, data kept; a reason is required. */
const RemoveClientModal: React.FC<{ firm: string; client: { slug: string; name: string }; onClose: () => void; onRemoved: () => void }> = ({
  firm,
  client,
  onClose,
  onRemoved,
}) => {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal onClose={busy ? () => undefined : onClose} className="org-alert org-confirm-modal org-remove-client">
      <div className="org-alert-head">
        <DSvgAlertTriangle size={22} />
        <b>Remove Client Affiliation</b>
      </div>
      <div className="org-alert-body">
        <div className="org-confirm">
          <p>{client.name} will be archived. Your firm and the client will lose access immediately, but its data will be retained.</p>
          <p>Other entities belonging to this client, their billing, and their access will remain unchanged.</p>
          {error && <div className="org-confirm-error">{error}</div>}
          <textarea autoFocus aria-label="Reason" placeholder="Please tell us why you are removing this client…" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </div>
      <div className="org-alert-foot">
        <button type="button" className="org-btn ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="org-btn danger"
          disabled={busy || !reason.trim()}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await removeClient(firm, client.slug, reason.trim());
              onRemoved();
            } catch (e) {
              setError(errorText(e) || "Unable to remove this client. Try again.");
              setBusy(false);
            }
          }}
        >
          Remove
        </button>
      </div>
    </Modal>
  );
};

/** The client row's Add Entity: another entity in the client's organization, kept by the firm. */
const AddClientEntityModal: React.FC<{ firm: string; client: { slug: string; name: string }; onClose: () => void; onAdded: () => void }> = ({
  firm,
  client,
  onClose,
  onAdded,
}) => {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal onClose={busy ? () => undefined : onClose} className="org-alert org-add-client-entity">
      <div className="org-alert-head">
        <DSvgBuilding02 size={22} />
        <b>Add an entity to {client.name}</b>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          setError("");
          try {
            await addClientEntity(firm, client.slug, name.trim());
            onAdded();
          } catch (x) {
            setError(errorText(x) || "Unable to add the entity. Try again.");
            setBusy(false);
          }
        }}
      >
        <div className="org-alert-body">
          <div className="org-confirm">
            <p>A new entity in {client.name}’s organization. Your firm keeps its books too, and the client’s team gets their usual access.</p>
            {error && <div className="org-confirm-error">{error}</div>}
            <label className="org-cinv-field">
              <span>Entity Name</span>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="org-alert-foot">
          <button type="button" className="org-btn ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="org-btn primary" disabled={busy || !name.trim()}>
            Add Entity
          </button>
        </div>
      </form>
    </Modal>
  );
};

/** Kira' "Choose logo background": a 24px swatch opening the 180px "Logo Background" picker — White, Black, the logo's
 *  colours, Light Gray, Gray, Navy, and a custom colour (30px swatches, 39px apart). */
const LogoBackgroundPicker: React.FC<{ palette: string[]; value: string; onChange: (c: string) => void; disabled?: boolean }> = ({
  palette,
  value,
  onChange,
  disabled,
}) => {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const custom = useRef<HTMLInputElement>(null);
  const pos = useAnchor(open, btn, "start", 180, 6);
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [btn, pop], close);
  const options = logoBackgrounds(palette);
  const known = options.some((o) => o.color.toLowerCase() === value.toLowerCase());
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="fs-logo-bg"
        aria-label="Choose logo background"
        aria-expanded={open}
        disabled={disabled}
        style={{ background: value }}
        onClick={() => setOpen((v) => !v)}
      />
      {open &&
        pos &&
        createPortal(
          <div className="fs-logo-pop" ref={pop} role="dialog" aria-label="Logo Background" style={{ top: pos.top, left: pos.left }}>
            <div className="fs-logo-pop-title">Logo Background</div>
            <div className="fs-logo-swatches" role="radiogroup" aria-label="Select logo background">
              {options.map((o) => (
                <button
                  key={o.label}
                  type="button"
                  role="radio"
                  aria-checked={o.color.toLowerCase() === value.toLowerCase()}
                  aria-label={o.label}
                  title={o.label}
                  className={o.color.toLowerCase() === value.toLowerCase() ? "on" : ""}
                  style={{ background: o.color }}
                  onClick={() => onChange(o.color)}
                />
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={!known}
                aria-label="Custom color"
                title="Custom color"
                className={`custom ${!known ? "on" : ""}`}
                onClick={() => custom.current?.click()}
              />
              <input ref={custom} type="color" hidden value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} />
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

// ---------------------------------------------------------------- Kira' firm role select + list (captured 2026-11-19)
// The pill: 200x43, fully round, white(.5), #c1c8d9 hairline, padding 5 25 5 10; a 24px solid icon, the role (14/500),
// a small caret — or a lock when it can't change. The list: 400px, #f5f6f9, radius 8, 75px rows (24px solid icon,
// 14/500 label, 13px description), opening 13px below the pill; the chosen row has a teal bar.
interface RoleOption {
  key: string;
  label: string;
  hint: string;
  Icon: Icon;
}
const FIRM_ROLE_OPTIONS: RoleOption[] = [
  { key: "admin", label: "Admin", hint: "Can manage firm settings, billing, users, and clients. Default admin access to all clients.", Icon: DSvgShieldTickSolid },
  {
    key: "accountmanager",
    label: "Account Manager",
    hint: "Can view clients they’ve been given access to, can add new clients, can give users access to a client.",
    Icon: DSvgUsers01Solid,
  },
  { key: "limited", label: "Associate", hint: "Can view clients they’ve been given access to. Cannot add new users or clients.", Icon: DSvgUserSquareSolid },
];
const CLIENT_ROLE_OPTIONS: RoleOption[] = [
  { key: "admin", label: "Admin", hint: "Access to all tools, including Pay.", Icon: DSvgShieldTickSolid },
  { key: "accountant", label: "Accountant", hint: "Access to all tools except bill payments.", Icon: DSvgUsers01Solid },
  { key: "associate", label: "Associate", hint: "Accounting and Pay access. Cannot comment or share.", Icon: DSvgUserSquareSolid },
  { key: "noaccess", label: "No Access", hint: "Removes all access to the client.", Icon: DSvgXCircleSolid },
];
const NO_ROLE: RoleOption = { key: "", label: "No Access", hint: "", Icon: DSvgXCircleSolid };

const KiraRoleSelect: React.FC<{
  value: string;
  options: RoleOption[];
  label: string;
  locked?: boolean;
  disabled?: boolean;
  onPick: (key: string) => void;
}> = ({ value, options, label, locked, disabled, onPick }) => {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [btn, list], close);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !btn.current) return setPos(null);
    const r = btn.current.getBoundingClientRect();
    // Opens under the pill, starting at its left edge, or ending at its right edge when there's no room.
    const left = r.left + 400 > window.innerWidth - 8 ? r.right - 400 : r.left;
    setPos({ top: r.bottom + 13, left: Math.max(8, left) });
  }, [open]);
  const picked = options.find((o) => o.key === value) || NO_ROLE;
  const can = !locked && !disabled;
  return (
    <>
      <div
        ref={btn}
        role="button"
        tabIndex={can ? 0 : -1}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        aria-disabled={!can}
        className={`dg-role ${locked ? "locked" : ""} ${disabled ? "disabled" : ""}`}
        onClick={() => can && setOpen((v) => !v)}
        onKeyDown={(e) => can && (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setOpen((v) => !v))}
      >
        <picked.Icon size={24} />
        <span>{picked.label}</span>
        {locked ? <DSvgLock01Solid size={15} className="dg-role-lock" /> : <i className="dg-role-caret" aria-hidden="true" />}
      </div>
      {open &&
        pos &&
        createPortal(
          <div className="dg-role-list" ref={list} role="listbox" aria-label={label} style={{ top: pos.top, left: pos.left }}>
            {options.map((o) => (
              <div
                key={o.key}
                role="option"
                tabIndex={0}
                aria-selected={o.key === value}
                className={o.key === value ? "on" : ""}
                onClick={() => {
                  setOpen(false);
                  if (o.key !== value) onPick(o.key);
                }}
                onKeyDown={(e) => e.key === "Enter" && (setOpen(false), o.key !== value && onPick(o.key))}
              >
                <span className="dg-role-icon">
                  <o.Icon size={24} />
                </span>
                <span className="dg-role-text">
                  <b>{o.label}</b>
                  <small>{o.hint}</small>
                </span>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
};

/** Kira' glass confirmation (No Access / Remove colleague): 450px, a 71px avatar over the top edge, a 13px question
 *  with the names in bold, an optional grey line, Cancel / Remove centred. */
const GlassConfirm: React.FC<{
  name: string;
  email?: string;
  children: React.ReactNode;
  note?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}> = ({ name, email, children, note, onCancel, onConfirm }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal onClose={busy ? () => undefined : onCancel} className="dg-confirm">
      <PersonAvatar name={name} email={email} size={71} />
      <h3>{children}</h3>
      {note && <p className="dg-confirm-note">{note}</p>}
      {error && <div className="org-confirm-error">{error}</div>}
      <div className="dg-confirm-actions">
        <button type="button" className="org-btn ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="org-btn primary dg-confirm-go"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onConfirm();
            } catch {
              setError("An error occurred. Please try again later.");
              setBusy(false);
            }
          }}
        >
          {busy ? "Removing…" : "Remove"}
        </button>
      </div>
    </Modal>
  );
};

/** Kira' Invite Colleague: "Their name is" / "Their work email address is" / Firm Role → Next → "Assign Clients to
 *  <first>" (Select All, a role per client) → Invite. A 500px glass dialog. */
const InviteColleagueModal: React.FC<{
  firm: { slug: string; name: string };
  myRole: string;
  clients: { slug: string; name: string; icon: string }[];
  onClose: () => void;
  onInvited: (id: string, message: string) => void;
}> = ({ firm, myRole, clients, onClose, onInvited }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("");
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false);
  const [allRole, setAllRole] = useState("noaccess");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ready = !!first.trim() && !!last.trim() && EMAIL_OK.test(email.trim()) && !!role;
  const firmRoles = FIRM_ROLE_OPTIONS.filter((o) => myRole === "admin" || o.key !== "admin");
  const shown = clients.filter((c) => fuzzy(filter, c.name));
  return (
    <Modal onClose={busy ? () => undefined : onClose} className="dg-glass dg-invite">
      {step === 1 ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) setStep(2);
          }}
        >
          <div className="dg-glass-title">Invite Colleague</div>
          <div className="dg-label">Their name is</div>
          <div className="dg-pair">
            <input name="givenName" aria-label="Given Name" placeholder="First Name" autoFocus value={first} onChange={(e) => setFirst(e.target.value)} />
            <input name="familyName" aria-label="Family Name" placeholder="Last Name" value={last} onChange={(e) => setLast(e.target.value)} />
          </div>
          <div className="dg-label second">Their work email address is</div>
          <input
            name="emailAddress"
            type="email"
            aria-label="work email address"
            placeholder="name@business.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <label className="dg-label role">Firm Role</label>
          <KiraRoleSelect value={role} options={firmRoles} label="Firm Role" onPick={setRole} />
          <div className="dg-glass-actions">
            <button type="button" className="org-btn ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="org-btn primary" disabled={!ready}>
              Next
            </button>
          </div>
        </form>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              const out = (await sendInvitation(firm.slug, {
                email: email.trim(),
                role: role as OrgRole,
                default_entity_role: "manager",
                entities: [],
                given_name: first.trim(),
                family_name: last.trim(),
                clients: clients.map((c) => ({ entity: c.slug, role: all ? allRole : roles[c.slug] || "noaccess" })),
              } as Parameters<typeof sendInvitation>[1])) as unknown as { invited: string; message?: string };
              onInvited(out.invited, out.message || "");
            } catch (x) {
              setError(errorText(x));
              setBusy(false);
            }
          }}
        >
          <div className="dg-glass-title">Assign Clients to {first.trim()}</div>
          <div className="dg-assign-head">
            <label className="dg-check">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              <span className="dg-check-box" aria-hidden="true" />
              Select All
            </label>
            {all ? (
              <KiraRoleSelect value={allRole} options={CLIENT_ROLE_OPTIONS} label="Role for all clients" onPick={setAllRole} />
            ) : (
              <label className="dg-filter">
                <DSvgSearchSm size={14} />
                <input placeholder={`Filter ${clients.length} Clients`} value={filter} onChange={(e) => setFilter(e.target.value)} />
              </label>
            )}
          </div>
          <div className="dg-assign-list">
            {shown.map((c) => (
              <div key={c.slug} className={`dg-assign-row ${all ? "dim" : ""}`}>
                <EntityAvatar name={c.name} icon={c.icon} size={35} />
                <div className="dg-assign-text">
                  <b>{c.name}</b>
                  <small>{c.slug}</small>
                </div>
                <KiraRoleSelect
                  value={all ? allRole : roles[c.slug] || "noaccess"}
                  options={CLIENT_ROLE_OPTIONS}
                  label={`Role for ${c.name}`}
                  disabled={all}
                  onPick={(k) => setRoles((r) => ({ ...r, [c.slug]: k }))}
                />
              </div>
            ))}
          </div>
          {error && <div className="org-confirm-error">{error}</div>}
          <div className="dg-glass-actions">
            <button type="button" className="org-btn ghost" disabled={busy} onClick={() => setStep(1)}>
              Back
            </button>
            <button type="submit" className="org-btn primary" disabled={busy}>
              Invite
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};

/** Kira' Firm Settings → Firm Profile: Firm Logo (Upload Logo, padded fit + background), Firm Name, Firm Website;
 *  Edit turns name and website into fields and shows a Cancel / Save bar at the bottom of the panel. */
const FirmProfilePanel: React.FC<{ data: OrgData; canEdit: boolean; onSaved: () => void }> = ({ data, canEdit, onSaved }) => {
  const org = data.organization;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(org.name);
  const [website, setWebsite] = useState(org.website);
  const [logoSrc, setLogoSrc] = useState<LogoSource | null>(null);
  const [logoBg, setLogoBg] = useState("#FFFFFF");
  const logo = useMemo(() => (logoSrc ? renderLogo(logoSrc, logoBg) : undefined), [logoSrc, logoBg]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const begin = () => {
    setName(org.name);
    setWebsite(org.website);
    setError("");
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setLogoSrc(null);
    setError("");
  };
  return (
    <form
      className="fp-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        setError("");
        try {
          await updateOrganization(org.slug, { name: name.trim(), website: website.trim(), ...(logo ? { icon: logo } : {}) });
          setEditing(false);
          setLogoSrc(null);
          onSaved();
        } catch (x) {
          setError(errorText(x) || "An error occurred. Please try again.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="fp-head">
        <h1>Firm Profile</h1>
        {canEdit && !editing && (
          <button type="button" className="fp-edit" onClick={begin}>
            <DSvgEdit02 size={20} /> Edit
          </button>
        )}
      </div>
      <div className="fp-row">
        <span className={`fp-tile ${logo || org.icon ? "logo" : ""}`}>
          <EntityAvatar name={org.name} icon={logo || org.icon} size={44} className="fp-logo" />
        </span>
        <b>Firm Logo</b>
        <span className="grow" />
        {logoSrc && <LogoBackgroundPicker palette={logoSrc.palette} value={logoBg} onChange={setLogoBg} disabled={busy} />}
        {canEdit && (
          <>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f)
                  readLogoSource(f).then(
                    (src) => {
                      if (!editing) begin();
                      setLogoSrc(src);
                      setLogoBg("#FFFFFF");
                    },
                    (x) => setError(errorText(x))
                  );
              }}
            />
            <button type="button" className="fs-edit-btn" disabled={busy} onClick={() => file.current?.click()}>
              <DSvgUpload01 size={16} />
              Upload Logo
            </button>
          </>
        )}
      </div>
      <div className="fp-row">
        <span className="fp-tile">
          <DSvgType01 size={24} />
        </span>
        <b>Firm Name</b>
        <span className="grow" />
        {editing ? (
          <input className="fp-input" aria-label="Firm Name" placeholder="Required" required value={name} onChange={(e) => setName(e.target.value)} />
        ) : (
          <span className="fp-value">{org.name}</span>
        )}
      </div>
      <div className="fp-row">
        <span className="fp-tile">
          <DSvgGlobe02 size={24} />
        </span>
        <b>Firm Website</b>
        <span className="grow" />
        {editing ? (
          <input className="fp-input" aria-label="Firm Website (Optional)" placeholder="example.com" value={website} onChange={(e) => setWebsite(e.target.value)} />
        ) : (
          <span className="fp-value">{org.website}</span>
        )}
      </div>
      {error && <div className="fs-edit-error">{error}</div>}
      {editing && (
        <div className="fp-bar">
          <button type="button" className="org-btn" onClick={cancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="org-btn primary" disabled={busy || !name.trim()}>
            Save
          </button>
        </div>
      )}
    </form>
  );
};

interface ColleagueView {
  colleague: { id: string; email: string; given_name: string; name: string; firm_role: string; status: string; you: boolean };
  clients: { slug: string; name: string; icon: string; role: string; locked: boolean }[];
  me: { role: string };
  all_clients: { slug: string; name: string; icon: string }[];
}

/** Kira' Firm Settings → Colleagues: Invite Colleague + the list; the chosen colleague's card (Firm Role, ⋮ Remove…)
 *  and "<First>'s Clients" with a role per client. */
const FirmColleaguesPanel: React.FC<{
  data: OrgData;
  base: string;
  rest: string;
  show: (t: string, bad?: boolean) => void;
  onChanged: () => void;
}> = ({ data, base, rest, show, onChanged }) => {
  const firm = data.organization;
  const people = [...data.employees].sort((a, b) => a.name.localeCompare(b.name));
  const chosenId = rest.match(/^\/settings\/employees\/([A-Za-z0-9-]+)/)?.[1] || "";
  const id = chosenId || people.find((p) => p.you)?.id || people[0]?.id || "";
  const [view, setView] = useState<ColleagueView | null>(null);
  const [query, setQuery] = useState("");
  const [clientQuery, setClientQuery] = useState("");
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removingAccess, setRemovingAccess] = useState<{ slug: string; name: string } | null>(null);
  const manager = data.me.role === "admin" || data.me.role === "accountmanager";
  useEffect(() => {
    if (!chosenId && id) window.history.replaceState(null, "", `${base}/settings/employees/${id}`);
  }, [chosenId, id, base]);
  const load = useCallback(() => {
    if (!id) return;
    api<ColleagueView>(`/api/org/${encodeURIComponent(firm.slug)}/colleagues/${id}`).then(setView, (e) => show(errorText(e), true));
  }, [firm.slug, id, show]);
  useEffect(load, [load]);
  const nav = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    go(href);
  };
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const c = view?.colleague;
  const first = c ? c.given_name || c.name.split(" ")[0] : "";
  const shownClients = (view?.clients || []).filter((x) => fuzzy(clientQuery, x.name));
  const firmLocked = !!c && (c.you || !manager || (data.me.role !== "admin" && c.firm_role === "admin"));
  return (
    <>
      <h1>Colleagues</h1>
      <div className="fs-cols">
        <div className="fs-list">
          {manager && (
            <button type="button" className="fs-add" onClick={() => setInviting(true)}>
              Invite Colleague
            </button>
          )}
          <label className="fs-search">
            <DSvgSearchSm size={14} />
            <input placeholder={`Search ${plural(people.length, "colleague")}`} value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="fs-items">
            {people
              .filter((p) => fuzzy(query, `${p.name} ${p.email}`))
              .map((p) => (
                <a key={p.id} href={`${base}/settings/employees/${p.id}`} className={p.id === id ? "on" : ""} onClick={nav(`${base}/settings/employees/${p.id}`)}>
                  <PersonAvatar name={p.name} email={p.email} size={38} />
                  <span>{p.name}</span>
                </a>
              ))}
          </div>
        </div>
        <div className="fs-detail">
          {c && view && (
            <>
              <div className="fs-card fs-colleague">
                <PersonAvatar name={c.name} email={c.email} size={48} />
                <div className="fs-person-text">
                  <b>{c.name}</b>
                  <small>{c.email}</small>
                </div>
                <div className="fs-firm-role">
                  <span className="fs-firm-role-label">Firm Role</span>
                  <KiraRoleSelect
                    value={c.firm_role}
                    options={FIRM_ROLE_OPTIONS.filter((o) => data.me.role === "admin" || o.key !== "admin")}
                    label={`Role for ${first}`}
                    locked={firmLocked}
                    onPick={async (k) => {
                      try {
                        await updateEmployee(firm.slug, c.id, { role: k as OrgRole });
                        load();
                        onChanged();
                      } catch {
                        show("An error occurred. Please try again later.", true);
                      }
                    }}
                  />
                </div>
                {manager && !c.you && data.me.role === "admin" && (
                  <ActionMenu label="Role Settings" menu="default" items={[{ label: "Remove…", Icon: DSvgTrash01, onSelect: () => setRemoving(true) }]} />
                )}
              </div>
              <div className="fs-sub">
                <span>{first}’s Clients</span>
                <label className="fs-search">
                  <DSvgSearchSm size={14} />
                  <input placeholder={`Search ${plural(view.clients.length, "client")}`} value={clientQuery} onChange={(e) => setClientQuery(e.target.value)} />
                </label>
              </div>
              {shownClients.map((x) => (
                <div key={x.slug} className="fs-card fs-person">
                  <EntityAvatar name={x.name} icon={x.icon} size={48} className="fs-client-logo" />
                  <div className="fs-person-text">
                    <b>{x.name}</b>
                  </div>
                  <KiraRoleSelect
                    value={x.role}
                    options={CLIENT_ROLE_OPTIONS}
                    label={`Role for ${x.name}`}
                    locked={x.locked || !manager}
                    onPick={async (k) => {
                      if (k === "noaccess") return setRemovingAccess(x);
                      try {
                        await setColleagueRole(firm.slug, x.slug, c.id, k as ClientAccessRole);
                        load();
                      } catch {
                        show("An error occurred. Please try again later.", true);
                      }
                    }}
                  />
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {inviting && (
        <InviteColleagueModal
          firm={firm}
          myRole={data.me.role}
          clients={view?.all_clients || []}
          onClose={() => setInviting(false)}
          onInvited={(newId, message) => {
            setInviting(false);
            onChanged();
            if (message) show(message);
            go(`${base}/settings/employees/${newId}`);
          }}
        />
      )}
      {removingAccess && c && (
        <GlassConfirm
          name={c.name}
          email={c.email}
          note={c.you ? "This will remove them from your clients list." : undefined}
          onCancel={() => setRemovingAccess(null)}
          onConfirm={async () => {
            await setColleagueRole(firm.slug, removingAccess.slug, c.id, "noaccess");
            setRemovingAccess(null);
            load();
          }}
        >
          Are you sure you’d like to remove&nbsp;<b>{c.you ? "your" : `${c.name}’s`}</b> access to <b>{removingAccess.name}</b>?
        </GlassConfirm>
      )}
      {removing && c && (
        <GlassConfirm
          name={c.name}
          email={c.email}
          note="This will remove their access to all clients."
          onCancel={() => setRemoving(false)}
          onConfirm={async () => {
            // Kira: CancelInvitation for someone still invited, else RemoveEmployee; on success the toast
            // "<Name>‘s access was revoked from <Firm>" and the first colleague; on failure the confirm just closes.
            try {
              await removeEmployee(firm.slug, c.id);
            } catch {
              setRemoving(false);
              return;
            }
            setRemoving(false);
            show(`${apostrophize(c.name)} access was revoked from ${firm.name}`);
            onChanged();
            const next = people.find((p) => p.id !== c.id);
            go(next ? `${base}/settings/employees/${next.id}` : `${base}/settings/employees`);
          }}
        >
          Are you sure you’d like to remove <b>{c.name}</b> from <b>{firm.name}</b>?
        </GlassConfirm>
      )}
    </>
  );
};

/** Kira' Firm Settings → Accounting: Number format (the firm's default for its clients; admins change it) and,
 *  for whoever may change reports, Scheduled reports. */
const FirmAccountingPanel: React.FC<{ firm: string; role: OrgRole }> = ({ firm, role }) => {
  const [acc, setAcc] = useState<FirmAccounting | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [formatError, setFormatError] = useState(false);
  useEffect(() => {
    let live = true;
    readFirmAccounting(firm).then(
      (d) => live && setAcc(d),
      () => live && setLoadError(true)
    );
    return () => {
      live = false;
    };
  }, [firm]);
  const schedulers = acc ? acc.can_edit_schedules : role === "admin" || role === "accountmanager";
  return (
    <>
      <div className="fp-head">
        <h1>Accounting</h1>
      </div>
      <div className="fs-acc-body">
        <NumberFormatCard
          value={acc?.negative_number_format ?? "minus"}
          disabled={!acc || !acc.can_edit_number_format}
          error={formatError || loadError}
          onChange={async (v) => {
            if (!acc || v === "default") return;
            const before = acc;
            setAcc({ ...acc, negative_number_format: v });
            setFormatError(false);
            try {
              setAcc(await setFirmNumberFormat(firm, v));
            } catch {
              setAcc(before);
              setFormatError(true);
            }
          }}
        />
        {schedulers && (
          <ScheduledReportsCard
            schedules={acc?.schedules ?? null}
            loadError={loadError}
            onSave={async (interval, changes) => {
              const d = await setFirmSchedule(firm, interval, changes);
              setAcc(d);
              return d.schedules as Schedules;
            }}
          />
        )}
      </div>
    </>
  );
};

/** Kira' Firm Settings → Clients (/firm/@f/settings/client/@c): Settings nav on blue, the client list, the chosen
 *  client's card (Client Menu: Edit, Invite Client, Remove…) and its Colleagues with their roles. */
const FirmSettings: React.FC<{
  data: OrgData;
  base: string;
  rest: string;
  isAdmin: boolean;
  show: (t: string, bad?: boolean) => void;
  onReload: () => void;
}> = ({ data, base, rest, isAdmin, show, onReload }) => {
  const firm = data.organization;
  // Kira: Firm Profile and Accounting need Organizations: Update (a firm admin); everyone else gets Clients,
  // Colleagues and Accounting, and /settings itself sends them on to Clients.
  const section = rest.startsWith("/settings/client")
    ? "clients"
    : rest.startsWith("/settings/employees")
      ? "colleagues"
      : rest.startsWith("/settings/accounting")
        ? "accounting"
        : isAdmin
          ? "profile"
          : "clients";
  const chosenSlug = rest.match(/^\/settings\/client\/@([a-z0-9-]+)/)?.[1] || "";
  const [clients, setClients] = useState<FirmClient[] | null>(null);
  const [detail, setDetail] = useState<ClientDetail | null>(null);
  const [query, setQuery] = useState("");
  const [who, setWho] = useState("");
  const [editing, setEditing] = useState(false);
  const [legal, setLegal] = useState("");
  const [logoSrc, setLogoSrc] = useState<LogoSource | null>(null);
  const [logoBg, setLogoBg] = useState("#FFFFFF");
  const logo = useMemo(() => (logoSrc ? renderLogo(logoSrc, logoBg) : undefined), [logoSrc, logoBg]);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const logoFile = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState(false);
  const [removingAccess, setRemovingAccess] = useState<ClientColleague | null>(null);
  const [problem, setProblem] = useState("");
  const loadClients = useCallback(() => {
    const t = new Date();
    listClients(firm.slug, t.getFullYear(), Math.floor(t.getMonth() / 3) + 1).then(
      (d) => setClients(d.clients.filter((c) => c.affiliated)),
      (e) => setProblem(errorText(e))
    );
  }, [firm.slug]);
  useEffect(loadClients, [loadClients]);
  useEffect(() => {
    if (section !== "clients" || !clients) return;
    if (!chosenSlug && clients[0]) window.history.replaceState(null, "", `${base}/settings/client/@${clients[0].slug}`);
  }, [clients, chosenSlug, base, section]);
  const slug = chosenSlug || clients?.[0]?.slug || "";
  const loadDetail = useCallback(() => {
    if (!slug) return setDetail(null);
    readClient(firm.slug, slug).then(
      (d) => {
        setDetail(d);
        setProblem("");
      },
      (e) => setProblem(errorText(e))
    );
  }, [firm.slug, slug]);
  useEffect(() => {
    setEditing(false);
    loadDetail();
  }, [loadDetail]);
  const shown = (clients || []).filter((c) => fuzzy(query, c.name));
  const colleagues = (detail?.colleagues || []).filter((p) => fuzzy(who, `${p.name} ${p.email}`));
  const team = detail?.client.team || [];
  const back = `${base}/list/${new Date().getFullYear()}/quarter/${Math.floor(new Date().getMonth() / 3) + 1}`;
  const nav = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    go(href);
  };
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const accountingLink = (
    <a href={`${base}/settings/accounting`} className={section === "accounting" ? "on" : ""} onClick={nav(`${base}/settings/accounting`)}>
      <DSvgAccounting01 size={24} /> Accounting
    </a>
  );
  return (
    <div className="fs-page">
      <div className="fs-top">
        <div className="fs-back">
          <a href={back} onClick={nav(back)} className="fs-back-main">
            <DSvgArrowNarrowLeft size={20} /> Back to All Clients
          </a>
          <a href={back} onClick={nav(back)} className="fs-back-home" aria-label="Go to Dashboard">
            <DSvgHome02 size={20} />
          </a>
        </div>
      </div>
      <div className="fs-center">
      <div className="fs-frame">
        <nav className="fs-nav" aria-label="Settings">
          <h2>Settings</h2>
          {isAdmin && (
            <a href={`${base}/settings`} className={section === "profile" ? "on" : ""} onClick={nav(`${base}/settings`)}>
              <DSvgBuilding07 size={24} /> Firm Profile
            </a>
          )}
          {isAdmin && accountingLink}
          <a
            href={`${base}/settings/client${slug ? `/@${slug}` : ""}`}
            className={section === "clients" ? "on" : ""}
            onClick={nav(`${base}/settings/client${slug ? `/@${slug}` : ""}`)}
          >
            <DSvgBuilding02 size={24} /> Clients
          </a>
          <a href={`${base}/settings/employees`} className={section === "colleagues" ? "on" : ""} onClick={nav(`${base}/settings/employees`)}>
            <DSvgUsers01 size={24} /> Colleagues
          </a>
          {!isAdmin && accountingLink}
        </nav>
        <section className={`fs-panel ${section === "profile" ? "fs-panel-profile" : section === "accounting" ? "fs-panel-accounting" : ""}`}>
          {section === "profile" ? (
            <FirmProfilePanel data={data} canEdit={data.me.role === "admin"} onSaved={onReload} />
          ) : section === "accounting" ? (
            <FirmAccountingPanel firm={firm.slug} role={data.me.role} />
          ) : section === "colleagues" ? (
            <FirmColleaguesPanel data={data} base={base} rest={rest} show={show} onChanged={onReload} />
          ) : (
          <>
          <h1>Clients</h1>
          {problem && <div className="org-confirm-error fs-problem">{problem}</div>}
          <div className="fs-cols">
            <div className="fs-list">
              {isAdmin && (
                <a className="fs-add" href={`${base}/new/client`} onClick={nav(`${base}/new/client`)}>
                  Add Client
                </a>
              )}
              <label className="fs-search">
                <DSvgSearchSm size={14} />
                <input placeholder={`Search ${plural(clients?.length || 0, "client")}`} value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <div className="fs-items">
                {shown.map((c) => (
                  <a
                    key={c.slug}
                    href={`${base}/settings/client/@${c.slug}`}
                    className={c.slug === slug ? "on" : ""}
                    aria-current={c.slug === slug ? "true" : undefined}
                    onClick={nav(`${base}/settings/client/@${c.slug}`)}
                  >
                    <EntityAvatar name={c.name} icon={c.icon} size={38} />
                    <span>{c.name}</span>
                  </a>
                ))}
                {clients && !clients.length && <p className="fs-empty">No clients yet. Add one to keep their books here.</p>}
              </div>
            </div>
            <div className="fs-detail">
              {detail && (
                <>
                  <div className="fs-card fs-client">
                    <EntityAvatar
                      name={editing ? legal || detail.client.name : detail.client.name}
                      icon={editing && logo !== undefined ? logo : detail.client.icon}
                      size={75}
                      className="fs-logo"
                    />
                    {editing ? (
                      <form
                        className="fs-edit"
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!legal.trim() || saving) return;
                          setSaving(true);
                          setEditError("");
                          if (logo !== undefined) {
                            try {
                              await uploadClientLogo(firm.slug, slug, logo);
                            } catch {
                              setEditError("We couldn’t upload the logo. Please try again.");
                              setSaving(false);
                              return;
                            }
                          }
                          try {
                            setDetail(await editClient(firm.slug, slug, legal.trim()));
                            setEditing(false);
                            loadClients();
                          } catch {
                            setEditError("An error occurred. Please try again.");
                          } finally {
                            setSaving(false);
                          }
                        }}
                      >
                        <input
                          className={`fs-edit-name ${!legal.trim() ? "invalid" : ""}`}
                          aria-label="Legal Name"
                          aria-invalid={!legal.trim()}
                          autoFocus
                          autoComplete="off"
                          required
                          disabled={saving}
                          value={legal}
                          onChange={(e) => setLegal(e.target.value)}
                        />
                        <div className="fs-edit-actions">
                          <input
                            ref={logoFile}
                            type="file"
                            accept="image/*"
                            hidden
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              e.target.value = "";
                              if (f)
                                readLogoSource(f).then(
                                  (src) => {
                                    setLogoSrc(src);
                                    setLogoBg("#FFFFFF");
                                  },
                                  (x) => setEditError(errorText(x))
                                );
                            }}
                          />
                          <button type="button" className="fs-edit-btn" disabled={saving} onClick={() => logoFile.current?.click()}>
                            <DSvgUpload01 size={16} />
                            Upload Logo
                          </button>
                          {logoSrc && <LogoBackgroundPicker palette={logoSrc.palette} value={logoBg} onChange={setLogoBg} disabled={saving} />}
                          <span className="grow" />
                          <button type="button" className="fs-edit-btn" disabled={saving} onClick={() => setEditing(false)}>
                            Cancel
                          </button>
                          <button type="submit" className="fs-edit-btn save" disabled={saving} aria-busy={saving}>
                            Save
                          </button>
                        </div>
                        {editError && (
                          <div className="fs-edit-error" role="alert">
                            {editError}
                          </div>
                        )}
                      </form>
                    ) : (
                      <b className="fs-client-name">{detail.client.name}</b>
                    )}
                    {detail.me.client_role === "admin" && !editing && (
                      <ActionMenu
                        label="Client Menu"
                        items={[
                          {
                            label: "Edit",
                            Icon: DSvgEdit02,
                            onSelect: () => {
                              setLegal(detail.client.name);
                              setLogoSrc(null);
                              setEditError("");
                              setEditing(true);
                            },
                          },
                          ...(detail.me.role === "admin" ? [{ label: "Remove…", Icon: DSvgTrash01, onSelect: () => setRemoving(true) }] : []),
                        ]}
                      />
                    )}
                  </div>
                  <div className="fs-sub">
                    <span>Colleagues</span>
                    <label className="fs-search">
                      <DSvgSearchSm size={14} />
                      <input placeholder={`Search ${plural(detail.colleagues.length, "colleague")}`} value={who} onChange={(e) => setWho(e.target.value)} />
                    </label>
                  </div>
                  {colleagues.map((p) => (
                    <div key={p.id} className="fs-card fs-person">
                      <PersonAvatar name={p.name} email={p.email} size={48} />
                      <div className="fs-person-text">
                        <b>{p.name}</b>
                        <small>{p.email}</small>
                      </div>
                      <KiraRoleSelect
                        value={p.role}
                        options={CLIENT_ROLE_OPTIONS}
                        label={`Role for ${p.name}`}
                        locked={p.locked || detail.me.client_role !== "admin"}
                        onPick={async (k) => {
                          if (k === "noaccess") return setRemovingAccess(p);
                          try {
                            setDetail(await setColleagueRole(firm.slug, slug, p.id, k as ClientAccessRole));
                          } catch {
                            show("An error occurred. Please try again later.", true);
                          }
                        }}
                      />
                    </div>
                  ))}
                  {team.length > 0 && (
                    <>
                      <div className="fs-sub">
                        <span>Client Team</span>
                      </div>
                      {team.map((p) => (
                        <div key={p.id} className="fs-card fs-person">
                          <PersonAvatar name={p.name} email={p.email} size={48} />
                          <div className="fs-person-text">
                            <b>{p.name}</b>
                            <small>{p.email}</small>
                          </div>
                          {p.status === "pending" && <PendingBadge size="sm" />}
                          <div className="fs-role">
                            <DSvgShieldTickSolid size={24} />
                            <span>{p.role === "client" ? "Client" : "Read Only"}</span>
                          </div>
                        </div>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
          </>
          )}
        </section>
      </div>
      </div>
      {removingAccess && detail && (
        <GlassConfirm
          name={removingAccess.name}
          email={removingAccess.email}
          note={removingAccess.you ? "This will remove them from your clients list." : undefined}
          onCancel={() => setRemovingAccess(null)}
          onConfirm={async () => {
            setDetail(await setColleagueRole(firm.slug, slug, removingAccess.id, "noaccess"));
            setRemovingAccess(null);
          }}
        >
          Are you sure you’d like to remove&nbsp;<b>{removingAccess.you ? "your" : `${removingAccess.name}’s`}</b> access to <b>{detail.client.name}</b>?
        </GlassConfirm>
      )}
      {removing && detail && (
        <RemoveClientModal
          firm={firm.slug}
          client={{ slug, name: detail.client.name }}
          onClose={() => setRemoving(false)}
          onRemoved={() => {
            setRemoving(false);
            show(`${detail.client.name} was removed and archived.`);
            const next = (clients || []).find((c) => c.slug !== slug);
            go(next ? `${base}/settings/client/@${next.slug}` : `${base}/settings/clients`);
            loadClients();
          }}
        />
      )}
    </div>
  );
};

// ---------------------------------------------------------------- Organization Settings
const OrgSettings: React.FC<{ data: OrgData; base: string; rest: string; isAdmin: boolean; run: Run }> = ({ data, base, rest, isAdmin, run }) => {
  const tab = rest.startsWith("/settings/subscription") ? "subscription" : "profile";
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (rest === "/settings") window.history.replaceState(null, "", `${base}/settings/profile`);
  }, [rest]);
  return (
    <Frame
      title="Organization Settings"
      Icon={DSvgSettings01}
      wide={wide}
      actions={
        <button type="button" className="org-glass round" aria-label={wide ? "Minimize" : "Maximize"} onClick={() => setWide((v) => !v)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d={wide ? "M4 14h6v6m10-10h-6V4m0 6 7-7M3 21l7-7" : "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      }
    >
      <nav className="org-set-nav">
        <button type="button" className={tab === "profile" ? "on" : ""} onClick={() => go(`${base}/settings/profile`)}>
          <DSvgBuilding07 size={20} /> Profile
        </button>
        <button type="button" className={tab === "subscription" ? "on" : ""} onClick={() => go(`${base}/settings/subscription`)}>
          <DSvgBankNote01 size={20} /> Subscription
        </button>
      </nav>
      <div className="org-detail org-set-detail">
        <div className="org-set-scroll">
          {tab === "profile" ? (
            <OrgProfile data={data} isAdmin={isAdmin} run={run} />
          ) : (
            <OrgSubscription data={data} base={base} />
          )}
        </div>
      </div>
    </Frame>
  );
};

const OrgProfile: React.FC<{ data: OrgData; isAdmin: boolean; run: Run }> = ({ data, isAdmin, run }) => {
  const org = data.organization;
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: org.name, website: org.website, icon: org.icon });
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="org-set-cards">
      <section className="org-set-card">
        <div className="org-set-card-head">
          <span className="org-tile">
            <DSvgBuilding07 size={18} />
          </span>
          <h2>My Organization</h2>
          {isAdmin && !editing && (
            <button
              type="button"
              className="org-round small"
              aria-label="Edit My Organization"
              onClick={() => {
                setForm({ name: org.name, website: org.website, icon: org.icon });
                setErr("");
                setEditing(true);
              }}
            >
              <DSvgEdit02 size={18} />
            </button>
          )}
        </div>
        {!editing ? (
          <div className="org-set-white">
            <EntityAvatar name={org.name} icon={org.icon} size={56} className="big" />
            <div className="org-set-who">
              <b>{org.name}</b>
              <div className="org-person-line">
                <DSvgCheckVerified02 size={16} />
                <CopyValue text={`@${org.slug}`} label="Copy Kira slug" />
              </div>
            </div>
          </div>
        ) : (
          <form
            className="org-set-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const out = await run(() => updateOrganization(org.slug, form), "Organization updated.");
              if (out) setEditing(false);
            }}
          >
            <div className="org-set-logo">
              <input
                ref={file}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/gif,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) readLogo(f).then((icon) => setForm((v) => ({ ...v, icon })), (x) => setErr(errorText(x)));
                }}
              />
              <EntityAvatar name={form.name || org.name} icon={form.icon} size={56} className="big" />
              <button type="button" className="org-text-btn" onClick={() => file.current?.click()}>
                <DSvgUpload01 size={16} /> Upload Logo
              </button>
            </div>
            <label className="org-field">
              <span>Organization Name</span>
              <input value={form.name} required maxLength={160} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label className="org-field">
              <span>Website</span>
              <input value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            </label>
            <div className="org-set-slug">
              <div>
                <small>Kira slug</small>
                <CopyValue text={`@${org.slug}`} label="Copy Kira slug" className="small" />
              </div>
            </div>
            {err && <div className="org-field-error">{err}</div>}
            <div className="org-set-foot">
              <button type="button" className="org-btn text" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="submit" className="org-btn primary min80" disabled={!form.name.trim()}>
                Save
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
};

/** Kira' Subscription page; Kira has no billing, so it says so where Kira shows a plan, trial and card. */
const OrgSubscription: React.FC<{ data: OrgData; base: string }> = ({ data }) => {
  const org = data.organization;
  return (
    <div className="org-set-cards">
      <section className="org-set-card sub">
        <div className="org-set-card-head">
          <span className="org-tile">
            <DSvgPackage size={18} />
          </span>
          <h2 className="grow">Subscription Summary</h2>
        </div>
        <div className="org-sub-box">
          <div className="org-sub-billed">
            <EntityAvatar name={org.name} icon={org.icon} size={32} className="bordered" />
            <div>
              <small>Billed to</small>
              <b>{org.name}</b>
            </div>
            <span className="org-sub-banner">
              <DSvgStars01 size={20} />
              <b>Self-hosted</b>
              <span>Kira runs on your own computer, so there’s nothing to pay</span>
            </span>
          </div>
          <div className="org-sub-plan">
            <div className="org-sub-plan-head">
              <span className="org-sub-plan-tile">
                <DSvgGlobe01 size={18} />
              </span>
              <span className="grow">Kira</span>
              <span className="org-sub-count">{data.entities.length}</span>
            </div>
            <ul>
              {data.entities.map((e) => (
                <li key={e.slug}>
                  <a href={`/@${e.slug}/settings`}>
                    <EntityAvatar name={e.name} icon={e.icon} size={24} className="bordered" />
                    <span>{e.name}</span>
                    <DSvgChevronRight size={20} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <section className="org-set-card">
        <div className="org-set-card-head">
          <span className="org-tile">
            <DSvgCreditCard02 size={18} />
          </span>
          <h2>Payment Method</h2>
        </div>
        <div className="org-set-white column">
          <b>No payment method needed</b>
          <span>Kira doesn’t charge for anything.</span>
        </div>
      </section>
    </div>
  );
};

// ---------------------------------------------------------------- Email (Kira only: how sign-in links and invites are sent)
const GOOGLE_RESULT: Record<string, string> = {
  connected: "Gmail is connected. Kira will send sign-in links and invitations from it.",
  no_refresh: "Google didn’t give Kira lasting access. Remove Kira from your Google account’s third-party access, then connect again.",
  token_refused: "Google didn’t accept the connection. Check the client ID and secret.",
  unverified: "Google couldn’t confirm that account’s email.",
  access_denied: "Connecting Gmail was cancelled.",
  cancelled: "Connecting Gmail was cancelled.",
  expired: "That took too long. Connect Gmail again.",
};

// Two Gmail senders (Kira has onboarding@kira.local): onboarding for sign-in links and invitations, notifications for
// notification emails.
const MAILBOXES: { key: Mailbox; title: string; what: string; address: string }[] = [
  { key: "onboarding", title: "Onboarding emails", what: "Sign-in links and invitations", address: "kira.onboarding@gmail.com" },
  { key: "notifications", title: "Notification emails", what: "Notifications", address: "kira.notifications@gmail.com" },
];

const OrgEmail: React.FC<{ onMissing?: () => void }> = ({ onMissing }) => {
  const [cfg, setCfg] = useState<EmailSettings | null>(null);
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [smtp, setSmtp] = useState({ host: "", port: 587, user: "", sender: "", security: "starttls", password: "" });
  const [showSmtp, setShowSmtp] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; href?: string } | null>(() => {
    const code = new URLSearchParams(window.location.search).get("google");
    return code ? { text: GOOGLE_RESULT[code] || "Connecting Gmail didn’t work.", bad: code !== "connected" } : null;
  });
  const [busy, setBusy] = useState(false);
  const load = (d: EmailSettings) => {
    setCfg(d);
    setClientId(d.google.client_id);
    setSmtp((v) => ({ ...v, ...d.smtp, port: d.smtp.port || 587, password: "" }));
  };
  useEffect(() => {
    readEmail().then(load, (e) => (e instanceof ApiError && e.status === 404 && onMissing ? onMissing() : setMsg({ text: errorText(e), bad: true })));
  }, []);
  const act = async (work: () => Promise<EmailSettings>, done: string) => {
    setBusy(true);
    try {
      load(await work());
      setSecret("");
      setMsg({ text: done });
    } catch (e) {
      setMsg({ text: errorText(e), bad: true });
    } finally {
      setBusy(false);
    }
  };
  if (!cfg) return <div className="org-loading" />;
  const g = cfg.google;
  return (
    <div className="org-set-cards">
      {msg && (
        <div className={`org-email-msg ${msg.bad ? "bad" : ""}`} role="status">
          {msg.text}
          {msg.href && (
            <a href={msg.href} target="_blank" rel="noreferrer">
              Open the email
            </a>
          )}
        </div>
      )}
      <section className="org-set-card">
        <div className="org-set-card-head">
          <span className="org-tile">
            <DSvgShieldTick size={18} />
          </span>
          <h2 className="grow">Google sign-in</h2>
          <span className={`org-email-state ${g.ready ? "on" : ""}`}>{g.ready ? "Set up" : "Not set up"}</span>
        </div>
        <div className="org-set-white column org-email-body">
          <span>
            Kira uses one Google OAuth client for <b>Continue with Google</b> and for sending email with Gmail. Create it in Google Cloud (APIs &amp; Services → Credentials →
            OAuth client ID, type “Web application”), add this redirect URI, then paste the client ID and secret here.
          </span>
          <div className="org-email-uri">
            <small>Authorized redirect URI</small>
            <CopyValue text={cfg.redirect_uri} label="Copy redirect URI" />
          </div>
          <label className="org-field">
            <span>Client ID</span>
            <input value={clientId} placeholder="…apps.googleusercontent.com" onChange={(e) => setClientId(e.target.value)} />
          </label>
          <label className="org-field">
            <span>
              Client secret <i>{g.has_secret ? "(saved — leave blank to keep it)" : ""}</i>
            </span>
            <input type="password" value={secret} autoComplete="off" onChange={(e) => setSecret(e.target.value)} />
          </label>
          <div className="org-set-foot">
            <button
              type="button"
              className="org-btn primary min80"
              disabled={busy || !clientId.trim() || (!g.has_secret && !secret.trim())}
              onClick={() => act(() => saveGoogleClient(clientId, secret), "Google client saved.")}
            >
              Save
            </button>
          </div>
        </div>
      </section>

      {MAILBOXES.map((m) => {
        const sender = g.gmail_senders?.[m.key] || (m.key === "onboarding" ? g.gmail_sender : "");
        return (
          <section key={m.key} className="org-set-card">
            <div className="org-set-card-head">
              <span className="org-tile">
                <DSvgMail01 size={18} />
              </span>
              <h2 className="grow">{m.title}</h2>
              <span className={`org-email-state ${sender ? "on" : ""}`}>{sender ? "Connected" : "Not connected"}</span>
            </div>
            <div className="org-set-white column org-email-body">
              {sender ? (
                <span>
                  {m.what} are sent from <b>{sender}</b> through the Gmail API. Kira can only send from it — it can’t read the mailbox.
                </span>
              ) : (
                <span>
                  Connect <b>{m.address}</b> (or another Gmail account) for {m.what.toLowerCase()}. Google will ask you to allow Kira to send email for you.
                  {m.key === "notifications" && " Until it’s connected, notifications go from the onboarding account."}
                </span>
              )}
              <div className="org-set-foot">
                {sender && (
                  <>
                    <button
                      type="button"
                      className="org-btn text"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const r = await sendTestEmail("", m.key);
                          setMsg(r.sent ? { text: `Test email sent to ${r.to} from ${sender}.` } : { text: r.error || "The test email wasn’t sent.", bad: true });
                        } catch (e) {
                          setMsg({ text: errorText(e), bad: true });
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Send test email
                    </button>
                    <button type="button" className="org-btn text" disabled={busy} onClick={() => act(() => disconnectGmail(m.key), `${m.title} disconnected.`)}>
                      Disconnect
                    </button>
                  </>
                )}
                <a
                  className={`org-btn ${sender ? "soft" : "primary"} min80 ${g.ready ? "" : "disabled"}`}
                  href={g.ready ? `/api/kira/email/gmail/connect?mailbox=${m.key}&hint=${encodeURIComponent(m.address)}` : undefined}
                  aria-disabled={!g.ready}
                >
                  {sender ? "Connect a different account" : `Connect ${m.address}`}
                </a>
              </div>
            </div>
          </section>
        );
      })}

      <section className="org-set-card">
        <div className="org-set-card-head">
          <span className="org-tile">
            <DSvgSettings01 size={18} />
          </span>
          <h2 className="grow">Another mail server (SMTP)</h2>
          <button type="button" className="org-pill small" onClick={() => setShowSmtp((v) => !v)}>
            {showSmtp ? "Hide" : "Show"}
          </button>
        </div>
        {showSmtp && (
          <div className="org-set-white column org-email-body">
            <span>Used only when Gmail isn’t connected.</span>
            <div className="org-email-grid">
              <label className="org-field">
                <span>Host</span>
                <input value={smtp.host} onChange={(e) => setSmtp({ ...smtp, host: e.target.value })} />
              </label>
              <label className="org-field">
                <span>Port</span>
                <input type="number" value={smtp.port} onChange={(e) => setSmtp({ ...smtp, port: Number(e.target.value) })} />
              </label>
              <label className="org-field">
                <span>User</span>
                <input value={smtp.user} onChange={(e) => setSmtp({ ...smtp, user: e.target.value })} />
              </label>
              <label className="org-field">
                <span>Sender address</span>
                <input value={smtp.sender} onChange={(e) => setSmtp({ ...smtp, sender: e.target.value })} />
              </label>
              <label className="org-field">
                <span>Security</span>
                <select value={smtp.security} onChange={(e) => setSmtp({ ...smtp, security: e.target.value })}>
                  <option value="starttls">STARTTLS</option>
                  <option value="ssl">SSL</option>
                  <option value="none">None</option>
                </select>
              </label>
              <label className="org-field">
                <span>
                  Password <i>(kept in Windows Credential Manager)</i>
                </span>
                <input type="password" autoComplete="off" value={smtp.password} onChange={(e) => setSmtp({ ...smtp, password: e.target.value })} />
              </label>
            </div>
            <div className="org-set-foot">
              <button type="button" className="org-btn primary min80" disabled={busy} onClick={() => act(() => saveSmtp(smtp), "Mail server saved.")}>
                Save
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};


// ---------------------------------------------------------------- Developer and Connections
const OrgDeveloper: React.FC<{ isAdmin: boolean; show: (t: string, bad?: boolean) => void; entity: string }> = ({ isAdmin, show, entity }) => (
  <div className="org-column org-dev">
    <header className="org-head org-head-plain">
      <div className="org-head-row">
        <div className="org-head-title">
          <DSvgCodeSnippet02 size={24} />
          <span>Developer Dashboard</span>
        </div>
      </div>
    </header>
    <div className="org-dev-band">
      <DeveloperBand isAdmin={isAdmin} onCreate={() => entity && go(`/@${entity}/developer/service-account-new`)} />
    </div>
    <div className="org-grid-panel org-dev-body">
      <DeveloperView isAdmin={isAdmin} onCreate={() => entity && go(`/@${entity}/developer/service-account-new`)} onChanged={(m) => show(m)} onError={(m) => show(m, true)} />
    </div>
  </div>
);

/** Kira' organization Connections: the Connections frame (1068x755) with "My Connections", the apps authorized for
 *  the whole organization. Kira's bank feeds belong to each entity, so this stays empty. */
const OrgConnections: React.FC<{ onBack: () => void }> = ({ onBack }) => (
  <div className="kcn-page org-connections">
    <div className="kcn-top">
      <div className="kcn-top-inner">
        <button type="button" className="kcn-back" onClick={onBack}>
          <DSvgArrowNarrowLeft size={20} />
          Back to Dashboard
        </button>
      </div>
    </div>
    <div className="kcn-shell">
      <nav className="kcn-nav" aria-label="Connections sections">
        <div className="kcn-nav-title">Connections</div>
        <div className="kcn-nav-list">
          <a href="#my-connections" className="kcn-nav-item on" aria-current="page" onClick={(e) => e.preventDefault()}>
            <DSvgElectrical01 size={24} />
            My Connections
          </a>
        </div>
      </nav>
      <section className="kcn-panel">
        <div className="kcn-panel-head">
          <h1>My Connections</h1>
        </div>
        <div className="kcn-panel-body">
          <div className="kcn-zero org-conn-zero">
            <ZeroStateArt />
            <div className="org-conn-text">
              <b>Your Organization’s Apps in One Place</b>
              <span>Authorized apps will appear here.</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>
);

export default OrgApp;

// ---------------------------------------------------------------- My Dashboard (Kira /me, captured 2026-11-18)
/** The person's home above their organizations: a card per organization (Business / Accounting Firm) with Launch, or,
 *  with none yet, "Hello, <first> 👋 — Start by creating an organization" and the two ways to start. */
// Kira's own email settings, for whoever runs Kira (a Kira admin): no menu leads here, and anyone else sees "Not found".
export const KiraEmailPage: React.FC = () => {
  const [missing, setMissing] = useState(false);
  return (
    <div className="org-shell">
      <main className="org-main">
        <div className="org-column">
          <header className="org-head org-head-plain">
            <div className="org-head-row">
              <div className="org-head-title">
                <KiraMark size={24} color="#32497f" />
                <h1>{missing ? "Not found" : "Kira email"}</h1>
              </div>
            </div>
          </header>
          {missing ? (
            <p className="kira-admin-missing">There’s nothing here.</p>
          ) : (
            <div className="org-set-scroll kira-admin-email">
              <OrgEmail onMissing={() => setMissing(true)} />
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export const MyDashboard: React.FC<{ onSignOut: () => void }> = ({ onSignOut }) => {
  const [data, setData] = useState<{ identity: { first_name: string; name: string; email: string }; organizations: MyOrganization[] } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [desc, setDesc] = useState(false);
  const [adding, setAdding] = useState(() => new URLSearchParams(window.location.search).has("new"));
  useEffect(() => {
    myOrganizations().then(setData, (e) => setError(errorText(e)));
  }, []);
  const name = data?.identity.name || "";
  const orgs = (data?.organizations || []).filter((o) => fuzzy(query, o.name)).sort((a, b) => (desc ? -1 : 1) * a.name.localeCompare(b.name));
  const link = (href: string) => ({
    href,
    onClick: (e: React.MouseEvent) => {
      e.preventDefault();
      go(href);
    },
  });
  const start = (
    <div className="me-hello">
      <h2>Hello, {data?.identity.first_name || name.split(" ")[0] || "there"} 👋</h2>
      <p>Start by creating an organization on Kira</p>
      <div className="me-start">
        <div className="me-start-card">
          <DSvgBuilding07 size={72} />
          <b>Business</b>
          <span>Organize a single or multiple entities under your organization, and start automating your books.</span>
          <a {...link("/join/business")}>
            <DSvgPlus size={20} /> Add Business
          </a>
        </div>
        <div className="me-start-card">
          <DSvgAccounting01 size={72} />
          <b>Accounting Firm</b>
          <span>Build your AI-native accounting practice by adding clients and team members.</span>
          <a {...link("/join/accountant")}>
            <DSvgPlus size={20} /> Add Accounting Firm
          </a>
        </div>
      </div>
    </div>
  );
  return (
    <div className="org-shell">
      <aside className="org-sidebar">
        <div className="org-side-top">
          <span className="org-side-row org-switch">
            <PersonAvatar name={name} email={data?.identity.email} size={24} />
            <span className="org-side-label">
              <b>{name}</b>
            </span>
          </span>
        </div>
        <nav className="org-side-nav">
          <a {...link("/me")} className="org-side-row active">
            <DSvgGrid01 size={18} />
            <span className="org-side-label">My Dashboard</span>
          </a>
        </nav>
        <div className="org-side-foot">
          <a className="org-side-row" href="mailto:?subject=Kira%20help">
            <DSvgMessageQuestionCircle size={18} />
            <span className="org-side-label">Help Center</span>
          </a>
          <button type="button" className="org-side-row" onClick={onSignOut}>
            <DSvgArrowNarrowLeft size={18} />
            <span className="org-side-label">Sign Out</span>
          </button>
        </div>
        <a className="org-side-row org-brand" {...link("/me")}>
          <KiraMark size={18} color="#32497f" />
          <span className="org-side-label">Kira</span>
        </a>
      </aside>
      <main className="org-main">
        <div className="org-column">
          <header className="org-head org-head-plain me-head">
            <div className="org-head-row">
              <div className="org-head-title org-head-org">
                <PersonAvatar name={name} email={data?.identity.email} size={32} />
                <h1>{name}</h1>
              </div>
              <button type="button" className="org-glass" onClick={() => setAdding((v) => !v)}>
                <DSvgPlus size={20} /> Add Organization
              </button>
            </div>
          </header>
          <div className="org-firm-panel me-panel">
            {error ? (
              <div className="org-error">
                <p>{error}</p>
              </div>
            ) : !data ? (
              <div className="org-loading" aria-busy="true" />
            ) : !data.organizations.length || adding ? (
              start
            ) : (
              <>
                <div className="org-firm-bar">
                  <div className="org-firm-bar-row">
                    <label className="org-firm-search me-search">
                      <DSvgSearchSm size={14} />
                      <input
                        aria-label="Search organizations"
                        placeholder={`Filter ${data.organizations.length} organization${data.organizations.length === 1 ? "" : "s"}…`}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <button type="button" className="org-round" aria-label="Sort organizations" aria-pressed={desc} onClick={() => setDesc((v) => !v)}>
                      <SortIcon />
                    </button>
                  </div>
                </div>
                <div className="me-grid">
                  {orgs.map((o) => (
                    <a key={o.slug} className="me-org" aria-label={`Launch ${o.name}`} {...link(o.launch)}>
                      <div className="me-org-card">
                        <div className="me-org-top">
                          <EntityAvatar name={o.name} icon={o.icon} size={40} />
                          <span className="me-kind">
                            {o.kind === "accounting_firm" ? "Accounting Firm" : "Business"}
                            {o.kind === "accounting_firm" ? <DSvgAccounting01 size={16} /> : <DSvgBuilding07 size={16} />}
                          </span>
                        </div>
                        <b>{o.name}</b>
                      </div>
                      <span className="me-launch">
                        Launch <DSvgArrowUpRight size={20} />
                      </span>
                    </a>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
