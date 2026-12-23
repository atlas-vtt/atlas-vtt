import type { AssetRef } from '../../protocol/index.ts';
import type { PictureRef } from '../../../tokenLooks/shownLook';
import { ArtRefs, RefsByPath, type FileStamp } from '../artRefs.ts';
import type { AssetStoring } from '../assets/assetUses.ts';
import { readTokenVideo, tokenVideoMime } from '../tokenArt.ts';
import type { VaultImage } from '../TokenShare.ts';

/** A look's picture as players are sent it: null where it cannot be sent, undefined while it is being read. */
export type PictureOf = (picture: PictureRef, moving: boolean) => AssetRef | null | undefined;

/**
 * The pictures of the looks players see, by vault path, as the token art goes: a still read and stored by its hash
 * (`ArtRefs`), a moving one that is a video as the store keeps token videos; each worked out once in the background,
 * `read` told when one is, and again once its file changed (`stamp`). A built-in ring's picture is never sent: pages hold their own.
 */
export class LookPictures {
  private readonly stills: ArtRefs;
  private readonly videos: RefsByPath;

  constructor(readImage: (path: string) => Promise<VaultImage | null>, read: () => void, stored?: AssetStoring, stamp?: FileStamp) {
    this.stills = new ArtRefs(readImage, read, stored, stamp);
    this.videos = new RefsByPath((path) => readTokenVideo(stored, path), read, stamp);
  }

  readonly of: PictureOf = (picture, moving) => {
    if (picture.kind !== 'vault') return null;
    const refs = moving && tokenVideoMime(picture.path) !== null ? this.videos : this.stills;
    const ref = refs.get(picture.path);
    return ref === null && refs.pending(picture.path) ? undefined : ref;
  };

  /** Forgets the pictures whose file changed since they were read, which are read again; whether there was one. */
  stale(): boolean {
    const stills = this.stills.stale();
    return this.videos.stale() || stills;
  }

  /** Forgets every path: a new scene, or a store that hands references another way now, reads them afresh. */
  clear(): void {
    this.stills.clear();
    this.videos.clear();
  }
}
