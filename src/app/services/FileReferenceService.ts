import type { App } from 'obsidian';
import { processKept } from '../plugin/cutWrites';
import type { CollectionSettings } from '../types/collectionSettingsTypes';
import { AssetService, Asset } from './AssetService';
import { isPersistedMapEnvelope } from './MapPersistence';
import { normalizeImagePath } from '../utils/pathUtils';
import { moveSceneThumbnail } from './sceneThumbnailFile';
import { followLook, movedFolderPathOf, movedPathOf, rewriteMapReferences, type MovedPath, type PathMove } from './renamedPaths';
import { SceneSnapshotService } from '../snapshots/SceneSnapshotService';
import { allSnapshotFiles, hiddenSnapshotFiles } from '../snapshots/sceneSnapshotFolders';
import { STATBLOCK_IMAGE_KEYS } from './statblockImageKeys';
import { NoteFieldWriter } from '../statblocks/notes/NoteFieldWriter';
import type { NotePatch } from '../statblocks/notes/patchTypes';
import { withMovedTableNotes } from '../randomTables/tableSettings';
import { workSlices } from '../utils/workSlices';
import { mayNameMoves } from './movedPathNeedles';
import { followMapMemories } from '../campaigns/exploredFolders';
import { isScenePath } from '../utils/sceneFiles';
import { REFRESH_ASSETS } from './assetEvents';

/**
 * Propagates file path changes (renames/moves) across all storage layers:
 * - Asset metadata (assets-metadata.json), including scene records of a renamed map
 * - Map files (.atlasmap token instances and pin targets) and scene snapshots
 * - Statblock frontmatter (the image fields)
 * - Collection loot bases and random table notes
 * - The thumbnail of a renamed map, and what players explored of it in every campaign
 *
 * The open map is updated separately by its view, from the same vault event.
 */
export class FileReferenceService {
  private app: App;

  constructor(app: App) {
    this.app = app;
  }

  /** Called when a vault file is renamed/moved. */
  async handleFileRenamed(oldPath: string, newPath: string): Promise<void> {
    await this.handleFilesMoved([{ from: oldPath, to: newPath }]);
  }

  /**
   * Propagates moved files to every storage layer that may reference them,
   * reading each map file and note once however many files moved.
   */
  async handleFilesMoved(moves: readonly PathMove[]): Promise<void> {
    const fileMoves = moves.filter(({ from, to }) => normalizeImagePath(from) !== normalizeImagePath(to));
    if (fileMoves.length === 0) return;
    const moved = movedPathOf(fileMoves);
    // Taken before anything waits, so a running table writes what its players explored where the map went.
    const memories = followMapMemories(this.app, fileMoves.filter(({ from }) => isScenePath(from)));

    await this.updateAssetMetadata(moved);
    await this.updateScenes(moved);
    for (const { from, to } of fileMoves) await moveSceneThumbnail(this.app, from, to);
    await memories;
    await this.updateMapFiles(moved, fileMoves);
    await this.updateStatblockFrontmatter(moved);
    await this.updateRandomTableSources(moved);
  }

  /**
   * Called when a vault folder is renamed/moved. Its files each get their own
   * rename event; a renamed collection folder also renames the collection.
   */
  async handleFolderRenamed(oldPath: string, newPath: string): Promise<void> {
    const assetService = AssetService.getInstance(this.app);
    await assetService.initialize();
    if (await assetService.followCollectionFolderRename(oldPath, newPath)) {
      this.app.workspace.trigger(REFRESH_ASSETS);
    }
  }

  /** Points what maps and snapshots name at or below moved folders (pins rolling a folder of encounters) at the folders' new places. */
  async followMovedFolders(moves: readonly PathMove[]): Promise<void> {
    if (moves.length > 0) await this.updateMapFiles(movedFolderPathOf(moves), moves);
  }

  // ---------------------------------------------------------------------------
  // Asset metadata
  // ---------------------------------------------------------------------------

  private async updateAssetMetadata(moved: MovedPath): Promise<boolean> {
    const assetService = AssetService.getInstance(this.app);
    await assetService.initialize();

    /** Sets `record[key]` to the moved path; returns whether it moved. */
    const follow = <K extends string>(record: Partial<Record<K, string | null | undefined>>, key: K): boolean => {
      const target = moved(record[key]);
      if (target === null) return false;
      record[key] = target;
      return true;
    };

    return assetService.rewriteAssets((asset: Asset): boolean => {
      let changed = follow(asset, 'filePath');
      switch (asset.type) {
        case 'token':
          changed = follow(asset, 'imagePath') || changed;
          changed = follow(asset, 'statblockPath') || changed;
          changed = followLook(asset, moved) || changed;
          break;
        case 'encounter':
        case 'player':
          for (const list of [asset.tokens, asset.data?.tokens]) {
            for (const token of list ?? []) {
              changed = follow(token, 'imagePath') || changed;
              changed = follow(token, 'statblockPath') || changed;
              // An encounter carries the look its tokens showed on the map they were saved from.
              if ('state' in token && token.state) changed = followLook(token.state, moved) || changed;
            }
          }
          break;
        case 'map':
          changed = follow(asset, 'mapFilePath') || changed;
          break;
        case 'note':
          changed = follow(asset, 'notePath') || changed;
          break;
        // A scene's map path is followed in updateScenes; statblocks and characters name no other file.
        case 'scene':
        case 'statblock':
        case 'character':
          break;
      }
      return changed;
    });
  }

  // ---------------------------------------------------------------------------
  // Scenes of a renamed map
  // ---------------------------------------------------------------------------

  /** Scene records follow their map; a scene named after its file takes the new file name. */
  private async updateScenes(moved: MovedPath): Promise<void> {
    const assetService = AssetService.getInstance(this.app);
    for (const scene of await assetService.getAssets(undefined, 'scene')) {
      const mapPath = scene.data?.mapPath;
      const target = moved(mapPath);
      if (!mapPath || !target?.endsWith('.atlasmap')) continue;
      await assetService.updateAsset(scene.id, {
        data: { ...scene.data, mapPath: target },
        ...(scene.name === basename(mapPath) ? { name: basename(target) } : {}),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // .atlasmap files
  // ---------------------------------------------------------------------------

  /**
   * Rewrites every map and snapshot that names a moved path. Only texts that can name
   * one are parsed (`mayNameMoves`), and the maps are read in slices, so following
   * a move costs the frames after it little however large the library.
   */
  private async updateMapFiles(moved: MovedPath, moves: readonly PathMove[]): Promise<boolean> {
    const mapFiles = this.app.vault.getFiles().filter(f => f.extension === 'atlasmap');
    const snapshots = new SceneSnapshotService(this.app);
    const mayName = mayNameMoves(moves);
    const pause = workSlices();
    let anyChanged = false;

    /** Returns the rewritten map JSON, or null when the map references none of the moved files. */
    const rewriteMap = (content: string): string | null => {
      if (!mayName(content)) return null;
      const mapData: unknown = JSON.parse(content);
      if (!isPersistedMapEnvelope(mapData)) return null;
      return rewriteMapReferences(mapData.state, moved) ? JSON.stringify(mapData, null, 2) : null;
    };

    for (const mapFile of mapFiles) {
      await pause();
      try {
        await processKept(this.app, mapFile, (latest) => {
          const rewritten = rewriteMap(latest);
          if (rewritten !== null) anyChanged = true;
          return rewritten ?? latest;
        });
      } catch (error) {
        console.error(`[FileReferenceService] Error updating map ${mapFile.path}:`, error);
      }
    }
    // Scene snapshots hold the same map state, so they follow renamed files too.
    const snapshotFiles = [...allSnapshotFiles(this.app), ...await hiddenSnapshotFiles(this.app, mapFiles.map((file) => file.path))];
    if (await snapshots.rewriteFiles(snapshotFiles, rewriteMap)) anyChanged = true;

    return anyChanged;
  }

  // ---------------------------------------------------------------------------
  /** Collections keep their loot bases, ability bases and table notes after one is renamed or moved. */
  private async updateRandomTableSources(moved: MovedPath): Promise<void> {
    const assetService = AssetService.getInstance(this.app);
    for (const collection of await assetService.getCollections()) {
      const movedBases = (key: 'lootBases' | 'abilityBases'): Pick<CollectionSettings, typeof key> => {
        const bases = collection.settings[key];
        return bases?.some((path) => moved(path) !== null) ? { [key]: bases.map((path) => moved(path) ?? path) } : {};
      };
      const bases = { ...movedBases('lootBases'), ...movedBases('abilityBases') };
      const randomTables = withMovedTableNotes(collection.settings, moved);
      if (Object.keys(bases).length === 0 && !randomTables) continue;
      await assetService.updateCollectionSettings(collection.id, {
        ...bases,
        ...(randomTables && { randomTables }),
      });
    }
  }

  // Statblock frontmatter (image fields)
  // ---------------------------------------------------------------------------

  /**
   * Statblock notes name their artwork by vault path in `image` (what Atlas
   * writes when it links a token), `token` or the older `token-image`. Obsidian keeps
   * wikilinks there up to date itself, but not plain paths. The cache picks the notes;
   * the writer rewrites each key the note itself still holds, through its open editor if
   * it has one, so unsaved typing there is kept.
   */
  private async updateStatblockFrontmatter(moved: MovedPath): Promise<void> {
    const writer = NoteFieldWriter.forApp(this.app);
    for (const mdFile of this.app.vault.getFiles().filter((file) => file.extension === 'md')) {
      const frontmatter = this.app.metadataCache.getFileCache(mdFile)?.frontmatter;
      if (!frontmatter || imagePatches(frontmatter, moved).length === 0) continue;
      const outcome = await writer.patchNow(mdFile.path, (latest) => imagePatches(latest ?? {}, moved));
      if (outcome.problem) console.error(`[FileReferenceService] Could not update the image of ${mdFile.path}: ${outcome.problem}`);
    }
  }
}

/** A path change for each image key of a statblock's frontmatter that names a moved file. */
function imagePatches(frontmatter: Readonly<Record<string, unknown>>, moved: MovedPath): NotePatch[] {
  return STATBLOCK_IMAGE_KEYS.flatMap((key): NotePatch[] => {
    const value = frontmatter[key];
    const target = typeof value === 'string' ? moved(value) : null;
    return typeof value === 'string' && target !== null ? [{ op: 'set', path: [key], base: value, next: target }] : [];
  });
}

const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
