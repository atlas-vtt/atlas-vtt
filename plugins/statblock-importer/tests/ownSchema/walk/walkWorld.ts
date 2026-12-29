import { vi } from 'vitest';
import type { Atlas } from '../../../src/atlas/atlas';
import { TEMPLATE_EXTENSION, TEMPLATE_FOLDER } from '../../../src/atlas/vaultTemplates';
import type { LayerLine } from '../../../src/scan/scanTypes';
import type { BookDraft } from '../../../src/scanJob/book/bookDraft';
import type { ReaderPages } from '../../../src/scanJob/reading/statblockReader';
import { ownActions, type OwnActions } from '../../../src/ui/scan/book/ownActions';
import { pageWords, type PageWord } from '../../../src/ui/scan/book/pointWords';
import { makeTextBook, type DrawnStatblock } from '../../fixtures/pdf/makeTextBook';
import { memoryAdapter, tokenLibrary } from '../../scanJob/scanFixtures';
import { makeExtraction, settled, type MadeExtraction } from '../../scanJob/scanJobFixtures';
import { fiveEBook, textPages } from '../../scanJob/textBooks';
import { LateAnswers } from '../../support/lateAnswers';
import { readerOver } from '../ownBookSupport';

/** A real book open on the real extraction, over a vault and Atlas's library in memory, as a walk of a user's acts changes it. */

export interface WalkBook {
  /** Every number stands under a word of its own: one in a line without a label goes by its place in the lines, which other words said may move. */
  readonly labelled: boolean;
  readonly drawn: readonly DrawnStatblock[];
  readonly pages: ReaderPages;
  readonly words: readonly (readonly PageWord[])[];
}

/** Statblocks nothing finds until one is boxed, in two layouts that name a creature's numbers by words of their own. */
function unfoundBook(): ReturnType<typeof makeTextBook> {
  const black = { r: 0.1, g: 0.1, b: 0.1 };
  return makeTextBook({ fonts: { name: 'Quill-Bold', body: 'Quill-Regular', label: 'Quill-SemiBold' }, nameSize: 14, bodySize: 9, nameColour: black }, ['Fen Stalker', 'Bog Hound', 'Ash Beetle', 'Mire Toad', 'Reed Drake', 'Salt Spider'].map((name, at) => ({
    name,
    lines: [{ label: at < 3 ? 'Vitality' : 'Sap', text: `${15 + 5 * at}` }, { label: 'Shell', text: `${12 + at}` }, { label: 'Quickness', text: `+${at}` }, { label: 'Speed', text: `${25 + 5 * at} ft.` }, `Claw Attack. Deals ${at + 2} slashing damage on a hit.`, `It sleeps ${at + 3} hours a day.`],
  })));
}

/** `found`: a book whose statblocks detection finds by itself. */
export async function walkBook(kind: 'found' | 'unfound'): Promise<WalkBook> {
  const { bytes, drawn } = await (kind === 'found' ? fiveEBook(2, 8) : unfoundBook());
  const { pages, info } = await textPages(bytes);
  const words: PageWord[][] = [];
  for (let page = 0; page < info.pageCount; page++) words.push(pageWords(await pages.worker.call({ method: 'scan-layer', page }) as readonly LayerLine[]));
  return { labelled: kind === 'unfound', drawn, pages, words };
}

export interface WalkWorld {
  readonly book: WalkBook;
  readonly tokens: ReturnType<typeof tokenLibrary>;
  /** The files of the vault, by path. */
  readonly files: () => Map<string, string>;
  readonly extraction: () => MadeExtraction['extraction'];
  readonly draft: () => BookDraft;
  readonly actions: () => OwnActions;
  /** Resolves once nothing is read or written any more but what is held. */
  readonly rest: () => Promise<void>;
  /** The worker answers nothing until `release`. */
  readonly hold: () => void;
  readonly release: () => Promise<void>;
  readonly holding: () => boolean;
  /** The worker's next answer is an error, or with `false` none is. */
  readonly fail: (next?: boolean) => void;
  readonly failing: () => boolean;
  /** A note the book had lost was taken in, with whatever lines it holds; `tookNotes` from then on. */
  readonly took: () => void;
  readonly tookNotes: () => boolean;
  /** Closes the book and opens it from its files, resolving with the draft as it was closed. */
  readonly reopen: () => Promise<BookDraft>;
}

const templatePath = (path: string): boolean => path.startsWith(TEMPLATE_FOLDER) && path.endsWith(TEMPLATE_EXTENSION);
export const templatesIn = (files: Map<string, string>): string[] => [...files.keys()].filter(templatePath).sort();
export const notesIn = (files: Map<string, string>): string[] => [...files.keys()].filter((path) => path.startsWith('Bestiary/') && path.endsWith('.md')).sort();

export async function walkWorld(book: WalkBook): Promise<WalkWorld> {
  const disk = memoryAdapter();
  const tokens = tokenLibrary();
  const atlas: Atlas = { sheet: null, tokens, systems: null, books: null, assetManager: null, views: null, playerView: null, libraryMaps: null, dice: null };
  const gate = new LateAnswers();
  const reader = readerOver(book.pages);
  let failing = false;
  let tookNotes = false;
  let release: (() => void) | null = null;
  const text: typeof reader = {
    ...reader,
    teach: async (...asked) => await gate.give(() => {
      if (!failing) return reader.teach(...asked);
      failing = false;
      throw new Error('The worker is gone.');
    }),
  };
  const open = (files: Readonly<Record<string, string>>, draft?: BookDraft): MadeExtraction => makeExtraction([], book.pages.pageCount(), { text, disk, atlas, files, ...(draft ? { draft } : {}) });
  let made = open({});
  const taught = (): Promise<void> => vi.waitFor(() => {
    if (!made.extraction.teacher?.taught || !made.extraction.store.getState().templates) throw new Error('The book is not open.');
  });
  const busy = (): boolean => gate.coming || made.extraction.book.busy || ((made.extraction.teacher?.busy ?? false) && !gate.waiting);
  const rest = async (): Promise<void> => {
    for (let idle = 0; idle < 2; idle = busy() ? 0 : idle + 1) await new Promise((resolve) => { setTimeout(resolve); });
  };
  const draft = (): BookDraft => {
    const { draft: own } = made.extraction.store.getState();
    if (!own) throw new Error('The book is not open.');
    return own;
  };
  const letGo = async (): Promise<void> => {
    release?.();
    release = null;
    await rest();
  };
  made.extraction.goOn();
  await settled(made.extraction, (state) => state.draft !== null || state.phase.kind === 'failed');
  await taught();
  made.extraction.book.edit({ type: 'setFolder', folder: 'Bestiary' });
  made.extraction.book.edit({ type: 'chooseCollection', collectionId: 'c1' });
  await rest();
  return {
    book,
    tokens,
    files: () => made.vault.files,
    extraction: () => made.extraction,
    draft,
    actions: () => ownActions(made.extraction, () => undefined),
    rest,
    hold: () => { release ??= gate.hold(); },
    release: letGo,
    holding: () => release !== null,
    fail: (next = true) => { failing = next; },
    failing: () => failing,
    took: () => { tookNotes = true; },
    tookNotes: () => tookNotes,
    reopen: async () => {
      await letGo();
      await made.extraction.dispose();
      const left = draft();
      const kept = await made.books.drafts.open(left.pdf);
      if (!kept) throw new Error('The draft is gone from its file.');
      made = open(Object.fromEntries(made.vault.files), kept);
      await taught();
      await made.extraction.teacher?.resume();
      await rest();
      return left;
    },
  };
}
