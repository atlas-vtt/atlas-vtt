import { t } from '../../../../i18n';
import { isLootBaseLoaded, isLootBaseUnreadable, lootBaseItemCount, needsBases, type LootBase } from '../../../../loot/LootBaseReader';

/** Whether a base, once read, gives nothing for a reason the GM has to see to. */
export const baseProblem = (base: LootBase | undefined): boolean => base !== undefined && (base.missing || base.views.length === 0 || needsBases(base) || isLootBaseUnreadable(base));

/** What a base holds, or why it cannot be read; `counted` words how many notes it has. */
export function baseSummary(base: LootBase | undefined, counted: (count: number) => string): string {
  if (!base || !isLootBaseLoaded(base)) return t('csm.loot.reading');
  if (base.missing) return t('csm.loot.notFound');
  if (needsBases(base)) return t('csm.loot.basesOff');
  if (isLootBaseUnreadable(base)) return t('loot.unreadable');
  if (base.views.length === 0) return t('csm.loot.noViews');
  return `${t('csm.loot.views', { count: base.views.length })} · ${counted(lootBaseItemCount(base))}`;
}
