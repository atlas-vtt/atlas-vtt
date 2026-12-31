import { exifOrientation } from '../exifOrientation';

/** What the application segments before the first scan say about how to read the pixels. */
export interface JpegAppInfo {
  sawJfif: boolean;
  /** The transform flag of an Adobe APP14 segment: 0 none (RGB or CMYK), 1 YCbCr, 2 YCCK. */
  adobeTransform: number | undefined;
  /** The EXIF orientation of the first APP1 Exif segment that names one. */
  orientation: number | undefined;
}

const JFIF = [0x4a, 0x46, 0x49, 0x46, 0x00];
const EXIF = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
const ADOBE = [0x41, 0x64, 0x6f, 0x62, 0x65];

/** Notes what an APPn segment (`marker` 0xE0 to 0xEF, body from `start` to `end`) says. */
export function readAppSegment(bytes: Uint8Array, marker: number, start: number, end: number, info: JpegAppInfo): void {
  if (marker === 0xe0 && startsWith(bytes, start, end, JFIF)) info.sawJfif = true;
  else if (marker === 0xe1 && info.orientation === undefined && startsWith(bytes, start, end, EXIF)) {
    info.orientation = exifOrientation(bytes, start + EXIF.length, end);
  } else if (marker === 0xee && end - start >= 12 && startsWith(bytes, start, end, ADOBE)) {
    info.adobeTransform = bytes[start + 11];
  }
}

function startsWith(bytes: Uint8Array, start: number, end: number, prefix: readonly number[]): boolean {
  if (end - start < prefix.length) return false;
  return prefix.every((byte, i) => bytes[start + i] === byte);
}
