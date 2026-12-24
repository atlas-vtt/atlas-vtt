import { headerOf } from '../../imageProcessing/imageDimensions';
import { toBase64 } from '../../utils/base64';
import { sha256 } from '../../utils/hashing';
import { extensionOf, formatOf } from '../../utils/assetFormats';
import { IMAGE_MIME_TYPES, MAX_PARTS, PART_BYTES, type GmMessage } from '../protocol/index.ts';

/**
 * A message as it goes out: itself while its JSON fits one frame, else in `part` messages of at
 * most `PART_BYTES` of its UTF-8 text each (a scene's walls may run to megabytes). None for a
 * message of more than `MAX_PARTS` parts, which no client puts together.
 */
export function messageParts(body: GmMessage, id: () => string): GmMessage[] {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  if (bytes.length <= PART_BYTES) return [body];
  const count = Math.ceil(bytes.length / PART_BYTES);
  if (count > MAX_PARTS) return [];
  const partId = id();
  return Array.from({ length: count }, (_, index) => ({
    t: 'part' as const, id: partId, index, count, data: toBase64(bytes.subarray(index * PART_BYTES, (index + 1) * PART_BYTES)),
  }));
}

/** The messages of a player's book that say all there is of their kind, so a newer one takes the place of an older. */
const WHOLE: ReadonlySet<GmMessage['t']> = new Set(['book', 'book-bag', 'book-party']);

/** What a message to the players is put into the queue as. */
export interface OutgoingMessage {
  /** Its parts, each as an entry of a `sends` frame. */
  readonly entries: readonly string[];
  /** It as JSON, as it is written in a frame, or on its own where it goes in parts. */
  readonly text: string;
  /** Whether it is of the players' books, which go behind the table's other messages and in order among themselves. */
  readonly isBook: boolean;
  /** What a newer one of its kind to the same player replaces it by. */
  readonly key?: string;
}

/** Makes messages ready to go: one that goes to several players in turn is written out and cut into parts once. */
export function messageWriter(id: () => string): (body: GmMessage, to: string) => OutgoingMessage {
  let last: { readonly body: GmMessage; readonly parts: readonly string[] } | null = null;
  return (body, to) => {
    if (last?.body !== body) last = { body, parts: messageParts(body, id).map((part) => JSON.stringify(part)) };
    const entries = last.parts.map((part) => `{"to":${JSON.stringify(to)},"body":${part}}`);
    const [only] = entries;
    return {
      entries, text: entries.length === 1 && only !== undefined ? only : JSON.stringify(body),
      isBook: body.t.startsWith('book'), ...(WHOLE.has(body.t) && { key: `${to}\n${body.t}` }),
    };
  };
}

/** SHA-256 of bytes, in lowercase hex. */
export function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return sha256(bytes);
}

/** The image type a vault path names by its extension (Atlas's formats), or null for a type players cannot be sent. */
export function imageMimeType(path: string): string | null {
  const mime = formatOf(extensionOf(path))?.mime;
  return mime !== undefined && IMAGE_MIME_TYPES.includes(mime) ? mime : null;
}

const ascii = (bytes: Uint8Array, from: number, to: number): string => String.fromCharCode(...bytes.subarray(from, to));

/** The image type an image's bytes say it has, or null for bytes of a type players cannot be sent (or no image). */
export function imageMimeOfBytes(bytes: Uint8Array): string | null {
  if (ascii(bytes, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(bytes, 8, 12))) return 'image/avif';
  const format = headerOf(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength))?.format;
  const mime = format === undefined ? null : `image/${format}`;
  return mime !== null && IMAGE_MIME_TYPES.includes(mime) ? mime : null;
}
