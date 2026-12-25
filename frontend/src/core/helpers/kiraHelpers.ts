/**
 * Kira Domain Helpers & Runtime Utilities
 * Mirrors:
 *   - `categoryHelper-B7NwQgxA.js`
 *   - `hierarchicalCategoryHelper-CTTIEHjg.js`
 *   - `createCategoryAncestorMap-BcwSe2L2.js`
 *   - `categoryTypeColors-BJ2U3gex.js`
 *   - `editableEntitiesParser-ImArHOXY.js`
 *   - `useStatementRuntime-CXvFXQ9c.js`
 */
import {
  CategorySubtype,
  CategoryType,
  EntityCategory,
  Insight,
  ObjectEntities,
  ObjectIdentifier,
  ObjectKind,
  useKiraQuery,
} from "../graphql/graphql-bearer";
import { CategoryHierarchyNode } from "../molecules/categoryManagerMolecule";

// ---------------------------------------------------------------------------
// 1. `categoryTypeColors-BJ2U3gex.js` & `categoryHelper-B7NwQgxA.js`
// ---------------------------------------------------------------------------
export const CATEGORY_TYPE_COLORS: Record<string, string> = {
  [CategoryType.Assets]: "#2C9D80",
  [CategoryType.Liabilities]: "#F9A455",
  [CategoryType.Equity]: "#7B82D0",
  [CategoryType.Income]: "#33BDD0",
  [CategoryType.CostOfGoodsSold]: "#9D498F",
  [CategoryType.Expenses]: "#FA8072",
  [CategoryType.OtherIncome]: "#1E91A1",
  [CategoryType.OtherExpenses]: "#DA576E",
  [CategoryType.UnknownType]: "#98A4BF",
  // Kira group key aliases
  asset: "#2C9D80",
  liability: "#F9A455",
  equity: "#7B82D0",
  revenue: "#33BDD0",
  cogs: "#9D498F",
  opex: "#FA8072",
  other_income: "#1E91A1",
  other_expense: "#DA576E",
};

export const BALANCE_SHEET_TYPES = [
  CategoryType.Assets,
  CategoryType.Liabilities,
  CategoryType.Equity,
];

export const INCOME_STATEMENT_TYPES = [
  CategoryType.Income,
  CategoryType.OtherIncome,
  CategoryType.Expenses,
  CategoryType.OtherExpenses,
  CategoryType.CostOfGoodsSold,
];

export const DEBIT_NORMAL_TYPES = [
  CategoryType.Assets,
  CategoryType.Expenses,
  CategoryType.OtherExpenses,
  CategoryType.CostOfGoodsSold,
];

export const CREDIT_NORMAL_TYPES = [
  CategoryType.Equity,
  CategoryType.Liabilities,
  CategoryType.Income,
  CategoryType.OtherIncome,
];

export const UNCATEGORIZED_SUBTYPES = new Set<string>([
  CategorySubtype.UncategorizedAssets,
  CategorySubtype.UncategorizedEquity,
  CategorySubtype.UncategorizedExpense,
  CategorySubtype.UncategorizedIncome,
  "uncategorized_assets",
  "uncategorized_equity",
  "uncategorized_expenses",
  "uncategorized_income",
]);

export function getCategoryTypeColor(type?: string): string {
  if (!type) return "#32497F";
  return CATEGORY_TYPE_COLORS[type] || "#32497F";
}

export function isBalanceSheetCategory(category?: { type?: string } | null): boolean {
  if (!category?.type) return false;
  return (
    BALANCE_SHEET_TYPES.includes(category.type as CategoryType) ||
    category.type === "asset" ||
    category.type === "liability" ||
    category.type === "equity"
  );
}

export function isUncategorizedCategory(category: { name?: string; subtype?: string | null }): boolean {
  if (category.subtype && UNCATEGORIZED_SUBTYPES.has(category.subtype)) return true;
  const name = category.name || "";
  return (
    name === "Pending" ||
    ["Categorization Pending", "Uncategorized", "Unknown", "Ask My Accountant"].some((prefix) =>
      name.startsWith(prefix)
    )
  );
}

// ---------------------------------------------------------------------------
// 2. `hierarchicalCategoryHelper-CTTIEHjg.js` & `createCategoryAncestorMap-BcwSe2L2.js`
// ---------------------------------------------------------------------------
const TYPE_SORT_ORDER = new Map<string, number>([
  [CategoryType.Assets, 1],
  [CategoryType.Liabilities, 2],
  [CategoryType.Equity, 3],
  [CategoryType.Income, 4],
  [CategoryType.CostOfGoodsSold, 5],
  [CategoryType.Expenses, 6],
  [CategoryType.OtherIncome, 7],
  [CategoryType.OtherExpenses, 8],
  [CategoryType.UnknownType, 100],
]);

export function compareCategoriesByKiraOrder(a: EntityCategory, b: EntityCategory): number {
  if (a.type !== b.type) {
    return (TYPE_SORT_ORDER.get(a.type) || 100) - (TYPE_SORT_ORDER.get(b.type) || 100);
  }
  const codeA = a.displayNumber || a.code || "";
  const codeB = b.displayNumber || b.code || "";
  if (codeA && codeB && codeA !== codeB) {
    return codeA.localeCompare(codeB, undefined, { numeric: true });
  }
  return a.name.localeCompare(b.name);
}

export function buildCategoryHierarchy(
  items: { category: EntityCategory; count: number }[],
  depth = 0,
  parentNode?: CategoryHierarchyNode
): CategoryHierarchyNode[] {
  const parentId = parentNode ? parentNode.dimension.id : null;
  return items
    .filter((item) => {
      const pid = item.category.parentCategoryId;
      if (!parentId) return !pid || !(items.some((x) => x.category.id === pid));
      return pid === parentId;
    })
    .sort((x, y) => compareCategoriesByKiraOrder(x.category, y.category))
    .map((item) => {
      const node: CategoryHierarchyNode = {
        depth,
        dimension: item.category,
        category: item.category,
        count: item.count,
        children: [],
      };
      node.children = buildCategoryHierarchy(items, depth + 1, node);
      node.children.forEach((child) => {
        child.parent = node;
      });
      return node;
    });
}

export function flattenCategoryHierarchy(nodes: CategoryHierarchyNode[]): CategoryHierarchyNode[] {
  return nodes.reduce<CategoryHierarchyNode[]>((acc, node) => {
    acc.push(node);
    if (node.children?.length) {
      acc.push(...flattenCategoryHierarchy(node.children));
    }
    return acc;
  }, []);
}

export function createCategoryAncestorMap(categories: EntityCategory[]): Map<string, EntityCategory[]> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const out = new Map<string, EntityCategory[]>();
  for (const cat of categories) {
    const ancestors: EntityCategory[] = [];
    let curr = cat.parentCategoryId ? byId.get(cat.parentCategoryId) : undefined;
    const seen = new Set<string>();
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      ancestors.unshift(curr);
      curr = curr.parentCategoryId ? byId.get(curr.parentCategoryId) : undefined;
    }
    out.set(cat.id, ancestors);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 3. `editableEntitiesParser-ImArHOXY.js`
//    Parses & formats `<kira-entity data-id="..." data-decorator="Category|Party|Department|Location|User">@Name</kira-entity>`
// ---------------------------------------------------------------------------
export interface ParsedEntitySegment {
  type: "text" | "entity";
  text: string;
  identifier?: ObjectIdentifier;
  resolvedName?: string;
  color?: string;
}

const ENTITY_TAG_REGEX =
  /<kira-entity\s+data-id="([^"]+)"\s+data-decorator="([^"]+)"(?:\s+title="([^"]*)")?[^>]*>(.*?)<\/kira-entity>/gi;

export function parseKiraEntityMentions(text: string, entities?: ObjectEntities): ParsedEntitySegment[] {
  if (!text) return [];
  const segments: ParsedEntitySegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const rx = new RegExp(ENTITY_TAG_REGEX.source, "gi");

  while ((match = rx.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }
    const [, id, decorator, titleAttr, innerText] = match;
    const fallbackLabel = (innerText || titleAttr || id).replace(/^@/, "");
    let resolvedName = fallbackLabel;
    let color: string | undefined;

    if (entities) {
      switch (decorator) {
        case ObjectKind.Category: {
          const cat = entities.categories?.find((c) => c.id === id || c.code === id);
          if (cat) {
            resolvedName = cat.name;
            color = getCategoryTypeColor(cat.type);
          }
          break;
        }
        case ObjectKind.Party: {
          const p = entities.parties?.find((x) => x.id === id || x.name === id);
          if (p) {
            resolvedName = p.name;
            color = p.color;
          }
          break;
        }
        case ObjectKind.Department: {
          const d = entities.departments?.find((x) => x.id === id);
          if (d) resolvedName = d.name;
          break;
        }
        case ObjectKind.Location: {
          const loc = entities.locations?.find((x) => x.id === id);
          if (loc) resolvedName = loc.name;
          break;
        }
        case ObjectKind.User: {
          const u = entities.users?.find((x) => x.id === id);
          if (u) resolvedName = [u.givenName, u.familyName].filter(Boolean).join(" ") || u.emailAddress || fallbackLabel;
          break;
        }
      }
    }

    segments.push({
      type: "entity",
      text: `@${resolvedName}`,
      identifier: { __typename: "ObjectIdentifier", kind: decorator, id },
      resolvedName,
      color,
    });
    lastIndex = rx.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ type: "text", text: text.slice(lastIndex) });
  }
  return segments;
}

export function formatKiraEntityTag(kind: ObjectKind | string, id: string | number, name: string): string {
  const safeName = name.replace(/"/g, "&quot;");
  return `<kira-entity data-id="${id}" data-decorator="${kind}" title="${safeName}">@${name}</kira-entity>`;
}

// ---------------------------------------------------------------------------
// 4. `useStatementRuntime-CXvFXQ9c.js`
// ---------------------------------------------------------------------------
export function useStatementRuntime(options: {
  statementKind?: "ProfitAndLoss" | "BalanceSheet" | "CashFlow" | string;
  origin?: { year: number; interval: string; index: number };
  skip?: boolean;
} = {}) {
  const { data, loading, error, refetch } = useKiraQuery<{
    readFlexibleStatement: {
      statement: any;
      insights: Insight[];
      entities: ObjectEntities;
    };
  }>(
    "ReadFlexibleStatement",
    {
      statementKind: options.statementKind || "ProfitAndLoss",
      origin: options.origin,
    },
    { skip: options.skip }
  );

  const payload = data?.readFlexibleStatement;
  return {
    statement: payload?.statement ?? null,
    insights: payload?.insights ?? [],
    entities: payload?.entities ?? {},
    loading,
    error,
    refetch,
  };
}
