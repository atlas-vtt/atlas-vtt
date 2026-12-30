import { normalizePath, TFile, type App } from 'obsidian';
import { isAnimatedImage } from '../imageProcessing/animatedImages';
import { safeRelative } from '../soundLibrary/soundPaths';
import { isArrayBuffer, isRecord } from '../utils/guards';
import { apiError } from './apiError';
import { PICTURE_LIMITS } from './apiLookTypes';

/** A picture another plugin handed in, checked and its bytes copied: new bytes, or a file of the vault. */
export type PictureSource =
  | { readonly kind: 'bytes'; readonly data: ArrayBuffer; readonly extension: string }
  | { readonly kind: 'path'; readonly path: string; /** Refuses the file's bytes where the slot does not take them. */ readonly check: (data: ArrayBuffer) => void };

/** What a slot takes: a still only (a ring's picture, shape and background), or any picture. */
type PictureKind = 'still' | 'any';

const ASCII = (bytes: Uint8Array, from: number, text: string): boolean => [...text].every((char, index) => bytes[from + index] === char.charCodeAt(0));

/** The file extension of the picture `data` holds, read from its first bytes; null for none the API takes. */
function extensionOf(data: ArrayBuffer): string | null {
  const bytes = new Uint8Array(data, 0, Math.min(16, data.byteLength));
  if (bytes[0] === 0x89 && ASCII(bytes, 1, 'PNG')) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg';
  if (ASCII(bytes, 0, 'GIF8')) return 'gif';
  if (ASCII(bytes, 0, 'RIFF') && ASCII(bytes, 8, 'WEBP')) return 'webp';
  if (ASCII(bytes, 4, 'ftypavi')) return 'avif';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
  return null;
}

const VAULT_PICTURES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'webm']);

/** Whether a picture of this extension moves: a video. GIF and WebP may, which only their bytes tell. */
const isMovingExtension = (extension: string): boolean => extension === 'webm';

/** Refuses `data` for the slot `field` of `call`: one that moves where it takes a still (`kind`), or more bytes than `PICTURE_LIMITS`. */
export function checkPicture(call: string, field: string, data: ArrayBuffer, extension: string, kind: PictureKind): void {
  const moving = isMovingExtension(extension) || isAnimatedImage(data);
  if (moving && kind === 'still') throw apiError(call, `${field} is a moving picture; it takes a still one.`);
  checkSize(call, field, data.byteLength, moving);
}

function checkSize(call: string, field: string, bytes: number, moving: boolean): void {
  const limit = moving ? PICTURE_LIMITS.moving : PICTURE_LIMITS.still;
  if (bytes > limit) throw apiError(call, `${field} has ${bytes} bytes, more than ${limit}.`);
}

/**
 * `value` as a picture: bytes are copied at once, so the caller may reuse its buffer, and must be a PNG, JPEG, WebP,
 * AVIF, GIF or WebM within `PICTURE_LIMITS`; a path must name a picture file of the vault, whose bytes are held to the
 * same as they are read (`pictureBytes`). Throws for anything else.
 */
export function readPicture(app: App, call: string, field: string, value: unknown, kind: PictureKind): PictureSource {
  if (isArrayBuffer(value)) {
    const extension = extensionOf(value);
    if (!extension) throw apiError(call, `${field} is no PNG, JPEG, WebP, AVIF, GIF or WebM.`);
    checkPicture(call, field, value, extension, kind);
    return { kind: 'bytes', data: value.slice(0), extension };
  }
  const path: unknown = isRecord(value) ? value.path : undefined;
  const safe = typeof path === 'string' ? safeRelative(normalizePath(path)) : null;
  const file = safe ? app.vault.getFileByPath(safe) : null;
  const extension = file?.extension.toLowerCase() ?? '';
  if (!(file instanceof TFile) || !VAULT_PICTURES.has(extension)) throw apiError(call, `${field} is no picture's bytes and names no picture of the vault.`);
  // Before a file no slot takes is read.
  checkSize(call, field, file.stat.size, kind === 'any');
  return { kind: 'path', path: file.path, check: (data) => checkPicture(call, field, data, extension, kind) };
}

/** The bytes and kind of a picture, read from the vault where it is one there; throws where the slot does not take them. */
export async function pictureBytes(app: App, source: PictureSource): Promise<{ data: ArrayBuffer; extension: string }> {
  if (source.kind === 'bytes') return source;
  const file = app.vault.getFileByPath(source.path);
  if (!file) throw new Error(`${source.path} is gone`);
  const data = await app.vault.readBinary(file);
  source.check(data);
  return { data, extension: file.extension.toLowerCase() };
}
