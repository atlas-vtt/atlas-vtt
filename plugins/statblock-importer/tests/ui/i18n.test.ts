import { describe, expect, it } from 'vitest';
import { formatList, resolveLocale, t, TRANSLATIONS } from '../../src/i18n';
import { formatMessage } from '../../src/i18n/format';
import { en } from '../../src/i18n/locales/en';

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();

describe('the importer\'s texts', () => {
  it('pick plural forms by count and fill placeholders', () => {
    expect(t('found.countLive', { count: 1 })).toBe('1 statblock found');
    expect(t('found.countLive', { count: 1520 })).toBe('1,520 statblocks found');
    expect(formatMessage('{a} and {b}', new Intl.PluralRules('en'), { a: 'x' })).toBe('x and {b}');
    expect(formatList(['Thresholds', 'Experience', 'Senses'])).toBe('Thresholds, Experience, and Senses');
    expect(resolveLocale('pt-BR')).toBe('pt');
    expect(resolveLocale('de-AT')).toBe('de');
    expect(resolveLocale('zh-CN')).toBe('zh');
    expect(resolveLocale('ja')).toBe('en');
  });

  it('give every plural message its other form, and the same placeholders in every form', () => {
    for (const [key, message] of Object.entries(en)) {
      if (typeof message === 'string') continue;
      expect(message.other, key).toBeTruthy();
      for (const form of Object.values(message)) expect(placeholders(form), key).toEqual(placeholders(message.other));
    }
  });

  it('end in dots only while something is under way ("Reading…"), never as the name of a button, menu entry, command or search field', () => {
    const texts = (message: (typeof en)[keyof typeof en] | undefined): string[] => (message === undefined ? [] : typeof message === 'string' ? [message] : Object.values(message));
    const dotted = (message: Parameters<typeof texts>[0]): boolean => texts(message).some((text) => /(…|\.\.\.)\s*$/.test(text));
    const underWay = /(^|[.:!] )[A-Z]?[a-z]*ing\b[^.…]*…$/;
    expect(Object.entries(en).filter(([, message]) => dotted(message) && !texts(message).every((text) => underWay.test(text)))).toEqual([]);
    for (const [code, locale] of Object.entries(TRANSLATIONS)) {
      expect(Object.keys(en).filter((key) => dotted(locale?.[key as keyof typeof en] as Parameters<typeof texts>[0]) && !dotted(en[key as keyof typeof en])), code).toEqual([]);
    }
  });

  it('keep each file\'s keys under its own name', () => {
    expect(Object.keys(en).every((key) => /^[a-z][A-Za-z]*\.[\w.-]+$/.test(key))).toBe(true);
  });

  it('provide complete, placeholder-matching translations for all 8 Atlas languages', () => {
    const expectedLocales = ['en', 'de', 'es', 'fr', 'it', 'pt', 'ru', 'zh'];
    expect(Object.keys(TRANSLATIONS).sort()).toEqual([...expectedLocales].sort());
    const enKeys = Object.keys(en).sort();
    for (const code of expectedLocales) {
      if (code === 'en') continue;
      const locale = TRANSLATIONS[code];
      expect(locale, code).toBeDefined();
      expect(Object.keys(locale ?? {}).sort(), `${code} keys`).toEqual(enKeys);
      for (const [key, enMsg] of Object.entries(en)) {
        const msg = locale?.[key as keyof typeof en];
        expect(msg, `${code}:${key}`).toBeDefined();
        if (typeof enMsg === 'string') {
          expect(typeof msg, `${code}:${key} string`).toBe('string');
          if (typeof msg === 'string') {
            expect(msg.trim().length, `${code}:${key} non-empty`).toBeGreaterThan(0);
            expect(placeholders(msg), `${code}:${key} placeholders`).toEqual(placeholders(enMsg));
          }
        } else {
          expect(typeof msg, `${code}:${key} plural`).toBe('object');
          if (msg && typeof msg === 'object') {
            expect(msg.other, `${code}:${key} other`).toBeTruthy();
            const expected = placeholders(enMsg.other);
            for (const [form, text] of Object.entries(msg)) {
              expect(text, `${code}:${key}.${form}`).toBeTruthy();
              expect(placeholders(text ?? ''), `${code}:${key}.${form} placeholders`).toEqual(expected);
            }
          }
        }
      }
    }
  });
});
