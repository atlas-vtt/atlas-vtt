import { newBlockId, type RandomSource } from '../atlasModel/statblocks/model/templateIds';
import type { StatblockTemplate, TemplateBlock, TemplateField } from '../atlasModel/statblocks/model/templateTypes';
import { collectBlockIds, fieldsShownBy, flattenReadingOrder } from '../atlasModel/statblocks/model/treeQueries';
import type { BookTemplates, KindSheet } from './bookTemplates';
import { printedItems, START, tableProperty, type Unit } from './placedUnits';
import { slotId, type Home, type PropertyPlan } from './propertyPlan';
import type { SchemaBlock, SchemaItem } from './schemaTypes';
import { asLines, unshown } from './sheetWords';
import { keysOf, type KeptKeys } from './templateKeys';
import { writeStatblock, type SchemaStatblock } from './writeStatblock';

/**
 * Statblocks the user set in part as the page prints them, written on the sheet of their kind as it is without them: what
 * the stretches left whole keeps its field, and the rest stands in the slot behind the field before it. Where that slot
 * is made for something else the sheet gets one more there, which no other statblock has a value in. So a stretch
 * changes no other statblock, nor a field, its type or its line.
 */

type Slot = Home & { readonly kind: 'slot' };
type Placed = PropertyPlan['written'][number][number];

const said = ({ label, value, places }: SchemaItem): string => JSON.stringify([label, value, places]);
/** The value under the same printed label with less behind it: the stretch took the rest. */
function isTrimmed(item: SchemaItem | undefined, { items: [whole, ...others] }: Unit): boolean {
  const start = ({ places: [place] }: SchemaItem): string => JSON.stringify([place?.page, place?.rects[0]?.slice(0, 2)]);
  return item?.kind === 'value' && whole?.kind === 'value' && others.length === 0 && item.value !== '' && item.label === whole.label && start(item) === start(whole);
}
const isSame = (a: readonly SchemaItem[], b: readonly SchemaItem[]): boolean => a.length === b.length && a.every((item, at) => b[at] !== undefined && said(item) === said(b[at]));

const isTable = (unit: Unit): boolean => unit.items[0]?.grid !== undefined;

/** The pieces in runs that go into one slot each: a table alone, and what stands between two. */
function runsOf(units: readonly Unit[]): Unit[][] {
  const runs: Unit[][] = [];
  units.forEach((unit, at) => {
    const before = units[at - 1];
    if (before && !isTable(before) && !isTable(unit)) runs.at(-1)?.push(unit);
    else runs.push([unit]);
  });
  return runs;
}

/** The sheet of a kind as a statblock is written on it. */
class Sheet {
  private readonly homes: ReadonlyMap<string, Home>;
  /** Per heading that stands by itself, the home right behind it, whose value shows it. */
  private readonly under: ReadonlyMap<string, string>;

  constructor(private readonly plan: PropertyPlan, private readonly types: (property: string) => TemplateField['type'] | undefined) {
    this.homes = new Map(plan.homes.map((home) => [home.id, home]));
    const bound = plan.homes.filter((home) => home.kind !== 'listed');
    this.under = new Map(bound.flatMap((home, at) => {
      const next = bound.slice(at + 1).find((each) => each.kind !== 'heading');
      return home.kind === 'heading' && next ? [[home.id, next.id] as const] : [];
    }));
  }

  /** Is a field, a table or a heading of the sheet, not what stands in a slot. */
  private isField({ home }: Placed): boolean {
    return this.homes.get(home)?.kind !== 'slot';
  }

  /** The statblock's pieces, each with the field it had without the stretches (`plain`), where it is as it was; `null` for the rest. */
  private fields(items: readonly SchemaItem[], plain: readonly Placed[]): { home: string | null; unit: Unit }[] {
    const rows: { home: string | null; unit: Unit }[] = [];
    for (let at = 0, from = 0; at < items.length;) {
      const found = plain.findIndex((each, index) => index >= from && this.isField(each) && (isSame(each.unit.items, items.slice(at, at + each.unit.items.length)) || (this.types(each.home) === 'text' && isTrimmed(items[at], each.unit))));
      const own = plain[found];
      const here = items.slice(at, at + (own?.unit.items.length ?? 1));
      // A piece as it was is written as it was, whatever it would be taken for beside the stretch.
      rows.push(own ? { home: own.home, unit: isSame(own.unit.items, here) ? own.unit : { ...own.unit, items: here } } : { home: null, unit: { items: here, table: null, field: null } });
      if (own) from = found + 1;
      at += own?.unit.items.length ?? 1;
    }
    const printed = new Set(plain.map((each) => each.home));
    return rows.map((row, at) => {
      const [before, next] = [rows[at - 1]?.home, rows[at + 1]];
      if (row.home === null) return row;
      const [home, under] = [this.homes.get(row.home), this.under.get(row.home)];
      // The heading of the slot behind it: a table shows none.
      const heads = next !== undefined && !isTable(next.unit);
      const loose = !home ? !heads || next.home !== null
        : home.kind === 'heading' ? !heads || (next.home ?? slotId(home.id)) !== under
          // Its value would show a heading that went into a stretch.
          : [...this.under].some(([heading, shows]) => shows === row.home && heading !== before && printed.has(heading));
      return loose ? { home: null, unit: { ...row.unit, field: null } } : row;
    });
  }

  /** The slot behind `behind` for these pieces: the sheet's own, where it takes them as they are, lines as lines and entries as entries, else one more. */
  private slotFor(behind: string, items: readonly SchemaItem[], plain: readonly Placed[]): Slot {
    const own = this.homes.get(slotId(behind));
    const grid = items[0]?.grid;
    if (grid) return { kind: 'slot', grid: grid.columns ? 'named' : 'bare', id: `${grid.columns ? 'grid' : 'cells'}:${slotId(behind)}`, behind, heading: own?.kind === 'slot' ? own.heading : '', plain: true, scarce: true, units: [] };
    const plainly = items.every((item) => item.kind === 'text');
    if (own?.kind === 'slot') {
      const fits = own.plain === plainly && this.types(own.id) === (plainly ? 'markdown' : 'entries');
      if (fits || isSame(items, plain.flatMap((each) => (each.home === own.id ? each.unit.items : [])))) return own;
    }
    return { kind: 'slot', id: `${plainly ? 'lines' : 'pieces'}:${slotId(behind)}`, behind, heading: own?.kind === 'slot' ? own.heading : '', plain: plainly, scarce: true, units: own?.kind === 'slot' ? own.units : [] };
  }

  /** Where each piece of the statblock is written, and the slots the sheet has not. */
  write(block: SchemaBlock, plain: readonly Placed[]): { readonly written: readonly Placed[]; readonly more: readonly Slot[] } {
    const written: Placed[] = [];
    const more = new Map<string, Slot>();
    let behind = START;
    let loose: Unit[] = [];
    const settle = (): void => {
      // A table has a slot of its own, and what follows it stands behind that.
      for (const own of runsOf(loose)) {
        const slot = this.slotFor(behind, own.flatMap((unit) => unit.items), plain);
        if (!this.homes.has(slot.id)) more.set(slot.id, slot);
        written.push(...own.map((unit) => ({ home: slot.id, unit })));
        behind = slot.id;
      }
      loose = [];
    };
    for (const { home, unit } of this.fields(printedItems(block), plain)) {
      if (home === null) {
        loose.push(unit);
        continue;
      }
      settle();
      written.push({ home, unit });
      behind = home;
    }
    settle();
    return { written, more: [...more.values()] };
  }
}

/** The template with a block for the slot behind the one it stands behind, drawn where a statblock has something in it. */
function withSlot(template: StatblockTemplate, slot: Slot, plan: PropertyPlan, keys: KeptKeys, random: RandomSource): StatblockTemplate {
  const key = keys[slot.id] ?? '';
  if (template.fields.some((field) => field.key === key)) return template;
  const table = plan.homes.find((home) => home.id === slot.behind);
  const before = new Set([slot.behind, slotId(slot.behind), ...(table?.kind === 'scores' ? [tableProperty(table.table)] : [])].flatMap((property) => keys[property] ?? []));
  const { blocks } = template.layout;
  const last = blocks.findLastIndex((block) => flattenReadingOrder([block]).some((each) => fieldsShownBy(each).some((shown) => before.has(shown))));
  const at = last >= 0 ? last : blocks.findIndex((block) => block.type === 'divider');
  const shown = { id: newBlockId(collectBlockIds(blocks), random), field: key, ...(slot.heading ? { heading: slot.heading } : {}), showWhen: { field: key, is: 'present' } } as const;
  const { heading: _heading, ...unnamed } = shown;
  const block: TemplateBlock = slot.grid ? { ...unnamed, type: 'scores', orientation: 'row' } : slot.plain ? { ...shown, type: 'text' } : { ...shown, type: 'entries' };
  const type = slot.grid ? 'scores' : slot.plain ? 'markdown' : 'entries';
  return { ...template, fields: [...template.fields, { key, label: slot.grid ? '' : slot.heading, type, ...(slot.grid === 'bare' ? { header: false as const } : {}) }], layout: { ...template.layout, blocks: [...blocks.slice(0, at + 1), block, ...blocks.slice(at + 1)] } };
}

/** How often a statblock is written anew with what its sheet did not show as plain lines. */
const ROUNDS = 3;

function written(block: SchemaBlock, { plan, members }: KindSheet, at: number, given: StatblockTemplate, kept: KeptKeys, random: RandomSource): { statblock: SchemaStatblock; template: StatblockTemplate; keys: KeptKeys } {
  const index = members.indexOf(at);
  const types = new Map(given.fields.map((field) => [field.key, field.type]));
  const sheet = new Sheet(plan, (property) => types.get(kept[property] ?? ''));
  for (let round = 1, own = block; ; round++) {
    const { written: rows, more } = sheet.write(own, plan.written[index] ?? []);
    const keys = { ...kept, ...Object.fromEntries(keysOf({ ...plan, homes: more }, kept)) };
    const template = more.reduce((now, slot) => withSlot(now, slot, plan, keys, random), given);
    const homes = [...plan.homes.map((home): Home => (home.kind === 'listed' ? { ...home, values: home.values.slice(index, index + 1) } : home)), ...more];
    const statblock = writeStatblock(own, 0, { ...plan, homes, written: [rows] }, new Map(Object.entries(keys)));
    const missing = round < ROUNDS ? unshown(own, template, statblock.fields, plan.labels) : new Set<SchemaItem>();
    if (missing.size === 0) return { statblock, template, keys };
    own = asLines(own, missing);
  }
}

/** The statblocks of the book, those in `stretched` (by their place in it) as they stand there, on the templates `made` of it without. */
export function withStretched(made: BookTemplates, stretched: ReadonlyMap<number, SchemaBlock>, random: RandomSource): BookTemplates {
  const [templates, statblocks] = [[...made.templates], [...made.statblocks]];
  let { keys } = made;
  for (const [at, block] of stretched) {
    const { template: kind } = statblocks[at] ?? { template: -1 };
    const [template, sheet] = [templates[kind], made.sheets[kind]];
    if (!template || !sheet) continue;
    const own = written(block, sheet, at, template, keys, random);
    templates[kind] = own.template;
    statblocks[at] = { ...own.statblock, template: kind };
    ({ keys } = own);
  }
  return { ...made, templates, statblocks, keys };
}
