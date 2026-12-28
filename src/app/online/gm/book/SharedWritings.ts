import { MAX_SHARED_WRITINGS, readsShare, type BookSharedMessage, type GmMessage, type OthersNote, type OtherPlayer, type OthersPin, type WritingShare } from '../../protocol/index.ts';
import type { BookShelf } from './BookShelf.ts';
import { writingsIn } from './playerWritings.ts';

/** What the players' shared notes and pins ask of the table. */
export interface SharedWritingsPorts {
  send(body: GmMessage, to: string): void;
  /** Every player the campaign knows, there or not. */
  players(): readonly { readonly id: string; readonly name: string }[];
  /** The books a player's notes and pins lie in, their own first. */
  booksOf(player: string): readonly string[];
  /** A quest's title as players read it, for a note on it that has no title of its own. */
  questTitle(id: string): string | undefined;
  /** The maps of the player's book by what a pin on each says it lies on, the world map itself by `undefined`; undefined while they are made. */
  mapsOf(player: string): ReadonlySet<string | undefined> | undefined;
}

/** A note or pin as its readers are sent it, beside who they are, which goes to none of them. */
interface Held<T> {
  readonly share: WritingShare;
  readonly entry: T;
}

interface Shared {
  readonly notes: readonly Held<OthersNote>[];
  readonly pins: readonly Held<OthersPin>[];
}

const newestFirst = (a: Held<OthersNote>, b: Held<OthersNote>): number => b.entry.at - a.entry.at;

/**
 * What the players share with others (`book-share`), as each of the others is sent it: the notes and pins
 * whose own player shared them with that reader, by name or with everyone, with the name of whose they are,
 * also while that player is away; never whom else they are shared with. What is shared with the GM alone
 * stays in Obsidian. A pin on a map the reader's book does not hold, the world map itself as any other, is
 * left out, so nobody learns of a map from a pin. Each page is told the campaign's other players too, whom
 * its player may share with.
 */
export class SharedWritings {
  /** The players whose page reads it, with what each was last sent. */
  private readonly readers = new Map<string, string>();
  private shared: Shared | null = null;
  /** Who the shared writings were read of, and from which books. */
  private readFrom = '';

  constructor(private readonly ports: SharedWritingsPorts, private readonly shelf: BookShelf) {}

  /** A player's page says how it reads its book: one that reads what others share gets it. */
  reads(player: string, shared: boolean): void {
    if (!shared) return;
    if (!this.readers.has(player)) this.readers.set(player, '');
    this.tell();
  }

  /** The player left, or reached the GM anew: their page holds nothing of it, and is told what the books hold by then (another device may have written them). */
  forget(player?: string): void {
    this.shared = null;
    if (player === undefined) this.readers.clear();
    else this.readers.delete(player);
  }

  /** What is shared may read otherwise, as when a quest that a note is on goes by another title or is hidden: it is read again when it is next told. */
  stale(): void {
    this.shared = null;
  }

  /** A player wrote, filed or shared something, here or on another device. */
  changed(): void {
    this.stale();
    this.tell();
  }

  /** Sends every reader what others share, where it is another than they were sent. */
  tell(): void {
    if (this.readers.size === 0) return;
    const players = this.current();
    for (const [player, sent] of this.readers) {
      const maps = this.ports.mapsOf(player);
      // They are told once their maps are made.
      if (maps === undefined) continue;
      const { body, text } = this.readingOf(player, maps, players);
      if (text === sent) continue;
      this.readers.set(player, text);
      this.ports.send(body, player);
    }
  }

  /** What others share as `player`'s page is sent it, where their book holds the maps `maps` (the world map itself as `undefined`). */
  messageFor(player: string, maps: ReadonlySet<string | undefined>): BookSharedMessage {
    return this.readingOf(player, maps, this.current()).body;
  }

  /** The campaign's players, with what they share read anew where who they are or the books they write in changed. */
  private current(): readonly { readonly id: string; readonly name: string }[] {
    const players = this.ports.players();
    const from = JSON.stringify(players.map(({ id, name }) => [id, name, this.ports.booksOf(id)]));
    if (from !== this.readFrom) this.shared = null;
    this.readFrom = from;
    this.shared ??= this.read(players);
    return players;
  }

  /** What others share as `player` reads it, of the maps `maps`, and as text, which tells whether they have it already. */
  private readingOf(player: string, maps: ReadonlySet<string | undefined>, players: readonly { readonly id: string; readonly name: string }[]): { readonly body: BookSharedMessage; readonly text: string } {
    const shared = this.shared ?? this.read(players);
    const reads = ({ share, entry }: Held<OthersNote | OthersPin>): boolean => entry.who !== player && readsShare(share, player);
    const notes = shared.notes.filter(reads).map(({ entry }) => entry).slice(0, MAX_SHARED_WRITINGS);
    const pins = shared.pins.filter((held) => reads(held) && maps.has(held.entry.map)).map(({ entry }) => entry).slice(0, MAX_SHARED_WRITINGS);
    const others: OtherPlayer[] = players.flatMap(({ id, name }) => (id === player ? [] : [{ id, name }]));
    return { body: { t: 'book-shared', notes, pins, players: others }, text: JSON.stringify([notes, pins, others]) };
  }

  private read(players: readonly { readonly id: string; readonly name: string }[]): Shared {
    const written = players.map(({ id, name }) => ({ author: { who: id, by: name }, ...writingsIn(this.ports.booksOf(id).map((key) => this.shelf.of(key))) }));
    return {
      notes: written.flatMap(({ author, notes }) => notes.flatMap(({ id, title, body, at, quest, shared }) => (shared === undefined ? [] : [{
        share: shared, entry: { ...author, id, title: title === '' && quest !== undefined ? this.ports.questTitle(quest) ?? '' : title, body, at },
      }]))).sort(newestFirst),
      pins: written.flatMap(({ author, pins }) => pins.flatMap(({ shared, ...pin }) => (shared === undefined ? [] : [{ share: shared, entry: { ...pin, ...author } }]))),
    };
  }
}
