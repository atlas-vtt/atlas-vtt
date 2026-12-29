import { BandUnsupportedError } from './bandTypes';

const ORIENTATION_TAG = 0x0112;
const TIFF_SHORT = 3;

// Browsers show orientations outside 1 to 8 as stored.
export function transformsRows(orientation: number | undefined): orientation is 2 | 3 | 4 | 5 | 6 | 7 | 8 {
  return orientation !== undefined && orientation >= 2 && orientation <= 8;
}

export function requireUprightRows(orientation: number | undefined): void {
  if (transformsRows(orientation)) {
    throw new BandUnsupportedError('orientation', `EXIF orientation ${orientation} turns or mirrors the stored rows.`);
  }
}

/**
 * The Orientation entry of a TIFF header's first directory, or undefined. Metadata the decoder
 * cannot follow is ignored, as browsers ignore it, rather than refusing the image over it.
 */
export function exifOrientation(bytes: Uint8Array, tiff: number, end: number): number | undefined {
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49;
  if (!little && !(bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d)) return undefined;
  const u16 = (at: number): number | undefined => {
    if (at < tiff || at + 2 > end) return undefined;
    const a = bytes[at] ?? 0;
    const b = bytes[at + 1] ?? 0;
    return little ? a | (b << 8) : (a << 8) | b;
  };
  const u32 = (at: number): number | undefined => {
    const first = u16(at);
    const second = u16(at + 2);
    if (first === undefined || second === undefined) return undefined;
    return little ? first + second * 0x10000 : first * 0x10000 + second;
  };
  if (u16(tiff + 2) !== 42) return undefined;
  const directoryOffset = u32(tiff + 4);
  if (directoryOffset === undefined) return undefined;
  const directory = tiff + directoryOffset;
  const entries = u16(directory) ?? 0;
  for (let i = 0; i < entries; i++) {
    const entry = directory + 2 + i * 12;
    const tag = u16(entry);
    if (tag === undefined) return undefined;
    if (tag === ORIENTATION_TAG) return u16(entry + 2) === TIFF_SHORT ? u16(entry + 8) : undefined;
  }
  return undefined;
}
