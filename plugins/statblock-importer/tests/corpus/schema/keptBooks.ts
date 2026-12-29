import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { StatblockTemplate } from '../../../src/atlasModel/statblocks/model/templateTypes';
import type { Glyph, GlyphsOf } from '../../../src/bookSchema/frameWords';
import type { BookLine } from '../../../src/detect/detectTypes';
import type { BoxPart } from '../../../src/textReader/teach/boxes/boxTypes';
import { templateOf } from '../unknownScore';
import { unknownBooks, wanted, type UnknownBook, type UnknownStatblock } from '../unknownTruth';
import { tokensWanted, type TokenWanted } from './tokenTruth';
import { atomsOf, type Atom, type PrintedLabels } from './truthAtoms';

/** The books as `schemaDump` kept them, with their truth, its patches and the labels each book prints (`ATLAS_SCHEMA_DIR`). */

export interface KeptFrame { readonly parts: readonly BoxPart[]; readonly fields: Record<string, unknown>; readonly doubts: readonly string[] }
export interface RawSpan { text: string; bbox: number[]; size: number; invisible: boolean; xs: [number, number][] }
export interface Cache {
  readonly lines: BookLine[];
  readonly frames: Record<string, KeptFrame[]>;
  readonly oracle: KeptFrame[];
  readonly raw: Record<string, { spans: RawSpan[] }>;
  readonly glyphs: Record<string, (Glyph[] | null)[] | null>;
  readonly truth?: { template: string; statblocks: UnknownStatblock[] };
}

/** One statblock as the scoring needs it, whatever its truth's format. */
export interface Target {
  readonly id: string;
  readonly parts: readonly BoxPart[];
  readonly extras: readonly BoxPart[];
  readonly atoms: readonly (readonly (readonly Atom[])[])[];
  readonly tokens: TokenWanted;
}

/** A book as readers read it and as it is scored. */
export interface ScoredBook {
  readonly hash: string;
  readonly lines: readonly BookLine[];
  readonly glyphs: GlyphsOf;
  readonly targets: readonly Target[];
  readonly raw: Cache['raw'];
}

export interface KeptBook extends ScoredBook {
  readonly book: UnknownBook;
  readonly truths: readonly UnknownStatblock[];
  readonly template: StatblockTemplate | null;
  readonly labels: PrintedLabels;
  /** Today's readings: with each statblock's true frame, and at the frames found after so many boxes. */
  readonly today: readonly KeptFrame[];
  readonly found: Readonly<Record<string, readonly KeptFrame[]>>;
}

/** The targets of a book's truths, a value's printed labels being those given for its key. */
export function targetsOf(truths: readonly UnknownStatblock[], template: StatblockTemplate | null, labels: PrintedLabels): Target[] {
  return truths.map((truth) => ({ id: truth.id, parts: truth.parts, extras: truth.extras, atoms: atomsOf(truth, template, labels), tokens: tokensWanted(truth) }));
}

const BASE = process.env.ATLAS_SCHEMA_DIR ?? '';
const json = <T>(file: string): T => JSON.parse(readFileSync(path.join(BASE, file), 'utf8')) as T;

interface Patch { readonly fields?: Record<string, unknown>; readonly add?: Record<string, unknown>; readonly anyOf?: Record<string, unknown[]> }

/** `fields` takes the place of the truth's values, `add` and `anyOf` go on top of them. */
function patched(truth: UnknownStatblock, patch: Patch | undefined): UnknownStatblock {
  if (!patch) return truth;
  const fields = { ...(patch.fields ?? truth.fields), ...patch.add };
  const anyOf = { ...(patch.fields ? {} : truth.anyOf), ...patch.anyOf };
  for (const key of Object.keys(patch.anyOf ?? {})) delete fields[key];
  return { ...truth, fields, anyOf };
}

export function keptBook(hash: string): KeptBook {
  const cache = json<Cache>(`cache/${hash}.json`);
  const book = cache.truth ? { hash, pdf: '', system: null, covered: null, unscoredKeys: new Set<string>(), ...cache.truth } : unknownBooks([hash])[0];
  if (!book) throw new Error(`no truth for ${hash}`);
  const patches = json<Record<string, Record<string, Patch>>>('truth-patches.json');
  const labels = json<Record<string, PrintedLabels | string>>(process.env.ATLAS_SCHEMA_LABELS ?? 'labels.json');
  const own = labels[hash];
  const truths = wanted(book).map((truth) => patched(truth, patches[hash]?.[truth.id]));
  const template = templateOf(book.template);
  const printed = typeof own === 'string' ? labels[own] as PrintedLabels : own ?? {};
  return {
    hash, book, lines: cache.lines, glyphs: (page, span) => cache.glyphs[page]?.[span] ?? null,
    truths, template, labels: printed, targets: targetsOf(truths, template, printed),
    today: cache.oracle, found: cache.frames, raw: cache.raw,
  };
}

const inside = (parts: readonly BoxPart[], page: number, x: number, y: number): boolean => parts.some(({ page: own, rect }) => own === page && x >= rect[0] && x <= rect[2] && y >= rect[1] && y <= rect[3]);

export interface PrintedWord { readonly text: string; readonly page: number; readonly x0: number; readonly x1: number; readonly y0: number; readonly y1: number }

/** The page's own words inside the frame, as the PDF gives them, by line; a gap wider than the text parts neighbours. */
export function printedWords(raw: Cache['raw'], parts: readonly BoxPart[]): PrintedWord[][] {
  const lines: PrintedWord[][] = [];
  const seen = new Set<string>();
  for (const page of new Set(parts.map((part) => part.page))) for (const span of raw[page]?.spans ?? []) {
    if (span.invisible) continue;
    const [y0, y1] = [span.bbox[1] ?? 0, span.bbox[3] ?? 0];
    const y = (y0 + y1) / 2;
    for (const match of span.text.matchAll(/\S+/g)) {
      const from = [...span.text.slice(0, match.index)].length;
      const x0 = span.xs[from]?.[0] ?? span.bbox[0] ?? 0;
      const x1 = span.xs[from + [...match[0]].length - 1]?.[1] ?? span.bbox[2] ?? 0;
      const key = `${match[0]}:${Math.round(x0 / 2)}:${Math.round(y / 2)}`;
      if (!inside(parts, page, (x0 + x1) / 2, y) || seen.has(key)) continue;
      seen.add(key);
      const last = lines.at(-1)?.at(-1);
      const word = { text: match[0], page, x0, x1, y0, y1 };
      if (last && Math.abs((last.y0 + last.y1) / 2 - y) < 0.3 * span.size && x0 - last.x1 < 0.8 * span.size && x0 >= last.x0) lines.at(-1)?.push(word);
      else lines.push([word]);
    }
  }
  return lines;
}

export const printedLines = (raw: Cache['raw'], parts: readonly BoxPart[]): string[][] => printedWords(raw, parts).map((line) => line.map((word) => word.text));
