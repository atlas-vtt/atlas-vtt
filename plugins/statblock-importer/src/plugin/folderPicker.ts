import { FuzzySuggestModal, TFolder, type App } from 'obsidian';
import { ATLAS_FOLDER } from '../atlas/atlasFolders';
import type { CollectionSummary } from '../atlas/atlasLibrary';
import { t } from '../i18n';
import { isWithin } from '../library/watchedFolders';
import { overAtlas } from './overAtlas';

/** Whether a folder can be watched: Atlas's own folder and what lies in it cannot, nor need a folder watched already, or one inside it. */
export function isWatchable(path: string, watched: readonly string[]): boolean {
  return !isWithin(path, ATLAS_FOLDER) && !watched.some((folder) => isWithin(path, folder));
}

/** The vault's folders to choose one to watch, as Obsidian's own pickers list them. */
export class FolderPicker extends FuzzySuggestModal<TFolder> {
  constructor(app: App, private readonly watched: readonly string[], private readonly onChoose: (path: string) => void) {
    super(app);
    this.setPlaceholder(t('watch.pickFolder'));
    this.emptyStateText = t('watch.noFolders');
  }

  getItems(): TFolder[] {
    return this.app.vault.getAllLoadedFiles().filter((file): file is TFolder => file instanceof TFolder && !file.isRoot() && isWatchable(file.path, this.watched)).sort((a, b) => a.path.localeCompare(b.path));
  }

  getItemText(folder: TFolder): string {
    return folder.path;
  }

  onChooseItem(folder: TFolder): void {
    this.onChoose(folder.path);
  }
}

/** Atlas's collections to choose the one a watched folder's books go to, its default first. */
class CollectionPicker extends FuzzySuggestModal<CollectionSummary> {
  constructor(app: App, private readonly collections: readonly CollectionSummary[], private readonly onChoose: (collectionId: string) => void) {
    super(app);
    this.setPlaceholder(t('watch.pickCollection'));
  }

  getItems(): CollectionSummary[] {
    return [...this.collections];
  }

  getItemText(collection: CollectionSummary): string {
    return collection.name;
  }

  onChooseItem(collection: CollectionSummary): void {
    this.onChoose(collection.id);
  }
}

/** Asks for a folder to watch besides the `watched` ones; over Atlas's asset manager where it is asked for from there. */
export function pickWatchedFolder(app: App, watched: readonly string[], onChoose: (path: string) => void, aboveAtlas = false): void {
  const picker = new FolderPicker(app, watched, onChoose);
  if (aboveAtlas) overAtlas(picker);
  picker.open();
}

/** Asks which collection a watched folder's books go to, Atlas's default first; with no collection known, none is asked for. */
export function pickWatchedCollection(app: App, collections: readonly CollectionSummary[], defaultId: string | null, onChoose: (collectionId: string | null) => void): void {
  if (collections.length === 0) {
    onChoose(null);
    return;
  }
  const ordered = [...collections].sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId));
  new CollectionPicker(app, ordered, onChoose).open();
}
