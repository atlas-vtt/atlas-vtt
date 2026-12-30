import { getLanguage } from 'obsidian';
import { formatMessage } from './format';
import { de } from './locales/de';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { it } from './locales/it';
import { pt } from './locales/pt';
import { ru } from './locales/ru';
import { zh } from './locales/zh';
import type { MessageKey, MessageValues, Translation } from './types';

export type { MessageKey } from './types';

/**
 * The companion's UI text, as Atlas does it (CLAUDE.md "Translations"): `t(key, values)`, English
 * as the source holding every key, a language as a folder `locales/<code>/` registered here under
 * Obsidian's language code, plural forms picked by `count`, lists joined with `formatList`.
 */
export const TRANSLATIONS: Readonly<Record<string, Translation>> = { en, de, es, fr, it, pt, ru, zh };

const DEFAULT_LOCALE = 'en';
const DEFAULT_PLURAL_RULES = new Intl.PluralRules(DEFAULT_LOCALE);

let locale = DEFAULT_LOCALE;
let translation: Translation = en;
let pluralRules = DEFAULT_PLURAL_RULES;

/** The supported language for `language`: the exact code, else its base language, else English. */
export function resolveLocale(language: string): string {
  const code = Object.keys(TRANSLATIONS).find((key) => key.toLowerCase() === language.toLowerCase());
  if (code) return code;
  const base = language.split('-')[0]?.toLowerCase() ?? '';
  return base in TRANSLATIONS ? base : DEFAULT_LOCALE;
}

export function setLocale(language: string): void {
  locale = resolveLocale(language);
  translation = TRANSLATIONS[locale] ?? en;
  pluralRules = new Intl.PluralRules(locale);
}

// Obsidian restarts when its language changes, so the language read at load holds.
setLocale(getLanguage());

/** The text for `key` in the active language, falling back to English. */
export function t(key: MessageKey, values?: MessageValues): string {
  const own = translation[key];
  if (own === undefined) return formatMessage(en[key] ?? key, DEFAULT_PLURAL_RULES, values);
  return formatMessage(own, pluralRules, values);
}

/** Joins `items` as the active language does: "a, b and c". */
export function formatList(items: readonly string[]): string {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(items);
}

/** The day `at` as a list says it: "Today", else its day and month, with the year where that is another. */
export function formatDay(at: number, now = Date.now()): string {
  const [day, today] = [new Date(at), new Date(now)];
  if (day.toDateString() === today.toDateString()) return t('list.today');
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', ...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) }).format(day);
}
