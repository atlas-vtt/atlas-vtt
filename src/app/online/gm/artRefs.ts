import type { AssetRef } from '../protocol/index.ts';
import { ASSET_USES, type AssetStoring } from './assets/assetUses.ts';
import type { VaultImage } from './TokenShare.ts';

type RefEntry = AssetRef | null | 'reading';

/**
 * References by vault path as players are sent them: worked out once, in the background, by `refOf`.
 * A path asked for the first time is null until it has been; `read` hears when it has.
 */
export class RefsByPath {
  private readonly refs = new Map<string, RefEntry>();

  constructor(private readonly refOf: (path: string) => Promise<AssetRef | null>, private readonly read: () => void) {}

  /** The reference of a path, or null while it is being worked out, or where there is none players can be sent. */
  get(path: string): AssetRef | null {
    const entry = this.refs.get(path);
    if (entry !== undefined) return entry === 'reading' ? null : entry;
    this.refs.set(path, 'reading');
    void this.refOf(path).catch(() => null).then((ref) => {
      if (this.refs.get(path) !== 'reading') return;
      this.refs.set(path, ref);
      if (ref !== null) this.read();
    });
    return null;
  }

  /** Whether a path's reference is still being worked out: `get` answers null meanwhile, as it does for none. */
  pending(path: string): boolean {
    return this.refs.get(path) === 'reading';
  }

  /** Forgets every path: a new scene reads its references afresh. */
  clear(): void {
    this.refs.clear();
  }
}

/**
 * Artwork by vault path as players are sent it: read and hashed once, in the background, by the id the
 * store keeps it under (`stored`); none where the store does not.
 */
export class ArtRefs extends RefsByPath {
  constructor(readImage: (path: string) => Promise<VaultImage | null>, read: () => void, stored?: AssetStoring) {
    super(async (path) => {
      const image = await readImage(path);
      if (image === null || stored === undefined) return null;
      return stored.refOf(image.bytes, image.mime, ASSET_USES.art, path);
    }, read);
  }
}
