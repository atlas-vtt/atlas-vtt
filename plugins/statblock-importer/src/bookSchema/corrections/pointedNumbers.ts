import { UNSURE_LETTERS } from '../doubts';
import type { Draft } from '../drafts';
import type { Word } from '../frameWords';
import { keyOf, textOf } from '../printedLines';
import { isDice, isSign, opensAt, signedNumberAt, type PrintedNumber } from '../printedNumber';
import { placesOf } from '../printedPlaces';
import type { FrameCorrection, SchemaBlock, SchemaItem, TokenRole, TokenValue } from '../schemaTypes';
import { itemsUnder, labelWords, LISTED, NUMBERED, valueFor, type PointedAt } from '../tokenValues';
import { pieceAt, spotOf } from './carry';
import { shapeOfWords, spelledIn } from './likeness';
import { insidePlace, markedBy, styleOfAll, wordsOf } from './markedWords';
import { numberAt, rowPlaceOf } from './numberRow';
import { sameCell } from './tableCell';

/**
 * The numbers a token takes because the user pointed at them. One is known by the words of the page it stands in: its
 * label, its place among numbers side by side, or its place after a label. Pointing at it cuts nothing, so the lines of
 * the sheet and every other number stay as they are, whatever else is said of the line around it.
 */

/** The statblocks as cut (`drafts`, one for each item of `blocks`), and as they were before the user said anything (`read`). */
export interface Statblocks {
  readonly blocks: readonly SchemaBlock[];
  readonly drafts: readonly (readonly Draft[])[];
  readonly read: readonly (readonly Draft[])[];
}

const hasDigit = (word: Word | undefined): boolean => word !== undefined && /\d/.test(word.text);
/** Where the first number of a word begins: a "d" is a die's where no letter stands before it. */
const FIGURES = /(?<!\p{L})\d*d\d+|\d+/iu;
/** Further from the number than this (em), what stands before it is of another column. */
const COLUMN_GAP_EM = 3;

/** The words printed on the number's line before and behind it, as far as its column goes. */
function wordsAround(drafts: readonly Draft[], number: Word): { readonly before: readonly Word[]; readonly behind: readonly Word[] } {
  const middle = (number.y0 + number.y1) / 2;
  const line = drafts.flatMap(wordsOf).filter((word) => word.page === number.page && word.y0 < middle && word.y1 > middle).sort((a, b) => a.x0 - b.x0);
  const at = line.indexOf(number);
  const isApart = (left: Word | undefined, right: Word | undefined): boolean => left !== undefined && right !== undefined && right.x0 - left.x1 > COLUMN_GAP_EM * number.size;
  let [from, to] = [at, at];
  while (from > 0 && !isApart(line[from - 1], line[from])) from--;
  while (to < line.length - 1 && !isApart(line[to], line[to + 1])) to++;
  return { before: line.slice(from, at), behind: line.slice(at + 1, to + 1) };
}

/** The number in the word `number`, with the sign its line prints before it and what it adds to dice. `marked`: the words the user marked. */
function printedAt(drafts: readonly Draft[], number: Word, marked: readonly Word[] = []): PrintedNumber {
  const { before, behind } = wordsAround(drafts, number);
  const start = textOf([...before, number]).length - number.text.length + (FIGURES.exec(number.text)?.index ?? 0);
  const sign = before.at(-1);
  const withSign = sign !== undefined && isSign(sign.text) && marked[0] === sign;
  return signedNumberAt(textOf([...before, number, ...behind]), start, withSign);
}

/** The words `value` was made of, as they are shown on the page: the number's, the sign that stands apart before it, and what is added to its dice. */
function wordsTaken(drafts: readonly Draft[], number: Word, value: string | null): Word[] {
  const { before, behind } = wordsAround(drafts, number);
  const sign = before.at(-1);
  const taken = [...(sign !== undefined && isSign(sign.text) ? [sign] : []), number];
  const missing = (): boolean => value !== null && !textOf(taken).replace(/\s/g, '').includes(value);
  for (const word of behind) if (missing()) taken.push(word);
  return missing() ? taken.slice(0, taken.indexOf(number) + 1) : taken;
}

/** The number among the marked words, or where they have none, as its label, the one they name: the next in what they stand in, else the last before them. */
function numberOf(drafts: readonly Draft[], words: readonly Word[]): Word | null {
  const own = words.find(hasDigit);
  const last = words.at(-1);
  if (own || !last) return own ?? null;
  const around = wordsOf(drafts.find((draft) => wordsOf(draft).includes(last)) ?? { kind: 'text', label: [], value: [], heading: null });
  const at = around.indexOf(last);
  return around.slice(at + 1).find(hasDigit) ?? around.slice(0, at).findLast(hasDigit) ?? null;
}

/** What may stand between a label and the number meant: its sign, and dice it is added to ("d10 - 1"). */
interface Between { readonly sign: boolean; readonly dice: boolean }

/** The words on the number's line that name it: those before it back to the last number or mark, else those behind it ("6 HP"). */
function labelBeside(drafts: readonly Draft[], number: Word): { readonly words: readonly Word[]; readonly behind: boolean; readonly between: Between } {
  const line = drafts.flatMap(wordsOf).filter((word) => word.page === number.page && word.line === number.line);
  const at = line.indexOf(number);
  const letters = (words: readonly Word[]): Word[] => {
    const end = words.findIndex((word) => !/^\p{L}\D*$/u.test(word.text) || /[,;.]$/.test(word.text));
    return words.slice(0, end < 0 ? words.length : end);
  };
  const sign = isSign(line[at - 1]?.text ?? '');
  const dice = sign && isDice(line[at - 2]?.text ?? '');
  const before = letters(line.slice(0, at - Number(sign) - Number(dice)).reverse()).reverse();
  return before.length > 0 ? { words: before, behind: false, between: { sign, dice } } : { words: letters(line.slice(at + 1)), behind: true, between: { sign: false, dice: false } };
}

type Finder = (drafts: readonly Draft[]) => Word | null;

/** The number beside the same label, where a statblock prints that label once. */
function besideLabel(drafts: readonly Draft[], number: Word): Finder | null {
  const { words: label, behind, between } = labelBeside(drafts, number);
  if (label.length === 0) return null;
  const [key, style] = [keyOf(textOf(label)), styleOfAll(label)];
  const find: Finder = (own) => {
    const words = own.flatMap(wordsOf);
    const [found, second] = spelledIn(words, key, label.length, style);
    const edge = found?.at(behind ? 0 : -1);
    if (!edge || second) return null;
    if (behind) {
      const before = words[words.indexOf(edge) - 1];
      return before && hasDigit(before) ? before : null;
    }
    const after = words.slice(words.indexOf(edge) + 1);
    if (between.dice && !(isDice(after.shift()?.text ?? '') && isSign(after[0]?.text ?? ''))) return null;
    if (isSign(after[0]?.text ?? '')) after.shift();
    const [next] = after;
    return next && hasDigit(next) ? next : null;
  };
  return find(drafts) === number ? find : null;
}

const firstNumber = (words: readonly Word[] | null | undefined): Word | null => words?.find(hasDigit) ?? null;

/** The number at the same place of a row of numbers, else of the line that stands after the same label. */
function byPlace(drafts: readonly Draft[], number: Word): Finder {
  const [row, spot] = [rowPlaceOf(drafts, [number]), spotOf(drafts, [number])];
  const opens = spot !== null && pieceAt(drafts, spot)?.[0] === number;
  return (own) => {
    const inRow = row && firstNumber(numberAt(own, row));
    if (inRow) return inRow;
    const [word] = (opens && spot && pieceAt(own, spot)) || [];
    return word && shapeOfWords([word]) === shapeOfWords([number]) ? word : null;
  };
}

/** What a token takes at `number`: the value the number opens, or where it stands further in, the number alone out of its line. `said`: the words the user pointed at, where it is this very one, so nothing doubts it but its own sign. */
function takenAt({ blocks, drafts, read }: Statblocks, frame: number, number: Word, role: TokenRole, said: readonly Word[] | null): TokenValue | null {
  const at = (drafts[frame] ?? []).findIndex((draft) => wordsOf(draft).includes(number));
  const item = blocks[frame]?.items[at];
  if (!item) return null;
  const printed = printedAt(read[frame] ?? [], number, said ?? []);
  if (opensItem(item, drafts[frame]?.[at], number)) {
    const doubt = said || item.doubt === UNSURE_LETTERS ? null : item.doubt;
    return { value: doubt === null ? printed.value : null, label: item.label, property: item.property, doubt: doubt ?? printed.doubt, places: item.places };
  }
  const label = textOf(labelBeside(drafts[frame] ?? [], number).words);
  return { value: printed.value, label: label === '' ? role : label, property: `${item.property}${LISTED}${role}`, doubt: printed.doubt, places: placesOf(wordsTaken(read[frame] ?? [], number, printed.value)) };
}

const opensItem = (item: SchemaItem, draft: Draft | undefined, number: Word): boolean => opensAt(item.value) !== null && firstNumber(draft?.value) === number;

/** What the user pointed at in statblock `frame`, as it is found in every other. */
function pointedIn(statblocks: Statblocks, frame: number, number: Word, role: TokenRole): (at: number) => TokenValue | null {
  const { blocks, drafts, read } = statblocks;
  const own = drafts[frame] ?? [];
  const index = own.findIndex((draft) => wordsOf(draft).includes(number));
  const item = blocks[frame]?.items[index];
  // An entry of a list goes by its own name; the list holds more than the role.
  const named = item && item.label !== null && opensItem(item, own[index], number) ? (item.property.startsWith('entries:') ? { labels: [labelWords(item.label)] } : { labels: [], property: item.property }) : null;
  const before = read[frame] ?? [];
  const finders = [sameCell(before, number), besideLabel(before, number), named ? null : byPlace(before, number)].flatMap((finder) => finder ?? []);
  return (at) => {
    const block = blocks[at];
    const under = named && block && valueFor(role, itemsUnder(block, named), true);
    if (under) return under;
    const words = read[at] ?? [];
    const found = finders.reduce<Word | null>((word, finder) => word ?? finder(words), null);
    return found && takenAt(statblocks, at, found, role, null);
  };
}

export interface Pointed {
  /** Per role the user spoke of, what they pointed at in a statblock; `null` for one the book prints none of. */
  readonly roles: ReadonlyMap<TokenRole, PointedAt | null>;
  /** The statblocks with every value ending where a number pointed at inside it begins, its label included: "11 Initiative +3" says one number once the other is known. */
  readonly rest: readonly SchemaBlock[];
  /** Per correction, the statblocks it is found in. */
  readonly changed: readonly (readonly number[])[];
}

/** The items with what stands before the numbers taken out of their middle (`taken`, by where they stand). */
function before(statblocks: Statblocks, at: number, taken: readonly TokenValue[]): SchemaBlock {
  const [drafts, inside] = [statblocks.drafts[at] ?? [], taken.filter((each) => each.property.includes(LISTED)).flatMap((each) => each.places)];
  const items = statblocks.blocks[at]?.items ?? [];
  if (inside.length === 0) return { items };
  return { items: items.map((item, index) => {
    const { value = [] } = drafts[index] ?? {};
    const starts = value.filter((word) => inside.some((place) => insidePlace(word, place))).map((word) => {
      const { words, behind } = labelBeside(drafts, word);
      return value.indexOf((behind ? undefined : words[0]) ?? word);
    });
    const end = Math.min(...starts);
    return end > 0 && end < Infinity ? { ...item, value: textOf(value.slice(0, end)), doubt: null } : item;
  }) };
}

/** What the user said of the roles. The statblock a number was pointed at in keeps it; in any other the last word that finds one there counts. */
export function pointedNumbers(corrections: readonly FrameCorrection[], statblocks: Statblocks): Pointed {
  const said = corrections.map(({ frame, correction }) => {
    if (correction.kind !== 'role') return null;
    const own = statblocks.read[frame] ?? [];
    const words = correction.at ? markedBy(own, correction.at) : [];
    const number = numberOf(own, words);
    if (!number || !NUMBERED.has(correction.role)) return { role: correction.role, frame, none: correction.at === null, find: null };
    const [mine, find] = [takenAt(statblocks, frame, number, correction.role, words), pointedIn(statblocks, frame, number, correction.role)];
    return { role: correction.role, frame, none: false, find: (at: number) => (at === frame ? mine : find(at)) };
  });
  const roles = new Map<TokenRole, PointedAt | null>();
  for (const role of new Set(said.flatMap((each) => each?.role ?? []))) {
    const last = said.flatMap((each) => (each?.role === role ? [each] : [])).reverse();
    const words = last.slice(0, last.findIndex((each) => each.none) < 0 ? last.length : last.findIndex((each) => each.none));
    roles.set(role, last[0]?.none ? null : (at) => [...words.filter((each) => each.frame === at), ...words.filter((each) => each.frame !== at)].flatMap(({ find }) => find?.(at) ?? []));
  }
  const rest = statblocks.blocks.map((_, at) => before(statblocks, at, [...roles.values()].flatMap((pointed) => pointed?.(at) ?? [])));
  return { roles, rest, changed: said.map((each) => (each === null ? [] : statblocks.blocks.flatMap((_, at) => (each.none || at === each.frame || each.find?.(at)?.value ? [at] : [])))) };
}
