import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import { corpusDir } from './corpusBooks';
import { BOOK_UNSCORED } from './unknownUnscored';

/**
 * The truth of the books no shipped profile knows, made outside our reader (`text-lab/unknown/` in
 * the corpus folder: `truth/<hash8>.json` beside `pdfs/<hash8>.pdf`; its README says how each was
 * made and checked). A statblock is its required parts in reading order (the name through the last
 * stat line), extras that belong to it but need not be taken (its prose, prices, art captions), the
 * names it may be read as and the values its template holds. An optional statblock is a look-alike
 * that counts neither as found nor as junk. A book with no statblocks is a control: anything found
 * in it is junk. A truth may cover only some pages (`"coverage": "pages"`): every statblock on them
 * is listed and nothing is known of the others, so what lies wholly off them is not judged. Nothing
 * of a book is committed.
 */

export interface UnknownStatblock {
  readonly id: string;
  /** Accepted names, the first as printed in the statblock's heading. */
  readonly names: readonly string[];
  readonly parts: readonly BoxPart[];
  readonly extras: readonly BoxPart[];
  /** Why it is a look-alike; null for a statblock the user wants. */
  readonly optional: string | null;
  /** Values by template key; a key in `anyOf` holds its accepted readings instead. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly anyOf: Readonly<Record<string, readonly unknown[]>>;
  /** Its notes say some of what it prints was not scored, so a key it lacks may be printed there. */
  readonly unscored: boolean;
}

export interface UnknownBook {
  readonly hash: string;
  readonly pdf: string;
  /** The template the statblocks' values are keyed for. */
  readonly template: string;
  /** The game system, as the truth's maker labels it; only printed. */
  readonly system: string | null;
  /** The pages the truth covers; null where it covers the whole book. */
  readonly covered: ReadonlySet<number> | null;
  /** Keys its makers' book-level notes leave unscored on every statblock (`BOOK_UNSCORED`). */
  readonly unscoredKeys: ReadonlySet<string>;
  readonly statblocks: readonly UnknownStatblock[];
}

export const UNKNOWN_DIR = path.join(corpusDir(), 'text-lab', 'unknown');
/** User templates a truth may key its values for where no built-in fits; only this suite offers them. */
export const UNKNOWN_TEMPLATES = path.join(UNKNOWN_DIR, 'templates');

/** How a truth's maker notes what a statblock prints and they left out (`truth-brief.md`: "list what you did not score in the notes"). */
const UNSCORED = /not scored|only the name is scored/i;

function parts(value: unknown): BoxPart[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((part: unknown): BoxPart[] => {
    const { page, rect } = (part ?? {}) as { page?: unknown; rect?: unknown };
    if (typeof page !== 'number' || !Array.isArray(rect) || rect.length !== 4 || !rect.every((side) => typeof side === 'number')) return [];
    return [{ page, rect: [rect[0], rect[1], rect[2], rect[3]] as BoxPart['rect'] }];
  });
}

function statblockOf(value: unknown): UnknownStatblock | null {
  const raw = (value ?? {}) as Record<string, unknown>;
  const names = Array.isArray(raw.names) ? raw.names.filter((name): name is string => typeof name === 'string') : [];
  const required = parts(raw.parts);
  if (typeof raw.id !== 'string' || names.length === 0 || required.length === 0) return null;
  return {
    id: raw.id,
    names,
    parts: required,
    extras: parts(raw.extras),
    optional: typeof raw.optional === 'string' ? raw.optional : null,
    fields: (raw.fields ?? {}) as Record<string, unknown>,
    anyOf: (raw.anyOf ?? {}) as Record<string, unknown[]>,
    unscored: Array.isArray(raw.notes) && raw.notes.some((note) => typeof note === 'string' && UNSCORED.test(note)),
  };
}

function coveredOf(hash: string, raw: { coverage?: unknown; pages?: unknown }): ReadonlySet<number> | null {
  if (raw.coverage === undefined || raw.coverage === 'full') return null;
  const pages = Array.isArray(raw.pages) ? raw.pages : [];
  if (raw.coverage !== 'pages' || pages.length === 0 || !pages.every((page) => Number.isInteger(page))) throw new Error(`${hash}: coverage must be "full", or "pages" with a list of page numbers`);
  return new Set(pages as number[]);
}

/** Whether boxes lie on a page the truth covers, so the truth can judge them. */
export function onCovered(book: Pick<UnknownBook, 'covered'>, parts: readonly BoxPart[]): boolean {
  const { covered } = book;
  return covered === null || parts.some((part) => covered.has(part.page));
}

/** The books with a truth whose PDF is on this machine, by hash. */
export function unknownBooks(only: readonly string[] = []): UnknownBook[] {
  const folder = path.join(UNKNOWN_DIR, 'truth');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((file) => file.endsWith('.json')).sort().flatMap((file): UnknownBook[] => {
    const hash = path.basename(file, '.json');
    const pdf = path.join(UNKNOWN_DIR, 'pdfs', `${hash}.pdf`);
    if (!existsSync(pdf) || (only.length > 0 && !only.includes(hash))) return [];
    const raw = JSON.parse(readFileSync(path.join(folder, file), 'utf8')) as { template?: unknown; system?: unknown; coverage?: unknown; pages?: unknown; statblocks?: unknown };
    const statblocks = Array.isArray(raw.statblocks) ? raw.statblocks.flatMap((entry) => statblockOf(entry) ?? []) : [];
    const covered = coveredOf(hash, raw);
    const outside = statblocks.find((statblock) => !onCovered({ covered }, statblock.parts));
    if (outside) throw new Error(`${hash}: ${outside.id} lies on no page the truth covers`);
    return [{ hash, pdf, template: typeof raw.template === 'string' ? raw.template : '', system: typeof raw.system === 'string' ? raw.system : null, covered, unscoredKeys: new Set(BOOK_UNSCORED[hash] ?? []), statblocks }];
  });
}

/** The statblocks the user wants. */
export function wanted(book: UnknownBook): UnknownStatblock[] {
  return book.statblocks.filter((statblock) => statblock.optional === null);
}
