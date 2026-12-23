import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The local PDF corpus (`ATLAS_PDF_CORPUS`, default `~/Github/docs/statblock-importer-corpus`):
 * `corpus.json` lists the books, `goldens/` their truth and `templates/` the vault templates the
 * README describes. Nothing of it is ever committed; without the folder the corpus runs are skipped.
 */

export interface CorpusBook {
  readonly id: string;
  readonly path: string;
  readonly golden: string | null;
  readonly negativeControl: boolean;
}

export interface GoldenStatblock {
  readonly key: string;
  readonly name: string;
  readonly variant: string;
  readonly page: number;
  readonly pages: readonly number[];
  readonly nameBbox?: readonly [number, number, number, number];
  /** The box around the statblock, where the truth's maker drew one. */
  readonly frame?: readonly [number, number, number, number] | null;
  readonly fields: Readonly<Record<string, unknown>>;
  /** Text of the statblock no field of its template holds, by its label. */
  readonly unmapped?: Readonly<Record<string, unknown>>;
}

export interface Golden {
  readonly book: string;
  readonly template: string;
  readonly statblocks: readonly GoldenStatblock[];
  readonly nonStatblocks?: readonly { readonly name: string; readonly page: number }[];
}

/** How the harness reads one book: its templates per variant and the glyphs the GM confirmed. */
export interface HarnessBook {
  readonly templates: Readonly<Record<string, string>>;
  readonly glyphs?: 'offset-digits';
  /** The shipped profile the book should be recognised as (`layout-a` …). */
  readonly profile?: string;
  /** The shipped profile is made from this book's reading after one seed per kind. */
  readonly buildsProfile?: boolean;
  /** A tested book's bar: the share of its statblocks found and of its fields read right, nothing taught. */
  readonly tested?: { readonly found: number; readonly fields: number };
  /** Another edition of a book of the corpus with the same text: left out of the totals. */
  readonly repeats?: boolean;
  /** The live path must match the corpus for this book, which has this many kinds of statblock. */
  readonly live?: { readonly kinds: number };
}

export const DEFAULT_CORPUS = path.join(homedir(), 'Github/docs/statblock-importer-corpus');

export function corpusDir(): string {
  return process.env.ATLAS_PDF_CORPUS ?? DEFAULT_CORPUS;
}

function expand(file: string): string {
  return file.startsWith('~/') ? path.join(homedir(), file.slice(2)) : file;
}

export function corpusBooks(): CorpusBook[] {
  const listing = path.join(corpusDir(), 'corpus.json');
  if (!existsSync(listing)) return [];
  const parsed = JSON.parse(readFileSync(listing, 'utf8')) as { books?: unknown };
  if (!Array.isArray(parsed.books)) return [];
  return parsed.books.flatMap((entry: unknown): CorpusBook[] => {
    if (typeof entry !== 'object' || entry === null) return [];
    const book = entry as Record<string, unknown>;
    if (typeof book.id !== 'string' || typeof book.path !== 'string') return [];
    const file = expand(book.path);
    if (!existsSync(file)) return [];
    return [{
      id: book.id,
      path: file,
      golden: typeof book.golden === 'string' ? path.join(corpusDir(), book.golden) : null,
      negativeControl: book.negativeControl === true,
    }];
  });
}

/** The book of the listing with this hash, wherever its PDF lies now; null where none has it. */
export function corpusBookOf(sha256: string): Pick<CorpusBook, 'id' | 'golden'> | null {
  const listing = path.join(corpusDir(), 'corpus.json');
  if (!existsSync(listing)) return null;
  const parsed = JSON.parse(readFileSync(listing, 'utf8')) as { books?: readonly { readonly id?: unknown; readonly sha256?: unknown; readonly golden?: unknown }[] };
  const book = (parsed.books ?? []).find((entry) => entry.sha256 === sha256);
  if (!book || typeof book.id !== 'string') return null;
  return { id: book.id, golden: typeof book.golden === 'string' ? path.join(corpusDir(), book.golden) : null };
}

/** The PDFs of a folder the listing knows, matched to it by hash whatever their file names. */
export function folderBooks(folder: string): CorpusBook[] {
  return readdirSync(folder).filter((file) => file.toLowerCase().endsWith('.pdf')).flatMap((file) => {
    const pdf = path.join(folder, file);
    const book = corpusBookOf(createHash('sha256').update(readFileSync(pdf)).digest('hex'));
    return book ? [{ ...book, path: pdf, negativeControl: false }] : [];
  });
}

export function loadGolden(book: Pick<CorpusBook, 'golden'>): Golden | null {
  if (!book.golden || !existsSync(book.golden)) return null;
  return JSON.parse(readFileSync(book.golden, 'utf8')) as Golden;
}

/** `harness.json` in the corpus folder: which templates each book reads into. */
export function harnessBook(id: string): HarnessBook | null {
  const file = path.join(corpusDir(), 'harness.json');
  if (!existsSync(file)) return null;
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<string, HarnessBook>;
  return parsed[id] ?? null;
}

/** The ids of the corpus's vault templates. */
export function corpusTemplateIds(): string[] {
  const folder = path.join(corpusDir(), 'templates');
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((file) => file.endsWith('.atlastemplate')).map((file) => path.basename(file, '.atlastemplate')).sort();
}

/** A vault template of the corpus (`templates/<id>.atlastemplate`), as JSON text. */
export function corpusTemplate(id: string): string | null {
  const file = path.join(corpusDir(), 'templates', `${id}.atlastemplate`);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}
