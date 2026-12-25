/**
 * Kira Category Manager Molecule
 * Category manager state molecule for Kira.
 */
import React from "react";
import { CategoryState, CategorySubtype, EntityCategory, EntityParty } from "../graphql/graphql-bearer";
import {
  atom,
  createMoleculeScope,
  defineMolecule,
  MoleculeScopeProvider,
} from "./atomStore";

export const CategoryManagerScope = createMoleculeScope(undefined, {
  debugLabel: "CategoryManagerScope",
});

export const CategoryManagerScopeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  React.createElement(MoleculeScopeProvider, { scope: CategoryManagerScope, children });

export enum CategoryStatusFilter {
  Active = "Active",
  Deactivated = "Deactivated",
  Inactive = "Inactive",
}

export enum CategoryModalKind {
  CSV = 0,
}

export interface CategoryHierarchyNode {
  dimension: EntityCategory;
  category: EntityCategory;
  count: number;
  depth?: number;
  parent?: CategoryHierarchyNode;
  children?: CategoryHierarchyNode[];
}

export interface CategoryIntegrationRecord {
  categoryId: string;
  connect: { party: EntityParty }[];
  pay?: { party: EntityParty; products: string[] } | null;
}

export const categoryManagerMolecule = defineMolecule(() => {
  const categoriesAtom = atom<CategoryHierarchyNode[]>([]);
  const allCategoriesIncludingInactiveAtom = atom<CategoryHierarchyNode[]>([]);
  const rawCategoryIntegrationsAtom = atom<CategoryIntegrationRecord[]>([]);
  const loadingCategoryIntegrations = atom<boolean>(false);
  const categoryIntegrationsErrorAtom = atom<Error | undefined>(undefined);
  const collapsedCategoryIdsAtom = atom<Set<string>>(new Set<string>());
  const loadingCategoriesAtom = atom<boolean>(false);
  const categoriesErrorAtom = atom<Error | undefined>(undefined);
  const activeCategoryAtom = atom<EntityCategory | undefined>(undefined);
  const loadingActiveCategoryAtom = atom<boolean>(false);
  const activeCategoryErrorAtom = atom<Error | undefined>(undefined);
  const filterTextAtom = atom<string>("");
  const filterCategoryStatusAtom = atom<Set<string>>(new Set([CategoryStatusFilter.Active]));
  const filterCategoryTypeAtom = atom<Set<string>>(new Set<string>());
  const filterCategorySubtypeAtom = atom<Set<string>>(new Set<string>());
  const filterCategoryIntegrationPartyIdAtom = atom<Set<string>>(new Set<string>());
  const categoryNumbersAtom = atom<Set<string>>(new Set<string>());
  const categoryNamesAtom = atom<Set<string>>(new Set<string>());
  const rawCategoriesAtom = atom<Set<EntityCategory>>(new Set<EntityCategory>());
  const categoryModalAtom = atom<CategoryModalKind | undefined>(undefined);
  const showImportErrorNotificationAtom = atom<boolean>(false);

  const activeCategoryTypeAtom = atom((get) => {
    const active = get(activeCategoryAtom);
    if (!active) return undefined;
    return active.categoryState === CategoryState.CategoryActive ? active.type : "inactive";
  });

  const categoryStateAtom = atom((get) => {
    const active = get(activeCategoryAtom);
    const list = get(categoriesAtom);
    if (!active) return "New";
    return list.find((n) => n.dimension.id === active.id)?.dimension.categoryState ?? "New";
  });

  const collapseHierarchyAtom = atom((get) => {
    const statuses = get(filterCategoryStatusAtom);
    return (
      get(filterCategorySubtypeAtom).size > 0 ||
      get(filterTextAtom).length > 0 ||
      get(filterCategoryIntegrationPartyIdAtom).size > 0 ||
      (statuses.size === 1 && statuses.has(CategoryStatusFilter.Deactivated))
    );
  });

  const categoryIntegrationsAtom = atom((get) => {
    const raw = get(rawCategoryIntegrationsAtom);
    const map = new Map<string, CategoryIntegrationRecord>();
    raw.forEach((item) => map.set(item.categoryId, item));
    return map;
  });

  const integrationPartiesAtom = atom((get) => {
    const integrations = get(categoryIntegrationsAtom);
    const out = new Map<string, EntityParty[]>();
    integrations.forEach((rec, catId) => {
      const payParties = rec.pay?.party && rec.pay.products.length > 0 ? [rec.pay.party] : [];
      const connectParties = rec.connect.map((c) => c.party).filter(Boolean);
      out.set(catId, [...payParties, ...connectParties]);
    });
    return out;
  });

  const filteredHierarchyAtom = atom((get) => {
    const nodes = get(categoriesAtom);
    const collapsed = get(collapsedCategoryIdsAtom);
    const expandTree = !get(collapseHierarchyAtom);
    const types = get(filterCategoryTypeAtom);
    const subtypes = get(filterCategorySubtypeAtom);
    const statuses = get(filterCategoryStatusAtom);
    const parties = get(filterCategoryIntegrationPartyIdAtom);
    const partyMap = get(integrationPartiesAtom);
    const q = get(filterTextAtom).toLowerCase().trim();

    return nodes.filter((node) => {
      const dim = node.dimension;
      if (expandTree && dim.ancestors?.some((a) => collapsed.has(a.id))) return false;
      if (types.size > 0 && !types.has(dim.type) && (!dim.group || !types.has(dim.group))) return false;
      if (subtypes.size > 0 && !subtypes.has(dim.subtype) && (!dim.detail || !subtypes.has(dim.detail))) return false;
      if (statuses.size === 1) {
        const wantActive = statuses.has(CategoryStatusFilter.Active);
        if (wantActive && dim.categoryState === CategoryState.CategoryDisabled) return false;
        if (!wantActive && dim.categoryState === CategoryState.CategoryActive) return false;
      }
      if (parties.size > 0) {
        const linked = partyMap.get(dim.id);
        if (!linked || !linked.some((p) => parties.has(p.id))) return false;
      }
      if (q.length > 0) {
        const name = dim.name.toLowerCase();
        const num = (dim.displayNumber || "").toLowerCase();
        const typeStr = (dim.type || "").toLowerCase();
        const subStr = (dim.subtype || "").toLowerCase();
        const desc = (dim.description || "").toLowerCase();
        if (!name.includes(q) && !num.includes(q) && !typeStr.includes(q) && !subStr.includes(q) && !desc.includes(q)) {
          return false;
        }
      }
      return true;
    });
  });

  const filterCountAtom = atom((get) => {
    let count = get(filterCategoryTypeAtom).size + get(filterCategorySubtypeAtom).size;
    if (get(filterTextAtom).trim().length > 0) count++;
    if (get(filterCategoryStatusAtom).size > 0) count++;
    if (get(filterCategoryIntegrationPartyIdAtom).size > 0) count++;
    return count;
  });

  const isReadOnlyCategoryAtom = atom((get) => {
    const active = get(activeCategoryAtom);
    return active ? active.categoryState !== CategoryState.CategoryActive : false;
  });

  const isRootCategoryAtom = atom((get) => {
    const active = get(activeCategoryAtom);
    return active ? active.subtype === CategorySubtype.None : false;
  });

  const inactiveSubtypesAtom = atom((get) => {
    const allSubtypes = new Set<string>(Object.values(CategorySubtype));
    const used = new Set<string>();
    get(categoriesAtom).forEach((n) => used.add(n.dimension.subtype));
    return new Set([...allSubtypes].filter((s) => !used.has(s)));
  });

  const openCategoriesUploadAtom = atom(null, (_get, set) => {
    set(categoryModalAtom, CategoryModalKind.CSV);
  });

  const closeCategoryModalAtom = atom(null, (_get, set) => {
    set(categoryModalAtom, undefined);
  });

  return {
    categoriesAtom,
    allCategoriesIncludingInactiveAtom,
    categoryNumbersAtom,
    categoryNamesAtom,
    categoryStateAtom,
    filteredHierarchyAtom,
    collapsedCategoryIdsAtom,
    loadingCategoriesAtom,
    categoriesErrorAtom,
    activeCategoryAtom,
    loadingActiveCategoryAtom,
    activeCategoryErrorAtom,
    activeCategoryTypeAtom,
    isReadOnlyCategoryAtom,
    isRootCategoryAtom,
    rawCategoryIntegrationsAtom,
    loadingCategoryIntegrations,
    categoryIntegrationsErrorAtom,
    categoryIntegrationsAtom,
    integrationPartiesAtom,
    rawCategoriesAtom,
    inactiveSubtypesAtom,
    categoryModalAtom,
    showImportErrorNotificationAtom,
    collapseHierarchyAtom,
    filterTextAtom,
    filterCategoryStatusAtom,
    filterCountAtom,
    filterCategoryTypeAtom,
    filterCategorySubtypeAtom,
    filterCategoryIntegrationPartyIdAtom,
    openCategoriesUploadAtom,
    closeCategoryModalAtom,
  };
});
