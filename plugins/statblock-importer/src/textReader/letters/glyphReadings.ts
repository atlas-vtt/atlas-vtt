import type { OcrTextLine, OcrTextPage, OcrTextWord } from '../ocr/ocrText';
import { glyphId, type DrawnGlyph } from './drawnGlyphs';

/**
 * What our recogniser reads for each glyph of a letterless font: its words are laid over the glyphs drawn under them, and
 * where a word has as many letters as glyphs, each glyph is told one letter. A glyph that stands between words is a space;
 * one glyph for several letters ("fi") is told what the letters around it leave.
 */

/** How often each text was read for a glyph, by `glyphId`. */
export type GlyphReadings = Map<string, Map<string, number>>;

export const SPACE = ' ';
const LONGEST_LIGATURE = 3;

/** Marks a recogniser takes for one another, and which mean the same in a statblock. */
const ALIKE: readonly (readonly [RegExp, string])[] = [[/[\u2018\u2019\u201a`\u00b4]/g, '\''], [/[\u201c\u201d\u201e]/g, '"'], [/[\u2010-\u2015\u2212]/g, '-']];
const plain = (text: string): string => ALIKE.reduce((out, [marks, mark]) => out.replace(marks, mark), text);

/** A word of the recogniser and the glyphs under it, left to right. */
interface ReadWord { readonly text: string; readonly glyphs: readonly DrawnGlyph[] }

const middle = (glyph: DrawnGlyph): number => (glyph.x0 + glyph.x1) / 2;

function stands(glyph: DrawnGlyph, box: readonly [number, number, number, number]): boolean {
  return glyph.baseline > box[1] && glyph.baseline < box[3] + 0.35 * glyph.size && glyph.baseline - 0.7 * glyph.size < box[3];
}

function count(readings: GlyphReadings, glyph: DrawnGlyph, text: string): void {
  if (glyph.letter !== null) return;
  const own = readings.get(glyphId(glyph)) ?? new Map<string, number>();
  own.set(text, (own.get(text) ?? 0) + 1);
  readings.set(glyphId(glyph), own);
}

/** Fewer places between words than this, or for each letter of the font, may be of a mark the recogniser passed over. */
const MIN_SPACES = 3;
const SPACES_PER_LETTER = 0.03;

/** Per font the glyph that stands between the words far more often than in them. */
function spacesIn(lines: readonly (readonly [OcrTextLine, readonly DrawnGlyph[]])[]): Set<string> {
  const letters = new Map<string, number>();
  const between = new Map<string, { readonly font: string; readonly id: string; more: number }>();
  for (const [line, glyphs] of lines) for (const glyph of glyphs) {
    if (glyph.letter !== null) continue;
    const at = middle(glyph);
    const next = line.words.findIndex((word) => word.box[0] > at);
    const inside = line.words.some((word) => at >= word.box[0] && at <= word.box[2]);
    if (inside) letters.set(glyph.font, (letters.get(glyph.font) ?? 0) + 1);
    else if (next <= 0) continue;
    const own = between.get(glyphId(glyph)) ?? { font: glyph.font, id: glyphId(glyph), more: 0 };
    own.more += inside ? -1 : 1;
    between.set(own.id, own);
  }
  const fonts = Map.groupBy([...between.values()].filter(({ font, more }) => more >= Math.max(MIN_SPACES, SPACES_PER_LETTER * (letters.get(font) ?? 0))), ({ font }) => font);
  return new Set([...fonts.values()].map((own) => own.reduce((best, each) => (each.more > best.more ? each : best)).id));
}

/** The text the word leaves for its one glyph without a letter in `known`; `null` where it has none or several, or the others do not fit. */
function leftFor({ text, glyphs }: ReadWord, known: ReadonlyMap<string, string>): readonly [DrawnGlyph, string] | null {
  const letterOf = (glyph: DrawnGlyph): string | undefined => glyph.letter ?? known.get(glyphId(glyph));
  const open = glyphs.filter((glyph) => letterOf(glyph) === undefined);
  const [glyph] = open;
  if (!glyph || open.length > 1) return null;
  const at = glyphs.indexOf(glyph);
  const said = (own: readonly DrawnGlyph[]): string => own.map((each) => letterOf(each) ?? '').join('');
  const [before, after] = [said(glyphs.slice(0, at)), said(glyphs.slice(at + 1))];
  const left = text.slice(before.length, text.length - after.length);
  return text.startsWith(before) && text.endsWith(after) && before.length + after.length < text.length && [...left].length <= LONGEST_LIGATURE ? [glyph, left] : null;
}

const mostRead = (readings: ReadonlyMap<string, number>): readonly [string, number] => [...readings].reduce((best, each) => (each[1] > best[1] ? each : best), ['', 0]);

function wordsOf(line: OcrTextLine, glyphs: readonly DrawnGlyph[], spaces: ReadonlySet<string>): ReadWord[] {
  const letters = glyphs.filter((glyph) => glyph.letter !== null || !spaces.has(glyphId(glyph))).sort((a, b) => middle(a) - middle(b));
  return line.words.flatMap((word: OcrTextWord): ReadWord[] => {
    const own = letters.filter((glyph) => middle(glyph) > word.box[0] && middle(glyph) < word.box[2] && stands(glyph, word.box));
    return own.length === 0 ? [] : [{ text: plain(word.text), glyphs: own }];
  });
}

/** `pages`: each page's glyphs beside the page as our recogniser read it. */
export function readingsOf(pages: readonly (readonly [readonly DrawnGlyph[], OcrTextPage])[]): GlyphReadings {
  const lines = pages.flatMap(([glyphs, page]) => page.lines.map((line) => [line, glyphs.filter((glyph) => stands(glyph, line.box))] as const));
  const spaces = spacesIn(lines);
  const words = lines.flatMap(([line, glyphs]) => wordsOf(line, glyphs, spaces));
  const readings: GlyphReadings = new Map([...spaces].map((id) => [id, new Map([[SPACE, Infinity]])]));
  for (const { text, glyphs } of words) {
    const letters = [...text];
    if (letters.length === glyphs.length) glyphs.forEach((glyph, at) => count(readings, glyph, letters[at] ?? ''));
  }
  // The letters told so far tell those of the words with fewer glyphs than letters: a glyph seldom told one of its own is a ligature.
  const seen = new Map<string, number>();
  for (const { glyphs } of words) for (const glyph of glyphs) seen.set(glyphId(glyph), (seen.get(glyphId(glyph)) ?? 0) + 1);
  const known = new Map([...readings].flatMap(([id, own]) => {
    const [text, times] = mostRead(own);
    return times >= 0.5 * (seen.get(id) ?? 0) ? [[id, text] as const] : [];
  }));
  for (const word of words) {
    const left = [...word.text].length === word.glyphs.length ? null : leftFor(word, known);
    if (left) count(readings, ...left);
  }
  return readings;
}
