import { lookPictures } from '../../scan/secondLook';
import type { GrayImage, Rect as PixelRect } from '../../scan/scanTypes';
import { isSign, SIGNS } from '../../bookSchema/printedNumber';
import type { OcrTextLine, OcrTextWord } from './ocrText';

/**
 * The second look at the numbers of a recognised page (`../../scan/secondLook.ts`): each is cut out and read again from
 * three pictures of its place, and one that two of them do not read as the page's own reading did is unsure. So is a
 * number with a sign before it that was not read, and a short word that is more likely a misread figure. What is written
 * stays the first reading, which is right as often as what the looks agree on. Measured against the true text of 50
 * books' pages, with the figures read as letters: of 566 misread numbers 454 are doubted,
 * of 7334 read right 3 %.
 */

/** Reads a picture of one line, with only the characters a number has, or as text. */
export interface NumberReader {
  recogniseDigits(image: GrayImage): Promise<string>;
  recogniseLine(image: GrayImage): Promise<string>;
}

/** Characters the look at a number alone knows; others ("%", ";") it takes for figures. */
const ONLY_FIGURES = new RegExp(`^[\\d(),/.:d${SIGNS}]+$`);
const AGREEING = 2;
/** What dice and figures are misread as: "dé" for d6, "dio" for d10, "|" for 1, "Ist-level" for 1st-level. */
const MISREAD = /^[([]*(?:(?!do\b)\d*d(?:[\u00e9\u00e8b\u00a7slzy@\u00b0B]|[Ii][oO]|[oO]|I[2zZ])|D(?:O|[Ii]O|y|z)|[|\u00a7@!{]{1,2}|[+-]?[oO]|[Il|]st-\p{L}+)[)\],.;:]*$/u;
/** A 1 is read as this where it stands alone; before a small letter it is the word. */
const LONE_ONE = /^[Il]$/;
/** A short word the recogniser is this unsure of itself (0 to 100) is as likely a figure in display type: 0.4 % of those read right are. */
const SHORT_WORD = 4;
const DOUBTED_BELOW = 70;
/** A pixel darker than this is ink. */
const INK_BELOW = 128;
/** In heights of a number: how far before it its sign stands, how far into its box one the page's reading passed over may, and how wide a sign is at least. */
const SIGN_BEFORE = 0.9;
const SIGN_WITHIN = 1;
const SIGN_WIDTH = 0.12;
/** A sign no higher than this is a dash, not a plus. */
const DASH_HEIGHT = 0.25;
/** The page's reading so sure of itself (0 to 100) needs only as many looks of either kind. */
const SURE_READING = 92;

/** The numbers of a text, any dash for a minus. */
const numbersIn = (text: string): string => (text.replace(/\s/g, '').replace(new RegExp(`[${SIGNS.slice(1)}]`, 'g'), '-').match(/[+-]?\d+/g) ?? []).join(' ');
const says = (text: string): string => (/\d/.test(text) ? numbersIn(text) : text.replace(/\s/g, ''));

/** A sign that stands apart counts where a number follows it. */
const isNumber = (word: OcrTextWord, next: OcrTextWord | undefined): boolean => /\d/.test(word.text) || (isSign(word.text) && /^\d/.test(next?.text ?? ''));

/**
 * The height of the sign that stands before a number, in the number's own: ink at a sign's height and no higher or lower,
 * with a gap behind it; 0 where none does. It may stand in the number's own box.
 */
function signBefore(image: GrayImage, place: PixelRect, left: number): number {
  const height = place.y1 - place.y0;
  const inked = (x: number, from: number, to: number): number[] => {
    const rows: number[] = [];
    for (let y = Math.round(place.y0 + from * height); y < place.y0 + to * height; y++) if ((image.data[y * image.width + x] ?? 255) < INK_BELOW) rows.push(y);
    return rows;
  };
  const end = Math.min(place.x1, place.x0 + SIGN_WITHIN * height);
  let rows: number[][] = [];
  let isOther = false;
  for (let x = Math.max(left, Math.round(place.x0 - SIGN_BEFORE * height)); x < end; x++) {
    const own = inked(x, -0.1, 1.1);
    const outside = own.some((y) => y < place.y0 + 0.2 * height || y >= place.y0 + 0.85 * height);
    if (own.length > 0) {
      isOther ||= outside;
      rows.push(own);
    } else {
      if (!isOther && rows.length >= SIGN_WIDTH * height) return (Math.max(...rows.flat()) - Math.min(...rows.flat()) + 1) / height;
      [rows, isOther] = [[], false];
    }
  }
  return 0;
}

async function isMisread(pictures: readonly GrayImage[], reader: NumberReader): Promise<boolean> {
  return (await Promise.all(pictures.map((picture) => reader.recogniseDigits(picture)))).some((text) => /\d/.test(text));
}

const withoutSign = (text: string): string => text.replace(/^-/, '');

/** `minus`: the picture shows a dash before the number, which the looks lose oftener than the page's own reading. */
async function isSure(word: OcrTextWord, pictures: readonly GrayImage[], reader: NumberReader, minus: boolean): Promise<boolean> {
  const form = (text: string): string => (minus ? withoutSign(says(text)) : says(text));
  const alike = async (read: (image: GrayImage) => Promise<string>): Promise<number> => (await Promise.all(pictures.map(read))).filter((text) => form(text) === form(word.text)).length;
  const kinds = [(image: GrayImage) => reader.recogniseDigits(image), (image: GrayImage) => reader.recogniseLine(image)] as const;
  const [own, other] = ONLY_FIGURES.test(word.text) ? kinds : [kinds[1], kinds[0]];
  const agreeing = await alike(own);
  return agreeing >= AGREEING || (word.confidence >= SURE_READING && agreeing + await alike(other) >= AGREEING);
}

/** The page's lines with its unsure numbers marked; `image` is the page as it was read, `scale` its pixels in a point. */
export async function withNumbersChecked(lines: readonly OcrTextLine[], image: GrayImage, scale: number, reader: NumberReader): Promise<OcrTextLine[]> {
  const pixels = ({ box: [x0, y0, x1, y1] }: OcrTextWord): PixelRect => ({ x0: Math.floor(x0 * scale), y0: Math.floor(y0 * scale), x1: Math.ceil(x1 * scale), y1: Math.ceil(y1 * scale) });
  return Promise.all(lines.map(async (line) => ({ ...line, words: await Promise.all(line.words.map(async (word, at): Promise<OcrTextWord> => {
    const next = line.words[at + 1];
    const mayBeNumber = MISREAD.test(word.text) || (LONE_ONE.test(word.text) && !/^\p{Ll}/u.test(next?.text ?? ''));
    if (!mayBeNumber && !isNumber(word, next)) return word.text.length <= SHORT_WORD && word.confidence < DOUBTED_BELOW ? { ...word, unsure: true } : word;
    const place = pixels(word);
    // The room around it ends at the words beside it.
    const left = Math.min(place.x0, line.words[at - 1] ? pixels(line.words[at - 1] as OcrTextWord).x1 + 1 : 0);
    const right = Math.max(place.x1, next ? pixels(next).x0 - 1 : image.width);
    const pictures = lookPictures(image, { x0: 0, y0: 0, x1: image.width, y1: image.height }, place, { left, right }).map((picture) => picture());
    const sign = signBefore(image, place, left);
    const isUnsure = mayBeNumber ? await isMisread(pictures, reader) : (sign > 0 && /^\d/.test(word.text)) || !await isSure(word, pictures, reader, sign > 0 && sign <= DASH_HEIGHT && says(word.text).startsWith('-'));
    return isUnsure ? { ...word, unsure: true } : word;
  })) })));
}
