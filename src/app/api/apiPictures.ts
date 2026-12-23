import { normalizePath, TFile, type App } from 'obsidian';
import { isAnimatedImage } from '../imageProcessing/animatedImages';
import { writeLookPicture } from '../services/storedArt';
import { trashVaultItems } from '../utils/trashVaultItem';
import { storedArtExtension } from '../services/assetImageFiles';
import type { VellumKeeper } from '../ringPanel/vellum/vellumJob';
import { safeRelative } from '../soundLibrary/soundPaths';
import { isArrayBuffer, isRecord } from '../utils/guards';
import { apiError } from './apiError';
import { PICTURE_LIMITS } from './apiLookTypes';

/** A picture another plugin handed in, checked and its bytes copied: new bytes, or a file of the vault. */
export type PictureSource =
  | { readonly kind: 'bytes'; readonly data: ArrayBuffer; readonly extension: string; readonly mime: string }
  | {
    readonly kind: 'path';
    readonly path: string;
    /** For a slot that takes a still: refuses a file of the vault that moves, which only its bytes tell (`checkStills`). */
    readonly checkStill?: () => Promise<void>;
  };

/** What a slot takes: a still only (a ring's picture, shape and background, a look's background, mask and effect), or any picture. */
export type PictureKind = 'still' | 'any';

const ASCII = (bytes: Uint8Array, from: number, text: string): boolean => [...text].every((char, index) => bytes[from + index] === char.charCodeAt(0));

/** The kind of picture `data` holds, read from its first bytes; null for none the API takes. */
function formatOf(data: ArrayBuffer): { extension: string; mime: string } | null {
  const bytes = new Uint8Array(data, 0, Math.min(16, data.byteLength));
  if (bytes[0] === 0x89 && ASCII(bytes, 1, 'PNG')) return { extension: 'png', mime: 'image/png' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { extension: 'jpg', mime: 'image/jpeg' };
  if (ASCII(bytes, 0, 'GIF8')) return { extension: 'gif', mime: 'image/gif' };
  if (ASCII(bytes, 0, 'RIFF') && ASCII(bytes, 8, 'WEBP')) return { extension: 'webp', mime: 'image/webp' };
  if (ASCII(bytes, 4, 'ftypavi')) return { extension: 'avif', mime: 'image/avif' };
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return { extension: 'webm', mime: 'video/webm' };
  return null;
}

const VAULT_PICTURES = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'webm']);
/** The kinds of picture file that may move or not, which only their bytes tell. */
const MAYBE_MOVING = new Set(['png', 'gif', 'webp']);

/** Whether a picture of this extension moves: a video. GIF and WebP may, which only their bytes tell. */
export const isMovingExtension = (extension: string): boolean => extension === 'webm';

/**
 * `value` as a picture: bytes are copied at once, so the caller may reuse its buffer, and must be a PNG, JPEG, WebP,
 * AVIF, GIF or WebM within `PICTURE_LIMITS`; a path must name a picture file of the vault. A slot that takes a still
 * (`kind`) refuses one that moves. Throws for anything else.
 */
export function readPicture(app: App, call: string, field: string, value: unknown, kind: PictureKind): PictureSource {
  const moves = (): never => { throw apiError(call, `${field} is a moving picture; it takes a still one.`); };
  if (isArrayBuffer(value)) {
    const format = formatOf(value);
    if (!format) throw apiError(call, `${field} is no PNG, JPEG, WebP, AVIF, GIF or WebM.`);
    const moving = isMovingExtension(format.extension) || isAnimatedImage(value);
    if (moving && kind === 'still') moves();
    const limit = moving ? PICTURE_LIMITS.moving : PICTURE_LIMITS.still;
    if (value.byteLength > limit) throw apiError(call, `${field} has ${value.byteLength} bytes, more than ${limit}.`);
    return { kind: 'bytes', data: value.slice(0), ...format };
  }
  const path: unknown = isRecord(value) ? value.path : undefined;
  const safe = typeof path === 'string' ? safeRelative(normalizePath(path)) : null;
  const file = safe ? app.vault.getFileByPath(safe) : null;
  const extension = file?.extension.toLowerCase() ?? '';
  if (!(file instanceof TFile) || !VAULT_PICTURES.has(extension)) throw apiError(call, `${field} is no picture's bytes and names no picture of the vault.`);
  if (kind === 'still' && isMovingExtension(extension)) moves();
  const checkStill = kind === 'still' && MAYBE_MOVING.has(extension)
    ? async (): Promise<void> => { if (isAnimatedImage(await app.vault.readBinary(file))) moves(); }
    : undefined;
  return { kind: 'path', path: file.path, ...(checkStill && { checkStill }) };
}

/** Refuses, before anything is written, a file of the vault among `sources` that moves where a still was asked for. */
export async function checkStills(sources: Iterable<PictureSource>): Promise<void> {
  for (const source of sources) if (source.kind === 'path') await source.checkStill?.();
}

/** The bytes and kind of a picture, read from the vault where it is one there. */
export async function pictureBytes(app: App, source: PictureSource): Promise<{ data: ArrayBuffer; extension: string }> {
  if (source.kind === 'bytes') return source;
  const file = app.vault.getFileByPath(source.path);
  if (!file) throw new Error(`${source.path} is gone`);
  return { data: await app.vault.readBinary(file), extension: file.extension.toLowerCase() };
}

/**
 * The pictures one call writes into Atlas's assets folder: each new one written once, a vault picture named where it is;
 * `discard` trashes what was written, for a call that failed after it.
 */
export class WrittenPictures {
  private readonly written: string[] = [];

  constructor(private readonly app: App, private readonly name: string) {}

  /** The vault path the look names for `source`. */
  async path(source: PictureSource): Promise<string> {
    if (source.kind === 'path') return source.path;
    const path = await writeLookPicture(this.app, this.name, source.data, source.extension);
    this.written.push(path);
    return path;
  }

  /** Keeps a vellum the call makes as one of its pictures, so a call that fails after it takes it back too. */
  readonly vellums: VellumKeeper = {
    keep: async (name, picture) => {
      const bytes = await picture.arrayBuffer();
      const path = await writeLookPicture(this.app, name, bytes, storedArtExtension(bytes));
      this.written.push(path);
      return path;
    },
    letGo: async (path) => {
      const index = this.written.indexOf(path);
      if (index >= 0) await this.takeBack(this.written.splice(index, 1));
    },
  };

  async discard(): Promise<void> {
    await this.takeBack(this.written.splice(0));
  }

  private async takeBack(paths: readonly string[]): Promise<void> {
    const files = paths.flatMap((path) => this.app.vault.getFileByPath(path) ?? []);
    await trashVaultItems(this.app, files, (file, error) => {
      if (error) console.error('[AtlasApi] Could not take back a picture of a failed call:', file.path, error);
    });
  }
}
