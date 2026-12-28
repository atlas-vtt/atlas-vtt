import { GM_MARKS, parseImageSize, type PlayerMessage, type SharedScene } from '../protocol/index.ts';
import type { ShownRollToken } from '../../services/playerRollSource';
import { isLit, LIGHTING_REFUSAL, type AtlasPlayerSettings } from './atlasLighting.ts';
import { playable, type SceneState } from './atlasView.ts';
import { dragRulerPaths, PlayerDragRulers, type RulerPaths } from './dragRulers.ts';
import { BelowModels } from './below/BelowModels.ts';
import { BelowView } from './below/BelowView.ts';
import { readFloorImages } from './floorImages.ts';
import { readFloorVideo } from './floorVideo.ts';
import { floorPlacement, floorWorldSize } from './floorPlacement.ts';
import { mapRollDice } from './rollAdvantage.ts';
import { FeedGroup } from './feed/FeedGroup.ts';
import type { PictureChange } from './floorPicture.ts';
import { FloorPictures } from './floorPictures.ts';
import type { FloorSharePorts } from './floorPorts.ts';
import type { FloorStore } from './floorStore.ts';
import type { SceneChange } from './sceneSignal.ts';
import type { ListedPin } from './pins/ReadablePins.ts';
import type { WriteLane } from './waitingWrites.ts';
import { MarkShare } from './MarkShare.ts';
import { PlayerMeasures } from './playerMeasures.ts';
import type { MapSize } from './moveCheck.ts';
import { moveContexts } from './moveContexts.ts';
import { ownerIn } from './seatSource.ts';
import { PlayerDrawings } from './playerDrawings.ts';
import { ClearedPlayers } from './playerDrawingsClear.ts';
import { PlayerMoves } from './playerMoves.ts';
import { PlayerTurns } from './playerTurns.ts';
import { PlayerDoorAsks, type DoorAskShown } from './doors/PlayerDoorAsks.ts';
import { PlayerFollows } from './playerFollows.ts';
import { RulesShare } from './RulesShare.ts';
import type { TokenShare } from './TokenShare.ts';
import { levelBackground } from '../../levels/levelEdits';
import { viewedLevelId } from '../../levels/sceneLevels';
import { drawCell } from '../../annotations/drawSizes';
import { isVideoMapPath, videoMimeType } from '../../pixi/mosaicCanvas/video/videoMapFiles';
import { isHistoryTravelling } from '../../stores/history';
import { heldOnWindow, windowDragWays } from '../../playerMoves/heldOnWindow';
import { sceneDiceShelf, sharedDiceRow } from './diceRowShare.ts';
import { t } from '../../i18n';

/** The type of an animated map's video by its path, or null for a path that is no video map. */
const videoMimeOf = (path: string): string | null => (isVideoMapPath(path) ? videoMimeType(path) : null);

/**
 * What the players on one floor see of the shared scene (the whole scene where it has one floor): the
 * floor's map image, sent whole to them when it changes, to a player who joins, and after a reconnect,
 * with what each sees of it (`FloorPictures`: the tokens, fog and lighting inputs, layers). Its store
 * shows the floor (`FloorStore`), so every share it holds reads that floor's objects. Nothing goes out
 * while the scene loads; a scene this step cannot share is withdrawn. Assets go only to a player whose
 * current picture holds them. It hears of every change of what players see from its scene (`changed`).
 */
export class FloorShare {
  private readonly store: FloorStore;
  private readonly ports: FloorSharePorts;
  private scene: SharedScene | null = null;
  /** The floor map's size in world pixels (its image as Atlas draws it), by which players' moves are kept on it; null when it is unknown. */
  private mapSize: MapSize | null = null;
  /** The map path, floor, images and placement of the scene sent or being read: a change starts a new scene. */
  private key: string | null = null;
  private refusal: string | null = null;
  /** The id the next scene keeps: references made again (`refreshAssets`) are no new scene. */
  private keepId: string | null = null;
  /** What the floor's open parts show of the floors below it; null where nothing draws it. */
  private readonly below: BelowView | null;
  /** What each set of eyes sees of the floor. */
  private readonly pictures: FloorPictures;
  private readonly rules: RulesShare;
  private readonly moves: PlayerMoves;
  private readonly turns: PlayerTurns;
  private readonly follows: PlayerFollows;
  /** Players' asks to open this floor's doors, and their tokens' bumps. */
  private readonly doors: PlayerDoorAsks;
  private readonly measures: PlayerMeasures;
  private readonly marks: MarkShare;
  /** The players' own drawings and texts on this floor. */
  private readonly drawings: PlayerDrawings;
  /** Whose drawings the GM cleared: what such a player is drawing just then goes with them. */
  private readonly cleared = new ClearedPlayers();
  /** Where the floor's players' follows, drawings and measurements are written, or wait. */
  private readonly writes: WriteLane;
  private readonly dragRulers: PlayerDragRulers;
  /** What follows the scene message: the pictures, the rules and the marks, in the order they take a scene and are sent again. */
  private readonly feeds: FeedGroup;

  constructor(store: FloorStore, ports: FloorSharePorts) {
    this.store = store;
    this.ports = ports;
    const seats = ports.seats;
    const ownerOf = ownerIn(seats, store);
    const settings = (): AtlasPlayerSettings => ports.atlas().settings;
    const cursorsShown = (): boolean => settings().showCursors;
    const playersDraw = (): boolean => settings().playersDraw === true;
    const accent = (): string | null => ports.atlas().accent;
    const { belowPictures } = ports;
    this.below = belowPictures === undefined ? null : new BelowView({ pictures: belowPictures, stored: ports.stored, randomId: () => ports.randomId(), changed: () => this.pictures.follow('below') });
    this.pictures = new FloorPictures(store, ports, {
      // Every mark on a token is told by the pictures; the GM's canvas and settings, by which marks stand at all, change with these two alone
      changed: (change) => (change === 'store' || change === 'atlas' ? this.marks.update() : this.marks.seenChanged()),
      rulers: (): RulerPaths => dragRulerPaths(store.getState(), ports.gmDragRuler?.() ?? null, new Map([...this.moves.dragWays(), ...windowDragWays(store)])),
      // A held token no player drags is held by the GM's own pointer, or by a finger on the player window, which has no cursor
      holder: (tokenId) => (cursorsShown() && !heldOnWindow(store, tokenId) ? this.moves.draggerOf(tokenId) ?? GM_MARKS : undefined),
      drawnBy: (player, above) => (playersDraw() ? this.drawings.mine(player, above) : null),
      map: () => this.mapSize,
      below: this.below === null ? undefined : { current: () => this.below?.current ?? null, models: new BelowModels(store, { lightingSource: () => ports.lightingSource(), cell: () => ports.tokenSource()?.getGridOptions()?.size ?? store.getState().grid?.size ?? 0 }) },
    });
    // The players of this floor: each sees the floor their own token stands on.
    const seated = (player: string): boolean => seats?.onlinePlayers().includes(player) === true;
    const writes = (this.writes = ports.waits.lane());
    this.drawings = new PlayerDrawings(store, {
      writes,
      send: (body, to) => ports.send(body, to),
      now: () => ports.now(),
      allowed: playersDraw,
      seated,
      map: () => this.mapSize,
      changed: () => this.pictures.follow('layers'),
      strokeEnded: (player, n, made) => this.marks.strokeEnded(player, n, made),
    });
    const draw = (): { readonly cell: number } | null => (playersDraw() ? { cell: drawCell(store.getState().grid) } : null);
    const doorsAllowed = (): boolean => settings().playersOpenDoors === true;
    this.rules = new RulesShare(store, {
      ...ports, accent, cursorsShown, doors: doorsAllowed, rollDice: () => mapRollDice(ports.dice?.() ?? null), draw, diceRow: () => sharedDiceRow(sceneDiceShelf(ports.mapLayers(), store)),
    });
    const context = moveContexts({ store, ports, tokensOf: (from) => this.pictures.of(from)?.tokens, ownerOf, map: () => this.mapSize, lit: () => this.scene?.lit === true });
    this.moves = new PlayerMoves(store, { ...ports, context, artFloors: () => this.below?.artFloors });
    this.turns = new PlayerTurns(store, { ...ports, context, gmHolds: (state) => this.moves.gmHolds(state) });
    this.follows = new PlayerFollows(store, { context, writes, now: () => ports.now(), playerToken: (id) => this.claimed(id) });
    this.doors = new PlayerDoorAsks(store, {
      allowed: doorsAllowed,
      scene: () => this.tokens.listedScene,
      listedToken: (alias) => this.tokens.listedToken(alias),
      ownerOf,
      nameOf: (player) => ports.nameOf?.(player) ?? null,
      send: (body, to) => ports.send(body, to),
      now: () => ports.now(),
      ...(ports.askDoor !== undefined && { ask: (shown: DoorAskShown) => ports.askDoor?.(shown) ?? (() => undefined) }),
      bump: (tokenId, dx, dy) => ports.bumpToken?.(tokenId, dx, dy),
    });
    this.measures = new PlayerMeasures(store, { writes, now: () => ports.now(), seated, scene: () => this.sceneId, map: () => this.mapSize });
    // An aura names its token by the id the token list gives it
    this.marks = new MarkShare({
      ...ports, accent, cursorsShown, tokenAlias: (tokenId) => this.tokens.alias(tokenId), keptBy: (measure) => this.measures.told(measure),
      gmMarks: () => ports.gmMarks?.() ?? null,
      audiences: () => this.pictures.markAudiences(),
      // A drawing under way is followed only where a request to make it would be taken.
      strokesTaken: (player, scene) => (this.drawings.refusal(player, scene) === null ? { cell: drawCell(store.getState().grid) } : null),
      fog: () => this.pictures.party.layers.committedFog(),
    }, () => this.mapSize);
    this.dragRulers = new PlayerDragRulers((drags) => ports.showPlayerDrags?.(drags));
    this.feeds = new FeedGroup(() => [this.pictures.feeds, this.rules.feed, this.marks.feed]);
  }

  /** The tokens the party sees: what players act with is looked up in its lists, which hold every token any player's picture holds. */
  get tokens(): TokenShare {
    return this.pictures.party.tokens;
  }

  /** The id of the scene players were sent last, or null while none is shared. */
  get sceneId(): string | null {
    return this.scene?.id ?? null;
  }

  /** The map's size, for the picture worked out of a floor the GM does not look at; null while it is unknown. */
  get mapBounds(): MapSize | null {
    return this.mapSize;
  }

  /** The world the floor's open parts look over, which sight on it reaches across; null while they show nothing below. */
  get openWorld(): MapSize | null {
    return this.below?.current?.view.world ?? null;
  }

  start(): void {
    void this.update(this.store.getState(), 'atlas');
  }

  stop(): void {
    this.writes.forget();
    this.below?.stop();
    void this.pictures.stop();
    this.moves.stop();
    this.doors.stop();
    this.marks.stop();
    this.dragRulers.clear();
  }

  /**
   * Something players see changed (`SceneSignal`), `scene` being the store's state: the scene and each picture
   * follow it, and the marks the pictures; players' drags and door asks follow the store, and the rules the grid,
   * the map and Atlas. The GM's sight is the picture of the floor the renderer draws alone, and changes no more
   * than what each picture shows and to whom the GM's measurements are told.
   */
  changed(change: SceneChange, scene: SceneState): void {
    const state = this.store.onFloor(scene);
    if (change === 'sight') {
      if (!this.ports.source().followsSight || !playable(state)) return;
      return this.pictures.follow(change);
    }
    void this.update(state, change);
    if (change === 'store') {
      this.moves.storeChanged(state);
      this.doors.storeChanged(state);
      this.rules.storeChanged(state);
    } else if (change === 'atlas') this.rules.feed.update();
  }

  /** The scene, its tokens and its inputs again, to one player or to all. */
  resend(to?: string): void {
    this.ports.send({ t: 'scene', scene: this.scene }, to);
    this.feeds.resend(to);
  }

  /** A player's map shows again: they are sent the marks as they are now, also where there are none, so none they held stays. */
  catchUpMarks(to: string): void {
    this.marks.catchUp(to);
  }

  /** The player whose drag holds a token on this floor (by GM token id), or undefined while none does. */
  draggerOf(tokenId: string): string | undefined {
    return this.moves.draggerOf(tokenId);
  }

  /** Who owns which token, which tokens are player tokens or who is connected changed, what players see of the map beside its tokens, or what they are asked for. */
  follow(change: Extract<PictureChange, 'owners' | 'layers' | 'asks'>): void {
    this.pictures.follow(change);
  }

  /** A player left the table or this floor: their drags end where their tokens are, and their marks go. */
  playerLeft(player: string): void {
    this.moves.playerLeft(player);
    this.doors.playerLeft(player);
    this.marks.playerLeft(player);
    this.writes.forget(player);
    this.drawings.playerLeft(player);
    this.pictures.playerLeft(player);
  }

  /** Assets players were handed may no longer be stored: the map and the art are read again, and what the store does not keep goes. */
  refreshAssets(): void {
    // The same scene, its references made again: players keep what they drew of it.
    this.keepId = this.scene?.id ?? null;
    this.key = null;
    this.pictures.follow('assets');
    this.below?.refreshAssets();
    void this.update(this.store.getState(), 'atlas');
  }

  /** Withdraws the scene: players see none until a scene is shared again. */
  withdraw(): void {
    this.key = null;
    this.publish(null, null);
  }

  /** The GM's canvas shows another floor now, or this one again: what it draws of players' marks starts afresh. */
  viewChanged(): void {
    this.marks.update();
    this.dragRulers.clear();
  }

  /**
   * A player's message on this floor: a drag, drop, cancelled drag or turn of their own token, a laser,
   * measurement or cursor, a request of their Draw tool or the drawing they are making, or a resync.
   */
  receive(from: string, message: PlayerMessage): void {
    // What a player does with tokens is read by their picture: a player who reached the floor while it read its map is placed first.
    if (message.t === 'move' || message.t === 'drag' || message.t === 'drag-cancel' || message.t === 'turn' || message.t === 'follow') this.pictures.seat(from);
    if (message.t === 'move') return this.moves.receive(from, message);
    if (message.t === 'drag') return this.moves.drag(from, message);
    if (message.t === 'drag-cancel') return this.moves.dragCancel(from, message);
    if (message.t === 'turn') return this.turns.receive(from, message);
    if (message.t === 'follow') return this.follows.receive(from, message);
    if (message.t === 'door-ask' || message.t === 'bump') return this.doors.receive(from, message);
    if (message.t === 'laser' || message.t === 'measure' || message.t === 'cursor' || message.t === 'stroke') return this.marks.receive(from, message);
    if (message.t === 'measure-keep' || message.t === 'measure-drop') return this.measures.receive(from, message);
    if (message.t === 'draw-points' || message.t === 'draw-add' || message.t === 'draw-text' || message.t === 'draw-stamp' || message.t === 'draw-change' || message.t === 'draw-remove' || message.t === 'draw-erase') {
      return this.drawings.receive(from, message);
    }
    if (message.t === 'resync') this.feeds.resync(from, message);
  }

  /** The GM id of a token by the id players know it by in the list of `scene`, while that is the scene of the last list they were sent. */
  listedToken(scene: string, alias: string): string | undefined {
    return scene === this.tokens.listedScene ? this.tokens.listedToken(alias) : undefined;
  }

  /** The readable pin `player` knows as `alias` in the scene `sceneId`, while they see it now (a player who asks is placed first); null for any other. */
  readablePin(player: string, sceneId: string, alias: string): (ListedPin & { readonly map: string }) | null {
    this.pictures.seat(player);
    return this.pictures.of(player)?.layers.readablePin(sceneId, alias) ?? null;
  }

  /** The tokens among `tokenIds` the party of this floor sees now, while it shows `mapPath`. */
  shown(mapPath: string, tokenIds: readonly string[]): ReadonlyMap<string, ShownRollToken> {
    if (this.store.getState().mapPath !== mapPath) return new Map();
    return this.ports.tokenSource()?.playerRollTokens(mapPath, tokenIds) ?? new Map();
  }

  /** The players of this floor whose picture shows `tokenId` now, while it shows `mapPath`; null for everyone at the table. */
  seers(mapPath: string, tokenId: string): string[] | null {
    return this.store.getState().mapPath === mapPath ? this.pictures.seers(mapPath, tokenId) : [];
  }

  /** Whether players know a token as a player token. */
  private claimed(tokenId: string): boolean {
    const { mapPath, objects } = this.store.getState();
    const token = objects.tokens[tokenId];
    return mapPath !== null && token !== undefined && (this.ports.seats?.claimOf(mapPath, tokenId, token) ?? null) !== null;
  }

  private async update(state: SceneState, change: SceneChange): Promise<void> {
    if (!playable(state)) return this.pictures.mapLoading();
    const cleared = this.cleared.look(state);
    // Not what a player's own request removed, and not what an undo took back.
    if (cleared.size > 0 && !this.drawings.dealing && !isHistoryTravelling(this.store)) this.marks.dropStrokes(cleared);
    const lit = isLit(state);
    const refusal = lit && this.ports.lightingSource() === null ? LIGHTING_REFUSAL : null;
    if (refusal !== null) {
      if (refusal !== this.refusal) this.ports.notice(refusal);
      this.refusal = refusal;
      if (this.key !== null || this.scene !== null) this.withdraw();
      return;
    }
    this.refusal = null;
    // The map of the floor shown, whose objects the shares send (`levelObjects`)
    const level = viewedLevelId(state);
    const background = levelBackground(state, level);
    const floor = this.ports.floor?.();
    // A map drawn another way is another world: its tokens, walls and fog moved with it in the same write.
    const placement = floorPlacement(state, level, background);
    const key = JSON.stringify([state.mapPath, level, background, lit, floor ?? null, placement]);
    if (key === this.key) {
      this.dragRulers.update(state, this.moves.dragWays());
      this.below?.follow(state, this.mapSize);
      return this.pictures.follow(change);
    }
    this.key = key;
    this.pictures.feeds.clear();
    const built = await readFloorImages((path) => this.ports.readImage(path), background, this.ports.stored);
    if (this.key !== key) return;
    if (built === null) {
      this.ports.notice(t('online.mapUnreadable'));
      this.publish(null, null);
      return;
    }
    // A map the store does not keep is not shown: the scene goes without it, its tokens on its size.
    if (built.tooLarge) this.ports.notice(t('online.assetsMapTooLarge'));
    const video = built.map === null ? null : await readFloorVideo(this.ports.stored, background, videoMimeOf);
    if (this.key !== key) return;
    // The image's own size goes with its map, so players see where the map lies before its art arrives
    const size = built.map === null ? null : parseImageSize(built.size);
    const scene: SharedScene = { id: this.keepId ?? this.ports.randomId(), map: built.map, lit, ...(floor !== undefined && { floor }), ...placement, ...(size !== null && { size }), ...(video !== null && { video: video.ref }) };
    this.keepId = null;
    this.publish(scene, built.size && floorWorldSize(state, level, built.size));
  }

  private publish(scene: SharedScene | null, size: MapSize | null): void {
    if (scene?.id !== this.scene?.id) this.writes.forget();
    this.scene = scene;
    this.mapSize = size;
    this.moves.sceneChanged();
    this.doors.stop();
    this.dragRulers.clear();
    // Marks of the scene before must not follow the new one: the live lane would let them overtake it.
    this.feeds.clear();
    this.drawings.setScene(scene?.id ?? null);
    this.cleared.reset();
    this.pictures.assign();
    this.resend();
    this.feeds.setScene(scene);
    this.below?.follow(this.store.getState(), scene === null ? null : size);
  }
}
