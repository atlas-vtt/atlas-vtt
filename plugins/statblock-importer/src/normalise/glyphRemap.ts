import type { GlyphKey, GlyphMark, GlyphRemap } from '../pipeline/analysisTypes';

/**
 * Glyphs whose text the file does not tell: private-use code points (one book's digits at
 * U+E540 + n), control codes (a line-end hyphen drawn as U+0002) and glyphs without Unicode
 * (U+FFFD, identified by glyph id). They are collected per font and code, replaced where the
 * book mapping has a rule for them, and marked where it has none.
 */

export type SuspectKind = 'private-use' | 'control' | 'unmapped';

export const REPLACEMENT = 0xfffd;

/** Control codes that are only layout: read as a space. */
const LAYOUT_CONTROLS = new Set([0x09, 0x0a, 0x0d]);

export function suspectKind(code: number): SuspectKind | null {
  if (code === REPLACEMENT) return 'unmapped';
  if ((code >= 0xe000 && code <= 0xf8ff) || code >= 0xf0000) return 'private-use';
  if ((code < 0x20 && !LAYOUT_CONTROLS.has(code)) || (code >= 0x7f && code <= 0x9f)) return 'control';
  return null;
}

export function isLayoutControl(code: number): boolean {
  return LAYOUT_CONTROLS.has(code);
}

export function glyphKeyId(key: GlyphKey): string {
  return `${key.font}|${key.space}|${key.code}`;
}

export interface SuspectGlyph extends GlyphKey {
  readonly kind: SuspectKind;
  count: number;
  /** The first pages it occurs on, at most `SUSPECT_PAGES`. */
  readonly pages: number[];
}

export const SUSPECT_PAGES = 8;

export type SuspectInventory = Map<string, SuspectGlyph>;

export function countSuspect(inventory: SuspectInventory, key: GlyphKey, kind: SuspectKind, page: number): void {
  const id = glyphKeyId(key);
  const entry = inventory.get(id) ?? { ...key, kind, count: 0, pages: [] };
  entry.count++;
  if (entry.pages.length < SUSPECT_PAGES && !entry.pages.includes(page)) entry.pages.push(page);
  inventory.set(id, entry);
}

export function mergeInventories(inventories: Iterable<readonly SuspectGlyph[]>): SuspectGlyph[] {
  const merged: SuspectInventory = new Map();
  for (const list of inventories) {
    for (const glyph of list) {
      const id = glyphKeyId(glyph);
      const entry = merged.get(id) ?? { ...glyph, count: 0, pages: [] };
      entry.count += glyph.count;
      for (const page of glyph.pages) if (entry.pages.length < SUSPECT_PAGES && !entry.pages.includes(page)) entry.pages.push(page);
      merged.set(id, entry);
    }
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || glyphKeyId(a).localeCompare(glyphKeyId(b)));
}

export type RemapTable = ReadonlyMap<string, string>;

export function remapTable(remaps: readonly GlyphRemap[]): RemapTable {
  return new Map(remaps.map((remap) => [glyphKeyId(remap), remap.text]));
}

export interface RemappedText {
  readonly text: string;
  readonly marks: readonly GlyphMark[];
}

const SOFT_HYPHEN = 0xad;

/**
 * Each raw character of `chars` (indices into `raw`) as the reading takes it, in order: `put` hears its index, the text
 * put in its place ('' for one dropped) and, for a suspect with no rule, its key. A suspect with a rule gives the
 * rule's text; a layout control reads as a space. A soft hyphen is kept only at the end of the span, where it may break
 * a word across lines (the hyphen rule joins it); anywhere else it is invisible and dropped.
 */
function eachRemapped(raw: string, chars: readonly number[], font: string, table: RemapTable, gidAt: (index: number) => number | undefined, put: (index: number, text: string, mark: GlyphKey | null) => void): void {
  const last = [...chars].reverse().find((index) => (raw[index] ?? ' ').trim() !== '');
  for (const index of chars) {
    const char = raw[index] ?? '';
    const code = char.charCodeAt(0);
    if (code === SOFT_HYPHEN && index !== last) {
      put(index, '', null);
      continue;
    }
    if (isLayoutControl(code)) {
      put(index, ' ', null);
      continue;
    }
    const kind = suspectKind(code);
    if (!kind) {
      put(index, char, null);
      continue;
    }
    const gid = kind === 'unmapped' ? gidAt(index) : undefined;
    const key: GlyphKey = gid === undefined ? { font, space: 'unicode', code } : { font, space: 'gid', code: gid };
    const replacement = table.get(glyphKeyId(key));
    put(index, replacement ?? char, replacement === undefined ? key : null);
  }
}

/** A span's text from its raw characters `chars` (indices into `raw`), suspects with a rule replaced and the others marked. `gidAt` gives the glyph id of an unmapped character. */
export function remapChars(raw: string, chars: readonly number[], font: string, table: RemapTable, gidAt: (index: number) => number | undefined): RemappedText {
  let text = '';
  const marks: GlyphMark[] = [];
  eachRemapped(raw, chars, font, table, gidAt, (_index, piece, mark) => {
    if (mark) marks.push({ ...mark, index: text.length });
    text += piece;
  });
  return { text, marks };
}

/** What each character of `raw` gives the span's text (`remapChars`), by its index: '' for one the reading drops or does not keep. */
export function remappedPieces(raw: string, chars: readonly number[], font: string, table: RemapTable, gidAt: (index: number) => number | undefined): string[] {
  const pieces = Array.from({ length: raw.length }, () => '');
  eachRemapped(raw, chars, font, table, gidAt, (index, piece) => {
    pieces[index] = piece;
  });
  return pieces;
}
