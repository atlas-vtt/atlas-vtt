import type { LevelArt } from '../../../levels/artRaster';
import type { LevelStack } from '../../../levels/levelStack';
import type { MapStretch } from '../../../grid/mapStretch';

/** A floor below as its part of the picture is drawn: its map and its roof (vault paths), as the scene places them. */
export interface DrawnFloor {
  readonly background: string | null;
  readonly roof: string | null;
  readonly placement: MapStretch;
}

/** What the picture of the floors below is drawn from: the openings, and each floor they show, in the stack's order. */
export interface BelowPictureRequest {
  readonly stack: LevelStack;
  readonly floors: readonly DrawnFloor[];
  readonly gridSize: number | undefined;
}

/** The openings as a grey picture and what lies in them, each encoded (`SharedBelowView`). */
export interface BelowPicture {
  readonly openings: Uint8Array<ArrayBuffer>;
  readonly picture: { readonly bytes: Uint8Array<ArrayBuffer>; readonly mime: string };
}

/** Reads the maps of a scene's floors and draws what lies below an open one; both need the vault and a canvas. */
export interface BelowPictures {
  /** A floor's map as the openings read it: its size and which of it is transparent. */
  levelArt(background: string | null, gridSize: number | undefined): Promise<LevelArt>;
  /** Null where a picture cannot be drawn. */
  draw(request: BelowPictureRequest): Promise<BelowPicture | null>;
}
