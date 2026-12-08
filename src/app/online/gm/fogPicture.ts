import type { AssetRef, SharedFogLook } from '../protocol/index.ts';
import type { FogLook } from '../../fog/fogLook';
import { ASSET_USES, type AssetStoring } from './assets/assetUses.ts';
import type { VaultImage } from './TokenShare.ts';

/**
 * A fog picture as players may be sent it: the image (an SVG or BMP drawn as PNG), its size as the
 * GM's Atlas lays one tile of it on a desktop at scale 1, and `file`, the vault path the bytes are
 * exactly, which the store reads again for the upload (none for a drawn copy).
 */
export interface FogPictureFile {
  readonly image: VaultImage;
  readonly width: number;
  readonly height: number;
  readonly file?: string;
}

interface ReadPicture {
  readonly ref: AssetRef;
  readonly width: number;
  readonly height: number;
}

type Entry = ReadPicture | null | 'reading';

/**
 * The look players are sent of the scene's fog picture (`ViewState.fogLook`): the picture by the id the
 * store keeps it under, never its path or name, and the world size of one tile where it is tiled. A
 * picture is read and hashed once, in the background; until then, where it cannot be read or the store
 * does not keep it, players see plain fog. `read` hears when a picture has been read.
 */
export class FogPicture {
  private readonly pictures = new Map<string, Entry>();

  constructor(
    private readonly readPicture: ((path: string) => Promise<FogPictureFile | null>) | undefined,
    private readonly read: () => void,
    private readonly stored: AssetStoring | undefined,
  ) {}

  /** The look players are sent for `look`; undefined for plain fog. */
  of(look: FogLook | undefined): SharedFogLook | undefined {
    if (look === undefined || look.kind === 'plain') return undefined;
    const picture = this.picture(look.path);
    if (picture === null) return undefined;
    if (look.fit.mode === 'stretch') return { picture: picture.ref };
    // As the GM's view lays it (`fogArtRect`): the picture's size times the scale, at least a pixel.
    return { picture: picture.ref, tile: { width: Math.max(picture.width * look.fit.scale, 1), height: Math.max(picture.height * look.fit.scale, 1) } };
  }

  /** Forgets every picture: what the store keeps may have changed. */
  clear(): void {
    this.pictures.clear();
  }

  private picture(path: string): ReadPicture | null {
    const entry = this.pictures.get(path);
    if (entry !== undefined) return entry === 'reading' ? null : entry;
    this.pictures.set(path, 'reading');
    void this.readOf(path).then((picture) => {
      if (this.pictures.get(path) !== 'reading') return;
      this.pictures.set(path, picture);
      if (picture !== null) this.read();
    });
    return null;
  }

  private async readOf(path: string): Promise<ReadPicture | null> {
    try {
      const file = await this.readPicture?.(path);
      if (file === undefined || file === null || this.stored === undefined) return null;
      const ref = await this.stored.refOf(file.image.bytes, file.image.mime, ASSET_USES.fogPicture, file.file);
      return ref === null ? null : { ref, width: file.width, height: file.height };
    } catch {
      return null;
    }
  }
}
