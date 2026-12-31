import type { App } from 'obsidian';
import { isAnimatedImage } from '../imageProcessing/animatedImages';
import { headerOf } from '../imageProcessing/imageDimensions';
import type { Size } from '../imageProcessing/imageLayout';
import { renderFramedImage } from '../imageProcessing/imageProcessing';
import { CARD_TOKEN_FRACTION } from '../packages/components/asset-manager/token-creator/cropMath';
import type { CardFraming } from '../packages/components/asset-manager/token-creator/types';
import { cardArt } from '../ringPanel/cardArt';
import { ringDefaultsOf } from '../ringPanel/cardFrame';
import { convertWholeArt, WHOLE_ART_PRESET } from '../ringPanel/wholeArt';
import { RingLibrary } from '../services/rings/RingLibrary';
import { LOOK_SCALE, type LookArt, type LookHolder } from '../tokenLooks/lookTypes';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import { isArrayBuffer, isFiniteNumber, isRecord } from '../utils/guards';
import { clamp } from '../utils/math';
import { apiError } from './apiError';
import { readArt } from './apiLibraryShared';
import type { PictureSquare } from './apiLibraryTypes';
import { checkPicture } from './apiPictures';
import { pictureSpan } from './apiTokenRing';
import type { WrittenPictures } from './apiWrittenPictures';

/** `whole` of a call as Atlas uses it: checked, and its bytes copied. */
export interface WholeInput {
  readonly art: File;
  /** The picture's size as it is shown. */
  readonly size: Size;
  readonly frame: PictureSquare;
}

/** Whole art where a token shows it: its middle from the token's, and how wide it lies, in token diameters. */
interface LaidWhole {
  readonly art: File;
  /** It is drawn anew, as Atlas keeps whole art. */
  readonly drawn: boolean;
  /** Its proportions. */
  readonly size: Size;
  readonly width: number;
  readonly x: number;
  readonly y: number;
  /** Whether the token wears a ring. */
  readonly ringed: boolean;
}

/** Whole art converted for one token, not written yet. */
interface ConvertedWhole {
  readonly bytes: ArrayBuffer;
  /** The look's art once the bytes lie at `path`. */
  readonly art: (path: string) => LookArt;
}

/** The size a picture is shown at: an EXIF orientation from 5 on lays it on its side. */
function shownSize(bytes: ArrayBuffer): Size {
  const { width, height, orientation = 1 } = headerOf(new DataView(bytes))!;
  return orientation >= 5 ? { width: height, height: width } : { width, height };
}

function readFrame(call: string, value: unknown, { width, height }: Size): PictureSquare {
  if (!isRecord(value)) throw apiError(call, 'whole.frame is no object.');
  const { x, y, side } = value;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(side)) throw apiError(call, 'whole.frame has no numbers x, y and side.');
  if (side * width < 1) throw apiError(call, 'whole.frame.side is less than a pixel of whole.image.');
  if (x >= 1 || y >= height / width || x + side <= 0 || y + side <= 0) throw apiError(call, 'whole.frame lies beside whole.image.');
  return { x, y, side };
}

/** Reads `whole` beside the `image` of the same call; undefined where the call gives none. Throws, saying what is wrong, for anything else. */
export function readWholeArt(call: string, value: unknown, image: unknown, name: string): WholeInput | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) throw apiError(call, 'whole is no object.');
  if (image === undefined) throw apiError(call, 'whole needs image, the square of it the token shows.');
  // Atlas would draw the still whole art in its place, and never the moving picture.
  if (isArrayBuffer(image) && isAnimatedImage(image)) throw apiError(call, 'whole goes with a still image, and image moves.');
  const bytes = value.image;
  const art = readArt(call, bytes, name, 'whole.image');
  checkPicture(call, 'whole.image', bytes as ArrayBuffer, art.type, 'still');
  const size = shownSize(bytes as ArrayBuffer);
  return { art, size, frame: readFrame(call, value.frame, size) };
}

/** The middle of a stretch `side` long that holds art `length` long around `middle`; of longer art, the part nearest the token's middle, 0. */
function held(middle: number, length: number, side: number): number {
  const spare = Math.max(0, (length - side) / 2);
  return clamp(0, middle - spare, middle + spare);
}

/**
 * Lays `whole` for `token` so that its frame lies where the token's square picture lies in the ring it wears.
 * Art longer or shorter than a look can say (`LOOK_SCALE`) is drawn into a square of the nearest length that lies where
 * the art did: a scale held to the range would draw it at another size than the picture, and out of the ring's opening.
 */
async function layWhole(app: App, { art, size, frame }: WholeInput, token: LookHolder): Promise<LaidWhole> {
  await RingLibrary.forApp(app).load();
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const aspect = size.height / size.width;
  // In token diameters, from the token's middle.
  const { ring } = resolveShownLook(token, null, defaultRing, ringOf);
  const ringed = ring !== null;
  const width = pictureSpan(ring) / frame.side;
  const height = width * aspect;
  const x = (0.5 - frame.x - frame.side / 2) * width;
  const y = (aspect / 2 - frame.y - frame.side / 2) * width;
  const longest = Math.max(width, height);
  const side = clamp(longest, LOOK_SCALE.min, LOOK_SCALE.max);
  if (side === longest) return { art, drawn: false, size, width, x, y, ringed };
  const middle = { x: held(x, width, side), y: held(y, height, side) };
  const placement = { centerX: 0.5 + (x - middle.x) / side, centerY: 0.5 + (y - middle.y) / side, width: width / side };
  const { image } = await renderFramedImage(art, placement, { minSize: 1, maxSize: WHOLE_ART_PRESET.maxWidth, quality: WHOLE_ART_PRESET.quality });
  return { art: new File([image], art.name, { type: image.type }), drawn: true, size: { width: WHOLE_ART_PRESET.maxWidth, height: WHOLE_ART_PRESET.maxWidth }, width: side, ...middle, ringed };
}

/** A creator's crop that shows the art as it is laid, by the units of `cardArt`: a card without a ring is as large as its art's longer side. */
const cropOf = ({ width, x, y, size }: LaidWhole, framed: boolean): CardFraming['crop'] => ({ imageScale: framed ? width * CARD_TOKEN_FRACTION : width * Math.max(1, size.height / size.width), imagePosition: { x: x * CARD_TOKEN_FRACTION, y: y * CARD_TOKEN_FRACTION } });

/** `whole` as an upload to the token creator, whose card shows of it what the token's square picture shows. */
export async function frameWhole(app: App, whole: WholeInput, token: LookHolder): Promise<{ readonly art: File; readonly framing: CardFraming }> {
  const laid = await layWhole(app, whole, token);
  return { art: laid.art, framing: { framed: laid.ringed, crop: cropOf(laid, laid.ringed), size: laid.size } };
}

/** Converts `whole` for `token`, laid as its square picture shows it. */
export async function convertWhole(app: App, whole: WholeInput, token: LookHolder): Promise<ConvertedWhole> {
  const laid = await layWhole(app, whole, token);
  const { imageScale, imagePosition } = cropOf(laid, true);
  return {
    bytes: laid.drawn ? await laid.art.arrayBuffer() : (await convertWholeArt(laid.art)).bytes,
    // Through the crop editor's units, as Create tokens stores a card.
    art: (path) => cardArt(path, imageScale, imagePosition, laid.size, true),
  };
}

/** Writes `whole` as a picture of the look of the token `name`; the art as the look names it. */
export async function writeWhole(pictures: WrittenPictures, name: string, { bytes, art }: ConvertedWhole): Promise<LookArt> {
  return art(await pictures.write(name, bytes));
}
