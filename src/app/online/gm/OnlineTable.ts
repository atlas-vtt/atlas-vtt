import type { ConnectionStats } from '../protocol/index.ts';
import type { App, WorkspaceLeaf } from 'obsidian';
import { showNotice } from '../../ui/notice';
import { randomHex } from '../../utils/randomHex';
import { ArmedCards } from './armedCards.ts';
import { ATLAS_VIEW_TYPE, type SceneStore } from './atlasView.ts';
import type { BookRests } from './book/bookRests.ts';
import type { BookShelf } from './book/BookShelf.ts';
import type { TableSeats } from './campaignSeats.ts';
import { tableBook, type TableBook } from './book/tableBook.ts';
import { companionTimers, every } from './companionTimers.ts';
import type { CreatedTable } from './createdTable.ts';
import { HandShare } from './HandShare.ts';
import { ImageShare } from './image/ImageShare.ts';
import { PAUSED_TEXT, TableGate, type GateSettings } from './joinGate.ts';
import { gmRoll, type GmRollDraft, type GmRollRefusal } from './log/gmRolls.ts';
import { logRests } from './log/restLog.ts';
import { TableLog } from './log/TableLog.ts';
import type { Ownership } from './ownership.ts';
import { presentedSceneOf } from '../../services/presentedScene';
import { bindScene, type SceneBinding } from './sceneBinding.ts';
import { TabWatch } from './sharedTab.ts';
import { CoveredPages } from './coveredPages.ts';
import type { TableStatus } from './TableConnection.ts';
import type { OpenOutbox, TableOutbox } from './tableOutbox.ts';
import { TableRoster } from './tableRoster.ts';
import { closingText, tableEndOf, tableEndText, type TableEnd } from './tableEnd.ts';
import { readVaultImage } from './vaultImage.ts';
import { LOST_NOTICES, type OnlineTableEvents } from './tableEvents.ts';
import type { AssetPublisher } from './assets/AssetPublisher.ts';
import { OpenScenes, tablePublisher, viewFocus, type TableAssets } from './assets/tableAssets.ts';
import type { TableSoundShare } from './sound/TableSoundShare.ts';
import { tableSoundShare } from './sound/tableSoundPorts.ts';
import { tableControlsStore } from '../../stores/tableControlsStore';
import { TableModeShare } from './tableModeShare.ts';
export type { OnlineTableEvents };
import { namesNoScene, tableOffMapRolls } from './offMap/tableOffMapRolls.ts';
import { FoundShare } from './pins/FoundShare.ts';
import { CANVAS_MEMORY_IMAGES } from './memory/canvasMemoryImages.ts';
import { VaultMemoryStore } from './memory/VaultMemoryStore.ts';
import { keptMemoriesOf } from './memory/vaultMemoryFiles.ts';
import { runInBackground } from '../../utils/backgroundTask';
import { forgetSavedBooks } from './savedBooks/bookDeletes.ts';

/** How often the presented tab is looked for, and the shared one checked. */
const WATCH_MS = 1_000;

/**
 * One running table: the socket, the join link, and the scene Atlas presents to its player view (the eye
 * on a scene tab), followed through Atlas's lifecycle (`TabWatch`). Players never follow the GM's own tab
 * switches: while the GM works on another scene tab they keep what they saw. While the presented tab is
 * gone (Atlas reloads, the tab was closed) or Atlas presents nothing, players are sent no scene; once a
 * view shows the presented scene it is shared.
 */
export class OnlineTable {
  private readonly app: App;
  private readonly connection: TableOutbox;
  private readonly watch: TabWatch<SceneBinding>;
  private stopWatchTimer: () => void = () => undefined;
  private stopFollowingPresented: () => void = () => undefined;
  private stopLoggingRests: () => void = () => undefined;
  private currentStatus: TableStatus = 'connecting';
  private closing: number | null = null;
  /** The closing time the GM was last told with a notice: a reconnect names the same one again. */
  private toldClosing: number | null = null;
  private readonly events: OnlineTableEvents;
  readonly ownership: Ownership;
  /** The arming clock of the cards over the control: newcomers who knock, and players who ask for a rest. */
  private readonly cards: ArmedCards;
  /** The table's gates: the join code, the two switches, and who waits for an answer. */
  readonly gate: TableGate;
  readonly hands: HandShare;
  /** The players of the campaign the table runs on. */
  readonly roster: TableRoster;
  /** The table's log: chat, rolls, who came and went. */
  readonly log: TableLog;
  /** The image the GM shows every player over the map, while one is shown. */
  readonly image: ImageShare;
  /** The players' books: each one's own pages besides the table, kept on this device's shelf. */
  private readonly books: TableBook;
  /** The table is stopped and runs on, whole, until this settles, while its players' books that changed are saved (`SavedBooks.end`); null where none changed. */
  readonly saveBooks = (): Promise<void> | null => this.books.saveAll();
  /** The readable pins players find, and the notes they found. */
  private readonly found: FoundShare;
  /** Dice while no scene is shared. */
  private readonly offMap: ReturnType<typeof tableOffMapRolls>;
  /** The pages whose book covers their map, which the table's activity leaves out. */
  private readonly covers: CoveredPages;
  /** Keeps what players are shown in the asset store, while the account can; null where it cannot. */
  private readonly assets: AssetPublisher | null;
  /** The scenes open in Atlas's tabs, offered to the store ahead of their turn. */
  private readonly openScenes: OpenScenes | null;
  /** The table's sound for its players; null where nothing can be stored for them. */
  private readonly sound: TableSoundShare | null;
  /** How the table plays, and the GM's curtain and pause, for every player. */
  private readonly mode: TableModeShare;
  /** The join link players open. */
  readonly link: string;
  private readonly stopOwnership: () => void;

  constructor(app: App, origin: string, table: CreatedTable, outbox: OpenOutbox, mapPath: string | null, ownership: Ownership, seats: TableSeats, gate: GateSettings, events: OnlineTableEvents, shelf: BookShelf, savedLog?: unknown, assets?: TableAssets) {
    this.app = app;
    this.ownership = ownership;
    this.events = events;
    this.link = `${origin}/#${table.code}`;
    this.cards = new ArmedCards(companionTimers());
    this.gate = new TableGate(gate, {
      send: (frame) => this.connection.sendGate(frame),
      answer: (id, admit) => this.connection.answer(id, admit),
      save: (settings) => events.gate(settings),
      changed: () => events.changed(),
      paused: () => showNotice(PAUSED_TEXT),
      timers: companionTimers(),
      taken: () => seats.codes(),
      cards: this.cards,
    });
    const timers = companionTimers();
    this.hands = new HandShare({ timers, cards: this.cards, send: (body, to) => this.connection.send(body, to), nameOf: (player) => ownership.nameOf(player), isHere: (player) => this.connection.connected.has(player), changed: () => events.changed() });
    this.assets = assets === undefined ? null : tablePublisher({
      app, origin, assets, timers,
      send: (body, to) => this.connection.send(body, to),
      sendLive: (body, key, to) => this.connection.sendLive(body, key, to),
      connection: () => ({ players: this.connection.connected.size, latencyMs: this.connection.stats().latencyMs }),
      connected: () => [...this.connection.connected],
      withdrawn: () => this.refreshAssets(),
      focus: () => viewFocus(this.watch.current?.renderer),
      storeChanged: () => this.sound?.storeChanged(),
    });
    this.sound = this.assets === null ? null : tableSoundShare({
      app, publisher: this.assets, timers,
      send: (body, to) => this.connection.send(body, to),
      sendTime: (t1) => this.connection.sendTime(t1),
      connected: () => [...this.connection.connected],
      nameOf: (player) => ownership.nameOf(player),
    });
    this.openScenes = this.assets === null ? null : new OpenScenes(app, this.assets.storing);
    const stored = this.assets?.storing;
    const memories = new VaultMemoryStore(app, seats.campaignId, (player) => seats.codeOf(player) !== null);
    this.log = new TableLog({
      send: (body, to) => this.connection.send(body, to), clock: () => Date.now(), now: () => timers.now(), randomId: () => randomHex(12),
      nameOf: (player) => ownership.nameOf(player),
      setTimer: (run, ms) => timers.setTimer(run, ms),
      clearTimer: (timer) => timers.clearTimer(timer),
      changed: () => void (events.log(), this.bound()?.share.layers.update(), this.books.linksChanged()),
      speaker: (who, key) => this.bound()?.share.dice.speaker(who, key) ?? Promise.resolve(null),
      rollInline: (formula) => (this.bound()?.share.dice ?? this.offMap).quietRoll(formula),
    }, savedLog);
    this.image = new ImageShare({
      send: (body, to) => this.connection.send(body, to), now: () => timers.now(), randomId: () => randomHex(12), changed: () => events.changed(),
      logShown: (shown, path) => this.log.imageShown(shown, path),
      stored,
    });
    this.found = new FoundShare(this.log, {
      app, send: (body, to) => this.connection.send(body, to), now: () => timers.now(), nameOf: (player) => ownership.nameOf(player),
      layers: () => this.bound()?.share.layers ?? null, stored,
      sign: (alias, player) => this.books.share.signOf(alias, player),
      found: () => this.books.share.update(), linksChanged: () => this.books.linksChanged(),
    });
    this.books = tableBook({
      app, shelf, ownership, randomId: () => randomHex(12),
      send: (body, to) => this.connection.send(body, to),
      scene: () => this.bound()?.book() ?? null,
      readImage: (path) => readVaultImage(app, path),
      stored,
      tokenWrites: () => this.bound()?.resources ?? null,
      cards: this.cards,
      cardsChanged: () => events.changed(),
      found: this.found, log: this.log,
      saving: assets && { code: table.code, secret: table.secret, origin, account: assets },
    });
    this.offMap = tableOffMapRolls(app, { send: (body, to) => this.connection.send(body, to), now: () => timers.now(), books: () => this.books.share, log: this.log, ownership, sharesScene: () => this.bound() !== null });
    this.covers = new CoveredPages({
      // Each method by itself: the timers are a class, whose methods a spread leaves behind
      now: () => timers.now(), setTimer: (run, ms) => timers.setTimer(run, ms), clearTimer: (timer) => timers.clearTimer(timer),
      batches: () => this.connection.batches,
      connected: () => this.connection.connected,
      uncovered: (player) => this.bound()?.share.catchUpMarks(player),
    });
    this.mode = new TableModeShare(tableControlsStore, {
      send: (body, to) => this.connection.send(body, to),
      // Down: the shared tab is let go (players are sent no scene); up: the presented scene is shared again
      curtainChanged: () => this.watch.check(),
    });
    this.watch = new TabWatch<SceneBinding>({
      leaves: () => app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE),
      presented: () => presentedSceneOf(app).get(),
      bind: (tab, presented) => bindScene({
        app,
        seats: ownership,
        send: (body, to) => this.connection.send(body, to),
        sendLive: (body, key, to) => this.connection.sendLive(body, key, to),
        hurry: () => this.connection.hurry(), covers: this.covers,
        readImage: (path) => readVaultImage(app, path),
        stored,
        memory: { store: memories, images: CANVAS_MEMORY_IMAGES, live: keptMemoriesOf(app) },
        isLive: (binding) => this.watch.isLive(binding),
        randomId: () => randomHex(12),
        logRoll: (roll) => this.log.rolled(roll),
        characterOf: (player) => this.books.share.characterOf(player), rollRequest: (from, answer) => this.log.requestOf(from, answer),
        foundPin: (map, pin) => this.found.entryOf(map, pin),
        pinsChanged: (map, pins) => this.found.followPins(map, pins),
        nameOf: (player) => ownership.nameOf(player),
      }, tab, presented),
      lost: (reason) => {
        this.withdraw();
        const notice = LOST_NOTICES[reason];
        if (notice !== null) showNotice(notice);
      },
      mapPath: (path) => events.mapPath(path),
      curtained: () => this.mode.curtained,
    }, mapPath);
    this.connection = outbox(table, {
      status: (status) => this.setStatus(status),
      // The scene and tokens first: the players' mine messages follow from the ownership change.
      welcome: (connected) => {
        // Who joined while the GM was away is seated as one who joins now; who came or went is in the log before it goes out again.
        const players = connected.filter((player) => this.roster.joined(player));
        this.log.welcome(players);
        // Pages say again with the books that follow whether theirs covers the map.
        this.covers.reset();
        this.assets?.welcome();
        this.sound?.welcome();
        this.resend();
        ownership.welcome(players);
        if (this.bound() === null) this.offMap.tell(); // they are at the table only now
      },
      joined: (player) => {
        if (!this.roster.joined(player)) return;
        // What a page whose seat this one took had under way (a drag, a measurement, a book over the map) goes with it; the log as it was, then the line that they joined, which everyone gets.
        void (this.covers.playerLeft(player.id), this.bound()?.share.playerLeft(player.id), this.resend(player.id));
        ownership.joined(player);
        this.log.joined(player);
      },
      left: (player) => {
        this.covers.playerLeft(player);
        this.bound()?.share.playerLeft(player);
        this.books.playerLeft(player);
        this.assets?.playerLeft(player);
        this.sound?.playerLeft(player);
        this.hands.playerLeft(player);
        ownership.left(player);
        this.log.left(player);
      },
      // The log, the found pins and the books are the table's, so they hear players while no scene is shared too.
      message: (from, body) => void (this.bound()?.share.heard(from, body), this.covers.receive(from, body) || this.log.receive(from, body) || this.hands.receive(from, body) || this.sound?.receive(from, body) || this.found.receive(from, body) || this.books.receive(from, body) || (this.bound() === null || namesNoScene(body) ? this.offMap.receive(from, body) : this.bound()?.share.receive(from, body))),
      access: (closesAt) => this.setClosing(closesAt),
      time: (t1, t2) => this.sound?.heardTime(t1, t2),
      waiting: (pushed) => this.books.collectWaiting(pushed),
    }, this.gate);
    // Each player hears only how far the assets they were sent references of have come.
    this.connection.onSent = (text, to) => this.assets?.sent(text, to);
    this.roster = new TableRoster(seats, this.connection, { kick: (player) => this.kick(player), turnAway: (player) => this.connection.kick(player), joinCode: () => this.gate.settings.code, removed: (player) => void (runInBackground(memories.forget(player), 'Removing what a player explored'), this.books.playerRemoved(player), forgetSavedBooks(table.code, player)) });
    this.stopOwnership = ownership.onChange(() => this.bound()?.share.ownersChanged());
  }

  /** The players' rest requests waiting for the GM, and the GM's answers to them. */
  get rests(): BookRests {
    return this.books.share.rests;
  }

  /** The keys of the cards over the control, in the order they came. */
  cardOrder(): readonly string[] {
    return this.cards.keys();
  }

  /** The Atlas tab players see live: bound, and showing the presented scene now; null while there is none. */
  get sharedTab(): WorkspaceLeaf | null {
    const binding = this.watch.binding;
    return binding?.showing === true ? this.watch.current?.leaf ?? null : null;
  }

  /** The shared scene's store as players see it (frozen while the GM works on another tab), or null while none is shared. */
  get sharedStore(): SceneStore | null {
    return this.watch.binding?.store ?? null;
  }

  /** The name of the scene tab Atlas presents, or null while it presents none of the open tabs. */
  get presentedName(): string | null {
    return this.watch.presented?.name ?? null;
  }

  get status(): TableStatus {
    return this.currentStatus;
  }

  /** When the relay closes the table because its account may no longer host (the relay's clock), or null. */
  get closesAt(): number | null {
    return this.closing;
  }

  /** The least GM level the relay's player page needs, as its last welcome said; null while it said none. */
  get minLevel(): number | null {
    return this.connection.minLevel;
  }

  /** How the table's connection went, for feedback's diagnostics. */
  connectionStats(): ConnectionStats {
    return this.connection.stats();
  }

  /** A GM's roll from the log (its composer, a roll button, another plugin), on the shared scene's dice. */
  rollFromLog(draft: GmRollDraft): Promise<GmRollRefusal | null> {
    const binding = this.bound();
    return gmRoll(draft, this.log, binding?.share.dice ?? this.offMap, binding?.store ?? null);
  }

  /** Removes a player: their key stops working, their browser leaves the table and their tokens are nobody's. */
  kick(player: string): void {
    this.roster.kicked(player);
    this.connection.kick(player);
    this.ownership.remove(player);
    this.hands.playerLeft(player);
  }

  start(): void {
    this.roster.start();
    this.connection.start();
    this.books.start();
    this.found.start();
    this.sound?.start();
    this.mode.start();
    this.stopLoggingRests = logRests(this.log, (character) => this.books.playersOf(character), (path, button) => this.rests.heard(path, button));
    this.check();
    this.stopWatchTimer = every(companionTimers(), WATCH_MS, () => this.check());
    // Atlas presenting another scene is followed at once; the timer catches everything else
    this.stopFollowingPresented = presentedSceneOf(this.app).onChange(() => this.watch.check());
  }

  /** Looks at the presented and the shared tab again (the workspace's layout changed). */
  checkLeaf(): void {
    this.watch.check();
  }

  /** The account signs out: nothing more goes into the store from this table. */
  suspendAssets(): void {
    this.assets?.suspend();
  }

  /** The GM signed in again: what waits for the store is offered again. */
  signedIn(): void {
    this.assets?.signedIn();
    this.sound?.refreshAssets();
  }

  /** Ends the table on the server and stops sharing. */
  end(): void {
    this.stopWatch();
    this.connection.end();
  }

  /** Closes the socket and stops sharing, leaving the table on the server: a reload comes back to it. What of the players' books needs no wait is sent (`SavedBooks.close`). */
  close(): void {
    this.books.close();
    this.stopWatch();
    this.connection.stop();
  }

  private setStatus(status: TableStatus): void {
    this.currentStatus = status;
    if (status !== 'online') this.sound?.linkLost();
    if (status === 'stopped') this.finish('stopped');
    else if (status === 'refused') {
      const end = tableEndOf(this.connection.closeCode);
      showNotice(tableEndText(end));
      this.finish(end);
    }
    this.events.status(status);
  }

  private finish(end: 'stopped' | TableEnd): void {
    this.stopWatch();
    this.stopOwnership();
    this.roster.dispose();
    this.gate.dispose();
    this.log.dispose();
    this.hands.dispose();
    this.books.stop();
    this.cards.dispose();
    this.covers.reset();
    this.assets?.stop();
    this.closing = null;
    this.events.ended(end);
  }

  /** The relay named when the table closes for want of access, or took it back; the GM is told once per time, also while the control is closed. */
  private setClosing(closesAt: number | null): void {
    if (closesAt === this.closing) return;
    this.closing = closesAt;
    if (closesAt !== null && closesAt !== this.toldClosing) {
      this.toldClosing = closesAt;
      showNotice(closingText(closesAt));
    }
    this.events.changed();
  }

  /** Follows what Atlas presents, and offers the scenes open beside it. */
  private check(): void {
    this.watch.check();
    if (this.bound() === null) this.offMap.tell();
    this.openScenes?.check(this.app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE), this.watch.mapPath);
  }

  /** Assets players were handed may no longer be stored: the shares read them again, and what the store will not keep is taken from players. */
  private refreshAssets(): void {
    this.bound()?.share.refreshAssets();
    void this.image.refreshAssets();
    this.books.refreshAssets();
    this.found.refreshAssets();
    this.sound?.refreshAssets();
  }

  private stopWatch(): void {
    this.mode.stop();
    this.sound?.stop();
    this.assets?.stop();
    this.stopLoggingRests();
    this.found.stop();
    this.stopWatchTimer();
    this.stopFollowingPresented();
    this.watch.stop();
  }

  /** The binding of the tab shared now, while it is still the same tab; null while there is none. */
  private bound(): SceneBinding | null {
    const binding = this.watch.binding;
    return binding !== null && this.watch.isLive(binding) ? binding : null;
  }

  /** The table's mode, then the scene, tokens and the rest to one player or to all, or no scene while the shared tab is gone; then the log, the shown image and the books. */
  private resend(to?: string): void {
    // First, so a page shows the remote or the curtain before the scene comes, never the map for a moment
    this.mode.resend(to);
    const binding = this.bound();
    this.offMap.forget(to);
    if (binding === null) this.withdraw(to);
    else binding.share.resend(to);
    this.log.resend(to);
    this.hands.resend(to);
    this.image.resend(to);
    this.books.resend(to);
    this.sound?.resend(to);
    this.assets?.resend(to);
  }

  /** One player or all see no scene while the shared tab is gone, so nothing of what they saw lingers or moves, and are told the dice they roll with then. */
  private withdraw(to?: string): void {
    this.connection.send({ t: 'scene', scene: null }, to);
    this.offMap.tell(to);
  }
}
