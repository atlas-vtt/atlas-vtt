import type { AssetRef, BookMapLight } from '../../protocol/index.ts';
import { ASSET_USES, type AssetStoring } from '../assets/assetUses.ts';
import type { LightDrawer } from './lightPicture.ts';
import type { GroundLight } from './litGround.ts';

/** A map's lights as players are sent them: their picture and the world it spans. */
export type LightArt = Required<Pick<BookMapLight, 'lights' | 'lightsOver'>>;

export interface LightArtPorts {
  /** Draws a map's lights; without it the book's maps show by their ambient light alone. */
  drawLights?: LightDrawer | undefined;
  readonly stored?: AssetStoring | undefined;
  /** Lights that were being drawn are known now. */
  read(): void;
}

/**
 * The lights of the book's maps seen whole, each map's drawn once for as long as they are the same
 * list (a scene's file is traced once per parse), kept by the store and let go of once no map handed
 * out shows them (`settle`). Lights that cannot be drawn or kept light nothing.
 */
export class LightArts {
  private readonly arts = new Map<readonly GroundLight[], LightArt | null | 'drawing'>();
  /** The lights asked for since the last `settle`. */
  private used = new Set<readonly GroundLight[]>();

  constructor(private readonly ports: LightArtPorts) {}

  /** The art of `lights`: null for none, undefined while they are drawn (`read` hears when they have been). */
  of(lights: readonly GroundLight[]): LightArt | null | undefined {
    const { drawLights, stored } = this.ports;
    if (lights.length === 0 || drawLights === undefined || stored === undefined) return null;
    this.used.add(lights);
    const known = this.arts.get(lights);
    if (known !== undefined) return known === 'drawing' ? undefined : known;
    this.arts.set(lights, 'drawing');
    void this.draw(lights, drawLights, stored).catch(() => null).then((art) => {
      if (this.arts.get(lights) !== 'drawing') {
        if (art !== null) stored.release(art.lights);
        return;
      }
      this.arts.set(lights, art);
      this.ports.read();
    });
    return undefined;
  }

  /** Lets go of the lights not asked for since the last time. */
  settle(): void {
    for (const [lights, art] of this.arts) {
      if (this.used.has(lights)) continue;
      this.arts.delete(lights);
      if (art !== null && art !== 'drawing') this.ports.stored?.release(art.lights);
    }
    this.used = new Set();
  }

  /** Forgets every picture: what the store keeps may have changed. */
  clear(): void {
    this.arts.clear();
  }

  private async draw(lights: readonly GroundLight[], drawLights: LightDrawer, stored: AssetStoring): Promise<LightArt | null> {
    const picture = await drawLights(lights);
    const ref: AssetRef | null = picture === null ? null : await stored.refOf(picture.png, 'image/png', ASSET_USES.image);
    return picture === null || ref === null ? null : { lights: ref, lightsOver: { width: picture.width, height: picture.height } };
  }
}
