import { t } from '../i18n';
import type { BookAdds, PendingAdd } from '../library/bookAdds';
import type { LibraryBook } from '../library/libraryModel';
import type { Importer } from '../plugin/Importer';
import { bookLine } from '../ui/library/bookLine';
import { extractsIn } from '../plugin/extracts';
import type { BookScreens } from '../plugin/BookScreens';
import type { BookPages } from '../plugin/BookPages';
import type { BookOverlay } from '../plugin/BookOverlay';
import type { LibrarySearches } from '../plugin/LibrarySearches';
import { screenBoxOf, type AtlasBookBookmark, type AtlasBookMenuItem, type AtlasBookProvider, type AtlasBookStatus, type AtlasPageShown, type AtlasPendingBook, type AtlasStashPageRequest } from './atlasBooks';

/** The importer's id, which Atlas records its books under. */
export const PROVIDER_ID = 'atlas-statblock-importer';

/** What the provider reaches of the importer. */
export type ProviderImporter = Pick<Importer, 'library' | 'sessions' | 'showBook' | 'openAt' | 'addToAtlas' | 'addBook' | 'openBook' | 'revealPdf' | 'findPdf' | 'forgetBook'> & {
  readonly adds: Pick<BookAdds, 'getSnapshot' | 'subscribe'>;
  readonly bookOverlay: Pick<BookOverlay, 'canOpenView' | 'openView'> & Partial<Pick<BookOverlay, 'stashPage'>>;
};

/** The importer as Atlas's book provider, but for where Atlas says a book went, which `BookSync` hears. */
export type ImporterProvider = Omit<AtlasBookProvider, 'collectionChanged'>;

/**
 * What Atlas shows of a book: that its PDF is missing, before the line the library always gave it (none in a build that
 * extracts no statblocks, whose line speaks of them), how far a reading has come while it runs, and that it is new until
 * first opened.
 */
export function bookStatus(book: Pick<LibraryBook, 'stage' | 'unopened' | 'pdf'>, extracts = true): AtlasBookStatus {
  const parts = [...(book.pdf.kind === 'missing' ? [t('library.pdfMissing')] : []), ...(extracts ? [bookLine(book)] : [])];
  return {
    line: parts.join(' · '),
    progress: extracts && book.stage.kind === 'reading' ? book.stage.share : null,
    ...(book.unopened ? { unopened: true } : {}),
  };
}

/** The adds Atlas can show: those whose collection is known. */
export function pendingBooks(adds: readonly PendingAdd[]): AtlasPendingBook[] {
  return adds.flatMap(({ key, name, collectionId, progress, bookId, aspect }) => (collectionId === null ? [] : [{ key, name, collectionId, progress, bookId, aspect }]));
}

/** The ways out of a book's menu on Atlas's Books tab. */
export interface BookMenuWays {
  /** `null` where the book is not read for statblocks. */
  readonly readAgain: (() => void) | null;
  readonly reveal: (path: string) => void;
  readonly find: () => void;
}

/**
 * A book's own rows: Read again for a book without a draft whose PDF is there (a new reading has new statblock ids
 * and cannot be laid over a draft's edits), Show PDF in vault while it is in the vault, Find PDF while it is missing.
 */
export function bookMenu(book: Pick<LibraryBook, 'stage' | 'pdf'>, ways: BookMenuWays): AtlasBookMenuItem[] {
  const { stage, pdf } = book;
  const items: AtlasBookMenuItem[] = [];
  const { readAgain } = ways;
  if (readAgain && (stage.kind === 'read' || stage.kind === 'stopped') && pdf.kind !== 'missing') items.push({ title: t('library.menu.readAgain'), icon: 'rotate-ccw', run: readAgain });
  if (pdf.kind === 'vault') items.push({ title: t('library.menu.reveal'), icon: 'folder-open', run: () => ways.reveal(pdf.path) });
  if (pdf.kind === 'missing') items.push({ title: t('library.findPdf'), icon: 'file-search', run: ways.find });
  return items;
}

/**
 * The importer as Atlas's book provider: Atlas shows its books on the asset manager's Books tab and asks it to open,
 * add and forget them. A book opens in its panel over the Atlas view, at a link's place where a link is followed; the
 * panel of one whose PDF is missing says so and offers to find it (`BookPage`). A build that extracts no statblocks
 * gives a book no line and no Read again. A book is read in a box of Atlas's DM screen (`screens`) where Atlas asks,
 * and the books' text is searched in a box of its Books tab (`searches`).
 */
export function bookProvider(
  importer: ProviderImporter,
  screens: Pick<BookScreens, 'show'> | null = null,
  searches: Pick<LibrarySearches, 'search'> | null = null,
  pages: Pick<BookPages, 'show'> | null = null,
  bookmarks: (() => Promise<readonly AtlasBookBookmark[]>) | null = null,
): ImporterProvider {
  const extracts = extractsIn(importer.sessions);
  const stashPage = importer.bookOverlay.stashPage;
  const bookOf = (sha256: string): LibraryBook | null => importer.library.getSnapshot().books.find((book) => book.sha256 === sha256) ?? null;
  const findPdf = (book: LibraryBook): void => importer.findPdf({ sha256: book.sha256, title: book.title });
  return {
    id: PROVIDER_ID,
    open: (sha256, from) => void importer.showBook(sha256, screenBoxOf(from)),
    openAt: (sha256, subpath) => void importer.openAt(sha256, subpath),
    add: (collectionId) => importer.addToAtlas(collectionId),
    drop: (file, collectionId) => void importer.addBook(file, collectionId),
    status: (sha256) => {
      const book = bookOf(sha256);
      return book ? bookStatus(book, extracts) : null;
    },
    subscribe: (listener) => {
      const offs = [importer.library.subscribe(listener), importer.adds.subscribe(listener)];
      return () => offs.forEach((off) => off());
    },
    pending: () => pendingBooks(importer.adds.getSnapshot()),
    menu: (sha256) => {
      const book = bookOf(sha256);
      // The reader's own row (`ReaderPage`), at the page of the view used last; Atlas's menu has no disabled rows.
      const another: AtlasBookMenuItem[] = importer.bookOverlay.canOpenView(sha256) ? [{ title: t('reader.openView'), icon: 'copy-plus', run: () => importer.bookOverlay.openView(sha256, null) }] : [];
      return book ? [...another, ...bookMenu(book, {
        readAgain: extracts ? () => {
          void importer.showBook(sha256);
          void importer.openBook(sha256).then((job) => job && importer.sessions.readAgain(job.sessionId));
        } : null,
        reveal: (path) => importer.revealPdf(path),
        find: () => findPdf(book),
      })] : [];
    },
    forget: (sha256) => importer.forgetBook(sha256),
    ...(screens && { show: (sha256: string, host: HTMLElement) => screens.show(sha256, host) }),
    ...(searches && { search: (query: string, collectionId: string, host: HTMLElement) => searches.search(query, collectionId, host) }),
    ...(pages && { showPage: (sha256: string, subpath: string, host: HTMLElement, shown: AtlasPageShown) => pages.show(sha256, subpath, host, shown) }),
    ...(bookmarks && { bookmarks }),
    ...(stashPage && { stashPage: (request: AtlasStashPageRequest) => stashPage.call(importer.bookOverlay, request) }),
  };
}
