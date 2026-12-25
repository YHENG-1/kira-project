import React, { useEffect, useRef, useState } from "react";
import {
  DSvgArrowNarrowLeft,
  DSvgBuilding02,
  DSvgChevronDown,
  DSvgClock,
  DSvgCurrencyDollar,
  DSvgEdit02,
  DSvgEye,
  DSvgFile02,
  DSvgFilePlus02,
  DSvgHome02,
  DSvgImagePlus,
  DSvgLayersThree01,
  DSvgLightbulb05,
  DSvgMarkerPin02,
  DSvgMessageSquare02,
  DSvgPackage,
  DSvgPercent02,
  DSvgPlus,
  DSvgSale03,
  DSvgSlashCircle01,
  DSvgTag01,
  DSvgTagDollar,
  DSvgTrash01,
  DSvgXClose,
  groupIcon,
} from "../components/KiraPageIcons";
import { KiraMark } from "../components/KiraMark";
import { ThreadPanel } from "../components/Threads";
import { WORKSPACE_SLUG } from "../routing";
import {
  attachCatalogFile,
  getCatalogItem,
  getDiscount,
  removeCatalogFile,
  listCatalogGroups,
  saveCatalogItem,
  saveDiscount,
  type CatalogDiscount,
  type CatalogGroup,
  type CatalogItem,
  type CatalogSale,
  type CatalogActivity,
  type CatalogAttachment,
} from "../graphql/catalog";
import { listDimensions } from "../graphql/books";
import { NewGroupModal, avatarColor } from "./CatalogViews";
import "../catalog.css";

type Dim = { id: number; name: string };
type VariantForm = {
  name: string;
  sku: string;
  sell_price: string;
  buy_price: string;
  income_account_id: string;
  sell_department_id: string;
  sell_location_id: string;
  expense_account_id: string;
  buy_department_id: string;
  buy_location_id: string;
};

const money = (n: number) =>
  `${n < 0 ? "-" : ""}RM ${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const initial = (s: string) => (s || "?").trim().charAt(0).toUpperCase();
const ago = (iso: string) => {
  const t = Date.parse(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`);
  const s = Math.max(0, (Date.now() - t) / 1000);
  for (const [n, u] of [[31536000, "year"], [2592000, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]] as const) {
    const v = Math.floor(s / n);
    if (v >= 1) return v === 1 ? `${u === "hour" ? "an" : "a"} ${u} ago` : `${v} ${u}s ago`;
  }
  return "Just now";
};
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const blankVariant = (income = ""): VariantForm => ({
  name: "",
  sku: "",
  sell_price: "",
  buy_price: "",
  income_account_id: income,
  sell_department_id: "",
  sell_location_id: "",
  expense_account_id: "",
  buy_department_id: "",
  buy_location_id: "",
});
const num = (v: string) => (v === "" ? null : Number(v));

/** Shared page shell: Back to … + home, View/Edit (existing records), Cancel / Save & Close ▾ (editing). */
function TopBar({
  backLabel,
  onBack,
  onHome,
  mode,
  onMode,
  editing,
  busy,
  onCancel,
  onSave,
}: {
  backLabel: string;
  onBack: () => void;
  onHome: () => void;
  mode: "view" | "edit" | "create";
  onMode: (m: "view" | "edit") => void;
  editing: boolean;
  busy: boolean;
  onCancel: () => void;
  onSave: (andView: boolean) => void;
}) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);
  return (
    <header className="kcp-topbar">
      <div className="kcp-back">
        <button type="button" onClick={onBack}>
          <DSvgArrowNarrowLeft size={18} />
          {backLabel}
        </button>
        <button type="button" aria-label="Go to Dashboard" className="home" onClick={onHome}>
          <DSvgHome02 size={18} />
        </button>
      </div>
      {mode !== "create" && (
        <div className="kcp-mode" role="radiogroup" aria-label="View or edit">
          <button type="button" role="radio" aria-checked={mode === "view"} className={mode === "view" ? "on" : ""} onClick={() => onMode("view")}>
            <DSvgEye size={16} />
            View
          </button>
          <button type="button" role="radio" aria-checked={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => onMode("edit")}>
            <DSvgEdit02 size={16} />
            Edit
          </button>
        </div>
      )}
      {editing && (
        <div className="kcp-actions" ref={ref}>
          <button type="button" className="kcp-cancel" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <div className="kcp-save">
            <button type="button" className="main" disabled={busy} onClick={() => onSave(false)}>
              Save &amp; Close
            </button>
            <button type="button" aria-label="More save actions" className="caret" disabled={busy} onClick={() => setMenu((m) => !m)}>
              <DSvgChevronDown size={16} />
            </button>
            {menu && (
              <div role="menu" className="kcat-menu right">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    onSave(true);
                  }}
                >
                  Save &amp; View
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function Toggle({ on, onChange, label, tone = "green" }: { on: boolean; onChange: (v: boolean) => void; label: string; tone?: "green" | "blue" }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`kcp-switch ${tone} ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function SelectBox({
  value,
  onChange,
  options,
  icon,
  placeholder = "None",
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { id: number | string; name: string }[];
  icon?: React.ReactNode;
  placeholder?: string;
  label: string;
}) {
  return (
    <div className="kcp-select">
      {icon && <span className="kcp-select-icon">{icon}</span>}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={icon ? "with-icon" : ""}>
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
      <DSvgChevronDown size={16} />
    </div>
  );
}

function ImageTile({ image, onImage, editing, Icon, tone }: { image: string; onImage: (v: string) => void; editing: boolean; Icon: React.FC<{ size?: number }>; tone: string }) {
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);
  const pick = (f?: File | null) => {
    if (!f) return;
    if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type) || f.size > 200 * 1024) return;
    const r = new FileReader();
    r.onload = () => onImage(String(r.result || ""));
    r.readAsDataURL(f);
    setOpen(false);
  };
  return (
    <div className="kcp-tile-wrap" ref={ref}>
      <button type="button" aria-label="Select item icon" className="kcp-tile" style={{ background: tone }} disabled={!editing} onClick={() => setOpen((o) => !o)}>
        {image ? <img src={image} alt="" /> : <Icon size={40} />}
      </button>
      {open && (
        <div role="dialog" aria-label="Upload Image" className="kcp-upload-pop">
          <button type="button" onClick={() => file.current?.click()}>
            <DSvgImagePlus size={18} />
            Upload Image
          </button>
          {image && (
            <button type="button" onClick={() => { onImage(""); setOpen(false); }}>
              <DSvgTrash01 size={18} />
              Remove Image
            </button>
          )}
        </div>
      )}
      <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/gif,image/webp" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
    </div>
  );
}

function Activity({ events, creating, who }: { events: CatalogActivity[]; creating?: string; who: string }) {
  const rows = creating ? [{ by: who, at: new Date().toISOString(), text: creating }] : [...events].reverse();
  return (
    <div className="kcp-panel-card">
      <h3>Activity Log</h3>
      {rows.map((e, i) => (
        <div key={i} className="kcp-act">
          <span className="kcat-avatar" style={{ background: avatarColor(e.by) }}>
            {initial(e.by)}
          </span>
          <div>
            <div>
              <b>{e.by}</b> <small>{creating ? "Just now" : ago(e.at)}</small>
            </div>
            <div>{e.text}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Insights({ who, sales, insight }: { who: string; sales: CatalogSale[]; insight: string }) {
  return (
    <>
      {insight !== "-" && (
        <div className="kcp-panel-card">
          <h3>Insights</h3>
          <div className="kcp-none">{insight || "No insights found."}</div>
        </div>
      )}
      <div className="kcp-panel-card">
        <h3>Source</h3>
        <div className="kcp-source">
          <span className="kcat-avatar" style={{ background: avatarColor(who) }}>
            {initial(who)}
          </span>
          <b>{who || "Kira"}</b>
        </div>
      </div>
      <div className="kcp-panel-card">
        <h3>Latest Transactions</h3>
        {sales.length ? (
          sales.map((s, i) => (
            <div key={i} className="kcp-sale">
              <span>{shortDate(s.date)}</span>
              <span>{s.customer}</span>
              <b>{money(s.amount)}</b>
            </div>
          ))
        ) : (
          <div className="kcp-none">No transactions found.</div>
        )}
      </div>
    </>
  );
}

/** Kira' Attachments card (Comments tab): "Browse or Drag & Drop" one file at a time; the files sit above it. */
function Attachments({
  kind,
  id,
  files,
  onFiles,
  onError,
}: {
  kind: "item" | "discount";
  id: number;
  files: CatalogAttachment[];
  onFiles: (f: CatalogAttachment[]) => void;
  onError: (m: string) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const add = async (list: FileList | null) => {
    const picked = Array.from(list || []);
    if (!picked.length || busy) return;
    setBusy(true);
    try {
      for (const f of picked) {
        const b64 = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onerror = () => reject(new Error(`Couldn't read ${f.name}.`));
          r.onload = () => {
            const text = String(r.result || "");
            resolve(text.slice(text.indexOf(",") + 1));
          };
          r.readAsDataURL(f);
        });
        onFiles(await attachCatalogFile(kind, id, f.name, b64));
      }
    } catch (e: any) {
      onError(e?.message || "Couldn't attach the file.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (doc: CatalogAttachment) => {
    try {
      onFiles(await removeCatalogFile(kind, id, doc.id));
    } catch (e: any) {
      onError(e?.message || "Couldn't remove the file.");
    }
  };
  const size = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="kcp-panel-card kcp-attach">
      <h3>Attachments</h3>
      <div
        className="kcp-attach-zone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          add(e.dataTransfer.files);
        }}
      >
        {files.map((f) => (
          <div key={f.id} className="kcp-attach-file">
            <DSvgFile02 size={18} />
            <a href={`/api/vault/${f.id}/file`} download={f.filename} title={f.filename}>
              {f.filename}
            </a>
            <small>{size(f.size)}</small>
            <button type="button" aria-label={`Remove ${f.filename}`} onClick={() => remove(f)}>
              <DSvgXClose size={16} />
            </button>
          </div>
        ))}
        <div
          className={`kcp-attach-drop ${busy ? "busy" : ""}`}
          role="button"
          tabIndex={0}
          aria-label="Browse or drag and drop a file"
          onClick={() => input.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              input.current?.click();
            }
          }}
        >
          <span className="kcp-attach-ic">
            <DSvgFilePlus02 size={24} />
          </span>
          <span className="kcp-attach-text">
            <span className="kcp-attach-browse">Browse</span> or Drag &amp; Drop
          </span>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
    </div>
  );
}

type PanelThread = { kind: "product" | "discount"; objectId: string; objectName: string; link: string };
type PanelFiles = { kind: "item" | "discount"; id: number; list: CatalogAttachment[]; onChange: (f: CatalogAttachment[]) => void };

function SidePanel({
  creating,
  who,
  events,
  sales,
  insight,
  thread,
  files,
  onError,
}: {
  creating: string;
  who: string;
  events: CatalogActivity[];
  sales: CatalogSale[];
  insight: string;
  thread: PanelThread | null;
  files: PanelFiles | null;
  onError: (m: string) => void;
}) {
  const [tab, setTab] = useState<"comments" | "insights" | "activity">(creating ? "activity" : "insights");
  return (
    <aside className="kcp-panel">
      <div className="kcp-panel-head">
        {creating ? (
          <button type="button" className="kcp-tab on wide" aria-label="Activity">
            <DSvgClock size={24} />
            Activity
          </button>
        ) : (
          <>
            <button type="button" aria-label="Comments" className={`kcp-tab ${tab === "comments" ? "on" : ""}`} onClick={() => setTab("comments")}>
              <DSvgMessageSquare02 size={24} />
            </button>
            <button type="button" aria-label="Insights" className={`kcp-tab ${tab === "insights" ? "on" : ""}`} onClick={() => setTab("insights")}>
              <DSvgLightbulb05 size={24} />
            </button>
            <button type="button" aria-label="Activity" className={`kcp-tab ${tab === "activity" ? "on" : ""}`} onClick={() => setTab("activity")}>
              <DSvgClock size={24} />
            </button>
          </>
        )}
      </div>
      <div className="kcp-panel-body">
        {creating || tab === "activity" ? (
          <Activity events={events} creating={creating || undefined} who={who} />
        ) : tab === "insights" ? (
          <Insights who={who} sales={sales} insight={insight} />
        ) : (
          <>
            {files && <Attachments kind={files.kind} id={files.id} files={files.list} onFiles={files.onChange} onError={onError} />}
            {thread && (
              <div className="kcp-panel-card kcp-threads">
                <ThreadPanel kind={thread.kind} objectId={thread.objectId} objectName={thread.objectName} link={thread.link} onError={onError} />
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** Kira' detail loader: its logo fades in after 250ms (0.3s) and pulses (1.4s) until the record is there. Kira's
 * records arrive at once, so an opened record holds the loader as long as Kira' did when measured (about 0.9s). */
const LOADER_MIN_MS = 900;
function useHeldLoad(loaded: boolean, target: "new" | number): boolean {
  const [held, setHeld] = useState(target !== "new");
  useEffect(() => {
    if (target === "new") {
      setHeld(false);
      return;
    }
    setHeld(true);
    const t = window.setTimeout(() => setHeld(false), LOADER_MIN_MS);
    return () => window.clearTimeout(t);
  }, [target]);
  return target !== "new" && (held || !loaded);
}

function DetailLoader() {
  return (
    <div className="kcp-loader" role="status" aria-label="Loading">
      <span className="kira-boot-reveal">
        <span className="kira-boot-mark">
          <KiraMark size={60} color="#32497f" />
        </span>
      </span>
    </div>
  );
}

// ------------------------------------------------------------------ Item page
export function CatalogItemPage({
  target,
  accounts,
  userName,
  onBack,
  onHome,
  onOpen,
  onChanged,
  onError,
}: {
  target: "new" | number;
  accounts: any[];
  userName: string;
  onBack: () => void;
  onHome: () => void;
  onOpen: (id: number) => void;
  onChanged: (m: string) => void;
  onError: (m: string) => void;
}) {
  const isNew = target === "new";
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [files, setFiles] = useState<CatalogAttachment[]>([]);
  const loading = useHeldLoad(item !== null, target);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [groups, setGroups] = useState<CatalogGroup[]>([]);
  const [depts, setDepts] = useState<Dim[]>([]);
  const [locs, setLocs] = useState<Dim[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [groupMenu, setGroupMenu] = useState(false);
  const [newGroup, setNewGroup] = useState(false);
  const groupRef = useRef<HTMLDivElement | null>(null);

  const revenue = accounts.filter((a) => a.type === "revenue" && a.active !== false);
  const expense = accounts.filter((a) => (a.type === "expense" || a.subtype === "inventory") && a.active !== false);
  const defaultIncome = String(revenue[0]?.id ?? "");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupId, setGroupId] = useState<number | null>(null);
  const [image, setImage] = useState("");
  const [active, setActive] = useState(true);
  const [purchases, setPurchases] = useState(false);
  const [variantsMode, setVariantsMode] = useState(false);
  const [variants, setVariants] = useState<VariantForm[]>([blankVariant(defaultIncome)]);

  const hydrate = (it: CatalogItem) => {
    setItem(it);
    setFiles(it.attachments || []);
    setName(it.name);
    setDescription(it.description);
    setGroupId(it.group_id);
    setImage(it.image);
    setActive(it.active);
    setPurchases(it.purchases);
    setVariantsMode(it.variants_mode);
    setVariants(
      (it.variants.length ? it.variants : [blankVariant() as any]).map((v: any) => ({
        name: v.name || "",
        sku: v.sku || "",
        sell_price: v.sell_price ? String(v.sell_price) : "",
        buy_price: v.buy_price ? String(v.buy_price) : "",
        income_account_id: v.income_account_id ? String(v.income_account_id) : "",
        sell_department_id: v.sell_department_id ? String(v.sell_department_id) : "",
        sell_location_id: v.sell_location_id ? String(v.sell_location_id) : "",
        expense_account_id: v.expense_account_id ? String(v.expense_account_id) : "",
        buy_department_id: v.buy_department_id ? String(v.buy_department_id) : "",
        buy_location_id: v.buy_location_id ? String(v.buy_location_id) : "",
      }))
    );
  };

  useEffect(() => {
    listCatalogGroups().then(setGroups).catch(() => setGroups([]));
    listDimensions("department").then((d: any[]) => setDepts(d || [])).catch(() => setDepts([]));
    listDimensions("location").then((d: any[]) => setLocs(d || [])).catch(() => setLocs([]));
  }, []);
  useEffect(() => {
    setError("");
    if (isNew) {
      setItem(null);
      setName("");
      setDescription("");
      setGroupId(null);
      setImage("");
      setActive(true);
      setPurchases(false);
      setVariantsMode(false);
      setVariants([blankVariant(defaultIncome)]);
      return;
    }
    setMode("view");
    getCatalogItem(target as number).then(hydrate).catch((e) => onError(e?.message || "Could not load the item."));
  }, [target, defaultIncome]);
  useEffect(() => {
    const down = (e: MouseEvent) => groupRef.current && !groupRef.current.contains(e.target as Node) && setGroupMenu(false);
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, []);

  const editing = isNew || mode === "edit";
  const setV = (i: number, k: keyof VariantForm, v: string) => setVariants((vs) => vs.map((row, j) => (j === i ? { ...row, [k]: v } : row)));

  const save = async (andView: boolean) => {
    setBusy(true);
    setError("");
    try {
      const saved = await saveCatalogItem(
        {
          name,
          description,
          group_id: groupId,
          image,
          active,
          purchases,
          variants_mode: variantsMode,
          variants: (variantsMode ? variants : variants.slice(0, 1)).map((v) => ({
            name: v.name,
            sku: v.sku,
            sell_price: Number(v.sell_price || 0),
            buy_price: Number(v.buy_price || 0),
            income_account_id: num(v.income_account_id),
            sell_department_id: num(v.sell_department_id),
            sell_location_id: num(v.sell_location_id),
            expense_account_id: num(v.expense_account_id),
            buy_department_id: num(v.buy_department_id),
            buy_location_id: num(v.buy_location_id),
          })),
        },
        isNew ? null : (target as number)
      );
      onChanged(isNew ? `Created ${saved.name}` : `Saved ${saved.name}`);
      if (andView) {
        if (isNew) onOpen(saved.id);
        else {
          hydrate(saved);
          setMode("view");
        }
      } else onBack();
    } catch (e: any) {
      setError(e?.message || "Could not save the item.");
    } finally {
      setBusy(false);
    }
  };

  const group = groups.find((g) => g.id === groupId) || null;
  const GIcon = group ? groupIcon(group.icon) : DSvgSlashCircle01;
  const first = variants[0];
  const accName = (id: string) => accounts.find((a) => String(a.id) === id)?.name || "";
  const dimName = (list: Dim[], id: string) => list.find((d) => String(d.id) === id)?.name || "";
  const tone = item && !item.active && !editing ? "#8492b2" : "#7080a5";

  const sellFields = (v: VariantForm, i: number, compact = false) => (
    <div className={compact ? "kcp-grid3" : "kcp-grid2"}>
      {!compact && (
        <label className="kcp-field">
          <span>Sell Price</span>
          <input className="num" inputMode="decimal" placeholder="RM 0.00" value={v.sell_price} onChange={(e) => setV(i, "sell_price", e.target.value.replace(/[^0-9.]/g, ""))} />
        </label>
      )}
      <div className="kcp-field">
        <span>Income Category</span>
        <SelectBox label="Income Category" value={v.income_account_id} onChange={(x) => setV(i, "income_account_id", x)} options={revenue} icon={<DSvgTag01 size={16} />} />
      </div>
      <div className="kcp-field">
        <span>Default Department</span>
        <SelectBox label="Default Department" value={v.sell_department_id} onChange={(x) => setV(i, "sell_department_id", x)} options={depts} icon={<DSvgBuilding02 size={16} />} />
      </div>
      <div className="kcp-field">
        <span>Default Location</span>
        <SelectBox label="Default Location" value={v.sell_location_id} onChange={(x) => setV(i, "sell_location_id", x)} options={locs} icon={<DSvgMarkerPin02 size={16} />} />
      </div>
    </div>
  );
  const buyFields = (v: VariantForm, i: number, compact = false) => (
    <div className={compact ? "kcp-grid3" : "kcp-grid2"}>
      {!compact && (
        <label className="kcp-field">
          <span>Buy Price</span>
          <input className="num" inputMode="decimal" placeholder="RM 0.00" value={v.buy_price} onChange={(e) => setV(i, "buy_price", e.target.value.replace(/[^0-9.]/g, ""))} />
        </label>
      )}
      <div className="kcp-field">
        <span>Expense Category</span>
        <SelectBox label="Expense Category" value={v.expense_account_id} onChange={(x) => setV(i, "expense_account_id", x)} options={expense} />
      </div>
      <div className="kcp-field">
        <span>Default Department</span>
        <SelectBox label="Purchase Default Department" value={v.buy_department_id} onChange={(x) => setV(i, "buy_department_id", x)} options={depts} icon={<DSvgBuilding02 size={16} />} />
      </div>
      <div className="kcp-field">
        <span>Default Location</span>
        <SelectBox label="Purchase Default Location" value={v.buy_location_id} onChange={(x) => setV(i, "buy_location_id", x)} options={locs} icon={<DSvgMarkerPin02 size={16} />} />
      </div>
    </div>
  );

  return (
    <div className={`kcp-page ${editing ? "editing" : ""}`}>
      <TopBar
        backLabel="Back to Products & Services"
        onBack={onBack}
        onHome={onHome}
        mode={isNew ? "create" : mode}
        onMode={(m) => {
          if (m === "view" && item) hydrate(item);
          setMode(m);
        }}
        editing={editing}
        busy={busy}
        onCancel={() => (isNew ? onBack() : (item && hydrate(item), setMode("view")))}
        onSave={save}
      />
      {loading && !editing ? (
        <DetailLoader />
      ) : (
      <div className="kcp-grid">
        <main className="kcp-main">
          {editing ? (
            <div className="kcp-sheet" style={{ ["--kcp-head" as any]: "#7080a5" }}>
              <div className="kcp-sheet-head">
                <DSvgPackage size={20} />
                {isNew ? "Create Item" : "Edit Item"}
              </div>
              {error && <div className="kcat-error">{error}</div>}
              <section className="kcp-card">
                <div className="kcp-card-head">
                  <b>{isNew ? "Item Details" : item?.name}</b>
                  <span className={`kcp-state ${active ? "on" : ""}`}>{active ? "ACTIVE" : "INACTIVE"}</span>
                  <Toggle on={active} onChange={setActive} label="Active status" />
                </div>
                <div className="kcp-details">
                  <ImageTile image={image} onImage={setImage} editing Icon={DSvgPackage} tone="#7080a5" />
                  <div className="kcp-details-fields">
                    <label className="kcp-field">
                      <span>Name</span>
                      <input autoFocus placeholder="Enter item name" value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                    <div className="kcp-field" ref={groupRef}>
                      <span>Grouping</span>
                      <button type="button" className="kcp-group-btn" onClick={() => setGroupMenu((o) => !o)}>
                        <span className="kcp-group-ic" style={{ background: group?.color || "#6c7fa6" }}>
                          <GIcon size={16} />
                        </span>
                        {group ? group.name : "No Group"}
                        <DSvgChevronDown size={16} />
                      </button>
                      {groupMenu && (
                        <div role="menu" className="kcat-menu wide">
                          <button type="button" role="menuitem" onClick={() => { setGroupId(null); setGroupMenu(false); }}>
                            <DSvgSlashCircle01 size={18} />
                            No Group
                          </button>
                          {groups.map((g) => {
                            const I = groupIcon(g.icon);
                            return (
                              <button key={g.id} type="button" role="menuitem" onClick={() => { setGroupId(g.id); setGroupMenu(false); }}>
                                <I size={18} />
                                {g.name}
                              </button>
                            );
                          })}
                          <button type="button" role="menuitem" onClick={() => { setGroupMenu(false); setNewGroup(true); }}>
                            <DSvgLayersThree01 size={18} />
                            Add Group
                          </button>
                        </div>
                      )}
                    </div>
                    <label className="kcp-field span2">
                      <span>Description</span>
                      <input placeholder="Enter a description…" value={description} onChange={(e) => setDescription(e.target.value)} />
                    </label>
                  </div>
                </div>
              </section>

              <section className="kcp-card kcp-purchase">
                <Toggle on={purchases} onChange={setPurchases} label="I purchase this" tone="blue" />
                <b>I purchase this</b>
              </section>

              <section className="kcp-card">
                <div className="kcp-seg" role="radiogroup" aria-label="Item type">
                  <button type="button" role="radio" aria-checked={!variantsMode} className={!variantsMode ? "on" : ""} onClick={() => setVariantsMode(false)}>
                    Basic
                  </button>
                  <button type="button" role="radio" aria-checked={variantsMode} className={variantsMode ? "on" : ""} onClick={() => setVariantsMode(true)}>
                    Use Variants
                  </button>
                </div>
                {!variantsMode ? (
                  <>
                    <label className="kcp-field">
                      <span>SKU</span>
                      <input placeholder="SKU" value={first.sku} onChange={(e) => setV(0, "sku", e.target.value)} />
                    </label>
                    <h4>I sell this</h4>
                    {sellFields(first, 0)}
                    {purchases && (
                      <>
                        <h4>I purchase this</h4>
                        {buyFields(first, 0)}
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {variants.map((v, i) => (
                      <div key={i} className="kcp-variant">
                        <span className="kcp-vnum">{i + 1}</span>
                        <div className="kcp-variant-body">
                          <div className="kcp-vrow">
                            <label className="kcp-field">
                              <span>Variant Name</span>
                              <input placeholder="Name" value={v.name} onChange={(e) => setV(i, "name", e.target.value)} />
                            </label>
                            <label className="kcp-field">
                              <span>SKU</span>
                              <input placeholder="SKU" value={v.sku} onChange={(e) => setV(i, "sku", e.target.value)} />
                            </label>
                            {purchases && (
                              <label className="kcp-field">
                                <span>Purchase Price</span>
                                <input className="num" inputMode="decimal" placeholder="RM 0.00" value={v.buy_price} onChange={(e) => setV(i, "buy_price", e.target.value.replace(/[^0-9.]/g, ""))} />
                              </label>
                            )}
                            <label className="kcp-field">
                              <span>Sell Price</span>
                              <input className="num" inputMode="decimal" placeholder="RM 0.00" value={v.sell_price} onChange={(e) => setV(i, "sell_price", e.target.value.replace(/[^0-9.]/g, ""))} />
                            </label>
                          </div>
                          <h5>Sale Defaults</h5>
                          {sellFields(v, i, true)}
                          {purchases && (
                            <>
                              <h5>Purchase Defaults</h5>
                              {buyFields(v, i, true)}
                            </>
                          )}
                        </div>
                        {variants.length > 1 && (
                          <button type="button" aria-label="Remove variant" className="kcp-vremove" onClick={() => setVariants((vs) => vs.filter((_, j) => j !== i))}>
                            <DSvgTrash01 size={16} />
                          </button>
                        )}
                      </div>
                    ))}
                    <button type="button" className="kcp-add" onClick={() => setVariants((vs) => [...vs, blankVariant(defaultIncome)])}>
                      <DSvgPlus size={14} />
                      Add Variant
                    </button>
                  </>
                )}
              </section>
            </div>
          ) : item ? (
            <div className="kcp-sheet view" style={{ ["--kcp-head" as any]: tone }}>
              <div className="kcp-hero">
                <span className="kcp-hero-tile">{item.image ? <img src={item.image} alt="" /> : <DSvgPackage size={40} />}</span>
                <div>
                  <h1>{item.name}</h1>
                  <div className="kcp-hero-sub">SKU# {item.sku || "-"}</div>
                  <span className="kcp-hero-group">
                    <DSvgPackage size={12} />
                    {item.group_name || "Ungrouped"}
                  </span>
                </div>
                <span className={`kcp-hero-state ${item.active ? "on" : ""}`}>
                  <i />
                  {item.active ? "Active" : "Inactive"}
                </span>
              </div>
              {(item.variants_mode ? item.variants : item.variants.slice(0, 1)).map((v, i) => (
                <section key={i} className="kcp-card kcp-viewcard">
                  <div className="kcp-viewcard-head">
                    <b>{item.variants_mode ? v.name : "I sell this"}</b>
                    <b>{money(v.sell_price)}</b>
                  </div>
                  <div className="kcp-viewgrid">
                    <div>
                      <span>Income Category</span>
                      <div className="kcp-val">
                        <DSvgSale03 size={16} />
                        {v.income_account_name || "None"}
                      </div>
                    </div>
                    <div>
                      <span>Department</span>
                      <div className="kcp-val">
                        <DSvgBuilding02 size={16} />
                        {v.sell_department_name || "None"}
                      </div>
                    </div>
                    <div>
                      <span>Location</span>
                      <div className="kcp-val">
                        <DSvgMarkerPin02 size={16} />
                        {v.sell_location_name || "None"}
                      </div>
                    </div>
                  </div>
                  {item.purchases && (
                    <>
                      <div className="kcp-viewcard-head sub">
                        <b>I purchase this</b>
                        <b>{money(v.buy_price)}</b>
                      </div>
                      <div className="kcp-viewgrid">
                        <div>
                          <span>Expense Category</span>
                          <div className="kcp-val">{v.expense_account_name || "None"}</div>
                        </div>
                        <div>
                          <span>Department</span>
                          <div className="kcp-val">
                            <DSvgBuilding02 size={16} />
                            {v.buy_department_name || "None"}
                          </div>
                        </div>
                        <div>
                          <span>Location</span>
                          <div className="kcp-val">
                            <DSvgMarkerPin02 size={16} />
                            {v.buy_location_name || "None"}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              ))}
            </div>
          ) : (
            <div className="kcp-sheet view loading" />
          )}
        </main>
        <SidePanel
          creating={isNew ? "Creating item" : ""}
          who={isNew ? userName : item?.created_by || ""}
          events={item?.activity || []}
          sales={item?.latest_transactions || []}
          insight={item && item.sales_count ? `Sold on ${item.sales_count} invoice${item.sales_count === 1 ? "" : "s"} for ${money(item.revenue)} in total.` : ""}
          thread={item ? { kind: "product", objectId: String(item.id), objectName: item.name, link: `/@${WORKSPACE_SLUG}/products-services/${item.id}` } : null}
          files={item ? { kind: "item", id: item.id, list: files, onChange: setFiles } : null}
          onError={onError}
        />
      </div>
      )}
      <NewGroupModal
        open={newGroup}
        onClose={() => setNewGroup(false)}
        onCreated={(g) => {
          setNewGroup(false);
          setGroups((gs) => [...gs, g].sort((a, b) => a.name.localeCompare(b.name)));
          setGroupId(g.id);
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Discount page
export function DiscountPage({
  target,
  accounts,
  userName,
  onBack,
  onHome,
  onOpen,
  onChanged,
  onError,
}: {
  target: "new" | number;
  accounts: any[];
  userName: string;
  onBack: () => void;
  onHome: () => void;
  onOpen: (id: number) => void;
  onChanged: (m: string) => void;
  onError: (m: string) => void;
}) {
  const isNew = target === "new";
  const [disc, setDisc] = useState<CatalogDiscount | null>(null);
  const [files, setFiles] = useState<CatalogAttachment[]>([]);
  const loading = useHeldLoad(disc !== null, target);
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revenue = accounts.filter((a) => (a.type === "revenue" || a.type === "expense") && a.active !== false);
  const defaultCat = String((revenue.find((a) => /discount|refund/i.test(a.name)) || revenue.find((a) => a.type === "revenue"))?.id ?? "");

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<"percentage" | "fixed">("percentage");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState(defaultCat);
  const [image, setImage] = useState("");
  const [active, setActive] = useState(true);

  const hydrate = (d: CatalogDiscount) => {
    setDisc(d);
    setFiles(d.attachments || []);
    setName(d.name);
    setDescription(d.description);
    setKind(d.kind);
    setAmount(String(d.kind === "percentage" ? d.percent : d.amount));
    setCategoryId(d.category_id ? String(d.category_id) : "");
    setImage(d.image);
    setActive(d.active);
  };
  useEffect(() => {
    setError("");
    if (isNew) {
      setDisc(null);
      setName("");
      setDescription("");
      setKind("percentage");
      setAmount("");
      setCategoryId(defaultCat);
      setImage("");
      setActive(true);
      return;
    }
    setMode("view");
    getDiscount(target as number).then(hydrate).catch((e) => onError(e?.message || "Could not load the discount."));
  }, [target, defaultCat]);

  const editing = isNew || mode === "edit";
  const save = async (andView: boolean) => {
    setBusy(true);
    setError("");
    try {
      const saved = await saveDiscount(
        {
          name,
          description,
          kind,
          percent: kind === "percentage" ? Number(amount || 0) : 0,
          amount: kind === "fixed" ? Number(amount || 0) : 0,
          category_id: categoryId ? Number(categoryId) : null,
          image,
          active,
        },
        isNew ? null : (target as number)
      );
      onChanged(isNew ? `Created ${saved.name}` : `Saved ${saved.name}`);
      if (andView) {
        if (isNew) onOpen(saved.id);
        else {
          hydrate(saved);
          setMode("view");
        }
      } else onBack();
    } catch (e: any) {
      setError(e?.message || "Could not save the discount.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`kcp-page ${editing ? "editing" : ""}`}>
      <TopBar
        backLabel="Back to Discounts"
        onBack={onBack}
        onHome={onHome}
        mode={isNew ? "create" : mode}
        onMode={(m) => {
          if (m === "view" && disc) hydrate(disc);
          setMode(m);
        }}
        editing={editing}
        busy={busy}
        onCancel={() => (isNew ? onBack() : (disc && hydrate(disc), setMode("view")))}
        onSave={save}
      />
      {loading && !editing ? (
        <DetailLoader />
      ) : (
      <div className="kcp-grid">
        <main className="kcp-main">
          {editing ? (
            <div className="kcp-sheet">
              <div className="kcp-sheet-head">
                <DSvgTagDollar size={20} />
                {isNew ? "Create Discount" : "Edit Discount"}
              </div>
              {error && <div className="kcat-error">{error}</div>}
              <section className="kcp-card">
                <div className="kcp-card-head">
                  <b>{isNew ? "Discount Details" : disc?.name}</b>
                  <span className={`kcp-state ${active ? "on" : ""}`}>{active ? "ACTIVE" : "INACTIVE"}</span>
                  <Toggle on={active} onChange={setActive} label="Active status" />
                </div>
                <div className="kcp-details">
                  <ImageTile image={image} onImage={setImage} editing Icon={DSvgTagDollar} tone="#7080a5" />
                  <div className="kcp-details-fields disc">
                    <label className="kcp-field">
                      <span>Name</span>
                      <input autoFocus placeholder="Enter discount name" value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                    <div className="kcp-field">
                      <span>Amount</span>
                      <div className="kcp-amount">
                        <input
                          className="num"
                          inputMode="decimal"
                          aria-label="Amount"
                          placeholder={kind === "percentage" ? "0%" : "RM 0.00"}
                          value={amount}
                          onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
                        />
                        <div className="kcp-kind" role="radiogroup" aria-label="Discount type">
                          <button type="button" role="radio" aria-checked={kind === "percentage"} aria-label="Percentage" className={kind === "percentage" ? "on" : ""} onClick={() => setKind("percentage")}>
                            <DSvgPercent02 size={16} />
                          </button>
                          <button type="button" role="radio" aria-checked={kind === "fixed"} aria-label="Fixed amount (MYR)" className={kind === "fixed" ? "on" : ""} onClick={() => setKind("fixed")}>
                            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "-0.02em" }}>RM</span>
                          </button>
                        </div>
                      </div>
                    </div>
                    <label className="kcp-field">
                      <span>Description</span>
                      <input placeholder="Enter a description…" value={description} onChange={(e) => setDescription(e.target.value)} />
                    </label>
                    <div className="kcp-field">
                      <span>Sales &amp; Discount Category</span>
                      <SelectBox label="Sales & Discount Category" value={categoryId} onChange={setCategoryId} options={revenue} icon={<DSvgSale03 size={16} />} placeholder="Choose a category" />
                    </div>
                  </div>
                </div>
              </section>
            </div>
          ) : disc ? (
            <div className="kcp-sheet view" style={{ ["--kcp-head" as any]: disc.active ? "#7080a5" : "#8492b2" }}>
              <div className="kcp-hero">
                <span className="kcp-hero-tile">{disc.image ? <img src={disc.image} alt="" /> : <DSvgTagDollar size={40} />}</span>
                <div>
                  <h1>{disc.name}</h1>
                  {disc.description && <div className="kcp-hero-sub">{disc.description}</div>}
                </div>
                <span className={`kcp-hero-state ${disc.active ? "on" : ""}`}>
                  <i />
                  {disc.active ? "Active" : "Inactive"}
                </span>
              </div>
              <section className="kcp-card kcp-viewcard">
                <div className="kcp-viewcard-head">
                  <b>Discount Details</b>
                </div>
                <div className="kcp-viewgrid two">
                  <div>
                    <span>Sales &amp; Discount Category</span>
                    <div className="kcp-val">
                      <DSvgSale03 size={16} />
                      {disc.category_name || "None"}
                    </div>
                  </div>
                  <b className="kcp-rate">{disc.kind === "percentage" ? `-${disc.percent}%` : money(-disc.amount)}</b>
                </div>
              </section>
            </div>
          ) : (
            <div className="kcp-sheet view loading" />
          )}
        </main>
        <SidePanel
          creating={isNew ? "Creating discount" : ""}
          who={isNew ? userName : disc?.created_by || ""}
          events={disc?.activity || []}
          sales={disc?.latest_transactions || []}
          insight="-"
          thread={disc ? { kind: "discount", objectId: String(disc.id), objectName: disc.name, link: `/@${WORKSPACE_SLUG}/discounts/${disc.id}` } : null}
          files={disc ? { kind: "discount", id: disc.id, list: files, onChange: setFiles } : null}
          onError={onError}
        />
      </div>
      )}
    </div>
  );
}
