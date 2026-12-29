import {
  characterBase, isItemAdd, isMadeOn, isPartyMove, madeOn, parsePlayerBookMessage, writeBase, writeStamp, type BookQuest, type BookResourceMessage, type ItemAddMessage, type PlayerBookMessage, type TakenOutcome, type WriteOutcome,
} from '../../protocol/index.ts';
import type { BookSharePorts } from './bookSharePorts.ts';
import type { BookShelf } from './BookShelf.ts';
import { applyBookMessage, EMPTY_BOOK } from './bookStore.ts';
import type { Characters, PlayedCharacter } from './characters.ts';
import type { PartyShare } from './PartyShare.ts';
import { withPlayerItems } from './playerItems.ts';
import { isOthersEntry, isWriting, writeWriting, writingsIn, type Writings } from './playerWritings.ts';
import { checkResourceEdit, type ResourceEdit } from './resourceEdit.ts';
import type { SharedWritings } from './SharedWritings.ts';
import { isStatblockEdit, type StatblockShare } from './statblockShare.ts';
import type { WritingBooks } from './WritingBooks.ts';

export interface BookWriterPorts {
  readonly atlas: Pick<BookSharePorts, 'clock' | 'scene' | 'ownerOf' | 'editResource'>;
  isOnline(player: string): boolean;
  /** The quests a note may name. */
  quests(): readonly BookQuest[];
  /** The player is owed their whole book. */
  owe(player: string): void;
  /** A resource holds what its player set, or what it was clamped to. */
  valueTaken(player: string): void;
}

/** The parts of the table's books a write goes to. */
export interface BookParts {
  readonly shelf: BookShelf;
  readonly characters: Characters;
  readonly writingBooks: WritingBooks;
  readonly statblocks: StatblockShare;
  readonly party: PartyShare;
  readonly shared: SharedWritings;
}

/**
 * Makes what a player wrote: checked as the protocol's parser cleaned it, against what the GM's Atlas
 * holds by now, and written where it belongs: a note or pin into the player's own books, the character's
 * bag and the items they add into its book, a value into its note or its token. One made on something else than what is there
 * now, or for another character than is played (`WriteStamp.on`), is not made.
 */
export class BookWriter {
  constructor(private readonly ports: BookWriterPorts, private readonly at: BookParts) {}

  /** A player's notes and pins as their page reads them. */
  writingsOf(player: string, character: PlayedCharacter | null): Writings {
    return writingsIn(this.at.writingBooks.of(player, character).map((key) => this.at.shelf.of(key)));
  }

  /**
   * Whether a write was made on what its player is shown of the thing now (`WriteStamp.on`), or for the character played
   * now whatever the thing reads (`characterBase`); never where it is not theirs to change.
   */
  private isOnThis(from: string, character: PlayedCharacter | null, message: PlayerBookMessage, on: string): boolean {
    if (isWriting(message)) return isMadeOn(on, null, { ...EMPTY_BOOK, ...this.writingsOf(from, character), character: null }, message);
    if (character === null) return false;
    const who = character.sheet.who ?? null;
    if (on === characterBase(who)) return true;
    if (!isStatblockEdit(message)) return isMadeOn(on, who, { ...this.at.shelf.of(character.key), character: character.sheet }, message);
    const held = this.at.statblocks.held(character, message);
    return held !== undefined && on === writeBase(who, held);
  }

  /** Writes what a player sent: a note or pin into their books, anything else into their character's book; `done` hears what became of it. */
  write(from: string, body: Record<string, unknown>, done: (outcome: TakenOutcome) => void, mayWrite: boolean | 'waiting' = this.ports.isOnline(from)): void {
    const character = this.at.characters.of(from);
    const message = parsePlayerBookMessage(body);
    const [stamp, on] = [writeStamp(body), madeOn(body)];
    if (message === null || !mayWrite) return done('refused');
    const ofSheet = message.t === 'book-resource' || isStatblockEdit(message);
    if (stamp !== null && ofSheet && character !== null && !this.at.statblocks.isShown(from, character)) return done('later');
    // What they may not change, or another character's, never compares: the answer says nothing of what it holds. Nor does what does not read as a base: only a write that says nothing of it is made whatever is there.
    if (body.on !== undefined && (on === undefined || !this.isOnThis(from, character, message, on))) return done('both');
    const quests = new Set(this.ports.quests().map((quest) => quest.id));
    if (isWriting(message)) {
      const keys = this.at.writingBooks.of(from, character);
      const outcome = isOthersEntry(this.at.shelf, keys, this.at.writingBooks.ofOthers(from), message) ? 'refused' : writeWriting(this.at.shelf, keys, message, this.ports.atlas.clock(), quests);
      if (outcome === 'refused') return done('refused');
      done('taken');
      if (outcome === 'page-full') this.ports.owe(from);
      return this.at.shared.changed();
    }
    // Recovery buttons replaced refills; a page of an older Atlas may still ask for one.
    if (character === null || message.t === 'book-refill') return done('refused');
    if (message.t === 'book-resource') return this.editResource(from, character, message, done);
    if (isStatblockEdit(message)) return this.at.statblocks.write(from, character, message, done);
    if (isPartyMove(message)) return this.at.party.move(from, character.key, message), done('taken');
    // A token without a library character has a bag only in memory. Its receipt would outlive the bag.
    if (mayWrite === 'waiting' && !this.at.shelf.keeps(character.key)) return done('both');
    if (isItemAdd(message)) return message.t === 'book-party-add' ? (this.at.party.add(from, message), done('taken')) : this.addItems(from, character.key, message, done);
    const before = this.at.shelf.of(character.key);
    const written = applyBookMessage(before, message, this.ports.atlas.clock(), quests);
    if (written === null) return done('refused');
    this.at.shelf.keep(character.key, written);
    // Answered before the bag that corrects it: a change of coins laid over a bag that holds it would count twice.
    done('taken');
    if (message.t === 'book-purse') this.at.party.purseWritten(from, character.key, before.purse, message);
  }

  /** Puts an item the player wrote into their character's bag, and marks it as theirs for the GM. */
  private addItems(from: string, key: string, message: ItemAddMessage, done: (outcome: WriteOutcome) => void): void {
    const before = this.at.shelf.of(key);
    const outcome = withPlayerItems(before, message, from, this.ports.atlas.clock());
    // Filled since the page last heard of it, which looks at the bag again: the item waits there for room.
    if (outcome === null) return done('both');
    this.at.shelf.keep(key, outcome.book);
    done('taken');
    // It was there already, and some of its copies may be gone since.
    if (outcome.book === before) return this.at.party.sendBag(from, key);
    this.at.party.addedShort(from, key, message, outcome.added);
  }

  /**
   * Hands a checked edit of the player's own resource to Atlas; they are sent their sheet with what it
   * holds then. A maximum their note gives is written into the note first, and the rest of the edit
   * follows once it is in.
   */
  private editResource(from: string, character: PlayedCharacter, message: BookResourceMessage, done: (outcome: WriteOutcome) => void): void {
    const scene = this.ports.atlas.scene();
    const resolved = character.statblockPath === null ? null : this.at.statblocks.resolved(character.statblockPath);
    const edit = checkResourceEdit(from, character, scene, (tokenId) => this.ports.atlas.ownerOf(tokenId, scene?.tokens[tokenId]), message, resolved);
    if (edit === null) return done('refused');
    const { max } = edit;
    if (max?.route.kind !== 'note') return this.takeResource(from, character, edit, done);
    this.at.statblocks.writeMax(from, character, max.route.field, max.value, (outcome) => (outcome === 'taken' ? this.takeResource(from, character, edit, done) : done(outcome)));
  }

  private takeResource(from: string, character: PlayedCharacter, edit: ResourceEdit, done: (outcome: WriteOutcome) => void): void {
    this.ports.atlas.editResource(edit, (taken, max) => {
      if (taken === null) return done('refused');
      done('taken');
      if (this.at.characters.of(from)?.tokenId === character.tokenId) this.at.characters.setValue(from, edit.key, taken, max);
      this.ports.valueTaken(from);
    });
  }
}
