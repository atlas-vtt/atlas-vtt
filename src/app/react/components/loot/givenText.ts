import { t } from '../../../i18n';

/** An item as a notice names it: "Rope", or "3 × Rope". */
export const itemLabel = (item: string, count: number): string => (count > 1 ? t('loot.give.copies', { count, item }) : item);

/** What became of `count` copies of an item handed to someone, of which `given` had room there. */
export function givenText(item: string, name: string, given: number, count: number): string {
  if (given === 0) return t('loot.give.failed', { item: itemLabel(item, count), name });
  const values = { item: itemLabel(item, given), name };
  return given < count ? t('loot.give.short', { ...values, count: count - given }) : t('loot.give.done', values);
}
