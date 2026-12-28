import type JSZip from 'jszip';
import { readRing } from '../../tokenLooks/readLook';
import type { Ring } from '../../tokenLooks/lookTypes';
import { isRecord } from '../../utils/guards';
import { sha256 } from '../../utils/hashing';
import type { StoredRecord } from '../recordFiles/recordLayout';

/** A picture of a carried ring: its name beside the ring's file, and the SHA-256 of its bytes. */
export interface BundleRingFile {
  name: string;
  sha256: string;
}

/**
 * A ring of the vault's own that the bundle's looks name. Rings travel in the manifest and their
 * pictures outside `files/`, so an Atlas that knows no rings passes them by and shows the tokens with
 * their plain ring; built-in rings are only named. Placed by id on import (`ringImport.ts`).
 */
export interface BundleRing {
  /** The ring as its file holds it. */
  record: StoredRecord;
  /** The pictures its record names, packed at `ringZipPath`. */
  files: BundleRingFile[];
}

/** Where a carried ring's picture lies in the zip: a folder per ring, so no two rings' names meet. */
export const ringZipPath = (id: string, name: string): string => `rings/${id}/${name}`;

/** The fields of a ring that name a picture beside its file. */
export const RING_PICTURE_FIELDS = ['picture', 'animation', 'background', 'shape'] as const satisfies ReadonlyArray<keyof Ring>;

/** More rings than any collection wears; a bundle's beyond them are passed by. */
const MAX_RINGS = 256;

/**
 * An id a carried ring may have: it names the ring's file and is written into the vault's looks, so it
 * is a plain id (`ring_1766…_k3x9q`), never a path and never a built-in ring's (`atlas:iron`).
 */
export const isCarriedRingId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id);

const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** A picture name beside the rings: one file name, no way out of the folder, never a ring's file. */
const isPictureName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && !/[/\\]/.test(value) && !value.startsWith('.')
  && ![...value].some((character) => character.charCodeAt(0) < 0x20) && !value.toLowerCase().endsWith('.json');

/** The names of the pictures a ring's record gives, each once. */
export function ringPictureNames(record: StoredRecord): string[] {
  return [...new Set(RING_PICTURE_FIELDS.flatMap((field) => (typeof record[field] === 'string' ? [record[field]] : [])))];
}

function readBundleRing(value: unknown): BundleRing | null {
  const listed: unknown = isRecord(value) ? value.files : null;
  if (!isRecord(value) || !isRecord(value.record) || !Array.isArray(listed)) return null;
  const record = value.record as StoredRecord;
  if (!isCarriedRingId(record.id) || !readRing(record)) return null;
  const names = ringPictureNames(record);
  if (!names.every(isPictureName)) return null;
  const files = names.map((name) => listed.find((file: unknown) => isRecord(file) && file.name === name && isSha(file.sha256)) as BundleRingFile | undefined);
  return files.every((file) => file !== undefined) ? { record, files: files.map(({ name, sha256: hash }) => ({ name, sha256: hash })) } : null;
}

/**
 * The rings a manifest carries that this version can take in: each a ring (`readRing`) with a plain id,
 * picture names inside the rings folder and a checksum for each, every id once. Anything else is
 * passed by, as an Atlas without rings passes all of them: the tokens that name it show the default ring.
 */
export function bundleRings(manifest: unknown): BundleRing[] {
  const listed = isRecord(manifest) && Array.isArray(manifest.rings) ? manifest.rings.slice(0, MAX_RINGS) : [];
  const rings = new Map<string, BundleRing>();
  for (const entry of listed) {
    const ring = readBundleRing(entry);
    if (ring && !rings.has(ring.record.id)) rings.set(ring.record.id, ring);
  }
  return [...rings.values()];
}

/** The pictures of `rings` that are missing from the zip or do not match their checksums, by their zip path. */
export async function damagedRingFiles(zip: JSZip, rings: readonly BundleRing[]): Promise<string[]> {
  const damaged: string[] = [];
  for (const { record, files } of rings) {
    for (const file of files) {
      const path = ringZipPath(record.id, file.name);
      const entry = zip.file(path);
      if (!entry || await sha256(await entry.async('arraybuffer')) !== file.sha256) damaged.push(path);
    }
  }
  return damaged;
}
