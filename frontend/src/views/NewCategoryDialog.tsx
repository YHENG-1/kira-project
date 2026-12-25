import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Tag01 } from "@untitled-ui/icons-react";
import { createCategory } from "../graphql/categories";
import {
  GROUP,
  GROUPS,
  glyphFor,
  groupGlyph,
  groupOf,
  detailIcon,
  detailOptions,
  IconPicker,
  LockedSubtype,
  Picker,
  suggestCode,
  useSubtypeCatalog,
  TypeIcon,
  useDialogEscape,
  type CategoryAccount,
  type GroupKey,
  type GroupSettings,
  type PickOption,
} from "./CategoriesView";
import "../categories.css";

/**
 * A new category made from a dropdown: the typed name comes in filled, and the
 * category still needs a parent (a group or another category) and a subtype.
 */
export function NewCategoryDialog({
  name: initialName,
  accounts,
  groupSettings,
  onCancel,
  onCreated,
  onError,
}: {
  name: string;
  accounts: CategoryAccount[];
  groupSettings: Record<GroupKey, GroupSettings>;
  onCancel: () => void;
  onCreated: (created: CategoryAccount) => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const [parent, setParent] = useState("");
  const [subtype, setSubtype] = useState("");
  const [icon, setIcon] = useState("");
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  useDialogEscape(onCancel, !saving);

  const active = useMemo(() => accounts.filter((a) => a.active !== false), [accounts]);
  const byId = useMemo(() => new Map(active.map((a) => [a.id, a])), [active]);

  // Parents: each of the eight groups, with the categories under it.
  const parentOptions: PickOption[] = useMemo(() => {
    const depth = (a: CategoryAccount) => {
      let d = 0;
      for (let p = a.parent_id ? byId.get(a.parent_id) : undefined; p; p = p.parent_id ? byId.get(p.parent_id) : undefined) d++;
      return d;
    };
    const out: PickOption[] = [];
    for (const g of GROUPS) {
      const settings = groupSettings[g.key];
      const label = settings?.name || g.name;
      const Glyph = groupGlyph(g.key, settings);
      out.push({ value: `group:${g.key}`, label, sub: settings?.code || undefined, icon: <Glyph width={20} height={20} className="cm-pick-glyph" /> });
      active
        .filter((a) => groupOf(a) === g.key && a.subtype !== "suspense")
        .sort((a, b) => (a.code || "").localeCompare(b.code || "", undefined, { numeric: true }))
        .forEach((a) =>
          out.push({
            value: String(a.id),
            label: a.name,
            sub: [a.code, label].filter(Boolean).join(" - "),
            note: a.description || undefined,
            depth: 1 + depth(a),
            icon: <TypeIcon color={g.color} Icon={glyphFor(a)} size={24} glyph={16} />,
          })
        );
    }
    return out;
  }, [active, byId, groupSettings]);

  const parentAcct = parent && !parent.startsWith("group:") ? byId.get(Number(parent)) : undefined;
  const groupKey: GroupKey | undefined = parent.startsWith("group:") ? (parent.slice(6) as GroupKey) : parentAcct ? groupOf(parentAcct) : undefined;
  const group = groupKey ? GROUP[groupKey] : undefined;
  const type = group?.type || "";
  // Under a category the subtype is its parent's; under a group one of the group's detailed subtypes is chosen.
  const catalog = useSubtypeCatalog();
  const subtypeOptions: PickOption[] = groupKey && !parentAcct ? detailOptions(catalog, groupKey) : [];
  const chosenDetail = parentAcct ? "" : subtypeOptions.some((o) => o.value === subtype) ? subtype : "";
  const chosenSubtype = parentAcct ? parentAcct.subtype : catalog.find((d) => d.key === chosenDetail)?.subtype || "";
  const suggested = type && chosenSubtype ? suggestCode(accounts, type, chosenSubtype, parentAcct?.code) : "";
  const taken = accounts.find((a) => a.name.trim().toLowerCase() === name.trim().toLowerCase());
  const canCreate = Boolean(name.trim() && group && chosenSubtype && !taken && !saving);
  const fallbackIcon = parentAcct
    ? glyphFor({ ...parentAcct, icon: "" })
    : chosenDetail
    ? detailIcon(chosenDetail, chosenSubtype)
    : groupKey
    ? groupGlyph(groupKey, groupSettings[groupKey])
    : Tag01;

  async function create() {
    if (!canCreate) return;
    setSaving(true);
    try {
      const created: CategoryAccount = await createCategory({
        name: name.trim(),
        code: code.trim(),
        type,
        subtype: chosenSubtype,
        detail: parentAcct ? undefined : chosenDetail,
        description,
        icon,
        parent_id: parentAcct ? parentAcct.id : null,
      });
      onCreated(created);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Couldn't create the category.");
      setSaving(false);
    }
  }

  return createPortal(
    <div className="ld-bulk-host ld-dialogs">
      <div className="cm-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !saving && onCancel()}>
        <form
          className="cm-modal nc-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nc-title"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <div className="nc-head">
            <Plus width={22} height={22} />
            <h2 id="nc-title">New Category</h2>
          </div>
          <div className="nc-card">
            <label className="cm-field">
              <span className="cm-label">Category Name</span>
              <input className="cm-input" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
              {taken && <span className="cm-field-note">There's already a category called {taken.name}.</span>}
            </label>
            <div className="cm-field">
              <span className="cm-label">Parent Category</span>
              <Picker
                label="Parent Category"
                value={parent}
                options={parentOptions}
                searchable
                placeholder="Select parent…"
                onChange={(v) => {
                  setParent(v);
                  setSubtype("");
                }}
              />
            </div>
            <div className="cm-field">
              <span className="cm-label">Subtype</span>
              {parentAcct ? (
                <LockedSubtype acct={parentAcct} why="Set by the parent category" />
              ) : (
                <Picker label="Subtype" value={chosenDetail} options={subtypeOptions} placeholder="Select subtype…" disabled={!group} onChange={setSubtype} />
              )}
            </div>
            <div className="nc-row">
              <div className="cm-field nc-icon">
                <span className="cm-label">Icon</span>
                <IconPicker value={icon} fallback={fallbackIcon} onChange={setIcon} disabled={!group} />
              </div>
              <label className="cm-field">
                <span className="cm-label">Category Number (Optional)</span>
                <input
                  className="cm-input"
                  inputMode="numeric"
                  maxLength={20}
                  value={code}
                  placeholder={suggested || "00000"}
                  disabled={!group}
                  onChange={(e) => setCode(e.target.value.replace(/[^\d]/g, ""))}
                />
              </label>
            </div>
            <label className="cm-field">
              <span className="cm-label">Description (Optional)</span>
              <textarea className="cm-input" rows={3} maxLength={500} value={description} placeholder="Enter a description…" onChange={(e) => setDescription(e.target.value)} />
            </label>
          </div>
          <div className="cm-confirm-foot">
            <button type="button" className="cm-btn-ghost" onClick={onCancel} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="cm-btn-primary" disabled={!canCreate}>
              Create
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
