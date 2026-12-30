import { isEmptyValue } from '../../../atlasModel/statblocks/values/emptyValue';
import type { BookDraft, DraftStatblock } from '../../../scanJob/book/bookDraft';
import { markOf, shownDoubts } from '../../../scanJob/book/doubts';
import { statblockStatus } from '../../../scanJob/book/importList';
import { nextStatblock, type ReadingPlace, type StatblockPlace } from '../../../scanJob/book/nextStatblock';
import { framedBy } from '../../../scanJob/book/ground';
import { askedCandidate, askedValue, type TeachState } from '../../../teach/teachMachine';

/**
 * What is left to check in a book, one item per question the screen puts: each value of a ticked statblock not imported yet (`importList`) shown in
 * doubt, each such statblock in doubt as a whole, and what teaching asks now where no mark stands for it (a value
 * nothing was read for, whether a statblock, ticked or not, is one). A line no field took is said in the statblock's menu and asks
 * nothing. One item is one value: doubts about parts of it ("stats.5", a score of the table) are one question about it.
 * A value the statblock's template has no field for (a doubt or a question from before the template changed) is no
 * question the card can put, so it is no item (`checks`).
 * Teaching asks about a value nothing was read for only where the statblock shown holds none there: on a book the scan
 * reader read, the reading teaching worked on is not the one shown. An answer about one value settles that item; one
 * the reading carries to the kind settles every item whose doubt it takes away. Pure.
 */

/** One question: a value of a statblock by its key, or the statblock as a whole (`key` null). */
export interface CheckItem {
  readonly statblockId: string;
  readonly key: string | null;
}

/** The value a key names, a part of a value naming the value. */
export const valueOf = (key: string | null): string | null => key?.split('.')[0] ?? null;

const sameItem = (a: CheckItem, b: CheckItem): boolean => a.statblockId === b.statblockId && valueOf(a.key) === valueOf(b.key);

function withItem(items: CheckItem[], item: CheckItem): CheckItem[] {
  if (!items.some((each) => sameItem(each, item))) items.push(item);
  return items;
}

/** The questions a statblock's doubts put, whether it waits for an import or not. */
export function itemsOf(statblock: DraftStatblock): CheckItem[] {
  const asking = shownDoubts(statblock).filter((doubt) => doubt.kind !== 'stray');
  return asking.reduce((items, doubt) => withItem(items, { statblockId: statblock.id, key: markOf(doubt) }), [] as CheckItem[]);
}

/** A question teaching puts about a value: of a ticked statblock, and one about a value nothing was read for only where it holds none. */
const stands = (draft: BookDraft, statblock: DraftStatblock | null, value: { readonly key: string; readonly why: 'empty' | 'doubt' }): statblock is DraftStatblock =>
  statblock !== null && statblockStatus(draft, statblock) === 'waiting' && (value.why !== 'empty' || isEmptyValue(statblock.fields[value.key]));

/** What teaching asks now, as the draft names it; `null` while it asks nothing or about a statblock the draft does not hold. */
export function askedItem(draft: BookDraft, state: TeachState): CheckItem | null {
  const candidate = askedCandidate(state);
  const value = askedValue(state);
  const frame = candidate ?? value?.statblock;
  const statblock = frame ? framedBy(draft.statblocks, frame) : null;
  if (!value) return statblock && candidate ? { statblockId: statblock.id, key: null } : null;
  return stands(draft, statblock, value) ? { statblockId: statblock.id, key: value.key } : null;
}

/** The values teaching will ask about that nothing was read for, as the draft names them: no mark stands for these, so only teaching knows of them. */
export function emptyItems(draft: BookDraft, state: TeachState): CheckItem[] {
  return (state.unsure ?? []).flatMap((each) => {
    const statblock = each.why === 'empty' ? framedBy(draft.statblocks, each.statblock) : null;
    return stands(draft, statblock, each) ? [{ statblockId: statblock.id, key: each.key }] : [];
  });
}

export function checkItems(draft: BookDraft, asked: CheckItem | null, empty: readonly CheckItem[] = []): CheckItem[] {
  const items = draft.statblocks.flatMap((statblock) => (statblockStatus(draft, statblock) === 'waiting' ? itemsOf(statblock) : []));
  return (asked ? [...empty, asked] : empty).reduce(withItem, items);
}

/** The value the card asks about on the statblock the strip shows: teaching's question where it is about that statblock, else its first value in doubt. */
export function shownQuestion(items: readonly CheckItem[], asked: CheckItem | null, shownId: string | null): string | null {
  if (shownId === null) return null;
  if (asked?.statblockId === shownId && asked.key !== null) return asked.key;
  // A mark on a part of a value (a score of a table) is checked in the sheet, where that part stands.
  return items.find((item) => item.statblockId === shownId && item.key !== null && !item.key.includes('.'))?.key ?? null;
}

/** The keys of the fields of a statblock's template; none while the templates are not read, when every key is asked about. */
export type TemplateKeys = (statblock: DraftStatblock) => readonly string[];

/** What teaching asks now and every question left to check (`checkItems`), but for values the statblock's template has no field for. */
export function checks(draft: BookDraft, state: TeachState | null, keys: TemplateKeys): { readonly asked: CheckItem | null; readonly items: CheckItem[] } {
  const asks = (item: CheckItem | null): item is CheckItem => {
    if (item === null || item.key === null) return item !== null;
    const statblock = draft.statblocks.find((each) => each.id === item.statblockId);
    const own = statblock ? keys(statblock) : [];
    return own.length === 0 || own.includes(valueOf(item.key) ?? '');
  };
  const asked = state ? askedItem(draft, state) : null;
  const put = asks(asked) ? asked : null;
  return { asked: put, items: checkItems(draft, put, state ? emptyItems(draft, state) : []).filter(asks) };
}

/**
 * Where Next to check turns: to the box teaching asks whether it is a statblock while that question is open, the first
 * thing to check; to the ticked statblocks a fix changed that were not looked at yet; then forward from where the user is
 * to the next with something left to check, teaching's question about a value among them at its place, round to the start.
 */
export interface CheckQueue {
  readonly unseen: readonly string[];
  readonly items: readonly CheckItem[];
  /** What teaching asks (`checks`). */
  readonly asked: CheckItem | null;
}

export function nextToCheckPlace(draft: BookDraft, at: ReadingPlace, queue: CheckQueue): StatblockPlace | null {
  const box = queue.asked?.key === null ? draft.statblocks.find((statblock) => statblock.id === queue.asked?.statblockId) : undefined;
  if (box) return { page: box.page, statblockId: box.id };
  const changed = queue.unseen.length > 0 ? nextStatblock(draft, at, (statblock) => statblock.included && queue.unseen.includes(statblock.id)) : null;
  if (changed) return changed;
  const left = new Set(queue.items.map((item) => item.statblockId));
  return nextStatblock(draft, at, (statblock) => left.has(statblock.id));
}
