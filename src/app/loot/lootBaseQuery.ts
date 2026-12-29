import { isRecord } from '../utils/guards';

/**
 * Atlas reads a base's items through its own Bases view type: no public API
 * runs a base's query on its own, so Atlas renders one of the base's views,
 * off screen, with this view type and gets the results Obsidian computes.
 */
export const LOOT_QUERY_VIEW = 'atlas-loot';

/** A view of a `.base` file, as written in the file. */
type BaseView = Record<string, unknown> & { name: string };

function viewsOf(base: unknown): BaseView[] {
  const views = isRecord(base) ? base.views : undefined;
  if (!Array.isArray(views)) return [];
  return views.filter((view): view is BaseView => isRecord(view) && typeof view.name === 'string' && view.name.trim() !== '');
}

/** The names of a base's views, in the order the base lists them. */
export function baseViewNames(base: unknown): string[] {
  return viewsOf(base).map((view) => view.name);
}

/** A config of the base's own filters, formulas and property names that runs `view` with Atlas's view type. */
function queryConfig(base: Record<string, unknown>, view: Record<string, unknown>): Record<string, unknown> {
  const { filters, formulas, properties } = base;
  return {
    ...(filters !== undefined && { filters }),
    ...(isRecord(formulas) && { formulas }),
    ...(isRecord(properties) && { properties }),
    views: [{ ...view, type: LOOT_QUERY_VIEW }],
  };
}

/**
 * The base config that runs `viewName` of `base` with Atlas's view type: the
 * base's own filters, formulas and property names, and the view's filters,
 * sort and visible properties. Null when the base has no such view.
 */
export function lootQueryConfig(base: unknown, viewName: string): Record<string, unknown> | null {
  const view = viewsOf(base).find((entry) => entry.name === viewName);
  return view && isRecord(base) ? queryConfig(base, view) : null;
}

/** Whether a filter of a base names a condition: `and: []` filters nothing. */
function hasCondition(filter: unknown): boolean {
  if (typeof filter === 'string') return filter.trim() !== '';
  return isRecord(filter) && Object.values(filter).some((group) => Array.isArray(group) && group.some(hasCondition));
}

/**
 * The base config that lists every file the base itself holds, also those no
 * view shows: its own filters with one view that filters nothing more. Null
 * when the base has no filter of its own: it then holds the whole vault, and
 * only its views say what belongs to it.
 */
export function wholeBaseQueryConfig(base: unknown): Record<string, unknown> | null {
  return isRecord(base) && hasCondition(base.filters) ? queryConfig(base, { name: LOOT_QUERY_VIEW }) : null;
}

/** How one view is found again in a combined query: its columns, and the formula that is "1" for its rows (null: all are). */
export interface CombinedView {
  readonly name: string;
  readonly order: readonly string[];
  readonly formula: string | null;
}

export interface CombinedViewsPlan {
  readonly config: Record<string, unknown>;
  readonly views: readonly CombinedView[];
}

const FILTER_JOIN: Record<string, string> = { and: ' && ', or: ' || ', not: ' || ' };

/** Compiles an Obsidian Bases filter tree (`and`, `or`, `not`, or expression string) into one boolean expression, or null for unsupported shapes. */
function filterToExpr(filter: unknown): string | null {
  if (!hasCondition(filter)) return null;
  if (typeof filter === 'string') return `(${filter.trim()})`;
  if (!isRecord(filter)) return null;
  const keys = Object.keys(filter);
  const op = keys.length === 1 ? keys[0]! : '';
  const join = FILTER_JOIN[op];
  const raw = filter[op];
  const list = join ? (Array.isArray(raw) ? raw : op === 'not' ? [raw] : null) : null;
  if (!list) return null;
  const parts = list.filter(hasCondition).map(filterToExpr);
  if (parts.length === 0 || parts.some((part) => part === null)) return null;
  // Obsidian Bases' `not` excludes rows matching any listed condition: !(a || b).
  return op === 'not' ? `(!(${parts.join(join)}))` : `(${parts.join(join)})`;
}

/**
 * One base config that reads every view of `base` in a single scan without sort or grouping,
 * adding one synthetic formula per filtered view so each view's exact rows and columns can be
 * reconstructed. Null when the base has no views, a view limits its rows, or a filter shape cannot be compiled.
 */
export function combinedViewsPlan(base: unknown): CombinedViewsPlan | null {
  if (!isRecord(base)) return null;
  const views = viewsOf(base);
  if (views.length === 0 || views.some((view) => typeof view.limit === 'number')) return null;

  const formulas: Record<string, unknown> = { ...(isRecord(base.formulas) && base.formulas) };
  let prefix = '__atlas_v';
  while (Object.keys(formulas).some((key) => key.startsWith(prefix))) prefix += '_';

  const plans: CombinedView[] = [];
  const read = new Set<string>();
  for (const [index, view] of views.entries()) {
    const written = Array.isArray(view.order) ? view.order.filter((id): id is string => typeof id === 'string') : [];
    const columns = written.length > 0 ? written : ['file.name'];
    for (const id of columns) read.add(id);
    let formula: string | null = null;
    // The only view needs no telling apart: its filter is the query's.
    if (views.length > 1 && hasCondition(view.filters)) {
      const holds = filterToExpr(view.filters);
      if (holds === null) return null;
      formulas[`${prefix}${index}`] = `if(${holds}, "1", "")`;
      formula = `formula.${prefix}${index}`;
      read.add(formula);
    }
    plans.push({ name: view.name, order: columns.map((id) => (/^(file|note|formula)\./.test(id) ? id : `note.${id}`)), formula });
  }

  const filters = views.length === 1 ? views[0]?.filters : views.every((view) => hasCondition(view.filters)) ? { or: views.map((view) => view.filters) } : undefined;
  return {
    config: queryConfig({ ...base, ...(Object.keys(formulas).length > 0 && { formulas }) }, { name: LOOT_QUERY_VIEW, order: [...read], ...(filters !== undefined && { filters }) }),
    views: plans,
  };
}
