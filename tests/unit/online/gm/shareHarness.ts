import { DeltaReader, parseGmMessage, type DeltaOf, type GmMessage, type RollRequestAnswer } from '../../../../src/app/online/protocol/index.ts';
import type { BelowPictures } from '../../../../src/app/online/gm/below/belowPicture.ts';
import type { TokenMoves } from '../../../../src/app/online/gm/moveShare.ts';
import type { LoggedRoll, RollRequest } from '../../../../src/app/online/gm/log/TableLog.ts';
import { produce } from 'immer';
import type { NotePin, TokenEntity } from '../../../../src/app/types';
import type { TokenPerception } from '../../../../src/app/vision/tokenPerception';
import type { ObservedStore, SceneState } from '../../../../src/app/online/gm/atlasView.ts';
import type { SeatSource } from '../../../../src/app/online/gm/seatSource.ts';
import { imageMimeType, SceneShare } from '../../../../src/app/online/gm/SceneShare.ts';
import { WaitingWrites } from '../../../../src/app/online/gm/waitingWrites.ts';
import { SceneSignal } from '../../../../src/app/online/gm/sceneSignal.ts';
import type { DiceSource } from '../../../../src/app/online/gm/atlasDice.ts';
import type { AtlasPlayerSettings, LightingSource } from '../../../../src/app/online/gm/atlasLighting.ts';
import type { MapLayerSource } from '../../../../src/app/online/gm/atlasMapLayers.ts';
import type { TokenRules } from '../../../../src/app/online/gm/tokenUI.ts';
import type { RemoteDrag } from '../../../../src/app/online/marks/index.ts';
import type { GmRuler } from '../../../../src/app/online/gm/dragRulers.ts';
import type { GmMarkSource } from '../../../../src/app/online/gm/MarkShare.ts';
import { fakeTokenSource } from './fakeTokenSource.ts';
import { GENERIC_SOURCE, PLAYER_SETTINGS } from './gmLighting.ts';
import { settled } from './settled.ts';
import { isVideoMapPath } from '../../../../src/app/pixi/mosaicCanvas/video/videoMapFiles';
import type { AssetStoring } from '../../../../src/app/online/gm/assets/assetUses.ts';
import type { PictureBasis } from '../../../../src/app/online/gm/eyesSight.ts';
import { rendererShows, type GmTab } from '../../../../src/app/online/gm/floorSource.ts';
import type { MemoryPorts } from '../../../../src/app/online/gm/memory/memoryPorts.ts';
import type { ModifierStatblock } from '../../../../src/app/initiative/modifierFields';
import { fakeStoring } from './fakeStoring.ts';
import type { FogPictureFile } from '../../../../src/app/online/gm/fogPicture.ts';
import { PlayerPages } from './playerPages.ts';

export const GRID_SIZE = 70;

/** A scene state with the given changes; no tokens, a map at `maps/cave.webp`, every nameplate shown on the GM's map. */
export function sceneState(changes: Partial<SceneState> = {}): SceneState {
  return {
    mapPath: 'Scenes/Cave.atlasmap', mapLoaded: true, isMapLoading: false, background: 'maps/cave.webp', grid: null, isDragging: false, _audioDirty: false,
    lighting: { enabled: false, ambient: 1 }, heldTokens: {}, exploredMask: null, exploredEdits: 0, objects: { tokens: {}, fog: {}, pins: {}, texts: {}, drawings: {}, walls: {}, lights: {}, audios: {} },
    tokenSettings: { showNameplates: true } as SceneState['tokenSettings'],
    ...changes,
  };
}

/** A token at a place, with an image of its own. */
export function token(id: string, changes: Partial<TokenEntity> = {}): TokenEntity {
  return { id, kind: 'token', x: 100, y: 100, imagePath: `art/${id}.webp`, ...changes } as TokenEntity;
}

export interface Sent {
  readonly body: GmMessage;
  readonly to: string | undefined;
  /** The live lane's key it waited under, where it went through that lane. */
  readonly live?: string;
}

export interface ShareHarness {
  readonly share: SceneShare;
  readonly sent: Sent[];
  /** The pages of the players a test joins (none by default), each with what reached it. */
  readonly pages: PlayerPages;
  readonly notices: string[];
  /** The players' frame's perception of each token (the lighting with fog); unset sees all that are not hidden. */
  perception: TokenPerception | undefined;
  /** How the map's tokens move; null, as it starts, on a map that knows no speeds. */
  moves: TokenMoves | null;
  /** Whether the tab has a renderer. */
  rendered: boolean;
  /** The GM's renderer tells that what players see changed without a store change (their sight, a token drawn): set `perception`, `layers` or `basis` first. */
  sightChanged(): void;
  /** Atlas tells of a change beside its settings: the map's rules, a statblock, a library token, the theme. */
  atlasChanged(): void;
  /** Where the GM's lighting reads its rules, or null while it cannot be read. */
  lighting: LightingSource | null;
  /** Atlas's settings for the players' view; setting them tells the share, as Atlas's settings service does. */
  settings: AtlasPlayerSettings;
  /** The tab's dice, read when the share starts; none by default. */
  dice: DiceSource | null;
  /** The tab's grid, doors, sensed tokens and collection; none by default. */
  layers: MapLayerSource | null;
  /** The GM's renderer as the basis players' own pictures are cut from; none by default, so they are worked out on the CPU. */
  basis: PictureBasis | null;
  /** Whether the GM's renderer has drawn the level its view shows (on by default); until it has, a scene of several floors works that floor out on the CPU. */
  drawn: boolean;
  /** The GM's tab the share reads instead of the one made of the fields above (`gmTabOf` over a fake renderer); none by default. */
  gmTab: GmTab | null;
  /** The map's resource and condition definitions, or null while they cannot be read (the default). */
  rules: TokenRules | null;
  /** What the GM's own drag ruler measures; none by default. */
  gmRuler: GmRuler | null;
  /** The GM's own marks on the tab (measurements, laser, the drawing under way); none by default. */
  marks: GmMarkSource | null;
  /** The rulers of the players' drags the GM's overlay was given, in order. */
  readonly playerDrags: (readonly RemoteDrag[])[];
  /** How often what the share sent was not to wait for the next moment's messages. */
  hurries: number;
  /** Reads and draws the floors below an open one, read as the share starts; none by default. */
  belowPictures: BelowPictures | undefined;
  /** The statblock notes as initiative reads their modifier, by path; none by default. */
  readonly statblocks: Map<string, ModifierStatblock>;
  /** The rolls taken into the table's log. */
  readonly logged: LoggedRoll[];
  /** The roll buttons of the table's log, as a player may roll them; none by default. */
  requests: (from: string, answer: RollRequestAnswer) => RollRequest | null;
  /** The name a player goes by at the table; none by default. */
  nameOf: (player: string) => string | null;
  /** The character a player plays, as a token; none by default. */
  characterOf: (player: string) => TokenEntity | null;
  /** The log entry of whoever found a readable pin; nobody by default. */
  foundPin: (mapPath: string, pinId: string) => string | null;
  /** Told of the shared map's pins whenever they changed; nobody listens by default. */
  pinsChanged: (mapPath: string, pins: Readonly<Record<string, NotePin>>) => void;
  /** The level of a scene with several Atlas presents to its player view; unset is the first. Setting it tells the store's listeners. */
  presented: string | undefined;
  /** The vault's animated maps by path, whose posters are their entries in the images; none by default. */
  videos: Map<string, Uint8Array<ArrayBuffer>>;
  /** How often the store was handed a video to keep. */
  videoReads: number;
  /** The vault's pictures as the fog's look reads them, by path; none by default. */
  fogPictures: Map<string, FogPictureFile>;
  set(next: SceneState): Promise<void>;
  /** The store's state now, as the share's own writes (players' moves) leave it. */
  state(): SceneState;
  /** Moves the clock on, running the timers that fall due, and lets reads settle. */
  advance(ms: number): Promise<void>;
  settle(): Promise<void>;
}

/** A 24-digit hex id from a counter, as random ids look. */
const counterId = (count: number): string => count.toString(16).padStart(24, '0');

/**
 * A SceneShare over a fake store, renderer (`fakeTokenSource`), vault and clock; `images` are the
 * vault's image files by path; `seats` tells who plays, owns which token and may claim which (without them, a table
 * where everyone shares the party's picture: Shared vision is on, so what it sends reaches every page); `real`
 * (Atlas's own view store) replaces the fake store, and is written through its own actions, not `set`;
 * `stored` hands players assets the store keeps (by default all of them, `fakeStoring`); `memory` keeps each
 * player's own explored memory (none by default); `stamp` tells the vault's files apart from what they held before (none by default).
 */
export function shareHarness(initial: SceneState, images: ReadonlyMap<string, Uint8Array<ArrayBuffer>>, seats?: SeatSource, real?: ObservedStore, stored?: AssetStoring, memory?: MemoryPorts, stamp?: (path: string) => string | null): ShareHarness {
  let current = initial;
  const listeners: ((next: SceneState) => void)[] = [];
  const store: ObservedStore = real ?? {
    getState: () => current,
    setState: (recipe) => void harness.set(produce(current, recipe)),
    subscribe: (listener) => (listeners.push(listener), () => undefined),
  };
  const timers = new Map<number, { readonly at: number; readonly run: () => void }>();
  let now = 0;
  let timerIds = 0;
  let ids = 0;
  const settle = settled;
  const source = fakeTokenSource(() => store.getState(), () => harness.perception, () => GRID_SIZE);
  const pages = new PlayerPages();
  const sight = new Set<() => void>();
  const settingsFollowers = new Set<() => void>();
  const atlas = new Set<() => void>();
  const followed = (followers: Set<() => void>) => (listener: () => void): (() => void) => {
    followers.add(listener);
    return () => void followers.delete(listener);
  };
  let settings: AtlasPlayerSettings = { ...PLAYER_SETTINGS, sharedVision: seats === undefined };
  let presented: string | undefined;
  // The GM's tab, read from what the test gives it; the floor its view shows is read from it once it has drawn that floor.
  const tab: GmTab = {
    tokenSource: () => (harness.rendered ? source : null),
    mapLayers: () => harness.layers,
    basis: () => harness.basis,
    followsSight: true,
    gmMarks: () => harness.marks,
    gmDragRuler: () => harness.gmRuler,
    drawnPlaces: () => new Map(),
    showPlayerMarks: () => undefined,
    showPlayerDrags: (drags) => void harness.playerDrags.push(drags),
    showPlayerCursors: () => undefined,
    showPlayerStrokes: () => undefined,
    lightingSource: () => harness.lighting,
    tokenRules: () => harness.rules,
    tokenMoves: () => harness.moves,
    dice: () => harness.dice,
    bumpToken: () => undefined,
    sourceOf: (floor, cpu) => (rendererShows(store.getState(), floor, () => harness.drawn) ? tab : cpu),
  };
  const signal = new SceneSignal({ store, sight: followed(sight), settings: { read: () => settings, follow: followed(settingsFollowers) }, accent: () => null, atlas: [followed(atlas)] });
  const sent = (body: GmMessage, to: string | undefined, live?: string): void => {
    harness.sent.push({ body, to, ...(live !== undefined && { live }) });
    pages.deliver(body, to);
  };
  const clock = {
    now: () => now,
    setTimer: (run: () => void, ms: number): number => {
      timerIds += 1;
      timers.set(timerIds, { at: now + ms, run });
      return timerIds;
    },
    clearTimer: (timer: number) => void timers.delete(timer),
  };
  const harness: ShareHarness = {
    sent: [],
    pages,
    notices: [],
    perception: undefined,
    moves: null,
    rendered: true,
    sightChanged: () => sight.forEach((listener) => listener()),
    atlasChanged: () => atlas.forEach((listener) => listener()),
    lighting: GENERIC_SOURCE,
    get settings() {
      return settings;
    },
    set settings(next) {
      settings = next;
      settingsFollowers.forEach((listener) => listener());
    },
    dice: null,
    layers: null,
    basis: null,
    drawn: true,
    gmTab: null,
    rules: null,
    gmRuler: null,
    marks: null,
    playerDrags: [],
    statblocks: new Map(),
    logged: [],
    requests: () => null,
    nameOf: () => null,
    characterOf: () => null,
    foundPin: () => null,
    pinsChanged: () => undefined,
    get presented() {
      return presented;
    },
    // Atlas presenting another level of the scene tells the store's listeners, as `PresentedStore.present` does.
    set presented(next) {
      presented = next;
      for (const listener of listeners) listener(store.getState());
    },
    videos: new Map(),
    videoReads: 0,
    hurries: 0,
    belowPictures: undefined,
    fogPictures: new Map(),
    share: new SceneShare(store, signal, {
      presentedLevel: () => harness.presented,
      logRoll: (roll) => harness.logged.push(roll),
      rollRequest: (from, answer) => harness.requests(from, answer),
      nameOf: (player) => harness.nameOf(player),
      characterOf: (player) => harness.characterOf(player),
      initiativeStatblock: (path) => Promise.resolve(harness.statblocks.get(path) ?? null),
    foundPin: (mapPath, pinId) => harness.foundPin(mapPath, pinId),
      pinsChanged: (mapPath, pins) => harness.pinsChanged(mapPath, pins),
      tab: () => harness.gmTab ?? tab,
      atlas: () => signal.inputs.atlas,
      readImage: (path) => {
        const bytes = images.get(path);
        // An animated map is read as its poster, as `readVaultImage` takes it
        const mime = isVideoMapPath(path) ? 'image/png' : imageMimeType(path);
        return Promise.resolve(bytes === undefined || mime === null ? null : { bytes, mime });
      },
      readFogPicture: (path) => Promise.resolve(harness.fogPictures.get(path) ?? null),
      ...(stamp !== undefined && { pictureStamp: stamp }),
      get belowPictures() {
        return harness.belowPictures;
      },
      send: (body, to) => sent(body, to),
      sendLive: (body, key, to) => sent(body, to, key),
      hurry: () => void (harness.hurries += 1),
      notice: (text) => harness.notices.push(text),
      randomId: () => counterId((ids += 1)),
      waits: new WaitingWrites(store, clock),
      ...clock,
      seats,
      playerMemory: memory,
      stored: stored ?? fakeStoring(undefined, (path) => {
        const bytes = harness.videos.get(path);
        if (bytes !== undefined) harness.videoReads += 1;
        return bytes;
      }),
    }),
    state: () => store.getState(),
    set: async (next) => {
      current = next;
      for (const listener of listeners) listener(next);
      await settle();
    },
    advance: async (ms) => {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        now = Math.max(now, due[1].at);
        due[1].run();
        // What the timer started finishes at its time, before later timers run.
        await settle();
      }
      now = end;
      await settle();
    },
    settle,
  };
  return harness;
}

/** The scenes sent, in order. */
export const scenes = (sent: readonly Sent[]): unknown[] => sent.flatMap(({ body }) => (body.t === 'scene' ? [body.scene] : []));

/**
 * The messages of a sequenced kind players hold after each one sent of it, in order: a whole one as
 * sent, a delta as the whole message it makes (as a player's browser reads them). Only for messages
 * that went to every page: what went to single players is read from their pages (`pages.of`).
 */
export function sequenced<K extends DeltaOf>(sent: readonly Sent[], of: K): Extract<GmMessage, { t: K }>[] {
  const reader = new DeltaReader();
  return sent.flatMap(({ body, to }) => {
    if (body.t !== of && !(body.t === 'delta' && body.of === of)) return [];
    if (to !== undefined) throw new Error(`a ${of} message went to ${to} alone: read it from their page (pages.of)`);
    const read = reader.read(parseGmMessage(JSON.parse(JSON.stringify(body))) ?? body);
    if (read === null || read === 'gap' || read.t !== of) throw new Error(`a ${of} message that does not follow on`);
    return [read as Extract<GmMessage, { t: K }>];
  });
}

/** The token lists players hold, in order. */
export const tokenLists = (sent: readonly Sent[]): Extract<GmMessage, { t: 'tokens' }>[] => sequenced(sent, 'tokens');
