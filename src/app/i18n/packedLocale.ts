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

/** `PackedLocales` as a bundle holds them: every packed table as JSON text of its own, so a language costs nothing until it is read. */
export interface StoredLocales {
  readonly keyCount: number;
  readonly keyHash: string;
  readonly languages: ReadonlyArray<readonly [code: string, table: string | null]>;
}

export function storeLocales(packed: PackedLocales): StoredLocales {
  return { ...packed, languages: packed.languages.map(([code, table]) => [code, table && JSON.stringify(table)]) };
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
    const unpack = (packed: string): Translation => unpackTable(JSON.parse(packed) as PackedLocale, (keys ??= keysPackedFor(source, stored)));
    Object.defineProperty(translations, code, { enumerable: true, get: () => (table ??= text === null ? source : unpack(text)) });
  }
  return translations;
}
