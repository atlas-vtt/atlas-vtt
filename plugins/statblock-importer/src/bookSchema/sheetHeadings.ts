import { isOver, standsBehind, type PlacedUnits, type Unit } from './placedUnits';

/**
 * How each printed heading comes onto the sheet: over the list or text behind it, which hides with it, or by itself
 * where a field under it is filled. A statblock whose heading fits neither keeps it as a line in its place.
 */

export interface HeadingLook {
  /** It is the heading of the slot behind it. */
  readonly over: boolean;
  /** The field whose value shows it; null shows it always. */
  readonly when: string | null;
}

/** The first field under a heading, up to the next heading. */
function fieldUnder(row: readonly Unit[], at: number): string | null {
  for (const unit of row.slice(at + 1)) if (unit.field !== null) return isOver(unit.field) ? null : unit.field;
  return null;
}

function mostCommon(ids: readonly (string | null)[]): string | null {
  const seen = new Map<string, number>();
  for (const id of ids) if (id !== null) seen.set(id, (seen.get(id) ?? 0) + 1);
  return [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? null;
}

/** Where a heading stands in each statblock that has it as its own, and whether something stands in the slot behind it. */
function sitesOf(heading: string, rows: PlacedUnits['rows']): { block: number; at: number; filled: boolean; under: string | null }[] {
  return rows.flatMap((row, block) => {
    const at = row.findIndex((unit) => unit.field === heading);
    return at < 0 ? [] : [{ block, at, filled: row[at + 1]?.field === null, under: fieldUnder(row, at) }];
  });
}

/** Statblocks that would show a heading they do not print, as a share of those that print it. */
const FEW = 0.3;

function lookOf(heading: string, rows: PlacedUnits['rows']): HeadingLook | null {
  const sites = sitesOf(heading, rows);
  if (sites.filter((site) => site.filled).length >= 0.5 * sites.length) return { over: true, when: null };
  const when = mostCommon(sites.map((site) => site.under));
  if (when === null) return null;
  if (sites.length === rows.length) return { over: false, when: null };
  const without = rows.filter((row, block) => row.some((unit) => unit.field === when) && !sites.some((site) => site.block === block)).length;
  return without > FEW * sites.length ? null : { over: false, when };
}

/** `taken` holds per statblock what its token takes, which stays a field whatever stands over it. */
export function withHeadings({ order, rows }: PlacedUnits, taken: readonly ReadonlySet<string>[]): PlacedUnits & { readonly looks: ReadonlyMap<string, HeadingLook> } {
  const looks = new Map<string, HeadingLook>();
  let placed = rows;
  for (const heading of order.filter(isOver)) {
    const look = lookOf(heading, placed);
    if (look) looks.set(heading, look);
    const fits = (row: readonly Unit[], at: number): boolean => {
      if (!look) return false;
      if (look.over) return row[at + 1]?.field === null;
      return look.when === null || row.some((unit) => unit.field === look.when);
    };
    // A statblock without the heading keeps what would show it as a line in its place.
    const shows = (row: readonly Unit[], unit: Unit, block: number): boolean => look !== null && look.when !== null && unit.field === look.when && !row.some((each) => each.field === heading) && taken[block]?.has(look.when) !== true;
    placed = placed.map((row, block) => row.map((unit, at) => ((unit.field === heading && !fits(row, at)) || shows(row, unit, block) ? { ...unit, field: null } : unit)));
  }
  return { order, rows: placed, looks };
}

/** What stands in the slot behind each field, statblock after statblock. */
export function slotsOf(rows: PlacedUnits['rows']): Map<string, Unit[]> {
  const slots = new Map<string, Unit[]>();
  for (const row of rows) {
    const behind = standsBehind(row);
    row.forEach((unit, at) => {
      if (unit.field === null) slots.set(behind[at] ?? '', [...(slots.get(behind[at] ?? '') ?? []), unit]);
    });
  }
  return slots;
}
