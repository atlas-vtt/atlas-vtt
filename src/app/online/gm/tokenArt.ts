import { VIDEO_MIME_TYPES, type AssetRef } from '../protocol/index.ts';
import { extensionOf, mimeTypeIn } from '../../utils/assetFormats';
import { ArtRefs, RefsByPath } from './artRefs.ts';
import { ASSET_USES, type AssetStoring } from './assets/assetUses.ts';
import type { VaultImage } from './TokenShare.ts';

/** The type a token's art plays as where it is a video players can be sent, or null. */
export function tokenVideoMime(path: string): string | null {
  const mime = mimeTypeIn('token-video', extensionOf(path));
  return mime !== undefined && VIDEO_MIME_TYPES.includes(mime) ? mime : null;
}

/**
 * A token video's own file by the id the store keeps it under (`tokenVideo`: as large as Atlas plays
 * one); null for art that is no video, a file too large, or one the store does not keep: players keep its still.
 */
export async function readTokenVideo(stored: AssetStoring | undefined, path: string): Promise<AssetRef | null> {
  const mime = tokenVideoMime(path);
  if (mime === null || stored === undefined) return null;
  return stored.fileRef(path, mime, ASSET_USES.tokenVideo);
}

/**
 * The art of the tokens players see, by vault path: the still every page draws (`art`, a video's first
 * frame), and the video itself where the art is one (`video`), each worked out once in the background.
 */
export class TokenArtRefs {
  private readonly stills: ArtRefs;
  private readonly videos: RefsByPath;

  constructor(readImage: (path: string) => Promise<VaultImage | null>, read: () => void, stored?: AssetStoring) {
    this.stills = new ArtRefs(readImage, read, stored);
    this.videos = new RefsByPath((path) => readTokenVideo(stored, path), read);
  }

  art(path: string): AssetRef | null {
    return this.stills.get(path);
  }

  video(path: string): AssetRef | null {
    return tokenVideoMime(path) === null ? null : this.videos.get(path);
  }

  /** Whether the still of `path` is being worked out: `art` answers null meanwhile, as it does for none. */
  pending(path: string): boolean {
    return this.stills.pending(path);
  }

  /** Forgets every path: a new scene reads its art afresh. */
  clear(): void {
    this.stills.clear();
    this.videos.clear();
  }
}
