import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import { t } from '../i18n';
import { sameChoice, systemChoiceOf, type SystemChoice } from '../extract/bookSystem';
import type { PageLayout } from '../read/spreads';
import { STRIP_WIDTH } from '../ui/scan/book/stripWidth';
import { followMove, isWithin, NO_WATCH, parseWatch, type FolderWatchData, type PassedOver } from '../library/watchedFolders';
import { setAsideData, settingsFileData, type SettingsFile } from './settingsFile';
import { showNotice } from '../ui/notice/notices';

/** The importer's own settings, in its data file: they hold for every book. */
export interface ImporterSettingsData {
  /** A book's pages two side by side, or one at a time. */
  readonly pageLayout: PageLayout;
  /** A book in a floating panel on the Read tab shows only its pages, its bars over them while the pointer is over the panel. */
  readonly bookOnly: boolean;
  /** The width of the strip beside the spread, in CSS pixels, as last dragged. */
  readonly stripWidth: number;
  /** A note's link to a library book opens the book in its Atlas panel, at the link's place. */
  readonly openLinksInAtlas: boolean;
  /** A page turned page by page shows its leaf turning over. */
  readonly pageTurnAnimation: boolean;
  /** A page turned page by page sounds as paper does. */
  readonly pageTurnSound: boolean;
  /** The game system the last book was read for, which the next book is offered first; absent before any. */
  readonly lastSystem?: SystemChoice;
  /** The vault folders whose PDFs are added as books. */
  readonly watch: FolderWatchData;
}

const DEFAULTS: ImporterSettingsData = { pageLayout: 'spread', bookOnly: false, stripWidth: STRIP_WIDTH.default, openLinksInAtlas: true, pageTurnAnimation: true, pageTurnSound: true, watch: NO_WATCH };

/** The data file read as untrusted data: what is no setting falls back to its default. Pure. */
export function parseSettings(raw: unknown): ImporterSettingsData {
  const pageLayout = isPlainRecord(raw) && (raw.pageLayout === 'spread' || raw.pageLayout === 'single') ? raw.pageLayout : DEFAULTS.pageLayout;
  const bookOnly = isPlainRecord(raw) && typeof raw.bookOnly === 'boolean' ? raw.bookOnly : DEFAULTS.bookOnly;
  const stripWidth = isPlainRecord(raw) && typeof raw.stripWidth === 'number' && Number.isFinite(raw.stripWidth) && raw.stripWidth >= STRIP_WIDTH.min ? raw.stripWidth : DEFAULTS.stripWidth;
  const openLinksInAtlas = isPlainRecord(raw) && typeof raw.openLinksInAtlas === 'boolean' ? raw.openLinksInAtlas : DEFAULTS.openLinksInAtlas;
  const pageTurnAnimation = isPlainRecord(raw) && typeof raw.pageTurnAnimation === 'boolean' ? raw.pageTurnAnimation : DEFAULTS.pageTurnAnimation;
  const pageTurnSound = isPlainRecord(raw) && typeof raw.pageTurnSound === 'boolean' ? raw.pageTurnSound : DEFAULTS.pageTurnSound;
  const lastSystem = isPlainRecord(raw) ? systemChoiceOf(raw.lastSystem) : null;
  const watch = isPlainRecord(raw) ? parseWatch(raw.watch) : NO_WATCH;
  return { pageLayout, bookOnly, stripWidth, openLinksInAtlas, pageTurnAnimation, pageTurnSound, ...(lastSystem ? { lastSystem } : {}), watch };
}

/**
 * The settings as a store the UI follows, written to the plugin's data file on each change, one save after the other:
 * a save waiting for the one under way writes the settings as they are once its turn comes. A data file that cannot be
 * read is set aside before it could be written over (`settingsFile`); where that cannot be done, nothing is written.
 */
export class ImporterSettings {
  private data = DEFAULTS;
  private readonly listeners = new Set<() => void>();
  /** The data file as last read, whose keys this version does not know are written back beside the settings. */
  private read: Record<string, unknown> | null = null;
  /** The data file stands, cannot be read, and could not be set aside: it is never written. */
  private held = false;
  /** The save under way; `again`: the settings changed since it began, and are saved once it has ended. */
  private saving: Promise<void> | null = null;
  private again = false;

  constructor(private readonly file: SettingsFile) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): ImporterSettingsData => this.data;

  async load(): Promise<void> {
    const raw = await this.file.loadData().catch((error: unknown) => console.error('[Atlas Statblock Importer] The settings could not be read', error));
    if (isPlainRecord(raw)) {
      this.read = raw;
      this.set(parseSettings(raw));
      return;
    }
    try {
      if (await setAsideData(this.file)) showNotice(t('reader.settings.setAside'));
    } catch (error: unknown) {
      this.held = true;
      console.error('[Atlas Statblock Importer] The settings could not be read nor set aside, and are not written', error);
    }
  }

  setPageLayout(pageLayout: PageLayout): void {
    if (pageLayout === this.data.pageLayout) return;
    this.write({ ...this.data, pageLayout });
  }

  setBookOnly(bookOnly: boolean): void {
    if (bookOnly === this.data.bookOnly) return;
    this.write({ ...this.data, bookOnly });
  }

  setStripWidth(stripWidth: number): void {
    if (stripWidth === this.data.stripWidth) return;
    this.write({ ...this.data, stripWidth });
  }

  setOpenLinksInAtlas(openLinksInAtlas: boolean): void {
    if (openLinksInAtlas === this.data.openLinksInAtlas) return;
    this.write({ ...this.data, openLinksInAtlas });
  }

  setPageTurnAnimation(pageTurnAnimation: boolean): void {
    if (pageTurnAnimation === this.data.pageTurnAnimation) return;
    this.write({ ...this.data, pageTurnAnimation });
  }

  setPageTurnSound(pageTurnSound: boolean): void {
    if (pageTurnSound === this.data.pageTurnSound) return;
    this.write({ ...this.data, pageTurnSound });
  }

  setLastSystem(lastSystem: SystemChoice): void {
    if (sameChoice(lastSystem, this.data.lastSystem)) return;
    this.write({ ...this.data, lastSystem });
  }

  /** Watches the folder for PDFs, its books going to `collectionId` (`null`: Atlas's default collection); a folder watched already takes the collection. */
  watchFolder(path: string, collectionId: string | null): void {
    const folders = [...this.data.watch.folders.filter((folder) => folder.path !== path), { path, collectionId }];
    this.writeWatch({ ...this.data.watch, folders });
  }

  /** Watches the folder no more; its books stay, and what it passed over is forgotten. */
  unwatchFolder(path: string): void {
    const folders = this.data.watch.folders.filter((folder) => folder.path !== path);
    if (folders.length === this.data.watch.folders.length) return;
    this.writeWatch({ folders, passedOver: this.data.watch.passedOver.filter((stamp) => folders.some((folder) => isWithin(stamp.path, folder.path))) });
  }

  /** A file or folder moved from `from` to `to`: a watched folder and what it passed over follow. */
  followMove(from: string, to: string): void {
    const watch = followMove(this.data.watch, from, to);
    if (watch !== this.data.watch) this.writeWatch(watch);
  }

  /** The file as it is now is not added again: a book the user forgot, a PDF that could not be opened. */
  passOver(stamp: PassedOver): void {
    this.writeWatch({ ...this.data.watch, passedOver: [...this.data.watch.passedOver.filter((each) => each.path !== stamp.path), stamp] });
  }

  /** What lay at or below `path` is gone: nothing there is passed over any more. */
  gone(path: string): void {
    const passedOver = this.data.watch.passedOver.filter((stamp) => !isWithin(stamp.path, path));
    if (passedOver.length !== this.data.watch.passedOver.length) this.writeWatch({ ...this.data.watch, passedOver });
  }

  private writeWatch(watch: FolderWatchData): void {
    this.write({ ...this.data, watch });
  }

  private write(data: ImporterSettingsData): void {
    this.set(data);
    if (this.held) return;
    if (this.saving) this.again = true;
    else this.save();
  }

  private save(): void {
    this.saving = this.file.saveData(settingsFileData(this.data, this.read)).catch((error: unknown) => console.error('[Atlas Statblock Importer] The settings could not be written', error)).finally(() => {
      this.saving = null;
      if (!this.again) return;
      this.again = false;
      this.save();
    });
  }

  private set(data: ImporterSettingsData): void {
    this.data = data;
    for (const listener of this.listeners) listener();
  }
}
