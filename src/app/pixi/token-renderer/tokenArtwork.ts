import { Sprite, type Container, type Texture } from 'pixi.js';
import { lookSource } from '../../tokenLooks/lookSource';
import { isHexColor } from '../../utils/hexColor';
import { TokenLookDrawing } from './look/TokenLookDrawing';
import { RING_PART_LABEL } from './look/lookParts';
import type { MovingPictures } from './look/movingPictures';
import { tokenArtBox } from './tokenRingMetrics';
import type { TokenGroupContainer } from './types';

interface Drawn {
  readonly drawing: TokenLookDrawing;
  /** The scene's ring size the ring was last drawn at. */
  ringScale: number;
  /** The ring colour given at drawing, over the look's; white or none leaves the look's. */
  colour: string | null;
  /** Hears the look drawn again by itself, once a picture of it arrived. */
  onRedrawn: (() => void) | undefined;
}

const drawn = new WeakMap<Container, Drawn>();

const WHITE = '#ffffff';
const colourOf = (value: string | null): string | null => (isHexColor(value) && value.toLowerCase() !== WHITE ? value : null);

function drawingOf(container: TokenGroupContainer): Drawn {
  let entry = drawn.get(container);
  if (!entry || entry.drawing.behind.destroyed) {
    const made: Drawn = { drawing: new TokenLookDrawing(() => {
      fitGlass(container, made.drawing);
      made.onRedrawn?.();
    }), ringScale: 1, colour: null, onRedrawn: undefined };
    container.addChild(made.drawing.behind, made.drawing.front);
    drawn.set(container, made);
    entry = made;
  }
  return entry;
}

/** The glass lies over art cut to a disc, as large as the disc; art cut otherwise or not at all has none. */
function fitGlass(container: Container, drawing: TokenLookDrawing): void {
  const glass = container.getChildByLabel('glassOverlay');
  if (!glass) return;
  const disc = drawing.artDisc;
  glass.visible = disc !== null;
  if (disc !== null) glass.width = glass.height = disc;
}

/**
 * Draws the token's look (`lookSource`) at `size` across its footprint: its ring, colour, background, art and effects.
 * The art sprite (`tokenSprite`) holds the token's own art, its turn and its size on the footprint, which selection,
 * marks and badges read; what shows is drawn by the look.
 */
export function syncTokenArtwork(container: TokenGroupContainer, size: number): void {
  const entry = drawingOf(container);
  const sprite = container.getChildByLabel('tokenSprite');
  const holder = sprite instanceof Sprite ? sprite : null;
  const look = lookSource.shownLook(container.tokenData ?? {});
  const inset = container.strokeWidth;
  if (holder) {
    const box = tokenArtBox(size, inset, look.ring !== null, holder.texture.width, holder.texture.height);
    holder.width = box.width;
    holder.height = box.height;
    holder.visible = false;
  }
  entry.drawing.draw({
    look,
    diameter: size,
    inset,
    ringScale: entry.ringScale,
    colour: colourOf(entry.colour) ?? look.colour,
    art: holder?.texture ?? null,
    rotation: holder?.rotation ?? entry.drawing.drawn?.rotation ?? 0,
  });
  fitGlass(container, entry.drawing);
}

/** Draws the token's look again with its ring at `ringScale` and in `colour` (white or none: the look's own). */
export function drawTokenRing(container: TokenGroupContainer, size: number, ringScale: number, colour: string | null): Container | null {
  const entry = drawingOf(container);
  entry.ringScale = ringScale;
  entry.colour = colour;
  syncTokenArtwork(container, size);
  return entry.drawing.front.getChildByLabel(RING_PART_LABEL);
}

/** Turns what the look draws with the token. */
export function turnTokenLook(container: Container, rotation: number): void {
  drawn.get(container)?.drawing.turn(rotation);
}

/** Calls `listener` whenever the token's look was drawn again by itself, a picture of it having arrived. */
export function onTokenLookRedrawn(container: TokenGroupContainer, listener: (() => void) | undefined): void {
  drawingOf(container).onRedrawn = listener;
}

/**
 * The ring's outer diameter on the token's footprint, which selection, the turn marker and overlays go by whatever the
 * ring's span; null where the token wears none, undefined for a group no look was drawn on.
 */
export function footprintRingOf(container: Container): number | null | undefined {
  return drawn.get(container)?.drawing.footprintRing;
}

/** Has the token's ring and effects that move play by `player` from its next drawing on. */
export function playTokenLook(container: TokenGroupContainer, player: MovingPictures): void {
  drawingOf(container).drawing.motion.play(player);
}

/** Tells the token's moving ring and effects whether the token is in view. */
export function setTokenLookSeen(container: Container, seen: boolean): void {
  drawn.get(container)?.drawing.motion.setSeen(seen);
}

/** Lets go of the pictures the token's look holds. */
export function releaseTokenLook(container: Container): void {
  drawn.get(container)?.drawing.destroy();
  drawn.delete(container);
}

/** Puts `texture`, the art the token holds, on its art sprite, and draws its look with it. */
export function wearTokenArt(container: TokenGroupContainer, texture: Texture): void {
  const sprite = container.getChildByLabel('tokenSprite');
  if (sprite instanceof Sprite) sprite.texture = texture;
  fitTokenArtwork(container);
}

/** Fits the artwork to the token again after its texture changed. */
export function fitTokenArtwork(container: TokenGroupContainer): void {
  const size = container.tokenSize;
  if (Number.isFinite(size) && size > 0) syncTokenArtwork(container, size);
}

/** The art the token holds, uncut; null for a token without a sprite. */
export function tokenArtTexture(container: Container | null): Texture | null {
  const sprite = container?.getChildByLabel('tokenSprite');
  return sprite instanceof Sprite && !sprite.texture.destroyed ? sprite.texture : null;
}
