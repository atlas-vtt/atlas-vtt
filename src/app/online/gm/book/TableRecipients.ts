import type { GmMessage } from '../../protocol/index.ts';
import type { LootRecipient, LootRecipientSource } from '../../../loot/lootRecipients';
import type { LootDraw } from '../../../loot/lootRoller';
import type { KnownPlayer } from '../ownership.ts';
import { bookItemOf } from './bookItem.ts';
import type { BookShelf } from './BookShelf.ts';
import { withItems } from './bookHoldings.ts';
import type { PlayedCharacter } from './characters.ts';
import { PARTY_BOOK } from './partyMoves.ts';
import { RecipientListeners } from './recipientListeners.ts';

/** What a character without a name is called where the GM picks who gets an item. */
const UNNAMED = 'Unnamed character';

/** What the people an item can be handed to are read from at a running table. */
export interface TableRecipientPorts {
  send(body: GmMessage, to: string): void;
  clock(): number;
  randomId(): string;
  /** Everyone of the campaign, and who of them is connected. */
  players(): readonly KnownPlayer[];
  /** The character a player plays now. */
  character(player: string): PlayedCharacter | null;
  /** The characters (library token ids) the campaign gives a player. */
  charactersOf(player: string): readonly string[];
  /** The name of a library token; null for one that is gone. */
  characterName?(characterId: string): string | null;
  /** Something went into the party's inventory. */
  partyChanged(): void;
}

interface Target extends LootRecipient {
  /** The book it is put into; null where there is none. */
  readonly book: string | null;
}

/**
 * The people an item can be handed to while a table runs: the party, then every player of the
 * campaign, connected or not, with the character they play, else with each of the characters the
 * campaign gives them. The item is kept in that character's book, and a connected player who plays it
 * sees it arrive.
 */
export class TableRecipients implements LootRecipientSource {
  private readonly listeners = new RecipientListeners();

  constructor(private readonly ports: TableRecipientPorts, private readonly shelf: BookShelf) {}

  recipients(): LootRecipient[] {
    return this.targets().map(({ book: _book, ...recipient }) => recipient);
  }

  give(recipientId: string, draw: LootDraw): boolean {
    const target = this.targets().find(({ id }) => id === recipientId);
    const item = bookItemOf(draw, this.ports.randomId(), this.ports.clock());
    if (target === undefined || target.book === null || item === null) return false;
    const filled = withItems(this.shelf.of(target.book), [item]);
    if (filled === null) return false;
    this.shelf.keep(target.book, filled);
    if (target.party === true) this.ports.partyChanged();
    for (const { id, online } of this.ports.players()) {
      if (online && this.ports.character(id)?.key === target.book) this.ports.send({ t: 'book-item', item }, id);
    }
    return true;
  }

  subscribe(listener: () => void): () => void {
    return this.listeners.subscribe(listener);
  }

  /** Tells who listens where the list reads otherwise now. */
  tell(): void {
    this.listeners.tell(this.recipients());
  }

  private targets(): Target[] {
    const players = this.ports.players();
    if (players.length === 0) return [];
    return [{ id: PARTY_BOOK, name: '', character: null, party: true, book: PARTY_BOOK }, ...players.flatMap((player) => this.targetsOf(player))];
  }

  private targetsOf({ id, name, online }: KnownPlayer): Target[] {
    const away = online ? {} : { away: true as const };
    const played = this.ports.character(id);
    if (played !== null) return [{ id, name, character: played.sheet.name || UNNAMED, ...away, book: played.key }];
    const given = this.ports.charactersOf(id).flatMap((characterId): Target[] => {
      const character = this.ports.characterName?.(characterId) ?? null;
      return character === null ? [] : [{ id: `${id}/${characterId}`, name, character: character || UNNAMED, ...away, book: characterId }];
    });
    return given.length > 0 ? given : [{ id, name, character: null, ...away, book: null }];
  }
}
