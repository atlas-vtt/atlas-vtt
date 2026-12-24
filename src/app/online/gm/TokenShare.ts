import type { SharedLooks, SharedToken, SnapGrid } from '../protocol/index.ts';
import { lookSource } from '../../tokenLooks/lookSource';
import type { AssetStoring } from './assets/assetUses.ts';
import { playable, type PlayerTokenSource, type SceneStore } from './atlasView.ts';
import { Feed, type FeedPorts, type FeedScene } from './feed/Feed.ts';
import type { FeedOut } from './feed/feedOutbox.ts';
import { ListedPlaces } from './listedPlaces.ts';
import type { ListedTokens } from './mineShare.ts';
import { sharedTokenMove, type TokenMoves } from './moveShare.ts';
import type { SeatSource } from './seatSource.ts';
import { SeenTokens } from './seenTokens.ts';
import { TokenArtRefs } from './tokenArt.ts';
import type { FileStamp } from './artRefs.ts';
import { LookPictures } from './looks/lookPictures.ts';
import { LookTable } from './looks/LookTable.ts';
import { sharedTokens, snapGridOf } from './scenePicture.ts';
import { NO_TOKEN_RULES, shownBadgeNumbers, type TokenRules } from './tokenUI.ts';
import { levelObjects } from '../../levels/levelObjects';
import type { AtlasInputs } from './sceneSignal.ts';
import { movesOutOfTurn, sharedTurnTokens, type TurnShareState } from './turnShare.ts';
import { withFollowers } from '../../tokens/followers';
import { isOffMap, mapTokens, sceneTokens } from '../../tokens/offMap';
import { hiddenFromPlayers } from '../../perception/framePerception';

/** An image as read from the vault. */
export interface VaultImage {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly mime: string;
}

export interface TokenSharePorts extends FeedPorts {
  /** The shared tab's renderer as it is now, or null while it has none. */
  tokenSource(): PlayerTokenSource | null;
  /** The image at a vault path, or null when it is missing or of a type players cannot be sent. */
  readImage(path: string): Promise<VaultImage | null>;
  /** How players are handed assets the store keeps for them; without it they are handed none. */
  stored?: AssetStoring | undefined;
  /** What tells a vault file's bytes from those it held before: a look's picture that changed is sent again. Without it each is read once. */
  pictureStamp?: FileStamp | undefined;
  /** Atlas as of its last change: whether players see token names (its nameplate setting for the player view), the initiative list and so the turn. */
  atlas(): Pick<AtlasInputs, 'settings'>;
  /** The map's resource and condition definitions as the GM's token renderer reads them, or null while they cannot be read: then no bar or condition is sent. */
  tokenRules?(): TokenRules | null;
  /** How the tab's tokens move, or null while it cannot be read; without it players read a drag as its distance alone. */
  tokenMoves?(): TokenMoves | null;
  /** Which tokens are player tokens; without it every token is the GM's. */
  seats?: Pick<SeatSource, 'claimOf'> | undefined;
  /** The look-alike numbers players are shown changed (`badgeOf`): what shows them besides the token list is worked out again. */
  numbersChanged?(): void;
  /** Until when the live lane carries a held token's place, by the id players know it by (`LiveShare.carriedUntil`); without it every place goes in the list. */
  liveCarriedUntil?(alias: string): number | undefined;
  /** What was just sent must not wait for the messages of the next moment; without it it goes with them. */
  hurry?(): void;
  randomId(): string;
  /** The random ids players know tokens by, by GM id, where several shares name tokens alike (the floors of one scene); else the share's own. */
  aliases?: Map<string, string>;
}

/**
 * The shortest time between two token lists: about 15 a second, and the last change always goes out.
 * A drag's motion goes through the faster live lane (`LiveShare`), so drags do not send lists faster.
 */
export const TOKEN_INTERVAL_MS = 66;

/**
 * The tokens the players see in the shared scene, sent to all whenever they change (as deltas from
 * the last list where those are smaller), at most every `TOKEN_INTERVAL_MS` counted from the last list sent, and
 * at once where they see another token now or one no more: their page opens and closes their sight in the frame their
 * own token moves, so every moment the list waits a token stands missing in the open or lingers in the dark. Only tokens the players' frame shows are read; players know them by
 * random ids. Artwork is named by the id the asset store keeps it under; none the store does not keep.
 */
export class TokenShare {
  readonly feed: Feed;
  /** The scene of the last list players were sent, or null while none is. */
  private listedIn: string | null = null;
  /** The GM ids of the tokens in the last list, by the ids players know them by, and the other way round. */
  private listedIds = new Map<string, string>();
  private listedAliases: ReadonlyMap<string, string> = new Map();
  /** The ids players know the combatants beside the map by, by GM id, as the last list read them. */
  private besideAliases: ReadonlyMap<string, string> = new Map();
  private readonly aliases: Map<string, string>;
  private readonly art: TokenArtRefs;
  private readonly lookPictures: LookPictures;
  /** The looks of the tokens in the list, which go with it. */
  private readonly looks: LookTable;
  /** The GM's look-alike numbers of the tokens players see, as the last list read them. */
  private numbers: ReadonlyMap<string, number> = new Map();
  /** Where the last list put each token, and the dragged ones it kept there. */
  private readonly places: ListedPlaces;
  /** The tokens players saw as the last list was read. */
  private readonly seen: SeenTokens;

  /** `listed` hears of each list sent with the ids players know its tokens by, and of null when none is shared. */
  constructor(private readonly store: SceneStore, private readonly ports: TokenSharePorts, private readonly listed: (listed: ListedTokens | null) => void = () => undefined) {
    this.aliases = ports.aliases ?? new Map<string, string>();
    this.seen = new SeenTokens(() => ports.now());
    this.places = new ListedPlaces(ports, () => this.update());
    this.art = new TokenArtRefs((path) => ports.readImage(path), () => this.update(), ports.stored);
    this.lookPictures = new LookPictures((path) => ports.readImage(path), () => this.update(), ports.stored, ports.pictureStamp);
    this.looks = new LookTable(() => ports.randomId(), this.lookPictures.of);
    // The lists go whole for a new scene, a joiner or a player who asks, else as deltas.
    this.feed = new Feed(ports, { interval: TOKEN_INTERVAL_MS, paceSends: true, sequenced: ['tokens'], build: (scene, out) => this.build(scene, out), reset: () => this.reset() });
  }

  /**
   * Works the list out again; it goes out now, or once `TOKEN_INTERVAL_MS` has passed since the last. At once goes
   * a drop of a token the list kept where it was listed (the lane ends that drag now), and a list of other tokens.
   */
  update(): void {
    if (!this.feed.paced) this.feed.update();
    else if (this.places.dropped(() => this.store.getState().heldTokens) || this.othersSeen()) this.feed.updateNow();
    else this.feed.update();
  }

  /**
   * The GM's sight changed, which comes with every frame of a token gliding or a lit drag: a list of other tokens goes at once; the
   * same tokens' where none was worked out for `TOKEN_INTERVAL_MS`, else once that has passed, unless the store's next change comes first.
   */
  sightChanged(): void {
    if (this.feed.soonDue) this.update();
    else if (this.othersSeen()) this.feed.updateNow();
    else this.feed.soon(() => this.update());
  }

  /** Whether players see other tokens now than the last list of the shared scene held. */
  private othersSeen(): boolean {
    return this.listedIn !== null && this.listedIn === this.feed.scene?.id && this.seen.changed(() => this.shownIds());
  }

  /** The GM id of a token in the last list players were sent, by the id they know it by. */
  listedToken(alias: string): string | undefined {
    return this.listedIds.get(alias);
  }

  /** The id players know a token by, while it is in the last list they were sent. */
  listedAlias(tokenId: string): string | undefined {
    return this.listedAliases.get(tokenId);
  }

  /** The id players know a combatant beside the map by, where their initiative list shows it (it is not hidden). */
  besideAlias(tokenId: string): string | undefined {
    const token = sceneTokens(levelObjects(this.store.getState()))[tokenId];
    return isOffMap(token) && !hiddenFromPlayers(token) ? this.alias(tokenId) : undefined;
  }

  /** The GM id of a combatant beside the map, by the id players know it by. */
  besideToken(alias: string): string | undefined {
    return [...this.besideAliases].find(([, known]) => known === alias)?.[0];
  }

  /** The scene of the last list players were sent, or null while none is. */
  get listedScene(): string | null {
    return this.listedIn;
  }

  /** Reads every artwork again: its reference may go out another way now (without a stored id). */
  refreshArt(): void {
    this.forgetArt();
    this.update();
  }

  /** The GM ids of the tokens the players see now, or null while the scene loads or the tab has no renderer. */
  shownIds(): ReadonlySet<string> | null {
    const state = this.store.getState();
    const source = this.ports.tokenSource();
    if (!playable(state) || state.mapPath === null || source === null) return null;
    return source.seenTokenIds?.(state.mapPath) ?? new Set(source.playerRollTokens(state.mapPath).keys());
  }

  /**
   * The GM's number on a token's look-alike badge, as the last list read it, where players see the
   * token (the tokens they see and the combatants beside the map their initiative list shows), or
   * null without a badge: a token they do not see shows them none.
   */
  badgeOf(tokenId: string): number | null {
    return this.numbers.get(tokenId) ?? null;
  }

  /** The random id players know a token by. */
  alias(tokenId: string): string {
    let alias = this.aliases.get(tokenId);
    if (alias === undefined) {
      alias = this.ports.randomId();
      this.aliases.set(tokenId, alias);
    }
    return alias;
  }

  private reset(): void {
    this.listedIn = null;
    this.listedIds = new Map();
    this.listedAliases = new Map();
    this.besideAliases = new Map();
    this.places.reset();
    this.seen.reset();
    this.numbers = new Map();
    this.forgetArt();
    this.listed(null);
  }

  private forgetArt(): void {
    this.art.clear();
    this.lookPictures.clear();
    this.looks.clear();
  }

  private build(scene: FeedScene, out: FeedOut): void {
    const built = this.read();
    if (built === null) return;
    const { tokens, looks, cell, snap, aliases, beside, seenChanged } = built;
    const wasListedIn = this.listedIn;
    // A combatant put beside the map, or hidden or shown there, changes which tokens are a player's while the list stays as it was
    const besideChanged = beside.size !== this.besideAliases.size || [...beside].some(([id, alias]) => this.besideAliases.get(id) !== alias);
    this.besideAliases = beside;
    if (out.sequenced('tokens', { tokens, cell, snap, ...looks })) {
      this.listedIn = scene.id;
      this.listedIds = new Map([...aliases].map(([id, alias]) => [alias, id]));
      this.listedAliases = aliases;
      this.places.sent(tokens);
      if (wasListedIn === scene.id && seenChanged) this.ports.hurry?.();
    } else if (!besideChanged || this.listedIn !== scene.id) return;
    this.listed({ scene: scene.id, aliases: this.listedAliases, beside });
  }

  /**
   * The list now with the players' ids of its tokens by GM id, or null while the scene loads or the
   * tab has no renderer.
   */
  private read(): { readonly tokens: SharedToken[]; readonly looks: SharedLooks; readonly cell: number; readonly snap: SnapGrid | null; readonly aliases: Map<string, string>; readonly beside: Map<string, string>; readonly seenChanged: boolean } | null {
    const state = this.store.getState();
    const source = this.ports.tokenSource();
    if (!playable(state) || state.mapPath === null || source === null) return null;
    const gridSize = source.getGridOptions()?.size ?? state.grid?.size;
    if (gridSize === undefined || !(gridSize > 0)) return null;
    if (this.lookPictures.stale()) this.looks.clear();
    const gmIds = new Map<string, string>();
    const { mapPath } = state;
    const seats = this.ports.seats;
    const shown = source.playerRollTokens(state.mapPath);
    const seenChanged = this.seen.listed(shown.keys());
    // The GM's numbers, as Atlas's player window shows them: on the tokens they see, and the combatants beside the map their list shows unless hidden
    const scene = sceneTokens(levelObjects(state));
    const inView = (id: string): boolean => (isOffMap(scene[id]) ? !hiddenFromPlayers(scene[id]) : shown.has(id));
    const numbers = shownBadgeNumbers(scene, inView, state.tokenSettings?.showInstanceBadges ?? true);
    const changed = numbers.size !== this.numbers.size || [...numbers].some(([id, number]) => this.numbers.get(id) !== number);
    this.numbers = numbers;
    if (changed) this.ports.numbersChanged?.();
    // The store holds the fight too: the scene's type names only what every share reads
    const rules = this.ports.tokenRules?.() ?? NO_TOKEN_RULES;
    const turnState: TurnShareState = state;
    const { settings } = this.ports.atlas();
    const turn = sharedTurnTokens(turnState, settings.showInitiative === true, rules.resources);
    // The GM decides which tokens wait for their turn: the page never works it out itself
    const moveRules = { movesOnTurn: settings.movesOnTurn === true, definitions: rules.resources };
    const held = new Set([...shown.keys()].filter((id) => movesOutOfTurn(turnState, moveRules, id)));
    const moves = this.ports.tokenMoves?.() ?? null;
    const everyToken = mapTokens(levelObjects(state));
    // A speed is known once its statblock is read: asked for here, sent with a later list. Followers out of the players' sight are limited too
    moves?.prepare(withFollowers(everyToken, shown.keys()), settings.limitMoves === true);
    const tokens = sharedTokens({
      tokens: everyToken,
      everyLevel: mapTokens(state.objects),
      shown,
      gridSize,
      showNames: settings.showNames,
      mapShowsNameplates: state.tokenSettings?.showNameplates ?? false,
      claimOf: (id, token) => seats?.claimOf(mapPath, id, token) ?? null,
      rules,
      badge: (id) => numbers.get(id) ?? null,
      turn,
      held,
      move: (token) => sharedTokenMove(turnState, moves, token, settings.limitMoves === true),
      art: (path) => this.art.art(path),
      video: (path) => this.art.video(path),
      look: (token) => {
        const shown = lookSource.shownLook(token);
        return { shown, name: this.looks.nameOf(shown) };
      },
      alias: (id) => {
        const alias = this.alias(id);
        gmIds.set(alias, id);
        return alias;
      },
    });
    const aliases = new Map(tokens.flatMap((token): [string, string][] => {
      const id = gmIds.get(token.id);
      return id === undefined ? [] : [[id, token.id]];
    }));
    const beside = new Map(Object.keys(scene).flatMap((id): [string, string][] => {
      const alias = this.besideAlias(id);
      return alias === undefined ? [] : [[id, alias]];
    }));
    const worn = this.looks.share(this.places.keep(tokens, state.heldTokens, (alias) => this.listedIds.get(alias)));
    return { tokens: worn.tokens, looks: worn.table, cell: gridSize, snap: snapGridOf(state.grid), aliases, beside, seenChanged };
  }
}
