import { createStore, type StoreApi } from 'zustand/vanilla';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { Autosave } from '../../src/store/autosave';
import type { BookFiles } from '../../src/store/bookFiles';
import { BookStore } from '../../src/store/bookStore';
import { ScanBook, type ScanBookDeps } from '../../src/scanJob/book/ScanBook';
import { initialExtractionState, type ExtractionState } from '../../src/extract/extractionState';
import { bookTemplate, bytesOf, NAMES } from './bookSaveSupport';
import { memoryAdapter, memoryVault, type MemoryVault } from './scanFixtures';

/** A book under review on its own: its store, a vault and a drafts folder in memory, and the parts a test hands in. */

const PLUGIN_DIR = '.obsidian/plugins/atlas-statblock-importer';

export interface BookOver {
  readonly book: ScanBook;
  readonly store: StoreApi<ExtractionState>;
  readonly vault: MemoryVault;
  readonly drafts: BookFiles<BookDraft>;
}

export type BookParts = Partial<Pick<ScanBookDeps, 'picture' | 'vaultPicture' | 'readBox' | 'atlas' | 'autosave'>>;

/** The book of `draft`, shown and ready to save; its draft is written a moment after each change. */
export function bookOver(draft: BookDraft, parts: BookParts = {}, vault: MemoryVault = memoryVault(), delayMs = 5): BookOver {
  const { drafts } = new BookStore(memoryAdapter(), PLUGIN_DIR);
  const initial = initialExtractionState(draft.pdf.fileName, NAMES.unnamed);
  const store = createStore<ExtractionState>()(() => ({ ...initial, step: 'book', phase: { kind: 'read' }, draft, template: bookTemplate(draft) }));
  const book = new ScanBook({
    store,
    vault: () => vault,
    picture: async (crop) => bytesOf(`png ${crop.page} ${crop.rect.join(' ')}`),
    vaultPicture: async (path) => bytesOf(`picture ${path}`),
    readBox: () => Promise.resolve({ fields: {}, doubts: [] }),
    atlas: () => null,
    autosave: new Autosave<BookDraft>(drafts, 'draft', delayMs),
    pdf: draft.pdf,
    names: NAMES,
    pause: () => Promise.resolve(),
    ...parts,
  });
  return { book, store, vault, drafts };
}

/** A promise held until the test lets it go. */
export function gate(): { readonly wait: Promise<void>; readonly open: () => void } {
  let open = (): void => undefined;
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}
