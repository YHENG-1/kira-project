import type { OrganizationKind } from "../components/AuthGate";
// The organization pages' server calls (backend/app/organization.py), named after Kira' operations.
import { api } from "../api";
import type { Interval, NegativeFormat, Schedule, Schedules } from "../components/ReportSchedule";

export type OrgRole = "admin" | "readonly" | "accountmanager" | "limited";
/** A firm colleague's role on one client (Kira' affiliation roles). */
export type ClientAccessRole = "admin" | "accountant" | "associate" | "noaccess";
export type EntityRole = "manager" | "readonly" | "noaccess";

export interface OrgEntity {
  slug: string;
  name: string;
  icon: string;
  setup: string;
  checklist: number;
  members: number;
  country: string;
  plan: string;
}

export interface OrgEmployee {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  name: string;
  role: OrgRole;
  default_entity_role: EntityRole;
  status: "active" | "pending";
  last_active_at: string | null;
  invited_at: string | null;
  you: boolean;
  entities: { slug: string; role: EntityRole }[];
}

export interface OrgData {
  organization: { slug: string; name: string; website: string; phone: string; icon: string; kind: OrganizationKind };
  me: { id: string; role: OrgRole };
  entities: OrgEntity[];
  employees: OrgEmployee[];
  role_options: { organization: OrgRole[]; entity: EntityRole[] };
}

export interface EmailOutcome {
  email_sent?: boolean;
  email_error?: string;
  outbox_id?: number;
}

const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
const base = (slug: string) => `/api/org/${encodeURIComponent(slug)}`;

/** Kira' Firm Settings → Accounting (backend/app/report_settings.py). */
export interface FirmAccounting {
  negative_number_format: NegativeFormat;
  can_edit_number_format: boolean;
  can_edit_schedules: boolean;
  schedules: Schedules | null;
}
export const readFirmAccounting = (slug: string) => api<FirmAccounting>(`${base(slug)}/accounting`);
export const setFirmNumberFormat = (slug: string, negative_number_format: NegativeFormat) =>
  api<FirmAccounting>(`${base(slug)}/accounting/number-format`, { method: "PUT", body: JSON.stringify({ negative_number_format }) });
export const setFirmSchedule = (slug: string, interval: Interval, changes: Partial<Schedule>) =>
  api<FirmAccounting>(`${base(slug)}/accounting/schedules/${interval}`, { method: "PUT", body: JSON.stringify(changes) });

export const readOrganization = (slug: string) => api<OrgData>(base(slug));
export const updateOrganization = (slug: string, change: { name?: string; website?: string; icon?: string }) =>
  api<OrgData>(base(slug), { method: "PATCH", ...json(change) });
export const sendInvitation = (
  slug: string,
  body: { email: string; role: OrgRole; default_entity_role: EntityRole; entities: { entity: string; role: EntityRole }[] }
) => api<OrgData & EmailOutcome & { invited: string }>(`${base(slug)}/invitations`, { method: "POST", ...json(body) });
export const resendInvitation = (slug: string, id: string) => api<OrgData & EmailOutcome>(`${base(slug)}/invitations/${id}/resend`, { method: "POST" });
export const revokeInvitation = (slug: string, id: string) => api<OrgData>(`${base(slug)}/invitations/${id}`, { method: "DELETE" });
export const updateEmployee = (slug: string, id: string, change: { role?: OrgRole; default_entity_role?: EntityRole }) =>
  api<OrgData>(`${base(slug)}/employees/${id}`, { method: "PATCH", ...json(change) });
export const removeEmployee = (slug: string, id: string) => api<OrgData & { removed_self?: boolean }>(`${base(slug)}/employees/${id}`, { method: "DELETE" });
export const setEntityAccess = (slug: string, id: string, entity: string, role: EntityRole) =>
  api<OrgData>(`${base(slug)}/employees/${id}/entities/${encodeURIComponent(entity)}`, { method: "PUT", ...json({ role }) });
export const addEntity = (slug: string, body: { name: string; website: string; country: string; icon: string }) =>
  api<OrgData & { created: string }>(`${base(slug)}/entities`, { method: "POST", ...json(body) });
export const startOver = (slug: string, entity: string, reason: string) =>
  api<OrgData & { reset: string; backup: string }>(`${base(slug)}/entities/${encodeURIComponent(entity)}/reset`, { method: "POST", ...json({ reason }) });

/** Reads an image as a data: URL, refusing anything too big to keep inline. */
export function readLogo(file: File, maxKb = 400): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return reject(new Error("Use a PNG, JPEG, GIF or WebP image."));
    if (file.size > maxKb * 1024) return reject(new Error(`That image is too large. Use one under ${maxKb} KB.`));
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("That file couldn't be read."));
    reader.readAsDataURL(file);
  });
}

export const ROLE_TEXT: Record<string, string> = {
  admin: "Admin",
  readonly: "Read Only",
  manager: "Manager",
  noaccess: "No Access",
  accountmanager: "Account Manager",
  limited: "Associate",
  accountant: "Accountant",
  associate: "Associate",
};


// ---------------------------------------------------------------- Kira's email settings (/kira/email, Kira admins only)
export interface EmailSettings {
  google: {
    client_id: string;
    has_secret: boolean;
    ready: boolean;
    gmail_sender: string;
    gmail_senders: { onboarding: string; notifications: string };
  };
  redirect_uri: string;
  smtp: { host: string; port: number; user: string; sender: string; security: string };
  sending: "gmail" | "smtp" | "";
}
// Kira's own email settings (only a Kira admin can open them): not an organization's.
const KIRA_EMAIL = "/api/kira/email";
export const readEmail = () => api<EmailSettings>(KIRA_EMAIL);
export const saveGoogleClient = (client_id: string, client_secret: string) =>
  api<EmailSettings>(`${KIRA_EMAIL}/google`, { method: "PUT", ...json({ client_id, client_secret }) });
export type Mailbox = "onboarding" | "notifications";
export const disconnectGmail = (mailbox: Mailbox = "onboarding") => api<EmailSettings>(`${KIRA_EMAIL}/gmail?mailbox=${mailbox}`, { method: "DELETE" });
export const saveSmtp = (body: { host: string; port: number; user: string; sender: string; security: string; password: string }) =>
  api<EmailSettings>(`${KIRA_EMAIL}/smtp`, { method: "PUT", ...json(body) });
export const sendTestEmail = (to: string, mailbox: Mailbox = "onboarding") =>
  api<{ sent: boolean; error: string; to: string; outbox_id: number | null }>(`${KIRA_EMAIL}/test`, { method: "POST", ...json({ to, mailbox }) });


// ---------------------------------------------------------------- an accounting firm's client list
export interface FirmClient {
  slug: string;
  name: string;
  icon: string;
  email: string;
  contact: string;
  onboard_step: string;
  status: Record<"setup" | "comments" | "proposals" | "book" | "schedule" | "reconcile" | "review" | "report", { state: "todo" | "done" | "none"; count: number }>;
  /** Kept through a firm affiliation (the client is an organization of its own). */
  affiliated?: boolean;
  plan?: string;
  /** Who added the client (Kira' row avatar, which opens the client's settings). */
  lead?: { name: string; email: string } | null;
}
export interface FirmClientList {
  organization: { slug: string; name: string; kind: OrganizationKind; icon: string };
  me: { role: OrgRole };
  year: number;
  quarter: number;
  clients: FirmClient[];
}
export const listClients = (slug: string, year: number, quarter: number) => api<FirmClientList>(`${base(slug)}/clients?year=${year}&quarter=${quarter}`);

// ---------------------------------------------------------------- a firm's client (Kira: affiliation; Firm Settings → Clients)
export type ColleagueRole = ClientAccessRole;
export interface ClientColleague {
  id: string;
  email: string;
  name: string;
  role: ColleagueRole;
  firm_role: OrgRole;
  locked: boolean;
  status: string;
  you: boolean;
}
export interface ClientPerson {
  id: string;
  email: string;
  name: string;
  role: "client" | "readonly";
  status: string;
  invited_at: string | null;
}
export interface ClientDetail {
  client: { slug: string; name: string; icon: string; organization: string; onboard_step: string; team: ClientPerson[] };
  colleagues: ClientColleague[];
  me: { role: OrgRole; client_role: ClientAccessRole };
}
const client = (slug: string, c: string) => `${base(slug)}/clients/${encodeURIComponent(c)}`;
export const readClient = (slug: string, c: string) => api<ClientDetail>(client(slug, c));
export const editClient = (slug: string, c: string, name: string) => api<ClientDetail>(client(slug, c), { method: "PATCH", body: JSON.stringify({ name }) });
export const uploadClientLogo = (slug: string, c: string, icon: string) =>
  api<ClientDetail>(`${client(slug, c)}/logo`, { method: "POST", body: JSON.stringify({ icon }) });
export const setColleagueRole = (slug: string, c: string, id: string, role: ClientAccessRole) =>
  api<ClientDetail>(`${client(slug, c)}/colleagues/${id}`, { method: "PUT", body: JSON.stringify({ role }) });
export const inviteClient = (slug: string, c: string, body: { given_name: string; family_name: string; email: string; role: "client" | "readonly"; message: string }) =>
  api<ClientDetail & EmailOutcome & { invited: string }>(`${client(slug, c)}/invite`, { method: "POST", body: JSON.stringify(body) });
/** View All Clients → ⋮ Resend Invitation / Revoke Invitation… (Kira' ResendManagedOperatorInvitation / CancelInvitation). */
export const resendClientInvitation = (slug: string, c: string, id: string) =>
  api<ClientDetail & EmailOutcome>(`${client(slug, c)}/invitations/${encodeURIComponent(id)}/resend`, { method: "POST" });
export const revokeClientInvitation = (slug: string, c: string, id: string) =>
  api<ClientDetail>(`${client(slug, c)}/invitations/${encodeURIComponent(id)}`, { method: "DELETE" });
export const removeClient = (slug: string, c: string, reason: string) =>
  api<{ removed: string }>(`${client(slug, c)}/remove`, { method: "POST", body: JSON.stringify({ reason }) });
export const addClientEntity = (slug: string, c: string, name: string) =>
  api<{ slug: string; name: string }>(`${client(slug, c)}/entities`, { method: "POST", body: JSON.stringify({ name }) });

// ---------------------------------------------------------------- My Dashboard (Kira /me)
export interface MyOrganization {
  slug: string;
  name: string;
  kind: OrganizationKind;
  role: OrgRole;
  icon: string;
  launch: string;
}
export const myOrganizations = () =>
  api<{ identity: { first_name: string; last_name: string; name: string; email: string }; organizations: MyOrganization[] }>("/api/auth/me/organizations");
