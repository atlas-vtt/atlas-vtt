import { CanvasSource, Texture } from 'pixi.js';
import { textureCanvas } from '../../utils/textureCanvas';
import type { LookBox } from '../../../tokenLooks/lookLayout';

/** The longest side a composed picture is drawn at: a token rarely shows larger, and each is kept in memory. */
const LONGEST = 1024;

/** A picture and where it lies, in the same units as the frame it is composed into. */
export interface Placed {
  readonly texture: Texture;
  readonly box: LookBox;
}

/** What a composed picture is made of: `picture` (the art or a background) kept where `cutter` is opaque, over `frame`. */
export interface Composition {
  /** Names the pair and how they lie on each other: the same key, the same picture. */
  readonly key: string;
  readonly frame: LookBox;
  readonly resolution?: number;
  /** Fills the frame where it is not a picture: a background's colour or gradient. */
  readonly picture: Placed | ((context: CanvasRenderingContext2D, width: number, height: number) => void);
  /** Where the picture is kept; all of it without. */
  readonly cutter: Placed | null;
}

/** How `box` lies in `frame`, for a composition's key: the same key, the same composed picture. */
export const boxKey = (box: LookBox, frame: LookBox): string =>
  [box.x - frame.x, box.y - frame.y, box.width, box.height].map((value) => (value / frame.width).toFixed(4)).join(',');

/** The side a picture with nothing to cut it is drawn at: a gradient, which needs no more. */
const PLAIN = 128;

export interface ComposedHold {
  readonly texture: Texture;
  release(): void;
}

const composed = new Map<string, { holds: number; texture: Texture }>();

/**
 * What of `texture` a canvas can draw: its resource, or a canvas of its pixels where it holds them in memory (PIXI's
 * `Texture.WHITE`, which a background of one colour is drawn with), since `drawImage` takes no array.
 */
function imageOf(texture: Texture): CanvasImageSource | null {
  const { pixelWidth, pixelHeight } = texture.source;
  const resource: unknown = texture.source.resource;
  if (!ArrayBuffer.isView(resource)) return (resource as CanvasImageSource | undefined) ?? null;
  const bytes = Uint8ClampedArray.from(new Uint8Array(resource.buffer, resource.byteOffset, resource.byteLength));
  const drawn = bytes.length === pixelWidth * pixelHeight * 4 ? textureCanvas(pixelWidth, pixelHeight) : null;
  drawn?.context.putImageData(new ImageData(bytes, pixelWidth, pixelHeight), 0, 0);
  return drawn?.canvas ?? null;
}

function draw(context: CanvasRenderingContext2D, { texture, box }: Placed, frame: LookBox, scale: number): void {
  const image = imageOf(texture);
  if (!image) return;
  const { x, y, width, height } = texture.frame;
  context.drawImage(image, x, y, width, height, (box.x - frame.x) * scale, (box.y - frame.y) * scale, box.width * scale, box.height * scale);
}

function compose({ frame, picture, cutter, resolution = PLAIN }: Composition): Texture {
  const longest = Math.max(frame.width, frame.height);
  const scale = cutter ? Math.min(LONGEST / longest, Math.max(cutter.texture.width / cutter.box.width, 1)) : resolution / longest;
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  const drawn = textureCanvas(width, height);
  if (!drawn) return Texture.EMPTY;
  const { canvas, context } = drawn;
  if (typeof picture === 'function') picture(context, width, height);
  else draw(context, picture, frame, scale);
  if (cutter) {
    context.globalCompositeOperation = 'destination-in';
    draw(context, cutter, frame, scale);
  }
  return new Texture({ source: new CanvasSource({ resource: canvas, autoGenerateMipmaps: true, scaleMode: 'linear' }) });
}

/**
 * A picture cut by another (a ring's `shape`, a painted mask), composed once per pair and how they lie, and shared by
 * every token that shows it: a cut by stencil or filter would cost each token its own passes and break the batch.
 * It is destroyed once the last hold on it is let go of.
 */
export function holdComposed(composition: Composition): ComposedHold {
  let entry = composed.get(composition.key);
  if (!entry) {
    entry = { holds: 0, texture: compose(composition) };
    composed.set(composition.key, entry);
  }
  entry.holds++;
  const held = entry;
  let released = false;
  return {
    texture: held.texture,
    release: () => {
      if (released) return;
      released = true;
      if (--held.holds > 0) return;
      composed.delete(composition.key);
      if (held.texture !== Texture.EMPTY) held.texture.destroy(true);
    },
  };
}

/** How many composed pictures are kept now, for tests that hold the cache to letting go. */
export function composedPictureCount(): number {
  return composed.size;
}
