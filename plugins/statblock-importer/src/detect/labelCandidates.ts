import type { BookLine, LineSpan } from './detectTypes';
import { MEANING_WORDS } from './meaningWords';
import { normKey } from './textNorm';

/**
 * Label candidates of a line (§6.3, spikes-reading §2 rule 4): a styled run whose font or colour
 * differs from the span after it, a leading run of at most four words ending in ":", and words
 * beside numbers ("12 HP", "AC 13": stat lines set in one font).
 */

/** A label has at most this many words and characters. */
export const LABEL_MAX_WORDS = 4;
const LABEL_MAX_CHARS = 32;

const BULLET = /^[\s\u2022\u25cf\u25aa\u2023\u25a0\u00b7\u2219*%\u00bb-]+/;
const STYLED_LABEL = /^[A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f .&'\u2019/()-]*:?$/;
const COLON_LABEL = /^([A-Za-z\u00c0-\u024f][A-Za-z\u00c0-\u024f'\u2019&/ ()-]{0,40}?):\s*\S/;

/** Words that sit beside numbers in prose and stat lines alike: never labels by that alone. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'is', 'per', 'up', 'as', 'than',
  'more', 'less', 'one', 'two', 'three', 'four', 'five', 'six', 'each', 'all', 'any', 'their', 'its', 'his', 'her', 'it', 'be',
  'take', 'deal', 'deals', 'gain', 'gains', 'lose', 'loses', 'mark', 'roll', 'rolls', 'make', 'feet', 'ft', 'foot', 'rounds', 'round',
  'turns', 'turn', 'days', 'day', 'hours', 'hour', 'minutes', 'minute', 'times', 'time', 'damage', 'points', 'point', 'd', 'x', 'th',
  'st', 'nd', 'rd', 'level', 'tier', 'page', 'p', 'pp', 'gp', 'sp', 'cp', 'miles', 'mile', 'yards', 'cost', 'if', 'when', 'you',
  'they', 'that', 'this',
]);

export function stripBullet(text: string): string {
  return text.replace(BULLET, '').trim();
}

/**
 * Font family and colour: what tells a styled label from the value after it (size does not). The
 * advance fingerprint is left out: one font's labels must read alike on every page, also where a
 * subset lacks the glyphs it is measured on.
 */
export function inkOf(span: Pick<LineSpan, 'face' | 'color'>): string {
  return `${span.face.split('~')[0] ?? ''}#${span.color}`;
}

function visibleAfter(spans: readonly LineSpan[], index: number): LineSpan | undefined {
  for (let i = index + 1; i < Math.min(spans.length, index + 3); i++) {
    const span = spans[i];
    if (span && span.text.trim() && !span.symbol) return span;
  }
  return undefined;
}

/** Whether `text` reads as a styled label: letters, at most four words, an optional colon. */
export function labelShaped(text: string): boolean {
  const words = text.replace(/:$/, '').trim().split(/\s+/).filter(Boolean);
  // A label opens with a capital ("Speed", "AC"); an italic word inside prose ("impaired") is emphasis.
  return text.length <= LABEL_MAX_CHARS && STYLED_LABEL.test(text) && !/^\p{Ll}/u.test(text) && words.length >= 1 && words.length <= LABEL_MAX_WORDS;
}

export interface StyledRun {
  readonly index: number;
  readonly key: string;
  readonly text: string;
  readonly ink: string;
}

/**
 * Spans that differ in font or colour from the span after them and are shaped like a label. A run
 * ending in a full stop names an entry ("Multiattack.", "Toxin."), never a label.
 */
export function styledRuns(line: Pick<BookLine, 'spans'>): StyledRun[] {
  const out: StyledRun[] = [];
  line.spans.forEach((span, index) => {
    if (span.symbol) return;
    const text = stripBullet(span.text);
    if (/\.$/.test(text)) return;
    const next = visibleAfter(line.spans, index);
    if (!text || !next || inkOf(span) === inkOf(next) || !labelShaped(text)) return;
    const key = normKey(text);
    if (key) out.push({ index, key, text: text.replace(/:$/, '').trim(), ink: inkOf(span) });
  });
  return out;
}

/** Leading label candidates: styled runs and a leading "Words:". */
export function leadLabels(line: Pick<BookLine, 'spans' | 'text'>): string[] {
  const out = styledRuns(line).map((run) => run.key);
  const colon = COLON_LABEL.exec(stripBullet(line.text));
  if (colon?.[1] && colon[1].trim().split(/\s+/).length <= LABEL_MAX_WORDS) {
    const key = normKey(colon[1]);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

/** "12 HP", and "12HP" where the label is set right after the number in capitals (Cairn's bestiary). */
const NUMBER_THEN_WORD = /(?:^|[\s,(])[+\-\u2212\u2013]?\d+(?:\/\d+)?(?:\s+([A-Za-z]{1,12})|([A-Z][A-Za-z]{0,11}))\b/g;
const WORD_THEN_NUMBER = /\b([A-Za-z]{1,12})\s+[+\-\u2212\u2013]?\d/g;

const PAIR_THEN_NUMBER = /\b([A-Za-z]+ [A-Za-z]+)\s+[+\-\u2212\u2013]?\d/g;

/** Words beside a number on either side, in lower case, without stop words; two-word meaning phrases ("Hit Points 18") whole. */
export function besideWords(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(PAIR_THEN_NUMBER)) {
    const phrase = (match[1] ?? '').toLowerCase();
    if (MEANING_WORDS.has(phrase)) out.push(phrase);
  }
  for (const match of text.matchAll(NUMBER_THEN_WORD)) {
    const word = match[1] ?? match[2];
    if (word) out.push(word.toLowerCase());
  }
  for (const match of text.matchAll(WORD_THEN_NUMBER)) if (match[1]) out.push(match[1].toLowerCase());
  return out.filter((word) => !STOP_WORDS.has(word));
}

/** Words beside a number with the value before them (`12 HP`) and after them (`AC 13`). */
export function besideSides(text: string, words: ReadonlySet<string>): { before: number; after: number } {
  let before = 0;
  let after = 0;
  for (const match of text.matchAll(NUMBER_THEN_WORD)) {
    const word = match[1] ?? match[2];
    if (word && words.has(word.toLowerCase())) before++;
  }
  for (const match of text.matchAll(WORD_THEN_NUMBER)) if (match[1] && words.has(match[1].toLowerCase())) after++;
  return { before, after };
}
