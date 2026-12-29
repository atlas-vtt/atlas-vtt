import { ARMOUR_WORDS, HIT_POINT_WORDS } from '../detect/meaningWords';
import { keyOf, textOf } from './bookEvidence';
import type { Word } from './frameWords';

/**
 * A statblock written as one run of plain text: "HD 3, AC 4, ML 10" or "6 HP, 12 STR, bite (d6)". Told
 * from a list of skills by what it counts: a skill list holds no hit points and no armour.
 */

export interface StringPart {
  readonly from: number;
  readonly to: number;
  /** The words of its label, inside the part; none for a piece that has no number of its own. */
  readonly label: readonly [from: number, to: number] | null;
}

const VALUE = /^[+\-\u2212\u2013]?(\d|d\d)/i;
const BLANK = /^([\u2013\u2014-]|n\/a|none|nil|as)\b/i;

/** The words cut at the commas and semicolons outside brackets. */
function pieces(words: readonly Word[]): [number, number][] {
  const out: [number, number][] = [];
  let depth = 0;
  let from = 0;
  words.forEach((word, at) => {
    for (const char of word.text) depth = Math.max(0, depth + (char === '(' || char === '[' ? 1 : char === ')' || char === ']' ? -1 : 0));
    if (depth === 0 && /[,;.]$/.test(word.text) && !/^\p{L}{1,3}\.$/u.test(word.text)) {
      out.push([from, at + 1]);
      from = at + 1;
    }
  });
  if (from < words.length) out.push([from, words.length]);
  return out;
}

const bare = (text: string): string => keyOf(text.replace(/[,;:.*]+$/, ''));

function partOf(words: readonly Word[], [from, to]: readonly [number, number]): StringPart {
  const texts = words.slice(from, to).map((word) => word.text.replace(/[,;.]+$/, ''));
  const number = texts.findIndex((text) => VALUE.test(text) || BLANK.test(text));
  if (number > 0 && number <= 3 && texts.slice(0, number).every((text) => /^\p{L}[\p{L}./'-]*:?$/u.test(text))) return { from, to, label: [from, from + number] };
  if (number === 0 && texts.length >= 2 && texts.length <= 3 && texts.slice(1).every((text) => /^\p{L}+$/u.test(text)) && /^\p{Lu}/u.test(texts[1] ?? '')) return { from, to, label: [from + 1, to] };
  return { from, to, label: null };
}

/** The parts that `loose` names taken into the one before them. */
function joinedTo(parts: readonly StringPart[], loose: (part: StringPart) => boolean): StringPart[] {
  const out: StringPart[] = [];
  for (const part of parts) {
    const last = out.at(-1);
    if (last && loose(part)) out[out.length - 1] = { ...last, to: part.to };
    else out.push(part);
  }
  return out;
}

/** The parts of a stat string, or null where the words are none: three labelled numbers or more (two going on from the line above), one of them hit points, hit dice or armour. */
export function statString(words: readonly Word[], goesOn: boolean): StringPart[] | null {
  const found = pieces(words).map((piece) => partOf(words, piece));
  // "AC 16 with a shield, else 14": beside labels with a capital, a word without one is a part of the value.
  const small = (part: StringPart): boolean => part.label !== null && /^\p{Ll}/u.test(words[part.label[0]]?.text ?? '');
  const parts = found[0]?.label && !small(found[0]) ? joinedTo(found, small) : found;
  const labels = parts.flatMap((part) => (part.label ? [bare(textOf(words.slice(...part.label)))] : []));
  if (goesOn) return labels.length >= 1 ? parts : null;
  return labels.length >= 2 && labels.some((label) => HIT_POINT_WORDS.has(label) || ARMOUR_WORDS.has(label)) && labels.length >= 0.4 * parts.length ? parts : null;
}
