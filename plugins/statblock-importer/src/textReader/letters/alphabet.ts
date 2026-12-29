import { SPACE, type GlyphReadings } from './glyphReadings';

/**
 * The letters of the Book's letterless fonts, from what our recogniser read for their glyphs. Fonts number their letters
 * in the alphabet's order, so where most glyphs of a row are as far from their letters' codes as each other, every glyph
 * between two of them is told by its number, those seldom seen and those the recogniser always mistakes. Elsewhere a glyph
 * is the letter most readings agree on, and one seldom read, in dispute, or that may be another sign is unsure.
 */

export interface GlyphLetter {
  readonly text: string;
  readonly sure: boolean;
}

/** By `glyphId`. */
export type Alphabet = ReadonlyMap<string, GlyphLetter>;

/** Rows of codes a font numbers one after the other, the longest first: all of ASCII, else its capitals, small letters or figures. */
const ROWS: readonly { readonly from: number; readonly to: number; readonly least: number }[] = [
  { from: 33, to: 126, least: 8 }, { from: 65, to: 90, least: 6 }, { from: 97, to: 122, least: 6 }, { from: 48, to: 57, least: 5 },
];
/** The share of a row's glyphs that must be read as the row has them. */
const ROW_AGREES = 0.75;
/** What the fonts whose first letter is number 1 have behind ASCII, from number 96 on: the order Adobe's standard strings give them. */
const ADOBE_SHIFT = 31;
const ADOBE_FROM = 96;
const ADOBE = [...'\u00a1\u00a2\u00a3\u2044\u00a5\u0192\u00a7\u00a4\'"\u00ab\u2039\u203a', 'fi', 'fl', ...'\u2013\u2020\u2021\u00b7\u00b6\u2022\u201a\u201e"\u00bb\u2026\u2030\u00bf`\u00b4\u02c6\u02dc\u00af\u02d8\u02d9\u00a8\u02da\u00b8\u02dd\u02db\u02c7\u2014\u00c6\u00aa\u0141\u00d8\u0152\u00ba\u00e6\u0131\u0142\u00f8\u0153\u00df'];

/** Readings from which on a glyph's letter counts by itself, and the share of them that must agree. */
const MIN_READINGS = 3;
const MOST_AGREE = 0.8;
/** Another letter read this often as well: two fonts of one name number their letters differently. */
const MIN_SECOND = 3;
const SECOND_SHARE = 0.04;
/** Letters one glyph is cut for; the recogniser makes others of a letter it does not know ("\u00fc" as "ii"). */
const LIGATURE = /^(?:f{1,2}[bfhijklt]?|Th|[Tt]t|ti|tt?i|c[hkt]|s[pt]|fj|Qu|qu)$/;
/** From this many capitals on that a font has twice, the second ones are its small capitals; fewer are letters with a mark over them. */
const SMALL_CAPITALS = 6;
/** What the recogniser makes of ornaments, ticks and pictures as often as of itself. */
const ODD = /[^\p{L}\d\s.,;:'"()[\]!?&/%#+-]/u;

interface Told {
  readonly gid: number;
  readonly text: string;
  readonly times: number;
  /** How often the next most frequent text was read, and all of them together. */
  readonly second: number;
  readonly all: number;
}

const bestOf = (readings: ReadonlyMap<string, number>): Omit<Told, 'gid'> => {
  const [[text, times] = ['', 0], [, second] = ['', 0]] = [...readings].sort((a, b) => b[1] - a[1]);
  return { text, times, second, all: [...readings.values()].reduce((sum, each) => sum + each, 0) };
};

const isClear = ({ text, times, second, all }: Told): boolean => times >= MIN_READINGS && times >= MOST_AGREE * all && (second < MIN_SECOND || second < SECOND_SHARE * all) && !ODD.test(text) && ([...text].length === 1 || LIGATURE.test(text));

/** The letters of the rows most of the font's glyphs agree on, by glyph number. */
function rowsOf(told: readonly Told[]): Map<number, string> {
  const letters = new Map<number, string>();
  const single = told.filter(({ text }) => text.length === 1 && text !== SPACE);
  const shifts = new Map<number, number>();
  for (const { gid, text } of single) shifts.set(text.charCodeAt(0) - gid, (shifts.get(text.charCodeAt(0) - gid) ?? 0) + 1);
  for (const { from, to, least } of ROWS) for (const [shift, count] of shifts) {
    if (count < least) continue;
    const own = single.filter(({ gid }) => gid + shift >= from && gid + shift <= to && !letters.has(gid));
    const agree = own.filter(({ gid, text }) => text.charCodeAt(0) === gid + shift);
    if (agree.length < least || agree.length < ROW_AGREES * own.length) continue;
    const ends = agree.map(({ gid }) => gid);
    for (let gid = Math.min(...ends); gid <= Math.max(...ends); gid++) if (!letters.has(gid)) letters.set(gid, String.fromCharCode(gid + shift).replace('`', '\''));
    if (from !== 33 || shift !== ADOBE_SHIFT) continue;
    letters.set(32 - shift, SPACE);
    const behind = told.filter(({ gid }) => ADOBE[gid - ADOBE_FROM] !== undefined);
    const alike = behind.filter(({ gid, text }) => (ADOBE[gid - ADOBE_FROM] ?? '').replace(/[\u2013\u2014]/, '-') === text);
    if (alike.length >= 2 && 2 * alike.length >= behind.length) ADOBE.forEach((text, at) => letters.set(ADOBE_FROM + at, text));
  }
  return letters;
}

export function alphabetOf(readings: GlyphReadings): Alphabet {
  const fonts = Map.groupBy([...readings].map(([id, own]) => ({ id, gid: Number(id.slice(id.lastIndexOf('|') + 1)), ...bestOf(own) })), ({ id }) => id.slice(0, id.lastIndexOf('|')));
  const alphabet = new Map<string, GlyphLetter>();
  for (const [font, told] of fonts) {
    const rows = rowsOf(told);
    for (const [gid, text] of rows) alphabet.set(`${font}|${gid}`, { text, sure: true });
    const known = new Set([...rows.values()]);
    // What another glyph of the font is already: a bullet read as a plus, "\u00e4" as "a".
    const isTaken = ({ gid, text, times }: Told): boolean => !rows.has(gid) && (known.has(text) || told.some((other) => other.gid !== gid && other.text === text && other.times > times));
    const smallCapitals = told.filter((each) => /^\p{Lu}$/u.test(each.text) && isTaken(each)).length >= SMALL_CAPITALS;
    for (const glyph of told) {
      if (rows.has(glyph.gid)) continue;
      const { text } = glyph;
      // Dashes and quotes come in several that mean the same.
      const mayRepeat = /^['"-]$/.test(text) || [...text].length > 1 || (smallCapitals && /^\p{Lu}$/u.test(text));
      alphabet.set(glyph.id, { text, sure: text === SPACE || (isClear(glyph) && (mayRepeat || !isTaken(glyph))) });
    }
  }
  return withAlikeFonts(alphabet, fonts);
}

/** So many glyphs of a font, and this share of them, have the letters other fonts of the Book have under their numbers. */
const ALIKE_GLYPHS = 6;
const ALIKE_SHARE = 0.75;

/** A glyph seldom read is sure where other fonts of the Book have the same letter under its number, and its font is numbered as they are. */
function withAlikeFonts(alphabet: ReadonlyMap<string, GlyphLetter>, fonts: ReadonlyMap<string, readonly (Told & { readonly id: string })[]>): Alphabet {
  const letters = new Map(alphabet);
  for (const [font, told] of fonts) {
    const others = new Set([...alphabet].flatMap(([id, { text, sure }]) => (sure && !id.startsWith(`${font}|`) ? [`${id.slice(id.lastIndexOf('|') + 1)} ${text}`] : [])));
    const alike = told.filter(({ gid, text }) => others.has(`${gid} ${text}`));
    if (alike.length < ALIKE_GLYPHS || alike.length < ALIKE_SHARE * told.length) continue;
    for (const { id, text, times, all } of alike) if (times === all && alphabet.get(id)?.text === text) letters.set(id, { text, sure: true });
  }
  return letters;
}
