import { fetchBytes, fetchVerified, inPool, StockPackError, type FetchBytes, type PackedFile } from '../services/stockPacks/verifiedFetch';
import type { DownloadProgress } from '../downloads/downloadTypes';
import { isRecord } from '../utils/guards';
import { importRoot } from './libraryOperations';
import type { SoundLibrary } from './SoundLibrary';
import { MUSIC_COLLECTIONS, type MusicCollection } from './musicPackCatalogue';

/** A pack's subfolders for sung tracks and for the others, so "With vocals" and "Instrumental" are tags of their own. */
export const VOCALS_FOLDER = 'With vocals';
export const INSTRUMENTAL_FOLDER = 'Instrumental';
const CREDITS_NAME = 'Credits.md';
/** Requests at a time. */
const PARALLEL = 4;

export { MUSIC_COLLECTIONS, type MusicCollection, type MusicCollectionId, type MusicPackSummary } from './musicPackCatalogue';

interface PackTrack extends PackedFile {
  name: string;
  vocals: boolean;
}

interface MusicPack {
  id: string;
  name: string;
  tracks: PackTrack[];
}

interface Manifest {
  credits: PackedFile;
  packs: MusicPack[];
}

/** What a name in the GM's folder may be: one segment of printable characters no disk refuses. */
const SAFE_NAME = /^[^\\/:*?"<>|]{1,120}$/;
const isPrintable = (value: string): boolean => [...value].every((char) => char >= ' ');

function packedFile(value: unknown, pattern: RegExp): PackedFile {
  if (!isRecord(value)) throw new StockPackError('The manifest names a file it does not describe.');
  const { key, bytes, sha256 } = value;
  if (typeof key !== 'string' || !pattern.test(key) || typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0 || typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new StockPackError('The manifest names a file it does not describe.');
  }
  return { key, bytes, sha256 };
}

function safeName(value: unknown, extension: string): string {
  if (typeof value !== 'string' || !SAFE_NAME.test(value) || !isPrintable(value) || !value.endsWith(extension) || value.startsWith('.')) throw new StockPackError('The manifest names a file it cannot write.');
  return value;
}

function readTrack(value: unknown): PackTrack {
  if (!isRecord(value)) throw new StockPackError('The manifest names a track it does not describe.');
  return { ...packedFile(value, /^[a-z0-9-]+\/[a-z0-9-]+\.opus$/), name: safeName(value.name, '.opus'), vocals: value.vocals === true };
}

/** The manifest's hash is pinned in the catalogue, so this only turns its JSON into types. */
function readManifest(bytes: ArrayBuffer): Manifest {
  const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!isRecord(data) || data.format !== 1 || !Array.isArray(data.packs)) throw new StockPackError('The manifest is of another format.');
  const packs = data.packs.map((entry: unknown): MusicPack => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !Array.isArray(entry.tracks)) throw new StockPackError('The manifest names a pack it does not describe.');
    return { id: entry.id, name: safeName(entry.name, ''), tracks: entry.tracks.map(readTrack) };
  });
  return { credits: packedFile(data.credits, /^credits(-\d+)?\.md$/), packs };
}

const packFolder = (collection: MusicCollection, name: string): string => `${collection.folder}/${name}`;
const trackPath = (collection: MusicCollection, pack: MusicPack, track: PackTrack): string => `${packFolder(collection, pack.name)}/${track.vocals ? VOCALS_FOLDER : INSTRUMENTAL_FOLDER}/${track.name}`;

const PACK_FOLDERS = new Set(MUSIC_COLLECTIONS.flatMap((collection) => collection.packs.map((pack) => packFolder(collection, pack.name))));

/** What lies in a pack's folder: its tracks there and their bytes, each written only after its size and hash matched the manifest's. */
export interface PackHolding {
  tracks: number;
  bytes: number;
}

const NOTHING: PackHolding = { tracks: 0, bytes: 0 };

/** What lies in each pack folder, in one pass, once per listing: the offer asks on every render of the rail, and a library may hold ten thousand files. */
function filesInPackFolders(files: ReturnType<SoundLibrary['filesOf']>): ReadonlyMap<string, PackHolding> {
  let holdings = holdingsOfFiles.get(files);
  if (holdings) return holdings;
  const found = new Map<string, PackHolding>();
  for (const { entry } of files) {
    const second = entry.path.indexOf('/', entry.path.indexOf('/') + 1);
    const folder = second < 0 ? undefined : entry.path.slice(0, second);
    if (folder === undefined || !PACK_FOLDERS.has(folder)) continue;
    const held = found.get(folder) ?? NOTHING;
    found.set(folder, { tracks: held.tracks + 1, bytes: held.bytes + entry.size });
  }
  holdings = found;
  holdingsOfFiles.set(files, holdings);
  return holdings;
}

const holdingsOfFiles = new WeakMap<object, ReadonlyMap<string, PackHolding>>();

/** What of each of the collection's packs lies in its folder; null until the music root has been read whole. */
export function musicPackHoldings(library: SoundLibrary, collection: MusicCollection): ReadonlyMap<string, PackHolding> | null {
  if (!library.locationOf('music') || !library.isWalked('music')) return library.rootOf('music').status === 'unlinked' ? new Map() : null;
  const holdings = filesInPackFolders(library.filesOf('music'));
  return new Map(collection.packs.map((pack) => [pack.id, holdings.get(packFolder(collection, pack.name)) ?? NOTHING]));
}

/**
 * The packs whose folder holds all their tracks; null until the music root has been read whole. A pack
 * with only some of them was stopped part way (or thinned out by hand) and is offered again, for the rest.
 */
export function installedMusicPacks(library: SoundLibrary, collection: MusicCollection): ReadonlySet<string> | null {
  const holdings = musicPackHoldings(library, collection);
  if (!holdings) return null;
  return new Set(collection.packs.filter((pack) => (holdings.get(pack.id)?.tracks ?? 0) >= pack.tracks).map((pack) => pack.id));
}

/** Whether this device could take a pack: the music root is linked here and reachable, or not linked at all (the default folder is linked then). */
export function mayInstallMusicPacks(library: SoundLibrary): boolean {
  const root = library.rootOf('music');
  if (root.status === 'unlinked') return true;
  return library.locationOf('music') !== null && !library.isMissing('music');
}

export interface MusicInstallOptions {
  /** Hears each track as it lands, and stops the install once its signal aborts. */
  progress?: DownloadProgress;
  fetch?: FetchBytes;
  /** The manifest to trust instead of the pinned one; tests only. */
  manifest?: PackedFile;
}

/**
 * Fetches the chosen packs of a collection into its folder in the music root. Each track is checked against its size
 * and hash before it is written, so what lands is always whole; a track already there is left alone and
 * not fetched, so an interrupted download goes on where it stopped. A cancel starts no new track and writes
 * none still on its way; the tracks written stay. Returns the paths written.
 */
export async function installMusicPacks(library: SoundLibrary, collection: MusicCollection, ids: readonly string[], { progress, fetch = fetchBytes, manifest = collection.manifest }: MusicInstallOptions = {}): Promise<string[]> {
  const signal = progress?.signal;
  const { host, folder } = collection;
  const catalogue = readManifest(await fetchVerified(host, manifest, fetch));
  signal?.throwIfAborted();
  const packs = catalogue.packs.filter((pack) => ids.includes(pack.id));
  if (packs.length !== ids.length) throw new StockPackError('The manifest lacks a pack this version offers.');
  const location = importRoot(library, 'music');
  if (!location) throw new StockPackError('The music folder is not linked on this device.', 'folder');
  await location.makeFolder(folder);
  const creditsPath = `${folder}/${CREDITS_NAME}`;
  if (!(await location.exists(creditsPath))) await location.write(creditsPath, new Blob([await fetchVerified(host, catalogue.credits, fetch)], { type: 'text/markdown' }));

  const jobs = packs.flatMap((pack) => pack.tracks.map((track) => ({ pack, track, path: trackPath(collection, pack, track) })));
  progress?.expect({ bytes: jobs.reduce((sum, { track }) => sum + track.bytes, 0), files: jobs.length });
  // What lies there already is counted first, so the time left reads only what is still to come.
  const missing: typeof jobs = [];
  for (const job of jobs) {
    if (await location.exists(job.path)) progress?.fileDone(job.track.bytes, false);
    else missing.push(job);
  }
  for (const folder of new Set(missing.map(({ path }) => path.slice(0, path.lastIndexOf('/'))))) await location.makeFolder(folder);
  const written: string[] = [];
  // Once one track fails, the others start nothing new either: the run is over, and a retry must not meet them writing.
  let failed = false;
  const stopped = (): boolean => failed || signal?.aborted === true;
  try {
    await inPool(missing, PARALLEL, async ({ track, path }) => {
      if (stopped()) return;
      try {
        const bytes = await fetchVerified(host, track, fetch);
        if (stopped()) return;
        await location.write(path, new Blob([bytes], { type: 'audio/ogg' }));
      } catch (error) {
        failed = true;
        throw error;
      }
      written.push(path);
      progress?.fileDone(track.bytes, true);
    });
  } finally {
    // What landed is listed even when a later track failed or the download was cancelled.
    await library.reread('music');
    await library.settle('music', written);
  }
  signal?.throwIfAborted();
  return written;
}
