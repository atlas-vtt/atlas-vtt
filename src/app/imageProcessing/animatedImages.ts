/** How many frames an image's header says it holds; `unknown` where the bytes end before it says. */
type Frames = 'one' | 'many' | 'unknown';

/** The bytes a file's header is first read from: a PNG's chunks before its image data, a WebP's first chunk. */
const HEAD_BYTES = 64 * 1024;

const ascii = (bytes: Uint8Array, at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length));

/** The size of a GIF colour table its flags announce, in bytes; none without one. */
const colourTable = (flags: number): number => ((flags & 0x80) !== 0 ? 3 * (1 << ((flags & 0x07) + 1)) : 0);

/** Where the sub-blocks starting at `at` end, past their empty terminator; null where the bytes end first. */
function pastSubBlocks(bytes: Uint8Array, at: number): number | null {
  for (let next = at; next < bytes.length; next += 1 + (bytes[next] ?? 0)) {
    if (bytes[next] === 0) return next + 1;
  }
  return null;
}

/** A GIF's frames, counted up to the second: its loop extension says nothing, since a still may carry one too. */
function gifFrames(bytes: Uint8Array): Frames {
  let images = 0;
  for (let at: number | null = 13 + colourTable(bytes[10] ?? 0); at !== null && at < bytes.length;) {
    const block = bytes[at];
    if (block === 0x21) at = pastSubBlocks(bytes, at + 2);
    else if (block === 0x2c) {
      if (++images > 1) return 'many';
      at = at + 10 > bytes.length ? null : pastSubBlocks(bytes, at + 11 + colourTable(bytes[at + 9] ?? 0));
    } else return 'one';
  }
  return 'unknown';
}

/** A PNG with an animation chunk before its image data (APNG). */
function pngFrames(bytes: Uint8Array): Frames {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 8 <= bytes.length; at += 12 + view.getUint32(at)) {
    const type = ascii(bytes, at + 4, 4);
    if (type === 'acTL') return 'many';
    if (type === 'IDAT') return 'one';
  }
  return 'unknown';
}

function framesOf(bytes: Uint8Array): Frames {
  if (ascii(bytes, 0, 4) === 'GIF8') return gifFrames(bytes);
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    if (bytes.length < 21) return 'unknown';
    return ascii(bytes, 12, 4) === 'VP8X' && ((bytes[20] ?? 0) & 0x02) !== 0 ? 'many' : 'one';
  }
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG') return pngFrames(bytes);
  return 'one';
}

/**
 * Whether the whole bytes of an image hold an animation, read from its header alone: a GIF of more
 * than one frame, a WebP whose extended header has the animation flag, a PNG with an animation chunk
 * before its image data (APNG). A still answers false without being decoded twice.
 */
export function isAnimatedImage(buffer: ArrayBuffer): boolean {
  return framesOf(new Uint8Array(buffer)) === 'many';
}

/** `isAnimatedImage` of a file, reading its head and the rest only where the head does not tell (a GIF's frames). */
export async function isAnimatedImageFile(file: Blob): Promise<boolean> {
  const frames = framesOf(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (frames !== 'unknown' || file.size <= HEAD_BYTES) return frames === 'many';
  return isAnimatedImage(await file.arrayBuffer());
}
