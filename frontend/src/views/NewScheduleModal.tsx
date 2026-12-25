import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Box,
  Building02,
  Building07,
  CalendarPlus01,
  Car01,
  CheckCircle,
  ChevronRight,
  Clock,
  Laptop01,
  Monitor01,
  Package,
  Phone01,
  Printer,
  SearchLg,
  Server01,
  ShieldTick,
  Table,
  Truck01,
} from "@untitled-ui/icons-react";
import { api, fmtCurrency } from "../api";
import { CategoryAccount } from "./CategoriesView";
import { CategoryGlyph, PartyMark } from "./SchedulesView";

/** Kira' New Schedule: pick the purchase, see the kind it suggests, say what was bought, Create Draft Schedule. */

interface SourceTxn {
  id: number;
  date: string;
  description: string;
  raw_description: string;
  amount: number;
  party: { id: number; name: string; color?: string } | null;
  category: CategoryAccount | null;
  kind: "fixed_asset" | "prepaid_expense" | null;
}
interface Kinds {
  kinds: { key: string; label: string; description: string }[];
  fixed_asset: { name: string; months: number; icon: string }[];
  prepaid_expense: { name: string; months: number; icon: string }[];
}

const ICON: Record<string, React.FC<{ width?: number; height?: number }>> = {
  car: Car01, laptop: Laptop01, printer: Printer, building: Building02, truck: Truck01, desk: Table, sofa: Table, monitor: Monitor01,
  chair: Table, phone: Phone01, projector: Monitor01, server: Server01, box: Box, shield: ShieldTick,
};
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const TxnRow: React.FC<{ t: SourceTxn; picked?: boolean; onPick?: () => void }> = ({ t, picked, onPick }) => {
  const Tag = onPick ? "button" : "div";
  return (
    <Tag type={onPick ? "button" : undefined} className={`ns-txn ${picked ? "picked" : ""}`} onClick={onPick}>
      <span className="ns-date">
        <b>
          {SHORT[Number(t.date.slice(5, 7)) - 1]} {t.date.slice(8, 10)}
        </b>
        {!picked && <small>{t.date.slice(0, 4)}</small>}
      </span>
      <PartyMark name={t.party?.name || t.description} color={t.party?.color} size={26} />
      <span className="ns-who">
        <b>{t.party?.name || t.description}</b>
        <small>{t.raw_description}</small>
      </span>
      <span className="ns-cat">
        {t.category && <CategoryGlyph account={t.category} size={18} glyph={16} />}
        <span>{t.category?.name || "Uncategorized"}</span>
      </span>
      <b className="ns-amt">{fmtCurrency(Math.abs(t.amount))}</b>
      {picked ? <CheckCircle className="ns-check" width={22} height={22} /> : <ChevronRight className="ns-go" width={16} height={16} />}
    </Tag>
  );
};

export const NewScheduleModal: React.FC<{
  onClose: () => void;
  onError: (m: string) => void;
  onCreate: (draft: { transaction?: number; kind: string; specialization: string }) => void;
}> = ({ onClose, onError, onCreate }) => {
  const [q, setQ] = useState("");
  const [list, setList] = useState<{ suggested: boolean; transactions: SourceTxn[] } | null>(null);
  const [kinds, setKinds] = useState<Kinds | null>(null);
  const [txn, setTxn] = useState<SourceTxn | null>(null);
  const [kind, setKind] = useState<"fixed_asset" | "prepaid_expense" | null>(null);
  const [spec, setSpec] = useState<string | null>(null);
  const errRef = useRef(onError);
  errRef.current = onError;
  useEffect(() => {
    api<Kinds>("/api/schedules/kinds").then(setKinds, (e) => errRef.current(e instanceof Error ? e.message : "Couldn't load the schedule types."));
  }, []);
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => {
      api<{ suggested: boolean; transactions: SourceTxn[] }>(`/api/schedules/transactions?${new URLSearchParams({ q })}`).then(
        (d) => live && setList(d),
        (e) => errRef.current(e instanceof Error ? e.message : "Couldn't look up transactions.")
      );
    }, q ? 250 : 0);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [q]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const pick = (t: SourceTxn) => {
    setTxn(t);
    setKind(t.kind);
    setSpec(null);
  };
  const back = () => {
    if (spec) setSpec(null);
    else if (kind && txn && !txn.kind) setKind(null);
    else {
      setTxn(null);
      setKind(null);
    }
  };
  const kindInfo = kinds?.kinds.find((k) => k.key === kind);
  const specs = kind && kinds ? kinds[kind] : [];

  return createPortal(
    <div className="ns-backdrop ns-new-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ns-modal ns-new" role="dialog" aria-modal="true" aria-label="New Schedule">
        <div className="ns-head">
          <CalendarPlus01 width={24} height={24} />
          <span>
            <b>New Schedule</b>
            {!txn && <small>Select the source transaction you want to build the schedule from</small>}
          </span>
        </div>
        <div className="ns-body">
          {!txn ? (
            <>
              <label className="ns-search">
                <SearchLg width={20} height={20} />
                <input autoFocus value={q} placeholder="Lookup transactions…" aria-label="Lookup transactions" onChange={(e) => setQ(e.target.value)} />
              </label>
              <div className="ns-box">
                {/* Kira drops the heading when a lookup finds nothing: the box only says "No transactions found". */}
                {!(q && list && list.transactions.length === 0) && (
                  <b className="ns-box-title">{list?.suggested === false ? "Transactions" : "Suggested transactions"}</b>
                )}
                {!list ? (
                  <div className="ns-none">Loading…</div>
                ) : list.transactions.length === 0 ? (
                  <div className="ns-none">No transactions found</div>
                ) : (
                  list.transactions.map((t) => <TxnRow key={t.id} t={t} onPick={() => pick(t)} />)
                )}
              </div>
            </>
          ) : (
            <>
              <div className="ns-box tight">
                <TxnRow t={txn} picked />
              </div>
              {kind && kindInfo ? (
                <div className="ns-box tight">
                  <div className="ns-kind picked">
                    <span className="ns-kind-icon">{kind === "fixed_asset" ? <Package width={20} height={20} /> : <Clock width={20} height={20} />}</span>
                    <span>
                      <b>{kindInfo.label}</b>
                      <small>{kindInfo.description}</small>
                    </span>
                    <CheckCircle className="ns-check" width={22} height={22} />
                  </div>
                </div>
              ) : (
                <div className="ns-box">
                  <b className="ns-box-title">What kind of schedule is this?</b>
                  {kinds?.kinds.map((k) => (
                    <button key={k.key} type="button" className="ns-kind" onClick={() => setKind(k.key as "fixed_asset" | "prepaid_expense")}>
                      <span className="ns-kind-icon">{k.key === "fixed_asset" ? <Package width={20} height={20} /> : <Clock width={20} height={20} />}</span>
                      <span>
                        <b>{k.label}</b>
                        <small>{k.description}</small>
                      </span>
                      <ChevronRight className="ns-go" width={16} height={16} />
                    </button>
                  ))}
                </div>
              )}
              {kind && (
                <div className="ns-box ns-specs">
                  <b className="ns-box-title">{kind === "fixed_asset" ? "Select asset type" : "What was this purchase?"}</b>
                  {specs.map((x) => {
                    const Icon = ICON[x.icon] || (x.icon === "building" ? Building07 : Box);
                    return (
                      <button key={x.name} type="button" className={`ns-spec ${spec === x.name ? "picked" : ""}`} aria-pressed={spec === x.name} onClick={() => setSpec(x.name)}>
                        <span className="ns-spec-icon">
                          <Icon width={18} height={18} />
                        </span>
                        <span>{x.name}</span>
                        {spec === x.name ? <CheckCircle className="ns-check" width={20} height={20} /> : <ChevronRight className="ns-go" width={16} height={16} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
        <div className="ns-foot">
          <button type="button" className="ns-cancel" onClick={onClose}>
            Cancel
          </button>
          <span />
          {txn && (
            <button type="button" className="ns-back" onClick={back}>
              Back
            </button>
          )}
          <button
            type="button"
            className="ns-create"
            disabled={!txn || !kind || !spec}
            onClick={() => txn && kind && spec && onCreate({ transaction: txn.id, kind, specialization: spec })}
          >
            Create Draft Schedule
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
