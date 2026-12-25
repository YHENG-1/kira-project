// The Developer Dashboard: credentials for programs that call Kira's API.
//   DeveloperBand        the strip under the page title: guides, and the Create menu
//   DeveloperView        the service accounts that exist, or an invitation to make the first
//   ServiceAccountForm   a page of its own for creating one, which then shows its key once
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRightLeft,
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  Code2,
  Copy,
  FileCode2,
  FilePlus2,
  PencilLine,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import { createServiceAccount, listScopes, listServiceAccounts, revokeServiceAccount, type Scope, type ServiceAccount } from "../graphql/developer";
import { WORKSPACE_SLUG } from "../routing";
import { AlertModal, BackButtonPill, KiraButton, KiraCheckbox } from "../components/KiraUI";
import { SkeletonPageCard } from "../components/Skeleton";
import "../settings.css";
import "../developer.css";

const SCOPE_ICONS: Record<string, typeof Code2> = {
  source_sync: ArrowRightLeft,
  ledger_read: BookOpen,
  ledger_write: PencilLine,
  vault_write: FilePlus2,
};
const day = (iso: string | null) => (iso ? new Date(`${iso}Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

type SnippetTab = "mcp" | "connect" | "graphql";

const activeSlug = () => WORKSPACE_SLUG || "acme-robotics";

const mcpHttpConfig = (key: string, slug: string) =>
  JSON.stringify(
    {
      mcpServers: {
        kira: {
          url: `${location.origin}/mcp`,
          headers: {
            Authorization: `Bearer ${key}`,
            "X-Kira-Legal-Entity": slug,
          },
        },
      },
    },
    null,
    2
  );

const mcpStdioConfig = (key: string, slug: string) =>
  JSON.stringify(
    {
      mcpServers: {
        kira: {
          command: "python",
          args: ["backend/kira_mcp.py"],
          env: {
            KIRA_URL: location.origin,
            KIRA_API_KEY: key,
            KIRA_BUSINESS: slug,
          },
        },
      },
    },
    null,
    2
  );

const connectSnippet = (key: string, slug: string) =>
  `# 1. Exchange Service Account key for an OAuth 2.0 Bearer token\n` +
  `TOKEN=$(curl -s -X POST ${location.origin}/v1/oauth/token \\\n` +
  `  -H "Content-Type: application/x-www-form-urlencoded" \\\n` +
  `  -H "X-Kira-Legal-Entity: ${slug}" \\\n` +
  `  -d "grant_type=client_credentials&client_secret=${key}" | python -c "import sys,json; print(json.load(sys.stdin)['access_token'])")\n\n` +
  `# 2. Idempotently ingest a transaction into Kira's AI categorization pipeline\n` +
  `curl -X POST ${location.origin}/v1/source/transactions \\\n` +
  `  -H "Authorization: Bearer $TOKEN" \\\n` +
  `  -H "X-Kira-Legal-Entity: ${slug}" \\\n` +
  `  -H "Content-Type: application/json" \\\n` +
  `  -d '{"externalId":"ext_001","date":"2026-11-26","description":"AMAZON WEB SERVICES","entries":[{"type":"Credit","amount":12500,"category":"Checking Account"},{"type":"Debit","amount":12500,"category":"Uncategorized"}]}'`;

/** A GraphQL request a program could send, with a key in place. */
const graphqlSample = (key: string, slug: string) =>
  `curl ${location.origin}/api/graphql \\\n  -H "Authorization: Bearer ${key}" \\\n  -H "X-Kira-Legal-Entity: ${slug}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"query":"{ categories { id name } }"}'`;

function CopyText({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="kdev-copy"
      aria-label={label}
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? <Check size={16} /> : <Copy size={16} />} {done ? "Copied" : "Copy"}
    </button>
  );
}

function IntegrationSnippets({ apiKey, defaultTab = "mcp" }: { apiKey: string; defaultTab?: SnippetTab }) {
  const [tab, setTab] = useState<SnippetTab>(defaultTab);
  const slug = activeSlug();
  const httpJson = mcpHttpConfig(apiKey, slug);
  const stdioJson = mcpStdioConfig(apiKey, slug);
  const connectCurl = connectSnippet(apiKey, slug);
  const gqlCurl = graphqlSample(apiKey, slug);

  return (
    <div className="kdev-snippets">
      <div className="kdev-tabs" role="tablist" aria-label="Integration method">
        <button type="button" role="tab" aria-selected={tab === "mcp"} className={`kdev-tab ${tab === "mcp" ? "on" : ""}`} onClick={() => setTab("mcp")}>
          <Bot size={15} /> MCP Server
        </button>
        <button type="button" role="tab" aria-selected={tab === "connect"} className={`kdev-tab ${tab === "connect" ? "on" : ""}`} onClick={() => setTab("connect")}>
          <ArrowRightLeft size={15} /> Connect API (REST)
        </button>
        <button type="button" role="tab" aria-selected={tab === "graphql"} className={`kdev-tab ${tab === "graphql" ? "on" : ""}`} onClick={() => setTab("graphql")}>
          <Code2 size={15} /> GraphQL
        </button>
      </div>

      {tab === "mcp" && (
        <div className="kdev-snippet-pane">
          <div className="kdev-code-head">
            <span className="kdev-code-label">Streamable HTTP MCP (Claude, Cursor, Antigravity)</span>
            <CopyText text={httpJson} label="Copy MCP HTTP config" />
          </div>
          <pre className="kdev-pre">{httpJson}</pre>
          <div className="kdev-code-head" style={{ marginTop: 14 }}>
            <span className="kdev-code-label">Local Stdio Bridge (Claude Desktop / CLI clients)</span>
            <CopyText text={stdioJson} label="Copy MCP stdio config" />
          </div>
          <pre className="kdev-pre">{stdioJson}</pre>
          <p className="kdev-note">
            Exposes 20 Kira-compatible Read + Write tools (<code>query_transactions</code>, <code>get_financial_report</code>,{" "}
            <code>ingest_source_transaction</code>, <code>update_transaction</code>, <code>create_journal_entry</code>, <code>create_bill</code>,{" "}
            <code>create_invoice</code>, and more). Locked accounting periods are strictly enforced and can never be overridden by an agent.
          </p>
        </div>
      )}

      {tab === "connect" && (
        <div className="kdev-snippet-pane">
          <div className="kdev-code-head">
            <span className="kdev-code-label">OAuth 2.0 Token + Idempotent Transaction Sync</span>
            <CopyText text={connectCurl} label="Copy Connect API curl" />
          </div>
          <pre className="kdev-pre">{connectCurl}</pre>
          <p className="kdev-note">
            Direct <code>Authorization: Bearer {apiKey === "YOUR_KEY" ? "kira_sa_…" : "YOUR_KEY"}</code> is also accepted on every{" "}
            <code>/v1/*</code> endpoint. Re-posting the same <code>(sourceId, externalId)</code> updates the transaction in place without duplicates.
          </p>
        </div>
      )}

      {tab === "graphql" && (
        <div className="kdev-snippet-pane">
          <div className="kdev-code-head">
            <span className="kdev-code-label">GraphQL Request ({location.origin}/api/graphql)</span>
            <CopyText text={gqlCurl} label="Copy GraphQL curl" />
          </div>
          <pre className="kdev-pre">{gqlCurl}</pre>
        </div>
      )}
    </div>
  );
}

export const DeveloperBand: React.FC<{ isAdmin: boolean; onCreate: () => void }> = ({ isAdmin, onCreate }) => {
  const [guides, setGuides] = useState(true);
  const [menu, setMenu] = useState(false);
  const [quickStart, setQuickStart] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  return (
    <div className="kdev-band">
      <div className="kdev-band-row">
        <button type="button" className="kira-pill-btn" aria-expanded={guides} aria-label={guides ? "Collapse developer guides" : "Expand developer guides"} onClick={() => setGuides((v) => !v)}>
          <ChevronDown size={18} className={guides ? "" : "kdev-turned"} /> Guides
        </button>
        {isAdmin && (
          <div className="kdev-create" ref={menuRef}>
            <button type="button" className="kira-pill-btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              <Plus size={20} strokeWidth={1.7} /> Create <ChevronDown size={18} />
            </button>
            {menu && (
              <div role="menu" aria-label="Create">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    onCreate();
                  }}
                >
                  <ShieldCheck size={22} strokeWidth={1.5} />
                  <span>
                    <b>Service Account</b>
                    <small>Access for API & MCP agents</small>
                  </span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {guides && (
        <div className="kdev-guides">
          <button type="button" onClick={() => setQuickStart(true)}>
            <Terminal size={72} strokeWidth={1.2} aria-hidden="true" />
            Connect &amp; MCP Quick Start
          </button>
          <a href="/v1/openapi.json" target="_blank" rel="noreferrer">
            <FileCode2 size={72} strokeWidth={1.2} aria-hidden="true" />
            Connect API OpenAPI
          </a>
          <a href="/llms.txt" target="_blank" rel="noreferrer">
            <Sparkles size={72} strokeWidth={1.2} aria-hidden="true" />
            Agent Docs (llms.txt)
          </a>
          <a href="/api/graphql" target="_blank" rel="noreferrer">
            <Code2 size={72} strokeWidth={1.2} aria-hidden="true" />
            GraphQL Explorer
          </a>
        </div>
      )}
      {quickStart &&
        createPortal(
          <div className="kdev-overlay" onMouseDown={(e) => e.target === e.currentTarget && setQuickStart(false)}>
            <div className="kdev-dialog wide" role="dialog" aria-label="Quick Start">
              <header>
                <b>Connect API &amp; MCP Quick Start</b>
                <button type="button" aria-label="Close" onClick={() => setQuickStart(false)}>
                  <X size={18} />
                </button>
              </header>
              <ol>
                <li>
                  Create a <b>Service Account</b> and copy its key (shown once). Choose scopes: <b>Ledger Read</b> (<code>ledger:read</code>),{" "}
                  <b>Ledger Write</b> (<code>ledger:write</code>), <b>Source Sync</b> (<code>source:sync</code>), and <b>Vault Write</b> (<code>vault:write</code>).
                </li>
                <li>
                  Connect an AI agent over MCP or send requests to the Connect REST / GraphQL APIs:
                  <IntegrationSnippets apiKey="YOUR_KEY" defaultTab="mcp" />
                </li>
                <li>
                  Point coding agents or SDK generators at{" "}
                  <a href="/llms.txt" target="_blank" rel="noreferrer">
                    <code>{location.origin}/llms.txt</code>
                  </a>{" "}
                  and{" "}
                  <a href="/v1/openapi.json" target="_blank" rel="noreferrer">
                    <code>{location.origin}/v1/openapi.json</code>
                  </a>
                  .
                </li>
              </ol>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export const DeveloperView: React.FC<{
  isAdmin: boolean;
  onCreate: () => void;
  onChanged: (message: string) => void;
  onError: (message: string) => void;
}> = ({ isAdmin, onCreate, onChanged, onError }) => {
  const [accounts, setAccounts] = useState<ServiceAccount[] | null>(null);
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [revoking, setRevoking] = useState<ServiceAccount | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    listServiceAccounts().then(setAccounts, (e) => onError(e.message));
    listScopes().then(setScopes).catch(() => undefined);
  }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div className="kdev-empty">
        <span className="kdev-mark">
          <Code2 size={36} strokeWidth={1.5} />
        </span>
        <h2>Integrate with Kira</h2>
        <p>Only an admin can create credentials for the Kira API. Ask an admin on your team to set one up.</p>
      </div>
    );
  }
  if (!accounts) {
    return (
      <div aria-busy="true">
        <SkeletonPageCard rows={5} />
      </div>
    );
  }

  if (!accounts.length) {
    return (
      <div className="kdev-empty">
        <span className="kdev-mark">
          <Code2 size={36} strokeWidth={1.5} />
        </span>
        <h2>Integrate with Kira</h2>
        <p>Create your first credentials and begin calling the Kira API in moments.</p>
        <button type="button" className="kset-pill green" onClick={onCreate}>
          <Plus size={18} /> Create
        </button>
        <small>
          or explore{" "}
          <a href="/v1/openapi.json" target="_blank" rel="noreferrer">
            OpenAPI
          </a>
          ,{" "}
          <a href="/llms.txt" target="_blank" rel="noreferrer">
            llms.txt
          </a>
          , or{" "}
          <a href="/api/graphql" target="_blank" rel="noreferrer">
            GraphQL
          </a>
        </small>
      </div>
    );
  }

  const name = (key: string) => scopes.find((s) => s.key === key)?.name || key;
  return (
    <div className="kdev-list">
      <h2>Service Accounts</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Scopes</th>
            <th>Key</th>
            <th>Created</th>
            <th>Last used</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.id}>
              <td>
                <b>{a.name}</b>
                {a.description && <small>{a.description}</small>}
              </td>
              <td>
                {a.scopes.map((s) => (
                  <span key={s} className="kdev-chip">
                    {name(s)}
                  </span>
                ))}
              </td>
              <td>
                <code>{a.key_hint}…</code>
              </td>
              <td>
                {day(a.created_at)}
                <small>by {a.created_by}</small>
              </td>
              <td>{a.last_used_at ? day(a.last_used_at) : "Never"}</td>
              <td>
                <button type="button" className="kset-pill" onClick={() => setRevoking(a)}>
                  Revoke
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <AlertModal
        open={!!revoking}
        title="Revoke Service Account"
        confirmLabel="Revoke"
        confirmVariant="error"
        loading={busy}
        onCancel={() => setRevoking(null)}
        onConfirm={async () => {
          if (!revoking) return;
          setBusy(true);
          try {
            await revokeServiceAccount(revoking.id);
            setAccounts((list) => (list || []).filter((x) => x.id !== revoking.id));
            onChanged(`${revoking.name} revoked.`);
            setRevoking(null);
          } catch (e: any) {
            onError(e.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <p>
          <b>{revoking?.name}</b> will stop working straight away, and anything still using its key will be turned away. This can't be undone.
        </p>
      </AlertModal>
    </div>
  );
};

export const ServiceAccountForm: React.FC<{
  entityName: string;
  isAdmin: boolean;
  onBack: () => void;
  onError: (message: string) => void;
}> = ({ entityName, isAdmin, onBack, onError }) => {
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ key: string; account: ServiceAccount } | null>(null);

  useEffect(() => {
    listScopes().then((all) => {
      setScopes(all);
      setChosen(all.map((s) => s.key));
    });
  }, []);

  return (
    <div className="kset-page" role="dialog" aria-label="Service Account">
      <div className="kset-back-wrap">
        <BackButtonPill onClick={onBack}>Back to Developer</BackButtonPill>
      </div>
      <div className="kset-shell">
        <nav className="kset-nav" aria-label="Service Account">
          <h1>Service Account</h1>
          <button type="button" className="on" aria-current="page">
            <ShieldCheck size={24} strokeWidth={1.5} /> Identity
          </button>
        </nav>

        {made ? (
          <main className="kset-main">
            <h1 className="kdev-title">Service Account Created</h1>
            <p className="kdev-sub">Copy the key for {made.account.name} now. It won't be shown again.</p>
            <section className="kset-card plain">
              <h2>Key</h2>
              <div className="kdev-key">
                <code aria-label="Service account key">{made.key}</code>
                <CopyText text={made.key} label="Copy key" />
              </div>
            </section>
            <section className="kset-card plain">
              <h2>Connect an Agent or App</h2>
              <IntegrationSnippets apiKey={made.key} defaultTab="mcp" />
            </section>
            <footer className="kdev-foot">
              <button type="button" className="kset-pill green" onClick={onBack}>
                Done
              </button>
            </footer>
          </main>
        ) : (
          <form
            className="kset-main"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              try {
                setMade(await createServiceAccount({ name, description, scopes: chosen }));
              } catch (err: any) {
                onError(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <h1 className="kdev-title">Create Service Account</h1>
            <p className="kdev-sub">Access to {entityName}</p>
            {!isAdmin && <p className="kdev-sub">Only an admin can create a service account.</p>}
            <div className="kdev-two">
              <section className="kset-card plain kset-fields">
                <label>
                  Name
                  <input value={name} required maxLength={80} autoFocus disabled={!isAdmin} onChange={(e) => setName(e.target.value)} />
                </label>
                <label>
                  Description
                  <textarea value={description} maxLength={300} rows={4} disabled={!isAdmin} onChange={(e) => setDescription(e.target.value)} />
                </label>
              </section>
              <section className="kset-card plain">
                <h2>Scopes</h2>
                {scopes.map((s) => {
                  const Icon = SCOPE_ICONS[s.key] || Code2;
                  return (
                    <label key={s.key} className="kdev-scope">
                      <KiraCheckbox
                        checked={chosen.includes(s.key)}
                        disabled={!isAdmin}
                        aria-label={s.name}
                        onChange={(checked) => setChosen((now) => (checked ? [...now, s.key] : now.filter((k) => k !== s.key)))}
                      />
                      <Icon size={26} strokeWidth={1.5} />
                      <span>
                        <b>{s.name}</b>
                        <small>{s.description}</small>
                      </span>
                    </label>
                  );
                })}
              </section>
            </div>
            <footer className="kdev-foot">
              <KiraButton variant="ghost-dark" size="small" onClick={onBack}>
                Cancel
              </KiraButton>
              <KiraButton
                type="submit"
                variant="primary"
                size="small"
                loading={busy}
                disabled={!isAdmin || busy || !name.trim() || !chosen.length}
              >
                Create
              </KiraButton>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
};
