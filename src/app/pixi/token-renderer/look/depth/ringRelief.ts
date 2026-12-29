import { BufferImageSource, Texture, type TextureSource } from 'pixi.js';
import { builtInRingRelief } from '../../../../tokenLooks/builtInRings';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import { textureCanvas } from '../../../utils/textureCanvas';
import type { PictureHold } from '../lookPictures';
import { FORM_SIDE, ringForm, type PaintedLight } from './ringForm';

/** The form of a ring as its shader reads it. */
export interface RingRelief {
  readonly texture: Texture;
  /** How much it shines in a lamp. */
  readonly gloss: number;
  /** The light its picture was painted in where that was read from it; null for the rings of Atlas, painted in daylight as it falls (`SUN_FALL`). */
  readonly painted: PaintedLight | null;
}

/** How much a ring shines whose picture does not say what it is made of: as stone and dull wood do. */
const GLOSS = 0.17;
/** Openings are told apart by this much of the ring's half width: a form hardly changes with one, and moving one while editing a ring asks for many. */
const OPENING_STEP = 0.1;

/** How long drawing tokens anew may take before the browser gets a turn. */
const SLICE_MS = 8;

/** A form asked for: undefined until it is read, null where the picture's pixels cannot be, and who hears of it. */
interface Asked {
  relief: RingRelief | null | undefined;
  readonly waiting: Set<() => void>;
}

const known = new WeakMap<TextureSource, Map<string, Asked>>();
/** Forms are read one after the other with a turn for the browser before each: one takes some 10 ms, and a scene may open with many rings. */
let line: Promise<void> = Promise.resolve();
const turn = (): Promise<void> => new Promise((done) => { window.setTimeout(done, 0); });

function read(picture: TextureSource, opening: number, moves: boolean): RingRelief | null {
  const scale = FORM_SIDE / Math.max(picture.pixelWidth, picture.pixelHeight, 1);
  const [width, height] = [Math.max(4, Math.round(picture.pixelWidth * scale)), Math.max(4, Math.round(picture.pixelHeight * scale))];
  const resource: unknown = picture.resource;
  const drawn = resource && !ArrayBuffer.isView(resource) ? textureCanvas(width, height) : null;
  if (!drawn) return null;
  drawn.context.imageSmoothingQuality = 'high';
  try {
    drawn.context.drawImage(resource as CanvasImageSource, 0, 0, width, height);
    const { cells, painted } = ringForm(drawn.context.getImageData(0, 0, width, height).data, width, height, (opening * width) / 2, moves);
    const source = new BufferImageSource({ resource: cells, width, height, format: 'rgba8unorm', scaleMode: 'linear', autoGenerateMipmaps: true, alphaMode: 'no-premultiply-alpha', label: 'token-ring-form' });
    return { texture: new Texture({ source }), gloss: GLOSS, painted };
  } catch {
    // A picture whose pixels the page may not read.
    return null;
  }
}

/** Tells all who wait that a form is here, with a turn for the browser as often as they took long: many tokens may wear one ring. */
async function tell(waiting: Set<() => void>): Promise<void> {
  let began = performance.now();
  for (const hear of waiting) {
    waiting.delete(hear);
    if (performance.now() - began > SLICE_MS) {
      await turn();
      began = performance.now();
    }
    try {
      hear();
    } catch (error) {
      // One token that cannot be drawn keeps no other from its ring.
      console.error('[Token looks] A token could not be drawn with the form of its ring:', error);
    }
  }
}

/** The forms read from `picture`, kept as long as it. */
function formsOf(picture: TextureSource): Map<string, Asked> {
  const before = known.get(picture);
  if (before) return before;
  const forms = new Map<string, Asked>();
  known.set(picture, forms);
  picture.once('destroy', () => {
    known.delete(picture);
    for (const { relief } of forms.values()) relief?.texture.destroy(true);
  });
  return forms;
}

/**
 * The form of `ring`, whose still picture is `picture`: the one it comes with, or one read from the picture. Null where
 * there is none to have; undefined while it is on its way, and `arrived` is called once it is here.
 */
export function ringReliefOf(ring: ShownRing, picture: PictureHold, holdOwn: (url: string) => PictureHold | null, arrived: () => void): RingRelief | null | undefined {
  const own = builtInRingRelief(ring.id);
  if (own) {
    const hold = holdOwn(own.picture);
    if (!hold || hold.failed) return null;
    return hold.texture ? { texture: hold.texture, gloss: own.gloss, painted: null } : undefined;
  }
  const source = picture.texture?.source;
  if (!source) return null;
  const forms = formsOf(source);
  const opening = Math.max(1, Math.round(ring.opening.radius / OPENING_STEP)) * OPENING_STEP;
  // Of a ring that moves the still is one picture of many.
  const moves = ring.animation !== null;
  const key = `${moves}|${opening.toFixed(1)}`;
  const asked = forms.get(key);
  if (asked) {
    if (asked.relief === undefined) asked.waiting.add(arrived);
    return asked.relief;
  }
  const next: Asked = { relief: undefined, waiting: new Set([arrived]) };
  forms.set(key, next);
  line = line.then(turn).then(async () => {
    if (known.get(source) !== forms) return;
    next.relief = read(source, opening, moves);
    await tell(next.waiting);
  });
  return undefined;
}
