import { readAppSegment, type JpegAppInfo } from './band/jpeg/jpegAppSegments';
import type { Size } from './imageLayout';

/** JPEG files may put large EXIF blocks before the frame header; beyond this the size stays unknown. */
const HEADER_BYTES = 256 * 1024;

export type ImageFormat = 'png' | 'jpeg' | 'webp' | 'gif' | 'bmp';

/** What an image's header says about it. */
export interface ImageHeader extends Size {
  format: ImageFormat;
  /** A JPEG transform that still applies when the displayed and stored sizes agree. */
  orientation?: number;
}

type Reader = (bytes: DataView) => Omit<ImageHeader, 'format'> | null;

function ascii(bytes: DataView, offset: number, length: number): string {
  let text = '';
  for (let i = 0; i < length && offset + i < bytes.byteLength; i++) text += String.fromCharCode(bytes.getUint8(offset + i));
  return text;
}

const png: Reader = (bytes) => ascii(bytes, 1, 3) === 'PNG' && ascii(bytes, 12, 4) === 'IHDR' && bytes.byteLength >= 24
  ? { width: bytes.getUint32(16), height: bytes.getUint32(20) }
  : null;

const gif: Reader = (bytes) => ascii(bytes, 0, 4) === 'GIF8' && bytes.byteLength >= 10
  ? { width: bytes.getUint16(6, true), height: bytes.getUint16(8, true) }
  : null;

const bmp: Reader = (bytes) => {
  if (ascii(bytes, 0, 2) !== 'BM' || bytes.byteLength < 26) return null;
  if (bytes.getUint32(14, true) === 12) return { width: bytes.getUint16(18, true), height: bytes.getUint16(20, true) };
  return { width: Math.abs(bytes.getInt32(18, true)), height: Math.abs(bytes.getInt32(22, true)) };
};

const webp: Reader = (bytes) => {
  if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP' || bytes.byteLength < 25) return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk !== 'VP8L' && bytes.byteLength < 30) return null;
  switch (chunk) {
    case 'VP8 ': return { width: bytes.getUint16(26, true) & 0x3fff, height: bytes.getUint16(28, true) & 0x3fff };
    case 'VP8L': {
      const bits = bytes.getUint32(21, true);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    case 'VP8X': {
      const uint24 = (offset: number): number => bytes.getUint16(offset, true) | (bytes.getUint8(offset + 2) << 16);
      return { width: uint24(24) + 1, height: uint24(27) + 1 };
    }
    default: return null;
  }
};

/** Start-of-frame markers carry the size; C4, C8 and CC share the range but are other segments. */
function isFrameMarker(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

const jpeg: Reader = (bytes) => {
  if (bytes.byteLength < 4 || bytes.getUint16(0) !== 0xffd8) return null;
  const app: JpegAppInfo = { sawJfif: false, adobeTransform: undefined, orientation: undefined };
  let offset = 2;
  while (offset + 9 <= bytes.byteLength) {
    // Stray bytes between segments are skipped, as libjpeg skips them.
    if (bytes.getUint8(offset) !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes.getUint8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
    } else if (isFrameMarker(marker)) {
      const { orientation } = app;
      return {
        width: bytes.getUint16(offset + 7), height: bytes.getUint16(offset + 5),
        ...(orientation !== undefined && orientation >= 2 && orientation <= 8 && { orientation }),
      };
    } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
    } else {
      const end = offset + 2 + bytes.getUint16(offset + 2);
      if (marker === 0xe1 && end <= bytes.byteLength) {
        readAppSegment(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), marker, offset + 4, end, app);
      }
      offset = end;
    }
  }
  return null;
};

const READERS: ReadonlyArray<readonly [ImageFormat, Reader]> = [['png', png], ['jpeg', jpeg], ['webp', webp], ['gif', gif], ['bmp', bmp]];

/**
 * Format and pixel size of an encoded image, read from its header without
 * decoding it, or null for formats it does not know (SVG, AVIF) or a truncated header.
 */
export async function imageHeader(blob: Blob): Promise<ImageHeader | null> {
  for (let length = HEADER_BYTES; ; length *= 16) {
    const bytes = new DataView(await blob.slice(0, length).arrayBuffer());
    const header = headerOf(bytes);
    // A JPEG's frame header may lie past the metadata a camera or Photoshop writes first: read further until it is found,
    // or until a slice comes back short, which is the file's end whatever `size` says.
    if (header || bytes.byteLength < length || length >= blob.size || !isJpegStart(bytes)) return header;
  }
}

const isJpegStart = (bytes: DataView): boolean => bytes.byteLength >= 2 && bytes.getUint16(0) === 0xffd8;

/** `imageHeader` of bytes already read, which begin with the image's header. */
export function headerOf(bytes: DataView): ImageHeader | null {
  for (const [format, read] of READERS) {
    const size = read(bytes);
    if (size) return size.width > 0 && size.height > 0 ? { format, ...size } : null;
  }
  return null;
}

/**
 * The MIME type of a derived picture's bytes (a thumbnail, a small copy), read from them: such a
 * picture is a WebP, or a PNG where the platform cannot encode WebP. Bytes it does not know read as WebP.
 */
export function imageMimeType(bytes: ArrayBuffer): string {
  return `image/${headerOf(new DataView(bytes))?.format ?? 'webp'}`;
}

/** Pixel size of an encoded image, read from its header; see `imageHeader`. */
export async function imageDimensions(blob: Blob): Promise<Size | null> {
  const header = await imageHeader(blob);
  return header && { width: header.width, height: header.height };
}
