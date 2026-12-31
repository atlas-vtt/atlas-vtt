import { ASSET_CAPS, AUDIO_MIME_TYPE, type AssetRef } from '../../protocol/index.ts';
import type { LiveSegments } from '../sound/liveSegments.ts';
import { TESSERA_SPEC } from '../../../pixi/mosaicCanvas/pyramid';
import { ASSET_USES, pyramidRank, type AssetStoring, type AssetUse, type FloorMaps, type MapStanding, type PlayOrder } from './assetUses.ts';
import type { FileHashes, FileStat } from './fileHashes.ts';
import { headerPyramid } from './pyramidPlan.ts';
import type { PyramidPublishing } from './pyramidPublishing.ts';
import type { AssetSource } from './uploadQueue.ts';

/** An asset as the publisher notes it: what its id is made of, what it is, where its bytes are read, and whether players were handed it. */
export interface Registration {
  /** What the id is worked out of: the content hash, and for a pyramid the hash with its tile spec. */
  readonly key: string;
  readonly hash: string;
  readonly size: number;
  readonly mime: string;
  readonly use: AssetUse;
  readonly source: AssetSource;
  readonly handed: boolean;
}

export interface AssetRefsDeps {
  readonly hashes: FileHashes;
  readFile(path: string): Promise<Uint8Array<ArrayBuffer> | null>;
  stat(path: string): FileStat | null;
  /** The publisher's map pyramids; without them maps go as images. */
  readonly pyramids?: Pick<PyramidPublishing, 'drawable' | 'make'> | undefined;
  /** Notes an asset; its id, or undefined where the store will not keep it. */
  register(asset: Registration): Promise<string | undefined>;
  /** The id an asset of `key` has in the store; undefined where it can have none now. */
  idOf(key: string): Promise<string | undefined>;
  /** What plays, by id: it goes up in that order. */
  playOrder?(order: PlayOrder): void;
  /** Players hold a reference no more. */
  release(ref: AssetRef): void;
  /** Whether the store takes no pyramids (a relay without them): maps then go as images. */
  tilesRefused(): boolean;
  /** A sound in segments has another segment cut, or its copy is whole: its upload may go on. */
  segmentsReady?(): void;
  /** Whether the store takes no sounds in segments (a relay before them): long sounds then go whole. */
  segmentsRefused?(): boolean;
  /** Who looks at which floor's map now. */
  floorMaps?(maps: FloorMaps): void;
}

/** A sound in segments is named by its copy's key and codec version, so it is never the id of a whole copy. */
export const segmentsKey = (key: string, codecVersion: number): string => `${key}/segments/${codecVersion}`;

/** A pyramid's id is worked out of the image's hash with its tile spec, so it is never the id of the image itself. */
export const pyramidKey = (hash: string, spec: number, correctedOrientation = false): string =>
  `${hash}/tiles/${spec}${correctedOrientation ? '/oriented' : ''}`;

/** The references players are handed (`AssetStoring`), and the assets of the scenes open beside the presented one. */
export class AssetRefs implements AssetStoring {
  /** Segments whose progress the upload follows already: a sound is offered more than once. */
  private readonly followed = new WeakSet<LiveSegments>();

  constructor(private readonly deps: AssetRefsDeps) {}

  async refOf(bytes: Uint8Array<ArrayBuffer>, mime: string, use: AssetUse, path?: string): Promise<AssetRef | null> {
    const hash = await this.deps.hashes.of(bytes, path);
    const id = await this.deps.register({ key: hash, hash, size: bytes.length, mime, use, source: path === undefined ? { bytes } : { path }, handed: true });
    return id === undefined ? null : { hash, size: bytes.length, mime, id };
  }

  async fileRef(path: string, mime: string, use: AssetUse): Promise<AssetRef | null> {
    const stat = this.deps.stat(path);
    if (stat === null || stat.size > Math.min(ASSET_CAPS[use.kind], use.maxBytes ?? Infinity)) return null;
    let hash = this.deps.hashes.kept(path);
    if (hash === undefined) {
      const bytes = await this.deps.readFile(path).catch(() => null);
      if (bytes === null) return null;
      hash = await this.deps.hashes.of(bytes, path);
    }
    const { size } = stat;
    const id = await this.deps.register({ key: hash, hash, size, mime, use, source: { path }, handed: true });
    return id === undefined ? null : { hash, size, mime, id };
  }

  /** The reference of a copy kept outside the vault: named by its hash, read again for the upload, and named to players only where `handed` says so. */
  async copyRef(copy: Pick<AssetRef, 'hash' | 'size' | 'mime'>, read: () => Promise<Uint8Array<ArrayBuffer> | null>, use: AssetUse, handed: boolean): Promise<AssetRef | null> {
    const id = await this.deps.register({ key: copy.hash, ...copy, use, source: { read }, handed });
    return id === undefined ? null : { ...copy, id };
  }

  /** The id a long sound's segments have, before anything of it is read or offered. */
  async segmentsId(key: string, codecVersion: number): Promise<string | null> {
    return (await this.deps.idOf(segmentsKey(key, codecVersion))) ?? null;
  }

  playOrder(order: PlayOrder): void {
    this.deps.playOrder?.(order);
  }

  /**
   * A long sound's reference as segments, at once, while its copy may still be made: its id is worked out of
   * the copy's key (the source's hash) and the codec version, so it exists before the copy is whole, and its
   * size is a bound until it is. `hash` stays the copy's key, as a pyramid keeps its image's hash.
   */
  /** Whether a long sound may go in segments: not where the store refused them (a relay before them). */
  segmentsTaken(): boolean {
    return this.deps.segmentsRefused?.() !== true;
  }

  async segmentsRef(key: string, codecVersion: number, segments: LiveSegments, use: AssetUse, handed: boolean): Promise<AssetRef | null> {
    const size = segments.done ? segments.bytes : segments.boundBytes;
    const id = await this.deps.register({ key: segmentsKey(key, codecVersion), hash: key, size, mime: AUDIO_MIME_TYPE, use, source: { segments }, handed });
    if (id === undefined) return null;
    if (!this.followed.has(segments)) {
      this.followed.add(segments);
      segments.onChange(() => this.deps.segmentsReady?.());
    }
    return { hash: key, size, mime: AUDIO_MIME_TYPE, id, segments: true };
  }

  release(ref: AssetRef): void {
    this.deps.release(ref);
  }

  async mapRef(bytes: Uint8Array<ArrayBuffer>, mime: string, path: string, standing: MapStanding = 'presented'): Promise<AssetRef | null> {
    const pyramid = await this.pyramid(await this.deps.hashes.of(bytes, path), bytes, mime, path, true, standing);
    return pyramid ?? this.refOf(bytes, mime, standing === 'book' ? ASSET_USES.image : { ...ASSET_USES.map, map: path }, path);
  }

  floorMaps(maps: FloorMaps): void {
    this.deps.floorMaps?.(maps);
  }

  /** Offers the images of a scene players may be shown next: maps as pyramids where they can be, uploaded last, never named to players. */
  async stage(assets: readonly { readonly path: string; readonly mime: string; readonly use: AssetUse; readonly map?: boolean }[]): Promise<void> {
    for (const asset of assets) {
      const stat = this.deps.stat(asset.path);
      if (stat === null) continue;
      const bytes = stat.size > ASSET_CAPS.image && asset.map !== true ? null : await this.deps.readFile(asset.path).catch(() => null);
      if (bytes === null) continue;
      const hash = await this.deps.hashes.of(bytes, asset.path);
      if (asset.map === true && (await this.pyramid(hash, bytes, asset.mime, asset.path, false)) !== undefined) continue;
      await this.deps.register({ key: hash, hash, size: bytes.length, mime: asset.mime, use: asset.map === true ? { ...asset.use, map: asset.path } : asset.use, source: { path: asset.path }, handed: false });
    }
  }

  /**
   * A map's pyramid noted for upload, as players are handed it, at once: its shape follows from the
   * image's header, and it goes up level by level as this device cuts it. Undefined where it goes as
   * an image (no header to read, no pyramid store, or a pyramid of this image failed before).
   */
  private async pyramid(hash: string, bytes: Uint8Array<ArrayBuffer>, mime: string, path: string, handed: boolean, offFloor?: MapStanding): Promise<AssetRef | undefined> {
    const { pyramids } = this.deps;
    if (pyramids === undefined || this.deps.tilesRefused() || !pyramids.drawable(hash)) return undefined;
    const header = await headerPyramid(bytes);
    if (header === null) return undefined;
    const pyramid = pyramids.make(hash, path, header.shape, offFloor);
    const key = pyramidKey(hash, TESSERA_SPEC, header.correctedOrientation);
    const id = await this.deps.register({ key, hash, size: pyramid.bytes, mime, use: { kind: 'tiles', rank: pyramidRank(offFloor ?? 'presented', false) }, source: { pyramid }, handed });
    return id === undefined ? undefined : { hash, size: pyramid.bytes, mime, id, tiles: true };
  }
}
