import type { BookLine } from '../../src/detect/detectTypes';
import { norm } from '../../src/detect/textNorm';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import type { BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import type { DraggedWord, FieldFix, FixBook, FixValue } from '../../src/textReader/teach/fixes/fixTypes';
import { wordsOf } from '../support/lineLetters';
import type { Letter } from '../../src/textReader/teach/fixes/lineLetters';
import type { ValueCheck } from '../../src/textReader/teach/fixes/nextCheck';
import { bestRecord } from '../../src/textReader/teach/boxes/learnFromBoxes';
import { frameOf } from './unknownMatch';
import { accepted, keysOf, matchRead, templateOf } from './unknownScore';
import { wanted, type UnknownBook, type UnknownStatblock } from './unknownTruth';

/**
 * The simulated user of the fix curve. `first-wrong` (the frozen policy) walks the found statblocks
 * in book order and fixes the first value that differs from the truth, keys in the order the truth's
 * template lists them, the name first: a value wrong or missing, or one read into a key the book's
 * truth scores elsewhere where this statblock holds none. `oracle` fixes the key wrong on the most
 * statblocks first, on the first statblock wrong in it. `suggest` answers the value the learner asks
 * about (`ValueCheck`): fixes it where it is wrong, confirms it right where it is right, and falls back
 * to `first-wrong` where nothing is asked or it was answered already. The right value is given as the words it
 * stands in, found in that statblock's own required parts (the whole words its characters touch, each where the book's
 * glyphs put it, `lineLetters`: a drag Extract's screen could make; `locate` says which occurrence), else typed; a value still wrong after its region is typed, and one still wrong after that is given
 * up, so the user never fixes one value forever.
 */

export type FixPolicy = 'first-wrong' | 'oracle' | 'suggest';

/** The book as the user sees it: its lines, and where the letters of its pages stand. */
export type SeenBook = Pick<FixBook, 'lines' | 'letters'>;
export const FIX_POLICIES: readonly FixPolicy[] = ['first-wrong', 'oracle', 'suggest'];

/** What the user did about each value so far, by `truth id:key`: the last kind of fix given. */
export type FixMemory = Map<string, FixValue['kind'] | 'given-up'>;

interface Wrong {
  readonly truth: UnknownStatblock;
  readonly statblock: ReadStatblock;
  readonly key: string;
  /** `true`: the truth holds a value; `false`: it holds none. */
  readonly holds: boolean;
}

interface Located {
  readonly line: BookLine;
  readonly chars: readonly Letter[];
}

function squashed(lines: readonly Located[], caseless: boolean): { text: string; at: { line: number; char: number }[] } {
  let text = '';
  const at: { line: number; char: number }[] = [];
  lines.forEach(({ chars }, line) => chars.forEach((char, index) => {
    if (!char.box) return;
    for (const piece of [...norm(char.text).replace(/\s+/g, '')]) {
      text += caseless ? piece.toLowerCase() : piece;
      at.push({ line, char: index });
    }
  }));
  return { text, at };
}

/** The whole words the characters `from` … `to` of `lines` hold the middles of, on each line, or the one word their middle lies in. */
function wordsOver(lines: readonly Located[], from: { line: number; char: number }, to: { line: number; char: number }): DraggedWord[] {
  const words: DraggedWord[] = [];
  for (let index = from.line; index <= to.line; index++) {
    const located = lines[index];
    if (!located) continue;
    const boxes = located.chars.flatMap((char, at) => (char.box && (index > from.line || at >= from.char) && (index < to.line || at <= to.char) ? [char.box] : []));
    const [left, right] = [boxes[0], boxes[boxes.length - 1]];
    if (!left || !right) continue;
    const own = wordsOf(located.line, located.chars);
    const middle = (word: DraggedWord): number => (word.rect[0] + word.rect[2]) / 2;
    const inside = own.filter((word) => middle(word) >= left[0] && middle(word) <= right[2]);
    const centre = (left[0] + right[2]) / 2;
    words.push(...(inside.length > 0 ? inside : own.filter((word) => word.rect[0] <= centre && word.rect[2] >= centre)));
  }
  return words;
}

/** The texts a value starts and ends with on the page, where it can be pointed at. */
function ends(value: unknown): [string, string] | null {
  if (typeof value === 'string' || typeof value === 'number') return [String(value), String(value)];
  if (!Array.isArray(value) || value.length === 0) return null;
  const text = (item: unknown): string | null => (typeof item === 'string' ? item : null);
  if (value.every((item) => typeof item === 'string')) return [text(value[0]) ?? '', text(value[value.length - 1]) ?? ''];
  const first = value[0] as Record<string, unknown> | undefined;
  const last = value[value.length - 1] as Record<string, unknown> | undefined;
  const name = first?.name;
  const desc = last?.desc ?? last?.text;
  return typeof name === 'string' && typeof desc === 'string' ? [name, desc] : null;
}

function inParts(line: BookLine, parts: readonly BoxPart[]): boolean {
  const x = (line.bbox[0] + line.bbox[2]) / 2;
  const y = (line.bbox[1] + line.bbox[3]) / 2;
  return parts.some((part) => part.page === line.page && x >= part.rect[0] && x <= part.rect[2] && y >= part.rect[1] && y <= part.rect[3]);
}

const WORD = /[\p{L}\p{N}]/u;

/** Whether the characters from `from` to `to` stand as whole words: no letter or digit runs on before or after them. */
function wholeWords(lines: readonly Located[], from: { line: number; char: number }, to: { line: number; char: number }): boolean {
  const before = lines[from.line]?.chars[from.char - 1]?.text ?? ' ';
  const after = lines[to.line]?.chars[to.char + 1]?.text ?? ' ';
  return !WORD.test(before) && !WORD.test(after);
}

/** Whether the line a value starts on names the field before it: a word of the field's label (of three letters or more). */
function labelled(lines: readonly Located[], from: { line: number; char: number }, label: string): boolean {
  const before = (lines[from.line]?.chars.slice(0, from.char) ?? []).map((char) => char.text).join('').toLowerCase();
  return label.toLowerCase().split(/[^\p{L}]+/u).some((word) => word.length >= 3 && before.includes(word));
}

/**
 * Where a value stands in the truth's own parts, as the words a drag takes; `null` where its text is not there.
 * A short value can occur more than once, so the user's place is the occurrence that stands as whole
 * words on a line naming the field, else as whole words, else the first.
 */
export function locate(seen: SeenBook, truth: UnknownStatblock, key: string, label = ''): DraggedWord[] | null {
  const own: Located[] = seen.lines.filter((line) => inParts(line, truth.parts)).map((line) => ({ line, chars: seen.letters(line) }));
  for (const value of accepted(truth, key)) {
    const pair = ends(value);
    if (!pair) continue;
    for (const caseless of [false, true]) {
      const { text, at } = squashed(own, caseless);
      const [first, last] = pair.map((each) => {
        const squeezed = norm(each).replace(/\s+/g, '');
        return caseless ? squeezed.toLowerCase() : squeezed;
      });
      if (!first || !last) continue;
      const found: { from: { line: number; char: number }; to: { line: number; char: number }; rank: number }[] = [];
      for (let start = text.indexOf(first); start >= 0; start = text.indexOf(first, start + 1)) {
        const end = text.indexOf(last, start + (first === last ? 0 : first.length));
        const from = at[start];
        const to = at[end + last.length - 1];
        if (end < 0 || !from || !to) continue;
        const whole = wholeWords(own, from, to);
        found.push({ from, to, rank: (whole ? 2 : 0) + (whole && labelled(own, from, label) ? 1 : 0) });
      }
      const best = found.reduce<(typeof found)[number] | null>((kept, each) => (!kept || each.rank > kept.rank ? each : kept), null);
      if (best) return wordsOver(own, best.from, best.to);
    }
  }
  return null;
}

/** A value as the user would type it. */
export function typedText(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (!Array.isArray(value)) return value && typeof value === 'object' ? Object.entries(value).map(([name, number]) => `${name.replace(/_/g, ' ')} ${Number(number) >= 0 ? '+' : ''}${String(number)}`).join(', ') : '';
  if (value.every((item) => typeof item === 'string' || typeof item === 'number')) return value.join(', ');
  return value.map((item) => {
    const record = (item ?? {}) as Record<string, unknown>;
    const desc = record.desc ?? record.text;
    if (typeof record.name === 'string') return typeof desc === 'string' ? `${record.name}. ${desc}` : record.name;
    return Object.entries(record).map(([name, number]) => `${name.replace(/_/g, ' ')} ${Number(number) >= 0 ? '+' : ''}${String(number)}`).join(', ');
  }).join('\n');
}

/** Every value of a found statblock that differs from the truth, statblocks in book order, keys in the template's order. */
function wrongValues(read: readonly ReadStatblock[], book: UnknownBook): Wrong[] {
  const { statblocks, matching, right } = matchRead(read, book);
  const order = templateOf(book.template)?.fields.map((field) => field.key) ?? [];
  const rank = (key: string): number => (key === 'name' ? -1 : order.includes(key) ? order.indexOf(key) : order.length);
  const scored = new Set(wanted(book).flatMap(keysOf));
  const found = [...matching.found].sort(([a], [b]) => a - b);
  return found.flatMap(([at, frame]) => {
    const truth = book.statblocks[at];
    const statblock = statblocks[frame];
    if (!truth || !statblock) return [];
    const holds = new Set(keysOf(truth));
    const keys = [...holds, ...Object.keys(statblock.fields).filter((key) => !holds.has(key) && scored.has(key))].sort((a, b) => rank(a) - rank(b));
    return keys.flatMap((key): Wrong[] => (holds.has(key) ? (right(truth, statblock, key) ? [] : [{ truth, statblock, key, holds: true }]) : [{ truth, statblock, key, holds: false }]));
  });
}

function nextFix(seen: SeenBook, wrong: Wrong, memory: FixMemory, label: string): FieldFix | null {
  const id = `${wrong.truth.id}:${wrong.key}`;
  const before = memory.get(id);
  const statblock = frameOf(wrong.statblock);
  let value: FixValue | null = null;
  if (!wrong.holds) value = before ? null : { kind: 'none' };
  else if (before === undefined) {
    const words = locate(seen, wrong.truth, wrong.key, label);
    value = words && words.length > 0 ? { kind: 'region', words } : { kind: 'typed', text: typedText(accepted(wrong.truth, wrong.key)[0]) };
  } else if (before === 'region') value = { kind: 'typed', text: typedText(accepted(wrong.truth, wrong.key)[0]) };
  memory.set(id, value ? value.kind : 'given-up');
  return value ? { statblock, key: wrong.key, value } : null;
}

/** The user's next fix of this reading; `null` once nothing is left they would fix. */
/** The user's answer to the value the learner asks about; `null` where they cannot judge it or answered it before. */
function answer(check: ValueCheck, seen: SeenBook, read: readonly ReadStatblock[], book: UnknownBook, memory: FixMemory, label: string): FieldFix | null {
  const { statblocks, matching } = matchRead(read, book);
  const at = bestRecord(check.statblock, statblocks.map(frameOf));
  const truthAt = [...matching.found].find(([, frame]) => frame === at)?.[0];
  const truth = truthAt === undefined ? undefined : book.statblocks[truthAt];
  if (!truth || memory.has(`${truth.id}:${check.key}`)) return null;
  const wrong = wrongValues(read, book).find((each) => each.truth === truth && each.key === check.key);
  if (wrong) return nextFix(seen, wrong, memory, label);
  memory.set(`${truth.id}:${check.key}`, 'right');
  return { statblock: check.statblock, key: check.key, value: { kind: 'right' } };
}

export function chooseFix(policy: FixPolicy, seen: SeenBook, read: readonly ReadStatblock[], book: UnknownBook, memory: FixMemory, check: ValueCheck | null = null): FieldFix | null {
  const labels = new Map(templateOf(book.template)?.fields.map((field) => [field.key, field.label]) ?? []);
  const asked = policy === 'suggest' && check ? answer(check, seen, read, book, memory, labels.get(check.key) ?? '') : null;
  if (asked) return asked;
  const open = wrongValues(read, book).filter((wrong) => memory.get(`${wrong.truth.id}:${wrong.key}`) !== 'given-up');
  if (policy === 'oracle') {
    const counts = new Map<string, number>();
    for (const wrong of open) counts.set(wrong.key, (counts.get(wrong.key) ?? 0) + 1);
    const most = Math.max(0, ...counts.values());
    const key = [...counts].find(([, count]) => count === most)?.[0];
    open.sort((a, b) => Number(b.key === key) - Number(a.key === key));
  }
  for (const wrong of open) {
    const fix = nextFix(seen, wrong, memory, labels.get(wrong.key) ?? '');
    if (fix) return fix;
  }
  return null;
}
