import { t } from '../../../i18n';
import type { FixResult } from '../../../teach/fixResult';
import type { TeachState } from '../../../teach/teachMachine';

/** What the bar and the line over the spread say of checking a book. Pure. */

/**
 * The bar's word on checking: how many questions are `left` (`checkQueue.ts`), or while the first step reads the book, that
 * it does. With none left it says nothing: that the reading doubts nothing does not mean that anyone has looked.
 */
export const teachBarText = (state: TeachState, left: number): string => (state.step > 0 && !state.read ? t('teach.reading') : checkBarText(left));

/** Every word the bar may say of checking, one to a line, which it keeps room for; a count of up to two digits, or of as many as are `left`. */
export const checkBarRoom = (left: number): string => [t('teach.reading'), t('book.toCheck', { count: Math.max(left, 99) })].join('\n');

/** The bar's word on how many questions are left to check; nothing with none left. */
export const checkBarText = (left: number): string => (left > 0 ? t('book.toCheck', { count: left }) : '');

/** The line over the spread while teaching: that a step failed. */
export const teachLine = ({ phase }: TeachState): { readonly text: string; readonly alert: boolean } | null =>
  phase.kind === 'failed' ? { text: t('teach.failed', { message: phase.message }), alert: true } : null;

/** What the line says a fix did: `field` the fixed field's label; `own` the fixed statblock's id; `name` the name of the statblock fixed. */
export interface FixLineText {
  readonly said: string;
  /** Statblocks the user changed or confirmed that kept their value, with the way to change them too. */
  readonly kept: { readonly said: string; readonly action: string } | null;
  /** Fixes of the same field the rules now read otherwise. */
  readonly differ: string | null;
  /** Other statblocks it changed, which Show turns to. */
  readonly others: readonly string[];
}

export function fixLine(result: FixResult, field: string, own: string | null, name: string): FixLineText {
  const others = result.changed.filter((id) => id !== own);
  const said = result.reach === 'none' && result.changed.length === 0
    ? t('fix.nothing', { field })
    : others.length > 0 ? t('fix.changed', { field, count: result.changed.length }) : t('fix.here', { field });
  const kept = result.kept.length > 0 ? { said: t('fix.kept', { count: result.kept.length }), action: t('fix.changeToo', { count: result.kept.length }) } : null;
  const differ = result.differ.length > 0 ? t('fix.differ', { count: result.differ.length, name }) : null;
  return { said, kept, differ, others };
}
