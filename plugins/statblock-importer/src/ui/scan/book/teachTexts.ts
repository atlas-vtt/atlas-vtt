import { t } from '../../../i18n';
import type { FixResult } from '../../../teach/fixResult';
import type { TeachState } from '../../../teach/teachMachine';

/** What the bar and the line over the spread say of checking a book. Pure. */

/**
 * The bar's word on checking: how many questions are `left` (`checkQueue.ts`), or that all is checked; while the first
 * step reads the book again, that it does. A book read by its own print (`own`) is never said to be checked: what the
 * reading does not doubt nobody has looked at.
 */
export function teachBarText(state: TeachState, left: number, ticked: boolean, own = false): string {
  return state.step > 0 && state.found === null ? t('teach.reading') : checkBarText(left, ticked && !own);
}

/** Every word the bar may say of checking, one to a line, which it keeps room for; a count of up to two digits, or of as many as are `left`. */
export function checkBarRoom(left: number): string {
  return [t('teach.reading'), t('book.toCheck', { count: Math.max(left, 99) }), t('book.allChecked')].join('\n');
}

/** The bar's word on how many questions are left to check, or that all of what is `ticked` is checked; nothing where nothing is. */
export function checkBarText(left: number, ticked: boolean): string {
  if (left > 0) return t('book.toCheck', { count: left });
  return ticked ? t('book.allChecked') : '';
}

/**
 * The line over the spread while teaching: that every field of what is `ticked` is checked once its values were checked
 * and no question the bar counts is `left` (`checkQueue.ts`), or else that it is confident, or that a step failed.
 */
export function teachLine(state: TeachState, left: number, ticked: boolean, own = false): { readonly text: string; readonly alert: boolean } | null {
  if (state.phase.kind === 'settled' && state.found !== null && !own) {
    return { text: state.toCheck !== null && left === 0 && ticked ? t('book.ready') : t('teach.settled', { count: state.found }), alert: false };
  }
  if (state.phase.kind === 'failed') return { text: t('teach.failed', { message: state.phase.message }), alert: true };
  return null;
}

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
