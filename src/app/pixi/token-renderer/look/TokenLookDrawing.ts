import { Container, Texture } from 'pixi.js';
import { IRON_RING_ID, shownBuiltInRing } from '../../../tokenLooks/builtInRings';
import { layOutLook, type LaidPart, type LookBox, type LookClip, type LookLayout } from '../../../tokenLooks/lookLayout';
import { lookSource } from '../../../tokenLooks/lookSource';
import { tokenRingTint, UNTINTED_RING } from '../../../tokenLooks/ringTint';
import type { PictureRef, ShownLook, ShownRing } from '../../../tokenLooks/shownLook';
import { destroyTree } from '../../utils/destroyTree';
import { getTokenRingOuterDiameter } from '../tokenRingMetrics';
import { discGeometry } from './clipGeometry';
import { boxKey, holdComposed, type ComposedHold, type Composition, type Placed } from './composedPictures';
import { cutPart, cutsLive } from './cutMesh';
import { holdLoadedPicture, holdPicture, type PictureHold } from './lookPictures';
import { depthOfLook } from './depth/depthOfLook';
import { ringReliefOf } from './depth/ringRelief';
import { drawsFlat, hasShadowsOver, shadowsOff, watchFlatShadows } from './depth/sceneLights';
import { backgroundFill, overFill, ringFill, type PartInputs } from './partFills';
import { ArtMotion, movesOnItsOwn } from './ArtMotion';
import { LookMotion } from './LookMotion';
import { ART_PART_LABEL, LOOK_BEHIND_LABEL, LOOK_FRONT_LABEL, destroyPart, meshPart, scaledBox, slicePart, spritePart, standInRing, turnPart, type DrawnPart, RING_PART_LABEL } from './lookParts';

/** What a token's look is drawn from. */
export interface LookDraw {
  readonly look: ShownLook;
  /** The footprint (`tokenSizing.ts`): the art disc's diameter and the inset its ring covers, in world pixels. */
  readonly diameter: number;
  readonly inset: number;
  /** The scene's ring size (`tokenSettings.tokenRingSize`), which grows the ring alone. */
  readonly ringScale: number;
  /** The colour the ring and tinted effects take, `#rrggbb`; null for none. */
  readonly colour: string | null;
  /** The token's own art; null draws none, only what lies around it. */
  readonly art: Texture | null;
  /** The token's turn, in radians. */
  readonly rotation: number;
}

const OWN_ART = Object.freeze({ picture: null, scale: 1, x: 0, y: 0 });

/**
 * One token's look on the canvas, as `layOutLook` lays it out (one with depth as one mesh, `depthOfLook`): effects behind, background, art cut by its clip, ring,
 * the art over the ring, effects in front. Its parts are plain sprites and meshes, batched with every other token's;
 * a cut that is no circle is a picture composed once and shared. It holds the pictures it shows and lets go of them
 * when it draws others or is destroyed. A picture that has not arrived is drawn as what it stands for until it does:
 * an own ring as the ring shown before or the default ring, whole art as the token's own.
 */
export class TokenLookDrawing {
  readonly behind = new Container({ label: LOOK_BEHIND_LABEL, zIndex: 0, eventMode: 'none', interactiveChildren: false });
  readonly front = new Container({ label: LOOK_FRONT_LABEL, zIndex: 2, eventMode: 'none', interactiveChildren: false });
  private pictures = new Map<string, PictureHold>();
  private composed = new Map<string, ComposedHold>();
  /** The holds this drawing waits on, each once: a hold taken again on a picture still loading is a wait of its own. */
  private readonly awaited = new Set<PictureHold>();
  private parts: DrawnPart[] = [];
  private last: LookDraw | null = null;
  private shownRing: ShownRing | null = null;
  private drawnLayout: LookLayout | null = null;
  private drawnFlat = false;
  /** Whether the art or the ring as last drawn needs live outline sampling (moving or unreadable pixels). */
  private moves = false;
  private waitsForForm = false;
  private destroyed = false;
  private readonly artMotion = new ArtMotion(() => this.again());
  private composedArt: Texture | null = null;
  private readonly flatWatch = watchFlatShadows(this.behind, () => { if (!this.destroyed && this.last?.look.depth && drawsFlat(this.behind, this.moves) !== this.drawnFlat) this.again(); });
  /** What of its look moves: a view that plays it hands in its player and says whether the token is seen. */
  readonly motion = new LookMotion(() => this.again());

  /** `onRedrawn` hears when a picture arrived and the look was drawn again by itself. */
  constructor(private readonly onRedrawn: () => void) {
    // Destroyed with its token's group, it lets go of its pictures, whoever destroyed the group.
    this.behind.once('destroyed', () => this.destroy());
  }

  /** The ring's outer diameter on the footprint, which selection, marks and overlays go by; null where it wears none. */
  get footprintRing(): number | null {
    const last = this.last;
    return last?.look.ring ? getTokenRingOuterDiameter(last.diameter, last.inset) * last.ringScale : null;
  }

  /** The disc the art is cut to, where it is one, flat, and no art comes over the ring: glass lies over it, and would end at a line there. */
  get artDisc(): number | null {
    const art = (this.last?.look.depth && !this.drawnFlat) || (this.last?.look.over && this.last.look.ring) ? undefined : this.drawnLayout?.parts.find((part) => part.part === 'art');
    return art?.part === 'art' && art.clip && 'radius' in art.clip ? art.clip.radius * 2 : null;
  }

  /** The look as last drawn. */
  get drawn(): LookDraw | null {
    return this.last;
  }

  draw(input: LookDraw): void {
    if (this.destroyed) return;
    this.last = input;
    const oldPictures = this.pictures;
    const oldComposed = this.composed;
    this.pictures = new Map();
    this.composed = new Map();
    this.motion.begin();
    const take = (url: string | null, load: boolean): PictureHold | null => {
      if (url === null) return null;
      const held = this.pictures.get(url) ?? oldPictures.get(url) ?? (load ? holdPicture(url) : holdLoadedPicture(url));
      if (!held) return null;
      this.pictures.set(url, held);
      if (!held.texture && !held.failed) this.await(url, held);
      return held;
    };
    try {
      this.build(input, (picture) => take(lookSource.pictureUrl(picture), true), (picture) => {
        const held = take(lookSource.pictureUrl(picture), false);
        return held?.texture ? held : null;
      }, (url) => take(url, true));
      this.artMotion.watch(this.composedArt);
    } finally {
      for (const [url, held] of oldPictures) if (this.pictures.get(url) !== held) held.release();
      for (const [key, held] of oldComposed) if (this.composed.get(key) !== held) held.release();
      this.motion.drawn();
    }
  }

  /** Turns every part with the token, never the layers: what lies over the token (its glass, its UI) stays upright. */
  turn(rotation: number): void {
    if (this.last) this.last = { ...this.last, rotation };
    for (const part of this.parts) turnPart(part, rotation);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.flatWatch.stop();
    this.artMotion.watch(null);
    this.clear();
    this.motion.destroy();
    for (const held of [...this.pictures.values(), ...this.composed.values()]) held.release();
    this.pictures.clear();
    this.composed.clear();
    destroyTree(this.behind);
    destroyTree(this.front);
  }

  private await(url: string, held: PictureHold): void {
    if (this.awaited.has(held)) return;
    this.awaited.add(held);
    void held.settled.then(() => {
      this.awaited.delete(held);
      if (this.pictures.get(url) === held) this.again();
    });
  }

  /** A ring's form arrived, which the look as drawn last may not want any more. */
  private readonly formed = (): void => { if (this.waitsForForm) this.again(); };

  /** Draws the look again by itself: a picture of it arrived. */
  private readonly again = (): void => {
    if (this.destroyed || !this.last) return;
    this.draw(this.last);
    this.onRedrawn();
  };

  /** The ring drawn for `wanted`: its own once its picture is there, else the one shown before, the default ring, iron. */
  private ringFor(wanted: ShownRing, hold: Hold, holdLoaded: Hold, reliefOf: PartInputs['reliefOf']): { ring: ShownRing; picture: PictureHold | null } {
    const own = hold(wanted.picture);
    // Drawn with depth another ring gives way to it once its form is here too, or the light on it would turn when that arrives.
    // A ring whose form is read from its picture is shown flat until then: that takes its turn after many others.
    if (own?.texture && (reliefOf(wanted, own) !== undefined || !wanted.builtIn || this.shownRing === wanted)) return { ring: wanted, picture: own };
    for (const ring of [this.shownRing, lookSource.defaultRing(), shownBuiltInRing(IRON_RING_ID)]) {
      const loaded = ring && ring !== wanted ? holdLoaded(ring.picture) : null;
      if (ring && loaded) return { ring, picture: loaded };
    }
    return { ring: wanted, picture: own?.texture ? own : null };
  }

  private build(input: LookDraw, hold: Hold, holdLoaded: Hold, holdOwn: (url: string) => PictureHold | null): void {
    let look = input.look;
    const wholeArt = look.art.picture ? hold(look.art.picture)?.texture ?? null : null;
    if (look.art.picture && !wholeArt) look = { ...look, art: OWN_ART };
    const art = wholeArt ?? input.art;
    this.moves = (look.ring?.animation ?? null) !== null || (art !== null && movesOnItsOwn(art));
    const flat = (this.drawnFlat = look.depth && drawsFlat(this.behind, this.moves));
    const useDepth = look.depth && !flat;
    const reliefOf: PartInputs['reliefOf'] = (ring, picture) => {
      // Start loading/reading the ring's relief while shaders link in the background so flipping to 3D can pace smoothly.
      const relief = look.depth && !shadowsOff(this.behind) ? ringReliefOf(ring, picture, holdOwn, this.formed) : null;
      if (!useDepth) return null;
      this.waitsForForm = relief === undefined;
      return relief;
    };
    this.waitsForForm = false;
    let ringPicture: PictureHold | null = null;
    if (look.ring) {
      const chosen = this.ringFor(look.ring, hold, holdLoaded, reliefOf);
      ringPicture = chosen.picture;
      if (chosen.ring !== look.ring) look = { ...look, ring: chosen.ring };
      if (ringPicture) this.shownRing = chosen.ring;
    }
    const shape = look.ring?.shape ? hold(look.ring.shape)?.texture ?? null : null;
    if (look.ring?.shape && !shape) look = { ...look, ring: { ...look.ring, shape: null } };
    const artKey = art ? `art:${art.source.uid}` : '';
    const layout = layOutLook(look, { diameter: input.diameter, inset: input.inset }, { width: art?.width ?? 1, height: art?.height ?? 1 });
    const tint = look.ring?.recolours === false ? UNTINTED_RING : tokenRingTint(input.colour);
    const colourTint = tokenRingTint(input.colour);

    this.clear();
    this.composedArt = null;
    this.flatWatch.sync(look.depth && !hasShadowsOver(this.behind));
    const at: PartInputs = {
      look, art, artKey, shape, ringPicture, ringScale: input.ringScale, tint, colourTint, motion: this.motion, hold, reliefOf,
      compose: (composition) => this.compose(composition).texture,
    };
    const depth = useDepth ? depthOfLook(layout, at, art !== null && movesOnItsOwn(art), () => {
      this.moves = true;
      this.drawnFlat = true;
    }) : null;
    if (depth && art) this.composedArt = art;
    for (const laid of layout.parts) {
      // One mesh is all of them, where the art lies in the order.
      const part = depth && laid.part !== 'effect' ? (laid.part === 'art' ? depth : null) : this.partOf(laid, at, input.diameter);
      if (!part) continue;
      turnPart(part, input.rotation);
      this.parts.push(part);
      (laid.part === 'effect' && look.effects[laid.index]?.at === 'front') || laid.part === 'ring' || laid.part === 'over'
        ? this.front.addChild(part.view)
        : this.behind.addChild(part.view);
    }
    this.drawnLayout = layout;
  }

  private partOf(laid: LaidPart, at: PartInputs, diameter: number): DrawnPart | null {
    const { look, art, artKey, shape, tint, colourTint, hold } = at;
    switch (laid.part) {
      case 'effect': {
        const effect = look.effects[laid.index];
        const picture = effect && (this.motion.picture(effect.animation) ?? hold(effect.picture)?.texture);
        return picture ? spritePart(picture, laid.box, 'tokenEffect', effect.tinted ? colourTint : undefined) : null;
      }
      case 'background': {
        const fill = backgroundFill(at, laid.box);
        if (!fill) return null;
        return this.clipped({ texture: fill.texture, box: laid.box }, laid.clip, shape, 'tokenBackground', `background:${fill.texture.source.uid}`, fill.tint);
      }
      case 'art': {
        if (!art) return null;
        const cutter = laid.clip && 'box' in laid.clip && shape ? { texture: shape, box: laid.clip.box } : null;
        return cutter ? this.cutArt({ texture: art, box: laid.box }, cutter, ART_PART_LABEL, artKey) : this.clipped({ texture: art, box: laid.box }, laid.clip, shape, ART_PART_LABEL, artKey);
      }
      case 'ring': {
        const box = scaledBox(laid.box, at.ringScale);
        const texture = ringFill(at);
        if (!texture) return standInRing(diameter, box, tint);
        return spritePart(texture, box, RING_PART_LABEL, tint);
      }
      case 'over': {
        if (!art) return null;
        if (laid.cut !== 'mask' && !laid.cut.arc.erasures?.length) return slicePart(art, laid.cut, laid.box, 'tokenArtOver');
        const mask = overFill(at, laid.cut, laid.box);
        return mask ? this.cutArt({ texture: art, box: laid.box }, { texture: mask, box: laid.box }, 'tokenArtOver', `over|${artKey}`) : null;
      }
    }
  }

  /**
   * The art kept where `cutter` is opaque (a ring's shape, a painted mask): a picture composed once and shared while it
   * stands still, cut as it is drawn once it moves (`moving`), so all of it moves together with what lies around it.
   */
  private cutArt(picture: Placed, cutter: Placed, label: string, key: string): DrawnPart {
    if (movesOnItsOwn(picture.texture) && cutsLive(picture, cutter)) return cutPart(picture, cutter, label);
    this.composedArt = picture.texture;
    return this.composedPart({ key: `${key}|${cutter.texture.source.uid}|${boxKey(picture.box, cutter.box)}`, frame: cutter.box, picture, cutter }, cutter.box, label);
  }

  /** `picture` cut by `clip`: a disc is a mesh of the circle, a ring's shape a picture composed once per pair, no clip the picture whole. */
  private clipped(picture: Placed, clip: LookClip, shape: Texture | null, label: string, key: string, tint?: number): DrawnPart {
    if (clip && 'radius' in clip) return meshPart(picture.texture, discGeometry(clip.radius, picture.box), label, tint);
    if (clip && shape) {
      return this.composedPart({ key: `shape|${key}|${shape.source.uid}|${boxKey(picture.box, clip.box)}`, frame: clip.box, picture, cutter: { texture: shape, box: clip.box } }, clip.box, label, tint);
    }
    return spritePart(picture.texture, picture.box, label, tint);
  }

  private composedPart(composition: Composition, box: LookBox, label: string, tint?: number): DrawnPart {
    return spritePart(this.compose(composition).texture, box, label, tint);
  }

  private compose(composition: Composition): ComposedHold {
    const held = this.composed.get(composition.key) ?? holdComposed(composition);
    this.composed.set(composition.key, held);
    return held;
  }

  private clear(): void {
    for (const part of this.parts) destroyPart(part);
    this.parts = [];
  }
}

type Hold = (picture: PictureRef) => PictureHold | null;
