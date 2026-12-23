import { TFolder, type App } from 'obsidian';
import type { AssetMetadata } from '../AssetService';
import { COLLECTIONS_DIR } from '../assetPaths';
import { isAdoptableJson } from './assetAdoption';
import { claimedPaths, indexedPaths, primaryPath } from './assetFiles';
import type { VaultListing } from './reconcileIndex';
import { isRecordFileCandidate } from '../library/libraryPaths';
import { parseRecordFile, RECORD_FORMAT } from '../library/recordFile';
import { atHome, placedRecord } from '../library/recordHolders';

/** What reading files adds to the vault listing; gathered before the listing is taken. */
export interface VaultReadings {
  /** Files the index uses that Obsidian did not list but the adapter found. */
  unlisted: ReadonlySet<string>;
  /** Parsed content of the asset JSON files the index does not know and no record is kept in. */
  json: ReadonlyMap<string, unknown>;
  /** The paths described by record files the index owns no file of (a copy waiting to settle): the library merge's, never adopted. */
  described: ReadonlySet<string>;
  /** The described paths whose record file was written for another collection's folder: a copy's, which no record whose file went may take. */
  copied: ReadonlySet<string>;
}

const listedFiles = (app: App): Set<string> => new Set(app.vault.getFiles().map((file) => file.path));

async function readText(app: App, path: string): Promise<string> {
  try {
    return await app.vault.adapter.read(path);
  } catch {
    return '';
  }
}

/**
 * Reads what the vault check needs from the disk. Obsidian's file list can lag
 * behind the disk, so a file the index uses counts as present while the adapter
 * still finds it.
 */
export async function readVault(app: App, metadata: AssetMetadata): Promise<VaultReadings> {
  const files = listedFiles(app);
  const unlisted = new Set<string>();
  for (const asset of Object.values(metadata.assets)) {
    const path = primaryPath(asset);
    if (path && !files.has(path) && await app.vault.adapter.exists(path)) unlisted.add(path);
  }

  const owned = indexedPaths(metadata);
  const json = new Map<string, unknown>();
  const described = new Set<string>();
  const copied = new Set<string>();
  for (const path of files) {
    if (owned.has(path) || !(isAdoptableJson(path) || isRecordFileCandidate(path))) continue;
    const parsed = parseRecordFile(await readText(app, path), path);
    if (!parsed) continue;
    // A record this version cannot read is taken in from its payload, as an older version's file; a newer version's stays.
    if (!parsed.record) {
      if (isAdoptableJson(path) && (parsed.format ?? 0) <= RECORD_FORMAT) json.set(path, parsed.payload);
    } else {
      const reading = { record: parsed.record, writtenFor: parsed.writtenFor };
      for (const claimed of claimedPaths(placedRecord(reading))) {
        described.add(claimed);
        if (!atHome(reading)) copied.add(claimed);
      }
    }
  }
  return { unlisted, json, described, copied };
}

/**
 * The vault as it is right now. Taken synchronously just before the check runs,
 * so the check never works from a listing older than the index it changes.
 */
export function listVault(app: App, readings: VaultReadings, deleted: ReadonlySet<string>, recorded: ReadonlySet<string> = new Set()): VaultListing {
  const files = listedFiles(app);
  for (const path of readings.unlisted) files.add(path);
  const root = app.vault.getFolderByPath(COLLECTIONS_DIR);
  const collectionFolders = new Set(
    (root?.children ?? [])
      .filter((child): child is TFolder => child instanceof TFolder && !child.name.startsWith('.'))
      .map((folder) => folder.name),
  );
  return { files, collectionFolders, deleted, json: readings.json, described: readings.described, copied: readings.copied, recorded };
}
