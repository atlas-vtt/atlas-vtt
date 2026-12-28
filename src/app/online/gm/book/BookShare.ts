import { isPlayerBookType, isRecord, parseBookTokenMessage, type BookQuest } from '../../protocol/index.ts';
import type { ResourceDefinition } from '../../../resources/resourceTypes';
import { ArtRefs } from '../artRefs.ts';
import { every } from '../companionTimers.ts';
import { MoveRate } from '../moveCheck.ts';
import { AskedAnswer } from './askedAnswer.ts';
import { BookPasses, type PassScope } from './bookPasses.ts';
import { BookRests } from './bookRests.ts';
import { BookWriter } from './BookWriter.ts';
import { bookRestsHost } from './bookRestsHost.ts';
import { bookOpening, statblockMessage, type BookOpening, type SavedOpening } from './bookOpening.ts';
import type { BookShelf } from './BookShelf.ts';
import { characterSign, sheetOf } from './bookSheet.ts';
import { placedSheetValues } from './placedResources.ts';
import { trackedSheetValues } from './trackedSheet.ts';
import { EMPTY_BOOK, type StoredBook } from './bookStore.ts';
import type { BookChange } from './campaignBookSource.ts';
import { characterKeyOf, Characters, sameNames, type CharacterInputs, type PlayedCharacter } from './characters.ts';
import type { DrawnStatblock } from './statblockSheet.ts';
import { SettledPanelWidth } from './settledPanelWidth.ts';
import { PartyShare } from './PartyShare.ts';
import { TableRecipients } from './TableRecipients.ts';
import { tokenForPlayers, type BookScene } from './bookScene.ts';
import type { BookSharePorts } from './bookSharePorts.ts';
import { resourceMaxRoute } from './resourceMax.ts';
import { OwedBooks } from './owedBooks.ts';
import { BOOK_BURST, BOOK_WRITES_PER_SECOND, PlayerWrites } from './playerWrites.ts';
import { ownBookOf } from './playerWritings.ts';
import { bookUpdate, NO_QUESTS, RESEND, sentOf, type SentBook } from './sentBook.ts';
import { SharedWritings } from './SharedWritings.ts';
import { readOnlySheetText, StatblockShare } from './statblockShare.ts';
import { WritingBooks } from './WritingBooks.ts';
import { WORLD_MAP_PROBLEM_TEXT, WorldMaps } from './worldMap.ts';
import { mapIdsOf, WorldMapForms } from './worldMapForms.ts';
import type { WorldMapFile } from './worldMapLevels.ts';
import type { WorldMapSign } from './worldMapGate.ts';
import { WorldMapSigns } from './worldMapSigns.ts';

export type { BookSharePorts } from './bookSharePorts.ts';
export { REFUSAL_BOOK_MS } from './owedBooks.ts';
export { BOOK_BURST, BOOK_WRITES_PER_SECOND } from './playerWrites.ts';

/** How often the scene is read again: a sheet follows its token within this time, however often the store changes. */
export const BOOK_POLL_MS = 400;

/**
 * The players' books: each connected player's own pages besides the table, sent to that player
 * alone and never to all. A book is its character's (`Characters`: the token the player acts
 * with, among their own): the sheet is read from the shared scene, items, notes, pins and purse
 * are kept on the shelf, the world map of the campaign being played and its quests (the GM's
 * quest notes, which no player writes) go to everyone at the table, with a character or without;
 * notes on a quest name it by its id. Notes and pins are the player's own writing: which token the
 * scene holds must never cost them what they wrote, so they go to the player's own book, and are
 * read from it and from their characters' books (`writingBooks`). It is the table's, not a scene's,
 * so it hears players while no scene is shared. What a player writes is taken as the protocol's
 * parser cleaned it, within their rate, only for a player with a character where it is no note or
 * pin, and is answered only to a page that numbers it (`PlayerWrites`); a refused write is answered
 * with the whole book (`OwedBooks`). A page that reads its book in parts (`book-parts`) gets a changed
 * world map or quests alone, any other the whole book again; one that draws the book's maps from their
 * tile pyramids gets them so (`WorldMapForms`), any other each as one image. A player changes their own
 * character's resources through Atlas (`editResource`), and the sheet that follows says what was taken. A player
 * with a character whose note is a native statblock is sent it after their book, and again
 * whenever it changes (`StatblockShare`), and changes its values and abilities in the note. A
 * player character's statblock carries its recovery buttons, and a rest the player asks for waits
 * for the GM's answer (`BookRests`). What a book names is stored for players and named by its id,
 * and a player is named only what their own book holds.
 */
export class BookShare {
  private readonly ports: BookSharePorts;
  private readonly shelf: BookShelf;
  readonly characters = new Characters();
  private readonly art: ArtRefs;
  private readonly maps: WorldMaps;
  private readonly questList: AskedAnswer<readonly BookQuest[]>;
  readonly statblocks: StatblockShare;
  /** The characters' recovery buttons, and the rests players ask for. */
  readonly rests: BookRests;
  private readonly rate = new MoveRate(BOOK_BURST, BOOK_WRITES_PER_SECOND);
  /** The world map as it was last known, as each page is handed it. */
  private readonly mapForms: WorldMapForms;
  /** The quests as they were last known. */
  private quests: readonly BookQuest[] = NO_QUESTS;
  private mapPath: string | null = null;
  /** What each connected player was last sent. */
  private readonly sent = new Map<string, SentBook>();
  /** The players whose page reads its book in parts (`book-parts`): they get a changed world map or quests alone. */
  private readonly parts = new Set<string>();
  /** The whole books players are owed for writes of theirs that were refused. */
  private readonly owed: OwedBooks;
  /** The people an item can be handed to. */
  readonly recipients: TableRecipients;
  /** The party's inventory, and the bags that change by another hand than their player's. */
  private readonly party: PartyShare;
  /** The notes and pins players share with everyone. */
  private readonly shared: SharedWritings;
  /** The books each player's notes and pins lie in. */
  private readonly writingBooks: WritingBooks;
  private stopEdits: () => void = () => undefined;
  /** The passes over the books asked for, made once per burst. */
  private readonly passes = new BookPasses((scope) => this.whileRunning(() => this.pass(scope)));
  private stopPoll: (() => void) | null = null;
  /** What players write, taken once the quests a note may name and the characters are read. */
  readonly writes: PlayerWrites;
  private readonly writer: BookWriter;

  constructor(ports: BookSharePorts, shelf: BookShelf) {
    this.ports = ports;
    this.shelf = shelf;
    this.art = new ArtRefs((path) => ports.readImage(path), () => this.update(), ports.stored);
    const fogPicture = ports.readFogPicture === undefined ? {} : { readFogPicture: (path: string) => ports.readFogPicture!(path) };
    this.maps = new WorldMaps({ stat: (path) => ports.stat(path), readImage: (path) => ports.readImage(path), stored: ports.stored, source: () => ports.worldMap(), read: () => this.update(), drawLights: ports.drawLights, ...fogPicture });
    this.mapForms = new WorldMapForms(this.maps, new WorldMapSigns(() => ports.randomId()));
    this.owed = new OwedBooks(ports, (player) => this.sendBook(player));
    this.writes = new PlayerWrites({ send: (body, to) => ports.send(body, to), take: (player) => this.rate.take(player, ports.now()), write: (...write) => this.writer.write(...write), owe: (player) => this.whileRunning(() => this.owed.owe(player)) }, shelf);
    this.party = new PartyShare({ send: (body, to) => ports.send(body, to), clock: () => ports.clock(), playersOf: (key) => this.characters.playersOf(key).filter((player) => this.isOnline(player)), sendBook: (player) => this.sendBook(player) }, shelf);
    this.writingBooks = new WritingBooks(ports, this.characters);
    this.shared = new SharedWritings({
      send: (body, to) => ports.send(body, to), players: () => ports.players(), booksOf: (player) => this.writingBooks.of(player),
      questTitle: (id) => this.quests.find((quest) => quest.id === id)?.title, mapsOf: (player) => this.mapForms.idsOf(player),
    }, shelf);
    this.recipients = new TableRecipients({
      send: (body, to) => ports.send(body, to), clock: () => ports.clock(), randomId: () => ports.randomId(), players: () => ports.players(), character: (player) => this.characters.of(player),
      charactersOf: (player) => ports.charactersOf(player), characterName: (characterId) => ports.characterName?.(characterId) ?? null, partyChanged: () => this.party.tellAll(),
    }, shelf);
    this.questList = new AskedAnswer(() => ports.quests(), NO_QUESTS, () => this.update());
    const panel = new SettledPanelWidth(() => ports.statblockPanelWidth?.(), () => ports.now());
    this.statblocks = new StatblockShare({
      read: (path) => ports.readStatblock(path), write: (path, patches) => ports.writeStatblock(path, patches), now: () => ports.now(), panelWidth: () => panel.get(),
      readLink: (path, link) => ports.readStatblockLink?.(path, link) ?? Promise.resolve(null),
      stored: ports.stored, sentAnew: () => ports.statblockSent?.(),
      // What arrives once the table stopped is dropped: nothing more goes out.
      changed: (path) => this.whileRunning(() => this.passes.of(this.characters.playersOfNote(path))),
      answered: (player, asSent) => this.whileRunning(() => this.resendStatblock(player, asSent)),
      readOnly: (path) => this.whileRunning(() => ports.notice(readOnlySheetText(path))),
    });
    this.writer = new BookWriter({
      atlas: ports, isOnline: (player) => this.isOnline(player), quests: () => this.quests, owe: (player) => this.owed.owe(player),
      valueTaken: (player) => {
        // The sheet goes out even when the value did not change: it answers what the page showed at once.
        const last = this.sent.get(player);
        if (last !== undefined) this.sent.set(player, { ...last, sheet: '' });
        this.passes.of([player]);
      },
    }, { shelf, characters: this.characters, writingBooks: this.writingBooks, statblocks: this.statblocks, party: this.party, shared: this.shared });
    this.rests = new BookRests(bookRestsHost(ports, {
      characters: () => this.characters, isOnline: (player) => this.isOnline(player),
      mayWrite: (player) => this.isOnline(player) && this.rate.take(player, ports.now()),
      resend: (player) => this.whileRunning(() => this.resendStatblock(player)),
    }));
  }

  start(): void {
    this.stopPoll ??= every(this.ports, BOOK_POLL_MS, () => this.update());
    this.stopEdits();
    this.stopEdits = this.shelf.onGmEdit((change) => this.edited(change));
    this.update();
  }

  stop(): void {
    this.stopPoll?.();
    this.stopPoll = null;
    this.stopEdits();
    void (this.owed.stop(), this.rests.stop());
    this.maps.forgetImages(); // no video still waiting is opened any more
  }

  /** The world map may be another now (the campaign played, its world map or that map's artwork changed): it is asked for anew. */
  worldMapChanged(): void {
    this.maps.forget();
    this.update();
  }

  /** References the books hand out may go another way now (the store refused ids): art, maps, quests and statblocks are read again. */
  refreshAssets(): void {
    this.art.clear();
    this.maps.forgetImages();
    this.maps.forget();
    this.questList.forget();
    this.statblockChanged(null);
  }

  /** The quests may be others now (the campaign played, a quest note written, added or gone): they are asked for anew. */
  questsChanged(): void {
    this.questList.forget();
    this.update();
  }

  /** A character's statblock note may read otherwise (every note for null, a template changed): it is read and drawn again. */
  statblockChanged(path: string | null): void {
    this.statblocks.changed(path);
    this.rests.changed();
    if (path === null) this.update();
    else this.passes.of(this.characters.playersOfNote(path));
  }

  /** Reads the scene again and sends each connected player what changed for them (the whole book, or a part alone), once the current task's work is done. */
  update(): void {
    this.passes.all();
  }

  /**
   * Reads the scene again for the players of `scope` and sends them what changed: everyone on the
   * poll and whenever the world map, the quests or who plays what may have changed, only the players
   * of a note or an edit when only that changed. The name the map shows a character by is in every
   * other player's statblock (the allies a rest may be taken for), so a pass that changes one looks at everyone. Where books are saved, a statblock of a player who is away is read here too: a table that ends saves only what is read.
   */
  private pass(scope: PassScope): void {
    const players = this.ports.players();
    const online = new Set(players.filter((player) => player.online).map((player) => player.id));
    const built = this.mapForms.read(online, this.ports.foundPins?.() ?? new Map(), this.ports.pinTicks?.(), this.ports.savesBooks === true ? players.map(({ id }) => id) : []);
    const quests = this.questList.get();
    // Being looked up or read: the books go out once both are known, with them.
    if (!built || quests === undefined) return;
    const reach = this.writes.waits() ? 'all' : scope;
    const problem = this.maps.newProblem();
    if (problem !== null) this.ports.notice(WORLD_MAP_PROBLEM_TEXT[problem]);
    // A note on a quest is shared under the quest's title.
    if (quests !== this.quests) this.shared.stale();
    this.quests = quests;
    const scene = this.ports.scene();
    const names = this.characters.names();
    this.read(scene, new Set(players.map((player) => player.id)), reach === 'all' ? undefined : reach);
    const renamed = reach !== 'all' && !sameNames(names, this.characters.names());
    this.writes.ready((player) => players.some((known) => known.id === player));
    this.statblocks.retain(this.characters.statblockPaths());
    for (const player of [...this.sent.keys()]) if (!online.has(player)) this.sent.delete(player);
    for (const player of online) if (reach === 'all' || renamed || reach.has(player)) this.sync(player);
    if (this.ports.savesBooks === true) for (const { id } of players) if (!online.has(id)) this.statblocks.of(this.characters.of(id));
    this.recipients.tell();
    this.shared.tell();
  }

  /** The books again, to one player or to all, whose pages say anew how they read them and draw their maps, as a page does whenever it reaches the GM. */
  resend(to?: string): void {
    this.party.forget(to);
    this.shared.forget(to);
    if (to === undefined) {
      this.sent.clear();
      this.parts.clear();
      this.mapForms.reset();
      this.update();
    } else {
      this.parts.delete(to);
      this.mapForms.left(to);
      this.sendAnew(to);
    }
  }

  /** A player left the table: they get their book anew when they are back. */
  playerLeft(player: string): void {
    this.sent.delete(player);
    this.party.forget(player);
    this.shared.forget(player);
    this.statblocks.left(player);
    this.parts.delete(player);
    this.mapForms.left(player);
    this.rests.playerLeft(player);
  }

  /**
   * A player's message: true when it was the book's, so nobody else reads it. That is a write into
   * their book, the token their book follows, or a rest they ask for.
   */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body)) return false;
    if (body.t === 'book-parts') {
      this.parts.add(from);
      this.party.reads(from, body.bag === true);
      this.shared.reads(from, body.shared === true);
      this.rests.party.reached(from);
      if (this.mapForms.draws(from, { tiles: body.tiles === true, fog: body.fog === true }, () => this.rate.take(from, this.ports.now()))) this.passes.of([from]);
      return true;
    }
    if (body.t === 'book-token') return this.follow(from, body);
    if (body.t === 'book-rest') {
      this.rests.receive(from, body);
      return true;
    }
    if (!isPlayerBookType(body.t)) return false;
    this.writes.receive(from, body);
    return true;
  }

  /** The readable pin of the world map `player` knows as `alias`, among those they were handed; null for any other. */
  signOf(alias: string, player: string): WorldMapSign | null {
    return this.mapForms.signOf(alias, player);
  }

  /** The players who play a character (its library token's id) now. */
  playersOf(character: string): string[] {
    return this.characters.playersOf(character);
  }

  /** The character a player plays now, or null. */
  readonly characterOf = (player: string): PlayedCharacter | null => this.characters.of(player);

  /** The collection a character played at the table comes from; undefined while none is. */
  readonly collection = (): string | undefined => this.characters.all()[0]?.collection;

  /** Who plays which character (only the players of `only` where it is given): in the shared scene, else as the campaign gave it, with the artwork of a new scene read afresh. */
  private read(scene: BookScene | null, known: ReadonlySet<string>, only?: ReadonlySet<string>): void {
    if (scene !== null && scene.mapPath !== this.mapPath) this.art.clear();
    this.mapPath = scene?.mapPath ?? this.mapPath;
    const inputs: CharacterInputs = {
      ownerOf: (tokenId, placed) => this.ports.ownerOf(tokenId, scene?.tokens[tokenId] ?? placed),
      isKnown: (player) => known.has(player),
      library: (player) => this.ports.libraryCharacters?.(player, (path) => this.statblocks.resolved(path)) ?? [],
      sheet: (face, token, statblockPath, definitions = scene?.resources ?? []) => {
        const resolved = statblockPath === null ? null : this.statblocks.resolved(statblockPath);
        // Beside the token's own: the numbers its statblock tracks, and the gauges its template places for resources it holds none of
        const extra = [...trackedSheetValues(resolved, definitions, token.resources), ...placedSheetValues(resolved, definitions, token.resources)];
        const maxEditable = (definition: ResourceDefinition): boolean => resourceMaxRoute(resolved, definition, token, statblockPath) !== null;
        const sheet = sheetOf(face, token, definitions, (path) => this.art.get(path), extra, maxEditable);
        return sheet && { ...sheet, who: characterSign(characterKeyOf(token)), ...tokenForPlayers(scene, token.id) };
      },
      libraryStatblock: (placed) => this.ports.libraryStatblock(placed),
    };
    if (scene === null) this.characters.release(inputs);
    else this.characters.update(scene, inputs, only);
    this.characters.fromLibrary(only === undefined ? known : [...only].filter((player) => known.has(player)), inputs, scene?.tokens);
  }

  /** A player chose the token they act with: their book follows it (`Characters.choose`), read at once while their writes are within their rate, else at the next poll. */
  private follow(from: string, body: Record<string, unknown>): boolean {
    const message = parseBookTokenMessage(body);
    const tokenId = message !== null && this.isOnline(from) ? this.ports.scene()?.listedToken(message.scene, message.token) : undefined;
    if (tokenId !== undefined && this.characters.choose(from, tokenId) && this.rate.take(from, this.ports.now())) this.update();
    return true;
  }

  /** Sends a player what changed of their book: the whole book for another character (or to a page that reads no parts), else each changed part alone. */
  private sync(player: string): void {
    const character = this.characters.of(player);
    // With the character's recovery buttons; undefined while it is read or drawn
    const drawn = this.rests.withRest(character, this.statblocks.of(character));
    const worldMap = this.mapForms.of(player);
    // Their maps are being read in the form their page draws: they go out with them once they are.
    if (worldMap === undefined) return;
    const now = sentOf(character, this.writingBooks.of(player, character), worldMap, this.mapForms.questsOf(player, this.quests), drawn);
    const last = this.sent.get(player);
    const update = bookUpdate(last, now, this.parts.has(player));
    if (last === undefined || update === 'whole') return this.sendBook(player);
    // A statblock not drawn yet keeps what was sent.
    const statblock = drawn !== undefined && last.statblock !== now.statblock;
    if (update === null && !statblock) return;
    this.sent.set(player, { ...now, statblock: drawn === undefined ? last.statblock : now.statblock });
    if (update?.map === true) this.ports.send({ t: 'book-map', worldMap: worldMap?.map ?? null }, player);
    if (update?.quests === true) this.ports.send({ t: 'book-quests', quests: now.quests }, player);
    if (update?.sheet === true) this.ports.send({ t: 'book-sheet', character: character?.sheet ?? null }, player);
    if (statblock) this.sendStatblock(player, drawn);
  }

  /** The player's statblock, which their page holds until their next book; `at`: that of the book it follows. */
  private sendStatblock(player: string, drawn: DrawnStatblock, at?: number): void {
    this.statblocks.sent(player, this.characters.of(player), drawn);
    this.ports.send(statblockMessage(drawn, at), player);
  }

  /** A player's statblock edit was taken: they are sent their statblock again, also where it reads as before unless their page shows what it was sent (`asSent`). */
  private resendStatblock(player: string, asSent = false): void {
    const last = this.sent.get(player);
    if (last !== undefined && !asSent) this.sent.set(player, { ...last, statblock: RESEND });
    // At once: a rest's answer that follows must reach the player after it.
    this.passes.now([player]);
  }

  private sendBook(player: string): void {
    this.owed.paying(player);
    if (!this.isOnline(player)) return;
    const opened = this.opening(player, this.mapForms.of(player) ?? null, this.mapForms.questsOf(player, this.quests));
    this.sent.set(player, opened.sent);
    this.owed.sent(player);
    this.ports.send(opened.book, player);
    // The page clears its statblock with every book and waits for the word on it: one follows, or that there is none.
    if (opened.statblock !== null) this.sendStatblock(player, opened.statblock, opened.book.at);
    else this.statblocks.sent(player, this.characters.of(player), null);
  }

  /** What opens `player`'s book on a page, of this world map and these quests. */
  private opening(player: string, worldMap: WorldMapFile | null, quests: readonly BookQuest[]): BookOpening {
    const character = this.characters.of(player);
    return bookOpening({ character, kept: character === null ? EMPTY_BOOK : this.shelf.of(character.key), writings: this.writer.writingsOf(player, character), writingBooks: this.writingBooks.of(player, character), worldMap, quests, drawn: this.rests.withRest(character, this.statblocks.of(character)), taken: this.shelf.of(ownBookOf(player)).taken, at: (reading) => this.ports.bookAt(player, reading) });
  }

  /** Sends `player`, where they are at the table, their whole book as it is now. */
  readonly sendAnew = (player: string): void => void (this.sent.delete(player), this.passes.of([player]));

  /** `player`'s book as saved for the time no table is open, in the form the current page draws and reads it, at the table or not: undefined while its maps, quests or statblock are read. */
  savedOpening(player: string): SavedOpening | undefined {
    const worldMap = this.mapForms.savedOf(player);
    if (worldMap === undefined || this.questList.get() === undefined) return undefined;
    const opened = this.opening(player, worldMap, this.mapForms.savedQuestsOf(player, this.quests));
    if (opened.statblock === null && this.characters.of(player) !== null) return undefined;
    return { ...opened, worldMap, party: this.party.message(), shared: this.shared.messageFor(player, mapIdsOf(worldMap) ?? new Set()) };
  }

  /** A book changed by another hand than its player's: the GM's, or another device's as its file came here. */
  private edited(change: BookChange): void {
    this.party.edited(change);
    this.shared.changed();
    // Notes and pins go with the whole book: a page shows what its player wrote on their other device.
    const writings = ({ notes, pins }: StoredBook): string => JSON.stringify([notes, pins]);
    if (writings(change.before) === writings(change.after)) return;
    for (const { id } of this.ports.players()) if (this.writingBooks.of(id).includes(change.characterId)) this.owed.owe(id);
  }

  private whileRunning(run: () => void): void {
    if (this.stopPoll !== null) run();
  }

  private isOnline(player: string): boolean {
    return this.ports.players().some((known) => known.id === player && known.online);
  }
}
