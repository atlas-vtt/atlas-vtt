import { START, placeUnits, standsBehind, takenBy, type Unit } from './placedUnits';
import type { SchemaBlock, SchemaItem, TokenRole, TokenValues } from './schemaTypes';
import { BLANK, scoreTables, type ScoreTable } from './scoreTables';
import { slotsOf, withHeadings, type HeadingLook } from './sheetHeadings';
import { LISTED } from './tokenValues';
import { namedNumbers } from './valueParts';

/**
 * How the statblocks of a kind are written down: the fields they share in the order they print them, and between the
 * fields a slot wherever a statblock prints something else, so every sheet reads as its page does. It depends on what
 * is printed alone, not on the order the statblocks come in.
 */

export type Home =
  /** One value, or one line without a label. */
  | { readonly kind: 'field'; readonly id: string; readonly label: string; /** Hardly any of them has it. */ readonly scarce: boolean; readonly pairs: { readonly signed: boolean } | null; readonly role: TokenRole | null }
  /** A number a token takes out of a list, which the sheet shows as part of the list. */
  | { readonly kind: 'listed'; readonly id: string; readonly label: string; readonly role: TokenRole; readonly values: readonly (string | null)[] }
  | { readonly kind: 'scores'; readonly id: string; readonly table: ScoreTable }
  | { readonly kind: 'heading'; readonly id: string; readonly text: string; readonly when: string | null }
  /** What stands behind a field: named entries, or `plain` lines of text, or one table as printed (`grid`), whose columns have names or none. */
  | { readonly kind: 'slot'; readonly grid?: 'named' | 'bare'; readonly id: string; readonly behind: string; readonly heading: string; readonly plain: boolean; readonly scarce: boolean; readonly units: readonly Unit[] };

export interface PropertyPlan {
  /** In the order of the sheet. */
  readonly homes: readonly Home[];
  /** What a property is called, as most statblocks print it. */
  readonly labels: ReadonlyMap<string, string>;
  /** Per statblock its pieces, each with the id of the home it is written under. */
  readonly written: readonly (readonly { readonly home: string; readonly unit: Unit }[])[];
  /** The statblocks whose token would take a number that has no field, because they print it elsewhere than the others. */
  readonly strays: readonly number[];
}

const NUMBERED = ['hit-points', 'armour', 'initiative'] as const;

/** What stands behind a field goes by that field. */
export const slotId = (behind: string): string => (behind.startsWith('heading:') ? behind.replace('heading:', 'entries:') : `entries:behind ${behind}`);

/** The spelling most statblocks print. */
function usualLabels(blocks: readonly SchemaBlock[]): Map<string, string> {
  const spelled = new Map<string, Map<string, number>>();
  const labelIn = (item: SchemaItem): string => (item.kind === 'heading' ? `${item.label ?? ''} ${item.value}`.trim() : item.kind === 'value' ? item.label ?? '' : '');
  for (const item of blocks.flatMap((block) => block.items)) {
    const own = spelled.get(item.property) ?? new Map<string, number>();
    spelled.set(item.property, own.set(labelIn(item), (own.get(labelIn(item)) ?? 0) + 1));
  }
  return new Map([...spelled].map(([property, own]) => [property, [...own].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? '']));
}

/** Labelled lists of names with a number each, in every statblock ("Stealth +4, Survival +2"), and whether a plus is printed. */
function pairLists(blocks: readonly SchemaBlock[]): Map<string, { signed: boolean }> {
  const values = Map.groupBy(blocks.flatMap((block) => block.items).filter((item) => item.kind === 'value'), (item) => item.property);
  const lists = [...values].map(([property, own]) => ({ property, lists: own.filter((item) => !BLANK.test(item.value)).map((item) => namedNumbers(item.value)) }));
  // One name and its number alone ("level 3") is a value; some statblock has to print a list.
  return new Map(lists.flatMap(({ property, lists: own }) => (own.every((each) => each !== null) && own.some((each) => each.length > 1) ? [[property, { signed: own.some((each) => each.some(([, number]) => number.startsWith('+'))) }]] : [])));
}

/** The property most statblocks take each of a token's numbers from. */
function rolesOf(tokens: readonly TokenValues[]): Map<string, TokenRole> {
  const roles = new Map<string, TokenRole>();
  for (const role of NUMBERED) {
    const seen = new Map<string, number>();
    for (const own of tokens) if (own[role]?.value) seen.set(own[role].property, (seen.get(own[role].property) ?? 0) + 1);
    const [property] = [...seen].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0] ?? [];
    if (property !== undefined && !roles.has(property)) roles.set(property, role);
  }
  return roles;
}

/** Over the lines of a table stands the name of its first column; the lines say the others themselves. */
function headingOver(behind: string, items: readonly SchemaItem[], blocks: readonly SchemaBlock[]): string | null {
  const cells = items.some((item) => behind === `columns:${item.table}` && item.parts.length > 0);
  return cells ? blocks.flatMap((block) => block.items).find((item) => item.property === behind)?.label ?? '' : null;
}

export function planOf(blocks: readonly SchemaBlock[], tokens: readonly TokenValues[]): PropertyPlan {
  const labels = usualLabels(blocks);
  const taken = tokens.map(takenBy);
  // A number a token takes is a field of its own, never a cell.
  const all = scoreTables(blocks, labels);
  const cut = new Set([...all].filter(([property]) => taken.some((own) => own.has(property))).map(([, table]) => table.id));
  const tables = new Map([...all].filter(([, table]) => !cut.has(table.id)));
  const { order, rows, looks } = withHeadings(placeUnits(blocks, tokens, tables), taken);
  const slots = slotsOf(rows);
  const [pairs, roles] = [pairLists(blocks), rolesOf(tokens)];
  const byId = new Map([...tables.values()].map((table) => [`table:${table.id}`, table]));
  const used = Map.groupBy(rows.flatMap((row) => [...new Set(row.flatMap((unit) => unit.field ?? []))]), (id) => id);
  const written = rows.map((row) => {
    const behind = standsBehind(row);
    return row.map((unit, at) => ({ home: unit.field ?? slotId(behind[at] ?? START), unit }));
  });
  const scarce = (id: string): boolean => written.filter((own) => own.some(({ home }) => home === id)).length < 0.5 * rows.length;

  const slotBehind = (behind: string, look?: HeadingLook): Home[] => {
    const units = slots.get(behind);
    if (!units) return [];
    const items = units.flatMap((unit) => unit.items);
    const heading = look?.over ? headingOver(behind, items, blocks) ?? labels.get(behind) ?? '' : '';
    return [{ kind: 'slot', id: slotId(behind), behind, heading, plain: items.every((item) => item.kind === 'text'), scarce: scarce(slotId(behind)), units }];
  };
  const homesOf = (id: string): Home[] => {
    const look = looks.get(id);
    if (look?.over) return slotBehind(id, look);
    const table = byId.get(id);
    const own: Home = look ? { kind: 'heading', id, text: labels.get(id) ?? '', when: look.when }
      : table ? { kind: 'scores', id, table }
        : { kind: 'field', id, label: labels.get(id) ?? '', scarce: scarce(id), pairs: pairs.get(id) ?? null, role: roles.get(id) ?? null };
    return [own, ...slotBehind(id)];
  };
  const inLists = new Map(tokens.flatMap((own) => NUMBERED.flatMap((role) => (own[role]?.value && own[role].property.includes(LISTED) ? [[own[role].property, role] as const] : []))));
  const listed = [...inLists].map(([id, role]): Home => ({
    kind: 'listed', id, role, label: tokens.find((own) => own[role]?.property === id)?.[role]?.label ?? '', values: tokens.map((own) => (own[role]?.property === id ? own[role].value : null)),
  }));
  return {
    homes: [...slotBehind(START), ...order.filter((id) => used.has(id)).flatMap(homesOf), ...listed],
    labels,
    written,
    strays: rows.flatMap((row, block) => ([...(taken[block] ?? [])].every((property) => row.some((unit) => unit.field === property)) ? [] : [block])),
  };
}
