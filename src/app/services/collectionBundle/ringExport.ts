import type { App } from 'obsidian';
import type { Asset } from '../AssetService';
import { RingLibrary } from '../rings/RingLibrary';
import { RINGS_FOLDER } from '../rings/ringFiles';
import { readRecordText, type StoredRecord } from '../recordFiles/recordLayout';
import { readRing } from '../../tokenLooks/readLook';
import { isRecord } from '../../utils/guards';
import { sha256 } from '../../utils/hashing';
import { readVaultBinary } from '../../utils/hiddenVaultFiles';
import { isCarriedRingId, RING_PICTURE_FIELDS, ringZipPath, type BundleRing } from './bundleRings';
import type { MissingReference } from './collectionReferences';

/** A ring and its pictures as an export packs them. */
export interface PackedRings {
  rings: BundleRing[];
  /** Zip path → bytes. */
  files: Map<string, ArrayBuffer>;
}

const isStored = (value: unknown): value is StoredRecord => isRecord(value) && typeof value.id === 'string';

/** The vault's rings, read once their edits are on disk. */
async function loadedLibrary(app: App): Promise<RingLibrary> {
  const library = RingLibrary.forApp(app);
  await library.load();
  await library.flush();
  return library;
}

/**
 * The rings of `wanted` the vault has, with their pictures: each as its file holds it, less a moving
 * picture, shape or background that is not there (the ring shows without it here too). A ring whose
 * file or still picture is missing stays behind; its tokens show the default ring wherever they go.
 */
export async function packRings(app: App, wanted: Iterable<string>): Promise<PackedRings> {
  const packed: PackedRings = { rings: [], files: new Map() };
  const ids = [...new Set(wanted)].sort();
  if (ids.length === 0) return packed;
  const library = await loadedLibrary(app);
  for (const id of ids) {
    const path = isCarriedRingId(id) ? library.pathOf(id) : null;
    const text = path ? await app.vault.adapter.read(path).catch(() => null) : null;
    const stored = text === null ? null : readRecordText(text, isStored);
    if (!stored || stored.id !== id || !readRing(stored)) continue;
    const record: StoredRecord = { ...stored };
    const pictures = new Map<string, ArrayBuffer>();
    for (const field of RING_PICTURE_FIELDS) {
      const name = record[field];
      if (typeof name !== 'string') continue;
      const data = pictures.get(name) ?? await readVaultBinary(app, `${RINGS_FOLDER}/${name}`);
      if (data) pictures.set(name, data);
      else delete record[field];
    }
    if (typeof record.picture !== 'string') continue;
    const files = [];
    for (const [name, data] of pictures) {
      packed.files.set(ringZipPath(id, name), data);
      files.push({ name, sha256: await sha256(data) });
    }
    packed.rings.push({ record, files });
  }
  return packed;
}

/** The rings that `wanted` names and the vault lacks, as missing files of the first asset that wears each. */
export async function missingRings(app: App, wanted: ReadonlyMap<string, readonly string[]>, assets: readonly Asset[]): Promise<MissingReference[]> {
  if (wanted.size === 0) return [];
  const library = await loadedLibrary(app);
  const names = new Map(assets.map((asset) => [asset.id, asset.name]));
  return [...wanted].flatMap(([id, owners]): MissingReference[] => (library.get(id)
    ? []
    : [{ path: `${RINGS_FOLDER}/${id}.json`, role: 'token-image', assetName: names.get(owners[0] ?? '') ?? id }]));
}

/** The rings that travel: those an asset that travels wears. */
export function travellingRings(rings: ReadonlyMap<string, readonly string[]>, travels: (id: string) => boolean): string[] {
  return [...rings].filter(([, owners]) => owners.some(travels)).map(([id]) => id);
}
