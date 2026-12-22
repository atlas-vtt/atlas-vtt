/**
 * What a rolled cell says. Dice in backticks (`` `2d6` ``, Dice Roller's
 * `` `dice: 2d6` ``) are rolled with the result and their totals marked; a
 * link to a table (`[[Gems]]`, `[[Treasure#Gems]]`, `` `dice: [[Gems]]` ``)
 * rolls that table in place, and a link to a Base view (`[[Loot.base#Rare]]`,
 * or embedded as Obsidian writes it, `![[Loot.base#Rare]]`) draws an item of
 * it as the loot roller does. So a master table is a table whose rows link
 * smaller tables and views. Any other link, and plain dice text, stay as
 * written: a damage roll belongs to the moment it hits. A row that links its own
 * table ("Mithral + reroll") rolls that table again without itself, and a link to a
 * table the collection rolls as a generator rolls the whole generator, its name
 * and parts as one line and its item with the cell's items. A link may ask for
 * more than one roll and how to roll (`[[2 x Gems]]`, `[[Storm +2]]`,
 * `[[Hits | col=Plate]]`: `tableCalls.ts`); its results are joined, and each
 * counts against the results budget. Nesting stops at
 * `TABLE_LIMITS.depth`, at the results budget and at a table that reaches itself
 * any other way.
 */

import { rollLoot, toDraw, type LootDraw } from '../loot/lootRoller';
import type { LootItem } from '../loot/lootItem';
import { rollFormula } from '../tools/diceFormula';
import { parseFormula, type ParsedFormula } from '../tools/parseFormula';
import type { RarityOption } from '../types/randomTableTypes';
import { TABLE_LIMITS, type RandomTable, type TableRow } from './tableModel';
import { drawCall } from './callDraws';
import { parseTableCall, type TableCall } from './tableCalls';
import { generatorItem, generatorText, rollGenerator } from './generatorRoller';

/** A number rolled inside the text: its formula, its total and where the total stands. */
export interface RolledNumber {
  formula: string;
  total: number;
  /** Index of the total's first character in the cell's text. */
  at: number;
}

/** Why a link to a table stayed a link. */
export type NestingStop = 'loop' | 'depth' | 'results';

export interface ResolvedCell {
  text: string;
  rolls: RolledNumber[];
  /** Links to tables that were not rolled, and why. */
  stopped: NestingStop[];
  /** Items drawn from linked Base views and linked Items tables, in the order they came up. */
  items: LootDraw[];
}

/** What a link names that rolls: a table in a note, or a view of a Base. */
export type LinkedTable =
  | {
    kind: 'table';
    /** The same for every link to this table, whatever its spelling: a loop is found by it. */
    key: string;
    table: RandomTable;
    /** The note holding it, for the links in its own cells. */
    notePath: string;
    /** Where the collection rolls the table as Items: the item of each row, in row order. */
    items?: readonly LootItem[];
    /** Where the collection rolls the table as a generator: the names its result and item go by. */
    generator?: { name: string; noteName: string };
  }
  | {
    kind: 'view';
    key: string;
    /** The items the view shows. */
    items: readonly LootItem[];
  };

/** Finds what links name; the reader of the collection's notes in Atlas, a map in tests. */
export interface TableResolver {
  /** What `link` (as written between `[[` and `]]`, without its alias) names from `fromPath`, or null. */
  resolve(link: string, fromPath: string): Promise<LinkedTable | null>;
}

export interface CellContext {
  resolver: TableResolver;
  /** The note the cell stands in. */
  fromPath: string;
  random: () => number;
  /** Keys of the tables rolled on the way to this cell, the outermost first. */
  trail: readonly string[];
  /** The row whose cell this is, in the table the trail ends with; a link to that table rolls it again without this row. */
  row?: TableRow;
  /** Nested results still allowed in this result; shared by every cell of it, while each result of a roll has its own. */
  budget: { results: number };
  /** Named after plain-number prices of drawn items, e.g. "gp". */
  currency?: string | undefined;
  /** The collection's rarity words, which paint drawn items. */
  rarities?: readonly RarityOption[];
}

/** A backtick span or a wikilink, each on one line and bounded, so the scan stays linear. */
const TOKEN = /`([^`\n]{1,200})`|!?\[\[([^[\]\n]{1,500})\]\]/g;
const DICE_PREFIX = /^dice:\s*/i;
const LINK_ONLY = /^!?\[\[([^[\]\n]{1,500})\]\]$/;
const nothing = (): ResolvedCell => ({ text: '', rolls: [], stopped: [], items: [] });

/** A formula that rolls at least one die, or null for anything else (code, a plain number, refused dice). */
function diceFormula(text: string): ParsedFormula | null {
  const parsed = parseFormula(text);
  return parsed.ok && parsed.terms.some((term) => term.kind === 'dice') ? parsed : null;
}

/** The dice in backticks a cell rolls with its result, as written (`` `2d6` `` → "2d6"). */
export function inlineDice(cell: string): string[] {
  return [...cell.matchAll(TOKEN)].flatMap((match) => {
    const formula = match[1]?.trim().replace(DICE_PREFIX, '');
    return formula !== undefined && !LINK_ONLY.test(formula) && diceFormula(formula) ? [formula] : [];
  });
}

/**
 * The row a link to the table it stands in rolls it again without: the cell's own row, when that
 * table is the one rolled last and was not rolled before it on the way here. Any other way back
 * to a table is a loop, so a row reached by such a reroll never rerolls once more.
 */
function rerolledRow(linked: LinkedTable, context: CellContext): TableRow | null {
  const { trail, row } = context;
  if (linked.kind !== 'table' || !row || trail[trail.length - 1] !== linked.key || trail.indexOf(linked.key) !== trail.length - 1) return null;
  // The link may have read the note again: the row is found by its place, not as the same object.
  return linked.table.rows.find((candidate) => candidate.index === row.index) ?? null;
}

/** The table a call names; a link that names a note as written, count and modifier included, is that note. */
async function resolveCall(inner: string, context: CellContext): Promise<{ call: TableCall; linked: LinkedTable } | null> {
  const call = parseTableCall(inner);
  if (call.target !== call.link) {
    const literal = await context.resolver.resolve(call.link, context.fromPath);
    if (literal) return { call: parseTableCall(inner, { head: false }), linked: literal };
  }
  const linked = await context.resolver.resolve(call.target, context.fromPath);
  return linked ? { call, linked } : null;
}

/** The result column a call reads, by its header in any case; -1 for a header the table lacks. */
function columnOf(table: RandomTable, name: string | undefined): number {
  if (name === undefined) return 0;
  const wanted = name.trim().toLowerCase();
  return table.columns.findIndex((column) => column.trim().toLowerCase() === wanted);
}

/** The text a linked table rolls into, as many times as the call asks, or null to keep the link as written. */
async function rollLinked(inner: string, context: CellContext, stopped: NestingStop[]): Promise<ResolvedCell | null> {
  const found = await resolveCall(inner, context);
  if (!found) return null;
  const { call, linked } = found;
  const without = rerolledRow(linked, context);
  if (context.trail.includes(linked.key) && !without) return stop('loop', stopped);
  if (context.trail.length >= TABLE_LIMITS.depth) return stop('depth', stopped);
  if (context.budget.results <= 0) return stop('results', stopped);
  const column = linked.kind === 'table' ? columnOf(linked.table, call.column) : 0;
  if (column < 0) return null;
  const times = call.times ? Math.max(rollFormula(call.times, context.random).total, 0) : 1;
  const count = Math.min(times, context.budget.results);
  if (count < times) stopped.push('results');
  context.budget.results -= count;
  if (linked.kind === 'view') return joinCells(drawFromView(linked.items, count, call.unique, context), call.separator);
  if (linked.generator) {
    const rolled: ResolvedCell[] = [];
    for (let i = 0; i < count; i++) rolled.push(await rollLinkedGenerator(linked, linked.generator, context));
    return joinCells(rolled, call.separator);
  }
  const draws = drawCall(linked.table, {
    count, unique: call.unique, random: context.random, modifier: call.modifier, at: call.at, roll: call.roll,
    ...(without && { exclude: new Set([without]) }),
  });
  // A table whose every row rolls it again has nothing else to give.
  if (without && draws.length === 0 && count > 0) return stop('loop', stopped);
  const rolled: ResolvedCell[] = [];
  for (const draw of draws) {
    if (!draw.row) continue;
    const item = linked.items?.[draw.row.index];
    const cell = await resolveCell(draw.row.cells[column] ?? '', {
      ...context,
      fromPath: linked.notePath,
      trail: [...context.trail, linked.key],
      row: draw.row,
    });
    rolled.push(item ? { ...cell, items: [toDraw(item, context.currency, context.rarities), ...cell.items] } : cell);
  }
  return joinCells(rolled, call.separator);
}

/** `count` items of a Base view, as the loot roller draws them; with `unique`, never one twice. */
function drawFromView(items: readonly LootItem[], count: number, unique: boolean, context: CellContext): ResolvedCell[] {
  const drawn: ResolvedCell[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < count; i++) {
    const [item] = rollLoot(unique ? items.filter((candidate) => !seen.has(candidate.id)) : items, {
      count: 1, currency: context.currency, random: context.random, ...(context.rarities && { rarity: { rarities: context.rarities } }),
    });
    if (!item) break;
    seen.add(item.notePath);
    drawn.push({ ...nothing(), text: item.name, items: [item] });
  }
  return drawn;
}

/** Several results as one, `separator` between their texts; ", " as Rollem joins them. */
function joinCells(cells: readonly ResolvedCell[], separator = ', '): ResolvedCell {
  const joined = nothing();
  for (const cell of cells) {
    if (joined.text !== '' && cell.text !== '') joined.text += separator;
    joined.rolls.push(...cell.rolls.map((roll) => ({ ...roll, at: roll.at + joined.text.length })));
    joined.text += cell.text;
    joined.stopped.push(...cell.stopped);
    joined.items.push(...cell.items);
  }
  return joined;
}

/** A linked generator rolled whole: its name and parts as one line, its item and its parts' items. */
async function rollLinkedGenerator(
  linked: Extract<LinkedTable, { kind: 'table' }>, generator: { name: string; noteName: string }, context: CellContext,
): Promise<ResolvedCell> {
  const rolled = await rollGenerator(linked.table, generator.name, {
    ...context, fromPath: linked.notePath, trail: [...context.trail, linked.key],
  }, resolveCell);
  const item = generatorItem(rolled, {
    notePath: linked.notePath, source: [generator.noteName, generator.name], currency: context.currency, ...(context.rarities && { rarities: context.rarities }),
  });
  return {
    text: generatorText(rolled),
    rolls: [],
    stopped: rolled.stopped,
    items: [...(item ? [item] : []), ...rolled.parts.flatMap((part) => part.items)],
  };
}

function stop(reason: NestingStop, stopped: NestingStop[]): null {
  stopped.push(reason);
  return null;
}

/** The cell's text with its dice rolled and its table links rolled in place. */
export async function resolveCell(cell: string, context: CellContext): Promise<ResolvedCell> {
  let text = '';
  const rolls: RolledNumber[] = [];
  const stopped: NestingStop[] = [];
  const items: LootDraw[] = [];
  let last = 0;
  for (const match of cell.matchAll(TOKEN)) {
    const written = match[0];
    text += cell.slice(last, match.index);
    last = match.index + written.length;

    const code = match[1]?.trim();
    const linkInner = match[2] ?? (code ? LINK_ONLY.exec(code.replace(DICE_PREFIX, ''))?.[1] : undefined);
    if (linkInner !== undefined) {
      const nested = await rollLinked(linkInner, context, stopped);
      if (nested) {
        rolls.push(...nested.rolls.map((roll) => ({ ...roll, at: roll.at + text.length })));
        stopped.push(...nested.stopped);
        items.push(...nested.items);
        text += nested.text;
      } else {
        text += written;
      }
      continue;
    }

    const formula = code?.replace(DICE_PREFIX, '');
    const parsed = formula === undefined ? null : diceFormula(formula);
    if (!parsed || formula === undefined) {
      text += written;
      continue;
    }
    const total = rollFormula(parsed, context.random).total;
    rolls.push({ formula, total, at: text.length });
    text += String(total);
  }
  return { text: text + cell.slice(last), rolls, stopped, items };
}
