import { PluginSettingTab, requireApiVersion, Setting, type App, type Plugin, type SettingDefinitionItem } from 'obsidian';
import type { CollectionSummary } from '../atlas/atlasLibrary';
import { t } from '../i18n';
import type { WatchedFolder } from '../library/watchedFolders';
import { pickWatchedCollection, pickWatchedFolder } from './folderPicker';
import type { ImporterSettings } from './importerSettings';

/** Atlas's collections as the settings show and offer them; none while Atlas is not there. */
export interface WatchCollections {
  readonly list: readonly CollectionSummary[];
  readonly defaultId: string | null;
}

/**
 * The importer's page in Obsidian's settings: the folders watched for PDFs, what a note's link to a book opens, and how
 * a book's pages turn.
 */
export class ImporterSettingTab extends PluginSettingTab {
  /** Where the rows drawn by hand list the watched folders, drawn again as they change. */
  private folderRows: HTMLElement | null = null;

  constructor(app: App, plugin: Plugin, private readonly settings: ImporterSettings, private readonly collections: () => WatchCollections) {
    super(app, plugin);
  }

  /**
   * Shows the watched folders as they are whenever they change, and their collections' names as Atlas lists them now.
   * Obsidian keeps the rows it was given when the tab was added, before the settings were read, and again only at
   * `update`; a folder linked elsewhere (the Books tab's picker) or moved changes them too. What it returns stops.
   */
  follow(collectionsChanged: (listener: () => void) => () => void): () => void {
    let folders = this.settings.getSnapshot().watch.folders;
    const offs = [
      this.settings.subscribe(() => {
        const now = this.settings.getSnapshot().watch.folders;
        if (now === folders) return;
        folders = now;
        this.redraw();
      }),
      collectionsChanged(() => this.redraw()),
    ];
    return () => offs.forEach((off) => off());
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    const { folders } = this.settings.getSnapshot().watch;
    return [
      {
        type: 'list',
        heading: t('watch.heading'),
        emptyState: t('watch.empty'),
        // A button of its own, not the list's delete: it removes nothing but the watching.
        items: folders.map((folder) => ({ name: folder.path, desc: this.collectionOf(folder), render: (setting: Setting) => this.unwatchButton(setting, folder) })),
        addItem: { name: t('watch.add'), action: () => this.watch() },
      },
      { name: t('reader.settings.openLinks'), desc: t('reader.settings.openLinksDesc'), render: (setting: Setting) => this.openLinks(setting) },
      { name: t('reader.settings.pageTurnAnimation'), render: (setting: Setting) => this.pageTurnAnimation(setting) },
      { name: t('reader.settings.pageTurnSound'), render: (setting: Setting) => this.pageTurnSound(setting) },
    ];
  }

  /** Obsidian before 1.13 never calls `getSettingDefinitions`, so the same rows are rendered by hand. */
  display(): void {
    this.containerEl.empty();
    this.folderRows = this.containerEl.createDiv();
    this.drawFolders(this.folderRows);
    this.openLinks(new Setting(this.containerEl).setName(t('reader.settings.openLinks')).setDesc(t('reader.settings.openLinksDesc')));
    this.pageTurnAnimation(new Setting(this.containerEl).setName(t('reader.settings.pageTurnAnimation')));
    this.pageTurnSound(new Setting(this.containerEl).setName(t('reader.settings.pageTurnSound')));
  }

  private drawFolders(rows: HTMLElement): void {
    rows.empty();
    const heading = new Setting(rows).setName(t('watch.heading')).setHeading().addExtraButton((button) => button.setIcon('plus').setTooltip(t('watch.add')).onClick(() => this.watch()));
    const { folders } = this.settings.getSnapshot().watch;
    if (folders.length === 0) heading.setDesc(t('watch.empty'));
    for (const folder of folders) this.unwatchButton(new Setting(rows).setName(folder.path).setDesc(this.collectionOf(folder)), folder);
  }

  private unwatchButton(setting: Setting, folder: WatchedFolder): void {
    setting.addExtraButton((button) => button.setIcon('x').setTooltip(t('watch.remove')).onClick(() => this.settings.unwatchFolder(folder.path)));
  }

  /** The collection a folder's books go to, by its name in Atlas; nothing for one Atlas does not list now. */
  private collectionOf(folder: WatchedFolder): string {
    if (folder.collectionId === null) return t('watch.defaultCollection');
    return this.collections().list.find((collection) => collection.id === folder.collectionId)?.name ?? '';
  }

  /** Asks for a folder, then once for the collection its books go to. */
  private watch(): void {
    pickWatchedFolder(this.app, this.settings.getSnapshot().watch.folders.map((folder) => folder.path), (path) => {
      const { list, defaultId } = this.collections();
      pickWatchedCollection(this.app, list, defaultId, (collectionId) => {
        this.settings.watchFolder(path, collectionId);
      });
    });
  }

  private redraw(): void {
    if (requireApiVersion('1.13.0')) this.update();
    else if (this.folderRows?.isConnected) this.drawFolders(this.folderRows);
  }

  private openLinks(setting: Setting): void {
    setting.addToggle((toggle) => toggle.setValue(this.settings.getSnapshot().openLinksInAtlas).onChange((on) => this.settings.setOpenLinksInAtlas(on)));
  }

  private pageTurnAnimation(setting: Setting): void {
    setting.addToggle((toggle) => toggle.setValue(this.settings.getSnapshot().pageTurnAnimation).onChange((on) => this.settings.setPageTurnAnimation(on)));
  }

  private pageTurnSound(setting: Setting): void {
    setting.addToggle((toggle) => toggle.setValue(this.settings.getSnapshot().pageTurnSound).onChange((on) => this.settings.setPageTurnSound(on)));
  }
}
