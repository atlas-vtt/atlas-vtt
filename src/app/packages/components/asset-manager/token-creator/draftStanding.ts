import type { App } from 'obsidian';
import { cachedRecords, holds } from '../../../../services/assetRegistrationRecovery';
import { COLLECTIONS_DIR } from '../../../../services/assetPaths';
import type { Asset, AssetMetadata, AssetService, MapAsset, TokenAsset } from '../../../../services/AssetService';
import { recordFilePath } from '../../../../services/vault-sync/assetFiles';
import type { DraftStanding, UnsettledPreview } from './creatorDraft';

type ArtRecord = TokenAsset | MapAsset;

const isArtRecord = (record: Asset): record is ArtRecord => record.type === 'token' || record.type === 'map';
const artOf = (record: ArtRecord): string => (record.type === 'token' ? record.imagePath : record.mapFilePath);

/** The records memory holds by their art, or null while it holds nothing of the library: its folder is away, or cannot be read. */
async function recordsInMemory(app: App, library: AssetService): Promise<ReadonlyMap<string, ArtRecord> | null> {
  try {
    if (!await app.vault.adapter.exists(COLLECTIONS_DIR)) return null;
    return new Map((await library.getAssets()).filter(isArtRecord).map(record => [artOf(record), record]));
  } catch (error) {
    console.error('[TokenCreator] Could not read the library to settle the draft:', error);
    return null;
  }
}

/**
 * Where `preview` stands, by `memory`, the record of its art the index holds, and by the vault: its record file and
 * the cache on disk. Throws while the vault cannot be read.
 */
async function standingOf(app: App, preview: UnsettledPreview, memory: ArtRecord | undefined, cache: () => Promise<AssetMetadata['assets']>): Promise<DraftStanding> {
  const filed = async (record: ArtRecord | undefined): Promise<boolean> => record !== undefined && app.vault.adapter.exists(recordFilePath(record));
  if (memory) return await filed(memory) || holds(await cache(), memory) ? 'stored' : 'unknown';
  if (await filed(preview.record)) return 'unknown';
  return Object.values(await cache()).some(record => isArtRecord(record) && artOf(record) === preview.art) ? 'unknown' : 'unregistered';
}

/** Where each preview of `waiting` stands, as the library in memory and on disk tells; whatever cannot be found out is `unknown`. */
export async function standingsOf(app: App | null, library: AssetService | null, waiting: readonly UnsettledPreview[]): Promise<ReadonlyMap<UnsettledPreview, DraftStanding>> {
  const memory = app && library ? await recordsInMemory(app, library) : null;
  if (!app || !memory) return new Map(waiting.map(preview => [preview, 'unknown']));
  let cache: Promise<AssetMetadata['assets']> | undefined;
  const readCache = (): Promise<AssetMetadata['assets']> => (cache ??= cachedRecords(app).then(records => records ?? {}));
  return new Map(await Promise.all(waiting.map(async (preview): Promise<[UnsettledPreview, DraftStanding]> => {
    const standing = await standingOf(app, preview, memory.get(preview.art), readCache).catch((error: unknown): DraftStanding => {
      console.error('[TokenCreator] Could not tell whether a save stored a draft:', error);
      return 'unknown';
    });
    return [preview, standing];
  })));
}
