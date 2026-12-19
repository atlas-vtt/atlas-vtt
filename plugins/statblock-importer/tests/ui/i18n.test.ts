import { describe, expect, it } from 'vitest';
import { formatList, resolveLocale, t } from '../../src/i18n';
import { formatMessage } from '../../src/i18n/format';
import { en } from '../../src/i18n/locales/en';

describe('the importer\'s texts', () => {
  it('pick plural forms by count and fill placeholders', () => {
    expect(t('found.countLive', { count: 1 })).toBe('1 statblock found');
    expect(t('found.countLive', { count: 1520 })).toBe('1,520 statblocks found');
    expect(formatMessage('{a} and {b}', new Intl.PluralRules('en'), { a: 'x' })).toBe('x and {b}');
    expect(formatList(['Thresholds', 'Experience', 'Senses'])).toBe('Thresholds, Experience, and Senses');
    expect(resolveLocale('pt-BR')).toBe('en');
  });

  it('give every plural message its other form, and the same placeholders in every form', () => {
    for (const [key, message] of Object.entries(en)) {
      if (typeof message === 'string') continue;
      expect(message.other, key).toBeTruthy();
      const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').sort();
      for (const form of Object.values(message)) expect(placeholders(form), key).toEqual(placeholders(message.other));
    }
  });

  it('keep each file\'s keys under its own name', () => {
    expect(Object.keys(en).every((key) => /^[a-z][A-Za-z]*\.[\w.-]+$/.test(key))).toBe(true);
  });
});
