import { describe, expect, it } from 'vitest';
import type { Translations } from '../../src/app/i18n';
import { TRANSLATIONS } from '../../src/app/i18n/languages';
import { en } from '../../src/app/i18n/locales/en';
import { lazyLocales, MISSING, packLocales, readStoredLocales, storeLocales, unpackLocales, type PackedLocales } from '../../src/app/i18n/packedLocale';
import type { Translation } from '../../src/app/i18n/types';

/** A table with keys of its own, as the real ones have English's. */
function table(texts: Record<string, unknown>): Translation {
  return texts as Translation;
}

/** `packed` as a build stores it and the plugin reads it again: through JSON. */
function stored(packed: PackedLocales): PackedLocales {
  return JSON.parse(JSON.stringify(packed)) as PackedLocales;
}

function roundTrip(translations: Translations, source: string): Translations {
  const origin = translations[source];
  if (!origin) throw new Error(`no ${source} table`);
  return unpackLocales(origin, stored(packLocales(translations, source)));
}

const source = table({ 'a.one': 'One', 'a.count': { one: '{count} thing', other: '{count} things' }, 'b.long': 'A long text', 'b.last': 'Last' });

describe('packed languages', () => {
  it('gives back every language of Atlas as it is, text for text', () => {
    const unpacked = roundTrip(TRANSLATIONS, 'en');

    expect(Object.keys(unpacked)).toEqual(Object.keys(TRANSLATIONS));
    expect(unpacked.en).toBe(en);
    for (const [code, original] of Object.entries(TRANSLATIONS)) {
      const texts = unpacked[code] ?? {};
      expect(texts, code).toEqual(original);
      expect(Object.keys(texts).length, code).toBe(Object.keys(original).length);
      expect(Object.keys(en).filter((key) => key in texts), code).toEqual(Object.keys(en).filter((key) => key in original));
    }
  });

  it('writes the keys of Atlas\' languages once: a packed language is its texts in English\'s order', () => {
    const packed = packLocales(TRANSLATIONS, 'en');
    const keys = Object.keys(en);

    expect(packed.keyCount).toBe(keys.length);
    for (const [code, language] of packed.languages) {
      if (code === 'en') expect(language).toBeNull();
      else expect(Object.keys(language ?? {}), code).toEqual(['values']);
      expect(language?.values.length ?? keys.length, code).toBe(keys.length);
    }
  });

  it('keeps a missing key missing, so it still falls back to English at lookup', () => {
    const translations = { xx: table({ 'b.last': 'Zuletzt', 'a.one': 'Eins' }), en: source };

    const packed = packLocales(translations, 'en');
    const unpacked = unpackLocales(source, stored(packed)).xx ?? {};

    expect(packed.languages[0]).toEqual(['xx', { values: ['Eins', MISSING, MISSING, 'Zuletzt'] }]);
    expect(unpacked).toEqual({ 'a.one': 'Eins', 'b.last': 'Zuletzt' });
    expect('a.count' in unpacked).toBe(false);
    expect(Object.hasOwn(unpacked, 'b.long')).toBe(false);
    expect(Object.keys(unpacked)).toEqual(['a.one', 'b.last']);
  });

  it('writes a text a language repeats once, and gives it back under every key that holds it', () => {
    const repeated = table({ 'a.one': 'Gleich', 'b.long': 'Gleich', 'b.last': 'Gleich', 'a.count': { other: 'Gleich' } });

    const packed = packLocales({ en: source, xx: repeated }, 'en');
    const unpacked = unpackLocales(source, stored(packed)).xx ?? {};

    expect(packed.languages[1]?.[1]?.values).toEqual(['Gleich', { other: 'Gleich' }, 1, 1]);
    expect(unpacked).toEqual(repeated);
    expect(Object.keys(unpacked)).toEqual(['a.one', 'a.count', 'b.long', 'b.last']);
  });

  it('writes a repeated text out again where naming its position would take more room', () => {
    const keys = Array.from({ length: 1001 }, (_, index) => `k.${index}`);
    const wide = table(Object.fromEntries(keys.map((key) => [key, key])));
    const texts = table(Object.fromEntries(keys.map((key, index) => [key, index >= 999 ? 'a' : `t${index}`])));

    const packed = stored(packLocales({ en: wide, xx: texts }, 'en'));

    expect(packed.languages[1]?.[1]?.values.slice(-2)).toEqual(['a', 'a']);
    expect(unpackLocales(wide, packed).xx).toEqual(texts);
  });

  it('refuses a packed text that names a position without a text, rather than show a wrong one', () => {
    const packed = stored(packLocales({ en: source, xx: table({ 'a.one': 'Eins' }) }, 'en'));
    const broken: PackedLocales = { ...packed, languages: [['xx', { values: ['Eins', MISSING, 2, 9] }]] };

    expect(() => unpackLocales(source, broken)).toThrow('The packed text of "b.long" names position 2, which holds no text');
  });

  it('writes a text of Atlas\' languages out again only where naming its first position would take as much room', () => {
    for (const [code, language] of packLocales(TRANSLATIONS, 'en').languages) {
      const first = new Map<string, number>();
      (language?.values ?? []).forEach((value, index) => {
        if (typeof value !== 'string') return;
        const earlier = first.get(value);
        if (earlier === undefined) first.set(value, index);
        else expect(String(earlier + 1).length, `${code}: ${value}`).toBeGreaterThanOrEqual(JSON.stringify(value).length);
      });
      expect((language?.values ?? []).some((value) => typeof value === 'number' && value !== MISSING), code).toBe(language !== null);
    }
  });

  it('keeps plural forms, each language with its own categories', () => {
    const forms = { one: '{count} вещь', few: '{count} вещи', many: '{count} вещей', other: '{count} вещи' };

    expect(roundTrip({ en: source, ru: table({ 'a.count': forms }) }, 'en').ru).toEqual({ 'a.count': forms });
  });

  it('keeps the texts a language holds under keys English lacks', () => {
    const extra = JSON.parse('{"a.one":"Eins","z.own":"Eigenes","__proto__":"Vorlage","z.forms":{"other":"viele"}}') as Translation;

    const packed = packLocales({ en: source, xx: extra }, 'en');
    const unpacked = unpackLocales(source, stored(packed)).xx ?? {};

    expect(packed.languages[1]?.[1]?.values).toEqual(['Eins', MISSING, MISSING, MISSING]);
    expect(Object.keys(unpacked)).toEqual(['a.one', 'z.own', '__proto__', 'z.forms']);
    expect(Object.entries(unpacked)).toEqual(Object.entries(extra));
    expect(Object.getPrototypeOf(unpacked)).toBe(Object.prototype);
  });

  it('marks a missing text with a value no text can be, which JSON holds', () => {
    expect(JSON.parse(JSON.stringify([MISSING]))).toEqual([MISSING]);
    for (const [code, language] of Object.entries(TRANSLATIONS)) {
      const kinds = new Set(Object.values(language).map((text) => (text === null ? 'null' : typeof text)));
      expect([...kinds].sort(), code).toEqual(['object', 'string']);
    }
    for (const value of [MISSING, 1, null, undefined, true, ['a'], { other: 1 }, { other: { nested: 'a' } }]) {
      expect(() => packLocales({ en: source, xx: table({ 'a.one': value }) }, 'en'), String(value)).toThrow('xx: "a.one" is neither a text nor its plural forms');
    }
  });

  it('keeps texts that only look like the mark for a missing one', () => {
    const lookalikes = table({ 'a.one': '0', 'a.count': { other: '0' }, 'b.long': '', 'b.last': 'null' });

    const unpacked = roundTrip({ xx: lookalikes, en: source }, 'en').xx ?? {};

    expect(unpacked).toEqual(lookalikes);
    expect(Object.keys(unpacked)).toHaveLength(4);
  });

  it('hands the source table on as it is, under every code it is registered with', () => {
    const unpacked = roundTrip({ en: source, 'en-GB': source, xx: table({}) }, 'en');

    expect(unpacked.en).toBe(source);
    expect(unpacked['en-GB']).toBe(source);
    expect(unpacked.xx).toEqual({});
  });

  it('refuses to pack against a language that is not registered', () => {
    expect(() => packLocales({ de: source }, 'en')).toThrow('"en" is not among the languages');
  });

  it('unpacks a stored language when it is first read, and only that one', () => {
    const broken = '{"values":';
    const held = storeLocales(stored(packLocales({ en: source, xx: table({ 'a.one': 'Eins' }), yy: table({ 'b.last': 'Letzte' }) }, 'en')));
    const read = lazyLocales(source, { ...held, languages: held.languages.map(([code, text]) => [code, code === 'yy' ? broken : text]) });

    expect(Object.keys(read)).toEqual(['en', 'xx', 'yy']);
    expect(read.en).toBe(source);
    expect(read.xx).toEqual({ 'a.one': 'Eins' });
    const first = read.xx;
    expect(read.xx).toBe(first);
    expect(() => read.yy).toThrow(SyntaxError);
  });

  it('stores every language of Atlas in less room than its JSON, and reads it back value for value', () => {
    const packed = stored(packLocales(TRANSLATIONS, 'en'));
    const held = storeLocales(packed);

    expect(readStoredLocales(held)).toEqual(packed);
    held.languages.forEach(([code, text], index) => {
      const table = packed.languages[index]?.[1];
      if (text !== null && table) expect(text.length, code).toBeLessThan(JSON.stringify(table).length * 0.98);
    });
  });

  it('stores texts that hold the marks, empty texts, plural forms, missing texts, repeats and extra keys as they are', () => {
    const lang = table({ 'a.one': '~ and ^ and |', 'a.count': { one: 'one ~', other: 'many ^' }, 'b.long': '', 'b.last': '#tag' });
    const repeated = table({ 'a.one': '^start', 'b.long': '^start', 'b.last': '' });
    const extra = JSON.parse('{"a.one":"Eins","z.own":"Eigenes ~","__proto__":"Vorlage"}') as Translation;
    const packed = stored(packLocales({ en: source, xx: lang, yy: repeated, zz: extra }, 'en'));

    const read = readStoredLocales(storeLocales(packed));

    expect(read).toEqual(packed);
    expect(packed.languages[2]?.[1]?.values).toEqual(['^start', MISSING, 1, '']);
    expect(Object.entries(unpackLocales(source, read).zz ?? {})).toEqual(Object.entries(extra));
  });

  it('shortens repeated words without changing literal codes, addresses or @ used as a separator', () => {
    const phrase = 'Inventar öffnen, Inventar wechseln, Inventar schließen. '.repeat(20);
    const lang = table({ 'a.one': phrase + '@a @@ @Z @0 mail@example.org', 'b.long': phrase + '@' });
    const withSeparator = table({ 'a.one': '~^|#' + phrase, 'b.last': phrase });
    const packed = packLocales({ en: source, xx: lang, yy: withSeparator }, 'en');
    const held = storeLocales(packed);

    expect(held.languages[1]?.[1]?.length).toBeLessThan(phrase.length * 2);
    expect(readStoredLocales(held)).toEqual(packed);
  });

  it('refuses to store a language whose texts hold every mark it may part them with', () => {
    const marks = '~^|#@%&*+=<>!;';

    expect(() => storeLocales(packLocales({ en: source, xx: table({ 'a.one': marks }) }, 'en'))).toThrow('so the language cannot be stored');
  });

  it('refuses a stored language at its first read when the source has other keys, and never touches the source language', () => {
    const held = storeLocales(stored(packLocales({ en: source, xx: table({ 'a.one': 'Eins' }) }, 'en')));
    const longer = table({ ...source, 'c.new': 'New' });
    const read = lazyLocales(longer, held);

    expect(read.en).toBe(longer);
    expect(() => read.xx).toThrow(/^Atlas' translations were packed for 4 source texts \(\w+\), but this build holds 5 /);
  });

  it('refuses to unpack against other keys than it was packed for, rather than show a text under the wrong key', () => {
    const packed = stored(packLocales({ en: source, xx: table({ 'a.one': 'Eins', 'b.last': 'Zuletzt' }) }, 'en'));
    const entries = Object.entries(source);
    const reordered = table(Object.fromEntries([...entries.slice(1), ...entries.slice(0, 1)]));
    const renamed = table(Object.fromEntries(entries.map(([key, text]) => [key === 'b.last' ? 'b.final' : key, text])));
    const shorter = table(Object.fromEntries(entries.slice(0, 3)));
    const longer = table({ ...source, 'c.new': 'New' });

    expect(unpackLocales(table({ ...source }), packed).xx).toEqual({ 'a.one': 'Eins', 'b.last': 'Zuletzt' });
    for (const other of [reordered, renamed, shorter, longer, table({})]) {
      expect(() => unpackLocales(other, packed)).toThrow(/^Atlas' translations were packed for 4 source texts \(\w+\), but this build holds \d+ \(\w+\)\. Build the plugin again\.$/);
    }
  });
});
