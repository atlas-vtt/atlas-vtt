import type { Draft } from '../drafts';
import type { Word } from '../frameWords';
import { openingNumber } from '../numberText';
import { keyOf, textOf } from '../printedLines';
import { placesOf } from '../printedPlaces';
import type { FrameCorrection, SchemaBlock, SchemaItem, TokenRole, TokenValue } from '../schemaTypes';
import { itemsUnder, labelWords, LISTED, NUMBERED, valueFor, type PointedAt } from '../tokenValues';
import { pieceAt, spotOf } from './carry';
import { shapeOfWords, spelledIn } from './likeness';
import { insidePlace, markedBy, styleOfAll, wordsOf } from './markedWords';
import { numberAt, rowPlaceOf } from './numberRow';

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
const numberIn = (word: Word): string => /[+\u2212\u2013-]?(?:\d*d\d+|\d+)/i.exec(word.text)?.[0] ?? '';

/** The number among the marked words, or where they have none, as its label, the one they name: the next in what they stand in, else the last before them. */
function numberOf(drafts: readonly Draft[], words: readonly Word[]): Word | null {
  const own = words.find(hasDigit);
  const last = words.at(-1);
  if (own || !last) return own ?? null;
  const around = wordsOf(drafts.find((draft) => wordsOf(draft).includes(last)) ?? { kind: 'text', label: [], value: [], heading: null });
  const at = around.indexOf(last);
  return around.slice(at + 1).find(hasDigit) ?? around.slice(0, at).findLast(hasDigit) ?? null;
}

/** The words on the number's line that name it: those before it back to the last number or mark, else those behind it ("6 HP"). */
function labelBeside(drafts: readonly Draft[], number: Word): { readonly words: readonly Word[]; readonly behind: boolean } {
  const line = drafts.flatMap(wordsOf).filter((word) => word.page === number.page && word.line === number.line);
  const at = line.indexOf(number);
  const letters = (words: readonly Word[]): Word[] => {
    const end = words.findIndex((word) => !/^\p{L}\D*$/u.test(word.text) || /[,;.]$/.test(word.text));
    return words.slice(0, end < 0 ? words.length : end);
  };
  const before = letters(line.slice(0, at).reverse()).reverse();
  return before.length > 0 ? { words: before, behind: false } : { words: letters(line.slice(at + 1)), behind: true };
}

type Finder = (drafts: readonly Draft[]) => Word | null;

/** The number beside the same label, where a statblock prints that label once. */
function besideLabel(drafts: readonly Draft[], number: Word): Finder | null {
  const { words: label, behind } = labelBeside(drafts, number);
  if (label.length === 0) return null;
  const [key, style] = [keyOf(textOf(label)), styleOfAll(label)];
  const find: Finder = (own) => {
    const words = own.flatMap(wordsOf);
    const [found, second] = spelledIn(words, key, label.length, style);
    const edge = found?.at(behind ? 0 : -1);
    if (!edge || second) return null;
    const next = words[words.indexOf(edge) + (behind ? -1 : 1)];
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

/** What a token takes at `number`: the value the number opens, or where it stands further in, the number alone out of its line. `said`: the user pointed at this very one, so nothing doubts it. */
function takenAt({ blocks, drafts }: Statblocks, frame: number, number: Word, role: TokenRole, said: boolean): TokenValue | null {
  const at = (drafts[frame] ?? []).findIndex((draft) => wordsOf(draft).includes(number));
  const item = blocks[frame]?.items[at];
  if (!item) return null;
  if (opensItem(item, drafts[frame]?.[at], number)) {
    const doubt = said ? null : item.doubt;
    return { value: doubt === null ? openingNumber(item.value) : null, label: item.label, property: item.property, doubt, places: item.places };
  }
  const label = textOf(labelBeside(drafts[frame] ?? [], number).words);
  return { value: numberIn(number), label: label === '' ? role : label, property: `${item.property}${LISTED}${role}`, doubt: null, places: placesOf([number]) };
}

const opensItem = (item: SchemaItem, draft: Draft | undefined, number: Word): boolean => openingNumber(item.value) !== null && firstNumber(draft?.value) === number;

/** What the user pointed at in statblock `frame`, as it is found in every other. */
function pointedIn(statblocks: Statblocks, frame: number, number: Word, role: TokenRole): (at: number) => TokenValue | null {
  const { blocks, drafts, read } = statblocks;
  const own = drafts[frame] ?? [];
  const index = own.findIndex((draft) => wordsOf(draft).includes(number));
  const item = blocks[frame]?.items[index];
  // An entry of a list goes by its own name; the list holds more than the role.
  const named = item && item.label !== null && opensItem(item, own[index], number) ? (item.property.startsWith('entries:') ? { labels: [labelWords(item.label)] } : { labels: [], property: item.property }) : null;
  const before = read[frame] ?? [];
  const finders = [besideLabel(before, number), named ? null : byPlace(before, number)].flatMap((finder) => finder ?? []);
  return (at) => {
    const block = blocks[at];
    const under = named && block && valueFor(role, itemsUnder(block, named), true);
    if (under) return under;
    const words = read[at] ?? [];
    const found = finders.reduce<Word | null>((word, finder) => word ?? finder(words), null);
    return found && takenAt(statblocks, at, found, role, false);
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
    const number = correction.at && numberOf(own, markedBy(own, correction.at));
    if (!number || !NUMBERED.has(correction.role)) return { role: correction.role, frame, none: correction.at === null, find: null };
    const [mine, find] = [takenAt(statblocks, frame, number, correction.role, true), pointedIn(statblocks, frame, number, correction.role)];
    return { role: correction.role, frame, none: false, find: (at: number) => (at === frame ? mine : find(at)) };
  });
  const roles = new Map<TokenRole, PointedAt | null>();
  for (const role of new Set(said.flatMap((each) => each?.role ?? []))) {
    const last = said.flatMap((each) => (each?.role === role ? [each] : [])).reverse();
    const words = last.slice(0, last.findIndex((each) => each.none) < 0 ? last.length : last.findIndex((each) => each.none));
    roles.set(role, last[0]?.none ? null : (at) => [...words.filter((each) => each.frame === at), ...words.filter((each) => each.frame !== at)].flatMap(({ find }) => find?.(at) ?? []));
  }
  const rest = statblocks.blocks.map((_, at) => before(statblocks, at, [...roles.values()].flatMap((pointed) => pointed?.(at).slice(0, 1) ?? [])));
  return { roles, rest, changed: said.map((each) => (each === null ? [] : statblocks.blocks.flatMap((_, at) => (each.none || at === each.frame || each.find?.(at)?.value ? [at] : [])))) };
}
