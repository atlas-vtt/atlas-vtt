import type { AbilityTag, FiveEBonus, LayerWord, Rect, ScanFlag } from '../scanTypes';
import { modOf, settleAbility, SLOTS, type AbilityWitness, type Slot } from './abilityScores';
import type { ReadLine } from './lines';
import { Looks, spanOf } from './looks';
import { numberToken, type NumberToken } from './numbers';
import { distance, squash } from './textDistance';

const ABILITIES: readonly string[] = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const ABILITY_TAGS: readonly AbilityTag[] = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'];
/** A number belongs to the anchor nearest to it, if that is within this share of the row's width. */
const NEAR_AN_ANCHOR = 0.05;
/** A number the recogniser read none of is looked for this far to either side of its anchor, as a share of the row's width. */
const EMPTY_SLOT_REACH = 0.028;
/** Pixels kept clear of the words beside a place that is looked at again. */
const CLEAR_OF_A_WORD = 2;
/**
 * How much a second look counts beside the recogniser's reading and the embedded layer's, which
 * count 1 at most. Measured from a half to two, it settled no cell of three books differently: a
 * look decides by confirming a cell, hardly ever by its weight.
 */
const LOOK_WEIGHT = 1;
/** The table's heading line, "MOD SAVE" over each half; the zero is the letter O misread. */
export const TABLE_HEADING = /M[O0]D|SAVE/i;
/** What a second look at one number of the table may read. */
const SEEN_NUMBER = /^[+\-\u2212]?\d{1,2}$/;

/** Where the three numbers of one ability stand, as shares of the row's width. */
type CellAnchors = Readonly<Record<Slot, number>>;
type Cell = Partial<Record<Slot, NumberToken>>;
/** Where the numbers of one ability were read. */
type CellPlaces = Partial<Record<Slot, Rect>>;

export interface AbilityTable {
  /** Strength to Charisma; null where a row was missing. */
  readonly stats: (number | null)[];
  /** The saves that are more than their ability's modifier. */
  readonly saves: FiveEBonus[];
  readonly flags: ScanFlag[];
}

/** A row of the table names at least two abilities. */
export function isAbilityRow(line: ReadLine): boolean {
  const letters = squash(line.text);
  return ABILITY_TAGS.filter((tag) => letters.includes(tag)).length >= 2;
}

/** Where the numbers stand when the table's heading was not read: the layout the books print. */
const PRINTED_ANCHORS: readonly CellAnchors[] = [0, 1, 2].map((group) => ({ score: 0.125 + group * 0.335, mod: 0.185 + group * 0.335, save: 0.262 + group * 0.335 }));

/** The anchors from the heading's own "MOD" and "SAVE", three of each; the score stands as far left of MOD as SAVE stands right. */
function headingAnchors(heading: ReadLine, row: ReadLine): CellAnchors[] | null {
  const share = (word: LayerWord): number => ((word.x0 + word.x1) / 2 - row.left) / row.width;
  const mods = heading.words.filter((word) => /M[O0]D/i.test(word.text)).map(share);
  const saves = heading.words.filter((word) => /SAVE/i.test(word.text)).map(share);
  if (mods.length !== 3 || saves.length !== 3) return null;
  return mods.map((mod, group) => {
    const save = saves[group] ?? mod;
    return { score: mod - (save - mod) * 0.9, mod, save };
  });
}

/** How many letters at a word's start are an ability's tag, which may be misread by a letter; 0 where none is. */
function taggedLead(text: string): number {
  const lead = /^[A-Za-z]{3}/.exec(text)?.[0].toUpperCase();
  return lead && ABILITY_TAGS.some((tag) => distance(tag, lead) <= 1) ? 3 : 0;
}

/**
 * The numbers of one table row by cell and slot, from words with their x, and where each was read:
 * its word, or its share of a word that holds several of them.
 */
function cellsOf(words: readonly LayerWord[], row: ReadLine, anchors: readonly CellAnchors[]): { cells: Cell[]; places: CellPlaces[] } {
  const cells: Cell[] = [{}, {}, {}];
  const places: CellPlaces[] = [{}, {}, {}];
  for (const word of words) {
    // a tag is no number, nor part of the number that ran into it ("CHA18"): its letters would read as digits
    const lead = taggedLead(word.text);
    const pieces = word.text.slice(lead).match(/[A-Za-z]{2,}(?![0-9])|[^0-9A-Za-z\s]*[0-9A-Za-z&\][!|]+/g) ?? [];
    const wordWidth = word.x1 - word.x0;
    const placed: { group: number; slot: Slot; from: number; to: number }[] = [];
    let offset = lead;
    for (const text of pieces) {
      const at = word.text.indexOf(text, offset);
      offset = at + text.length;
      const x = (word.x0 + wordWidth * (at + text.length / 2) / word.text.length - row.left) / row.width;
      const token = numberToken(text);
      if (!token) continue;
      let nearest: { off: number; group: number; slot: Slot } | null = null;
      for (const [group, anchor] of anchors.entries()) {
        for (const slot of SLOTS) {
          const off = Math.abs(anchor[slot] - x);
          if (!nearest || off < nearest.off) nearest = { off, group, slot };
        }
      }
      const cell = nearest ? cells[nearest.group] : undefined;
      if (nearest && cell && nearest.off < NEAR_AN_ANCHOR && !cell[nearest.slot]) {
        cell[nearest.slot] = token;
        placed.push({ group: nearest.group, slot: nearest.slot, from: at / word.text.length, to: offset / word.text.length });
      }
    }
    for (const { group, slot, from, to } of placed) {
      const cellPlaces = places[group];
      if (cellPlaces) cellPlaces[slot] = placed.length === 1 ? word : { ...word, x0: word.x0 + wordWidth * from, x1: word.x0 + wordWidth * to };
    }
  }
  return { cells, places };
}

/**
 * Where a number should stand that the recogniser read none of: around its anchor, with whatever
 * was read there as no number, and clear of the words to either side.
 */
function emptyPlace(row: ReadLine, anchor: number): Rect {
  const centre = row.left + anchor * row.width;
  let x0 = centre - EMPTY_SLOT_REACH * row.width;
  let x1 = centre + EMPTY_SLOT_REACH * row.width;
  const middleOf = (word: Rect): number => (word.x0 + word.x1) / 2;
  const inside = row.words.filter((word) => middleOf(word) >= x0 && middleOf(word) <= x1);
  for (const word of row.words) {
    if (inside.includes(word)) continue;
    if (word.x1 <= centre) x0 = Math.max(x0, word.x1 + CLEAR_OF_A_WORD);
    else if (word.x0 >= centre) x1 = Math.min(x1, word.x0 - CLEAR_OF_A_WORD);
  }
  return { x0: Math.min(x0, ...inside.map((word) => word.x0)), x1: Math.max(x1, ...inside.map((word) => word.x1)), y0: row.y0, y1: row.y1 };
}

/** One ability's numbers as second looks read them, each at the place the recogniser read it or should have; null where none read a number. */
function seenCell(looks: Looks, row: ReadLine, anchors: CellAnchors, places: CellPlaces): AbilityWitness | null {
  const seen: Cell = {};
  for (const slot of SLOTS) {
    const text = (looks.at(spanOf([places[slot] ?? emptyPlace(row, anchors[slot])]))() ?? '').replace(/\s/g, '');
    const token = SEEN_NUMBER.test(text) ? numberToken(text) : null;
    if (token) seen[slot] = token;
  }
  return Object.keys(seen).length ? { ...seen, weight: LOOK_WEIGHT, partial: true } : null;
}

/** A witness counts by how well its own numbers agree with each other: a score with its modifier. */
function weighted(cells: readonly Cell[]): AbilityWitness[] {
  const sound = cells.filter((cell) => cell.score && cell.mod && cell.score.n >= 1 && cell.score.n <= 30 && Math.abs(modOf(cell.score.n)) === cell.mod.n).length;
  const weight = 0.25 + 0.75 * sound / 3;
  return cells.map((cell) => ({ ...cell, weight }));
}

/**
 * Where each ability stands in the table, Strength to Charisma: the words of its row from its tag up
 * to the next tag; null for the abilities of a row whose three tags were not all read, which could
 * only be told apart by guessing.
 */
export function abilityPlaces(table: readonly ReadLine[]): ({ readonly part: number; readonly words: readonly Rect[] } | null)[] {
  const places: ({ part: number; words: Rect[] } | null)[] = [null, null, null, null, null, null];
  table.filter(isAbilityRow).slice(0, 2).forEach((row, rowIndex) => {
    const starts = row.words.flatMap((word, at) => (taggedLead(word.text) > 0 ? [at] : []));
    if (starts.length !== 3) return;
    starts.forEach((start, group) => {
      places[rowIndex * 3 + group] = { part: row.part, words: row.words.slice(start, starts[group + 1] ?? row.words.length) };
    });
  });
  return places;
}

/**
 * The ability table, settled by its arithmetic: each of its two rows holds three abilities, and each
 * cell is read twice, by the recogniser and by the embedded layer. A cell neither of them confirms
 * is looked at again, number by number, and settled over all three readings.
 */
export function readAbilityTable(table: readonly ReadLine[], proficiency: number | null, looks: Looks = new Looks()): AbilityTable {
  const flags: ScanFlag[] = [];
  const stats: (number | null)[] = [null, null, null, null, null, null];
  const saveOf: (number | null)[] = [null, null, null, null, null, null];
  const heading = table.find((line) => (line.text.match(/M[O0]D|SAVE/gi) ?? []).length >= 2 && !isAbilityRow(line));
  const rows = table.filter(isAbilityRow);
  if (rows.length !== 2) flags.push(`table-rows:${rows.length}`);
  rows.slice(0, 2).forEach((row, rowIndex) => {
    const anchors = (heading ? headingAnchors(heading, row) : null) ?? PRINTED_ANCHORS;
    const recognised = cellsOf(row.words, row, anchors);
    const read = weighted(recognised.cells);
    const layer = weighted(cellsOf(row.layerWords, row, anchors).cells);
    for (let group = 0; group < 3; group++) {
      const index = rowIndex * 3 + group;
      const witnesses = [read[group] ?? {}, layer[group] ?? {}];
      let settled = settleAbility(witnesses, proficiency);
      const cellAnchors = anchors[group];
      if (!settled.confirmed && cellAnchors) {
        const seen = seenCell(looks, row, cellAnchors, recognised.places[group] ?? {});
        if (seen) settled = settleAbility([...witnesses, seen], proficiency);
      }
      stats[index] = settled.score;
      saveOf[index] = settled.save;
      const tag = ABILITY_TAGS[index];
      if (settled.flag && tag) flags.push(`${tag}:${settled.flag}`);
    }
  });
  const saves: FiveEBonus[] = [];
  stats.forEach((score, index) => {
    const save = saveOf[index];
    const ability = ABILITIES[index];
    if (score !== null && save != null && ability && save !== modOf(score)) saves.push({ [ability]: save });
  });
  return { stats, saves, flags };
}
