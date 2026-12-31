import type { BookLine } from '../../detect/detectTypes';
import type { Doubt } from '../../scanJob/doubtKind';
import type { FieldRegions } from '../../scanJob/fieldRegions';
import type { StatblockFields } from '../../scanJob/scanJobTypes';
import { titleCase } from '../../detect/textNorm';
import { readCreature } from './creature';
import { readHazard } from './hazard';
import { ReadValues } from './readValues';
import { KIND_AND_LEVEL, readHead } from './statblockHead';
import { statblockItems, type StatblockItems } from './statblockItems';

/**
 * Statblocks of the game whose turns have three actions, read by their grammar, which every book for it prints alike:
 * a name with the kind and level at the line's end, traits in capitals, then items that each open with a name in bold.
 * No font, title or book is looked at, so an adventure or a book by anyone else is read as the core books are. Pure.
 */

export const CREATURE_TEMPLATE = 'builtin:pf2e-creature';
export const HAZARD_TEMPLATE = 'builtin:pf2e-hazard';

export interface GrammarReading {
  readonly template: typeof CREATURE_TEMPLATE | typeof HAZARD_TEMPLATE;
  readonly fields: StatblockFields;
  readonly doubts: readonly Doubt[];
  readonly regions: (page: number) => FieldRegions | undefined;
}

/** The items only such a statblock has together; under a creature's name with its level Perception is enough, where a page ends before the rest. */
function isCreature({ items }: StatblockItems, kind: string | null): boolean {
  const armour = items.find(({ name }) => name === 'AC');
  return items.some(({ name }) => name === 'Perception')
    && (kind === 'creature' || (armour !== undefined && /\bFort\b.*\bRef\b.*\bWill\b/s.test(armour.body.text)));
}

const isHazard = (kind: string | null): boolean => kind !== null && kind !== 'creature';

/** The statblock in `lines`, which stand from top to bottom; `null` where they hold none of this grammar. */
export function readThreeActions(lines: readonly BookLine[]): GrammarReading | null {
  // A hazard may be all prose: then nothing under its head opens an item.
  const found = statblockItems(lines) ?? { head: lines, items: [] };
  const head = readHead(found.head);
  const creature = isCreature(found, head.kind);
  if (!creature && !isHazard(head.kind)) return null;
  const values = new ReadValues();
  values.put('name', titleCase(head.name.text), head.name);
  if (!head.name.text) values.doubt('name');
  values.put('level', head.level, head.levelText);
  if (head.level === null) values.doubt('level');
  values.put('rarity', head.rarity);
  if (creature) values.put('size', head.size);
  values.put('traits', [...head.traits], head.traitText);
  if (creature) readCreature(values, found.items);
  else readHazard(values, head.prose, found.items);
  return { template: creature ? CREATURE_TEMPLATE : HAZARD_TEMPLATE, fields: values.fields, doubts: values.doubts, regions: (page) => values.regions(page) };
}

/** How many lines after a name with its kind and level the statblock's first items stand in. */
const HEAD_LINES = 30;

/** The Book prints statblocks of this grammar: one of its lines names a creature with its level, and the lines after it read as one. */
export function printsThreeActions(lines: readonly BookLine[]): boolean {
  return lines.some(({ text, page }, at) => KIND_AND_LEVEL.test(text.trim()) && readThreeActions(lines.slice(at, at + HEAD_LINES).filter((line) => line.page === page)) !== null);
}
