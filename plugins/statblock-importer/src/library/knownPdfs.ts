import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { BookFiles } from '../store/bookFiles';
import type { PdfDocInfo } from '../source/pdfTypes';
import { parseDocInfo } from './docInfoParse';

/** A vault file as Obsidian last saw it. A file at the same path, of the same size and changed at the same time, is taken to be the same PDF. */
export interface FileStamp {
  readonly path: string;
  readonly size: number;
  readonly mtime: number;
}

export function sameStamp(a: FileStamp | null, b: FileStamp | null): boolean {
  return a !== null && b !== null && a.path === b.path && a.size === b.size && a.mtime === b.mtime;
}

/** What a PDF was found to be when it was last opened in full, and the file it was opened from. */
export interface KnownPdf {
  readonly version: 1;
  readonly file: FileStamp;
  readonly info: PdfDocInfo;
}

function parsedStamp(value: unknown): FileStamp | null {
  if (!isPlainRecord(value) || typeof value.path !== 'string' || typeof value.size !== 'number' || typeof value.mtime !== 'number') return null;
  return { path: value.path, size: value.size, mtime: value.mtime };
}

export function parseKnownPdf(text: string, sha256: string): KnownPdf | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== 1) return null;
  const file = parsedStamp(raw.file);
  const info = parseDocInfo(raw.info, sha256);
  return file && info && info.byteLength === file.size ? { version: 1, file, info } : null;
}

interface KnownCache {
  readonly values: Map<string, KnownPdf | null>;
  readonly versions: Map<string, number>;
}

const knownCaches = new WeakMap<BookFiles<KnownPdf>, KnownCache>();

function cacheFor(files: BookFiles<KnownPdf>): KnownCache {
  const existing = knownCaches.get(files);
  if (existing) return existing;
  const cache: KnownCache = { values: new Map(), versions: new Map() };
  const bump = (sha256: string): void => { cache.versions.set(sha256, (cache.versions.get(sha256) ?? 0) + 1); };
  files.onWritten((known) => {
    bump(known.info.sha256);
    cache.values.set(known.info.sha256, known);
  });
  files.onRemoved((sha256) => {
    bump(sha256);
    cache.values.delete(sha256);
  });
  knownCaches.set(files, cache);
  return cache;
}

/**
 * The book's PDF as last opened in full, where its file is still the one it was opened from: a PDF whose file has not
 * changed since opens on what was found then, without hashing its bytes or sampling its pages again.
 */
export async function knownInfo(files: BookFiles<KnownPdf>, sha256: string, file: FileStamp | null): Promise<PdfDocInfo | null> {
  if (!file) return null;
  const cache = cacheFor(files);
  if (cache.values.has(sha256)) {
    const cached = cache.values.get(sha256) ?? null;
    return cached && sameStamp(cached.file, file) ? cached.info : null;
  }
  const version = cache.versions.get(sha256) ?? 0;
  const known = await files.read(sha256);
  if ((cache.versions.get(sha256) ?? 0) === version) cache.values.set(sha256, known);
  return known && sameStamp(known.file, file) ? known.info : null;
}

/** Keeps what the PDF was found to be, opened in full from `file`. */
export function keepKnown(files: BookFiles<KnownPdf>, file: FileStamp, info: PdfDocInfo): Promise<void> {
  cacheFor(files);
  return files.write({ version: 1, file, info }).catch((error: unknown) => console.error('[Atlas Books] The PDF summary could not be written', error));
}
