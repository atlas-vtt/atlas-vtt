import { ARMOUR_WORDS, HIT_POINT_WORDS } from '../detect/meaningWords';
import { keyOf, textOf } from './printedLines';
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
  // "AC 13. Saves Int +6, Wis +3. HP 44": where stops part labelled values, a comma stays inside one, unless every piece is a name and its number ("Grip d6, bite d8. HP 9").
  const stopped = cutAt(words, STOP);
  if (stopped.filter(([from, to]) => /^\p{Lu}[\p{L} ]* [+\u2212\u2013-]?d?\d/u.test(textOf(words.slice(from, to)))).length >= 2) return stopped.flatMap(([from, to]) => namesAndNumbers(words, from, to));
  return cutAt(words, MARK);
}

function namesAndNumbers(words: readonly Word[], from: number, to: number): [number, number][] {
  const own = cutAt(words.slice(from, to), MARK).map(([start, end]): [number, number] => [from + start, from + end]);
  return own.every(([start, end]) => /^\p{Lu}\p{L}* [+\u2212\u2013-]?(\d*d)?\d+[,;.]?$/u.test(textOf(words.slice(start, end)))) ? own : [[from, to]];
}

const STOP = /[;.]$/;
const MARK = /[,;.]$/;

function cutAt(words: readonly Word[], marks: RegExp): [number, number][] {
  const out: [number, number][] = [];
  // "(These creatures have HD 2, AC 13, \u2026)": a bracket round all of it parts nothing from anything.
  let depth = words[0]?.text.startsWith('(') && words.slice(0, 7).every((word) => !word.text.includes(')')) ? -1 : 0;
  let from = 0;
  words.forEach((word, at) => {
    for (const char of word.text) depth = Math.max(at === 0 ? -1 : 0, depth + (char === '(' || char === '[' ? 1 : char === ')' || char === ']' ? -1 : 0));
    if (depth === 0 && marks.test(word.text) && !/^\p{L}{1,3}\.$/u.test(word.text)) {
      out.push([from, at + 1]);
      from = at + 1;
    }
  });
  if (from < words.length) out.push([from, words.length]);
  return out;
}

const bare = (text: string): string => keyOf(text.replace(/[,;:.*]+$/, ''));

/** Whether the word stands outside every bracket opened before it. */
const outside = (texts: readonly string[], at: number): boolean => texts.slice(0, at).join('').split('(').length <= texts.slice(0, at).join('').split(')').length;

/** "Pilot (ship, glider) 6": how many words the note behind a label takes, where a number follows it. */
function noteAfter(words: readonly Word[]): number {
  if (!words[0]?.text.startsWith('(')) return 0;
  const end = words.findIndex((word) => /\)$/.test(word.text));
  return end >= 0 && VALUE.test(words[end + 1]?.text ?? '') ? end + 1 : 0;
}

/** The first words of the piece that open pieces in the other statblocks too ("Atk bite (1d6)"), the longest there are. */
function openerOf(words: readonly Word[], [from, to]: readonly [number, number], openers: ReadonlySet<string>): number {
  for (let count = Math.min(3, to - from - 1); count >= 1; count--) if (openers.has(bare(textOf(words.slice(from, from + count))))) return count + noteAfter(words.slice(from + count, to));
  return 0;
}

function partOf(words: readonly Word[], [from, to]: readonly [number, number], openers: ReadonlySet<string>): StringPart {
  const known = openerOf(words, [from, to], openers);
  if (known > 0 && !/:$/.test(words[from + known]?.text ?? '')) return { from, to, label: [from, from + known] };
  const texts = words.slice(from, to).map((word) => word.text.replace(/[,;.]+$/, ''));
  const number = texts.findIndex((text, at) => outside(texts, at) && (VALUE.test(text) || BLANK.test(text)));
  // "Pilot (ship, glider) 6": a note in the label is a part of it.
  const named = texts.slice(0, number).filter((_, at) => outside(texts, at) && !texts[at]?.startsWith('('));
  if (number > 0 && named.length > 0 && named.length <= 3 && named.every((text) => /^\p{L}[\p{L}./'-]*:?$/u.test(text))) return { from, to, label: [from, from + number] };
  if (number === 0 && texts.length >= 2 && texts.length <= 3 && texts.slice(1).every((text) => /^\p{L}+$/u.test(text)) && /^\p{Lu}/u.test(texts[1] ?? '')) return { from, to, label: [from + 1, to] };
  return { from, to, label: null };
}

/** "Vital stats: HD 2d6": what stands before a colon inside a label names the group, not the value. */
function behindColon(words: readonly Word[], part: StringPart): StringPart[] {
  if (!part.label) return [part];
  const [from, to] = part.label;
  const colon = words.slice(from, to - 1).findLastIndex((word) => word.text.endsWith(':'));
  return colon < 0 || from !== part.from ? [part] : [{ from, to: from + colon + 1, label: null }, { from: from + colon + 1, to: part.to, label: [from + colon + 1, to] }];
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

/**
 * What pieces between commas or semicolons begin with in one statblock after the other, with other words behind it: the
 * labels of a string, whatever its language and whether numbers follow them or not.
 */
export function pieceOpeners(frames: readonly (readonly (readonly Word[])[])[]): Set<string> {
  const seen = new Map<string, { frames: Set<number>; next: Set<string> }>();
  frames.forEach((strings, frame) => {
    for (const words of strings) for (const [from, to] of pieces(words)) for (let count = 1; count <= Math.min(3, to - from - 1); count++) {
      const own = words.slice(from, from + count);
      if (!own.every((word) => /^\p{L}[\p{L}./'-]*$/u.test(word.text)) || !/^\p{Lu}/u.test(own[0]?.text ?? '')) break;
      const key = bare(textOf(own));
      const each = seen.get(key) ?? { frames: new Set(), next: new Set() };
      each.frames.add(frame);
      each.next.add(words[from + count]?.text ?? '');
      seen.set(key, each);
    }
  });
  const least = Math.max(2, 0.5 * frames.length);
  return new Set([...seen].filter(([, { frames: own, next }]) => own.size >= least && next.size >= Math.min(3, own.size)).map(([key]) => key));
}

/** The parts of a stat string, or null where the words are none: three labelled numbers or more (two going on from the line above), one of them hit points, hit dice or armour, or most of them labels the other statblocks' strings have. */
export function statString(words: readonly Word[], goesOn: boolean, openers: ReadonlySet<string> = new Set(), fresh = false): StringPart[] | null {
  const found = pieces(words).map((piece) => partOf(words, piece, openers));
  // "AC 16 with a shield, else 14": beside labels with a capital, a word without one is a part of the value.
  const small = (part: StringPart): boolean => part.label !== null && /^\p{Ll}/u.test(words[part.label[0]]?.text ?? '');
  // "Move 3, 18 flying": a further number without a name is one more of the value before it.
  const more = (part: StringPart): boolean => small(part) || (part.label === null && /^\d/.test(words[part.from]?.text ?? ''));
  const parts = (found[0]?.label && !small(found[0]) ? joinedTo(found, more) : found).flatMap((part) => behindColon(words, part));
  const nameOf = (label: readonly [number, number]): string => bare(textOf(words.slice(...label)).replace(/\([^)]*\)/g, ' '));
  const labels = parts.flatMap((part) => (part.label ? [nameOf(part.label)] : []));
  if (goesOn) return labels.length >= 1 ? parts : null;
  // A list under a label ("Skills: Climb 40, Hide 30") recurs as well; a string of values begins with one of its own.
  const begins = parts[0]?.label ? openers.has(nameOf(parts[0].label)) : false;
  const recurring = begins ? labels.filter((label) => openers.has(label)).length : 0;
  const counted = labels.some((label) => HIT_POINT_WORDS.has(label) || ARMOUR_WORDS.has(label));
  // Nothing but names with their numbers, three or more, on a line that goes on from no label: values, each under its own name.
  if (fresh && parts.length >= 3 && (parts[0]?.label?.[1] ?? 9) <= 2 && parts.every((part) => part.label && /^\p{Lu}/u.test(words[part.label[0]]?.text ?? ''))) return parts;
  return labels.length >= 2 && ((counted && labels.length >= 0.4 * parts.length) || recurring >= Math.max(3, 0.6 * parts.length)) ? parts : null;
}
