/**
 * An ability's own uses in its inline editor, typed as two more of its parts: how many, and the
 * recovery button that gives them back. Pure.
 */

import { t } from '../../../i18n';
import type { RecoveryButton } from '../../../recovery/recoveryTypes';
import type { EntryExtraShape, EntryShape, FieldValue } from '../../model/templateTypes';
import { ENTRY_COUNTER_KEY, entryCounter, withEntryCounter } from '../../values/entryCounters';
import { isPlainRecord } from '../../values/fieldValueOf';

/** Keys no part of a template can have, which hold no dot. */
const USES = `${ENTRY_COUNTER_KEY}.max`;
const RESET = `${ENTRY_COUNTER_KEY}.reset`;
/** The most uses an ability carries, as many as a player's page takes. */
const MAX_USES = 99;

type Buttons = readonly Pick<RecoveryButton, 'id' | 'name'>[];

/** Whether a part typed is one of an ability's uses. */
export const isUsesPart = (key: string): boolean => key === USES || key === RESET;

/** The parts an ability's uses are typed in; none where its list has no uses, the rest only where there are any to pick. */
export function usesParts(shape: EntryShape | undefined, buttons: Buttons): EntryExtraShape[] {
  if (shape?.counters !== true) return [];
  const rest: EntryExtraShape[] = buttons.length > 0 ? [{ key: RESET, label: t('statblockEditor.usesBack'), type: 'choice', options: buttons.map((button) => button.name) }] : [];
  return [{ key: USES, label: t('statblockEditor.uses'), type: 'number' }, ...rest];
}

/** An ability's uses as those parts show them. */
export function usesTexts(item: FieldValue | null, shape: EntryShape | undefined, buttons: Buttons): Record<string, string> {
  const row = item === null ? null : entryCounter(item, shape);
  return row === null ? {} : { [USES]: String(row.max), [RESET]: buttons.find((button) => button.id === row.reset)?.name ?? '' };
}

/** The ability with its uses as typed: none for an empty or unreadable count; the uses spent stay. */
export function withUsesTexts(item: FieldValue, shape: EntryShape | undefined, buttons: Buttons, texts: Readonly<Record<string, string>>): FieldValue {
  if (shape?.counters !== true || !Object.keys(texts).some(isUsesPart)) return item;
  const held = entryCounter(item, shape);
  const count = texts[USES] === undefined ? held?.max ?? (texts[RESET] ? 1 : 0) : Number(texts[USES].trim());
  if (!Number.isInteger(count) || count <= 0) return isPlainRecord(item) && item[ENTRY_COUNTER_KEY] !== undefined ? withEntryCounter(item, null) : item;
  const reset = texts[RESET] === undefined ? held?.reset ?? null : buttons.find((button) => button.name === texts[RESET])?.id ?? null;
  return withEntryCounter(item, { max: Math.min(MAX_USES, count), used: held?.used ?? 0, reset });
}
