import type { FieldValue } from '../atlasModel/statblocks/model/templateTypes';
import type { Word } from '../bookSchema/frameWords';
import { textOf } from '../bookSchema/printedLines';
import { numbersIn, SIGNS } from '../bookSchema/printedNumber';
import type { PrintedPlace, SchemaItem } from '../bookSchema/schemaTypes';

/**
 * The last guard: every number and sign a statblock is written with, one by one, against the words of its frame it
 * was read from. What was made of the words between the page and the note is not asked: a number that is not
 * printed there so, or is printed there and not written, is told by the path of its value. Pure.
 */

type Fields = Readonly<Record<string, FieldValue>>;

const SIGN_BEFORE = new RegExp(`[${SIGNS.slice(0, -1)}\u00b1-]\\s*$`);

const plainText = (value: FieldValue | undefined): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

/** The numbers a value holds. One kept as a number shows no plus; its sheet says whether it has one. */
function written(value: FieldValue | undefined): Written[] {
  if (value === undefined || value === null) return [];
  if (typeof value === 'number') return [{ number: String(value), bare: true }];
  if (Array.isArray(value)) return value.flatMap(written);
  // An entry reads as its name and its text, a sign at the end of the one before the number that opens the other.
  if (typeof value === 'object') return 'desc' in value ? [...written(`${plainText(value.name)} ${plainText(value.desc)}`), ...Object.entries(value).flatMap(([key, each]) => (key === 'name' || key === 'desc' ? [] : written(each)))] : Object.values(value).flatMap(written);
  return numbersIn(String(value)).map((number) => ({ number, bare: false }));
}

interface Written { readonly number: string; readonly bare: boolean }

const isSame = (own: Written, printed: string): boolean => printed === own.number || (own.bare && printed === `+${own.number}`);

function valueAt(fields: Fields, path: string): FieldValue | undefined {
  return path.split('.').reduce<FieldValue | undefined>((value, step) => (value !== null && typeof value === 'object' ? (value as Record<string, FieldValue>)[step] : undefined), fields as FieldValue);
}

const isAt = (word: Word, places: readonly PrintedPlace[]): boolean => places.some(({ page, rects }) => page === word.page && rects.some(([x0, y0, x1, y1]) => {
  const [x, y] = [(word.x0 + word.x1) / 2, (word.y0 + word.y1) / 2];
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}));

/** The numbers printed that none of `own` is, and those of `own` that are not printed. */
function difference(own: readonly Written[], printed: readonly string[]): { readonly lost: readonly string[]; readonly changed: readonly Written[] } {
  const lost = [...printed];
  const changed = own.filter((each) => {
    const at = lost.findIndex((number) => isSame(each, number));
    if (at >= 0) lost.splice(at, 1);
    return at < 0;
  });
  return { lost, changed };
}

/** The token's number is one its line prints, and no sign stands before it that it has not. */
function isPrinted(number: string, places: readonly PrintedPlace[], words: readonly Word[]): boolean {
  const own = words.filter((word) => isAt(word, places));
  const [first] = own;
  if (!first || difference(written(number), numbersIn(textOf(own))).changed.length > 0) return false;
  const [figures = ''] = /\d+/.exec(number) ?? [];
  const at = own.find((word) => word.text.includes(figures)) ?? first;
  const before = words.filter((word) => word.page === at.page && word.x1 <= at.x0 && word.y0 < (at.y0 + at.y1) / 2 && word.y1 > (at.y0 + at.y1) / 2);
  const line = `${textOf(before)} ${at.text.slice(0, at.text.indexOf(figures))}`;
  return !SIGN_BEFORE.test(line) || new RegExp(`[${SIGNS}]`).test(number);
}

/** What the guard is shown of a statblock: its values, the items each was written of, where the token's numbers stand, and the frame's words as they are read. */
export interface Guarded {
  readonly fields: Fields;
  readonly items: Readonly<Record<string, readonly SchemaItem[]>>;
  readonly tokens: Readonly<Record<string, readonly PrintedPlace[]>>;
  readonly words: readonly Word[];
}

/** The paths of the values whose numbers are not those their words print. */
export function changedNumbers({ fields, items, tokens, words }: Guarded): string[] {
  const token = Object.entries(tokens).filter(([key, places]) => {
    const value = fields[key];
    return value !== undefined && value !== null && !isPrinted(plainText(value), places, words);
  }).map(([key]) => key);
  // Values cut from one item ("16 (+3)": a score and its modifier) hold its numbers together. A name's numbering is left out of it.
  const pieces = new Map<SchemaItem, string[]>();
  for (const [path, own] of Object.entries(items)) for (const item of own) if (path !== 'name') pieces.set(item, [...(pieces.get(item) ?? []), path]);
  const read = [...pieces].flatMap(([item, paths]) => {
    const [first = ''] = paths;
    // Several items may be lines of one value.
    const beside = paths.flatMap((path) => (items[path] ?? []).filter((other) => other !== item));
    const own = [...new Set(paths)].flatMap((path) => written(valueAt(fields, path)));
    const { lost, changed } = difference(own, [...item.numbers, ...beside.flatMap(({ numbers }) => numbers)]);
    // Names stand on the sheet as keys and labels, and a cell's may come from the head of its table.
    const named = numbersIn(`${item.label ?? ''} ${item.parts.map((part) => part.label ?? '').join(' ')}`);
    return changed.some(({ number }) => !named.includes(number)) || lost.some((number) => !named.includes(number)) ? [first] : [];
  });
  return [...new Set([...token, ...read])];
}
