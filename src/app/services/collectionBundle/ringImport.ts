import type JSZip from 'jszip';
import type { App } from 'obsidian';
import { isPathTaken } from '../../plugin/vaultFolders';
import type { Ring } from '../../tokenLooks/lookTypes';
import { readRing } from '../../tokenLooks/readLook';
import { hashJson, sha256 } from '../../utils/hashing';
import { readVaultBinary } from '../../utils/hiddenVaultFiles';
import { newId } from '../../utils/ids';
import { recordText, type StoredRecord } from '../recordFiles/recordLayout';
import { freeNamedPath, nameStem } from '../recordFiles/recordNames';
import { RingLibrary } from '../rings/RingLibrary';
import { RING_FORMAT, RINGS_FOLDER } from '../rings/ringFiles';
import { toBuffer } from './bundleContent';
import { RING_PICTURE_FIELDS, ringZipPath, type BundleRing } from './bundleRings';
import type { ImportJournal } from './importJournal';
import { freePathIn } from './pathRemap';

/** What an import does with a ring the bundle carries. */
export interface PlannedRing {
  bundleId: string;
  /** The ring the looks that name it wear here. */
  localId: string;
  /** The ring's file and pictures to write; absent where the vault has the ring already. */
  write?: { path: string; record: StoredRecord; pictures: ReadonlyArray<{ from: string; to: string }> };
}

/** What a ring shows: its form and the bytes of each picture; a picture the vault lacks so far reads as `missing`. */
type RingContent = Readonly<Record<string, unknown>>;

/** Fields of a ring that decide how it looks; its name, tags and credits do not, so a renamed ring is the same ring. */
const formOf = (ring: Ring): Record<string, unknown> => ({
  opening: ring.opening, span: ring.span, aspect: ring.aspect ?? 1, colouring: ring.colouring,
});

async function contentOf(ring: Ring, hashOf: (name: string) => Promise<string | null>): Promise<RingContent> {
  // `form`, not `shape`: a ring's `shape` is one of its pictures.
  const content: Record<string, unknown> = { form: await hashJson(formOf(ring)) };
  for (const field of RING_PICTURE_FIELDS) {
    const name = ring[field];
    content[field] = name === undefined ? 'none' : await hashOf(name) ?? 'missing';
  }
  return content;
}

/** Whether two rings show the same; with `waiting`, a picture the vault's ring still waits for (a sync under way) matches any. */
const sameContent = (vault: RingContent, bundle: RingContent, waiting: boolean): boolean =>
  Object.keys(bundle).every((key) => vault[key] === bundle[key] || (waiting && vault[key] === 'missing'));

/** The hash of a picture beside the rings; null where it is not there. */
const pictureHash = (app: App) => async (name: string): Promise<string | null> => {
  const data = await readVaultBinary(app, `${RINGS_FOLDER}/${name}`);
  return data ? sha256(data) : null;
};

/** The vault's own rings by id, with what each shows. */
async function vaultRings(app: App, library: RingLibrary): Promise<Map<string, RingContent>> {
  const rings = new Map<string, RingContent>();
  for (const entry of library.list()) if (!entry.builtIn) rings.set(entry.ring.id, await contentOf(entry.ring, pictureHash(app)));
  return rings;
}

/** What the vault's ring of `id` shows as its file holds it, listed or not (its picture still on its way); null where no file holds one. */
async function storedContent(app: App, library: RingLibrary, id: string): Promise<RingContent | null> {
  const path = library.pathOf(id);
  if (!path) return null;
  let ring: Ring | null;
  try {
    ring = readRing(JSON.parse(await app.vault.adapter.read(path)));
  } catch {
    ring = null;
  }
  return ring ? contentOf(ring, pictureHash(app)) : null;
}

/** A carried picture's name for the ring's id here: the bundle's ring's prefix (`RingLibrary.add`) becomes the new id's. */
const renamedPicture = (name: string, from: string, to: string): string =>
  (from === to ? name : name.startsWith(`${from}-`) ? `${to}${name.slice(from.length)}` : `${to}-${name}`);

/**
 * Decides, by id and by what each ring shows, what becomes of the rings a bundle carries. Rings belong to
 * the vault, never to a collection: one the vault has under the same id and showing the same is worn as it
 * is, and so is one showing the same under another id; one whose id the vault gives a ring showing
 * something else comes in under a new id, which the looks that name it follow (`ringIdMap`); any other comes
 * in as it is. Nothing is written here.
 */
export async function planRingImport(app: App, rings: readonly BundleRing[]): Promise<PlannedRing[]> {
  if (rings.length === 0) return [];
  const library = RingLibrary.forApp(app);
  await library.load();
  await library.flush();
  const vault = await vaultRings(app, library);
  const claimed = new Set<string>();
  const isTaken = (path: string): boolean => claimed.has(path.toLowerCase()) || isPathTaken(app, path);
  const claim = (path: string): string => {
    claimed.add(path.toLowerCase());
    return path;
  };
  const planned: PlannedRing[] = [];
  for (const { record, files } of rings) {
    const ring = readRing(record)!;
    const shas = new Map(files.map((file) => [file.name, file.sha256]));
    const content = await contentOf(ring, async (name) => shas.get(name) ?? null);
    const bundleId = record.id;
    const own = vault.get(bundleId) ?? await storedContent(app, library, bundleId);
    if (own && sameContent(own, content, true)) {
      planned.push({ bundleId, localId: bundleId });
      continue;
    }
    const twin = [...vault].find(([, shown]) => sameContent(shown, content, false))?.[0];
    if (twin) {
      planned.push({ bundleId, localId: twin });
      continue;
    }
    // A file that holds the id, even one that cannot be read, keeps it: the bundle's ring takes a new one.
    const localId = own || library.pathOf(bundleId) ? newId('ring') : bundleId;
    const pictures = files.map(({ name }) => ({ from: ringZipPath(bundleId, name), name, to: claim(freePathIn(RINGS_FOLDER, renamedPicture(name, bundleId, localId), isTaken)) }));
    const named = new Map(pictures.map(({ name, to }) => [name, to.slice(RINGS_FOLDER.length + 1)]));
    const written: StoredRecord = { ...record, id: localId };
    for (const field of RING_PICTURE_FIELDS) if (typeof record[field] === 'string') written[field] = named.get(record[field]);
    const path = claim(freeNamedPath(RINGS_FOLDER, nameStem(localId, 'ring'), '.json', isTaken));
    planned.push({ bundleId, localId, write: { path, record: written, pictures: pictures.map(({ from, to }) => ({ from, to })) } });
    vault.set(localId, content);
  }
  return planned;
}

/** Bundle ring id → the id its looks wear here, where the two differ. */
export function ringIdMap(planned: readonly PlannedRing[]): Map<string, string> {
  return new Map(planned.filter((ring) => ring.localId !== ring.bundleId).map((ring) => [ring.bundleId, ring.localId]));
}

/** Whether a file took a path the plan writes a ring to since the review. */
export function ringsChangedSinceReview(app: App, planned: readonly PlannedRing[]): boolean {
  return planned.some(({ write }) => write && [write.path, ...write.pictures.map(({ to }) => to)].some((path) => isPathTaken(app, path)));
}

/** A ring file an import wrote, which the library takes in once the import stands (`takeInRings`). */
export interface WrittenRing {
  readonly path: string;
  readonly text: string;
}

/** Writes the rings the plan brings in, each's pictures before its file, through the import's journal. */
export async function writeRings(zip: JSZip, journal: Pick<ImportJournal, 'write'>, planned: readonly PlannedRing[]): Promise<WrittenRing[]> {
  const written: WrittenRing[] = [];
  for (const { write } of planned) {
    if (!write) continue;
    for (const { from, to } of write.pictures) await journal.write(to, await zip.file(from)!.async('arraybuffer'));
    const text = recordText(write.record, RING_FORMAT);
    await journal.write(write.path, toBuffer(text));
    written.push({ path: write.path, text });
  }
  return written;
}

/** Shows the rings an import wrote at once, without waiting for the vault's events: only once it stands, as a rolled back one wrote none. */
export function takeInRings(app: App, written: readonly WrittenRing[]): void {
  for (const { path, text } of written) RingLibrary.forApp(app).recordWrite(path, text);
}
