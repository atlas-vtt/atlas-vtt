import { MAX_FOG_OPERATIONS, MAX_FOG_POINTS, type AssetRef, type BookMapLight, type BookMapVeil, type SharedFogLook } from '../../protocol/index.ts';
import type { FogEdge } from '../../../fog/fogEdge';
import { ASSET_USES, type AssetStoring } from '../assets/assetUses.ts';
import { maskBytes } from '../exploredMaskAlpha.ts';
import { FogPicture, type FogPictureFile } from '../fogPicture.ts';
import { hexColour } from '../scenePicture.ts';
import { LightArts, type LightArt } from './lightArts.ts';
import type { GroundLight } from './litGround.ts';
import type { LightDrawer } from './lightPicture.ts';
import { coveredWhole, type Remembered, type WorldMapLight, type WorldMapVeil } from './worldMapVeil.ts';

/** The picture and memory a veil is drawn with, as players are sent them: the picture none while it is read (plain fog), the memory null for none. */
export interface VeilArt {
  readonly look?: SharedFogLook;
  readonly memory: AssetRef | null;
  /** What the lights of a map seen whole give it; none for none. */
  readonly lights?: LightArt;
}

/**
 * The fog every map of the book carries together, at most what one `fog` message may, its light zones'
 * corners counted with the fog's points: a map whose fog and zones are more than is left goes covered
 * whole, without its light or memory, as the table's fog does when it is more than players can be
 * sent. The world map comes first, then the maps nearest it.
 */
export class FogBudget {
  private operations = MAX_FOG_OPERATIONS;
  private points = MAX_FOG_POINTS;

  /** `veil` with its fog within what is left (that taken from it), else covering the whole map; none for none. */
  take(veil: WorldMapVeil | undefined): WorldMapVeil | undefined {
    if (veil === undefined || veil.fog === null) return veil;
    const zones = veil.light?.zones.reduce((sum, zone) => sum + zone.polygon.length * 2, 0) ?? 0;
    const points = veil.fog.reduce((sum, operation) => sum + ('points' in operation ? operation.points.length : 0), zones);
    if (veil.fog.length > this.operations || points > this.points) return coveredWhole(veil);
    this.operations -= veil.fog.length;
    this.points -= points;
    return veil;
  }
}

/** A veil as players are sent it, with the GM's fog edge and the art its look and memory are drawn with, or the light that shows all of a lit map. */
export function bookVeilOf(veil: WorldMapVeil, edge: FogEdge | undefined, art: VeilArt): BookMapVeil {
  const { fog } = veil;
  const { stretch, fit } = veil.placement;
  const memory = veil.memory === undefined ? undefined : {
    ...(art.memory !== null && { mask: art.memory }),
    ...(veil.memory.explored !== undefined && { explored: veil.memory.explored }),
    ...(veil.memory.unexplored !== undefined && { unexplored: veil.memory.unexplored }),
  };
  const light = veil.light === undefined ? undefined : { ...sentLight(veil.light), ...art.lights };
  return {
    fog, ...(edge !== undefined && { edge: { style: edge.style, width: edge.width } }), ...(art.look !== undefined && { look: art.look }),
    ...(memory !== undefined && { memory }), ...(light !== undefined && { light }), ...(stretch !== undefined && { stretch }), ...(fit !== undefined && { fit }),
  };
}

/** The light of a lit map players see all of, its zones in the colours the table gives them. */
function sentLight({ ambient, colour, zones, zoneEdge }: WorldMapLight): BookMapLight {
  const sent = zones.map((zone) => {
    const hex = zone.ambientColor === undefined ? null : hexColour(zone.ambientColor);
    return { polygon: zone.polygon.flatMap((corner) => [corner.x, corner.y]), ambient: zone.ambient, ...(hex !== null && { colour: hex }) };
  });
  return { ambient: ambient.ambient, ...(colour !== undefined && { colour }), ...(sent.length > 0 && { zones: sent, zoneEdge }) };
}

export interface VeilArtPorts {
  /** The vault's picture at a path as players may be sent it as the fog's; null for none. */
  readFogPicture?(path: string): Promise<FogPictureFile | null>;
  /** Draws the lights of a map seen whole; without it such a map shows by its ambient light alone. */
  drawLights?: LightDrawer | undefined;
  readonly stored?: AssetStoring | undefined;
  /** A picture or memory that was being read is known now. */
  read(): void;
}

const NO_LIGHTS: readonly GroundLight[] = [];

type Memory = AssetRef | null | 'reading';

const sameLook = (a: SharedFogLook | undefined, b: SharedFogLook | undefined): boolean =>
  a?.picture === b?.picture && a?.tile?.width === b?.tile?.width && a?.tile?.height === b?.tile?.height;

/**
 * The art the veils of the book's maps are drawn with: each fog picture by the id the store keeps it
 * under (`FogPicture`: plain fog until it is read), each explored memory as an image the store keeps,
 * the lights of a map seen whole as another (`LightArts`), each
 * read once per memory and let go of once no map handed out shows it (`settle`). A veil's art is the
 * same object while it reads the same, so a map built of it is too.
 */
export class VeilArts {
  private readonly pictures: FogPicture;
  private readonly lights: LightArts;
  private readonly memories = new Map<string, Memory>();
  /** The memories asked for since the last `settle`. */
  private used = new Set<string>();
  private readonly arts = new WeakMap<WorldMapVeil, Map<string, VeilArt>>();

  constructor(private readonly ports: VeilArtPorts) {
    this.pictures = new FogPicture(ports.readFogPicture === undefined ? undefined : (path) => ports.readFogPicture!(path), () => ports.read(), ports.stored);
    this.lights = new LightArts(ports);
  }

  /** The art of `veil` as `remembered` sees it (none: nothing remembered): undefined while its memory is being read or its lights are drawn (`read` hears when it has been). */
  of(veil: WorldMapVeil, remembered: Remembered | null): VeilArt | undefined {
    const look = this.pictures.of(veil.look);
    const mask = remembered?.mask ?? null;
    if (mask !== null) this.used.add(mask);
    const memory = mask === null ? null : this.memory(mask);
    const lights = this.lights.of(veil.light?.lights ?? NO_LIGHTS);
    if (memory === undefined || lights === undefined) return undefined;
    const arts = this.arts.get(veil) ?? new Map<string, VeilArt>();
    this.arts.set(veil, arts);
    const known = arts.get(mask ?? '');
    if (known !== undefined && known.memory === memory && known.lights === (lights ?? undefined) && sameLook(known.look, look)) return known;
    const art: VeilArt = { ...(look !== undefined && { look }), memory, ...(lights !== null && { lights }) };
    arts.set(mask ?? '', art);
    return art;
  }

  /** Lets go of the memories not asked for since the last time: no map handed out shows them any more. */
  settle(): void {
    for (const [mask, memory] of this.memories) {
      if (this.used.has(mask)) continue;
      this.memories.delete(mask);
      if (memory !== null && memory !== 'reading') this.ports.stored?.release(memory);
    }
    this.used = new Set();
    this.lights.settle();
  }

  /** Forgets every picture and memory: what the store keeps may have changed. */
  clear(): void {
    this.pictures.clear();
    this.memories.clear();
    this.lights.clear();
  }

  private memory(mask: string): AssetRef | null | undefined {
    const known = this.memories.get(mask);
    if (known !== undefined) return known === 'reading' ? undefined : known;
    const bytes = maskBytes(mask);
    if (bytes === null || this.ports.stored === undefined) {
      this.memories.set(mask, null);
      return null;
    }
    this.memories.set(mask, 'reading');
    void this.ports.stored.refOf(bytes, 'image/png', ASSET_USES.image).catch(() => null).then((ref) => {
      if (this.memories.get(mask) !== 'reading') {
        if (ref !== null) this.ports.stored?.release(ref);
        return;
      }
      this.memories.set(mask, ref);
      this.ports.read();
    });
    return undefined;
  }
}
