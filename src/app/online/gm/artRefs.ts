import type { AssetRef } from '../protocol/index.ts';
import { ASSET_USES, type AssetStoring } from './assets/assetUses.ts';
import { isVideoMapPath } from '../../pixi/mosaicCanvas/video/videoMapFiles';
import type { VaultImage } from './TokenShare.ts';

/** A path's reference, or `reading` while its read is under way; `stamp` is what its file was as the read began. */
interface RefEntry {
  readonly ref: AssetRef | null | 'reading';
  readonly stamp: string | null;
}

/** What tells a vault file's bytes apart from those it held before (they change together), or null where it is missing. */
export type FileStamp = (path: string) => string | null;

/**
 * References by vault path as players are sent them: worked out once, in the background, by `refOf`.
 * A path asked for the first time is null until it has been; `read` hears when it has, also where none came of it.
 * With `stamp`, a path whose file changed since is read again (`stale`).
 */
export class RefsByPath {
  private readonly refs = new Map<string, RefEntry>();

  constructor(private readonly refOf: (path: string) => Promise<AssetRef | null>, private readonly read: () => void, private readonly stamp?: FileStamp) {}

  /** The reference of a path, or null while it is being worked out, or where there is none players can be sent. */
  get(path: string): AssetRef | null {
    const entry = this.refs.get(path);
    if (entry !== undefined) return entry.ref === 'reading' ? null : entry.ref;
    const reading: RefEntry = { ref: 'reading', stamp: this.stamp?.(path) ?? null };
    this.refs.set(path, reading);
    void this.refOf(path).catch(() => null).then((ref) => {
      // A read the path was forgotten or read anew since tells nothing.
      if (this.refs.get(path) !== reading) return;
      this.refs.set(path, { ref, stamp: reading.stamp });
      this.read();
    });
    return null;
  }

  /** Whether a path's reference is still being worked out: `get` answers null meanwhile, as it does for none. */
  pending(path: string): boolean {
    return this.refs.get(path)?.ref === 'reading';
  }

  /** Forgets every path whose file changed since its read began, so it is read again; whether there was one. */
  stale(): boolean {
    const { stamp } = this;
    if (stamp === undefined) return false;
    let changed = false;
    for (const [path, entry] of this.refs) {
      if (entry.stamp === stamp(path)) continue;
      this.refs.delete(path);
      changed = true;
    }
    return changed;
  }

  /** Forgets every path: a new scene reads its references afresh. */
  clear(): void {
    this.refs.clear();
  }
}

/** A video's still is a generated PNG. Giving the store its vault path would hash and upload the video in its place. */
export async function readArtRef(path: string, readImage: (path: string) => Promise<VaultImage | null>, stored?: AssetStoring): Promise<AssetRef | null> {
  const image = await readImage(path);
  if (image === null || stored === undefined) return null;
  return stored.refOf(image.bytes, image.mime, ASSET_USES.art, isVideoMapPath(path) ? undefined : path);
}

/**
 * Artwork by vault path as players are sent it: read and hashed once, in the background, by the id the
 * store keeps it under (`stored`); none where the store does not.
 */
export class ArtRefs extends RefsByPath {
  constructor(readImage: (path: string) => Promise<VaultImage | null>, read: () => void, stored?: AssetStoring, stamp?: FileStamp) {
    super((path) => readArtRef(path, readImage, stored), read, stamp);
  }
}
