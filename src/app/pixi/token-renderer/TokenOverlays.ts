import { Container, Sprite, Texture } from 'pixi.js';
import type { TokenLayer } from '../../api/apiTypes';
import { tokenLooks, tokenOverlays } from '../../api/extensionPoints';
import type { TokenEntity } from '../../types';
import { loadAsset } from '../utils/assetLifecycle';
import { destroyTree } from '../utils/destroyTree';
import { setTokenArtShare } from './tokenArtwork';
import { getTokenRingOuterDiameter } from './tokenRingMetrics';
import type { TokenGroupContainer } from './types';

export const OVERLAYS_LABEL = 'tokenOverlays';
/** What other plugins draw on one token (`AtlasApi.tokens.addLook`): over its ring, and under its art. Both grey with a downed token. */
export const LOOK_LABEL = 'tokenLook';
export const LOOK_UNDER_LABEL = 'tokenLookUnder';
/** Inside a layer: the pictures sized by the art's disc, not by the ring. */
const ART_UNIT_LABEL = 'artUnit';
/** Above the art, ring and glass, below the downed skull and the hidden-token marker. */
const OVERLAYS_Z_INDEX = 4;
/** Over Atlas' ring (2), under the overlays every token wears. */
const LOOK_Z_INDEX = 2.5;
/** Under the art (0), over the token's background. */
const LOOK_UNDER_Z_INDEX = -1;
const MAX_LAYERS = 8;
const MIN_ART_SHARE = 0.3;

/** What other plugins draw on one token, checked. */
export interface ResolvedLook {
  readonly over: readonly TokenLayer[];
  readonly under: readonly TokenLayer[];
  readonly hideRing: boolean;
  /** How much of the ring's diameter framed art fills; null where no plugin said. */
  readonly artShare: number | null;
}

const NO_LOOK: ResolvedLook = Object.freeze({ over: Object.freeze([]), under: Object.freeze([]), hideRing: false, artShare: null });

/** Each token's look until a plugin's answers change: a token that changed is a new object (Immer). */
let looks = new WeakMap<object, ResolvedLook>();
tokenLooks.subscribe(() => { looks = new WeakMap(); });

function readLayer(value: unknown): TokenLayer | null {
  if (typeof value !== 'object' || value === null) return null;
  const image: unknown = Reflect.get(value, 'image');
  const span: unknown = Reflect.get(value, 'span');
  if (typeof image !== 'string' || image === '' || typeof span !== 'number' || !Number.isFinite(span) || span <= 0) return null;
  return { image, span, of: Reflect.get(value, 'of') === 'art' ? 'art' : 'ring', tint: Reflect.get(value, 'tint') === true, under: Reflect.get(value, 'under') === true };
}

function askLooks(token: Partial<TokenEntity>): ResolvedLook {
  const over: TokenLayer[] = [];
  const under: TokenLayer[] = [];
  let hideRing = false;
  let artShare: number | null = null;
  const copy: Readonly<Record<string, unknown>> = Object.freeze({ ...token });
  for (const source of tokenLooks.list()) {
    try {
      const look: unknown = source(copy);
      if (typeof look !== 'object' || look === null) continue;
      const layers: unknown = Reflect.get(look, 'layers');
      if (Array.isArray(layers)) {
        for (const each of layers.slice(0, MAX_LAYERS)) {
          const layer = readLayer(each);
          if (layer) (layer.under ? under : over).push(layer);
        }
      }
      hideRing ||= Reflect.get(look, 'hideRing') === true;
      const share: unknown = Reflect.get(look, 'artShare');
      if (typeof share === 'number' && Number.isFinite(share)) artShare = Math.min(1, Math.max(MIN_ART_SHARE, share));
    } catch (error: unknown) {
      console.error('[TokenOverlays] A plugin failed to say how a token looks:', error);
    }
  }
  return { over, under, hideRing, artShare };
}

/** Every plugin's answer for `token`; a source that throws or answers nonsense adds nothing. */
export function tokenLookOf(token: Partial<TokenEntity> | undefined): ResolvedLook {
  if (!token || tokenLooks.list().length === 0) return NO_LOOK;
  let look = looks.get(token);
  if (!look) {
    look = askLooks(token);
    looks.set(token, look);
  }
  return look;
}

/** A ring colour as a tint, white for one that is none (`SpriteFactory.createTokenRing`). */
function tintOf(ringColor: string | undefined): number {
  const parsed = Number.parseInt((ringColor || '#ffffff').replace('#', ''), 16);
  return Number.isFinite(parsed) ? parsed : 0xffffff;
}

// Loaded once per picture and shared by every token, like the ring's texture. A picture that failed stays out.
const textures = new Map<string, Texture | 'failed'>();
const loading = new Map<string, Promise<void>>();

function loadTexture(image: string): Promise<void> {
  let load = loading.get(image);
  if (load) return load;
  load = loadAsset<Texture>({ src: image, parser: 'texture', data: { autoGenerateMipmaps: true, scaleMode: 'linear' } })
    .then((texture) => { textures.set(image, texture instanceof Texture && texture !== Texture.EMPTY ? texture : 'failed'); })
    .catch((error: unknown) => {
      console.error('[TokenOverlays] Failed to load an overlay picture:', error);
      textures.set(image, 'failed');
    })
    .finally(() => loading.delete(image));
  loading.set(image, load);
  return load;
}

/**
 * The pictures other plugins draw on tokens: over every token (`AtlasApi.tokens.addOverlay`), and on single tokens
 * (`AtlasApi.tokens.addLook`). Layers of the token's group, scaled by the ring and turned with the art as the ring
 * is (`SpriteFactory.updateTokenRotation`), so they move, hide and go with their token, in the player window too.
 */
export class TokenOverlays {
  /** What each layer was built from, once every picture of it had loaded. */
  private readonly built = new WeakMap<Container, unknown>();
  /** The token each group's layers were last drawn for: a group's `tokenData` can be a change behind. */
  private readonly drawnFor = new WeakMap<Container, TokenEntity>();
  /** Pictures this renderer waits for, so it redraws once per picture, not once per token. */
  private readonly awaiting = new Set<string>();

  /** `redrawAll` must update every token and draw a frame: a picture arriving after its tokens is invisible to the render scheduler. */
  constructor(private readonly redrawAll: () => void) {}

  /** Gives `tokenGroup` the layers of what plugins draw on `token` now, and takes off those nothing draws on. */
  public update(tokenGroup: TokenGroupContainer, token: TokenEntity = tokenGroup.tokenData): void {
    this.drawnFor.set(tokenGroup, token);
    const overlays = tokenOverlays.list();
    this.sync(tokenGroup, OVERLAYS_LABEL, OVERLAYS_Z_INDEX, overlays, overlays, 0xffffff);
    this.syncLook(tokenGroup, token);
    setTokenArtShare(tokenGroup, tokenLookOf(token).artShare);
    this.refresh(tokenGroup);
  }

  /**
   * A token drawn apart from the map's own (one seen from the level above) wears its look too: `group` holds the
   * token's `art`, and its ring is `diameter` wide.
   */
  public drawLook(group: Container, token: TokenEntity, art: Container, diameter: number): void {
    this.syncLook(group, token);
    this.fit(group, art, diameter);
  }

  private syncLook(group: Container, token: TokenEntity): void {
    const look = tokenLookOf(token);
    const tint = tintOf(token.ringColor);
    this.sync(group, LOOK_LABEL, LOOK_Z_INDEX, look.over, JSON.stringify([look.over, tint]), tint);
    this.sync(group, LOOK_UNDER_LABEL, LOOK_UNDER_Z_INDEX, look.under, JSON.stringify([look.under, tint]), tint);
  }

  /** One layer of pictures, built anew when `key` is not what it was built from. */
  private sync(group: Container, label: string, zIndex: number, pictures: readonly TokenLayer[], key: unknown, tint: number): void {
    const existing = group.getChildByLabel(label);
    if (existing && this.built.get(existing) === key) return;
    if (existing) destroyTree(existing);
    if (pictures.length === 0) return;
    const layer = new Container({ label, zIndex, eventMode: 'none' });
    const artUnit = new Container({ label: ART_UNIT_LABEL });
    let complete = true;
    for (const each of pictures) {
      const texture = textures.get(each.image);
      if (texture === 'failed') continue;
      if (!texture) {
        complete = false;
        this.await(each.image);
        continue;
      }
      // Sized for a ring, or an art disc, one unit across; `fit` scales it to the token's.
      const sprite = new Sprite({ texture, anchor: 0.5, scale: each.span / texture.width });
      if (each.tint) sprite.tint = tint;
      (each.of === 'art' ? artUnit : layer).addChild(sprite);
    }
    if (artUnit.children.length > 0) layer.addChild(artUnit);
    if (complete) this.built.set(layer, key);
    group.addChild(layer);
    group.sortChildren();
  }

  private await(image: string): void {
    if (this.awaiting.has(image)) return;
    this.awaiting.add(image);
    void loadTexture(image).then(() => {
      this.awaiting.delete(image);
      this.redrawAll();
    });
  }

  /** Sizes and turns the layers again with the ring, after the ring was rebuilt, and leaves out a ring a plugin draws itself. */
  public refresh(tokenGroup: TokenGroupContainer): void {
    const ring: Container | null = tokenGroup.getChildByLabel('tokenRing');
    if (ring) ring.visible = !tokenLookOf(this.drawnFor.get(tokenGroup) ?? tokenGroup.tokenData).hideRing;
    this.fit(tokenGroup, tokenGroup.getChildByLabel('tokenSprite'), ringDiameter(tokenGroup));
  }

  private fit(group: Container, art: Container | null, diameter: number): void {
    for (const label of [OVERLAYS_LABEL, LOOK_LABEL, LOOK_UNDER_LABEL]) {
      const layer = group.getChildByLabel(label);
      if (!layer) continue;
      layer.scale.set(diameter);
      layer.rotation = art?.rotation ?? 0;
      // Framed art's sprite is as wide as its disc (`syncTokenArtwork`).
      const artUnit = layer.getChildByLabel(ART_UNIT_LABEL);
      if (artUnit && art && art.width > 0 && diameter > 0) artUnit.scale.set(art.width / diameter);
    }
  }
}

/** The looks for a view's tokens seen from the level above (`BelowTokens`); `redraw` is called when a plugin changed them or a picture arrived. */
export function belowLooks(redraw: () => void): { draw: TokenOverlays['drawLook']; hidesRing: (token: TokenEntity) => boolean; artShare: (token: TokenEntity) => number | null; destroy: () => void } {
  const overlays = new TokenOverlays(redraw);
  const stop = tokenLooks.subscribe(redraw);
  return { draw: (group, token, art, diameter) => overlays.drawLook(group, token, art, diameter), hidesRing: (token) => tokenLookOf(token).hideRing, artShare: (token) => tokenLookOf(token).artShare, destroy: stop };
}

/** The ring's outer diameter, or where it would be on a token without one. */
function ringDiameter(tokenGroup: TokenGroupContainer): number {
  const ring: Container | null = tokenGroup.getChildByLabel('tokenRing');
  return ring && ring.width > 0 ? ring.width : getTokenRingOuterDiameter(tokenGroup.tokenSize, tokenGroup.strokeWidth);
}
