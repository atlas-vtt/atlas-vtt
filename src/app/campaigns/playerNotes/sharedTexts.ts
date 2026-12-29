import type { StoredBook } from '../../online/gm/book/bookStore';
import { GM_AUTHOR, readsShare, type PinKind, type WritingShare } from '../../online/protocol/index';

/** Another player of the campaign, by id and name. */
interface Player {
  readonly id: string;
  readonly name: string;
}

/** A note or pin a player shares with their GM. The body is the player's own words: `noteText` alone reads what is marked in it. */
export interface SharedText {
  readonly id: string;
  /** Empty for one without a title. */
  readonly title: string;
  readonly body: string;
  /** Who else reads it: everyone, or the other players by name; none but the GM where it names none of them. */
  readonly readers: 'all' | readonly string[];
  /** When it was last written; none for a pin. */
  readonly at?: number;
  /** What a pin marks; none for a note. */
  readonly pin?: PinKind;
  /** The quest a note is on. */
  readonly quest?: string;
  /** The folder the player filed a note in. */
  readonly folder?: string;
  /** Where a note stands in the player's own order. */
  readonly place?: number;
}

/** Who else reads what is shared so: a player who is none of `others` any more reads nothing. */
const readersOf = (shared: WritingShare, others: readonly Player[]): SharedText['readers'] =>
  (shared === 'all' ? 'all' : others.filter(({ id }) => readsShare(shared, id)).map(({ name }) => name));

/**
 * What `book` holds that its player shares with the GM, alone, with other players too or with everyone: notes, the
 * last written first, then pins. Nothing that is the player's alone or shared with other players alone. `others`: the
 * campaign's other players.
 */
export function sharedIn(book: Pick<StoredBook, 'notes' | 'pins'>, questTitle: (id: string) => string | undefined, others: readonly Player[]): SharedText[] {
  // One the player never moved stands after those they did, as on their page.
  const inOrder = [...book.notes].sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || 0);
  const notes = inOrder.flatMap(({ id, title, body, at, shared, quest, folder }, place): SharedText[] => {
    if (shared === undefined || !readsShare(shared, GM_AUTHOR)) return [];
    const on = quest === undefined ? undefined : questTitle(quest);
    return [{ id, title, body, at, place, readers: readersOf(shared, others), ...(on !== undefined && { quest: on }), ...(folder !== undefined && { folder }) }];
  });
  const pins = book.pins.flatMap(({ id, title, body, kind, shared }): SharedText[] => (shared === undefined || !readsShare(shared, GM_AUTHOR) ? [] : [{ id, title, body, pin: kind, readers: readersOf(shared, others) }]));
  return [...notes.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), ...pins];
}
