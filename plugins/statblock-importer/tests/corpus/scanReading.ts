import type { ScanSource } from '../../src/scan/scanBook';
import type { Rect, ScanBox } from '../../src/scan/scanTypes';
import type { BoxScanner } from '../../src/scanJob/boxScanner';
import { regionOf } from '../../src/scanJob/fieldRegions';
import { createScanReader } from '../../src/scanJob/scanEngine';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { ReaderPages, ReadingOutcome } from '../../src/scanJob/reading/statblockReader';
import { keyOf } from '../scan/goldenScore';
import type { KnownDifferences } from './knownDifferences';
import { cachedBook, type CachedBook } from './scanCorpus';

/**
 * A scanned book of the corpus read by the scan reader the plugin builds, as a job drives it, with
 * the boxes its scan found and recognised once (`scanCorpus.ts`) handed on in the recogniser's
 * place. What is scored is the reader's outcome: the values a book's notes are written from, its
 * doubts and the places the values were read.
 */

const NO_PICTURES = (): Promise<never> => Promise.reject(new Error('The boxes were recognised once: no page is drawn again.'));

/** The book's pages as a job hands them to the reader; the pages' pictures were recognised once, and only their text layer is read again. */
function cachedPages(book: CachedBook): ScanSource {
  return {
    pageCount: () => book.pages.length,
    pageSize: (page) => ({ width: book.pages[page]?.w ?? 0, height: book.pages[page]?.h ?? 0 }),
    layerLines: (page) => Promise.resolve(book.layers[page] ?? []),
    renderGray: NO_PICTURES,
  };
}

/** A box's place in page units, as a statblock keeps it. */
function pageRect(box: ScanBox): Rect {
  const scale = box.scale > 0 ? box.scale : 1;
  return { x0: box.rect.x0 / scale, y0: box.rect.y0 / scale, x1: box.rect.x1 / scale, y1: box.rect.y1 / scale };
}

/**
 * The kept boxes, handed on page by page as the plugin's scanner hands on what it found: each page's
 * text layer read on the way, as the search for boxes reads every page's, and the pages told.
 */
function replayScanner(boxes: readonly ScanBox[]): BoxScanner {
  return {
    async *scan(source, options) {
      for (let page = options.from?.page ?? 0; page < source.pageCount(); page++) {
        options.signal?.throwIfAborted();
        options.onPage?.(page);
        await source.layerLines(page);
        yield* boxes.filter((box) => box.page === page);
        options.onPageDone?.(page, options.from?.widths ?? []);
      }
    },
    scanAt: (_source, page, rect) => {
      const found = boxes.find((box) => box.page === page && JSON.stringify(pageRect(box)) === JSON.stringify(rect));
      return Promise.resolve(found ?? null);
    },
  };
}

/** The reader's outcome for a book whose boxes were found and recognised already, read from its pages' text layers. */
export function readKeptBoxes(boxes: readonly ScanBox[], source: ScanSource): Promise<ReadingOutcome> {
  const pages: ReaderPages = { ...source, worker: { call: NO_PICTURES }, skipped: [] };
  const progress = { onPage: (): void => undefined, onFound: (): void => undefined };
  return createScanReader(replayScanner(boxes)).read(pages, new AbortController().signal, progress, null);
}

/** The reader's outcome for a book of the corpus. */
export function readCachedBook(name: string): Promise<ReadingOutcome> {
  const book = cachedBook(name);
  return readKeptBoxes(book.boxes, cachedPages(book));
}

/** The kept box a statblock was read from: the first of its page at its place. */
export function boxOf(name: string, statblock: Pick<ReadStatblock, 'page' | 'rect'>): ScanBox | undefined {
  const [x0, y0, x1, y1] = statblock.rect;
  return cachedBook(name).boxes.find((box) => box.page === statblock.page && JSON.stringify(pageRect(box)) === JSON.stringify({ x0, y0, x1, y1 }));
}

/** How many statblocks carry a doubt of each family ("CHA:doubtful" is of the family "CHA"), and how many carry none. */
export function doubtSummary(statblocks: readonly Pick<ReadStatblock, 'doubts'>[]): { clear: number; families: Record<string, number> } {
  const families: Record<string, number> = {};
  for (const statblock of statblocks) {
    for (const family of new Set(statblock.doubts.map(({ flag }) => flag.split(':')[0] ?? flag))) families[family] = (families[family] ?? 0) + 1;
  }
  return { clear: statblocks.filter((statblock) => statblock.doubts.length === 0).length, families: Object.fromEntries(Object.entries(families).sort(([a], [b]) => a.localeCompare(b))) };
}

/** How many of the statblocks' values have a place on the page the reading kept, of how many values. */
export function placedValues(statblocks: readonly ReadStatblock[]): { placed: number; values: number } {
  const keys = statblocks.flatMap((statblock) => Object.keys(statblock.fields).map((key) => regionOf(statblock, key) !== null));
  return { placed: keys.filter(Boolean).length, values: keys.length };
}

type Fields = Readonly<Record<string, unknown>>;

/** The abilities in the order of the table, as the 5E 2024 template keys their saves. */
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];

/** The skills as the statblocks print them, by the key the truth gives them. */
const SKILL_NAMES: Readonly<Record<string, string>> = {
  acrobatics: 'Acrobatics', animal_handling: 'Animal Handling', arcana: 'Arcana', athletics: 'Athletics', deception: 'Deception', history: 'History',
  insight: 'Insight', intimidation: 'Intimidation', investigation: 'Investigation', medicine: 'Medicine', nature: 'Nature', perception: 'Perception',
  performance: 'Performance', persuasion: 'Persuasion', religion: 'Religion', sleight_of_hand: 'Sleight of Hand', stealth: 'Stealth', survival: 'Survival',
};

function bonuses(value: unknown): [string, unknown][] {
  return Array.isArray(value) ? value.flatMap((bonus) => (typeof bonus === 'object' && bonus !== null ? Object.entries(bonus) : [])) : [];
}

/**
 * A statblock of the truth as a note of Atlas's 5E 2024 template holds it, from the template's
 * rules and not from the reader's code: every ability with a score has its save (the one printed,
 * else its modifier), skills are keyed by their printed names, and dice carry a plain minus.
 */
export function asNote(fields: Fields): Fields {
  const note: Record<string, unknown> = { ...fields };
  const { stats } = fields;
  delete note.saves;
  if (Array.isArray(stats)) {
    const printed = new Map(bonuses(fields.saves));
    note.saves = Object.fromEntries(ABILITIES.flatMap((ability, at) => {
      const score: unknown = stats[at];
      return typeof score === 'number' ? [[ability, printed.get(ability) ?? Math.floor((score - 10) / 2)]] : [];
    }));
  }
  if (fields.skillsaves !== undefined) note.skillsaves = Object.fromEntries(bonuses(fields.skillsaves).map(([skill, bonus]) => [SKILL_NAMES[skill] ?? skill, bonus]));
  if (typeof fields.hit_dice === 'string') note.hit_dice = fields.hit_dice.replace(/\u2212/g, '-');
  return note;
}

/** The truth's statblocks as notes of the 5E 2024 template hold them (`asNote`). */
export function noteTruth(truth: ReadonlyMap<string, Fields>): Map<string, Fields> {
  return new Map([...truth].map(([name, fields]) => [name, asNote(fields)]));
}

/**
 * The known differences with what the page prints shaped as notes hold it: a field's printed value
 * stands in the truth's statblock, and the field is taken from that statblock as a note holds it (a
 * printed saving throw becomes the saves of every ability). A printed field of an entry, or of
 * nothing, stays as written.
 */
export function noteKnown(known: KnownDifferences | null, truth: ReadonlyMap<string, Fields>): KnownDifferences | null {
  if (!known) return null;
  return {
    ...known,
    differences: known.differences.map((difference) => {
      const fields = truth.get(keyOf(difference.statblock));
      if (!fields || difference.printed === undefined || difference.printed === null || /[.#+]/.test(difference.field)) return difference;
      return { ...difference, printed: asNote({ ...fields, [difference.field]: difference.printed })[difference.field] ?? null };
    }),
  };
}
