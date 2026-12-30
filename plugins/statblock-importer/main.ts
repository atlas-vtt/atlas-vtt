import { Plugin } from 'obsidian';
import './styles/importer.scss';
import { AtlasWatch } from './src/atlas/atlas';
import { AtlasSignIn, booksSignIn } from './src/atlas/companionSignIn';
import { BookLibrary } from './src/library/BookLibrary';
import { titleOf } from './src/library/libraryModel';
import { bookProvider } from './src/atlas/bookProvider';
import { BookSync } from './src/atlas/bookSync';
import { coverOfPdf, Covers } from './src/library/covers';
import { fileStampOf, obsidianLibraryVault } from './src/library/libraryVault';
import { BookStore } from './src/store/bookStore';
import { t } from './src/i18n';
import { followEmptyReadings } from './src/plugin/emptyReadings';
import { Importer } from './src/plugin/Importer';
import { BookScreens } from './src/plugin/BookScreens';
import { BookPages } from './src/plugin/BookPages';
import { readBookBookmarks } from './src/plugin/bookBookmarks';
import { LibrarySearches } from './src/plugin/LibrarySearches';
import { followBookLinks } from './src/plugin/bookLinkClicks';
import { ImporterSettingTab } from './src/plugin/ImporterSettingTab';
import { ImporterSettings } from './src/plugin/importerSettings';
import { pickWatchedFolder } from './src/plugin/folderPicker';
import { FolderWatch } from './src/library/folderWatch';
import { obsidianWatchVault } from './src/library/watchVault';
import { registerEntryPoints } from './src/plugin/registerEntryPoints';
import { registerShowInBook } from './src/plugin/showInBook';
import { shelfNumbers, shelfOf } from './src/plugin/shelfOf';
import type { Shelf } from './src/shelf/Shelf';
import { followMainWindow } from './src/plugin/mainWindow';
import { registerBookWindows } from './src/plugin/bookWindows';
import { StashedBooks } from './src/plugin/StashedBooks';
import { BookWindowView } from './src/plugin/BookWindowView';
import { SetAsideNotices } from './src/plugin/setAsideNotices';
import { setAsideText, unopenedText, unwrittenText } from './src/plugin/unopenedText';
import { WorkerClients } from './src/plugin/WorkerClients';
import CutWorker from './src/cutOut/work/cutWorker?worker&inline';
import { CutClient } from './src/cutOut/work/CutClient';
import { BookSessions, type SessionsParts } from './src/book/BookSessions';
import { BUILD_EXTRACTS } from './src/plugin/extracts';
import { extractingParts } from './src/plugin/extractingParts';
import { pageTurnSounds } from './src/ui/read/pageTurnSound';
import { showNotice } from './src/ui/notice/notices';
import { settleFormer } from './src/plugin/formerPlugin';

/**
 * Atlas Books: shows the PDF books the GM owns inside Atlas VTT, makes tokens of their pictures, and
 * reads their statblocks into Atlas VTT statblock notes where the build extracts them (`BUILD_EXTRACTS`). MuPDF runs in
 * a worker per book; nothing leaves the machine. Jobs live here, beside their panels, so a reading goes on while its
 * panel is closed.
 */
export default class AtlasBooks extends Plugin {
  readonly workers = new WorkerClients();
  readonly cutter = new CutClient(() => new CutWorker({ name: 'atlas-books-cut' }));
  private sessions: BookSessions | null = null;
  private atlas: AtlasWatch | null = null;
  private books: BookLibrary | null = null;
  private importer: Importer | null = null;
  private shelf: Shelf | null = null;
  private unloaded = false;

  async onload(): Promise<void> {
    const pluginDir = this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
    // Before anything reads the plugin's folder: the books of the plugin Atlas Books replaces come over first.
    if ((await settleFormer(this.app, pluginDir, (message) => showNotice(message, 0))) && !this.unloaded) this.start(pluginDir);
  }

  private start(pluginDir: string): void {
    // The GM's window: a book's own window while it is the one they work in, else the workspace's.
    this.register(followMainWindow(() => this.app.workspace.getActiveViewOfType(BookWindowView)?.containerEl.win ?? this.app.workspace.rootSplit.win));
    // Books are read without Atlas, and use what it offers while it is there (`atlas`). A book's
    // reading and draft live in the plugin's own folder, outside the notes.
    const atlas = new AtlasWatch(this.app);
    const setAside = new SetAsideNotices((pdf, part) => showNotice(setAsideText(part, pdf)));
    const bookFiles: BookStore = new BookStore(this.app.vault.adapter, pluginDir, {
      setAside: setAside.setAside,
      unwritten: (sha256) => showNotice(unwrittenText(bookFiles.entry(sha256))),
    });
    const settings = new ImporterSettings(this);
    const settingsRead = settings.load();
    const parts: Omit<SessionsParts, 'unnamed'> = {
      app: this.app,
      workers: this.workers,
      cutter: this.cutter,
      unnamedToken: t('book.token.unnamed'),
      missingFile: t('found.refused.missing-file'),
      books: bookFiles,
      atlas,
      stampOf: (path) => fileStampOf(this.app, path),
      unopened: (fileName, why) => showNotice(unopenedText(fileName, why)),
      shelf: () => this.shelf,
    };
    // A build that extracts no statblocks has no readers nor recogniser to make, and leaves them and their OCR out of its bundle.
    const extracts = BUILD_EXTRACTS;
    const sessions = new BookSessions(extracts
      ? { ...parts, ...extractingParts(this.app, atlas), unnamed: t('scan.unnamed') }
      : { ...parts, extracts: false, unnamed: t('tokens.untitled') });
    // The books read or with a draft, their covers in the plugin's folder beside the drafts.
    const covers = new Covers(bookFiles.covers);
    const books = new BookLibrary({ books: bookFiles, covers, sessions, vault: () => obsidianLibraryVault(this.app), coverOf: (sha256, data) => coverOfPdf(this.workers, sha256, data) });
    this.atlas = atlas;
    this.sessions = sessions;
    this.books = books;
    const importer: Importer = new Importer(this, {
      sessions, settings, library: books, covers, atlas, warmWorkers: () => this.workers.warm(),
      handedIn: (): Promise<void> => sync.idle(),
      watchFolder: (collectionId) => pickWatchedFolder(this.app, settings.getSnapshot().watch.folders.map((folder) => folder.path), (path) => settings.watchFolder(path, collectionId), true),
    });
    this.importer = importer;
    // The library's books for the search of all of them, from an open book or from the command.
    const shelf = shelfOf({ app: this.app, library: books, names: importer.atlasNames, files: bookFiles, sessions, workers: this.workers, missingFile: parts.missingFile, show: (sha256) => void importer.showBook(sha256) });
    this.shelf = shelf;
    this.register(() => shelf.release());
    registerEntryPoints(this, importer, shelf);
    if (extracts) registerShowInBook(this, { origins: bookFiles.origins, importer });
    const settingTab = new ImporterSettingTab(this.app, this, settings, () => ({ list: atlas.getSnapshot()?.tokens?.collections() ?? [], defaultId: atlas.getSnapshot()?.tokens?.defaultCollection() ?? null }));
    this.addSettingTab(settingTab);
    this.register(settingTab.follow(atlas.subscribe));
    followBookLinks(this, {
      enabled: () => settings.getSnapshot().openLinksInAtlas && atlas.getSnapshot()?.views != null,
      bookOf: (file) => books.getSnapshot().books.find((book) => book.pdf.kind === 'vault' && book.pdf.path === file.path)?.sha256 ?? null,
      lostAt: (linkpath) => books.lostAt(linkpath),
      openAt: (sha256, subpath) => void importer.openAt(sha256, subpath),
    });
    // The books are kept in Atlas's library and shown on its asset manager's Books tab, while Atlas offers one.
    // A book is read in Atlas's DM screen too, where Atlas shows books in its boxes; the importer's going takes it away.
    // A book can be moved into a window of its own, for a second screen; Obsidian brings those windows back at start.
    registerBookWindows(this, { overlay: importer.bookOverlay, library: books });
    this.register(new StashedBooks({ app: this.app, atlas, importer, overlay: importer.bookOverlay }).start());
    const screens = new BookScreens(importer, importer.bookOverlay.rests);
    this.register(setAside.follow(importer.bookOverlay.rests));
    this.register(() => screens.closeAll());
    // The books' text is searched under Atlas's Books tab's books, the books of the collection shown.
    const searches = new LibrarySearches({ shelf, library: books, covers, numbers: shelfNumbers({ files: bookFiles, sessions }), closeManager: () => atlas.getSnapshot()?.assetManager?.close() });
    this.register(() => searches.closeAll());
    const pages = new BookPages(importer, importer.bookOverlay.rests);
    this.register(() => pages.closeAll());
    const sync: BookSync = new BookSync({ library: books, coverPath: (sha256) => covers.path(sha256), atlas, provider: bookProvider(importer, screens, searches, pages, () => readBookBookmarks({ library: books, sessions, files: bookFiles })), names: importer.atlasNames });
    this.register(sync.start());
    if (extracts) this.register(followEmptyReadings(sessions, (fileName) => showNotice(t('library.nothingFoundNotice', { title: titleOf(fileName, null) }))));
    this.registerEvent(this.app.vault.on('rename', (file, from) => void books.moved(from, file.path)));
    // Wait for any deferred catalogue write before Obsidian quits, bounded so a slow write never blocks exit.
    this.registerEvent(this.app.workspace.on('quit', (tasks) => {
      if (!bookFiles.hasPending) return;
      const flushed = bookFiles.flush().catch((error: unknown) => console.error('[Atlas Books] The books could not be written before quitting', error));
      const limit = new Promise<void>((resolve) => { window.setTimeout(resolve, 2_000); });
      const next = new Promise<void>((resolve) => { window.setTimeout(resolve, 0); });
      tasks.addPromise(Promise.all([Promise.race([flushed, limit]), next]));
    }));
    // A book's PDF its job found gone, or another PDF in its place, is looked for: the book shows it missing until found.
    this.register(sessions.onLost((sha256) => void books.lookAgain(sha256)));
    // The PDFs of the folders the user watches become books as they come, one after the other.
    const folders = new FolderWatch({
      vault: obsidianWatchVault(this.app),
      watch: { getSnapshot: () => settings.getSnapshot().watch, subscribe: settings.subscribe, followMove: (from, to) => settings.followMove(from, to), passOver: (stamp) => settings.passOver(stamp), gone: (path) => settings.gone(path) },
      knownPaths: () => books.pdfPaths(),
      add: (path, collectionId) => {
        const file = this.app.vault.getFileByPath(path);
        return file ? importer.addWatched(file, collectionId) : Promise.resolve('none');
      },
      onForget: books.onForget,
    });
    // Atlas's updates window shows Books beside Atlas: its notes, a newer release, or that it needs a newer Atlas.
    const signIn = new AtlasSignIn(this.app, booksSignIn(this.manifest.id));
    this.register(() => signIn.stop());
    this.app.workspace.onLayoutReady(() => {
      if (this.unloaded) return;
      atlas.start();
      signIn.start();
      void books.load().then(async () => {
        if (books.getSnapshot().books.length > 0) this.workers.warm();
        await settingsRead;
        if (books.getSnapshot().loaded) this.register(folders.start());
      });
    });
  }

  onunload(): void {
    this.unloaded = true;
    this.importer?.bookOverlay.closeAll();
    pageTurnSounds.closeAll();
    if (this.books && this.sessions) void this.books.dispose(this.sessions.dispose());
    this.atlas?.stop();
    this.workers.disposeAll();
    this.cutter.dispose();
  }
}
