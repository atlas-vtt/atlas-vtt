import type { Message, MessageValues } from './types';

/**
 * Renders `message` in the language of `rules`: a `count` value picks the plural form, and `{name}`
 * placeholders take `values.name` (numbers formatted for that language). The same rule as Atlas's
 * `formatMessage` (`src/app/i18n/index.ts` on Atlas's beta); once this branch has it, import it from there.
 */
export function formatMessage(message: Message, rules: Intl.PluralRules, values?: MessageValues): string {
  const count = values?.count;
  let text: string;
  if (typeof message === 'string') text = message;
  else text = (typeof count === 'number' ? message[rules.select(count)] : undefined) ?? message.other;
  if (!values) return text;
  const numberLocale = rules.resolvedOptions().locale;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = values[name];
    if (value === undefined) return placeholder;
    return typeof value === 'number' ? value.toLocaleString(numberLocale) : value;
  });
}
