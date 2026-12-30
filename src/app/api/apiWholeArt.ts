import type { App } from 'obsidian';
import { isAnimatedImage } from '../imageProcessing/animatedImages';
import { headerOf } from '../imageProcessing/imageDimensions';
import type { Size } from '../imageProcessing/imageLayout';
import { renderFramedImage } from '../imageProcessing/imageProcessing';
import { CARD_TOKEN_FRACTION } from '../packages/components/asset-manager/token-creator/cropMath';
import { cardArt } from '../ringPanel/cardArt';
import { ringDefaultsOf } from '../ringPanel/cardFrame';
import { convertWholeArt, WHOLE_ART_PRESET } from '../ringPanel/wholeArt';
import { RingLibrary } from '../services/rings/RingLibrary';
import { LOOK_SCALE, type LookArt, type LookHolder } from '../tokenLooks/lookTypes';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import { isArrayBuffer, isFiniteNumber, isRecord } from '../utils/guards';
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

/** How much longer than `LOOK_SCALE.max` art may come out for whole pixels at its edges; it is drawn that much smaller. */
const ROUNDING = 1.005;

/**
 * Converts `whole` for `token`, laid so that its frame lies where the token's square picture lies in the ring it wears.
 * Art too long for a look to say is refused: held to the range, it would lie at another size than the picture. Art too
 * short for one is drawn in the middle of an empty square of the least length, so it keeps its size.
 */
export async function convertWhole(app: App, call: string, { art, size, frame }: WholeInput, token: LookHolder): Promise<ConvertedWhole> {
  await RingLibrary.forApp(app).load();
  const { defaultRing, ringOf } = ringDefaultsOf(app);
  const aspect = size.height / size.width;
  const asked = pictureSpan(resolveShownLook(token, null, defaultRing, ringOf).ring) / frame.side;
  const longest = asked * Math.max(1, aspect);
  if (longest > LOOK_SCALE.max * ROUNDING) throw apiError(call, `whole.image would be ${longest.toFixed(2)} token diameters long in the ring, more than ${LOOK_SCALE.max}.`);
  const width = asked * Math.min(1, LOOK_SCALE.max / longest);
  // Through the crop editor's units, as Create tokens stores a card.
  const position = {
    x: (0.5 - frame.x - frame.side / 2) * width * CARD_TOKEN_FRACTION,
    y: (aspect / 2 - frame.y - frame.side / 2) * width * CARD_TOKEN_FRACTION,
  };
  if (longest >= LOOK_SCALE.min) {
    const { bytes } = await convertWholeArt(art);
    return { bytes, art: (path) => cardArt(path, width * CARD_TOKEN_FRACTION, position, size, true) };
  }
  const { image } = await renderFramedImage(art, { centerX: 0.5, centerY: 0.5, width: width / LOOK_SCALE.min }, { minSize: 1, maxSize: WHOLE_ART_PRESET.maxWidth, quality: WHOLE_ART_PRESET.quality });
  return { bytes: await image.arrayBuffer(), art: (path) => cardArt(path, LOOK_SCALE.min * CARD_TOKEN_FRACTION, position, null, true) };
}

/** Writes `whole` as a picture of the look of the token `name`; the art as the look names it. */
export async function writeWhole(pictures: WrittenPictures, name: string, { bytes, art }: ConvertedWhole): Promise<LookArt> {
  return art(await pictures.write(name, bytes));
}
