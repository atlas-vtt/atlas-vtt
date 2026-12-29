import type { WantedLook } from './fiveE/looks';
import { readStatblock } from './fiveE/readStatblock';
import { crop } from './pixels/crop';
import { enlarged } from './pixels/enlarge';
import { aboveRule } from './pixels/ruleBelow';
import type { GrayImage, OcrEngine, ReadContext, Rect, ScanBox, ScanLook, ScanPart } from './scanTypes';

/**
 * The second look: a number the first reading of a box could not make sure of is cut out alone and
 * recognised again, as one line and with only the characters a number has. What was read is kept
 * on the box's parts, so reading the box again needs no picture.
 *
 * A number alone is at the edge of what the recogniser reads: a thin stroke falls between its
 * samples in one picture and not in another, and the same place cut a few pixels wider, or drawn
 * twice as large, can come out as another number ("11" as "1", "9" as "29"). So a look is taken of
 * up to three pictures of its place, and counts only where two of them read the same.
 *
 * Text is looked at again too, read as a single line where a band is read as a block: a spot of
 * running text where the embedded layer has another word, a name set in display capitals, and a
 * section heading, cut free of the rule it stands on. Such a look keeps what each picture read, and
 * whoever asked for it counts the pictures (`fiveE/lookVotes.ts`, `fiveE/names.ts`, `fiveE/headings.ts`).
 * A look is the same recogniser as the first reading: it bears out what another witness says, and
 * is no second opinion where it only says again what the band's reading said.
 */

/** How a picture of a place is cut: the room left around the place, and how much larger it is drawn. */
interface PictureCut {
  readonly margin: number;
  readonly factor: number;
}

const PICTURES: readonly PictureCut[] = [
  { margin: 8, factor: 1 },
  { margin: 20, factor: 1 },
  { margin: 12, factor: 2 },
];
/**
 * Display type (a name in capitals, a heading in letterspaced small capitals) reads best drawn twice
 * as large: at its own size the recogniser took "TRAITS" for "wrRAVTS" in one book and read it
 * right at twice the size in all.
 */
const DISPLAY_PICTURES: readonly PictureCut[] = [
  { margin: 8, factor: 2 },
  { margin: 20, factor: 2 },
  { margin: 8, factor: 1 },
];
/**
 * A look may settle a number another depends on (the challenge rating gives the proficiency bonus
 * the saves are held to), so the box is read again after its looks; this many times at most.
 */
const MOST_ROUNDS = 3;

/** Takes one second look at a place of a part, both in pixels of the page raster; `''` where nothing was read. */
export type LookAt = (part: ScanPart, place: WantedLook) => Promise<string>;

/** A band's picture as the recogniser read it, and as it was scanned. */
export interface BandPictures {
  readonly image: GrayImage;
  readonly raw: GrayImage;
}

/**
 * The pictures of a place in a band, each with room around it as far as the band goes; `band` is
 * the picture of `bandRect`. `left` and `right`: the room at its sides ends there.
 */
export function lookPictures(band: GrayImage, bandRect: Rect, place: Rect, { left, right } = { left: bandRect.x0, right: bandRect.x1 }, cuts: readonly PictureCut[] = PICTURES): (() => GrayImage)[] {
  return cuts.map(({ margin, factor }) => (): GrayImage => {
    const cut = crop(band, {
      x0: Math.max(left, place.x0 - margin, bandRect.x0) - bandRect.x0,
      y0: Math.max(0, place.y0 - margin - bandRect.y0),
      x1: Math.min(band.width, Math.min(right, place.x1 + margin) - bandRect.x0),
      y1: Math.min(band.height, place.y1 + margin - bandRect.y0),
    });
    return factor === 1 ? cut : enlarged(cut, factor);
  });
}

function unspaced(text: string): string {
  return text.replace(/\s/g, '');
}

/**
 * What two pictures of a place read alike, white space aside: the first two if they agree, else
 * the third with whichever of them it agrees with; `''` where no two do.
 */
export async function agreedReading(pictures: readonly (() => GrayImage)[], read: (picture: GrayImage) => Promise<string>): Promise<string> {
  const texts: string[] = [];
  for (const picture of pictures) {
    const text = (await read(picture())).trim();
    if (texts.some((other) => unspaced(other) === unspaced(text))) return text;
    texts.push(text);
  }
  return '';
}

/**
 * What each picture of a place reads, one reading a line: the first two, and the third where they
 * differ. A reading of text is not held to two pictures agreeing letter for letter; whoever uses it
 * counts the pictures that say what it asks about.
 */
export async function eachReading(pictures: readonly (() => GrayImage)[], read: (picture: GrayImage) => Promise<string>): Promise<string> {
  const texts: string[] = [];
  for (const picture of pictures) {
    if (texts.length === 2 && unspaced(texts[0] ?? '') === unspaced(texts[1] ?? '')) break;
    texts.push((await read(picture())).replace(/\s+/g, ' ').trim());
  }
  return texts.some(Boolean) ? texts.join('\n') : '';
}

/** The pictures of a line of display type: twice as large with little room and with much, and at its own size. */
export function displayPictures(band: GrayImage, bandRect: Rect, place: Rect): (() => GrayImage)[] {
  return lookPictures(band, bandRect, place, undefined, DISPLAY_PICTURES);
}

/** The pictures of a heading: those of display type, each cut off above the rule the heading stands on. */
export function headingPictures(band: GrayImage, bandRect: Rect, place: Rect): (() => GrayImage)[] {
  return DISPLAY_PICTURES.map(({ margin, factor }) => (): GrayImage => {
    const [cut] = lookPictures(band, bandRect, place, undefined, [{ margin, factor: 1 }]);
    const free = aboveRule(cut ? cut() : band);
    return factor === 1 ? free : enlarged(free, factor);
  });
}

/**
 * Second looks with a recogniser, each taken of the picture of its band; null where the recogniser
 * takes none. A number is what two pictures agree on, text is each picture's reading.
 */
export function lookTaker(ocr: OcrEngine, bandOf: (part: ScanPart) => BandPictures | undefined): LookAt | null {
  if (!ocr.recogniseDigits) return null;
  const digits = async (picture: GrayImage): Promise<string> => await ocr.recogniseDigits?.(picture) ?? '';
  const line = async (picture: GrayImage): Promise<string> => await ocr.recogniseLine?.(picture) ?? '';
  return async (part, place) => {
    const band = bandOf(part);
    if (!band) return '';
    if (!place.kind) return agreedReading(lookPictures(band.image, part.rect, place), digits);
    if (place.kind === 'heading') return eachReading(headingPictures(band.image, part.rect, place), line);
    if (place.kind === 'line') return eachReading(lookPictures(band.image, part.rect, place), line);
    return eachReading(displayPictures(place.kind === 'raw' ? band.raw : band.image, part.rect, place), line);
  };
}

function holds(rect: Rect, place: Rect): boolean {
  const x = (place.x0 + place.x1) / 2;
  const y = (place.y0 + place.y1) / 2;
  return x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1;
}

/**
 * The box with the second looks its reading asks for. It is read, the places it wants looked at are
 * looked at, and it is read again with what was seen, until it asks for nothing more.
 *
 * `context` is what is known of the book while the box is scanned, which is less than a reading of
 * the whole book knows: a reading asks about a place the more readily the less it knows, so what a
 * scan looks at covers what the later reading asks for.
 */
export async function lookAgain(box: ScanBox, lookAt: LookAt, context: ReadContext = {}): Promise<ScanBox> {
  let parts = box.parts;
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const wanted = readStatblock(parts, context).wanted.map((place) => ({ place, at: parts.findIndex((part) => holds(part.rect, place)) })).filter(({ at }) => at >= 0);
    if (!wanted.length) break;
    const taken = await Promise.all(wanted.map(async ({ place, at }): Promise<{ at: number; look: ScanLook }> => {
      const part = parts[at];
      const { kind, ...rect } = place;
      return { at, look: { rect, text: part ? (await lookAt(part, place)).trim() : '', ...(kind ? { kind } : {}) } };
    }));
    parts = parts.map((part, at) => {
      const looks = taken.filter((each) => each.at === at).map((each) => each.look);
      return looks.length ? { ...part, looks: [...(part.looks ?? []), ...looks] } : part;
    });
  }
  return parts === box.parts ? box : { ...box, parts };
}
