import { editNumber, samePurse, type GmMessage, type PartyInventory, type PartyMove, type PartyRefusal, type PurseRow } from '../../protocol/index.ts';
import type { BookShelf } from './BookShelf.ts';
import type { BookChange } from './campaignBookSource.ts';
import type { StoredBook } from './bookStore.ts';
import { afterPartyMove, PARTY_BOOK } from './partyMoves.ts';

/** What the party's inventory asks of the table. */
export interface PartySharePorts {
  send(body: GmMessage, to: string): void;
  /** The GM's clock, which a moved item is stamped with. */
  clock(): number;
  /** The connected players who play a character, by its book's key. */
  playersOf(key: string): readonly string[];
  /** Sends a player their whole book. */
  sendBook(player: string): void;
}

/** Whether only items came to a book, at its end: they are handed over one by one, as from the loot roller. */
function arrivalsIn({ before, after, filed }: BookChange): StoredBook['items'] | null {
  if (filed === true) return null;
  const rest = after.items.slice(0, before.items.length);
  const same = JSON.stringify([rest, after.purse, after.slots, after.equipped]) === JSON.stringify([before.items, before.purse, before.slots, before.equipped]);
  return same && after.items.length > before.items.length ? after.items.slice(before.items.length) : null;
}

/**
 * The party's inventory at a running table, and the bags that change by another hand than their
 * player's. Every page that reads it (`book-parts` with `bag`) is sent the inventory when it comes and
 * after every change. A player moves things between it and their own character's bag; each move is
 * made here, one after the other, on the two books as they are then, so an item two players reach for
 * goes to the first and the second is told that it is gone. What the GM changes by hand in Obsidian,
 * here or on another device, reaches the character's player at once.
 */
export class PartyShare {
  /** The players whose page reads the party's inventory, with what each was last sent of it. */
  private readonly readers = new Map<string, string>();
  /** The number of each player's last edit of their bag that was handled (`NumberedEdit`); none once they are away: whatever page comes next, on another device too, counts from its own clock. */
  private readonly heard = new Map<string, number>();

  constructor(private readonly ports: PartySharePorts, private readonly shelf: BookShelf) {}

  /** A player's page says how it reads its book: one that reads the inventory gets it, where it has not got it as it is. */
  reads(player: string, bag: boolean): void {
    if (!bag) return;
    if (!this.readers.has(player)) this.readers.set(player, '');
    this.tell(player, this.kept());
  }

  /** The player left, or reached the GM anew: their page holds nothing of it. */
  forget(player?: string): void {
    for (const known of [this.readers, this.heard]) {
      if (player === undefined) known.clear();
      else known.delete(player);
    }
  }

  /** A player's message about their book is made now, or refused: whatever bag goes to them from here on says what came of it. */
  hears(player: string, body: Record<string, unknown>): void {
    const edit = editNumber(body);
    if (edit !== null) this.heard.set(player, edit);
  }

  /** The number of the player's last edit of their bag that is in what they are sent now. */
  heardOf(player: string): number {
    return this.heard.get(player) ?? 0;
  }

  /**
   * The purse of the character `key`, which was `before`, was written by its player, whose page began
   * with `from`: they are sent their bag unless it began with what the purse was, since their page
   * shows what they wrote, or what the GM sent meanwhile, and neither is what it came to.
   */
  purseWritten(player: string, key: string, before: readonly PurseRow[], { from, purse }: { readonly from?: readonly PurseRow[]; readonly purse: readonly PurseRow[] }): void {
    if (from !== undefined && !(samePurse(before, from) && samePurse(this.shelf.of(key).purse, purse))) this.sendBag(player, key);
  }

  /** Makes a player's move between the bag of the character `key` and the party's inventory, or tells them why not. */
  move(player: string, key: string, move: PartyMove): void {
    const outcome = afterPartyMove(this.shelf.of(key), this.shelf.of(PARTY_BOOK), move, this.ports.clock());
    if (typeof outcome === 'string') return this.refuse(player, move, outcome);
    this.shelf.keep(key, outcome.bag);
    this.shelf.keep(PARTY_BOOK, outcome.party);
    // Two whole books wait: another device's change of either that comes meanwhile would be written over.
    this.shelf.writeDown();
    this.sendBag(player, key);
    this.tellAll();
    if (outcome.short !== undefined) this.refuse(player, move, 'full', outcome.short.moved);
  }

  /** Something was put into the party's inventory through the table. */
  tellAll(): void {
    const party = this.kept();
    for (const player of this.readers.keys()) this.tell(player, party);
  }

  /** A book changed by another hand than its player's: whoever reads it is sent it. */
  edited(change: BookChange): void {
    if (change.characterId === PARTY_BOOK) return this.tellAll();
    const arrivals = arrivalsIn(change);
    for (const player of this.ports.playersOf(change.characterId)) {
      if (arrivals === null) this.sendBag(player, change.characterId);
      else for (const item of arrivals) this.ports.send({ t: 'book-item', item }, player);
    }
  }

  /** The character's bag to its player, whose page shows it otherwise: alone where their page reads it so, else with the whole book. */
  sendBag(player: string, key: string): void {
    if (!this.readers.has(player)) return this.ports.sendBook(player);
    const { items, purse, slots, equipped } = this.shelf.of(key);
    this.ports.send({ t: 'book-bag', bag: { items, purse, slots, equipped }, heard: this.heardOf(player) }, player);
  }

  /** Tells a player why their move was not made, or that only `moved` of its copies went. */
  private refuse(player: string, move: PartyMove, reason: PartyRefusal, moved = 0): void {
    const item = move.t === 'book-party-coins' ? undefined : move.items[0];
    this.ports.send({ t: 'book-party-refused', reason, ...(item !== undefined && { item }), ...(moved > 0 && { moved }) }, player);
  }

  /** The party's inventory as it is now, and as text, which tells whether a player has it already. */
  private kept(): { readonly party: PartyInventory; readonly text: string } {
    const { items, purse } = this.shelf.of(PARTY_BOOK);
    return { party: { items, purse }, text: JSON.stringify([items, purse]) };
  }

  private tell(player: string, { party, text }: ReturnType<PartyShare['kept']>): void {
    if (this.readers.get(player) === text) return;
    this.readers.set(player, text);
    this.ports.send({ t: 'book-party', party }, player);
  }
}
