import type { SharedBelowToken, SharedBelowView } from '../../protocol/index.ts';
import type { PartyLighting } from '../../../perception/playersPerception';
import type { TokenEntity } from '../../../types';
import { PLAYER_SIGHT_POLICY, type SightPolicy } from '../../../vision/tokenSightPolicy';
import type { AssetStoring } from '../assets/assetUses.ts';
import { isLit, type LightingSource } from '../atlasLighting.ts';
import { playable, type SceneState, type SceneStore } from '../atlasView.ts';
import { Feed, type FeedPorts, type FeedScene } from '../feed/Feed.ts';
import type { FeedOut } from '../feed/feedOutbox.ts';
import { lookColourOf, ringColour } from '../scenePicture.ts';
import { SharedFogLog } from '../sharedFogLog.ts';
import { TokenArtRefs } from '../tokenArt.ts';
import type { FileStamp } from '../artRefs.ts';
import { lookSource } from '../../../tokenLooks/lookSource';
import { LookPictures } from '../looks/lookPictures.ts';
import { LookTable } from '../looks/LookTable.ts';
import type { VaultImage } from '../TokenShare.ts';
import type { FloorsBelow } from './BelowView.ts';
import { BelowSight, type LookingFrom } from './BelowSight.ts';
import type { BelowModels } from './BelowModels.ts';

export interface BelowSharePorts extends FeedPorts {
  /** What the floor's open parts show, the same for everyone on it. */
  below(): FloorsBelow | null;
  /** The floors below as they are lit, worked out once for every picture of this floor. */
  readonly models: BelowModels;
  /** What these eyes see of their own floor; null while it cannot be told, or hides nothing. */
  seen(): PartyLighting | null;
  /** Whether a roof nobody reads covers the floor these eyes stand on. */
  roofed(): boolean;
  /** Whose characters see for these eyes on the floor `state` shows; unset, the whole party's. */
  policyOn?(state: SceneState): SightPolicy;
  lightingSource(): LightingSource | null;
  readImage(path: string): Promise<VaultImage | null>;
  readonly stored?: AssetStoring | undefined;
  /** What tells a vault file's bytes from those it held before: a look's picture that changed is sent again. */
  readonly pictureStamp?: FileStamp | undefined;
  /** The random id players know a token by, on every floor the same. */
  tokenAlias(tokenId: string): string;
  /** What was just sent must not wait for the messages of the next moment. */
  hurry?(): void;
  randomId(): string;
}

/** The shortest time between two looks at what lies below: as for the lights and tokens of the players' own floor. */
export const BELOW_INTERVAL_MS = 66;

/**
 * What the players of one picture see of the floors below theirs: the view its floor's openings give everyone, then
 * for each floor below its ground and what they see of its lights and tokens (`BelowSight`). Nothing is sent for a
 * floor that shows none of them. Ground and sight are said of the view sent last: another view, or none, takes them with
 * it, on the page and here, where nobody who comes later is sent them again.
 */
export class BelowShare {
  readonly feed: Feed;
  private readonly art: TokenArtRefs;
  private readonly lookPictures: LookPictures;
  /** The looks of the tokens players see below, which go with them. */
  private readonly lookTable: LookTable;
  private readonly aliases = new Map<string, string>();
  private sights: { readonly of: FloorsBelow; readonly each: readonly BelowSight[] } | null = null;

  constructor(private readonly store: SceneStore, private readonly ports: BelowSharePorts) {
    this.art = new TokenArtRefs((path) => ports.readImage(path), () => this.feed.update(), ports.stored);
    this.lookPictures = new LookPictures((path) => ports.readImage(path), () => this.feed.update(), ports.stored, ports.pictureStamp);
    this.lookTable = new LookTable(() => ports.randomId(), this.lookPictures.of);
    this.feed = new Feed(ports, { interval: BELOW_INTERVAL_MS, build: (scene, out) => this.build(scene, out), reset: () => this.reset() });
  }

  refreshAssets(): void {
    this.forgetArt();
    this.feed.update();
  }

  /** The openings or what they show are others: that goes out at once, since players see through an opening the GM closed until they are told. */
  viewChanged(): void {
    this.feed.updateNow();
    this.ports.hurry?.();
  }

  private reset(): void {
    this.forgetArt();
    this.sights = null;
  }

  private forgetArt(): void {
    this.art.clear();
    this.lookPictures.clear();
    this.lookTable.clear();
  }

  private build(scene: FeedScene, out: FeedOut): void {
    const state = this.store.getState();
    if (!playable(state)) return;
    const below = this.ports.below();
    if (below === null) {
      if (out.has('below')) this.show(scene, out, null);
      return;
    }
    const source = this.ports.lightingSource();
    const lit = isLit(state);
    const from: LookingFrom = { state, seen: lit ? this.ports.seen() : null, lit, roofed: this.ports.roofed() };
    const told = below.floors.map((floor, at) => {
      const model = this.ports.models.of(floor);
      const on = model.state();
      return this.sightOf(below, at).read(floor, model.sight, on, from, source, this.ports.policyOn?.(on) ?? PLAYER_SIGHT_POLICY);
    });
    // The lighting cannot tell for now: players keep what they were last told, as on their own floor.
    if (told.some((floor) => floor === null)) return;
    const floors = told as NonNullable<(typeof told)[number]>[];
    this.show(scene, out, below.view);
    out.send({ t: 'below-ground', scene: scene.id, floors: floors.map(({ ground }) => ground) });
    if (this.lookPictures.stale()) this.lookTable.clear();
    const sights = floors.map(({ floor, seen }) => ({ ...floor, seen: seen.map((token) => this.looks(token)) }));
    const { table, wear } = this.lookTable.tableOf(sights.flatMap(({ seen }) => seen));
    out.send({ t: 'below-sight', scene: scene.id, floors: sights.map((sight) => ({ ...sight, seen: sight.seen.map(wear) })), ...table });
  }

  /** Tells the view, or that there is none. */
  private show(scene: FeedScene, out: FeedOut, view: SharedBelowView | null): void {
    if (out.send({ t: 'below', scene: scene.id, view })) out.forget('below-ground', 'below-sight');
  }

  /** A token players see below as the page draws it: its art, Atlas's ring or none in its colour for an older page, and the look it wears. */
  private looks(token: TokenEntity): SharedBelowToken {
    const path = token.imagePath ?? '';
    const shown = lookSource.shownLook(token);
    const look = this.lookTable.nameOf(shown);
    return {
      id: this.ports.tokenAlias(token.id), art: path === '' ? null : this.art.art(path),
      ring: shown.ring === null ? null : ringColour(shown.colour ?? token.ringColor), ...(look !== undefined && { look, ...lookColourOf(shown) }),
    };
  }

  /** The sight of floor `at` of `of`, kept while the floors below stay. */
  private sightOf(of: FloorsBelow, at: number): BelowSight {
    if (this.sights?.of !== of) {
      const aliases = { token: (id: string) => this.ports.tokenAlias(id), light: (key: string) => this.alias(key), fog: (key: string) => this.alias(`fog:${key}`) };
      this.sights = { of, each: of.floors.map(() => new BelowSight(aliases, new SharedFogLog())) };
    }
    return this.sights.each[at]!;
  }

  private alias(key: string): string {
    let alias = this.aliases.get(key);
    if (alias === undefined) this.aliases.set(key, (alias = this.ports.randomId()));
    return alias;
  }
}
