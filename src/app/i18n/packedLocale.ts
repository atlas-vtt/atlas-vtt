import { hashText } from '../utils/hashing';
import type { Translations } from '.';
import type { Message, Translation } from './types';

/** Stands in a packed table where the language has no text for the key: a text is a string or its plural forms, never a number. */
export const MISSING = 0;

/**
 * A language's texts without their keys: `values[i]` belongs to the i-th key of the source table. A text the
 * table already holds at an earlier position stands there as that position plus one, so it is written once.
 */
interface PackedLocale {
  readonly values: ReadonlyArray<Message | number>;
  /** The texts under keys the source table lacks. */
  readonly extra?: Readonly<Record<string, Message>>;
}

/** Every language of a build, packed against the keys of one of them (the source table). */
export interface PackedLocales {
  readonly keyCount: number;
  readonly keyHash: string;
  /** In the order they were registered; `null` is the source table itself. */
  readonly languages: ReadonlyArray<readonly [code: string, table: PackedLocale | null]>;
}

function keyHash(keys: readonly string[]): string {
  return hashText(JSON.stringify(keys));
}

function isMessage(value: unknown): value is Message {
  if (typeof value === 'string') return true;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value).every((form) => typeof form === 'string');
}

function packTable(code: string, table: Translation, keys: readonly string[], known: ReadonlySet<string>): PackedLocale {
  const texts = new Map<string, Message>();
  for (const [key, value] of Object.entries<unknown>(table)) {
    if (!isMessage(value)) throw new Error(`${code}: "${key}" is neither a text nor its plural forms, so the language cannot be packed`);
    texts.set(key, value);
  }
  const first = new Map<string, number>();
  const values = keys.map((key, index) => {
    const text = texts.get(key);
    if (text === undefined) return MISSING;
    if (typeof text !== 'string') return text;
    const earlier = first.get(text);
    if (earlier === undefined) first.set(text, index);
    else if (String(earlier + 1).length < JSON.stringify(text).length) return earlier + 1;
    return text;
  });
  const extra = Object.fromEntries([...texts].filter(([key]) => !known.has(key)));
  return Object.keys(extra).length > 0 ? { values, extra } : { values };
}

/**
 * `translations` with every key written once: each language but `sourceCode` keeps only its texts,
 * in the order of the source table's keys. `unpackLocales` gives the same tables back.
 */
export function packLocales(translations: Translations, sourceCode: string): PackedLocales {
  const source = translations[sourceCode];
  if (!source) throw new Error(`"${sourceCode}" is not among the languages, so the others cannot be packed against it`);
  const keys = Object.keys(source);
  const known = new Set(keys);
  return {
    keyCount: keys.length,
    keyHash: keyHash(keys),
    languages: Object.entries(translations).map(([code, table]) => [code, table === source ? null : packTable(code, table, keys, known)]),
  };
}

function unpackTable(packed: PackedLocale, keys: readonly string[]): Translation {
  const texts: Array<[string, Message]> = [];
  packed.values.forEach((value, index) => {
    const key = keys[index];
    if (key === undefined || value === MISSING) return;
    if (typeof value !== 'number') {
      texts.push([key, value]);
      return;
    }
    const earlier = packed.values[value - 1];
    if (typeof earlier !== 'string') throw new Error(`The packed text of "${key}" names position ${value}, which holds no text`);
    texts.push([key, earlier]);
  });
  return Object.fromEntries([...texts, ...Object.entries(packed.extra ?? {})]);
}

/** The keys `packed` was packed for, which `source` must still hold in that order: texts are matched to keys by position alone. */
function keysPackedFor(source: Translation, packed: Pick<PackedLocales, 'keyCount' | 'keyHash'>): string[] {
  const keys = Object.keys(source);
  const hash = keyHash(keys);
  if (keys.length !== packed.keyCount || hash !== packed.keyHash) {
    throw new Error(
      `Atlas' translations were packed for ${packed.keyCount} source texts (${packed.keyHash}), but this build holds ${keys.length} (${hash}). Build the plugin again.`,
    );
  }
  return keys;
}

/**
 * The tables `packLocales` packed, read against the keys of `source` as it is now. Texts are matched to
 * keys by position alone, so a source table with other keys, or the same keys in another order, throws
 * instead of showing a text under the wrong key. A language's keys come back in the source table's
 * order, not its own, so nothing may go by the order of a table's keys.
 */
export function unpackLocales(source: Translation, packed: PackedLocales): Translations {
  const keys = keysPackedFor(source, packed);
  return Object.fromEntries(packed.languages.map(([code, table]) => [code, table ? unpackTable(table, keys) : source]));
}

/** `PackedLocales` as a bundle holds them: every packed table as text of its own, so a language costs nothing until it is read. */
export interface StoredLocales {
  readonly keyCount: number;
  readonly keyHash: string;
  readonly languages: ReadonlyArray<readonly [code: string, table: string | null]>;
}

/**
 * A packed table as JSON: two marks, then its texts in one string, one per key, parted by the first mark, so a text
 * costs one character more instead of three. A slot that starts with the second mark names an earlier position
 * (`PackedLocale.values`); plural forms and missing texts stand in the map by position, their slot empty.
 */
type StoredTable = readonly [marks: string, texts: string, others: Readonly<Record<number, Message | typeof MISSING>>, words: string[], extra?: PackedLocale['extra']];

/** Characters JSON and a template literal write as themselves, so a mark is one character in the bundle. */
const MARKS = [...'~^|#@%&*+=<>!;'];

function freeMark(taken: ReadonlySet<string>): string {
  const mark = MARKS.find((candidate) => !taken.has(candidate));
  if (mark === undefined) throw new Error(`Every mark the packed languages may use (${MARKS.join(' ')}) stands in a text, so the language cannot be stored`);
  return mark;
}

const WORD_CODES = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** One dictionary per language keeps the other languages cold. A literal @ doubles, including in the slot marks. */
function packWords(text: string): [string, string[]] {
  const pattern = /\p{L}{4,}/gu;
  const counts = new Map<string, number>();
  for (const word of text.match(pattern) ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
  const savings = (word: string): number => (word.length - 2) * (counts.get(word) ?? 0) - word.length - 3;
  const words = [...counts.keys()].filter((word) => savings(word) > 0).sort((a, b) => savings(b) - savings(a)).slice(0, WORD_CODES.length);
  const codes = new Map(words.map((word, index) => [word, '@' + WORD_CODES.charAt(index)]));
  return [text.replaceAll('@', '@@').replace(pattern, (word) => codes.get(word) ?? word), words];
}

function unpackWords(text: string, words: readonly string[]): string {
  return text.replace(/@([@a-zA-Z0-9])/g, (_, code: string) => {
    if (code === '@') return '@';
    const word = words[WORD_CODES.indexOf(code)];
    if (word === undefined) throw new Error(`The packed language has no word for @${code}`);
    return word;
  });
}

function storeTable(table: PackedLocale): string {
  const texts = table.values.filter((value) => typeof value === 'string');
  const separator = freeMark(new Set(texts.join('')));
  const reference = freeMark(new Set([separator, ...texts.map((text) => text.charAt(0))]));
  const others: Record<number, Message | typeof MISSING> = {};
  const slots = table.values.map((value, index) => {
    if (typeof value === 'string') return value;
    if (typeof value === 'number' && value !== MISSING) return `${reference}${value}`;
    others[index] = value;
    return '';
  });
  const [encoded, words] = packWords(slots.join(separator));
  const stored: StoredTable = [separator + reference, encoded, others, words];
  return JSON.stringify(table.extra ? [...stored, table.extra] : stored);
}

/** Patches the split texts in place: a language is read once, cold, where a callback for each of its thousands of slots costs more. */
function readTable(text: string): PackedLocale {
  const [marks, texts, others, words, extra] = JSON.parse(text) as StoredTable;
  const values: Array<Message | number> = unpackWords(texts, words).split(marks.charAt(0));
  const reference = marks.charCodeAt(1);
  for (let index = 0; index < values.length; index++) {
    const slot = values[index];
    if (typeof slot === 'string' && slot.charCodeAt(0) === reference) values[index] = Number(slot.slice(1));
  }
  for (const [index, value] of Object.entries(others)) values[Number(index)] = value;
  return extra ? { values, extra } : { values };
}

export function storeLocales(packed: PackedLocales): StoredLocales {
  return { ...packed, languages: packed.languages.map(([code, table]) => [code, table && storeTable(table)]) };
}

/** The tables `storeLocales` stored, packed again. */
export function readStoredLocales(stored: StoredLocales): PackedLocales {
  return { ...stored, languages: stored.languages.map(([code, table]) => [code, table === null ? null : readTable(table)]) };
}

/**
 * The tables of `stored`, each unpacked when it is first read: Atlas reads the one language Obsidian speaks,
 * and unpacking all of them at every start was time Obsidian waited for the plugin. A source table with
 * other keys than the tables were packed for throws at that first read, as `unpackLocales` does.
 */
export function lazyLocales(source: Translation, stored: StoredLocales): Translations {
  let keys: string[] | undefined;
  const translations: Record<string, Translation> = {};
  for (const [code, text] of stored.languages) {
    let table: Translation | undefined;
    const unpack = (packed: string): Translation => unpackTable(readTable(packed), (keys ??= keysPackedFor(source, stored)));
    Object.defineProperty(translations, code, { enumerable: true, get: () => (table ??= text === null ? source : unpack(text)) });
  }
  return translations;
}
