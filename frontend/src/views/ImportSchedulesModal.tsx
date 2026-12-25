import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarPlus01, FilePlus02, InfoCircle } from "@untitled-ui/icons-react";
import { api, fmtCurrency } from "../api";

/** Kira' Import Schedules: "Browse or Drag & Drop — Upload a fixed asset or prepaid expense schedule (XLSX or CSV)",
 * an optional Cutover date, Cancel / Import. Kira first lists what the file would create (and any rows it can't use). */

interface Row {
  line: number;
  errors: string[];
  kind_label: string;
  specialization: string;
  name: string;
  amount: number;
  start_date: string | null;
  months: number;
  asset_account: { name: string } | null;
  existing_depreciation: number;
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] || "");
    r.onerror = () => reject(new Error("Couldn't read the file."));
    r.readAsDataURL(file);
  });

export const ImportSchedulesModal: React.FC<{ onClose: () => void; onImported: (n: number) => void; onError: (m: string) => void }> = ({ onClose, onImported, onError }) => {
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [cutover, setCutover] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const send = async (commit: boolean, f = file, cut = cutover) => {
    if (!f) return;
    setBusy(true);
    try {
      const r = await api<{ rows: Row[]; created: number[] }>("/api/schedules/import", {
        method: "POST",
        body: JSON.stringify({ filename: f.name, data_base64: f.data, cutover_date: cut || null, commit }),
      });
      setRows(r.rows);
      if (commit) onImported(r.created.length);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't read that file.");
      setRows(null);
    } finally {
      setBusy(false);
    }
  };
  const take = async (picked: File | undefined) => {
    if (!picked) return;
    if (!/\.(xlsx|xlsm|csv)$/i.test(picked.name)) return onError("Upload an XLSX or CSV file.");
    if (picked.size > 10 * 1024 * 1024) return onError("The file is over 10 MB.");
    const f = { name: picked.name, data: await toBase64(picked) };
    setFile(f);
    void send(false, f);
  };
  const ok = (rows || []).filter((r) => r.errors.length === 0);

  return createPortal(
    <div className="ns-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ns-modal si-modal" role="dialog" aria-modal="true" aria-label="Import Schedules">
        <div className="ns-head si-head">
          <CalendarPlus01 width={22} height={22} />
          <span>
            <b>Import Schedules</b>
          </span>
        </div>
        <div className="ns-body">
          <div className="ns-box si-box">
            <div
              className={`si-drop ${over ? "over" : ""}`}
              onDragOver={(e) => (e.preventDefault(), setOver(true))}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void take(e.dataTransfer.files[0]);
              }}
            >
              <FilePlus02 width={30} height={30} />
              <span>
                <button type="button" onClick={() => input.current?.click()}>
                  Browse
                </button>{" "}
                or Drag &amp; Drop
              </span>
              <small>{file ? file.name : "Upload a fixed asset or prepaid expense schedule (XLSX or CSV)."}</small>
              <input ref={input} type="file" accept=".xlsx,.xlsm,.csv" hidden onChange={(e) => void take(e.target.files?.[0])} />
            </div>
            <label className="si-cut">
              <span className="si-cut-label">
                <span>
                  Cutover date <InfoCircle width={12} height={12} data-tip="Depreciation up to this date was already booked elsewhere; Kira posts what comes after it." />
                </span>
                <i>(Optional)</i>
              </span>
              <input
                type="date"
                value={cutover}
                onChange={(e) => {
                  setCutover(e.target.value);
                  if (file) void send(false, file, e.target.value);
                }}
              />
            </label>
            {rows && (
              <div className="si-rows">
                <b>
                  {ok.length} of {rows.length} {rows.length === 1 ? "schedule" : "schedules"} ready to import
                </b>
                {rows.map((r) => (
                  <div key={r.line} className={`si-row ${r.errors.length ? "bad" : ""}`}>
                    <span>
                      <b>{r.name}</b>
                      <small>
                        {r.kind_label} · {r.asset_account?.name || "—"} · {r.months} months from {r.start_date || "—"}
                        {r.existing_depreciation ? ` · ${fmtCurrency(r.existing_depreciation)} already booked` : ""}
                      </small>
                      {r.errors.length > 0 && <em>Row {r.line}: {r.errors.join(", ")}</em>}
                    </span>
                    <b>{fmtCurrency(r.amount)}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="ns-foot">
          <span />
          <button type="button" className="ns-back" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="ns-create" disabled={busy || ok.length === 0} onClick={() => send(true)}>
            Import
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
