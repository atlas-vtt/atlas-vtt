import { normalizePath, type App } from 'obsidian';
import { isRecord, isToldType, MAX_SAVED_NOTES, type GmMessage } from '../../protocol/index.ts';
import { setLootRecipientSource } from '../../../loot/lootRecipients';
import type { ArmedCards } from '../armedCards.ts';
import { companionTimers, type Timers } from '../companionTimers.ts';
import type { TableLog } from '../log/TableLog.ts';
import type { FoundShare } from '../pins/FoundShare.ts';
import { atlasPlayerSettings } from '../atlasLighting.ts';
import { readFogPicture } from '../fogPictureFile.ts';
import { libraryCharacter } from '../offMap/libraryCharacter.ts';
import type { Ownership } from '../ownership.ts';
import type { VaultImage } from '../TokenShare.ts';
import type { BookScene } from './bookScene.ts';
import { BookShare } from './BookShare.ts';
import type { StoredItem } from './bookStore.ts';
import { PARTY_BOOK } from './partyMoves.ts';
import { StoredQuests } from './storedQuests.ts';
import { writeCharacterValue } from './characterValues.ts';
import type { ResourceWrites } from './resourceWrites.ts';
import { LogPosts } from './LogPosts.ts';
import { gatedNoteLinks } from './noteLinkGate.ts';
import { linksAsWritten, NoteLinks, type LinkSource, type OwnSources } from './NoteLinks.ts';
import { LinkedNoteReads } from './linkedNoteReads.ts';
import { statblockMessage } from './bookOpening.ts';
import { statblockLinks } from './statblockShare.ts';
import { foundIn } from './worldMapSigns.ts';
import { storedLast, type AssetStoring } from '../assets/assetUses.ts';
import { obsidianHttp } from '../../../account/obsidianHttp.ts';
import { Sha256 } from '../../../utils/hashing';
import { BookRoutes, type BookAccount } from '../savedBooks/bookRoutes.ts';
import { WaitingRoutes } from '../savedBooks/waitingRoutes.ts';
import { BookHold } from './waiting/bookHold.ts';
import { tableWaiting } from './waiting/tableWaiting.ts';
import { SavedBooks } from '../savedBooks/SavedBooks.ts';
import { atIn, type BuiltBook } from '../savedBooks/savedBookOf.ts';
import { ToldCount } from './toldCount.ts';
import { gatedQuestAsset, gatedQuestLinks, gatedQuests, onQuestsChange } from './questGate.ts';
import { gatedRests } from './restGate.ts';
import { gatedStatblocks } from './statblockGate.ts';
import { drawLights } from './lightPicture.ts';
import { gatedWorldMap, onWorldMapChange } from './worldMapGate.ts';
import { AssetService } from '../../../services/AssetService';
import { showNotice } from '../../../ui/notice';
import { itemForPlayers } from './bookItem.ts';
import type { BookShelf } from './BookShelf.ts';

export interface TableBookPorts {
  readonly app: App;
  /** The books kept on this device. */
  readonly shelf: BookShelf;
  readonly ownership: Ownership;
  send(body: GmMessage, to: string): void;
  /** The shared scene as the books read it, or null while none is shown. */
  scene(): BookScene | null;
  readImage(path: string): Promise<VaultImage | null>;
  /** How players are handed assets the store keeps for them; without it they are handed none. */
  readonly stored?: AssetStoring | undefined;
  randomId(): string;
  /** Where players' edits of their tokens in the shared scene are written; null while no scene is shared. */
  tokenWrites(): ResourceWrites | null;
  /** The arming clock of the cards over the online control. */
  readonly cards: ArmedCards;
  /** The rest requests' cards changed. */
  cardsChanged(): void;
  /** The notes found at readable pins: who found each is told on the world map, and their links open; a saved book holds those of its signs (`foundOf`). */
  readonly found: Pick<FoundShare, 'foundPins' | 'links'> & Partial<Pick<FoundShare, 'foundOf'>>;
  /** The table's log, which players post abilities and items to. */
  readonly log: Pick<TableLog, 'posted'>;
  /** Where every player's book is saved for the time no table is open: the table's code and host secret on the server at `origin`, and the account it is saved with; without it none is. */
  readonly saving?: { readonly code: string; readonly secret: string; readonly origin: string; readonly account: BookAccount } | undefined;
}

/** The books' messages whose texts may hold links. */
const HOLD_LINKS: ReadonlySet<GmMessage['t']> = new Set(['book', 'book-item', 'book-bag', 'book-party', 'book-quests']);

/** A running table's books, and what they hang on while it runs. */
export interface TableBook {
  readonly share: BookShare;
  /** How new what each player was told of their book is. */
  readonly told: ToldCount;
  /** While a player's writes that waited on the server are made, and until their whole book is out, their page is told nothing of their book but answers. */
  hold(player: string, held: boolean): void;
  /** A player's message: true when it was the books', a link they open or something they post. */
  receive(from: string, body: unknown): boolean;
  /** The books and the links again, to one player or to all. */
  resend(to?: string): void;
  /** A player left the table: their book is saved, where it changed. */
  playerLeft(player: string): void;
  /** A player was removed from the campaign: their book is saved no more. */
  playerRemoved(player: string): void;
  /** The server may hold what players changed while no table was open (at every welcome, and at its word): it is collected and made. */
  collectWaiting(): void;
  /** The players of a character (a library token's id): the campaign's player it was given to, and whoever plays it at the table now. */
  playersOf(characterId: string): string[];
  /** The table is stopped and runs on until this settles, while every player's book that changed is saved (`SavedBooks.end`); null where none changed. Nothing more that waited on the server is made. */
  saveAll(): Promise<void> | null;
  /** Obsidian goes: what of the books needs no wait is sent (`SavedBooks.close`). */
  close(): void;
  /** Texts outside the books hold other links now (a note was found, or a found one written anew). */
  linksChanged(): void;
  /** References the books hand out may go another way now (the store refused ids): they are made again. */
  refreshAssets(): void;
  start(): void;
  stop(): void;
}

/**
 * The books of a running table in Obsidian: read from the vault and the table's ownership, told at
 * once when tokens change hands or the world map or the quests may be others, and named to the
 * loot roller as the people an item can be handed to for as long as the table runs. A player's edit
 * of a resource goes to their token in the shared scene, else to the values the played campaign
 * keeps of their character; their character's statblock is read and written through the statblock
 * gate, and followed while its note or a template changes.
 */
export function tableBook(ports: TableBookPorts): TableBook {
  const { app, ownership } = ports;
  const timers = companionTimers();
  // Each method by itself: the timers are a class, whose methods a spread leaves behind
  const timed: Timers = { now: () => timers.now(), setTimer: (run, ms) => timers.setTimer(run, ms), clearTimer: (timer) => timers.clearTimer(timer) };
  const storedQuests = new StoredQuests(ports.stored, gatedQuestAsset);
  /** The items in the book of the character a player plays now. */
  const itemsOf = (player: string): readonly StoredItem[] => {
    const character = share.characters.of(player);
    return character === null ? [] : ports.shelf.of(character.key).items;
  };
  /** The items a player is shown: their character's, and the party's. */
  const shownTo = (player: string): readonly StoredItem[] => [...itemsOf(player), ...ports.shelf.of(PARTY_BOOK).items];
  /** The players whose page was sent its book since it last reached the GM. */
  const withBook = new Set<string>();
  /** The texts of a player's own whose links open notes, with the links of their sheet. */
  const sourcesOf = (player: string, sheet: LinkSource[]): OwnSources => ({
    sheet,
    // An item's text stands in no note: its links are found as from the vault's root. What a player wrote opens nothing:
    // its words hold no link (`plainItemText`), and none would be followed here if they did.
    items: shownTo(player).filter(({ by }) => by === undefined).map(itemForPlayers).map((item) => ({ source: '', targets: linksAsWritten([item.description ?? '', item.price ?? '', ...item.properties.map((property) => property.value)].join('\n')) })),
    found: ports.found.links(player),
  });
  const links: NoteLinks = new NoteLinks({
    ...timed, gate: gatedNoteLinks, stored: ports.stored,
    send: (body, to) => ports.send(body, to),
    randomId: () => ports.randomId(),
    online: () => ownership.list().filter((player) => player.online).map((player) => player.id),
    own: (player) => (!withBook.has(player) ? null : sourcesOf(player, share.statblocks.linksOf(player))),
    shared: () => ({ quests: gatedQuestLinks() }),
  });
  const posts = new LogPosts({
    now: () => timers.now(),
    statblock: (player) => share.statblocks.sentOf(player),
    items: (player) => shownTo(player).map(itemForPlayers),
    linkedText: (player, target) => links.sheetNote(player, target),
    posted: (player, card, to) => ports.log.posted(player, card, to),
  });
  const told = new ToldCount(() => Date.now());
  const holds = new BookHold((player) => ownership.onlinePlayers().includes(player));
  const share: BookShare = new BookShare({
    send: (body, to) => {
      const held = holds.heldAt(body.t, to);
      if (held && isToldType(body.t) && body.t !== 'book-taken') return;
      ports.send(held ? body : told.stamped(body, to), to);
      if (body.t === 'book') withBook.add(to);
      if (HOLD_LINKS.has(body.t)) links.changed();
    },
    bookAt: (player, reading) => told.book(player, reading),
    statblockSent: () => links.changed(),
    ...timed,
    clock: () => Date.now(),
    randomId: () => ports.randomId(),
    scene: () => ports.scene(),
    players: () => ownership.list(),
    ownerOf: (tokenId, token) => ownership.ownerOf(tokenId, token),
    charactersOf: (player) => ownership.charactersOf(player),
    characterName: (characterId) => AssetService.getInstance(app).loadedTokenAssets().find(({ id }) => id === characterId)?.name ?? null,
    libraryCharacters: (player, resolved) => ownership.charactersOf(player).flatMap((characterId) => libraryCharacter(app, characterId, resolved) ?? []),
    readImage: (path) => ports.readImage(path),
    stored: ports.stored,
    stat: (path) => {
      const file = app.vault.getFileByPath(normalizePath(path));
      return file === null ? null : { mtime: file.stat.mtime, size: file.stat.size };
    },
    worldMap: () => gatedWorldMap(),
    readFogPicture: (path) => readFogPicture(app, path),
    drawLights,
    foundPins: () => ports.found.foundPins(),
    pinTicks: () => atlasPlayerSettings(app).tickFoundPins !== false,
    notice: (text) => showNotice(text),
    quests: async () => storedQuests.of(await gatedQuests()),
    editResource: (edit, answer) => {
      if (edit.kind === 'character') {
        const taken = writeCharacterValue(app, edit);
        return taken === null ? answer(null) : answer(taken.current, edit.max === undefined ? undefined : taken.max);
      }
      const writes = ports.tokenWrites();
      if (writes === null) answer(null);
      else writes.write(edit, answer);
    },
    libraryStatblock: (placed) => gatedStatblocks.libraryStatblock(placed),
    readStatblock: (path) => gatedStatblocks.read(path),
    writeStatblock: (path, patches) => gatedStatblocks.write(path, patches),
    readStatblockLink: async (path, link) => (await gatedStatblocks.readLink?.(path, link)) ?? null,
    statblockPanelWidth: () => gatedStatblocks.panelWidth?.(),
    rests: gatedRests,
    cards: ports.cards,
    cardsChanged: () => ports.cardsChanged(),
    savesBooks: ports.saving !== undefined,
  }, ports.shelf);
  /** What of `player`'s book is known at once, as it is saved for the time no table is open. */
  const builtBook = (player: string): BuiltBook | undefined => {
    const opened = share.savedOpening(player);
    if (opened === undefined) return undefined;
    const sheet = opened.statblock === null ? [] : statblockLinks(share.characters.of(player)?.statblockPath ?? null, opened.statblock);
    const sent = links.linksFor(sourcesOf(player, sheet));
    const statblock = opened.statblock === null ? [] : [statblockMessage(opened.statblock, opened.book.at)];
    return { messages: [opened.book, ...statblock, opened.party, opened.shared, { t: 'book-links', links: sent }], found: ports.found.foundOf?.(foundIn(opened.worldMap)) ?? [], links: sent };
  };
  const { saving } = ports;
  // The files only the notes of saved books show go up after everything the running table needs.
  const reads = saving && new LinkedNoteReads({ ...timed, gate: gatedNoteLinks, stored: ports.stored && storedLast(ports.stored) });
  const routes = saving && new BookRoutes(obsidianHttp, saving.origin, saving.account);
  // The relay takes a book only for the running table this names. Worked out at once: a save that waited for Web Crypto would hold up a table's end.
  const table = saving && new Sha256().update(new TextEncoder().encode(saving.secret)).hex();
  const saved = saving === undefined || reads === undefined || routes === undefined || table === undefined ? null : new SavedBooks({
    ...timed,
    players: () => ownership.list().map(({ id }) => id),
    // One whose writes wait to be settled is not saved: the server may hand them out again, and a page would lay them over it twice.
    build: (player) => (holds.isMaking(player) ? undefined : builtBook(player)),
    notes: (sent, span) => links.reachable(sent, MAX_SAVED_NOTES, (place) => reads.read(place, span)),
    noteChanges: () => reads.changes,
    save: (player, book) => routes.save(saving.code, player, { table, ...atIn(book), book }),
  });
  const waiting = saving === undefined || routes === undefined || table === undefined ? null : tableWaiting(share, { app, tokenWrites: () => ports.tokenWrites(), scene: () => ports.scene(), timers: timed, shelf: ports.shelf, routes: new WaitingRoutes(routes, saving.code), told, hold: holds.hold, table, players: () => ownership.list() });
  let stops: (() => void)[] = [];
  return {
    share,
    told,
    hold: holds.hold,
    receive: (from, body) => {
      if (links.receive(from, body) || posts.receive(from, body)) return true;
      // Their page takes an item away and copies one by itself, so no book follows that would say so
      if (isRecord(body) && (body.t === 'book-item-delete' || body.t === 'book-item-add')) links.changed();
      return share.receive(from, body);
    },
    resend: (to) => {
      if (to === undefined) withBook.clear();
      else withBook.delete(to);
      share.resend(to);
      share.rests.party.left(to);
      links.resend(to);
    },
    playerLeft: (player) => {
      holds.left(player);
      withBook.delete(player);
      share.playerLeft(player);
      links.playerLeft(player);
      saved?.playerLeft(player);
    },
    playerRemoved: (player) => void (holds.end(player), saved?.playerRemoved(player)),
    collectWaiting: () => waiting?.ask(),
    playersOf: (characterId) => {
      const owner = ownership.ownerOfCharacter(characterId);
      return [...new Set([...(owner === undefined ? [] : [owner]), ...share.playersOf(characterId)])];
    },
    saveAll: () => {
      waiting?.stop();
      return saved?.end() ?? null;
    },
    close: () => {
      waiting?.stop();
      saved?.close();
    },
    linksChanged: () => links.changed(),
    refreshAssets: () => {
      storedQuests.clear();
      share.refreshAssets();
    },
    start: () => {
      if (stops.length > 0) return;
      stops = [
        ownership.onChange(() => share.update()),
        onWorldMapChange(() => share.worldMapChanged()),
        onQuestsChange(() => share.questsChanged()),
        gatedStatblocks.onChange((path) => share.statblockChanged(path)),
        () => setLootRecipientSource(null),
        () => share.stop(),
        () => links.stop(),
        () => reads?.stop(),
        () => saved?.stop(),
        () => waiting?.stop(),
      ];
      share.start();
      setLootRecipientSource(share.recipients);
      links.start();
      reads?.start();
      saved?.start();
    },
    stop: () => {
      for (const stop of stops) stop();
      stops = [];
    },
  };
}
