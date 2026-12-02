/**
 * The picture the fog of a map view shows where it covers (`ViewState.fogLook`): read from the
 * vault when the look names one, laid on the map's rectangle, and let go when the look changes. Until
 * it is read, and where it cannot be (the file is gone, the image is broken), the fog is plain.
 */
import { TFile, type App } from 'obsidian';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../../storeFactory';
import { sameFogLook, shownFogLook, type FogLook, type FogPictureFit } from '../../fog/fogLook';
import type { MapRect } from '../../grid/cellNumbering';
import { deviceProfile } from '../../platform/deviceProfile';
import { decodedSource, decodeImage, imageMimeType, type DecodedImage } from '../decodedImage';
import type { CanvasSource, ImageSource } from 'pixi.js';
import type { FogMeshArt } from './fogEdgeMesh';

/** The longest side a fog picture is read at: a stretched one spans the map, a tiled one repeats. */
export const FOG_PICTURE_SIDE = 4096;

/** Reads a picture of the vault; null where there is none to read. */
export type FogPictureLoader = (path: string) => Promise<DecodedImage | null>;

/** Whether a path names a file of the vault. */
export type FogPictureExists = (path: string) => boolean;

/**
 * The vault's pictures, through the plugin the store holds; none in a store without one. A picture is
 * read no longer than the renderer's largest texture, `textureSide`, where it told one.
 */
export function vaultFogPictures(store: StoreApi<ViewAtlasState>, textureSide: () => number | null): { load: FogPictureLoader; exists: FogPictureExists } {
  const app = (): App | undefined => store.getState().plugin?.app;
  const fileAt = (path: string): TFile | null => {
    const file = app()?.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  };
  const budgetSide = Math.min(FOG_PICTURE_SIDE, deviceProfile().budgets.fogCanvasSide);
  return {
    exists: (path) => fileAt(path) !== null,
    load: async (path) => {
      const file = fileAt(path);
      const vault = app()?.vault;
      if (!file || !vault) return null;
      return decodeImage(await vault.readBinary(file), imageMimeType(file.extension), Math.min(budgetSide, textureSide() ?? Infinity));
    },
  };
}

/** Where one picture lies on the map in world pixels: over the map's rectangle, or one tile of it from its corner. */
export function fogArtRect(fit: FogPictureFit, map: MapRect, picture: { readonly width: number; readonly height: number }): [number, number, number, number] {
  if (fit.mode === 'stretch') return [map.x, map.y, Math.max(map.width, 1), Math.max(map.height, 1)];
  return [map.x, map.y, Math.max(picture.width * fit.scale, 1), Math.max(picture.height * fit.scale, 1)];
}

export interface FogArtDeps {
  readonly store: StoreApi<ViewAtlasState>;
  readonly pictures: { readonly load: FogPictureLoader; readonly exists: FogPictureExists };
  /** The map image in world space, read at every render. */
  readonly mapRect: () => MapRect | null;
  /** The picture the fog shows now; null for plain fog. */
  readonly changed: (art: FogMeshArt | null) => void;
}

function drop({ source, image }: Pick<ShownPicture, 'source' | 'image'>): void {
  source.destroy();
  if (image instanceof ImageBitmap) image.close();
}

const addressFor = (fit: FogPictureFit): 'repeat' | 'clamp-to-edge' => (fit.mode === 'tile' ? 'repeat' : 'clamp-to-edge');

/** A picture read for the fog: its texture, and how it lies on the map now. */
interface ShownPicture {
  readonly path: string;
  readonly source: ImageSource | CanvasSource;
  readonly image: DecodedImage;
  fit: FogPictureFit;
}

export class FogArt {
  private look: FogLook | null = null;
  private shown: ShownPicture | null = null;
  /** Counts the looks asked for, so a picture read for a look that has gone is dropped. */
  private asked = 0;
  private readonly unsubscribe: () => void;

  constructor(private readonly deps: FogArtDeps) {
    this.follow(deps.store.getState().fogLook);
    this.unsubscribe = deps.store.subscribe((state) => this.follow(state.fogLook));
  }

  destroy(): void {
    this.unsubscribe();
    this.asked++;
    this.release();
  }

  private follow(next: FogLook): void {
    if (this.look && sameFogLook(this.look, next)) return;
    this.look = next;
    const asked = ++this.asked;
    const look = shownFogLook(next, this.deps.pictures.exists);
    if (look.kind === 'plain') {
      this.release();
      return;
    }
    // The same picture laid another way (a tile size being dragged) is not read again
    if (this.shown?.path === look.path) {
      this.refit(this.shown, look.fit);
      return;
    }
    void this.deps.pictures.load(look.path).catch(() => null).then((image) => {
      if (asked !== this.asked) {
        if (image instanceof ImageBitmap) image.close();
        return;
      }
      if (!image) {
        this.release();
        return;
      }
      this.show(look.path, image, look.fit);
    });
  }

  private show(path: string, image: DecodedImage, fit: FogPictureFit): void {
    const source = decodedSource(image, { addressMode: addressFor(fit), scaleMode: 'linear', autoGenerateMipmaps: true, alphaMode: 'premultiply-alpha-on-upload' });
    const before = this.shown;
    const shown: ShownPicture = { path, source, image, fit };
    this.shown = shown;
    this.tell(shown);
    if (before) drop(before);
  }

  private refit(shown: ShownPicture, fit: FogPictureFit): void {
    shown.fit = fit;
    shown.source.addressMode = addressFor(fit);
    this.tell(shown);
  }

  private tell(shown: ShownPicture): void {
    const size = { width: shown.image.width, height: shown.image.height };
    this.deps.changed({
      source: shown.source,
      rect: () => fogArtRect(shown.fit, this.deps.mapRect() ?? { x: 0, y: 0, ...size }, size),
    });
  }

  private release(): void {
    if (!this.shown) return;
    this.deps.changed(null);
    drop(this.shown);
    this.shown = null;
  }
}
