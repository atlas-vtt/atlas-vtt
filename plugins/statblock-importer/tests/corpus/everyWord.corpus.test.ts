import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FieldValue, StatblockTemplate, TemplateBlock } from '../../src/atlasModel/statblocks/model/templateTypes';
import { fieldsShownBy, flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import { readSchema, type SchemaFrame } from '../../src/bookSchema/bookSchema';
import { bookTemplates } from '../../src/bookSchema/bookTemplates';
import { wordsIn } from '../../src/bookSchema/frameFit';
import { frameRows, type GlyphsOf } from '../../src/bookSchema/frameWords';
import { withMarks } from '../../src/bookSchema/marks';
import { textOf } from '../../src/bookSchema/printedLines';
import { BUILT_IN_PROFILES } from '../../src/profiles/builtIn';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import { textSourceOf } from '../../src/textReader/ocr/textSource';
import { layOutTextBook, type TextPages } from '../../src/textReader/readTextBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { unknownBooks } from './unknownTruth';

/**
 * Every word that stands in a statblock's frame is shown by its sheet, for every statblock of every book with a truth:
 * the unknown books, and the folders of books `ATLAS_STATBLOCK_SETS` names (`truth/*.json` beside their PDFs, split by
 * `:`). The sheet is read here from template and note alone, not by the engine's own check.
 */

interface Book { readonly name: string; readonly pdf: string; readonly sha256: string | null; readonly frames: readonly SchemaFrame[] }
interface TruthFile { readonly book: string; readonly pdf: string; readonly sha256: string; readonly pageBase: number; readonly statblocks: readonly { readonly optional: string | null; readonly frames: SchemaFrame['parts'] }[] }

const only = (process.env.ATLAS_UNKNOWN_BOOKS ?? '').split(',').filter(Boolean);

function setBooks(folder: string): Book[] {
  return readdirSync(path.join(folder, 'truth')).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(readFileSync(path.join(folder, 'truth', file), 'utf8')) as TruthFile).map((truth) => ({
    name: truth.book, pdf: path.join(folder, truth.pdf), sha256: truth.sha256,
    frames: truth.statblocks.filter((statblock) => !statblock.optional).map(({ frames }) => ({ parts: frames.map((part) => ({ ...part, page: part.page - truth.pageBase })) })),
  }));
}

const books: Book[] = [
  ...unknownBooks(only).map((truth): Book => ({ name: truth.hash, pdf: truth.pdf, sha256: null, frames: truth.statblocks.map(({ parts }) => ({ parts })) })),
  ...(process.env.ATLAS_STATBLOCK_SETS ?? '').split(':').filter((folder) => folder && existsSync(path.join(folder, 'truth'))).flatMap(setBooks),
];

const wordsOf = (text: string): string[] => text.normalize('NFKC').toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];

function counted(texts: readonly string[]): Map<string, number> {
  const words = new Map<string, number>();
  for (const word of texts.flatMap(wordsOf)) words.set(word, (words.get(word) ?? 0) + 1);
  return words;
}

function textsIn(value: FieldValue | undefined): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((each) => textsIn(each as FieldValue));
  if (typeof value === 'object') return Object.entries(value).flatMap(([key, each]) => [key === 'name' || key === 'desc' ? '' : key, ...textsIn(each as FieldValue)]);
  return [String(value)];
}

/** What a reader of the sheet sees, block by block. */
function sheetTexts(template: StatblockTemplate, fields: Readonly<Record<string, FieldValue>>): string[] {
  const held = (key: string): boolean => textsIn(fields[key]).join('') !== '';
  return flattenReadingOrder(template.layout.blocks).filter((block) => !block.showWhen || held(block.showWhen.field)).flatMap((block: TemplateBlock) => {
    if (block.type === 'heading') return [block.text];
    const keys = fieldsShownBy(block).filter(held);
    const named = template.fields.filter((field) => keys.includes(field.key));
    return keys.length === 0 ? [] : [('heading' in block && block.heading) || '', ...named.flatMap((field) => [field.label, ...(field.slots ?? []), ...(field.entry?.extras ?? []).map((extra) => extra.label), ...textsIn(fields[field.key])])];
  });
}

/** The frame's words as printed, each place once: a page may draw a word twice, and two parts of a frame may overlap. */
function printedIn(lines: Parameters<typeof wordsIn>[0], frames: readonly SchemaFrame[], glyphs: GlyphsOf): string[] {
  return withMarks(wordsIn(lines, frames, glyphs).map(frameRows)).map((rows) => {
    const places = new Set<string>();
    return textOf(rows.flatMap((row) => row.words).filter((word) => {
      const place = `${word.page} ${word.x0.toFixed(1)} ${word.y0.toFixed(1)}`;
      const fresh = !places.has(place) && !word.symbol;
      places.add(place);
      return fresh;
    }));
  });
}

/** Off by one letter: a label one statblock spells otherwise shows as its siblings spell it. */
const spelled = (word: string, other: string): boolean => word !== other && Math.abs(word.length - other.length) <= 1 && word.length > 3 && (word.startsWith(other.slice(0, -1)) || other.startsWith(word.slice(0, -2)));

describe.skipIf(books.length === 0)('every word of the frame is on the sheet', () => {
  it.each(books.map((book) => [book.name, book] as const))('%s', async (_, book) => {
    const bytes = new Uint8Array(readFileSync(book.pdf));
    const opened = openMupdf((await loadMupdf()).mupdf, { bytes, sha256: book.sha256 ?? '' });
    if (opened.kind !== 'opened') throw new Error(opened.kind);
    const { source } = opened;
    const info = source.info();
    // A scan has no words of its own.
    if (textSourceOf(info) === 'ocr' || book.frames.length === 0) return;
    const pages: TextPages = { count: info.pageCount, read: (page, use) => use(source.page(page)) };
    const laidOut = await layOutTextBook(pages, { profiles: BUILT_IN_PROFILES, skip: [], ocr: null }, async () => undefined);
    const teaching = new TeachingBook(laidOut);
    const glyphs: GlyphsOf = (page, span) => teaching.glyphs(page)?.spans[span]?.glyphs?.map(({ text, box }) => [text, box[0], box[2]] as const) ?? null;
    const { blocks, tokens } = readSchema(laidOut.lines, book.frames, glyphs);
    const { templates, statblocks } = bookTemplates('Book', blocks, {}, () => 0.5, tokens);
    const lost = printedIn(laidOut.lines, book.frames, glyphs).flatMap((print, at) => {
      const own = statblocks[at];
      const template = templates[own?.template ?? -1];
      if (!own || !template) return [`${at}: no sheet`];
      const shown = counted(sheetTexts(template, own.fields));
      const [first] = wordsOf(print);
      const halves = new Set(wordsOf(print));
      return [...counted([print])].filter(([word, count]) => {
        const seen = shown.get(word) ?? 0;
        // A list's number before the name is none of its words; the names over a table set twice side by side stand once.
        if (seen >= count || (word === first && /^\d+$/.test(word)) || (seen > 0 && !/\d/.test(word))) return false;
        // "Thun-" over "der" in the cell of a table shows as the one word it is.
        return ![...shown.keys()].some((other) => spelled(word, other) || (halves.has(word) && other.length > word.length && (other.startsWith(word) || other.endsWith(word)) && halves.has(other.startsWith(word) ? other.slice(word.length) : other.slice(0, -word.length))));
      }).map(([word]) => `${at}: ${word}`);
    });
    source.close();
    expect(lost).toEqual([]);
  });
});
