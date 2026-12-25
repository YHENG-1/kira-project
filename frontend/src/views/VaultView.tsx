import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, FileCheck, FileSpreadsheet, FileText, FolderLock, Image, LayoutGrid, Link2, List, Search, Trash2, Upload } from "lucide-react";
import { ApiError } from "../api";
import { fileBase64, longMonth } from "../components/ReconcileDialogs";
import { ReconcileTarget } from "../routing";
import "../reconciliations.css";
import { listBills, listTransactions } from "../graphql/books";
import { assignVaultAccount, deleteVaultFile, linkVaultDocument, listVault, updateVaultDocument, uploadToVault } from "../graphql/statements";
import { LIVE_CHANGE_EVENT } from "../graphql/live";
import { AlertModal, KiraButton, KiraCheckbox, ToggleButtons } from "../components/KiraUI";
import { SkeletonListRows } from "../components/Skeleton";

const sizeText = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

const uploadedOn = (iso: string | null) =>
  iso ? new Date(`${iso}Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

export const VaultView: React.FC<{
  accounts: any[];
  onOpenReconciliation: (target: ReconcileTarget) => void;
  onChanged: (msg?: string) => void;
  onError: (msg: string) => void;
}> = ({ accounts, onOpenReconciliation, onChanged, onError }) => {
  const [docs, setDocs] = useState<any[] | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [filterKind, setFilterKind] = useState<"all" | "documents" | "statements" | "attached" | "unattached">("all");
  const [sortBy, setSortBy] = useState<"newest" | "name" | "size">("newest");
  const [inspecting, setInspecting] = useState<any | null>(null);
  const [editFilename, setEditFilename] = useState("");
  const [editNote, setEditNote] = useState("");
  const [linkTxnId, setLinkTxnId] = useState<string>("");
  const [linkBillId, setLinkBillId] = useState<string>("");
  const [txOptions, setTxOptions] = useState<any[]>([]);
  const [billOptions, setBillOptions] = useState<any[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<any>(null);
  const input = useRef<HTMLInputElement>(null);
  const bankAccounts = accounts.filter((a) => a.subtype === "bank" || a.subtype === "credit_card");

  const visibleDocs = useMemo(() => {
    if (!docs) return null;
    const q = search.trim().toLowerCase();
    const filtered = docs.filter((d) => {
      if (filterKind === "statements" && d.kind !== "statement") return false;
      if (filterKind === "documents" && d.kind === "statement") return false;
      if (filterKind === "attached" && !d.transaction_id && !d.bill_id) return false;
      if (filterKind === "unattached" && (d.transaction_id || d.bill_id || d.status === "matched")) return false;
      if (startDate || endDate) {
        const day = String(d.uploaded_at || "").slice(0, 10);
        if (!day) return false;
        if (startDate && day < startDate) return false;
        if (endDate && day > endDate) return false;
      }
      if (!q) return true;
      return `${d.filename} ${d.note || ""} ${d.transaction_description || ""} ${d.bill_number || ""} ${d.account?.name || ""}`
        .toLowerCase()
        .includes(q);
    });
    return [...filtered].sort((a, b) => {
      if (sortBy === "name") return (a.filename || "").localeCompare(b.filename || "");
      if (sortBy === "size") return (b.size || 0) - (a.size || 0);
      return (b.id || 0) - (a.id || 0);
    });
  }, [docs, search, startDate, endDate, filterKind, sortBy]);

  async function openInspector(doc: any) {
    setInspecting(doc);
    setEditFilename(doc.filename || "");
    setEditNote(doc.note || "");
    setLinkTxnId(doc.transaction_id ? String(doc.transaction_id) : "");
    setLinkBillId(doc.bill_id ? String(doc.bill_id) : "");
    try {
      const [txnPage, bills] = await Promise.all([listTransactions("limit=100"), listBills()]);
      setTxOptions(txnPage?.items || []);
      setBillOptions(bills || []);
    } catch {
      // ignore helper load failures
    }
  }

  async function saveInspector(e: React.FormEvent) {
    e.preventDefault();
    if (!inspecting) return;
    setBusy(true);
    try {
      let updated = await updateVaultDocument(inspecting.id, {
        filename: editFilename,
        note: editNote,
      });
      const nextTxn = linkTxnId ? Number(linkTxnId) : null;
      const nextBill = linkBillId ? Number(linkBillId) : null;
      if (nextTxn !== (inspecting.transaction_id ?? null) || nextBill !== (inspecting.bill_id ?? null)) {
        updated = await linkVaultDocument(inspecting.id, {
          transaction_id: nextTxn,
          bill_id: nextBill,
          unlink_transaction: inspecting.transaction_id != null && nextTxn === null,
          unlink_bill: inspecting.bill_id != null && nextBill === null,
        });
      }
      setInspecting(null);
      await load();
      onChanged(`Updated ${updated.filename}`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Couldn't update Vault document.");
    } finally {
      setBusy(false);
    }
  }

  const toggleDoc = (id: number) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const fileIcon = (name: string) => {
    const ext = name.split(".").pop()?.toLowerCase() || "";
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) return <Image size={28} strokeWidth={1.5} className="text-[#5b85e4]" />;
    if (["csv", "xlsx"].includes(ext)) return <FileSpreadsheet size={28} strokeWidth={1.5} className="text-[#00a69c]" />;
    return <FileText size={28} strokeWidth={1.5} className="text-[#7080a5]" />;
  };

  const load = () => listVault().then(setDocs);
  // A teammate, or another tab, added or removed a document.
  useEffect(() => {
    const reload = () => load().catch(() => undefined);
    window.addEventListener(LIVE_CHANGE_EVENT, reload);
    return () => window.removeEventListener(LIVE_CHANGE_EVENT, reload);
  }, []);

  useEffect(() => {
    load().catch((e) => onError(e instanceof ApiError ? e.message : "Couldn't load vault documents."));
  }, []);

  async function uploadFiles(files: File[]) {
    setBusy(true);
    for (const file of files) {
      try {
        const doc = await uploadToVault({ filename: file.name, file_base64: await fileBase64(file) });
        await load();
        onChanged(
          doc.status === "matched"
            ? `Reconciliation complete for ${file.name} (${doc.account.name})`
            : `Saved ${file.name} to the Vault`
        );
      } catch (e) {
        onError(e instanceof ApiError ? e.message : `${file.name} couldn't be uploaded.`);
      }
    }
    setBusy(false);
  }

  async function assign(doc: any, accountId: number) {
    setBusy(true);
    try {
      const next = await assignVaultAccount(doc.id, accountId);
      await load();
      if (next.status === "matched") onChanged(`Reconciliation complete for ${doc.filename} (${next.account.name})`);
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteVaultFile(deleting.id);
      setDeleting(null);
      await load();
      onChanged("Document deleted");
    } catch (e) {
      onError(e instanceof ApiError ? e.message : "Couldn't delete document.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={`vlt-shell rounded-xl bg-white border overflow-hidden shadow-2xs ${dragging ? "border-[#5b85e4]" : "border-[#E4EBF2]"}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const files = [...e.dataTransfer.files];
        if (files.length) uploadFiles(files);
      }}
    >
      {dragging && (
        <div className="vlt-drop-overlay" aria-hidden="true">
          <div className="vlt-drop-card">
            <Upload size={26} strokeWidth={1.7} />
            <b>Drop files to upload to Kira Vault</b>
            <span>Statements will automatically match and reconcile</span>
          </div>
        </div>
      )}
      <AlertModal
        open={!!deleting}
        title="Delete Document"
        icon={<Trash2 size={18} strokeWidth={1.8} className="text-[#da576e]" />}
        confirmLabel="Delete"
        confirmVariant="error"
        loading={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={remove}
      >
        <div className="text-sm font-bold text-[#223358] break-all">{deleting?.filename}</div>
        <p className="mt-2 text-xs text-[#5b6d99]">
          This removes the file from the Vault for good. A reconciliation already drafted from it stays.
        </p>
      </AlertModal>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".csv,.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.txt"
        onChange={(e) => {
          const files = [...(e.target.files || [])];
          e.target.value = "";
          if (files.length) uploadFiles(files);
        }}
      />
      <div className="px-5 py-4 border-b border-[#EAEDF2] bg-[#F5F6F9]/80 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-extrabold text-[#223358] flex items-center gap-2">
            <FolderLock className="w-4 h-4 text-[#00A69C]" />
            Kira Document Vault
          </h3>
          <p className="text-xs text-[#7080A5]">Upload or drop files. Statements are reconciled against their account.</p>
        </div>
        <div className="flex items-center gap-2.5">
          {selectedIds.size > 0 && (
            <button
              type="button"
              className="text-xs font-bold text-[#5b6d99] hover:text-[#223358] px-2 py-1"
              onClick={() => setSelectedIds(new Set())}
            >
              {selectedIds.size} selected · Clear
            </button>
          )}
          <ToggleButtons<"grid" | "list">
            className="vlt-view-toggle"
            aria-label="Vault view mode"
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: "grid", icon: <LayoutGrid size={15} strokeWidth={1.8} />, title: "Grid view", "aria-label": "Grid view" },
              { value: "list", icon: <List size={15} strokeWidth={1.8} />, title: "List view", "aria-label": "List view" },
            ]}
          />
          <KiraButton
            variant="primary"
            size="small"
            disabled={busy}
            loading={busy}
            leftDecorator={!busy ? <Upload size={14} strokeWidth={2} /> : undefined}
            onClick={() => input.current?.click()}
          >
            Upload Document
          </KiraButton>
        </div>
      </div>
      {docs === null && (
        <div className="px-5 py-4" aria-busy="true">
          <SkeletonListRows rows={5} />
        </div>
      )}
      {docs !== null && (
        <div className="px-5 py-3 border-b border-[#EAEDF2] bg-white flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ["all", "All"],
                ["documents", "Receipts & Docs"],
                ["statements", "Statements"],
                ["attached", "Linked"],
                ["unattached", "Unlinked"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterKind(k)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${
                  filterKind === k ? "bg-[#223358] text-white" : "bg-[#F5F6F9] text-[#5b6d99] hover:bg-[#E4EBF2]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Filter start date"
                title="Start date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2 py-1.5 rounded-lg bg-[#F5F6F9] border border-[#C1C8D9] text-xs text-[#182429]"
              />
              <span className="text-xs text-[#7080A5]">–</span>
              <input
                type="date"
                aria-label="Filter end date"
                title="End date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2 py-1.5 rounded-lg bg-[#F5F6F9] border border-[#C1C8D9] text-xs text-[#182429]"
              />
              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setStartDate("");
                    setEndDate("");
                  }}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold text-[#5b6d99] hover:text-[#223358] bg-[#F5F6F9] hover:bg-[#E4EBF2]"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7080A5] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search Vault…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-lg bg-[#F5F6F9] border border-[#C1C8D9] text-xs text-[#182429] w-48"
              />
            </div>
            <select
              aria-label="Sort documents"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="px-2.5 py-1.5 rounded-lg bg-[#F5F6F9] border border-[#C1C8D9] text-xs font-semibold text-[#32497f]"
            >
              <option value="newest">Newest</option>
              <option value="name">Name (A–Z)</option>
              <option value="size">Size</option>
            </select>
          </div>
        </div>
      )}
      {visibleDocs !== null && visibleDocs.length === 0 && (
        <div className="px-5 py-10 text-center text-xs text-[#7080A5]">
          <FileText className="w-6 h-6 mx-auto mb-2 text-[#98A4BF]" />
          {docs && docs.length > 0 ? "No documents match your filter." : "Nothing here yet. Drop a statement or document anywhere on this card."}
        </div>
      )}
      {visibleDocs !== null && visibleDocs.length > 0 && viewMode === "grid" && (
        <div className="vlt-grid">
          {visibleDocs.map((doc) => (
            <div key={doc.id} className={`vlt-card ${selectedIds.has(doc.id) ? "selected" : ""}`}>
              <div
                className="vlt-card-preview cursor-pointer"
                role="button"
                tabIndex={0}
                aria-label={`Preview ${doc.filename}`}
                onClick={() => openInspector(doc)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openInspector(doc);
                  }
                }}
              >
                <div className="vlt-card-check" onClick={(e) => e.stopPropagation()}>
                  <KiraCheckbox
                    checked={selectedIds.has(doc.id)}
                    aria-label={`Select ${doc.filename}`}
                    onChange={() => toggleDoc(doc.id)}
                  />
                </div>
                <span className="vlt-ext">{doc.filename.split(".").pop()?.toUpperCase() || "FILE"}</span>
                {fileIcon(doc.filename)}
              </div>
              <div className="vlt-card-body">
                <button
                  type="button"
                  className="vlt-card-title text-left w-full hover:underline cursor-pointer bg-transparent border-0 p-0"
                  title={doc.filename}
                  onClick={() => openInspector(doc)}
                >
                  {doc.filename}
                </button>
                <div className="vlt-card-meta">
                  {sizeText(doc.size)} · {uploadedOn(doc.uploaded_at)}
                </div>
                {(doc.transaction_id || doc.bill_id) && (
                  <div className="mt-1.5 text-[11px] font-bold text-[#32497f] truncate">
                    {doc.bill_id ? `Bill ${doc.bill_number || `#${doc.bill_id}`}` : `Txn ${doc.transaction_description || `#${doc.transaction_id}`}`}
                  </div>
                )}
                {doc.status === "matched" && (
                  <button
                    type="button"
                    className="mt-1.5 text-left px-2 py-0.5 rounded-full bg-[#00A69C]/12 text-[#00746d] text-[11px] font-bold truncate max-w-full"
                    onClick={() => onOpenReconciliation({ accountId: doc.account.id, month: doc.months[doc.months.length - 1] })}
                  >
                    {doc.account.name} · {doc.months.map((m: string) => longMonth(m)).join(", ")}
                  </button>
                )}
                {(doc.status === "needs_account" || doc.status === "refused") && (
                  <select
                    aria-label={`Which account is ${doc.filename} for?`}
                    disabled={busy}
                    value=""
                    className="mt-1.5 w-full text-[11px] font-bold text-[#32497f] border border-[#C1C8D9] rounded-md px-1.5 py-1 bg-white"
                    onChange={(e) => e.target.value && assign(doc, Number(e.target.value))}
                  >
                    <option value="">{doc.status === "refused" ? "Try another account…" : "Which account is this for?"}</option>
                    {bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
                <div className="vlt-card-actions">
                  <button
                    type="button"
                    title="Details & Link"
                    className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                    onClick={() => openInspector(doc)}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={`/api/vault/${doc.id}/file`}
                    download
                    title="Download"
                    className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    title="Delete"
                    className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                    onClick={() => setDeleting(doc)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {visibleDocs !== null && visibleDocs.length > 0 && viewMode === "list" && (
        <div className="divide-y divide-[#EAEDF2] text-xs">
          {visibleDocs.map((doc) => (
            <div key={doc.id} className="px-5 py-3.5 kira-row-hover flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-3 min-w-0">
                <KiraCheckbox
                  checked={selectedIds.has(doc.id)}
                  aria-label={`Select ${doc.filename}`}
                  onChange={() => toggleDoc(doc.id)}
                />
                <FileCheck className="w-4 h-4 text-[#2490CE] shrink-0" />
                <div className="min-w-0">
                  <button
                    type="button"
                    className="font-bold text-[#223358] break-all text-left hover:underline cursor-pointer bg-transparent border-0 p-0"
                    onClick={() => openInspector(doc)}
                  >
                    {doc.filename}
                  </button>
                  <div className="text-[11px] text-[#7080A5]">
                    {doc.kind === "statement" ? "Statement" : "Document"} · {sizeText(doc.size)} · Uploaded {uploadedOn(doc.uploaded_at)}
                    {doc.uploaded_by ? ` by ${doc.uploaded_by}` : ""}
                  </div>
                  {doc.status === "refused" && <div className="text-[11px] text-[#b3364c] mt-0.5">{doc.note}</div>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {doc.status === "matched" && (
                  <button
                    type="button"
                    className="px-2.5 py-0.5 rounded-full bg-[#00A69C]/12 text-[#00746d] text-[11px] font-bold"
                    onClick={() => onOpenReconciliation({ accountId: doc.account.id, month: doc.months[doc.months.length - 1] })}
                  >
                    {doc.account.name}, {doc.months.map((m: string) => longMonth(m)).join(", ")}
                  </button>
                )}
                {(doc.status === "needs_account" || doc.status === "refused") && (
                  <select
                    aria-label={`Which account is ${doc.filename} for?`}
                    disabled={busy}
                    value=""
                    className="text-[11px] font-bold text-[#32497f] border border-[#C1C8D9] rounded-md px-1.5 py-1 bg-white"
                    onChange={(e) => e.target.value && assign(doc, Number(e.target.value))}
                  >
                    <option value="">{doc.status === "refused" ? "Try another account…" : "Which account is this for?"}</option>
                    {bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  title="Details & Link"
                  className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                  onClick={() => openInspector(doc)}
                >
                  <Link2 className="w-3.5 h-3.5" />
                </button>
                <a
                  href={`/api/vault/${doc.id}/file`}
                  download
                  title="Download"
                  className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  title="Delete"
                  className="p-1.5 rounded-md text-[#32497f] hover:bg-[#F5F6F9]"
                  onClick={() => setDeleting(doc)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {inspecting && (
        <div
          role="dialog"
          aria-label="Vault Document Details"
          className="fixed inset-0 z-50 bg-[#040911]/40 flex items-center justify-center p-4"
          onClick={() => setInspecting(null)}
        >
          <form
            onSubmit={saveInspector}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-[#E4EBF2] shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#223358]">Document Preview & Details</h3>
              <a
                href={`/api/vault/${inspecting.id}/file`}
                download
                className="inline-flex items-center gap-1 text-xs font-bold text-[#2490CE] hover:underline"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </a>
            </div>
            {/\.(pdf|png|jpe?g|webp|gif)$/i.test(inspecting.filename || "") && (
              <div className="rounded-xl border border-[#E4EBF2] bg-[#F5F6F9] overflow-hidden flex items-center justify-center max-h-64">
                <img
                  src={`/api/vault/${inspecting.id}/page/1`}
                  alt={`Preview of ${inspecting.filename}`}
                  className="max-h-64 w-auto object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Filename</label>
              <input
                type="text"
                required
                value={editFilename}
                onChange={(e) => setEditFilename(e.target.value)}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Note</label>
              <input
                type="text"
                value={editNote}
                placeholder="Optional note or reference"
                onChange={(e) => setEditNote(e.target.value)}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Linked Transaction</label>
              <select
                value={linkTxnId}
                onChange={(e) => setLinkTxnId(e.target.value)}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              >
                <option value="">Not linked to a transaction</option>
                {txOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.date} · {t.description || t.raw_description} ({t.amount < 0 ? "-" : ""}RM {Math.abs(t.amount).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#32497f] mb-1">Linked Bill</label>
              <select
                value={linkBillId}
                onChange={(e) => setLinkBillId(e.target.value)}
                className="w-full bg-[#F5F6F9] border border-[#C1C8D9] rounded-lg px-3 py-2 text-xs text-[#182429]"
              >
                <option value="">Not linked to a bill</option>
                {billOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.number} · {b.vendor} (RM {Number(b.amount || 0).toFixed(2)})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setInspecting(null)} className="px-3 py-1.5 rounded-lg border border-[#C1C8D9] text-xs font-bold text-[#32497f]">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg bg-[#223358] text-white text-xs font-bold">
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
