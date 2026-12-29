import { BufferImageSource, Texture, type TextureSource } from 'pixi.js';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import { textureCanvas } from '../../../utils/textureCanvas';
import { FORM_SIDE, ringForm } from './ringForm';

/** The form of a ring as its shader reads it, and how much it shines in a lamp. */
export interface RingRelief {
  readonly texture: Texture;
  readonly gloss: number;
}

/** How much a ring shines whose picture does not say what it is made of: as stone and dull wood do. */
const GLOSS = 0.17;

const known = new WeakMap<TextureSource, Map<string, RingRelief | null>>();

function read(picture: TextureSource, { opening, aspect }: ShownRing, moves: boolean): RingRelief | null {
  const scale = FORM_SIDE / Math.max(1, aspect);
  const [width, height] = [Math.max(4, Math.round(scale)), Math.max(4, Math.round(scale * aspect))];
  const resource: unknown = picture.resource;
  const drawn = resource && !ArrayBuffer.isView(resource) ? textureCanvas(width, height) : null;
  if (!drawn) return null;
  drawn.context.imageSmoothingQuality = 'high';
  try {
    drawn.context.drawImage(resource as CanvasImageSource, 0, 0, width, height);
    const form = ringForm(drawn.context.getImageData(0, 0, width, height).data, width, height, (opening.radius * width) / 2, moves);
    const source = new BufferImageSource({ resource: form, width, height, format: 'rgba8unorm', scaleMode: 'linear', autoGenerateMipmaps: true, alphaMode: 'no-premultiply-alpha', label: 'token-ring-form' });
    return { texture: new Texture({ source }), gloss: GLOSS };
  } catch {
    // A picture whose pixels the page may not read.
    return null;
  }
}

/** The form of `ring`, which brings none, from its still `picture`: worked out once and kept as long as that; null where its pixels cannot be read. */
export function readRingRelief(picture: TextureSource, ring: ShownRing, moves: boolean): RingRelief | null {
  let forms = known.get(picture);
  if (!forms) {
    const made = new Map<string, RingRelief | null>();
    known.set(picture, forms = made);
    picture.once('destroy', () => {
      known.delete(picture);
      for (const form of made.values()) form?.texture.destroy(true);
    });
  }
  const key = `${moves}|${ring.opening.radius}|${ring.aspect}`;
  let form = forms.get(key);
  if (form === undefined) forms.set(key, form = read(picture, ring, moves));
  return form;
}
